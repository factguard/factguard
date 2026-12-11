// M1b: 여러 날 일정 글을 날짜 머리글로 나눠 하루씩 동시에 GPT에 보낸다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "@/lib/engine/config";
import { __test, extractStops } from "@/lib/extract";
import { splitByDay } from "@/lib/extract/split";

const TODAY = "2026-12-12";

type Raw = { place: string; date: string | null; weekday: string | null; start: string | null; stay_min: number | null; quote: string };

// Gemini 9일 일정(영국인, 2027-01-12~01-20)과 같은 모양. 원문은 저장소에 없어 장소·형식을 런북대로 다시 적었다.
const DAYS: { header: string; md: string; wd: string; lines: [string, string, string][] }[] = [
  { header: "**1월 12일 (화) – 도착**", md: "01-12", wd: "tue", lines: [["17:30", "명동", "17:30 | 명동 도착 및 환전: 명동역 인근 환전소"], ["19:30", "N서울타워", "19:30 | N서울타워 전망대 야경"]] },
  { header: "**1월 13일 (수) – 궁궐**", md: "01-13", wd: "wed", lines: [["09:30", "경복궁", "09:30 | 경복궁 도착 및 한복 대여"], ["13:00", "국립현대미술관", "13:00 | 국립현대미술관 서울 관람"], ["16:00", "인사동", "16:00 | 인사동 쌈지길 산책"]] },
  { header: "**1월 14일 (목) – 덕수궁과 시장**", md: "01-14", wd: "thu", lines: [["13:30", "덕수궁", "13:30 | 덕수궁 돌담길 산책"], ["17:30", "광장시장", "17:30 | 광장시장 빈대떡 저녁"]] },
  { header: "**1월 15일 (금) – 박물관**", md: "01-15", wd: "fri", lines: [["10:00", "국립중앙박물관", "10:00 | 국립중앙박물관 관람"], ["15:00", "익선동", "15:00 | 익선동 한옥 골목 카페"]] },
  { header: "**1월 16일 (토) – 성수와 잠실**", md: "01-16", wd: "sat", lines: [["11:00", "성수동", "11:00 | 성수동 팝업 거리"], ["16:00", "롯데월드타워", "16:00 | 롯데월드타워 서울스카이"]] },
  { header: "**1월 17일 (일) – 한옥**", md: "01-17", wd: "sun", lines: [["10:00", "북촌한옥마을", "10:00 | 북촌한옥마을 산책"], ["14:00", "종묘", "14:00 | 종묘 관람"]] },
  { header: "**1월 18일 (월) – 공원**", md: "01-18", wd: "mon", lines: [["10:00", "서울숲", "10:00 | 서울숲 산책"], ["15:00", "홍대", "15:00 | 홍대 거리 공연"]] },
  { header: "**1월 19일 (화) – 민속**", md: "01-19", wd: "tue", lines: [["10:00", "국립민속박물관", "10:00 | 국립민속박물관 관람"], ["14:00", "창덕궁", "14:00 | 창덕궁 관람"]] },
  { header: "**1월 20일 (수) – 출국**", md: "01-20", wd: "wed", lines: [["10:00", "광화문광장", "10:00 | 광화문광장 마지막 산책"]] },
];
const PREFACE = "영국인 친구를 위한 서울 9일 여행 일정입니다.";
const NINE_DAYS = [PREFACE, ...DAYS.flatMap((d) => [d.header, ...d.lines.map((l) => l[2])])].join("\n");
const rowsOf = (i: number): Raw[] =>
  DAYS[i].lines.map(([start, place, line]) => ({ place, date: DAYS[i].md, weekday: DAYS[i].wd, start, stay_min: null, quote: line.slice(0, 40) }));

function ok(stops: Raw[]) {
  return new Response(
    JSON.stringify({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ stops }), refusal: null } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}
const status = (code: number) => new Response(JSON.stringify({ error: { message: "x" } }), { status: code });

const userContent = (init?: RequestInit) => String(JSON.parse(String(init?.body)).messages[1].content);
// 보낸 덩어리가 몇째 날인지(머리글 "1월 N일 (")로 찾는다. 없으면 -1.
const dayOf = (content: string) => DAYS.findIndex((d) => content.includes(d.header));

type Reply = (day: number, call: number) => Response | Promise<Response>;
function stubDays(reply: Reply, delayMs: (day: number) => number = () => 0) {
  const calls: number[] = [];
  let inFlight = 0;
  const peak = { max: 0 };
  const fn = vi.fn(async (_url: string, init?: RequestInit) => {
    const day = dayOf(userContent(init));
    calls.push(day);
    inFlight++;
    peak.max = Math.max(peak.max, inFlight);
    try {
      await new Promise((r) => setTimeout(r, delayMs(day)));
      return await reply(day, calls.filter((d) => d === day).length);
    } finally {
      inFlight--;
    }
  });
  vi.stubGlobal("fetch", fn);
  return { fn, calls, peak };
}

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

