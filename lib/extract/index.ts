// 일정 글 → Stop[] 추출. LLM(OpenAI GPT)은 이 폴더에서만 쓴다. 판정에는 쓰지 않는다.
// 글·응답·키는 로그에 남기지 않고, 오류 메시지에도 넣지 않는다.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { LIMITS, TIMEOUT_MS } from "@/lib/engine/config";
import { loadPlaces } from "@/lib/data";
import { ServiceError } from "@/lib/service";
import type { Stop } from "@/lib/types";
import { cleanPlaceName } from "./clean";
import { resolveDate } from "./date";
import { dayLabel, splitByDay } from "./split";

const API_URL = "https://api.openai.com/v1/chat/completions";
const CACHE_MAX = 100;
// M1b: 날짜별 덩어리를 동시에 이만큼까지 GPT에 보낸다.
const CONCURRENCY = 4;
let retryDelayMs = 1000;

export type ExtractResult = { stops: Stop[]; warnings: string[] };

// strict 모드: 모든 객체에 additionalProperties false, 모든 속성 required, 비어도 되는 값은 "null" 포함
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["stops"],
  properties: {
    stops: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["place", "date", "weekday", "start", "stay_min", "quote"],
        properties: {
          place: { type: "string" },
          date: { type: ["string", "null"] },
          weekday: { type: ["string", "null"], enum: ["mon", "tue", "wed", "thu", "fri", "sat", "sun", null] },
          start: { type: ["string", "null"] },
          stay_min: { type: ["integer", "null"] },
          quote: { type: "string" },
        },
      },
    },
  },
} as const;

const rawSchema = z.object({
  stops: z.array(
    z.object({
      place: z.string(),
      // 연도가 있으면 YYYY-MM-DD, 없으면 MM-DD. 실제 날짜인지·연도는 resolveDate가 정한다.
      date: z
        .string()
        .regex(/^(\d{4}-)?\d{2}-\d{2}$/)
        .nullable(),
      weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]).nullable(),
      start: z.string().nullable(),
      stay_min: z.number().nullable(),
      quote: z.string(),
    }),
  ),
});
type RawStops = z.infer<typeof rawSchema>["stops"];

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }),
      }),
    )
    .min(1),
});

// ---------- 호출 ----------

// fatal: 400·401·403 — 다시 불러도 소용없음. retryable: 429·5xx·타임아웃. fail: 그 밖(거절, 형식 오류 등)
class AttemptError extends Error {
  constructor(readonly kind: "fatal" | "retryable" | "fail") {
    super(kind);
  }
}

let promptPromise: Promise<string> | null = null;
function systemPrompt(): Promise<string> {
  promptPromise ??= readFile(join(process.cwd(), "prompts", "extract.md"), "utf8").catch((e) => {
    promptPromise = null;
    throw e;
  });
  return promptPromise;
}

// <data> 경계를 글 안에서 닫거나 다시 열지 못하게 한다(원문 비교는 바꾸지 않은 글로 한다).
function wrapData(text: string): string {
  return "<data>\n" + text.replace(/<(\/?)data>/gi, "‹$1data›") + "\n</data>";
}

async function callModel(model: string, key: string, text: string): Promise<RawStops> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS.LLM);
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: await systemPrompt() },
          { role: "user", content: wrapData(text) },
        ],
        response_format: { type: "json_schema", json_schema: { name: "stops", strict: true, schema: SCHEMA } },
      }),
      signal: ctrl.signal,
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new AttemptError("fatal");
    if (res.status === 429 || res.status >= 500) throw new AttemptError("retryable");
    if (!res.ok) throw new AttemptError("fail");
    body = await res.json();
  } catch (e) {
    if (e instanceof AttemptError) throw e;
    throw new AttemptError(ctrl.signal.aborted ? "retryable" : "fail");
  } finally {
    clearTimeout(timer);
  }

  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new AttemptError("fail");
  const choice = parsed.data.choices[0];
  if (choice.message.refusal || choice.finish_reason !== "stop" || !choice.message.content) {
    throw new AttemptError("fail");
  }
  try {
    return rawSchema.parse(JSON.parse(choice.message.content)).stops;
  } catch {
    throw new AttemptError("fail");
  }
}

const upstream = () =>
  new ServiceError("UPSTREAM", "일정 글을 읽지 못했습니다. 잠시 후 다시 시도하거나 장소 목록으로 보내 주세요.");

