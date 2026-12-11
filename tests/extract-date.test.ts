// M1 날짜 자동 입력과 요일 대조. 연도는 LLM이 아니라 코드(resolveDate)가 정한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test, extractStops } from "@/lib/extract";
import { resolveDate } from "@/lib/extract/date";

const TODAY = "2026-12-12";

describe("resolveDate (today = 2026-12-12)", () => {
  it('"01-12" + tue → 2027-01-12, 경고 없음', () => {
    expect(resolveDate("01-12", "tue", TODAY)).toEqual({ date: "2027-01-12" });
  });

  it('"01-12" + wed → 2027-01-12 + 요일 경고(날짜는 그대로)', () => {
    expect(resolveDate("01-12", "wed", TODAY)).toEqual({
      date: "2027-01-12",
      warning: "'1월 12일(수)'로 적혀 있지만 2027-01-12는 화요일입니다",
    });
  });

  it('"12-14" + mon → 2026-12-14', () => {
    expect(resolveDate("12-14", "mon", TODAY)).toEqual({ date: "2026-12-14" });
  });

  it('"12-12"(오늘) → 2026-12-12', () => {
    expect(resolveDate("12-12", null, TODAY)).toEqual({ date: "2026-12-12" });
  });

  it('"12-11"(어제, weekday 없음) → 2027-12-11', () => {
    expect(resolveDate("12-11", null, TODAY)).toEqual({ date: "2027-12-11" });
  });

  it('"02-29" → 다음 윤년 2028-02-29', () => {
    expect(resolveDate("02-29", null, TODAY)).toEqual({ date: "2028-02-29" });
  });

  it('"02-30" → null + 경고', () => {
    const r = resolveDate("02-30", null, TODAY);
    expect(r.date).toBeNull();
    expect(r.warning).toBeTruthy();
  });

  it('"2027-01-12" + wed → 그대로 + 요일 경고', () => {
    const r = resolveDate("2027-01-12", "wed", TODAY);
    expect(r.date).toBe("2027-01-12");
    expect(r.warning).toContain("2027-01-12는 화요일입니다");
  });

  it('"2027-02-30"(없는 날짜) → null + 경고', () => {
    const r = resolveDate("2027-02-30", null, TODAY);
    expect(r.date).toBeNull();
    expect(r.warning).toBeTruthy();
  });

  it("null → null", () => {
    expect(resolveDate(null, null, TODAY)).toEqual({ date: null });
  });
});

// ---------- extractStops에 연결 ----------

type Raw = {
  place: string;
  date: string | null;
  weekday: string | null;
  start: string | null;
  stay_min: number | null;
  quote: string;
};

function ok(stops: Raw[]) {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ stops }), refusal: null } }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

// M1b부터 날짜 머리글이 2개 이상이면 하루씩 따로 부른다. 그 덩어리에 원문(quote)이 있는 줄만 돌려준다.
function stubFetch(stops: Raw[]) {
  const fn = vi.fn(async (_url: string, init?: RequestInit) => {
    void _url;
    const content = String(JSON.parse(String(init?.body)).messages[1].content);
    return ok(stops.filter((s) => content.includes(s.quote)));
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

// 여러 날 일정(9일 중 앞 3일). 날짜 머리글 아래 장소들에 그 날짜가 붙어야 한다.
const MULTI_DAY = [
  "**Day 1 – 1월 12일 (화): 궁궐과 한옥**",
  "- 10:00 경복궁 (2시간)",
  "- 12:30 국립민속박물관",
  "- 오후 북촌한옥마을 산책",
  "**Day 2 – 1월 13일 (수)**",
  "- 09:30 창덕궁 후원",
  "- 점심 인사동",
  "**Day 3 – 1월 14일 (목)**",
  "- 종묘",
  "- 저녁 N서울타워 야경",
  "(Day 4~9 생략)",
].join("\n");

const MULTI_DAY_RAW: Raw[] = [
  { place: "경복궁", date: "01-12", weekday: "tue", start: "10:00", stay_min: 120, quote: "10:00 경복궁 (2시간)" },
  { place: "국립민속박물관", date: "01-12", weekday: "tue", start: "12:30", stay_min: null, quote: "12:30 국립민속박물관" },
  { place: "북촌한옥마을", date: "01-12", weekday: "tue", start: null, stay_min: null, quote: "오후 북촌한옥마을 산책" },
  { place: "창덕궁", date: "01-13", weekday: "wed", start: "09:30", stay_min: null, quote: "09:30 창덕궁 후원" },
  { place: "인사동", date: "01-13", weekday: "wed", start: null, stay_min: null, quote: "점심 인사동" },
  { place: "종묘", date: "01-14", weekday: "thu", start: null, stay_min: null, quote: "종묘" },
  { place: "N서울타워", date: "01-14", weekday: "thu", start: null, stay_min: null, quote: "저녁 N서울타워 야경" },
];

describe("extractStops — 날짜 채우기", () => {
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

  it("여러 날 일정 앞 3일: 7곳의 날짜가 2027-01-12·13·14로 채워지고 경고가 없다", async () => {
    stubFetch(MULTI_DAY_RAW);
    const r = await extractStops(MULTI_DAY, { today: TODAY });

    expect(r.stops.map((s) => [s.place, s.date])).toEqual([
      ["경복궁", "2027-01-12"],
      ["국립민속박물관", "2027-01-12"],
      ["북촌한옥마을", "2027-01-12"],
      ["창덕궁", "2027-01-13"],
      ["인사동", "2027-01-13"],
      ["종묘", "2027-01-14"],
      ["N서울타워", "2027-01-14"],
    ]);
    expect(r.warnings).toEqual([]);
    // weekday는 Stop에 남기지 않는다(대조에만 쓴다).
    expect(r.stops.every((s) => !("weekday" in s))).toBe(true);
  });

  it("같은 요일 경고는 한 번만 넣는다", async () => {
    const text = "1월 12일 (수)\n- 경복궁\n- 창덕궁";
    stubFetch([
      { place: "경복궁", date: "01-12", weekday: "wed", start: null, stay_min: null, quote: "경복궁" },
      { place: "창덕궁", date: "01-12", weekday: "wed", start: null, stay_min: null, quote: "창덕궁" },
    ]);
    const r = await extractStops(text, { today: TODAY });

    expect(r.stops.map((s) => s.date)).toEqual(["2027-01-12", "2027-01-12"]);
    expect(r.warnings).toEqual(["'1월 12일(수)'로 적혀 있지만 2027-01-12는 화요일입니다"]);
  });

  it("GPT에 보내는 strict 스키마에 weekday가 있고 required다", async () => {
    const fn = stubFetch(MULTI_DAY_RAW);
    await extractStops(MULTI_DAY, { today: TODAY });

    const body = JSON.parse(String((fn.mock.calls[0][1] as RequestInit).body));
    const item = body.response_format.json_schema.schema.properties.stops.items;
    expect(item.required).toContain("weekday");
    expect(item.properties.weekday).toEqual({
      type: ["string", "null"],
      enum: ["mon", "tue", "wed", "thu", "fri", "sat", "sun", null],
    });
  });
});
