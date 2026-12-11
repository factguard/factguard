<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# 서울 팩트가드 — 작업 규칙 (AI 코딩 도구는 매번 이 파일을 따른다)

## 무엇을 만드나
외부 AI가 짠 서울 여행 일정을 서울관광재단 공식 데이터로 판정(ok/tight/conflict/unknown)하고 고쳐 주는
검증 MCP 서버(도구 3개: verify_itinerary, is_open, suggest_fix)가 본체다.
같은 판정 함수를 쓰는 얇은 화면 2개(/ 결과, /admin 임시 휴관 등록)를 함께 만든다.
24시간 대회다. 요청한 것만 만들고 범위를 넓히지 않는다. 끝나면 바뀐 파일 목록과 완료 기준 명령의 실제 출력을 보여 준다.

## 기술 (2026-12-10 시험으로 확인한 조합)
- Next.js 16 App Router + TypeScript + Tailwind. 코드를 쓰기 전에 node_modules/next/dist/docs/의 해당 문서를 읽는다
  (라우트 핸들러: app/api-reference/file-conventions/route.md).
- next.config의 cacheComponents가 켜져 있다. 라우트 파일에 `export const runtime`, `export const dynamic`을 쓰지 않는다(500 오류가 난다).
- MCP: @modelcontextprotocol/sdk의 McpServer.registerTool (tool()은 쓰지 않는다).
  입구는 app/api/mcp/route.ts의 POST 하나. 요청마다 McpServer와
  WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })를 새로 만들고
  transport.handleRequest(req)를 그대로 반환한다. GET·DELETE는 만들지 않는다(자동 405).
- 검증 zod, 테스트 vitest(tests/**/*.test.ts). 스크립트는 scripts/*.mjs(Node 22의 fetch, 프로젝트 TS를 import하지 않고 HTTP로만 확인).
- 새 라이브러리는 설치 전에 이름과 라이선스(MIT·Apache-2.0만)를 말하고 허락을 받는다.

## 폴더와 담당 (다른 사람 폴더는 고치지 않는다)
- lib/types.ts, lib/engine/config.ts   공용 — 혼자 바꾸지 않는다
- lib/official/  서울관광 MCP 클라이언트·캐시·스냅샷 [A]
- lib/engine/    판정(순수 함수) [A]      - lib/extract/  OpenAI GPT 일정 추출(LLM은 여기만) [A]      - lib/fix/  고치기 후보 [A]
- lib/license/   서울시 식품 인허가 색인 조회(식당·카페 영업·폐업 등록) [A]
- lib/data/      JSON 로더 [F]            - lib/link/     장소 연결 [F]                          - lib/travel/  이동시간 추정 [F]
- lib/service.ts 조립 [F]                 - lib/store/    임시 휴관 저장·판정 로그·보강 목록·속도 제한 [F]
- lib/tools.ts, app/api/**  MCP 도구·입구, 화면용 API [F]
- lib/text/      판정 문장(ko·en) [P]     - lib/ui.ts, lib/api.ts, lib/samples.ts, app/page.tsx, app/admin/, components/  화면 [P]
- data/          places.json, answers.json, holidays.json, mock/, snapshot/ (내용은 P)
- data/raw/, data/license/  내려받은 인허가 CSV와 거기서 만든 색인(index.json) — 용량이 커서 git 제외
- var/           실행 중 바뀌는 파일(exceptions.json, verdicts.jsonl) — git 제외
- prompts/       제품 프롬프트 원문 [A]   - docs/ref/  서울관광 MCP 실제 응답(읽기 전용)   - tests/, scripts/

## 서울관광 MCP 부르는 법
POST https://mcp.sto.or.kr/mcp (인증 없음). 헤더 Content-Type: application/json, Accept: application/json, text/event-stream.
본문 {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":도구,"arguments":인자}}.
응답은 SSE: "data: "로 시작하는 줄의 JSON → result.content[0].text가 다시 JSON 문자열 { results, status, message }.
status "empty"는 없음. 필드 이름은 docs/ref/의 실제 응답만 쓴다. 검색 결과는 관련도순이 아니라 이름순이다(첫 결과를 그대로 쓰지 않는다).

## 반드시
- 날짜의 요일은 new Date(d + "T00:00:00Z").getUTCDay()로 구한다. lib/engine에서 getDay, getHours 같은 로컬 시간 메서드를 쓰지 않는다
  (서버 시간대 때문에 월요일이 일요일로 계산된 버그가 실제로 있었다). 시각은 "HH:MM"을 분으로 바꿔 비교한다.
- 판정 순서: 임시 휴관 → 행사 기간 → 날짜 휴무 → 공휴일 규칙 → 정기 휴무 → 시간제 관람 → 그날 운영시간 → 입장 마감 → 관람 중 종료 → 이동 여유.
- 정답표(data/answers.json)가 있는 장소는 정답표로 판정한다. 공식 정보가 오래됐다는 표시는 정답표가 없는 장소에만 쓴다.
- 기준값은 lib/engine/config.ts 한 곳에만 둔다.
- 모르면 추측하지 않고 unknown. 모든 구간에 한 문장 message와 source { cid, label, as_of }.
- 판정 문장은 lib/text의 템플릿으로 만든다. LLM으로 만들지 않는다.
- 실행 중 바뀌는 파일은 import하지 않고 fs로 읽는다.
- 식당·카페의 폐업 판정은 lib/license의 규칙으로만 한다. 이름 부분일치로 폐업이라고 하지 않는다. 느슨하게 찾은 결과는 "영업 중" 쪽으로만 쓴다.

## 디버깅과 테스트
- 오류나 테스트 실패가 나면 고치기 전에 원인을 찾는다: 오류 전문 읽기 → 같은 오류 다시 일으키기 → 최근 변경 확인 → 가설 하나 → 가장 작은 확인.
  같은 문제를 3번 고쳐도 안 되면 멈추고 사람에게 묻는다.
- lib/engine, lib/fix, lib/license, lib/link, lib/travel은 실패하는 테스트를 먼저 쓰고, 실패하는 출력을 본 뒤에 구현한다.
- "됐다"고 말하기 전에 완료 기준 명령을 방금 실행한 출력을 붙인다. 이전 실행 결과나 짐작으로 완료를 말하지 않는다.
- 테스트를 건너뛰게 하거나 기대값을 구현에 맞춰 바꾸지 않는다. 기대값이 틀려 보이면 근거를 말하고 확인을 받는다.

## 금지
- API 키·관리자 키를 코드·로그·도구 결과·오류 메시지에 쓰기(.env.local만)
- 일정 원문·IP를 파일에 남기기(var/verdicts.jsonl에는 시각·장소·판정만)
- 판정에 LLM 쓰기, 서울관광 MCP 응답 문장을 LLM 프롬프트에 넣기
- 임시 휴관 등록 같은 쓰기 기능을 MCP 도구로 열기(관리자 키가 있는 /api/admin만)

## 완료 확인
npm test, npm run build 통과. MCP는 npm run mcp:list와 curl 결과로 보여 준다.

## 브랜치와 커밋
작업은 feat/* 또는 fix/* 브랜치에서만 한다. main·develop에 직접 커밋하거나 push하지 않는다.
커밋 메시지는 `<타입>: <런북 번호> <요약>` (타입: feat, fix, chore, docs, refactor. 예: chore: F1 골격).
push와 PR은 사람이 요청할 때만 한다.