// PRIMARY → (429·5xx·타임아웃이면 잠시 뒤 1회 재시도) → FALLBACK 1회 → UPSTREAM 오류
async function callWithFallback(text: string): Promise<RawStops> {
  const key = process.env.OPENAI_API_KEY;
  const primary = process.env.MODEL_PRIMARY;
  const fallback = process.env.MODEL_FALLBACK;
  if (!key || !primary) throw upstream();

  try {
    return await callModel(primary, key, text);
  } catch (e) {
    const kind = e instanceof AttemptError ? e.kind : "fail";
    if (kind === "fatal") throw upstream();
    if (kind === "retryable") {
      await new Promise((r) => setTimeout(r, retryDelayMs));
      try {
        return await callModel(primary, key, text);
      } catch (e2) {
        if (e2 instanceof AttemptError && e2.kind === "fatal") throw upstream();
      }
    }
  }

  if (!fallback) throw upstream();
  try {
    return await callModel(fallback, key, text);
  } catch {
    throw upstream();
  }
}

// ---------- 검증·누락 감시 (코드만, LLM 없음) ----------

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

const validTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// 같은 날짜(둘 다 없음 포함)에 바로 앞과 같은 장소가 연달아 나오면 하나로 합친다.
// 앞의 start를 쓰고, 앞에 stay_min이 없으면 바로 다음 start까지의 분을 체류로(LIMITS.STAY_MIN~LIMITS.STAY_MAX일 때만).
function mergeRepeats(stops: Stop[]): void {
  for (let i = stops.length - 1; i > 0; i--) {
    const prev = stops[i - 1];
    const cur = stops[i];
    if (prev.date !== cur.date || norm(prev.place) !== norm(cur.place)) continue;
    if (prev.stay_min === undefined && prev.start && cur.start) {
      const gap = toMinutes(cur.start) - toMinutes(prev.start);
      if (gap >= LIMITS.STAY_MIN && gap <= LIMITS.STAY_MAX) prev.stay_min = gap;
    }
    stops.splice(i, 1);
  }
}

// 덩어리 하나: 검증 ②·날짜 해석·연속 장소 합치기. starts는 합치기 전의 start 수(③에 쓴다).
function chunkStops(raw: RawStops, text: string, today: string, warnings: string[]): { stops: Stop[]; starts: number } {
  const textN = norm(text);
  const stops: Stop[] = [];
  for (const r of raw) {
    // M1c: 받은 직후 이름을 다듬는다(끝의 활동어·앞의 큰 지역명). quote는 그대로 둔다.
    const place = cleanPlaceName(r.place);
    if (place.length < 1 || place.length > LIMITS.MAX_PLACE_LEN) {
      warnings.push(`장소 이름 길이가 맞지 않는 항목을 뺐습니다`);
      continue;
    }
    // ② 글에 글자 그대로 없는 장소는 지어낸 것으로 보고 뺀다
    if (!textN.includes(norm(place))) {
      warnings.push(`'${place}'은(는) 글에 없어 뺐습니다`);
      continue;
    }
    const stop: Stop = { place };
    const resolved = resolveDate(r.date, r.weekday, today);
    if (resolved.date !== null) stop.date = resolved.date;
    // 같은 날짜 머리글 아래 장소들은 같은 경고를 내므로 한 번만 넣는다.
    if (resolved.warning && !warnings.includes(resolved.warning)) warnings.push(resolved.warning);
    if (r.start !== null) {
      if (validTime(r.start)) stop.start = r.start;
      else warnings.push(`'${place}'의 시각 형식이 맞지 않아 비웠습니다`);
    }
    if (r.stay_min !== null) {
      if (Number.isInteger(r.stay_min) && r.stay_min >= LIMITS.STAY_MIN && r.stay_min <= LIMITS.STAY_MAX) stop.stay_min = r.stay_min;
      else warnings.push(`'${place}'의 머무는 시간이 범위(${LIMITS.STAY_MIN}~${LIMITS.STAY_MAX}분)를 벗어나 비웠습니다`);
    }
    if (r.quote) stop.quote = r.quote;
    stops.push(stop);
  }

  // ③에서 쓸 start 수는 합치기 전에 센다(합쳐서 사라진 시각은 추출된 것으로 본다).
  const starts = stops.filter((s) => s.start).length;
  mergeRepeats(stops);
  return { stops, starts };
}

