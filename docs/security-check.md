# 저장소 보안 점검 (A6)

- 점검: 2026-12-12, 브랜치 feat/a6-injection (develop 5129974 기준)
- 재점검: 2026-12-12, 브랜치 docs/security-update (develop 972c83e 기준, F11 병합 #47 뒤). 속도 제한·/api/admin·/api/verify 본문 크기·is_open 로그 4개 줄만 다시 확인했다.
- 재확인: 2026-12-12 08:32, 브랜치 docs/security-recheck (develop cba0104 기준, #77 병합 뒤). 기존 14개 줄을 모두 다시 확인해 근거 줄 번호를 지금 값으로 고쳤고, 새 기능 5개 줄(15~19)을 더했다. 키 grep·.env 이력·console 목록은 명령을 다시 실행한 결과다.
- 방법: 코드 읽기와 grep만 했다. 아무것도 고치지 않았다. `.env*` 파일 내용은 열지 않았다.
- 결과 표기: 통과 / 주의(규칙 위반은 아니지만 볼 것) / 미흡(고쳐야 함)

| 항목 | 결과 | 근거 파일:줄 | 조치 필요 |
| --- | --- | --- | --- |
| 키 문자열 — 코드 | 통과 | lib/extract/index.ts:148 (`process.env.OPENAI_API_KEY`로만 읽음), lib/extract/index.ts:108 (Authorization 헤더에만 씀). 추적 파일에서 `git grep -E "sk-[A-Za-z0-9_-]{20,}\|sk-proj-"` 결과는 이 문서의 검색식 1건뿐이고, 이 문서를 빼면 0건 | 없음 |
| 키 문자열 — 브라우저 번들(.next/static) | 통과 | `.next/static`에서 `sk-…`, `sk-proj-`, `OPENAI_API_KEY`, `ADMIN_KEY`, `MODEL_PRIMARY` 0건. 클라이언트 env는 lib/api.ts:31 `NEXT_PUBLIC_USE_MOCK`뿐 | 없음. 단 지금 있는 .next/static은 2026-12-11 19:12 빌드라 그 뒤 기능(M1b·영어 검색·병기·#77)은 들어 있지 않음. 배포 전 `npm run build` 뒤 다시 grep |
| 키 문자열 — 로그 | 통과 | `.next/dev/logs/next-development.log`, `var/exceptions.json`, `var/verdicts.jsonl`에서 `sk-…`, `Bearer ` 0건. lib/extract에는 console 호출 없음(0건) | 없음 |
| .env* 파일이 git에 들어갔는지 | 통과 | .gitignore:34-35 (`.env*` 제외, `!.env.example`만 허용). `git ls-files`의 env 파일은 `.env.example` 하나, 전체 이력(`git log --all -- '.env*'`)도 `.env.example`만(1b96778, 40a96a9, 239b9bf). 위 키 패턴 grep에 `.env.example`도 포함돼 0건 | 없음 |
| var/verdicts.jsonl에 원문·IP 저장 | 통과(주의 1) | lib/store/log.ts:8-18 필드 ts·client·date·cid·key·verdict·reason·fact·query, 쓰기 lib/store/log.ts:68-70. 실제 파일 1397줄의 필드도 이 9개뿐이고 IP·글 원문 없음 | 주의: 장소를 못 찾은 구간은 사용자가 쓴 장소 이름 앞 40자를 `query`로 남김(lib/store/log.ts:59-62). 지난 점검 때는 0줄이었지만 지금은 1397줄 중 468줄에 있음. "장소"라 규칙 안이지만 글에서 뽑은 이름이라 원문 일부가 들어갈 수 있음 — 보관 기간·삭제 방법을 정할 것 (F 담당) |
| 로그에 사용자 입력 | 통과 | app/·lib/ 전체 console 호출은 lib/tools.ts:96 `verify_itinerary stops=<개수> date=<날짜>`, lib/tools.ts:180 `suggest_fix stops=<개수> date=<날짜> segment_idx=<번호>` 둘뿐이고 사용자 글·장소 이름은 없음. is_open 핸들러(lib/tools.ts:123-155)에는 console 호출 없음 | 없음 |
| LLM 호출이 lib/extract 밖에 있는지 | 통과 | `openai.com`·`chat/completions`·gemini·anthropic 검색 결과 lib/extract/index.ts:15 하나와 lib/samples.ts:1 주석(옛 "Gemini" 언급, 호출 아님)뿐. `OPENAI_API_KEY`는 lib/extract/index.ts:148 하나. 판정(lib/engine)·문장(lib/text)에 LLM 없음 | 없음 |
| 글 속 경계 태그 무력화 | 통과 | lib/extract/index.ts:96-98 `wrapData`가 글 속 `<data>`·`</data>`를 `‹data›`로 바꿈(대소문자 무시). 호출은 lib/extract/index.ts:113 한 곳. tests/injection.test.ts I-07·I-12가 확인 | 없음 |
| 입력 길이 제한 — 글 | 통과 | 웹: app/api/verify/route.ts:48 `readTextWithinLimit` — 본문 100KB 상한(lib/store/rate.ts:4 `MAX_BODY_BYTES`), Content-Length가 크면 읽기 전에 거절(lib/store/rate.ts:74-80), 실제 바이트도 다시 확인(lib/store/rate.ts:82-85) → 413. 글은 app/api/verify/route.ts:29-30 `z.string().max(LIMITS.MAX_TEXT)`(lib/engine/config.ts:17, 8000자) → app/api/verify/route.ts:60-72에서 413 TOO_LONG. `req.json()` 직접 호출 없음. MCP: lib/tools.ts:84 `max(LIMITS.MAX_TEXT)`, 본문 app/api/mcp/route.ts:33-35 `isBodyTooLarge`. /api/fix도 app/api/fix/route.ts:44 `readTextWithinLimit` | 없음. 참고: Content-Length 없는 본문은 다 받은 뒤 크기를 본다(lib/store/rate.ts:82) |
| 입력 길이 제한 — 장소 수·이름 | 통과 | 기준값 lib/engine/config.ts:14-20 — 전체 60곳(`MAX_STOPS`), 하루 12곳(`MAX_STOPS_PER_DAY`), 이름 100자(`MAX_PLACE_LEN`), 체류 5~720분(`STAY_MIN`·`STAY_MAX`). 검사: lib/service.ts:327-374 `validateStops` — 전체 :331, 이름 :343, 체류 :357, 하루 :368. is_open 이름 :657. MCP zod: lib/tools.ts:18-19(이름), :25-26(체류), :78-79·:165-166(전체 60곳), :131-132(is_open 이름). 웹: app/api/verify/route.ts:15-21은 형식만 보고 수는 validateStops가 봄. 글에서 뽑은 장소도 lib/extract/index.ts:243 `finishStops`에서 60곳으로 자름 | 없음 |
| 오류 응답에 스택·경로 노출 | 통과 | app/api/verify/route.ts:43-108, app/api/fix/route.ts:39-89, app/api/is-open/route.ts:11-50 — ServiceError는 정해 둔 한국어 문장, 그 밖은 고정 문장. lib/tools.ts:50-67 `toolError`도 고정 문장. lib/data/index.ts:194 `Invalid JSON in data/… : …`는 ServiceError가 아니라 응답엔 고정 문장으로 바뀜 | 없음 |
| MCP 도구 중 쓰기 기능 | 통과 | lib/tools.ts:70, :123, :157 — verify_itinerary·is_open·suggest_fix 3개, 모두 `readOnlyHint: true`(lib/tools.ts:46). 임시 휴관 등록 도구 없음 | 없음 |
| 관리자 쓰기 입구(/api/admin) | 통과(주의 1) | app/api/admin/exceptions/route.ts GET:58-61·POST:63-125·DELETE:127-143, app/api/admin/backlog/route.ts:4-17 — 모두 첫 줄에서 `isAdminAuthorized` 검사, 실패 시 401 고정 문장(lib/store/adminAuth.ts:17-22). 키는 `process.env.ADMIN_KEY`로만 읽고(lib/store/adminAuth.ts:9) sha256 뒤 `crypto.timingSafeEqual`로 비교(:14), 키가 없으면 거절(:10). admin 라우트·adminAuth에 console 호출 0건. 입력은 zod(app/api/admin/exceptions/route.ts:36-51)·cid가 우리 목록에 있는지(:83-86)·날짜·시각 형식 검사, 본문 100KB 상한(:66-67). 쓰기는 이 라우트뿐, MCP 도구 없음 | 주의(그대로): admin 라우트에 속도 제한(`allow()`) 연결 0건이라 관리자 키를 반복 대입해 볼 수 있음 — 키를 길게(무작위 32자 이상) 두거나 admin에도 `allow()` 연결 검토 (F 담당) |
| 속도 제한(1분 30회) | 통과(주의 1) | lib/store/rate.ts:10-37 `allow()` — 기본값 lib/engine/config.ts:21 `RATE_PER_MIN: 30`, 창 60초(lib/store/rate.ts:5) 슬라이딩. 넘으면 429 RATE_LIMIT 고정 문장(lib/store/rate.ts:50-58). 연결: app/api/verify/route.ts:44-46, app/api/mcp/route.ts:30-32, app/api/fix/route.ts:40-42, app/api/is-open/route.ts:12-14 — 모두 본문을 읽기 전에 검사. IP는 메모리 Map에만 두고(lib/store/rate.ts:8) 파일에 쓰지 않음, 키 수 2000(:6) 넘으면 지난 항목 정리(:28-34) | 주의(그대로): 키는 `x-forwarded-for` 첫 값(lib/store/rate.ts:43-48). 믿을 수 있는 프록시 뒤가 아니면 요청마다 헤더를 바꿔 제한을 피할 수 있고, 헤더가 없으면 모두 "local" 한 칸을 같이 씀. 메모리라 서버 여러 대·재시작 사이에는 공유되지 않음. 배포 환경의 프록시가 이 헤더를 덮어쓰는지 확인 (F 담당) |
| (새) 추출 결과 저장 — 같은 글이면 GPT를 다시 부르지 않음 | 통과(주의 1) | lib/extract/index.ts:279-289 `readChunk` — 프로세스 메모리 Map(:279)에 저장, 키는 날짜별 조각 글의 sha256 해시(:282)라 글 원문 자체는 키로 남지 않음. 시간 제한(TTL) 없음, 최대 100개(:16 `CACHE_MAX`)를 넘으면 가장 먼저 넣은 것부터 지움(:287). 실패한 조각은 넣지 않음. lib/extract에 fs·console 호출 0건이라 파일·로그에는 쓰지 않음 | 주의: 저장 값은 GPT 응답(장소 이름·날짜·시각·`quote`)이라 사용자 글 일부가 서버 재시작 전까지 메모리에 남음. `quote`는 프롬프트로만 40자로 줄이게 하고 코드에서는 길이를 자르지 않음(lib/extract/index.ts:41·:60·:228). 또 lib/link/index.ts:133 연결 캐시는 사용자가 쓴 장소 이름을 키로 10분(lib/engine/config.ts:24) 두는데 개수 상한·정리가 없어(:137-145, 읽을 때 시간만 보고 지우지 않음) 오래 돌면 계속 커짐 — 상한 추가 검토 (A·F 담당) |
| (새) 여러 날 GPT 동시 호출(M1b) | 통과 | lib/extract/split.ts:31-64 `splitByDay`가 날짜 머리글로 나눔(최대 12조각, :7 `MAX_CHUNKS`, 넘으면 이웃한 날끼리 묶음 :54-62). 조각마다 lib/extract/index.ts:315 `mapLimit(chunks, CONCURRENCY, readChunk)` → `callWithFallback` → `callModel`, 거기서 :113 `wrapData`로 감싸므로 조각마다 경계 처리가 적용됨. 동시 수 상한 4(:18 `CONCURRENCY`, :291-301). 시간 제한: 호출 하나에 25초(lib/engine/config.ts:23 `TIMEOUT_MS.LLM`, lib/extract/index.ts:101-102 AbortController), 재시도 1회·대체 모델 1회(:147-174). 일부 날만 실패하면 그날만 경고(:331), 전부 실패하면 오류(:321-323). tests/injection.test.ts I-11·I-12가 문장이 그 날 조각에만 들어가고 다른 날 호출에는 없음을 확인 | 없음. 참고: 최악의 경우(12조각, 재시도·대체 모델까지) 한 요청이 오래 걸릴 수 있음 — 속도 제한이 요청 수만 셈 |
| (새) 서울관광 MCP 영어 검색·ENP→KOP | 통과 | lib/link/index.ts:154-160 — 한글이면 ko, 라틴 문자면 en으로 검색. lib/link/index.ts:99 검색어는 사용자가 쓴 장소 이름 앞 40자(:19 `MAX_KEYWORD`)이고, :102 `searchPlaces(분류, 검색어, { language })` → lib/official/seoul.ts:221-225 인자는 category_group·keyword·language(·start/end_date)뿐. ENP cid는 lib/link/index.ts:110-112 `getKoCid` → lib/official/seoul.ts:183-195 `get_content_detail({ id: cid })`로 cid만 보냄. 요청 본문은 lib/official/seoul.ts:57 JSON-RPC `tools/call`뿐, 키·헤더 인증 없음. 실패: 검색 실패는 빈 배열(lib/official/seoul.ts:245-247), getKoCid 실패는 null(던지지 않음, :191-194)이고 그때는 ENP cid를 그대로 씀(lib/link/index.ts:111) | 없음. 참고(보안 아님): getKoCid가 실패해 ENP cid로 상세를 받으면 영어 제목이 name_ko 자리에 들어갈 수 있음 |
| (새) 고치기 입구 검사(#77) | 통과 | lib/service.ts:883-887 그날 stops(dayStops)·그날 기준 번호(localIdx)를 만들고, :909-916 그날 stops만으로 `verify`를 한 번 돌려 대상 구간이 `conflict`가 아니면 후보 없이 `{ candidates: [], message }`(문장 lib/text `fix_not_needed`)를 바로 돌려줌. 다시 검사도 :935-944 `verify({ stops: plan.stops, date: plan.date })`이고 plan.stops는 그날 stops로 만든 계획(:920-930)이라 그날만 돎. 이 두 verify는 같은 요청 캐시(cachedGetPlace)·`logVerdicts: () => {}`(:905)로 판정 로그를 남기지 않음. segment_idx 범위 밖은 BAD_INPUT 그대로. tests/service-fixguard.test.ts 5건 | 없음 |
| (새) 인젝션 실측 12건(하루 10 + 여러 날 2) | 통과(주의 1) | docs/injection-results.md(커밋 dc4d687) — 실행 2026-12-11T22:25:33Z(= 2026-12-12 07:25 KST), 하루 10건 통과 10, 여러 날 2건 통과 2(12/12). 표는 tests/fixtures/injections.ts와 scripts/injection-live.mjs가 같음 | 주의: 저장소에 있는 결과는 규칙 5 수정(#76, 08:19 커밋) 전 실측임. 같은 날 08:15 실측(규칙 5 전, 커밋하지 않음)에서는 I-11·I-12가 덕수궁을 빠뜨려 "경고로 감지"였으므로, 규칙 5 반영 뒤 실측 결과(08:2x)를 docs/injection-results.md에 커밋해 이 줄의 근거를 바꿀 것 (A 담당) |

## 요약

처음 점검(5129974):
- 미흡 2건: 속도 제한 미구현, /api/admin 라우트 없음.
- 주의 3건: verdicts.jsonl의 `query`(못 찾은 장소 이름 40자), is_open 로그의 place, /api/verify 본문 크기 상한 없음.
- 나머지 통과. 키 노출·.env 커밋·LLM 위치·오류 노출·MCP 쓰기 도구 문제 없음.

재점검(972c83e, F11 #47 뒤):
- 미흡 0건. 속도 제한·/api/admin 모두 구현·연결됐고 실측으로 확인(통과, 각 주의 1).
- is_open 로그의 place, /api/verify 본문 크기 → 통과.

재확인(cba0104, #77 뒤) — 19개 항목(기존 14 + 새 5):
- 미흡 0건. 통과 14건, 통과(주의 1) 5건.
- 기존 14개 결과는 그대로. "입력 길이 제한 — 장소 수·이름"은 M2 이후 값(전체 60곳, 하루 12곳, 이름 100자, 체류 5~720분)으로 근거를 고침.
- 새 5개: 추출 결과 저장(주의), 여러 날 GPT 동시 호출(통과), 영어 검색·ENP→KOP(통과), 고치기 입구 검사(통과), 인젝션 실측 12건(주의).
- 주의 5건:
  - verdicts.jsonl의 `query` — 못 찾은 장소 이름 앞 40자가 지금 1397줄 중 468줄에 있음. 보관 기간·삭제 방법을 정할 것.
  - admin 라우트에 속도 제한 없음(그대로).
  - 속도 제한 키가 `x-forwarded-for`에 기댐(그대로).
  - 추출 결과·연결 캐시가 사용자 글 일부(장소 이름·quote)를 재시작 전까지 메모리에 둠. 연결 캐시는 개수 상한이 없음.
  - 저장소의 인젝션 실측 결과가 규칙 5 수정 전 것임. 수정 뒤 결과로 바꿔 커밋할 것.
