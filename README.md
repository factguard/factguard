# 서울 팩트가드 (Seoul FactGuard)

외부 AI가 짠 서울 여행 일정을 서울관광재단 공식 데이터와 규칙 엔진으로 판정(`ok` / `tight` / `conflict` / `unknown`)하고 충돌 구간을 고쳐 주는 검증 MCP 서버와 웹 화면입니다.

## 목차
1. [구조](#구조)
2. [실행 방법](#실행-방법)
3. [MCP 연결 방법 및 도구 3종](#mcp-연결-방법-및-도구-3종)
4. [판정 규칙과 기준값](#판정-규칙과-기준값)
5. [데이터 출처와 이용 조건](#데이터-출처와-이용-조건)
6. [개인정보 보호](#개인정보-보호)
7. [보안](#보안)
8. [한계](#한계)
9. [테스트 실행 방법](#테스트-실행-방법)

---

## 구조

```text
외부 AI (Claude / ChatGPT 등 MCP 클라이언트) 또는 웹 화면(/, /admin)
        │  Streamable HTTP (POST /api/mcp) / REST (/api/verify, /api/fix, /api/is-open)
        ▼
팩트가드 MCP · 서비스 조립 (app/api/mcp/route.ts → lib/tools.ts → lib/service.ts)
        │  장소 연결(lib/link) · 글 추출(lib/extract, 선택) · 이동시간 추정(lib/travel)
        ▼
규칙 기반 판정 엔진 (lib/engine/checkOpen.ts · verifyDay.ts · lib/fix · lib/text)
        │  정답표(data/answers.json) · 공휴일(data/holidays.json) · 임시 휴관(var/exceptions.json)
        │  식당·카페 인허가 색인(lib/license, data/license/index.json, 선택)
        ▼
서울관광 MCP (https://mcp.sto.or.kr/mcp, lib/official/seoul.ts)
        └─ 실패 시 메모리 캐시(10분) → 로컬 스냅샷(data/snapshot/places.json) 폴백
```

- **판정·문장·대안 생성에는 LLM을 쓰지 않습니다.** LLM(`lib/extract/index.ts`, OpenAI)은 사용자가 구조화되지 않은 자유 텍스트(`text`/`itinerary_text`)를 보냈을 때 장소·시각을 뽑는 단계에서만 사용합니다.

---

## 실행 방법

### 1) 환경 변수 (`.env.local`)
`.env.example`을 복사해 `.env.local`을 만들고 필요한 키를 입력합니다.

| 변수 | 필수 여부 | 설명 |
| --- | --- | --- |
| `SEOUL_MCP_URL` | 선택 (기본값 있음) | 서울관광 MCP 주소 (기본: `https://mcp.sto.or.kr/mcp`) |
| `OPENAI_API_KEY` | 글 입력 시 필수 | 자유 텍스트 일정 추출(`lib/extract`)용 OpenAI API 키. `stops` 배열 입력·예시 일정은 키 없이 동작 |
| `MODEL_PRIMARY` | 선택 | 추출 1순위 모델명 (미설정 시 코드 기본값 사용) |
| `MODEL_FALLBACK` | 선택 | 1순위 실패 시 대체 모델명 |
| `DATA_GO_KR_KEY` | 공휴일 갱신 시 | 한국천문연구원 특일 정보 조회(`scripts/fetch-holidays.mjs`)용 키 |
| `ADMIN_KEY` | 운영자 API 시 필수 | `/admin` 및 `/api/admin/*` 인증용 비밀 키 (비어 있으면 항상 `401`) |

### 2) 설치·빌드·실행
Node.js 22 환경에서 실행합니다.

```bash
npm install
npm run build && npm run start
```

개발 서버 실행:
```bash
npm run dev
```

### 3) 외부 MCP 클라이언트 연결용 터널
로컬 서버(`http://localhost:3000`)를 외부 AI 클라이언트에 연결할 때는 HTTPS 터널을 사용합니다.

```bash
# Cloudflare Tunnel 예시
cloudflared tunnel --url http://localhost:3000
```

생성된 `https://<터널-주소>/api/mcp`를 외부 AI 클라이언트의 Streamable HTTP MCP 서버 주소로 등록합니다.

---

## MCP 연결 방법 및 도구 3종

- **엔드포인트**: `POST /api/mcp` (무상태 Streamable HTTP, `enableJsonResponse: true`, `GET`·`DELETE`는 `405 Method Not Allowed`)
- **연결 확인**:
  ```bash
  npm run mcp:list
  ```
- **도구 3개**: 모두 읽기 전용(`readOnlyHint: true`, `openWorldHint: true`)입니다. 임시 휴관 등록 같은 쓰기 기능은 MCP로 열지 않습니다.

### 1) `verify_itinerary`
날짜가 있는 서울 일정을 공식 데이터 기준으로 구간별 판정합니다. `stops`(권장, 1~12곳) 또는 `itinerary_text`(최대 8000자) 중 하나가 필요합니다.

- **입력 예**:
  ```json
  {
    "date": "2026-12-14",
    "lang": "ko",
    "stops": [
      { "place": "창덕궁", "start": "10:00", "stay_min": 120 },
      { "place": "인사동", "start": "12:30" },
      { "place": "경복궁", "start": "15:40", "stay_min": 90 },
      { "place": "광화문 마켓", "start": "19:00" }
    ]
  }
  ```
- **출력 예 (요약)**:
  ```json
  {
    "date": "2026-12-14",
    "weekday": "mon",
    "data_as_of": "2026-12-06",
    "mode": "live",
    "summary": { "ok": 1, "tight": 1, "conflict": 1, "unknown": 1 },
    "segments": [
      { "idx": 0, "place": { "query": "창덕궁", "cid": "KOP000295", "name_ko": "창덕궁", "match": "alias" }, "time": { "verdict": "conflict", "reason": "closed_weekday" }, "message": "창덕궁은 월요일 정기 휴무입니다." },
      { "idx": 1, "place": { "query": "인사동", "name_ko": "인사동", "match": "alias" }, "time": { "verdict": "unknown", "reason": "street" }, "message": "이 장소는 거리·지역이라 운영시간 판정을 하지 않습니다." },
      { "idx": 2, "place": { "query": "경복궁", "cid": "KOP000072", "name_ko": "경복궁", "match": "alias" }, "time": { "verdict": "tight", "reason": "cut_by_close", "slack_min": 115 }, "message": "입장 마감 16:00, 종료 17:00라 90분 관람이 빠듯합니다." },
      { "idx": 3, "place": { "query": "광화문 마켓", "cid": "KOP0rc1ic", "name_ko": "2026 광화문 마켓", "match": "alias" }, "time": { "verdict": "ok", "reason": "ok_event", "slack_min": 95 }, "message": "행사 기간(2026-12-11~2027-01-10) 중이며 오늘 17:30~22:00 운영합니다." }
    ],
    "next": "충돌 구간이 있습니다. suggest_fix를 segment_idx 0으로 호출하세요."
  }
  ```

### 2) `is_open`
특정 날짜·시각에 서울 명소 1곳의 운영 여부를 확인합니다.

- **입력 예**:
  ```json
  { "place": "창덕궁", "date": "2026-12-14", "lang": "ko" }
  ```
- **출력 예**:
  ```json
  {
    "open": false,
    "reason": "closed_weekday",
    "message": "창덕궁은 월요일 정기 휴무입니다.",
    "source": {
      "label": "서울관광재단 서울관광 MCP · 정답표 확인 2026-12-11",
      "cid": "KOP000295",
      "url": "https://royal.khs.go.kr/ROYAL/contents/R702000000.do",
      "as_of": "2026-12-06"
    }
  }
  ```

### 3) `suggest_fix`
`verify_itinerary`에서 충돌(`conflict`)이 나온 구간을 대상으로 날짜 이동(`swap_day`)과 근처 대체 장소(`replace_place`) 대안을 최대 2개까지 재검증해 돌려줍니다(`recheck.summary.conflict === 0`인 후보만 반환).

- **입력 예**:
  ```json
  {
    "date": "2026-12-14",
    "segment_idx": 0,
    "lang": "ko",
    "stops": [
      { "place": "창덕궁", "start": "10:00", "stay_min": 120 },
      { "place": "인사동", "start": "12:30" },
      { "place": "경복궁", "start": "15:40", "stay_min": 90 },
      { "place": "광화문 마켓", "start": "19:00" }
    ]
  }
  ```
- **출력 예 (요약)**:
  ```json
  {
    "candidates": [
      {
        "strategy": "swap_day",
        "date": "2026-12-16",
        "why": "일정 전체를 2026-12-16(수요일)로 옮기면 충돌이 없습니다.",
        "recheck": { "summary": { "ok": 2, "tight": 1, "conflict": 0, "unknown": 1 } }
      },
      {
        "strategy": "replace_place",
        "date": "2026-12-14",
        "why": "창덕궁 대신 국립민속박물관(약 1km, 그 시각 운영)으로 바꾸면 충돌이 없습니다.",
        "recheck": { "summary": { "ok": 2, "tight": 1, "conflict": 0, "unknown": 1 } }
      }
    ]
  }
  ```

---

## 판정 규칙과 기준값

### 판정 순서 (`lib/engine/checkOpen.ts`, `lib/engine/verifyDay.ts`)
1. 임시 휴관·임시 운영시간 (`var/exceptions.json`)
2. 행사 기간 (`period.start` ~ `period.end`)
3. 날짜 휴무 (`closed_dates`, `MM-DD`) 및 명절 휴무 확인 (`closed_lunar`)
4. 공휴일 규칙 (`holiday_rule`: `none` / `next_weekday_if_holiday` / `unknown`)
5. 정기 휴무 (`closed_weekdays`, `closed_nth_weekday`)
6. 시간제 관람 (`guided_only`, 예: 종묘 월·목·금)
7. 그날 운영시간 (`hours`)
8. 입장 마감 (`last_entry`) 및 운영 종료 밖 도착
9. 관람 중 종료 (`visit_start + stay_min > close` → `tight`)
10. 이전 장소에서의 이동시간 여유 (지각 `> 15분` → `conflict`, 여유 `< buffer` → `tight`)

날짜 요일 계산은 서버 시간대 오류를 막기 위해 `new Date(d + "T00:00:00Z").getUTCDay()`만 사용합니다.

### 기준값 (`lib/engine/config.ts`)

| 항목 | 상수 | 값 |
| --- | --- | --- |
| 지각 충돌 기준 | `LATE_CONFLICT_MIN` | `15`분 (계획 시각보다 15분 초과 늦으면 `conflict`) |
| 이동 여유 기준 | `BUFFER_MIN` | `tight`: `0`분 · `normal`: `10`분 · `relaxed`: `20`분 |
| 공식 정보 오래됨 기준 | `STALE_DAYS` | `90`일 (정답표 없는 장소에 `needs_update` 표시) |
| 기본 체류 시간 | `DEFAULT_STAY_MIN` | `60`분 |
| 이동 우회 계수 | `DETOUR` | `1.3` (직선거리 × 1.3) |
| 도보·대중교통 속도 | `WALK_KMH` / `TRANSIT_KMH` / `TRANSIT_OVERHEAD_MIN` | 도보 `4.5 km/h` · 대중교통 `20 km/h` + 기본 `10`분 |
| 도보 상한 거리 | `WALK_LIMIT_KM` | `more`: `2.0 km` · `normal`: `1.2 km` · `less`: `0.6 km` |
| 입력·속도 제한 | `LIMITS` | `MAX_STOPS`: `12`곳 · `MAX_TEXT`: `8000`자 · `MAX_PLACE_LEN`: `100`자 · `RATE_PER_MIN`: `30`회/분 |
| 외부 호출 타임아웃 | `TIMEOUT_MS` | `SEOUL`: `3000`ms · `LLM`: `8000`ms |
| 공식 데이터 캐시 수명 | `CACHE_TTL_MS` | `600000`ms (10분) |
| 식품 인허가 폐업 기준 | `LICENSE` | `CLOSED_SINCE`: `2022-01-01` 이후 폐업 · `MIN_OPEN_DAYS`: `180`일 |

---

## 데이터 출처와 이용 조건

1. **서울관광재단 서울관광 MCP** (`https://mcp.sto.or.kr/mcp`)
   - 비짓서울(VisitSeoul) 공식 관광지·축제·식당·쇼핑 데이터(`search_contents`, `get_content_detail`).
   - 장애 대비 로컬 스냅샷: `data/snapshot/places.json` (**15곳**, `npm run snapshot`으로 갱신).
   - 정답표: `data/answers.json` (**12곳** 수록, 이 중 **11곳** 공식 누리집 대조 완료 `verified_at` 기록, **1곳** 미대조 `북촌한옥마을`). 별칭 목록 `data/places.json`(**16곳**, `cid` 보유 **15곳** + 거리·지역 `인사동` 1곳).
2. **한국천문연구원 특일 정보 (공공데이터포털)**
   - `data/holidays.json` (**25일**, `2026-12-25` ~ `2027-12-27`, `scripts/fetch-holidays.mjs`로 갱신).
3. **이동시간 추정식**
   - 외부 길찾기 API 대신 좌표 간 대원 거리(`haversineKm`) × `1.3` 우회 계수와 도보/대중교통 평균 속도로 계산한 추정값입니다.
4. **서울 열린데이터광장 식품 인허가 정보 3종 (선택 기능, L1·L2)**
   - 대상 데이터: 서울시 일반음식점(`OA-16094`), 휴게음식점(`OA-16095`), 제과점영업(`OA-16084`) 인허가 CSV.
   - 색인 생성 방법 (`data/raw/`와 `data/license/`는 용량이 커서 git 제외):
     1. 서울 열린데이터광장에서 3종 CSV를 내려받아 `data/raw/` 폴더에 둡니다(파일명에 `일반음식점`/`16094`, `휴게음식점`/`16095`, `제과점`/`16084` 포함).
     2. 아래 명령으로 `data/license/index.json`을 생성합니다.
        ```bash
        npm run license:build
        ```
   - 색인 파일이 없는 환경에서는 인허가 조회를 자동으로 건너뛰고 정상 동작합니다.

---

## 개인정보 보호

- **일정 원문(`text`/`itinerary_text`), IP 주소, 전체 시각표는 파일이나 로그에 저장하지 않습니다.**
- 속도 제한용 클라이언트 키(`x-forwarded-for` 첫 값, 없으면 `"local"`)는 서버 메모리(`lib/store/rate.ts`)에서만 1분 창으로 집계하고 디스크에 쓰지 않습니다.
- 판정 통계 로그(`var/verdicts.jsonl`, git 제외)에는 구간별로 아래 9개 필드만 저장합니다:
  `ts`, `client`, `date`, `cid`, `key`, `verdict`, `reason`, `fact`, `query`
  - `query`는 공식 데이터에 연결되지 않은 구간(`match === "none"`)일 때만 장소 이름 앞 **40자**까지 기록하며, 연결된 장소는 `null`로 남깁니다.

---

## 보안

- **비밀 키 관리**: API 키와 `ADMIN_KEY`는 `.env.local`에만 두며(`.gitignore`로 `.env*` 제외, `.env.example`만 추적), 코드·클라이언트 번들·로그·오류 응답에 노출하지 않습니다.
- **관리자 인증**: `/api/admin/exceptions`, `/api/admin/backlog`는 모든 요청에서 `x-admin-key` 헤더와 `process.env.ADMIN_KEY`를 SHA-256 해시 후 `crypto.timingSafeEqual`로 상수 시간 비교합니다. `ADMIN_KEY`가 비어 있으면 항상 `401 UNAUTHORIZED`를 반환합니다.
- **속도·크기 제한**: `/api/mcp`, `/api/verify`, `/api/fix`, `/api/is-open` 진입부에서 1분 30회 초과 시 `429 RATE_LIMIT`, POST 본문 100KB 초과 또는 `text` 8000자·`stops` 12곳 초과 시 `413 TOO_LONG`을 반환합니다. 오류 응답에는 스택 트레이스나 내부 파일 경로를 포함하지 않습니다.
- **프롬프트 인젝션 방어 및 실측 결과 (`docs/injection-results.md`, `docs/security-check.md`)**:
  - `lib/extract/index.ts`는 입력 글의 `<data>`/`</data>` 태그를 `‹data›`로 치환해 경계 탈출을 차단하며, 판정 엔진은 LLM 출력이 아니라 공식 데이터 규칙으로만 판정합니다.
  - A6 인젝션 10건(`I-01`~`I-10`) GPT 실측에서 **10/10 통과**(모두 기대 장소 4곳과 `[conflict, unknown, tight, ok]` 유지)를 확인했고, `docs/security-check.md`에서 식별된 미흡·주의 항목(속도 제한, 관리자 API 상수 시간 비교, `/api/verify` 8000자·100KB 제한, `is_open` 콘솔 로그 제거)을 F11에서 모두 반영했습니다.

---

## 한계

- **정답표 범위**: 운영시간·휴무·공휴일·시간제 관람 규칙이 구조화된 정답표(`data/answers.json`)는 현재 **12곳**(공식 누리집 대조 완료 **11곳**)입니다. 이 밖의 장소는 서울관광 공식 원문만 보여 주고 운영시간 판정은 `unknown`(확인 필요)으로 남깁니다.
- **이동시간 추정**: 실제 대중교통 환승·배차·교통 체증을 반영하지 않은 좌표 기반 추정식입니다.
- **공식 데이터 미등록 장소**: 비짓서울 공식 데이터에 없는 소규모 상점·신규 장소·거리/동네(예: `인사동`, `명동`)는 운영시간을 확정할 수 없습니다.
- **식당·카페 인허가 확인 한계**:
  - 사업장명(상호)이 인허가 데이터의 상호와 정규화 후 일치할 때만 확인할 수 있으며, **영문 이름만 입력하면 찾지 못합니다.**
  - **"폐업 등록"** 판정은 기존 상호로 폐업한 뒤 상호를 바꿔 다시 인허가를 받았거나 지점이 이전한 경우를 구분하지 못할 수 있습니다.
  - 2글자 이하 이름·지명 끝말·동네 이름(예: 명동·홍대·이태원)은 동명 가게 오판정을 막기 위해 인허가 조회를 하지 않습니다.

---

## 테스트 실행 방법

```bash
# 단위·통합 테스트 (Vitest)
npm test

# 프로덕션 빌드 및 TypeScript 검사
npm run build

# 실행 중인 서버(기본 http://localhost:3000) 대상 HTTP 스모크 검증 (S1~S4, MCP, 결정성, /api/is-open, /api/fix, /api/admin)
node --env-file=.env.local scripts/smoke.mjs

# MCP 도구 목록 검증
npm run mcp:list
```

- **현재 테스트 통과 현황 (`npm test`)**: **22개 테스트 파일, 362개 테스트 전부 통과**
- **운영자용 매뉴얼**: [docs/운영-매뉴얼.md](docs/운영-매뉴얼.md)
