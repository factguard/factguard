# 저장소 보안 점검 (A6)

- 점검: 2026-12-12, 브랜치 feat/a6-injection (develop 5129974 기준)
- 재점검: 2026-12-12, 브랜치 docs/security-update (develop 972c83e 기준, F11 병합 #47 뒤). 속도 제한·/api/admin·/api/verify 본문 크기·is_open 로그 4개 줄만 다시 확인했다. 나머지 줄의 근거 줄 번호는 5129974 기준 그대로다.
- 방법: 코드 읽기와 grep만 했다. 아무것도 고치지 않았다. `.env*` 파일 내용은 열지 않았다.
- 결과 표기: 통과 / 주의(규칙 위반은 아니지만 볼 것) / 미흡(고쳐야 함)

| 항목 | 결과 | 근거 파일:줄 | 조치 필요 |
| --- | --- | --- | --- |
| 키 문자열 — 코드 | 통과 | lib/extract/index.ts:139 (`process.env.OPENAI_API_KEY`로만 읽음), lib/extract/index.ts:99 (Authorization 헤더에만 씀). `git grep -E "sk-[A-Za-z0-9_-]{20,}\|sk-proj-"` 추적 파일 0건 | 없음 |
| 키 문자열 — 브라우저 번들(.next/static) | 통과 | `.next/static`에서 `sk-…`, `OPENAI_API_KEY`, `ADMIN_KEY`, `MODEL_PRIMARY` 0건. 클라이언트 env는 lib/api.ts:30 `NEXT_PUBLIC_USE_MOCK`뿐 | 없음. 단 지금 있는 .next는 마지막 빌드 기준이라 배포 전 `npm run build` 뒤 다시 grep |
| 키 문자열 — 로그 | 통과 | `.next/dev/logs/next-development.log`, `var/*`에서 `sk-…`, `Bearer ` 0건. lib/extract에는 console 호출 없음 | 없음 |
| .env* 파일이 git에 들어갔는지 | 통과 | .gitignore:34-35 (`.env*` 제외, `!.env.example`만 허용). `git ls-files`의 env 파일은 `.env.example` 하나, 전체 이력(`git log --all -- '.env*'`)도 `.env.example`만(239b9bf, 40a96a9, 1b96778). 위 키 패턴 grep에 `.env.example`도 포함돼 0건 | 없음 |
| var/verdicts.jsonl에 원문·IP 저장 | 통과(주의 1) | lib/store/log.ts:8-18 필드 ts·client·date·cid·key·verdict·reason·fact·query, 쓰기 lib/store/log.ts:70. 실제 파일 48줄의 필드도 같고 IP·글 원문 없음 | 주의: 장소를 못 찾은 구간은 사용자가 쓴 장소 이름 앞 40자를 `query`로 남김(lib/store/log.ts:59-61). "장소"라 규칙 안이지만, 글에서 뽑은 이름이라 원문 일부가 들어갈 수 있음. 지금 파일엔 query 있는 줄 0건 |
| 로그에 사용자 입력 | 통과 | (재점검 972c83e) is_open 핸들러 lib/tools.ts:137-143에 console 호출 없음 — place 로그 삭제됨. app/·lib/ 전체 console 호출은 lib/tools.ts:93 `verify_itinerary stops=<개수> date=<날짜>`, lib/tools.ts:177 `suggest_fix stops=<개수> date=<날짜> segment_idx=<번호>` 둘뿐이고 사용자 글·장소 이름은 없음 | 없음 |
| LLM 호출이 lib/extract 밖에 있는지 | 통과 | `openai.com`·`chat/completions`·`OPENAI_API_KEY`·gemini·anthropic 검색 결과 lib/extract/index.ts:12, :139 뿐. 판정(lib/engine)·문장(lib/text)에 LLM 없음 | 없음 |
| 글 속 경계 태그 무력화 | 통과 | lib/extract/index.ts:87-89 `wrapData`가 글 속 `<data>`·`</data>`를 `‹data›`로 바꿈. tests/injection.test.ts I-07이 확인 | 없음 |
| 입력 길이 제한 — 글 | 통과 | (재점검 972c83e) 웹: app/api/verify/route.ts:47-50 `readTextWithinLimit` — 본문 100KB 상한(lib/store/rate.ts:4 `MAX_BODY_BYTES`), Content-Length가 크면 읽기 전에 거절(lib/store/rate.ts:74-80), 실제 바이트도 다시 확인(lib/store/rate.ts:82-85) → 413 TOO_LONG. 글은 app/api/verify/route.ts:29-30 `z.string().max(LIMITS.MAX_TEXT)` → app/api/verify/route.ts:61-72에서 413 TOO_LONG. `req.json()` 직접 호출 없음. MCP: lib/tools.ts:83 `max(8000)`, 본문 app/api/mcp/route.ts:33-35 `isBodyTooLarge`. /api/fix도 app/api/fix/route.ts:44 `readTextWithinLimit` | 없음. 참고: Content-Length 없는 본문은 다 받은 뒤 크기를 본다(lib/store/rate.ts:82) |
| 입력 길이 제한 — 장소 수·이름 | 통과 | MCP: lib/tools.ts:78, :165 `max(12)`, 이름 `max(100)`. 웹: app/api/verify/route.ts:23 제한 없음 → lib/service.ts:151 (12곳), :162 (100자), is_open은 :390 | 없음 |
| 오류 응답에 스택·경로 노출 | 통과 | app/api/verify/route.ts:39-75, app/api/fix/route.ts:37-70, app/api/is-open/route.ts:18-44 — ServiceError는 정해 둔 한국어 문장, 그 밖은 고정 문장. lib/tools.ts:49-66 `toolError`도 고정 문장. lib/data/index.ts:194 `Invalid JSON in data/… : …`는 ServiceError가 아니라 응답엔 고정 문장으로 바뀜 | 없음 |
| MCP 도구 중 쓰기 기능 | 통과 | lib/tools.ts:69, :120, :156 — verify_itinerary·is_open·suggest_fix 3개, 모두 `readOnlyHint: true`(lib/tools.ts:45). 임시 휴관 등록 도구 없음 | 없음 |
| 관리자 쓰기 입구(/api/admin) | 통과(주의 1) | (재점검 972c83e) app/api/admin/exceptions/route.ts GET:58-61·POST:63-125·DELETE:127-143, app/api/admin/backlog/route.ts:4-17 — 모두 첫 줄에서 `isAdminAuthorized` 검사, 실패 시 401 고정 문장(lib/store/adminAuth.ts:17-22). 키는 `process.env.ADMIN_KEY`로만 읽고(lib/store/adminAuth.ts:9) sha256 뒤 `crypto.timingSafeEqual`로 상수 시간 비교(lib/store/adminAuth.ts:14), 키가 없으면 거절(:10). admin 라우트·adminAuth에 console 호출 없음(키가 응답·로그에 안 나감). 입력은 zod(app/api/admin/exceptions/route.ts:36-51)·cid가 우리 목록에 있는지(:83-86)·날짜·시각 형식 검사, 본문 100KB 상한(:66-67). 쓰기는 이 라우트뿐, MCP 도구 없음. 실측: smoke ⑦ 등록→closed_exception→삭제→tight PASS | 주의: admin 라우트에는 속도 제한이 없어 관리자 키를 반복 대입해 볼 수 있음 — 키를 길게(무작위 32자 이상) 두거나 admin에도 `allow()` 연결 검토 (F 담당) |
| 속도 제한(1분 30회) | 통과(주의 1) | (재점검 972c83e) lib/store/rate.ts:10-37 `allow()` — 기본값 lib/engine/config.ts:14 `RATE_PER_MIN: 30`, 창 60초(lib/store/rate.ts:5) 슬라이딩. 넘으면 429 RATE_LIMIT 고정 문장(lib/store/rate.ts:50-58). 연결: app/api/verify/route.ts:43-45, app/api/mcp/route.ts:30-32, app/api/fix/route.ts:40-42, app/api/is-open/route.ts:12-14 — 모두 본문을 읽기 전에 검사. IP는 메모리 Map에만 두고(lib/store/rate.ts:8) 파일에 쓰지 않음, 키 수 2000 넘으면 지난 항목 정리(:28-34). 실측: 32회 연속 호출 시 200×30, 429×2(2026-12-12 01:56) | 주의: 키는 `x-forwarded-for` 첫 값(lib/store/rate.ts:43-48). 믿을 수 있는 프록시 뒤가 아니면 요청마다 헤더를 바꿔 제한을 피할 수 있고, 헤더가 없으면 모두 "local" 한 칸을 같이 씀. 메모리라 서버 여러 대·재시작 사이에는 공유되지 않음. 배포 환경의 프록시가 이 헤더를 덮어쓰는지 확인 (F 담당) |

## 요약

처음 점검(5129974):
- 미흡 2건: 속도 제한 미구현, /api/admin 라우트 없음.
- 주의 3건: verdicts.jsonl의 `query`(못 찾은 장소 이름 40자), is_open 로그의 place, /api/verify 본문 크기 상한 없음.
- 나머지 통과. 키 노출·.env 커밋·LLM 위치·오류 노출·MCP 쓰기 도구 문제 없음.

재점검(972c83e, F11 #47 뒤):
- 미흡 0건. 속도 제한·/api/admin 모두 구현·연결됐고 실측으로 확인(통과, 각 주의 1).
- is_open 로그의 place, /api/verify 본문 크기 → 통과.
- 남은 주의 3건: verdicts.jsonl의 `query`(재점검 안 함), 속도 제한 키가 `x-forwarded-for`에 기댐, admin 라우트에 속도 제한 없음.
