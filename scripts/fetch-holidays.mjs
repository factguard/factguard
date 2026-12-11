// D3: 특일정보(한국천문연구원, 공공데이터포털 15012690) getRestDeInfo로 공휴일을 받아 data/holidays.json을 만든다.
// 실행: node --env-file=.env.local scripts/fetch-holidays.mjs
// 키가 없거나 실패하면 파일을 만들지 않고 이유만 출력한다. 키는 출력하지 않는다.
import { writeFileSync } from "node:fs";

const URL_BASE = "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo";
// 2026-12 ~ 2027-12. 키 없이 손으로 채운 data/holidays.json(2027년 월력요항 기준)과 같은 범위다.
const MONTHS = [[2026, 12], ...Array.from({ length: 12 }, (_, i) => [2027, i + 1])];
const OUT = "data/holidays.json";

const key = process.env.DATA_GO_KR_KEY;
if (!key) {
  console.error("DATA_GO_KR_KEY가 비어 있어 공휴일을 받지 않았습니다. .env.local에 키를 넣고 다시 실행하세요. (파일은 만들지 않음)");
  process.exit(1);
}

async function month(year, mm) {
  const q = new URLSearchParams({ solYear: String(year), solMonth: String(mm).padStart(2, "0"), _type: "json", numOfRows: "50" });
  // ServiceKey는 이미 인코딩된 키일 수 있어 URLSearchParams에 넣지 않고 그대로 붙인다.
  const res = await fetch(`${URL_BASE}?ServiceKey=${key}&${q}`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`${year}-${mm} HTTP ${res.status}`);
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${year}-${mm} JSON이 아닌 응답(키 오류일 수 있음): ${text.slice(0, 80).replace(key, "***")}`);
  }
  const header = body?.response?.header;
  if (header && header.resultCode !== "00") throw new Error(`${year}-${mm} ${header.resultCode} ${header.resultMsg}`);
  const item = body?.response?.body?.items?.item;
  const items = item == null ? [] : Array.isArray(item) ? item : [item]; // 1건이면 객체로 온다
  return items
    .filter((i) => i.isHoliday === "Y")
    .map((i) => {
      const d = String(i.locdate);
      return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, name: i.dateName };
    });
}

try {
  const all = [];
  for (const [y, m] of MONTHS) all.push(...(await month(y, m)));
  all.sort((a, b) => a.date.localeCompare(b.date));
  writeFileSync(OUT, JSON.stringify(all, null, 2) + "\n");
  console.log(`${OUT}에 ${all.length}건 저장`);
  for (const h of all) console.log(` ${h.date} ${h.name}`);
} catch (e) {
  console.error("공휴일을 받지 못했습니다(파일은 만들지 않음):", e.message);
  process.exit(1);
}
