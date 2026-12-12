// 서울관광 MCP 클라이언트. 부르는 법과 필드 이름은 AGENTS.md와 docs/ref/의 실제 응답을 따른다.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { CACHE_TTL_MS, TIMEOUT_MS } from "@/lib/engine/config";
import type { OfficialPlace } from "@/lib/types";

const DEFAULT_URL = "https://mcp.sto.or.kr/mcp";

export class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpstreamError";
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export type SeoulGroup = "attraction" | "festival" | "restaurant" | "shopping";
export type Mode = "live" | "cache" | "snapshot";

// ---------- 호출 ----------

const rpcSchema = z.object({
  result: z.object({ content: z.array(z.object({ text: z.string() })).min(1), isError: z.boolean().optional() }).optional(),
  error: z.object({ code: z.number().optional(), message: z.string().optional() }).optional(),
});

const innerSchema = z.object({ results: z.unknown(), status: z.string(), message: z.string().nullish() });

function parseBody(text: string, contentType: string): unknown {
  if (!contentType.includes("text/event-stream")) return JSON.parse(text);
  const lines = text.split(/\r?\n/).filter((l) => l.startsWith("data:"));
  if (lines.length === 0) throw new Error("no data line");
  return JSON.parse(lines[lines.length - 1].slice(5).trim());
}

export async function callSeoulTool<T>(
  name: string,
  args: Record<string, unknown>,
  timeoutMs: number = TIMEOUT_MS.SEOUL,
): Promise<T> {
  const url = process.env.SEOUL_MCP_URL || DEFAULT_URL;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      signal: ctrl.signal,
    });
    text = await res.text();
  } catch (e) {
    const aborted = ctrl.signal.aborted || (e instanceof Error && e.name === "AbortError");
    throw new UpstreamError(aborted ? `${name}: timeout after ${timeoutMs}ms` : `${name}: network error`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) throw new UpstreamError(`${name}: HTTP ${res.status}`);

  let rpc: z.infer<typeof rpcSchema>;
  try {
    rpc = rpcSchema.parse(parseBody(text, res.headers.get("content-type") ?? ""));
  } catch {
    throw new UpstreamError(`${name}: unreadable response`);
  }
  if (rpc.error) throw new UpstreamError(`${name}: rpc error ${rpc.error.code ?? ""}`.trim());
  if (!rpc.result || rpc.result.isError) throw new UpstreamError(`${name}: tool error`);

  let inner: z.infer<typeof innerSchema>;
  try {
    inner = innerSchema.parse(JSON.parse(rpc.result.content[0].text));
  } catch {
    throw new UpstreamError(`${name}: unreadable content`);
  }
  if (inner.status === "empty") throw new NotFoundError(`${name}: empty`);
  if (inner.status !== "ok") throw new UpstreamError(`${name}: status ${inner.status}`);
  return inner.results as T;
}

// ---------- 필드 대응 (docs/ref/detail-gyeongbokgung.json) ----------
// 필요한 필드만 고른다. description 같은 긴 글은 스키마에 없으므로 버려진다.

const str = z.string().nullish();
const num = z.number().nullish();
const scheduleSchema = z.object({ startDate: str, endDate: str, confirmed: z.boolean().nullish() }).nullish();

const detailSchema = z.object({
  id: z.string(),
  title: z.string(),
  location: z.object({ address: str, lat: num, lng: num }).nullish(),
  schedule: scheduleSchema,
  contact: z.object({ homepage: str }).nullish(),
  operating: z.object({ hours: str, closedDays: str, businessDays: str }).nullish(),
  langCids: z.record(z.string(), z.string()).nullish(),
  sourceUpdatedAt: str,
  fetchedAt: str,
});

function toSchedule(s: z.infer<typeof scheduleSchema>) {
  if (!s) return undefined;
  return { start: s.startDate ?? null, end: s.endDate ?? null, confirmed: s.confirmed === true };
}

export function toOfficialPlace(raw: unknown): OfficialPlace {
  const d = detailSchema.parse(raw);
  const place: OfficialPlace = {
    cid: d.id,
    name_ko: d.title,
    hours_raw: d.operating?.hours ?? null,
    closed_raw: d.operating?.closedDays ?? null,
    business_raw: d.operating?.businessDays ?? null,
    lat: d.location?.lat ?? null,
    lng: d.location?.lng ?? null,
  };
  if (d.location?.address) place.address = d.location.address;
  if (d.contact?.homepage) place.homepage = d.contact.homepage;
  if (d.sourceUpdatedAt) place.source_updated_at = d.sourceUpdatedAt;
  if (d.fetchedAt) place.fetched_at = d.fetchedAt;
  const schedule = toSchedule(d.schedule);
  if (schedule) place.schedule = schedule;
  return place;
}

