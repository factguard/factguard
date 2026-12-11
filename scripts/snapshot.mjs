// data/places.json의 cid(null 제외)를 서울관광 MCP에서 받아 data/snapshot/places.json에 병합 저장한다.
// 새로 받은 cid만 바꾸고, 받지 못한 cid와 이번에 부르지 않은 cid는 기존 값을 그대로 둔다.
// 프로젝트 TS를 import하지 않고 HTTP로만 부른다. 필드 대응은 lib/official/seoul.ts의 toOfficialPlace와 같다.
// 사용: npm run snapshot            (data/places.json의 cid 전부)
//       node scripts/snapshot.mjs KOP000295 KOP000072   (지정한 cid만)
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLACES = join(root, "data", "places.json");
const OUT = join(root, "data", "snapshot", "places.json");
const URL_ = process.env.SEOUL_MCP_URL || "https://mcp.sto.or.kr/mcp";
const TIMEOUT_MS = 10000;

async function callTool(name, args) {
  const res = await fetch(URL_, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const ct = res.headers.get("content-type") ?? "";
  let rpc;
  if (ct.includes("text/event-stream")) {
    const lines = text.split(/\r?\n/).filter((l) => l.startsWith("data:"));
    rpc = JSON.parse(lines[lines.length - 1].slice(5).trim());
  } else {
    rpc = JSON.parse(text);
  }
  if (rpc.error || !rpc.result || rpc.result.isError) throw new Error("rpc error");
  const inner = JSON.parse(rpc.result.content[0].text);
  if (inner.status !== "ok") throw new Error(`status ${inner.status}`);
  return inner.results;
}

function toOfficialPlace(d) {
  const p = {
    cid: d.id,
    name_ko: d.title,
    hours_raw: d.operating?.hours ?? null,
    closed_raw: d.operating?.closedDays ?? null,
    business_raw: d.operating?.businessDays ?? null,
    lat: d.location?.lat ?? null,
    lng: d.location?.lng ?? null,
  };
  if (d.location?.address) p.address = d.location.address;
  if (d.contact?.homepage) p.homepage = d.contact.homepage;
  if (d.sourceUpdatedAt) p.source_updated_at = d.sourceUpdatedAt;
  if (d.fetchedAt) p.fetched_at = d.fetchedAt;
  if (d.schedule) {
    p.schedule = { start: d.schedule.startDate ?? null, end: d.schedule.endDate ?? null, confirmed: d.schedule.confirmed === true };
  }
  return p;
}

async function loadCids() {
  const fromArgs = process.argv.slice(2).filter(Boolean);
  if (fromArgs.length) return fromArgs;
  if (!existsSync(PLACES)) {
    console.error("data/places.json이 없습니다. cid를 인자로 주세요: node scripts/snapshot.mjs KOP000295 ...");
    process.exit(1);
  }
  const entries = JSON.parse(await readFile(PLACES, "utf8"));
  const list = Array.isArray(entries) ? entries : Object.values(entries);
  return [...new Set(list.map((e) => e?.cid).filter((c) => typeof c === "string" && c))];
}

// 기존 스냅샷. 없으면 빈 것에서 시작하고, 읽을 수 없으면 덮어쓰지 않도록 멈춘다.
async function loadExisting() {
  if (!existsSync(OUT)) return {};
  try {
    const json = JSON.parse(await readFile(OUT, "utf8"));
    return json && typeof json.places === "object" && json.places ? json.places : {};
  } catch (e) {
    console.error(`기존 스냅샷을 읽을 수 없어 저장하지 않습니다: ${e.message}`);
    process.exit(1);
  }
}

const cids = await loadCids();
const existing = await loadExisting();
const fresh = {};
const failed = [];
for (const cid of cids) {
  try {
    fresh[cid] = toOfficialPlace(await callTool("get_content_detail", { id: cid }));
  } catch (e) {
    failed.push(`${cid} (${e.message})`);
  }
}

const places = { ...existing, ...fresh };
const kept = Object.keys(existing).filter((cid) => !(cid in fresh)).length;

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify({ saved_at: new Date().toISOString(), places }, null, 2) + "\n");
if (failed.length) console.log(`failed: ${failed.join(", ")}`);
console.log(`새로 받음 ${Object.keys(fresh).length}, 기존 유지 ${kept}, 실패 ${failed.length}`);
if (failed.length) process.exitCode = 1;