// 합친 뒤 한 번: 장소 수 상한, 누락 감시 ①·③. text는 읽어 낸 덩어리들의 글(모두 읽었으면 원문 전체).
function finishStops(stops: Stop[], starts: number, text: string, warnings: string[]): void {
  const textN = norm(text);
  if (stops.length > LIMITS.MAX_STOPS) {
    warnings.push(`장소가 ${LIMITS.MAX_STOPS}곳을 넘어 앞 ${LIMITS.MAX_STOPS}곳만 확인합니다`);
    stops.length = LIMITS.MAX_STOPS;
  }

  // ① 정답 목록의 별칭이 글에 있는데 추출된 장소 어디에도 없음.
  //    추출된 장소의 quote에 그 이름이 들어 있으면 그 줄에서 다른 이름으로 뽑힌 것이라 경고하지 않는다
  //    ("인사동 쌈지길" 줄에서 "쌈지길"만 뽑혀도 인사동은 빠진 게 아니다).
  const placesN = stops.map((s) => norm(s.place));
  const quotesN = stops.map((s) => norm(s.quote ?? ""));
  for (const entry of loadPlaces()) {
    const names = [entry.name_ko, ...entry.names].filter(Boolean);
    const inText = names.filter((n) => textN.includes(norm(n))).sort((a, b) => norm(b).length - norm(a).length);
    if (inText.length === 0) continue;
    const extracted = names.some(
      (n) =>
        placesN.some((p) => p.includes(norm(n)) || norm(n).includes(p)) ||
        quotesN.some((q) => q.includes(norm(n))),
    );
    if (!extracted) warnings.push(`'${inText[0]}'이(가) 글에 있지만 추출되지 않았습니다`);
  }

  // ③ 글의 시각 수가 추출된 start 수보다 많음
  const timesInText = (text.match(/(?<!\d)([01]?\d|2[0-3]):[0-5]\d(?!\d)/g) ?? []).length;
  // 공항·이동 줄을 빼고 연속 일정을 합치면 시각이 덜 읽히는 게 정상이라 절반 이상이면 안내만 한다.
  if (timesInText > starts) {
    warnings.push(
      starts * 2 < timesInText
        ? `글에 시각이 ${timesInText}개 있지만 ${starts}개만 추출되었습니다`
        : `글의 시각 ${timesInText}개 중 ${starts}개를 방문지로 읽었습니다(공항·이동 줄과 같은 장소의 연속 일정은 합침)`,
    );
  }
}

// ---------- 공개 함수 ----------

// 덩어리 글 → GPT 응답(검증 전). 연도·요일은 받은 뒤 코드가 정하므로 오늘 날짜와 상관없다.
// 실패한 덩어리는 넣지 않는다(다시 넣으면 그 날만 다시 부른다).
const cache = new Map<string, RawStops>();

async function readChunk(text: string): Promise<RawStops> {
  const hash = createHash("sha256").update(text).digest("hex");
  const hit = cache.get(hash);
  if (hit) return hit;
  const raw = await callWithFallback(text);
  cache.set(hash, raw);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return raw;
}

// 순서를 지키며 동시에 limit개까지 돌린다. fn은 던지지 않아야 한다.
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// 오늘 날짜(서울). 연도 없는 "MM-DD"를 이 날 포함 이후로 정한다.
function seoulToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

// opts.today는 테스트에서 주입한다("YYYY-MM-DD").
export async function extractStops(text: string, opts: { today?: string } = {}): Promise<ExtractResult> {
  const today = opts.today ?? seoulToday();
  // M1b: 날짜 머리글이 2개 이상이면 하루씩 나눠 동시에 읽는다(1개 이하면 지금처럼 한 번).
  const chunks = splitByDay(text);
  const settled = await mapLimit(chunks, CONCURRENCY, (c) =>
    readChunk(c.body).then(
      (raw) => ({ raw }),
      (error: unknown) => ({ error }),
    ),
  );
  // 모두 실패하면 지금처럼 오류(첫 덩어리의 오류, 보통 UPSTREAM)
  const failed = settled.filter((s) => "error" in s);
  if (failed.length === settled.length) throw (failed[0] as { error: unknown }).error;

  const warnings: string[] = [];
  const stops: Stop[] = [];
  const read: string[] = [];
  let starts = 0;
  settled.forEach((s, i) => {
    if (!("raw" in s)) {
      warnings.push(`'${dayLabel(chunks[i])}' 일정을 읽지 못했습니다. 그 날만 다시 넣어 주세요`);
      return;
    }
    const part = chunkStops(s.raw, chunks[i].body, today, warnings);
    stops.push(...part.stops);
    starts += part.starts;
    read.push(chunks[i].body);
  });
  // 못 읽은 날의 장소·시각으로 누락 경고를 내지 않도록, 읽은 덩어리의 글로만 감시한다.
  finishStops(stops, starts, read.join("\n"), warnings);
  return { stops, warnings };
}

// 테스트 전용
export const __test = {
  reset() {
    cache.clear();
    promptPromise = null;
    retryDelayMs = 1000;
  },
  setRetryDelay(ms: number) {
    retryDelayMs = ms;
  },
};
