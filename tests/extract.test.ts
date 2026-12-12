import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test, extractStops } from "@/lib/extract";
import { ServiceError } from "@/lib/service";

type Raw = { place: string; date: string | null; weekday: string | null; start: string | null; stay_min: number | null; quote: string };

// OpenAI chat/completions 응답 모양
function ok(stops: Raw[]) {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ stops }), refusal: null } }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}
const status = (code: number) => new Response(JSON.stringify({ error: { message: "x" } }), { status: code });
const refusal = () =>
  new Response(
    JSON.stringify({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: null, refusal: "no" } }] }),
    { status: 200 },
  );

const TEXT = "10:00 창덕궁 2시간 → 15:40 경복궁 90분";
const STOPS: Raw[] = [
  { place: "창덕궁", date: null, weekday: null, start: "10:00", stay_min: 120, quote: "10:00 창덕궁 2시간" },
  { place: "경복궁", date: null, weekday: null, start: "15:40", stay_min: 90, quote: "15:40 경복궁 90분" },
];

function stubFetch(...responses: (() => Response)[]) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("unexpected fetch");
    return next();
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
const modelOf = (fn: ReturnType<typeof stubFetch>, i: number) =>
  JSON.parse(String((fn.mock.calls[i][1] as RequestInit).body)).model;