// ---------- 캐시·스냅샷 ----------

const cache = new Map<string, { place: OfficialPlace; at: number }>();
let snapshotPath = join(process.cwd(), "data", "snapshot", "places.json");

// 스냅샷은 scripts/snapshot.mjs가 바꾸는 파일이라 import하지 않고 fs로 읽는다.
async function readSnapshot(cid: string): Promise<OfficialPlace | null> {
  try {
    const json = JSON.parse(await readFile(snapshotPath, "utf8")) as { places?: Record<string, OfficialPlace> };
    return json.places?.[cid] ?? null;
  } catch {
    return null;
  }
}

async function fetchPlace(cid: string): Promise<OfficialPlace> {
  return toOfficialPlace(await callSeoulTool<unknown>("get_content_detail", { id: cid }));
}

export async function getPlace(cid: string): Promise<{ place: OfficialPlace; mode: Mode }> {
  const hit = cache.get(cid);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { place: hit.place, mode: "cache" };

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const place = await fetchPlace(cid);
      cache.set(cid, { place, at: Date.now() });
      return { place, mode: "live" };
    } catch (e) {
      // 없는 cid는 다시 불러도, 옛 자료로 대신해도 안 된다.
      if (e instanceof NotFoundError) throw e;
      lastError = e;
    }
  }

  if (hit) return { place: hit.place, mode: "cache" };
  const snap = await readSnapshot(cid);
  if (snap) return { place: snap, mode: "snapshot" };
  throw lastError instanceof UpstreamError ? lastError : new UpstreamError(`get_content_detail: unavailable for ${cid}`);
}

// ---------- 언어별 cid ----------
// 영어(ENP…) 등 다른 언어 cid를 한국어 cid(KOP…)로 바꾼다. 다른 언어 상세의 title은 그 언어라
// name_ko에 넣으면 안 되므로, 영어 cid는 여기서 KOP로 바꾼 뒤 getPlace를 쓴다.
// 확정된 결과(찾음·ko 없음·없는 cid)만 캐시하고, 일시적 실패는 캐시하지 않고 null.

const koCidCache = new Map<string, string | null>();

export async function getKoCid(cid: string): Promise<string | null> {
  if (cid.startsWith("KOP")) return cid;
  if (koCidCache.has(cid)) return koCidCache.get(cid) ?? null;
  try {
    const d = detailSchema.parse(await callSeoulTool<unknown>("get_content_detail", { id: cid }));
    const ko = d.langCids?.ko ?? null;
    koCidCache.set(cid, ko);
    return ko;
  } catch (e) {
    if (e instanceof NotFoundError) koCidCache.set(cid, null);
    return null;
  }
}

// ---------- 검색 ----------

export type SearchItem = {
  id: string;
  title: string;
  lat: number | null;
  lng: number | null;
  address?: string;
  schedule?: { start: string | null; end: string | null; confirmed: boolean };
};

const searchItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  location: z.object({ address: str, lat: num, lng: num }).nullish(),
  schedule: scheduleSchema,
});

// 첫 쪽(20건)만. 결과는 관련도순이 아니므로 고르는 쪽에서 이름을 따로 맞춘다. 실패하면 빈 배열.
export async function searchPlaces(
  group: SeoulGroup,
  keyword: string,
  opts?: { start_date?: string; end_date?: string; language?: "ko" | "en" },
): Promise<SearchItem[]> {
  const args: Record<string, unknown> = { category_group: group };
  if (keyword) args.keyword = keyword;
  if (opts?.start_date) args.start_date = opts.start_date;
  if (opts?.end_date) args.end_date = opts.end_date;
  if (opts?.language) args.language = opts.language;
  try {
    const results = await callSeoulTool<unknown>("search_contents", args);
    if (!Array.isArray(results)) return [];
    const out: SearchItem[] = [];
    for (const r of results.slice(0, 20)) {
      const p = searchItemSchema.safeParse(r);
      if (!p.success) continue;
      const item: SearchItem = {
        id: p.data.id,
        title: p.data.title,
        lat: p.data.location?.lat ?? null,
        lng: p.data.location?.lng ?? null,
      };
      if (p.data.location?.address) item.address = p.data.location.address;
      const schedule = toSchedule(p.data.schedule);
      if (schedule) item.schedule = schedule;
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

// 테스트 전용
export const __test = {
  reset() {
    cache.clear();
    koCidCache.clear();
    snapshotPath = join(process.cwd(), "data", "snapshot", "places.json");
  },
  setSnapshotPath(p: string) {
    snapshotPath = p;
  },
};
