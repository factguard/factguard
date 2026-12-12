# 서울 팩트가드 (Seoul FactGuard)

외부 AI가 작성한 서울 여행 일정을 **서울관광재단 공식 데이터(서울관광 MCP)**와 **결정론적 규칙 엔진**으로 판정(`ok` / `tight` / `conflict` / `unknown`)하고, 충돌 구간에 재검증된 대안을 제시해 주는 **검증 MCP 서버 + 웹 UI** 프로젝트입니다.

- **핵심 원칙**: 판정·문장·대안 생성에는 LLM을 사용하지 않습니다. LLM(OpenAI GPT)은 자유 텍스트 일정(`text` / `itinerary_text`)을 구조화(`Stop[]`)하는 추출 단계(`lib/extract/`)에만 한정합니다.
- **최신 지원 기능**: 여러 날 일정(최대 60곳 · 하루 12곳), 날짜별 병렬 추출(M1b), 영문 장소 검색 및 `ENP → KOP` CID 자동 연결, 24시간·상시개방 판정, 종묘 시간제 관람 요청 언어 우선 정렬(M8), 서울시 식품 인허가 폐업 조회(L1·L2).

---

## 목차
1. [기술 스택 · 사용 언어 및 도구](#1-기술-스택--사용-언어-및-도구)
2. [전체 아키텍처](#2-전체-아키텍처)
3. [디렉터리 구조 한눈에 보기](#3-디렉터리-구조-한눈에-보기)
4. [폴더별 · 파일별 상세 안내](#4-폴더별--파일별-상세-안내)
   - [루트 설정 · 문서 파일](#루트-설정--문서-파일)
   - [`app/` — Next.js App Router 화면 · API 엔드포인트](#app--nextjs-app-router-화면--api-엔드포인트)
   - [`components/` — React UI 컴포넌트](#components--react-ui-컴포넌트)
   - [`lib/` — 핵심 비즈니스 로직 · 판정 엔진 · MCP 도구](#lib--핵심-비즈니스-로직--판정-엔진--mcp-도구)
   - [`data/` — 정적 기준 데이터 · 스냅샷 · 목업](#data--정적-기준-데이터--스냅샷--목업)
   - [`prompts/` — 프롬프트 원문 · MCP 서버 안내문](#prompts--프롬프트-원문--mcp-서버-안내문)
   - [`scripts/` — 운영 · 데이터 구축 · 스모크 검증 스크립트](#scripts--운영--데이터-구축--스모크-검증-스크립트)
   - [`tests/` — Vitest 단위 · 통합 · 보안 테스트 (37개 파일 · 641건)](#tests--vitest-단위--통합--보안-테스트-37개-파일--641건)
   - [`docs/` — 운영 매뉴얼 · 보안 점검 · 공식 API 참고 응답](#docs--운영-매뉴얼--보안-점검--공식-api-참고-응답)
   - [`public/` · `var/` — 정적 아이콘 및 런타임 파일](#public--var--정적-아이콘-및-런타임-파일)
5. [실행 방법](#5-실행-방법)
6. [MCP 연결 방법 및 도구 3종](#6-mcp-연결-방법-및-도구-3종)
7. [판정 규칙과 기준값](#7-판정-규칙과-기준값)
8. [데이터 출처와 이용 조건](#8-데이터-출처와-이용-조건)
9. [개인정보 보호 및 보안](#9-개인정보-보호-및-보안)
10. [한계 및 테스트 실행](#10-한계-및-테스트-실행)

---

## 1. 기술 스택 · 사용 언어 및 도구

| 영역 | 사용 언어 · 도구 | 버전 | 역할 |
| --- | --- | --- | --- |
| **런타임** | Node.js (내장 `fetch`, `node:fs`, `node:crypto`) | `22.x` | 서버 실행 및 독립 `.mjs` 운영 스크립트 구동 |
| **주 언어** | TypeScript (strict 모드) | `^5` | `app/`, `components/`, `lib/`, `tests/` 전체 정적 타입 검사 |
| **웹 프레임워크** | Next.js (App Router, Turbopack, `cacheComponents`) | `16.5.1` | 웹 UI(`/`, `/admin`) 및 HTTP·MCP 라우트 핸들러(`/api/*`) |
| **UI · 스타일** | React · Tailwind CSS (`@tailwindcss/turbopack`) | React `19.3.1` · Tailwind `4.3.3` | 결과 타임라인, 근거 패널, 대안 카드, 관리자 화면 렌더링 |
| **MCP 서버** | `@modelcontextprotocol/sdk` | `^1.32.2` | 무상태 Streamable HTTP MCP 서버 (`McpServer.registerTool`) |
| **스키마 검증** | Zod | `^4.6.7` | API 입력, MCP 도구 인자, JSON 데이터·외부 응답 런타임 검증 |
| **테스트** | Vitest | `^5.1.2` | 단위·통합·인젝션 테스트 (`tests/**/*.test.ts`, 37개 파일 641건) |
| **코드 품질** | ESLint (`eslint-config-next`) | `^10` | Next.js Core Web Vitals + TypeScript 린트 검사 |
| **좌표 변환** | `proj4` (devDependency) | `^2.23.0` | 서울시 인허가 CSV의 중부원점(TM) 좌표를 WGS84 위경도로 변환 |
| **MCP 검사 · SBOM** | `@modelcontextprotocol/inspector` · `@cyclonedx/cyclonedx-npm` | `^2.13.0` · `^7.0.1` | MCP 도구 목록 CLI 검증(`npm run mcp:list`) 및 `sbom.json` 생성 |
| **외부 데이터 · API** | 서울관광 MCP (`mcp.sto.or.kr`) · OpenAI Chat Completions · 공공데이터포털 · 서울 열린데이터광장 | HTTP JSON-RPC / REST | 공식 관광 데이터 조회, 자유 글 추출(선택), 공휴일·식품 인허가 데이터 |

---

## 2. 전체 아키텍처

```text
외부 AI (Claude / ChatGPT 등 MCP 클라이언트) 또는 웹 화면 (/, /admin)
        │  Streamable HTTP (POST /api/mcp) / REST (/api/verify, /api/fix, /api/is-open)
        ▼
입구 계층 (app/api/**) ── 속도 제한·본문 크기 제한(lib/store/rate.ts) · 관리자 인증(lib/store/adminAuth.ts)
        ▼
MCP 도구 · 서비스 조립 (lib/tools.ts → lib/service.ts)
        ├── 글 추출(선택): lib/extract/{split,index,date,clean}.ts  ← OpenAI GPT 사용 유일 영역
        ├── 장소 연결:     lib/link/index.ts  (별칭 → 서울관광 ko/en 검색 → ENP→KOP 치환)
        ├── 인허가 조회:   lib/license/index.ts (식당·카페 영업/폐업 색인, 선택)
        └── 이동시간 추정: lib/travel/estimate.ts (대원 거리 × 우회계수 1.3)
        ▼
결정론적 판정 엔진 (lib/engine/checkOpen.ts · verifyDay.ts · lib/fix/index.ts · lib/text/index.ts)
        │  기준 데이터: data/answers.json · data/holidays.json · var/exceptions.json
        ▼
서울관광 MCP 클라이언트 (lib/official/seoul.ts → https://mcp.sto.or.kr/mcp)
        └─ 장애 시 메모리 캐시(10분) → 로컬 스냅샷(data/snapshot/places.json) 폴백
```

---

## 3. 디렉터리 구조 한눈에 보기

```text
factguard/
├── app/                     # Next.js App Router 페이지 및 API 라우트 핸들러 (TS/TSX/CSS)
│   ├── admin/               # 운영자용 임시 휴관 등록·보강 목록 화면 (/admin)
│   └── api/                 # REST API 및 Streamable HTTP MCP 엔드포인트 (/api/*)
├── components/              # 재사용 가능한 React UI 컴포넌트 (TSX)
├── lib/                     # 핵심 도메인 로직 (TS)
│   ├── data/                # JSON·임시 휴관 파일 로더 및 Zod 검증
│   ├── engine/              # 순수 함수 판정 엔진 및 공용 기준값(config.ts)
│   ├── extract/             # 자유 일정 글 분할·GPT 추출·날짜 해석·이름 정제
│   ├── fix/                 # 충돌 구간 대안(날짜 이동·근처 대체) 생성
│   ├── license/             # 서울시 식품 인허가 색인 조회 (식당·카페)
│   ├── link/                # 장소명 → 공식 CID 연결 (한·영 검색 지원)
│   ├── official/            # 서울관광 MCP HTTP 클라이언트·캐시·스냅샷 폴백
│   ├── store/               # 관리자 인증·판정 로그·보강 목록 집계·속도 제한
│   ├── text/                # 판정 문장 템플릿 렌더러 (ko/en, 조사 처리, 회차 정렬)
│   └── travel/              # 좌표 기반 도보·대중교통 이동시간 추정
├── data/                    # 정적 기준 JSON (장소 별칭·정답표·공휴일·스냅샷·목업)
├── prompts/                 # LLM 추출 프롬프트 및 MCP 서버 안내문 (Markdown)
├── scripts/                 # Node 22 ESM 운영·데이터 구축·스모크 스크립트 (.mjs)
├── tests/                   # Vitest 단위·통합·보안 테스트 스위트 (37개 파일)
├── docs/                    # 운영 매뉴얼, 보안 점검, 인젝션 실측, 공식 MCP 참고 응답
├── public/                  # Next.js 기본 정적 SVG 아이콘
└── var/                     # (git 제외) 실행 중 생성되는 임시 휴관·판정 통계 로그
```

---

## 4. 폴더별 · 파일별 상세 안내

### 루트 설정 · 문서 파일

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `package.json` | JSON / npm | 의존성 목록 및 `dev`, `build`, `test`, `lint`, `smoke`, `snapshot`, `mcp:list`, `sbom`, `license:build` 스크립트 정의 |
| `package-lock.json` | JSON / npm | 정확한 의존성 트리 고정(재현 가능한 빌드 및 SBOM 기준) |
| `next.config.ts` | TypeScript / Next.js | `cacheComponents: true`, `partialPrefetching: true`, Turbopack CSS 로더(`@tailwindcss/turbopack`) 설정 |
| `tsconfig.json` | JSON / TypeScript | `strict: true`, `ES2017`, `bundler` 모듈 해석 및 `@/*` 경로 별칭 설정 |
| `vitest.config.ts` | TypeScript / Vitest | `node` 테스트 환경, `@` 경로 별칭, `tests/**/*.test.ts` 포함 규칙 설정 |
| `eslint.config.mjs` | ESM JS / ESLint | `eslint-config-next/core-web-vitals` 및 `typescript` 규칙 적용 |
| `.env.example` | Env | 로컬 실행에 필요한 환경 변수 키 목록 예시 (비밀값 미포함) |
| `.gitignore` | Git | `.env*`, `.next/`, `data/raw/`, `data/license/`, `var/` 등 대용량·민감 파일 추적 제외 |
| `sbom.json` | CycloneDX JSON | `npm run sbom`으로 생성한 프로젝트 소프트웨어 자재 명세서(SBOM) |
| `README.md` | Markdown | 프로젝트 전체 개요, 구조, 파일 안내, 실행·보안·테스트 가이드 |
| `AGENTS.md` · `CLAUDE.md` | Markdown | AI 코딩 도구 및 팀 작업 규칙(폴더 담당, 판정 순서, 금지 사항, 커밋 규칙) |
| `CONTRIBUTING.md` | Markdown | 브랜치 전략, PR 절차, 협업 규칙 안내 |
| `.github/pull_request_template.md` | Markdown / GitHub | PR 작성 시 사용하는 표준 체크리스트 템플릿 |

---

### `app/` — Next.js App Router 화면 · API 엔드포인트

> Next.js 16 App Router (`cacheComponents: true` 환경)로 작성되어 있으며, 라우트 파일에 `export const runtime` / `dynamic`을 선언하지 않습니다.

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `app/layout.tsx` | TSX / Next.js · Google Fonts | 전체 HTML 루트 레이아웃, Geist 폰트 및 메타데이터 설정 |
| `app/globals.css` | CSS / Tailwind CSS v4 | 전역 스타일 및 Tailwind CSS 진입점 |
| `app/page.tsx` | TSX / React (`"use client"`) | 메인 일정 검증 화면(`/`). 일정 입력·예시 실행·옵션 변경·날짜별 타임라인·고치기 대안 적용 상태 관리 |
| `app/admin/page.tsx` | TSX / React (`"use client"`) | 운영자 화면(`/admin`). `x-admin-key` 인증 후 임시 휴관·임시 운영시간 등록/삭제 및 보강 목록 CSV 내려받기 |
| `app/api/mcp/route.ts` | TS / `@modelcontextprotocol/sdk` | **MCP 본체 엔드포인트(`POST /api/mcp`)**. 요청마다 `McpServer` + `WebStandardStreamableHTTPServerTransport`를 생성해 무상태 JSON 응답 반환(`GET`·`DELETE`는 자동 `405`). 속도·100KB 크기 제한 적용 |
| `app/api/verify/route.ts` | TS / Next.js · Zod | 웹 화면용 일정 검증 API(`POST /api/verify`). `stops` 또는 `text`/`itinerary_text` 수신, 100KB·8000자·속도 제한 후 `lib/service.verify()` 호출 |
| `app/api/fix/route.ts` | TS / Next.js · Zod | 충돌 구간 대안 추천 API(`POST /api/fix`). `lib/service.suggestFix()` 호출 후 재검증된 대안 반환 |
| `app/api/is-open/route.ts` | TS / Next.js | 단일 장소 운영 여부 조회 API(`GET /api/is-open?place=&date=&time=&lang=`). `lib/service.isOpenByName()` 호출 |
| `app/api/admin/exceptions/route.ts` | TS / Next.js · Zod | 운영자 임시 휴관·임시 운영시간 관리 API(`GET` / `POST` / `DELETE`). `isAdminAuthorized` 상수시간 인증 후 `var/exceptions.json` 갱신 |
| `app/api/admin/backlog/route.ts` | TS / Next.js | 운영자 보강 목록 조회 API(`GET`, JSON/CSV). `var/verdicts.jsonl`에서 미연결·오래된 장소 집계 반환 |
| `app/favicon.ico` | ICO | 브라우저 파비콘 |

---

### `components/` — React UI 컴포넌트

> 화면 계층은 **판정을 다시 계산하지 않고**, 서버가 내려준 `VerifyResult`와 `lib/ui.ts`의 변환 함수만 사용해 렌더링합니다.

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `components/InputPanel.tsx` | TSX / React | 일정 글 입력창(8000자 카운터), 날짜 선택, 예시 일정(S1~S4) 원클릭 실행 버튼 |
| `components/OptionsBar.tsx` | TSX / React | 이동 여유(`tight` / `normal` / `relaxed`)와 걷기 선호(`more` / `normal` / `less`) 전환 바 |
| `components/Timeline.tsx` | TSX / React | 여러 날 일정을 날짜별 그룹으로 묶어 `SummaryBar`, `Warnings`, `SegmentRow`, `FixCards`를 조합 출력 |
| `components/SummaryBar.tsx` | TSX / React | 판정 요약 개수(`ok` · `tight` · `conflict` · `unknown` · 거리·지역 분리), 데이터 기준일, live/cache/snapshot 모드 안내 |
| `components/SegmentRow.tsx` | TSX / React | 개별 방문 구간 카드. 계획·예상 도착 시각, 체류 시간, 이전 구간 이동시간, 상태 배지, 근거 펼치기 토글, 고치기 버튼 |
| `components/StatusDot.tsx` | TSX / React | 색 점 + 판정 텍스트 배지 (색각 접근성을 위해 항상 텍스트 병기) |
| `components/EvidencePanel.tsx` | TSX / React | 구간 클릭 시 펼쳐지는 근거 패널. 공식 출처(CID·URL·기준일), 오늘 운영시간, 주의 메모 표시 |
| `components/FixCards.tsx` | TSX / React | `suggest_fix` 대안 카드 목록(날짜 이동 / 근처 대체 장소) 및 재검증 결과 적용 버튼 |
| `components/Warnings.tsx` | TSX / React | 글 추출·날짜 해석 과정에서 발생한 경고(`extraction_warnings`) 노란 안내 상자 |

---

### `lib/` — 핵심 비즈니스 로직 · 판정 엔진 · MCP 도구

#### 최상위 조립 · 공통 타입 · 화면 어댑터

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `lib/types.ts` | TypeScript | 프로젝트 전역 공용 타입 계약(`Stop`, `Linked`, `OfficialPlace`, `Answer`, `Segment`, `VerifyResult`, `FixCandidate`, `LicenseIndex`, `ApiError` 등) |
| `lib/service.ts` | TypeScript | 핵심 오케스트레이터(`verify`, `isOpenByName`, `suggestFix`). 입력 검증(`validateStops`: 전체 60곳·하루 12곳·체류 5~720분), 글 추출, 장소 연결, 한·영 지역명(`street`) 판별, 인허가 조회, 날짜별 `verifyDay` 호출, 문장 렌더링, 로그 기록 조립 |
| `lib/tools.ts` | TS / `@modelcontextprotocol/sdk` · Zod | MCP 도구 3종(`verify_itinerary`, `is_open`, `suggest_fix`)을 `McpServer.registerTool`로 등록하고 입력 스키마와 읽기 전용 어노테이션(`readOnlyHint: true`) 정의 |
| `lib/api.ts` | TS / Fetch API | 웹 브라우저에서 `/api/verify`, `/api/fix`, `/api/admin/*` 호출 클라이언트 (`NEXT_PUBLIC_USE_MOCK=1`이면 `data/mock/` 반환) |
| `lib/ui.ts` | TypeScript | API 응답을 화면용 라벨·색상·날짜별 그룹·근거 항목으로 변환하는 순수 표시 함수 모음 |
| `lib/samples.ts` | TypeScript | 시연·검증용 대표 일정 샘플 4종(`S1`~`S4`) 정의 |

#### `lib/engine/` — 결정론적 판정 엔진 (순수 함수)

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `lib/engine/config.ts` | TypeScript | **단일 기준값 저장소**. 지각 충돌(`15분`), 이동 여유(`0/10/20분`), 우회 계수(`1.3`), 도보/대중교통 속도, 입력 상한(`MAX_STOPS: 60`, `MAX_STOPS_PER_DAY: 12`, `STAY_MIN: 5`, `STAY_MAX: 720`, `MAX_TEXT: 8000`, `RATE_PER_MIN: 30`), 타임아웃(`SEOUL: 3000ms`, `LLM: 25000ms`), 캐시 TTL(`10분`), 인허가 기준 보관 |
| `lib/engine/checkOpen.ts` | TypeScript | 단일 장소·날짜·도착 시각의 운영 여부 판정 순수 함수. UTC 요일(`getUTCDay`)과 분 단위 비교만 사용. 임시 휴관 → 행사 기간 → 날짜·명절 휴무 → 공휴일 규칙 → 정기 휴무 → 시간제 관람 → 운영시간/24시간 상시개방 → 입장 마감 → 관람 중 종료 순으로 판정 |
| `lib/engine/verifyDay.ts` | TypeScript | 하루 단위 일정 배열(`DayItem[]`)을 순서대로 순회하며 이동시간 누적, 예상 도착 시각 계산, 체류 시간(미입력 시 다음 일정 간격 반영 M7), 시각 역전/겹침 처리, `checkOpen` 결합을 수행 |

#### `lib/official/` — 서울관광 MCP 클라이언트

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `lib/official/seoul.ts` | TS / Fetch · Zod | `https://mcp.sto.or.kr/mcp` JSON-RPC + SSE 응답 파서. `callSeoulTool`, `getPlace`(10분 캐시 → 2회 시도 → 로컬 스냅샷 폴백), `searchPlaces`(한국어/영어 `language` 옵션 지원), `getKoCid`(`ENP...` → `langCids.ko` `KOP...` 변환 및 캐시) 제공 |

#### `lib/link/` — 장소 연결

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `lib/link/index.ts` | TypeScript | 입력 장소명을 공식 CID에 연결(`linkPlace`, 10분 캐시). `normalizeName`(괄호·공백·하이픈·영문 관사 `the`·구두점 정규화) 기반으로 **① 별칭 완전일치 → ② 서울관광 MCP 검색(한글 `ko` / 영문 `en` + `ENP→KOP` 치환) 완전일치 → ③ 별칭 포함일치 → ④ `none`** 순으로 매칭 |

#### `lib/extract/` — 자유 일정 글 추출 (LLM 유일 사용 영역)

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `lib/extract/index.ts` | TS / OpenAI API · Zod | `prompts/extract.md`와 strict `json_schema`로 OpenAI Chat Completions 호출(`PRIMARY` 1회 재시도 → `FALLBACK`). `<data>` 경계 태그 무력화(프롬프트 인젝션 방어), 원문 포함 여부 검증(환각 차단), 연속 동일 장소 병합, 60곳 상한 절단, 누락 감시 경고 생성, SHA-256 메모리 캐시 |
| `lib/extract/split.ts` | TypeScript | 여러 날 일정 글을 날짜 머리글 기준으로 분할(M1b)해 최대 동시 4개씩 GPT 병렬 호출할 수 있게 청크 생성 |
| `lib/extract/date.ts` | TypeScript | 추출된 `"YYYY-MM-DD"` / `"MM-DD"`와 요일 코드를 UTC 기준으로 실제 날짜로 확정하고, 글에 적힌 요일과 실제 요일이 다르면 경고 생성(M1) |
| `lib/extract/clean.ts` | TypeScript | 추출된 장소명에서 뒤의 활동어(`점심`, `관람`, `산책` 등)와 불필요한 이동 줄을 코드 규칙으로 정제(M1c) |

#### `lib/fix/` · `lib/travel/` · `lib/license/` · `lib/text/`

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `lib/fix/index.ts` | TypeScript | 충돌 구간에 대해 **날짜 이동(`swap_day`)** 및 **근처 대체 장소(`replace_place`)** 후보 계획을 생성하는 순수 함수(실제 재검증은 `lib/service.ts`에서 수행) |
| `lib/travel/estimate.ts` | TypeScript | 두 위경도 좌표 간 대원 거리(`haversineKm`) × 우회 계수(`1.3`)와 `walking` 선호도에 따라 도보/대중교통 이동시간(분)을 계산하는 순수 함수 |
| `lib/license/index.ts` | TS / `node:fs` | 서울시 식품 인허가 색인(`data/license/index.json`)을 메모리에 1회 적재해 식당·카페의 영업·폐업 등록 상태를 판별(`lookupLicense`, `applyLicense`). 엄격한 정규화 완전 일치로만 폐업 판정 |
| `lib/text/index.ts` | TypeScript | 28종 코드(`ReasonCode` 25 + 고치기 3)의 한국어·영어 판정 문장 템플릿 렌더러. 한국어 받침별 조사 자동 선택(`은/는`·`이/가`·`을/를`·`으로/로`), 영어 장소명 매핑, 종묘 시간제 관람 `slots` 요청 언어 우선 정렬(M8) 담당 |

#### `lib/data/` · `lib/store/` — 파일 저장 · 인증 · 로그 · 속도 제한

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `lib/data/index.ts` | TS / `node:fs` · Zod | `data/places.json`, `data/answers.json`, `data/holidays.json`, `var/exceptions.json`을 `mtime` 기반 캐시로 안전하게 로드·검증하고 임시 휴관을 원자적(`tmp → rename`)으로 저장 |
| `lib/store/adminAuth.ts` | TS / `node:crypto` | `x-admin-key`와 `process.env.ADMIN_KEY`를 SHA-256 해시 후 `crypto.timingSafeEqual`로 상수시간 비교 |
| `lib/store/rate.ts` | TypeScript | 슬라이딩 윈도우(1분 30회) 메모리 속도 제한(`allow`) 및 POST 요청 본문 100KB 상한 검사(`readTextWithinLimit`, `isBodyTooLarge`) |
| `lib/store/log.ts` | TS / `node:fs` | 판정 결과를 `var/verdicts.jsonl`에 구간별 1줄씩 기록(일정 원문·IP 미저장, 미연결 장소명만 40자 이내 기록) |
| `lib/store/backlog.ts` | TS / `node:fs` | `var/verdicts.jsonl`을 집계해 미연결(`not_linked`)·정보 오래됨(`needs_update`) 장소 보강 목록 및 CSV 생성 |

---

### `data/` — 정적 기준 데이터 · 스냅샷 · 목업

| 파일 | 형식 | 기능 및 역할 |
| --- | --- | --- |
| `data/places.json` | JSON | 주요 서울 장소 **17곳**의 한·영 별칭, 공식 CID(`cid` 보유 16곳 + 거리형 `인사동` 1곳), 그룹, 좌표, 자치구 정보 |
| `data/answers.json` | JSON | 주요 **12곳**(공식 누리집 대조 완료 **11곳**)의 월별 운영시간·입장 마감·정기 휴무·공휴일 규칙·종묘 시간제 관람 회차 정답표 |
| `data/holidays.json` | JSON | 한국천문연구원 특일 기준 법정 공휴일·대체공휴일 **25일** (`2026-12-25` ~ `2027-12-27`) |
| `data/snapshot/places.json` | JSON | 서울관광 MCP 장애·오프라인 시 폴백용 공식 상세 스냅샷 (**15곳**, `npm run snapshot`으로 갱신) |
| `data/mock/verify-monday.json` · `fix-monday.json` | JSON | `NEXT_PUBLIC_USE_MOCK=1` UI 개발·시연용 목업 응답 데이터 |
| `data/raw/` · `data/license/index.json` | CSV / JSON (git 제외) | 서울 열린데이터광장 식품 인허가 원본 CSV 3종 및 `npm run license:build`로 생성한 색인 파일 |

---

### `prompts/` — 프롬프트 원문 · MCP 서버 안내문

| 파일 | 형식 | 기능 및 역할 |
| --- | --- | --- |
| `prompts/extract.md` | Markdown | `lib/extract/index.ts`가 OpenAI system prompt로 읽는 일정 추출 규칙·예시 원문(인젝션 무시, 날짜 머리글, 대표 방문지 규칙) |
| `prompts/server-instructions.md` | Markdown | `app/api/mcp/route.ts`가 MCP `instructions`로 외부 AI 클라이언트에 전달하는 도구 사용·출처 인용 안내문 |

---

### `scripts/` — 운영 · 데이터 구축 · 스모크 검증 스크립트

> 모든 스크립트는 프로젝트 TS를 import하지 않고 **Node.js 22 네이티브 ESM(`.mjs`) + 내장 `fetch`**로 독립 실행됩니다.

| 파일 | 언어 · 도구 | 기능 및 역할 |
| --- | --- | --- |
| `scripts/smoke.mjs` | ESM JS / Node `fetch` | 실행 중인 서버 대상 E2E HTTP 스모크 테스트 (`S1`~`S3`, MCP `verify_itinerary`, 3회 결정성, `/api/is-open`, `/api/fix`, `/api/admin` 임시 휴관, `license S4`, 여러 날 `multiday S5` · 선택 글 입력 `S5-text`) |
| `scripts/snapshot.mjs` | ESM JS / Node `fetch` | `data/places.json`의 CID를 서울관광 MCP에서 받아 `data/snapshot/places.json`에 병합 저장 (`npm run snapshot`) |
| `scripts/fetch-holidays.mjs` | ESM JS / Node `fetch` | 공공데이터포털 한국천문연구원 특일 API로 `data/holidays.json` 갱신 |
| `scripts/build-license-index.mjs` | ESM JS / `node:fs` | `data/raw/`의 식품 인허가 CSV 3종을 읽어 `data/license/index.json` 생성 (`npm run license:build`) |
| `scripts/license-index-lib.mjs` | ESM JS / `proj4` | 인허가 CSV 파싱, 상호 정규화, TM→WGS84 좌표 변환, 색인 생성 순수 함수 모음 |
| `scripts/injection-live.mjs` | ESM JS / Node `fetch` | 실행 중인 `/api/verify`에 프롬프트 인젝션 공격 12건(단일 10 + 다일 2)을 실측하고 `docs/injection-results.md` 표 생성 |

---

### `tests/` — Vitest 단위 · 통합 · 보안 테스트 (37개 파일 · 641건)

| 영역 | 테스트 파일 | 검증 내용 |
| --- | --- | --- |
| **판정 엔진** | `checkOpen.test.ts`, `checkOpenRules.test.ts`, `checkOpen-always.test.ts`, `verifyDay.test.ts`, `verifyDay-gap.test.ts`, `verifyDay-order.test.ts`, `answers-real.test.ts`, `travel.test.ts` | 휴무·공휴일·입장 마감·종묘 시간제·24시간 상시개방·이동시간·체류 간격(M7)·시각 역전/겹침·실제 정답표 대조 |
| **일정 글 추출 · 보안** | `extract.test.ts`, `extract-date.test.ts`, `extract-merge.test.ts`, `extract-split.test.ts`, `extract-clean.test.ts`, `injection.test.ts`, `fixtures/injections.ts` | OpenAI 호출·폴백·캐시·60곳 절단, 날짜·요일 해석(M1), 연속 장소 병합, 다일 분할 병렬 호출(M1b), 장소명 정제(M1c), 프롬프트 인젝션 방어 |
| **장소 연결 · 다국어** | `link.test.ts`, `link-english.test.ts`, `alias-yongridan.test.ts`, `bilingual.test.ts`, `official.test.ts` | 별칭·한/영 서울관광 MCP 검색, `ENP→KOP` 치환, 영문 관사·구두점 정규화, 공식 클라이언트 캐시·스냅샷 폴백 |
| **서비스 · 대안 추천** | `service.test.ts`, `service-multiday.test.ts`, `service-fixday.test.ts`, `service-fixguard.test.ts`, `service-english-area.test.ts`, `service-landmark-not-street.test.ts`, `fix.test.ts`, `text-wire.test.ts` | 다일 검증(전체 60·하루 12), `date` 생략, 대안 추천·비충돌 가드, 영문 지역명/랜드마크 구분, `/api/verify`·MCP 글 입력 배선 |
| **식품 인허가 (L1·L2)** | `license.test.ts`, `license-index.test.ts`, `service-license.test.ts` | CSV 색인 빌드·좌표 변환·정규화 일치성, 영업/폐업/동명 지점 판정, 프로토타입 키 방어 |
| **문장 · UI · 데이터 · 운영** | `text.test.ts`, `ui.test.ts`, `data.test.ts`, `store.test.ts`, `admin.test.ts`, `mocks.test.ts`, `sanity.test.ts`, `fixtures.ts` | 28종 한/영 문장·조사·종묘 회차 정렬(M8), UI 변환, 데이터 로더, 로그·보강 목록·속도 제한·관리자 상수시간 인증 |

---

### `docs/` — 운영 매뉴얼 · 보안 점검 · 공식 API 참고 응답

| 파일 | 형식 | 기능 및 역할 |
| --- | --- | --- |
| `docs/운영-매뉴얼.md` | Markdown | 서울관광재단 담당자용 운영 안내서(임시 휴관 등록, 정답표 수정, 보강 목록 확인, 장애 대응) |
| `docs/security-check.md` | Markdown | API 키 노출, 번들, 로그, 속도 제한, 관리자 인증, 메모리 캐시 등 19개 보안 항목 코드 점검표 |
| `docs/injection-results.md` | Markdown | OpenAI GPT 대상 프롬프트 인젝션 12건(단일 10 + 다일 2) 실측 결과표 (**12/12 통과**) |
| `docs/answers-review.md` · `answers-verify.md` · `answers-todo.md` | Markdown | 정답표(`data/answers.json`) 초안 검토, 공식 누리집 대조 기록, 미수록 장소 보강 목록 |
| `docs/시연-대본.md` · `docs/예상-질문.md` | Markdown | 3분 발표 시연 대본 및 예상 질문 30초 답변 정리 |
| `docs/prompts-log.md` · `prompts-log-A.md` · `prompts-log-P.md` | Markdown | 개발 과정의 프롬프트 및 사람 검토 수정 이력 |
| `docs/ref/*.json` (5개) | JSON (읽기 전용) | 서울관광 MCP 실제 응답 원문(`detail-gyeongbokgung`, `detail-gwanghwamun-market`, `search-attraction`, `search-festival`, `sync-status`) — 스키마 설계 기준 |

---

### `public/` · `var/` — 정적 아이콘 및 런타임 파일

| 경로 | 형식 | 기능 및 역할 |
| --- | --- | --- |
| `public/*.svg` (`file`, `globe`, `next`, `vercel`, `window`) | SVG | Next.js 기본 정적 에셋 |
| `var/exceptions.json` | JSON (git 제외) | `/admin`에서 등록한 임시 휴관·임시 운영시간 런타임 저장소 (`fs`로 매번 읽기) |
| `var/verdicts.jsonl` | JSONL (git 제외) | 구간별 판정 통계 로그 (시각·클라이언트·날짜·CID·판정·사유·미연결 장소명 앞 40자만 저장) |

---

## 5. 실행 방법

### 1) 환경 변수 (`.env.local`)
`.env.example`을 복사해 `.env.local`을 만들고 필요한 키를 입력합니다.

| 변수 | 필수 여부 | 설명 |
| --- | --- | --- |
| `SEOUL_MCP_URL` | 선택 (기본값 있음) | 서울관광 MCP 주소 (기본: `https://mcp.sto.or.kr/mcp`) |
| `OPENAI_API_KEY` | 글 입력 시 필수 | 자유 텍스트 일정 추출(`lib/extract`)용 OpenAI API 키. `stops` 배열·예시 일정은 키 없이 동작 |
| `MODEL_PRIMARY` | 글 입력 시 필수 | 추출 1순위 OpenAI 모델명 |
| `MODEL_FALLBACK` | 선택 | 1순위 실패 시 대체 모델명 |
| `DATA_GO_KR_KEY` | 공휴일 갱신 시 | 한국천문연구원 특일 정보 조회(`scripts/fetch-holidays.mjs`)용 키 |
| `ADMIN_KEY` | 운영자 API 시 필수 | `/admin` 및 `/api/admin/*` 인증용 비밀 키 (비어 있으면 항상 `401`) |

### 2) 설치 · 빌드 · 실행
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
```bash
cloudflared tunnel --url http://localhost:3000
```
생성된 `https://<터널-주소>/api/mcp`를 외부 AI 클라이언트의 Streamable HTTP MCP 서버 주소로 등록합니다.

---

## 6. MCP 연결 방법 및 도구 3종

- **엔드포인트**: `POST /api/mcp` (무상태 Streamable HTTP, `enableJsonResponse: true`, `GET`·`DELETE`는 `405 Method Not Allowed`)
- **도구 목록 확인**: `npm run mcp:list`
- **보안 정책**: 3개 도구 모두 읽기 전용(`readOnlyHint: true`, `openWorldHint: true`)이며 쓰기 기능은 MCP로 노출하지 않습니다.

| 도구 | 역할 | 주요 입력 |
| --- | --- | --- |
| **`verify_itinerary`** | 서울 일정을 공식 데이터 기준으로 구간별 판정 (`ok` / `tight` / `conflict` / `unknown`) | `stops` (권장, 1~60곳 · 하루 최대 12곳) 또는 `itinerary_text` (최대 8000자), `date` (장소별 `date`가 모두 있으면 생략 가능), `prefs`, `lang` (`en` / `ko`) |
| **`is_open`** | 특정 날짜·시각의 서울 명소 1곳 운영 여부 확인 | `place` (최대 100자), `date` (`YYYY-MM-DD`), `time` (`HH:MM`, 선택), `lang` |
| **`suggest_fix`** | 충돌(`conflict`) 구간에 날짜 이동(`swap_day`)·근처 대체 장소(`replace_place`) 대안 최대 2건 재검증 후 반환 | `stops` (1~60곳), `date`, `segment_idx`, `prefs`, `lang` |

---

## 7. 판정 규칙과 기준값

### 판정 순서 (`lib/engine/checkOpen.ts`, `lib/engine/verifyDay.ts`)
1. 임시 휴관 · 임시 운영시간 (`var/exceptions.json`)
2. 행사 기간 (`period.start` ~ `period.end`)
3. 날짜 휴무 (`closed_dates`, `MM-DD`) 및 명절 휴무 확인 (`closed_lunar`)
4. 공휴일 규칙 (`holiday_rule`: `none` / `next_weekday_if_holiday` / `unknown`)
5. 정기 휴무 (`closed_weekdays`, `closed_nth_weekday`)
6. 시간제 관람 (`guided_only`, 예: 종묘 월·목·금 — 요청 `lang` 회차 우선 표시)
7. 그날 운영시간 (`hours`, 24시간·상시개방 포함)
8. 입장 마감 (`last_entry`) 및 운영시간 밖 도착
9. 관람 중 종료 (`visit_start + stay_min > close` → `tight`)
10. 이전 장소 이동 여유 (지각 `> 15분` → `conflict`, 여유 `< buffer` → `tight`)

날짜 요일 계산은 서버 시간대 오류를 막기 위해 `new Date(d + "T00:00:00Z").getUTCDay()`만 사용합니다.

### 기준값 (`lib/engine/config.ts`)

| 항목 | 상수 | 값 |
| --- | --- | --- |
| 지각 충돌 기준 | `LATE_CONFLICT_MIN` | `15`분 (계획 시각보다 15분 초과 지각 시 `conflict`) |
| 이동 여유 기준 | `BUFFER_MIN` | `tight`: `0`분 · `normal`: `10`분 · `relaxed`: `20`분 |
| 공식 정보 오래됨 기준 | `STALE_DAYS` | `90`일 (정답표 없는 장소에 `needs_update` 표시) |
| 기본 체류 시간 | `DEFAULT_STAY_MIN` | `60`분 (다음 일정 시각이 있으면 간격 기준 적용) |
| 이동 우회 · 속도 | `DETOUR` · `WALK_KMH` · `TRANSIT_KMH` · `TRANSIT_OVERHEAD_MIN` | 우회 `1.3` · 도보 `4.5 km/h` · 대중교통 `20 km/h` + 기본 `10`분 |
| 도보 상한 거리 | `WALK_LIMIT_KM` | `more`: `2.0 km` · `normal`: `1.2 km` · `less`: `0.6 km` |
| 입력 · 속도 제한 | `LIMITS` | `MAX_STOPS`: `60`곳 · `MAX_STOPS_PER_DAY`: `12`곳 · `STAY_MIN~MAX`: `5~720`분 · `MAX_TEXT`: `8000`자 · `MAX_PLACE_LEN`: `100`자 · `RATE_PER_MIN`: `30`회/분 |
| 외부 호출 타임아웃 | `TIMEOUT_MS` | `SEOUL`: `3000`ms · `LLM`: `25000`ms |
| 공식 데이터 캐시 수명 | `CACHE_TTL_MS` | `600000`ms (10분) |
| 식품 인허가 폐업 기준 | `LICENSE` | `CLOSED_SINCE`: `2022-01-01` 이후 폐업 · `MIN_OPEN_DAYS`: `180`일 |

---

## 8. 데이터 출처와 이용 조건

1. **서울관광재단 서울관광 MCP** (`https://mcp.sto.or.kr/mcp`)
   - 비짓서울(VisitSeoul) 공식 관광지·축제·식당·쇼핑 데이터(`search_contents` 한/영, `get_content_detail`).
   - 로컬 스냅샷 `data/snapshot/places.json` (**15곳**), 정답표 `data/answers.json` (**12곳**, 공식 누리집 대조 완료 **11곳**), 별칭 목록 `data/places.json` (**17곳**, `cid` 보유 **16곳** + 거리형 `인사동` 1곳).
2. **한국천문연구원 특일 정보 (공공데이터포털)**
   - `data/holidays.json` (**25일**, `2026-12-25` ~ `2027-12-27`, `scripts/fetch-holidays.mjs`로 갱신).
3. **이동시간 추정식**
   - 외부 길찾기 API 대신 대원 거리(`haversineKm`) × `1.3` 우회 계수와 평균 속도로 계산한 추정값입니다.
4. **서울 열린데이터광장 식품 인허가 정보 3종 (선택, L1·L2)**
   - 일반음식점(`OA-16094`), 휴게음식점(`OA-16095`), 제과점영업(`OA-16084`) CSV를 `data/raw/`에 두고 `npm run license:build`로 `data/license/index.json`을 생성합니다. 색인이 없으면 자동 건너뜁니다.

---

## 9. 개인정보 보호 및 보안

- **원문 · IP 비저장**: 일정 원문(`text` / `itinerary_text`), IP 주소, 전체 시각표는 파일이나 콘솔 로그에 저장하지 않습니다.
- **통계 로그 최소화**: `var/verdicts.jsonl`에는 9개 필드(`ts`, `client`, `date`, `cid`, `key`, `verdict`, `reason`, `fact`, `query`)만 저장하며, `query`는 미연결(`match === "none"`) 구간에만 앞 **40자**를 남깁니다.
- **비밀 키 격리**: 모든 API 키와 `ADMIN_KEY`는 `.env.local`에만 두며 클라이언트 번들·로그·오류 응답에 노출하지 않습니다.
- **관리자 인증**: `/api/admin/*`는 `x-admin-key`를 SHA-256 해시 후 `crypto.timingSafeEqual`로 상수시간 비교합니다.
- **속도 · 크기 제한**: `/api/mcp`, `/api/verify`, `/api/fix`, `/api/is-open`에서 1분 30회(`429 RATE_LIMIT`), 본문 100KB · 글 8000자 · 전체 60곳 · 하루 12곳 초과(`413 TOO_LONG`)를 차단합니다.
- **프롬프트 인젝션 방어**: `lib/extract/index.ts`의 `<data>` 태그 무력화 + 코드 기반 판정 분리로 GPT 실측 **12/12 통과** (`docs/injection-results.md`, `docs/security-check.md` 참고).

---

## 10. 한계 및 테스트 실행

### 한계
- **정답표 범위**: 구조화된 정답표(`data/answers.json`)는 현재 **12곳**(누리집 대조 완료 **11곳**)이며, 그 외 장소는 공식 원문과 함께 `unknown`(확인 필요) 또는 24시간 상시개방 판정으로 처리됩니다.
- **이동시간 추정**: 실시간 대중교통 환승·배차·교통 체증을 반영하지 않은 좌표 기반 추정치입니다.
- **식당 · 카페 인허가 조회**: 서울시 한글 상호명 기준 완전 일치로만 폐업을 판정하므로 영문 상호만 입력하면 조회되지 않으며, 동명 가게 오판정을 막기 위해 2글자 이하·지역명은 조회에서 제외합니다.

### 테스트 및 검증 명령

```bash
# 단위 · 통합 테스트 (Vitest) — 37개 파일, 641개 테스트
npm test

# TypeScript 정적 타입 검사 & ESLint
npx tsc --noEmit
npm run lint

# 프로덕션 빌드
npm run build

# 실행 중인 서버 대상 HTTP 스모크 테스트 (S1~S5, MCP, 결정성, /api/is-open, /api/fix, /api/admin)
node --env-file=.env.local scripts/smoke.mjs

# MCP 도구 목록 확인
npm run mcp:list
```

- **운영자용 매뉴얼**: [docs/운영-매뉴얼.md](docs/운영-매뉴얼.md)