describe("splitByDay", () => {
  it("Gemini 9일 일정 → 덩어리 9개, 머리글은 날짜 줄, 이어 붙이면 원문 그대로", () => {
    const chunks = splitByDay(NINE_DAYS);
    expect(chunks).toHaveLength(9);
    expect(chunks.map((c) => c.header)).toEqual(DAYS.map((d) => d.header));
    expect(chunks[0].header).toContain("1월 12일 (화) – ");
    // 둘째 덩어리부터는 머리글 줄로 시작한다
    for (const c of chunks.slice(1)) expect(c.body.startsWith(c.header as string)).toBe(true);
    expect(chunks.map((c) => c.body).join("\n")).toBe(NINE_DAYS);
  });

  it("첫 머리글 앞의 글은 첫 덩어리에 붙는다(원문 순서 그대로)", () => {
    const chunks = splitByDay(NINE_DAYS);
    expect(chunks[0].body.startsWith(PREFACE + "\n" + DAYS[0].header)).toBe(true);
    expect(chunks[1].body).not.toContain(PREFACE);
  });

  it("머리글 1개 → 덩어리 1개(header null, 지금처럼 한 번에)", () => {
    const text = "1월 12일 (화)\n10:00 경복궁\n14:00 인사동";
    expect(splitByDay(text)).toEqual([{ header: null, body: text }]);
  });

  it("머리글 없는 글 → 덩어리 1개", () => {
    const text = "10:00 창덕궁 2시간 → 13:00 인사동 점심 → 15:40 경복궁 90분";
    expect(splitByDay(text)).toEqual([{ header: null, body: text }]);
  });

  it("머리글 모양: 마크다운 #·**·-, Day N, Mon, Jan 13, Jan 13, YYYY-MM-DD, MM/DD, 연도 붙은 한글 날짜", () => {
    const headers = [
      "## Day 1 – 1월 12일 (화): 궁궐",
      "**Day 2**",
      "- Wed, Jan 13",
      "Jan 14th: markets",
      "Friday, January 15, 2027",
      "2027-01-16 (토)",
      "01/17 (일)",
      "  2027년 1월 18일 월요일",
    ];
    const text = headers.map((h, i) => `${h}\n10:0${i} 경복궁`).join("\n");
    expect(splitByDay(text).map((c) => c.header)).toEqual(headers.map((h) => h.trim()));
  });

  it("머리글이 아닌 줄: 시각 줄, 목록의 시각 줄, 괄호로 시작하는 줄, 날짜가 줄 중간에 있는 줄", () => {
    const text = [
      "1월 12일 (화)",
      "10:00 경복궁",
      "- 12:30 국립민속박물관",
      "(Day 4~9 생략)",
      "오후에 1월 13일 공연 예매",
      "1월 13일 (수)",
      "09:30 | 창덕궁",
    ].join("\n");
    const chunks = splitByDay(text);
    expect(chunks.map((c) => c.header)).toEqual(["1월 12일 (화)", "1월 13일 (수)"]);
  });

  it("같은 날짜 머리글이 이어서 다시 나오면 한 덩어리(같은 날을 두 번 보내지 않는다)", () => {
    const text = ["1월 12일 (화) 오전", "10:00 경복궁", "1월 12일 (화) 오후", "15:00 인사동", "1월 13일 (수)", "10:00 창덕궁"].join("\n");
    const chunks = splitByDay(text);
    expect(chunks.map((c) => c.header)).toEqual(["1월 12일 (화) 오전", "1월 13일 (수)"]);
    expect(chunks[0].body).toBe("1월 12일 (화) 오전\n10:00 경복궁\n1월 12일 (화) 오후\n15:00 인사동");
  });

  it("날짜가 너무 많으면 이웃한 날끼리 묶어 덩어리를 12개 이하로(GPT 호출 수 상한)", () => {
    const text = Array.from({ length: 30 }, (_, i) => `1월 ${i + 1}일\n10:00 경복궁`).join("\n");
    const chunks = splitByDay(text);
    expect(chunks.length).toBeLessThanOrEqual(12);
    expect(chunks.map((c) => c.body).join("\n")).toBe(text);
    expect(chunks[0].header).toBe("1월 1일");
  });
});