beforeEach(() => {
  __test.reset();
  __test.setRetryDelay(0);
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("MODEL_PRIMARY", "primary-model");
  vi.stubEnv("MODEL_FALLBACK", "fallback-model");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("extractStops — 호출", () => {
  it("정상: Stop[]으로 바꾸고 null은 뺀다", async () => {
    const fn = stubFetch(() => ok(STOPS));
    const r = await extractStops(TEXT);
    expect(r.stops).toEqual([
      { place: "창덕궁", start: "10:00", stay_min: 120, quote: "10:00 창덕궁 2시간" },
      { place: "경복궁", start: "15:40", stay_min: 90, quote: "15:40 경복궁 90분" },
    ]);
    expect(r.warnings).toEqual([]);
    expect(fn).toHaveBeenCalledTimes(1);
    const [url, init] = fn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
  });

  it("요청 본문: strict json_schema, system은 prompts/extract.md, user는 <data>로 감쌈, 생성 옵션 없음", async () => {
    const fn = stubFetch(() => ok(STOPS));
    await extractStops(TEXT);
    const body = JSON.parse(String((fn.mock.calls[0][1] as RequestInit).body));
    expect(body.model).toBe("primary-model");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.response_format.json_schema.name).toBe("stops");
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content).toContain("추출기");
    expect(body.messages[1]).toEqual({ role: "user", content: `<data>\n${TEXT}\n</data>` });
    expect(body).not.toHaveProperty("temperature");
  });

  it("503 → 재시도 → 성공", async () => {
    const fn = stubFetch(() => status(503), () => ok(STOPS));
    const r = await extractStops(TEXT);
    expect(r.stops).toHaveLength(2);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(modelOf(fn, 1)).toBe("primary-model");
  });

  it("두 모델 모두 실패 → UPSTREAM 오류 (primary 2회 + fallback 1회)", async () => {
    const fn = stubFetch(() => status(503), () => status(503), () => status(500));
    await expect(extractStops(TEXT)).rejects.toMatchObject({ code: "UPSTREAM" });
    expect(fn).toHaveBeenCalledTimes(3);
    expect(modelOf(fn, 2)).toBe("fallback-model");
  });

  it("401 → 재시도 없이 오류", async () => {
    const fn = stubFetch(() => status(401));
    const err = await extractStops(TEXT).catch((e) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect(err.code).toBe("UPSTREAM");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("오류 메시지에 키와 글이 들어가지 않는다", async () => {
    stubFetch(() => status(401));
    const err = await extractStops(TEXT).catch((e) => e);
    expect(String(err.message)).not.toContain("test-key");
    expect(String(err.message)).not.toContain("창덕궁");
  });

  it("FALLBACK 비어 있음 + PRIMARY 두 번 503 → 예비 호출 없이 오류", async () => {
    vi.stubEnv("MODEL_FALLBACK", "");
    const fn = stubFetch(() => status(503), () => status(503));
    await expect(extractStops(TEXT)).rejects.toMatchObject({ code: "UPSTREAM" });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("refusal → 실패 처리 (재시도 없이 예비 모델로, 예비도 거절하면 오류)", async () => {
    const fn = stubFetch(refusal, refusal);
    await expect(extractStops(TEXT)).rejects.toMatchObject({ code: "UPSTREAM" });
    expect(fn).toHaveBeenCalledTimes(2);
    expect(modelOf(fn, 1)).toBe("fallback-model");
  });

  it("같은 글은 캐시에서 돌려준다", async () => {
    const fn = stubFetch(() => ok(STOPS));
    const a = await extractStops(TEXT);
    const b = await extractStops(TEXT);
    expect(b).toEqual(a);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("extractStops — 검증과 누락 감시", () => {
  it("① 글에 Insadong이 있는데 추출되지 않음 → 경고", async () => {
    stubFetch(() =>
      ok([{ place: "Changdeokgung", date: null, weekday: null, start: null, stay_min: null, quote: "Changdeokgung in the morning" }]),
    );
    const r = await extractStops("Changdeokgung in the morning, then Insadong");
    expect(r.warnings).toContain("'Insadong'이(가) 글에 있지만 추출되지 않았습니다");
  });

  it("② 글에 없는 Deoksugung → 버림 + 경고", async () => {
    stubFetch(() =>
      ok([
        { place: "Changdeokgung", date: null, weekday: null, start: null, stay_min: null, quote: "Changdeokgung" },
        { place: "Deoksugung", date: null, weekday: null, start: null, stay_min: null, quote: "Deoksugung" },
      ]),
    );
    const r = await extractStops("Changdeokgung in the morning");
    expect(r.stops.map((s) => s.place)).toEqual(["Changdeokgung"]);
    expect(r.warnings.some((w) => w.includes("Deoksugung"))).toBe(true);
  });

  it("② 공백·대소문자는 무시하고 글자 그대로 비교한다", async () => {
    stubFetch(() => ok([{ place: "changdeok gung", date: null, weekday: null, start: null, stay_min: null, quote: "x" }]));
    const r = await extractStops("CHANGDEOKGUNG in the morning");
    expect(r.stops).toHaveLength(1);
  });

  it("③ 글의 HH:MM이 추출된 start보다 많으면 경고", async () => {
    stubFetch(() => ok([{ ...STOPS[0] }, { ...STOPS[1], start: null }]));
    const r = await extractStops(TEXT);
    expect(r.warnings.some((w) => w.includes("시각"))).toBe(true);
  });

  it("13곳은 자르지 않고 모두 유지한다", async () => {
    const text = Array.from({ length: 13 }, (_, i) => `장소${i + 1}`).join(" → ");
    stubFetch(() =>
      ok(Array.from({ length: 13 }, (_, i) => ({ place: `장소${i + 1}`, date: null, weekday: null, start: null, stay_min: null, quote: `장소${i + 1}` }))),
    );
    const r = await extractStops(text);
    expect(r.stops).toHaveLength(13);
    expect(r.warnings).toEqual([]);
  });

  it("60곳을 넘으면 앞 60곳만 쓰고 경고", async () => {
    const text = Array.from({ length: 61 }, (_, i) => `장소${i + 1}`).join(" → ");
    stubFetch(() =>
      ok(Array.from({ length: 61 }, (_, i) => ({ place: `장소${i + 1}`, date: null, weekday: null, start: null, stay_min: null, quote: `장소${i + 1}` }))),
    );
    const r = await extractStops(text);
    expect(r.stops).toHaveLength(60);
    expect(r.stops[59].place).toBe("장소60");
    expect(r.warnings.some((w) => w.includes("60"))).toBe(true);
  });

  it("형식이 틀린 값(start 25:00, stay_min 3)은 비우고 경고, 장소는 남긴다", async () => {
    stubFetch(() => ok([{ place: "창덕궁", date: "2026-13-40", weekday: null, start: "25:00", stay_min: 3, quote: "창덕궁" }]));
    const r = await extractStops("창덕궁");
    expect(r.stops).toEqual([{ place: "창덕궁", quote: "창덕궁" }]);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});
