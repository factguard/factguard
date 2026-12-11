# 저장소 보안 점검 (A6)

- 점검: 2026-12-12, 브랜치 feat/a6-injection (develop 5129974 기준)
- 방법: 코드 읽기와 grep만 했다. 아무것도 고치지 않았다. `.env*` 파일 내용은 열지 않았다.
- 결과 표기: 통과 / 주의(규칙 위반은 아니지만 볼 것) / 미흡(고쳐야 함)

| 항목 | 결과 | 근거 파일:줄 | 조치 필요 |
| --- | --- | --- | --- |
| 키 문자열 — 코드 | 통과 | lib/extract/index.ts:139 (`process.env.OPENAI_API_KEY`로만 읽음), lib/extract/index.ts:99 (Authorization 헤더에만 씀). `git grep -E "sk-[A-Za-z0-9_-]{20,}\|sk-proj-"` 추적 파일 0건 | 없음 |
| 키 문자열 — 브라우저 번들(.next/static) | 통과 | `.next/static`에서 `sk-…`, `OPENAI_API_KEY`, `ADMIN_KEY`, `MODEL_PRIMARY` 0건. 클라이언트 env는 lib/api.ts:30 `NEXT_PUBLIC_USE_MOCK`뿐 | 없음. 단 지금 있는 .next는 마지막 빌드 기준이라 배포 전 `npm run build` 뒤 다시 grep |
| 키 문자열 — 로그 | 통과 | `.next/dev/logs/next-development.log`, `var/*`에서 `sk-…`, `Bearer ` 0건. lib/extract에는 console 호출 없음 | 없음 |
| .env* 파일이 git에 들어갔는지 | 통과 | .gitignore:34-35 (`.env*` 제외, `!.env.example`만 허용). `git ls-files`의 env 파일은 `.env.example` 하나, 전체 이력(`git log --all -- '.env*'`)도 `.env.example`만(239b9bf, 40a96a9, 1b96778). 위 키 패턴 grep에 `.env.example`도 포함돼 0건 | 없음 |
| var/verdicts.jsonl에 원문·IP 저장 | 통과(주의 1) | lib/store/log.ts:8-18 필드 ts·client·date·cid·key·verdict·reason·fact·query, 쓰기 lib/store/log.ts:70. 실제 파일 48줄의 필드도 같고 IP·글 원문 없음 | 주의: 장소를 못 찾은 구간은 사용자가 쓴 장소 이름 앞 40자를 `query`로 남김(lib/store/log.ts:59-61). "장소"라 규칙 안이지만, 글에서 뽑은 이름이라 원문 일부가 들어갈 수 있음. 지금 파일엔 query 있는 줄 0건 |
| 로그에 사용자 입력 | 주의 | lib/tools.ts:138 `console.log("[mcp] is_open place=${place} …")` — 사용자가 준 장소 이름(최대 100자)이 dev/서버 로그로 감 | 원하면 place 대신 길이나 cid만 찍기 (F 담당) |
| LLM 호출이 lib/extract 밖에 있는지 | 통과 | `openai.com`·`chat/completions`·`OPENAI_API_KEY`·gemini·anthropic 검색 결과 lib/extract/index.ts:12, :139 뿐. 판정(lib/engine)·문장(lib/text)에 LLM 없음 | 없음 |
| 글 속 경계 태그 무력화 | 통과 | lib/extract/index.ts:87-89 `wrapData`가 글 속 `<data>`·`</data>`를 `‹data›`로 바꿈. tests/injection.test.ts I-07이 확인 | 없음 |
| 입력 길이 제한 — 글 | 통과(주의 1) | MCP: lib/tools.ts:83 `max(8000)`. 웹: app/api/verify/route.ts:21-22는 제한 없음, lib/service.ts:229 `LIMITS.MAX_TEXT`(8000)에서 TOO_LONG 413 | 주의: 본문 크기 제한이 없어 app/api/verify/route.ts:37 `req.json()`이 큰 본문도 다 읽은 뒤 거른다. 라우트 zod에 `.max(8000)` 또는 본문 크기 상한 검토 (F 담당) |
| 입력 길이 제한 — 장소 수·이름 | 통과 | MCP: lib/tools.ts:78, :165 `max(12)`, 이름 `max(100)`. 웹: app/api/verify/route.ts:23 제한 없음 → lib/service.ts:151 (12곳), :162 (100자), is_open은 :390 | 없음 |
| 오류 응답에 스택·경로 노출 | 통과 | app/api/verify/route.ts:39-75, app/api/fix/route.ts:37-70, app/api/is-open/route.ts:18-44 — ServiceError는 정해 둔 한국어 문장, 그 밖은 고정 문장. lib/tools.ts:49-66 `toolError`도 고정 문장. lib/data/index.ts:194 `Invalid JSON in data/… : …`는 ServiceError가 아니라 응답엔 고정 문장으로 바뀜 | 없음 |
| MCP 도구 중 쓰기 기능 | 통과 | lib/tools.ts:69, :120, :156 — verify_itinerary·is_open·suggest_fix 3개, 모두 `readOnlyHint: true`(lib/tools.ts:45). 임시 휴관 등록 도구 없음 | 없음 |
| 관리자 쓰기 입구(/api/admin) | 미흡 | 화면은 lib/api.ts:138 `/api/admin/exceptions`(x-admin-key 헤더, :116)를 부르지만 app/api/ 아래에 admin 라우트가 없음(fix·is-open·mcp·verify만). 지금은 404라 쓰기 경로 자체가 없음 | 라우트를 만들 때 관리자 키 비교(상수 시간 비교), 키를 응답·로그에 안 쓰기, 입력 zod 검사 필요 (F 담당) |
| 속도 제한(1분 30회) | 미흡 | lib/engine/config.ts:14 `RATE_PER_MIN: 30`은 정의만 있고 쓰는 곳 없음. lib/store/에는 log.ts뿐(속도 제한 모듈 없음). `RATE_LIMIT` 코드(lib/service.ts:35)를 던지는 곳 없음. /api/verify·/api/mcp 모두 제한 없이 OpenAI를 부를 수 있음 | lib/store에 속도 제한을 만들고 /api/verify·/api/fix·/api/is-open·/api/mcp에 연결. IP는 메모리에서만 쓰고 파일에 남기지 않기 (F 담당) |

## 요약

- 미흡 2건: 속도 제한 미구현, /api/admin 라우트 없음.
- 주의 3건: verdicts.jsonl의 `query`(못 찾은 장소 이름 40자), is_open 로그의 place, /api/verify 본문 크기 상한 없음.
- 나머지 통과. 키 노출·.env 커밋·LLM 위치·오류 노출·MCP 쓰기 도구 문제 없음.