describe("extractStops — 날짜별로 나눠 동시 호출", () => {
  it("9일 일정: 하루씩 9번 호출하고, 날짜 9개(2027-01-12~01-20)가 날짜 순서로 합쳐진다", async () => {
    // 앞날일수록 늦게 답해도 결과 순서는 날짜 순서
    const { fn, calls } = stubDays((day) => ok(rowsOf(day)), (day) => (9 - day) * 20);
    const r = await extractStops(NINE_DAYS, { today: TODAY });

    expect(fn).toHaveBeenCalledTimes(9);
    expect([...calls].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const all = DAYS.flatMap((d) => d.lines.map((l) => [l[1], `2027-${d.md}`]));
    expect(r.stops.map((s) => [s.place, s.date])).toEqual(all.slice(0, LIMITS.MAX_STOPS));
    expect([...new Set(r.stops.map((s) => s.date))]).toEqual(
      [...new Set(all.slice(0, LIMITS.MAX_STOPS).map((a) => a[1]))],
    );
    expect(r.warnings.filter((w) => /읽지 못했습니다|요일입니다/.test(w))).toEqual([]);
    // 상한(M2 전 12곳)에 걸려 잘린 장소만 기존 누락 경고 ①을 받는다. 읽은 장소에는 없다.
    const cut = all.slice(LIMITS.MAX_STOPS).map((x) => x[0]);
    const missing = r.warnings.filter((w) => w.includes("추출되지 않았습니다"));
    expect(missing.every((w) => cut.some((p) => w.includes(`'${p}'`)))).toBe(true);
    if (all.length <= LIMITS.MAX_STOPS) expect(missing).toEqual([]);
  });

  it("덩어리마다 GPT에 머리글 줄이 들어간다(날짜·요일을 읽어야 하므로)", async () => {
    const { fn } = stubDays((day) => ok(rowsOf(day)));
    await extractStops(NINE_DAYS, { today: TODAY });
    const contents = fn.mock.calls.map((c) => userContent(c[1] as RequestInit));
    for (const d of DAYS) expect(contents.some((c) => c.startsWith(`<data>\n`) && c.includes(d.header))).toBe(true);
    // 하루 덩어리에는 다른 날 머리글이 없다
    for (const c of contents) expect(DAYS.filter((d) => c.includes(d.header))).toHaveLength(1);
  });

  it("덩어리마다 300ms 걸려도 9덩어리 전체가 9×300ms보다 훨씬 짧다(동시 4개)", async () => {
    const { peak } = stubDays((day) => ok(rowsOf(day)), () => 300);
    const t0 = Date.now();
    await extractStops(NINE_DAYS, { today: TODAY });
    const ms = Date.now() - t0;
    expect(peak.max).toBe(4);
    expect(ms).toBeLessThan(9 * 300 * 0.6);
  });

  it("3번째 덩어리만 503 두 번(예비 모델 없음) → 나머지 8일 결과 + 그 날 경고, 그 날 장소로 누락 경고를 내지 않는다", async () => {
    vi.stubEnv("MODEL_FALLBACK", "");
    const { calls } = stubDays((day) => (day === 2 ? status(503) : ok(rowsOf(day))));
    const r = await extractStops(NINE_DAYS, { today: TODAY });

    expect(calls.filter((d) => d === 2)).toHaveLength(2);
    expect(r.stops.some((s) => s.date === "2027-01-14")).toBe(false);
    expect(r.stops.map((s) => s.date)).toContain("2027-01-13");
    expect(r.warnings).toContain("'1월 14일 (목)' 일정을 읽지 못했습니다. 그 날만 다시 넣어 주세요");
    expect(r.warnings.filter((w) => /덕수궁|광장시장/.test(w))).toEqual([]);
  });

  it("모든 덩어리가 실패 → UPSTREAM", async () => {
    vi.stubEnv("MODEL_FALLBACK", "");
    stubDays(() => status(503));
    await expect(extractStops(NINE_DAYS, { today: TODAY })).rejects.toMatchObject({ code: "UPSTREAM" });
  });

  it("실패한 날만 다시 부른다: 읽은 덩어리는 캐시", async () => {
    vi.stubEnv("MODEL_FALLBACK", "");
    let broken = true;
    const { fn } = stubDays((day) => (day === 2 && broken ? status(503) : ok(rowsOf(day))));
    await extractStops(NINE_DAYS, { today: TODAY });
    expect(fn).toHaveBeenCalledTimes(10);

    broken = false;
    const r = await extractStops(NINE_DAYS, { today: TODAY });
    expect(fn).toHaveBeenCalledTimes(11);
    expect(r.warnings.filter((w) => /읽지 못했습니다/.test(w))).toEqual([]);
  });

  it("장소 수 상한(LIMITS.MAX_STOPS)은 합친 뒤에 한 번 적용한다", async () => {
    // 하루 5곳씩 9일 = 45곳. 상한보다 많을 때만 잘린다.
    const per = 5;
    const days = DAYS.map((d, i) => ({ ...d, lines: Array.from({ length: per }, (_, k) => [`1${k}:00`, `장소${i}${k}`, `1${k}:00 | 장소${i}${k}`] as [string, string, string]) }));
    const text = days.flatMap((d) => [d.header, ...d.lines.map((l) => l[2])]).join("\n");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: RequestInit) => {
        const i = dayOf(userContent(init));
        return ok(days[i].lines.map(([start, place, line]) => ({ place, date: days[i].md, weekday: days[i].wd, start, stay_min: null, quote: line })));
      }),
    );
    const r = await extractStops(text, { today: TODAY });
    const total = days.length * per;
    expect(r.stops).toHaveLength(Math.min(total, LIMITS.MAX_STOPS));
    if (total > LIMITS.MAX_STOPS) {
      expect(r.warnings.filter((w) => w.includes(`${LIMITS.MAX_STOPS}곳을 넘어`))).toHaveLength(1);
      expect(r.stops[0].place).toBe("장소00");
    }
  });
});
