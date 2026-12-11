// 같은 날짜에 바로 앞과 같은 장소가 연달아 나오면 하나로 합친다(앞의 start, 체류는 둘째 start까지의 분).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test, extractStops } from "@/lib/extract";

const TODAY = "2026-12-12";

type Raw = {
  place: string;
  date: string | null;
  weekday: string | null;
  start: string | null;
  stay_min: number | null;
  quote: string;
};

const raw = (place: string, date: string | null, start: string | null, stay_min: number | null = null): Raw => ({
  place,
  date,
  weekday: null,
  start,
  stay_min,
  quote: `${start ?? ""} ${place}`.trim(),
});

function stubFetch(stops: Raw[]) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => {
    void _url;
    void _init;
    return new Response(
      JSON.stringify({
        choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ stops }), refusal: null } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  vi.stubGlobal("fetch", fn);
  return fn;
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

describe("extractStops — 같은 날 연달아 나온 같은 장소 합치기", () => {
  it("09:30 경복궁 + 10:00 경복궁(체류 없음) → 하나, start 09:30, 체류 30분, 시각 경고 없음", async () => {
    const text = "1월 13일 (수)\n09:30 | 경복궁 도착 및 한복 대여\n10:00 | 왕궁수문장 교대의식 관람 후 경복궁 내부 투어";
    stubFetch([raw("경복궁", "01-13", "09:30"), raw("경복궁", "01-13", "10:00")]);
    const r = await extractStops(text, { today: TODAY });

    expect(r.stops).toEqual([{ place: "경복궁", date: "2027-01-13", start: "09:30", stay_min: 30, quote: "09:30 경복궁" }]);
    expect(r.warnings).toEqual([]);
  });

  it("앞 장소에 stay_min이 있으면 그 값을 그대로 쓴다", async () => {
    stubFetch([raw("경복궁", "01-13", "09:30", 120), raw("경복궁", "01-13", "10:00")]);
    const r = await extractStops("09:30 경복궁 2시간, 10:00 경복궁", { today: TODAY });

    expect(r.stops).toHaveLength(1);
    expect(r.stops[0]).toMatchObject({ start: "09:30", stay_min: 120 });
  });

  it("둘째 start까지의 분이 5분 미만이면 합치되 체류는 비운다", async () => {
    stubFetch([raw("경복궁", "01-13", "09:30"), raw("경복궁", "01-13", "09:32")]);
    const r = await extractStops("09:30 경복궁, 09:32 경복궁", { today: TODAY });

    expect(r.stops).toHaveLength(1);
    expect(r.stops[0].start).toBe("09:30");
    expect(r.stops[0]).not.toHaveProperty("stay_min");
  });

  it("둘째 start가 앞보다 이르면 체류를 비운다", async () => {
    stubFetch([raw("경복궁", "01-13", "10:00"), raw("경복궁", "01-13", "09:30")]);
    const r = await extractStops("10:00 경복궁, 09:30 경복궁", { today: TODAY });

    expect(r.stops).toHaveLength(1);
    expect(r.stops[0].start).toBe("10:00");
    expect(r.stops[0]).not.toHaveProperty("stay_min");
  });

  it("앞에 start가 없으면 둘째 start를 쓰지 않고 체류도 비운다", async () => {
    stubFetch([raw("경복궁", "01-13", null), raw("경복궁", "01-13", "10:00")]);
    const r = await extractStops("경복궁, 10:00 경복궁", { today: TODAY });

    expect(r.stops).toHaveLength(1);
    expect(r.stops[0]).not.toHaveProperty("start");
    expect(r.stops[0]).not.toHaveProperty("stay_min");
  });

  it("날짜가 다르면 합치지 않는다", async () => {
    stubFetch([raw("경복궁", "01-13", "09:30"), raw("경복궁", "01-14", "10:00")]);
    const r = await extractStops("09:30 경복궁, 10:00 경복궁", { today: TODAY });

    expect(r.stops.map((s) => [s.date, s.start])).toEqual([
      ["2027-01-13", "09:30"],
      ["2027-01-14", "10:00"],
    ]);
  });

  it("바로 앞이 아니면(경복궁 → 인사동 → 경복궁) 합치지 않는다", async () => {
    stubFetch([raw("경복궁", "01-13", "09:30"), raw("인사동", "01-13", "12:00"), raw("경복궁", "01-13", "15:00")]);
    const r = await extractStops("09:30 경복궁, 12:00 인사동, 15:00 경복궁", { today: TODAY });

    expect(r.stops.map((s) => s.place)).toEqual(["경복궁", "인사동", "경복궁"]);
  });

  it("세 번 연달아 나오면 하나로, 체류는 앞과 바로 다음 start 사이", async () => {
    stubFetch([raw("경복궁", "01-13", "09:30"), raw("경복궁", "01-13", "10:00"), raw("경복궁", "01-13", "11:00")]);
    const r = await extractStops("09:30 경복궁, 10:00 경복궁, 11:00 경복궁", { today: TODAY });

    expect(r.stops).toHaveLength(1);
    expect(r.stops[0]).toMatchObject({ start: "09:30", stay_min: 30 });
    expect(r.warnings).toEqual([]);
  });
});

describe("extractStops — 글의 시각 수 안내(누락 감시 ③)", () => {
  const INFO = (n: number, m: number) =>
    `글의 시각 ${n}개 중 ${m}개를 방문지로 읽었습니다(공항·이동 줄과 같은 장소의 연속 일정은 합침)`;

  it("모두 읽으면 아무 문구도 없다", async () => {
    stubFetch([raw("경복궁", null, "09:30"), raw("인사동", null, "12:00")]);
    const r = await extractStops("09:30 경복궁, 12:00 인사동", { today: TODAY });
    expect(r.warnings).toEqual([]);
  });

  it("4개 중 3개(절반 이상) → 안내 문구", async () => {
    stubFetch([raw("경복궁", null, "09:30"), raw("인사동", null, "12:00"), raw("종묘", null, "15:00")]);
    const r = await extractStops("08:00 공항 도착, 09:30 경복궁, 12:00 인사동, 15:00 종묘", { today: TODAY });
    expect(r.warnings).toEqual([INFO(4, 3)]);
  });

  it("4개 중 2개(정확히 절반) → 안내 문구", async () => {
    stubFetch([raw("경복궁", null, "09:30"), raw("인사동", null, "12:00")]);
    const r = await extractStops("08:00 공항 도착, 08:40 공항철도, 09:30 경복궁, 12:00 인사동", { today: TODAY });
    expect(r.warnings).toEqual([INFO(4, 2)]);
  });

  it("5개 중 2개(절반 미만) → 지금처럼 경고 문구", async () => {
    stubFetch([raw("경복궁", null, "09:30"), raw("인사동", null, "12:00")]);
    const r = await extractStops("08:00 공항, 08:40 공항철도, 09:30 경복궁, 12:00 인사동, 18:00 저녁", { today: TODAY });
    expect(r.warnings).toEqual(["글에 시각이 5개 있지만 2개만 추출되었습니다"]);
  });
});
