// M5: 여러 날 일정에서 고치기는 충돌 구간의 "그날"만 기준으로 한다.
// 실제 data/(places·answers·holidays)를 쓰고, 서울관광 MCP 호출은 막아 스냅샷을 쓴다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test as seoulTest } from "@/lib/official/seoul";
import { suggestFix, verify, type VerifyDeps } from "@/lib/service";
import type { FixCandidate, Stop } from "@/lib/types";

const deps: VerifyDeps = { logVerdicts: () => {}, loadLicenseIndex: () => null };

beforeEach(() => {
  seoulTest.reset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("network disabled in test");
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// 1/12(화) 종묘는 화요일 휴무 → 그날도 충돌. 1/13(수)는 문제없음. 1/19(화) 경복궁은 화요일 휴무.
const TRIP: Stop[] = [
  { place: "종묘", date: "2027-01-12", start: "10:00", stay_min: 60 },
  { place: "인사동", date: "2027-01-12", start: "13:00" },
  { place: "창덕궁", date: "2027-01-13", start: "10:00", stay_min: 90 },
  { place: "경복궁", date: "2027-01-19", start: "10:00", stay_min: 90 },
  { place: "국립민속박물관", date: "2027-01-19", start: "13:00", stay_min: 60 },
];
const GBG = 3; // 1/19 경복궁의 전체 인덱스
const DAY19 = [3, 4];
const OTHER_DATES = ["2027-01-12", "2027-01-13", "2027-01-19"];

const byStrategy = (cands: FixCandidate[], s: FixCandidate["strategy"]) => cands.find((c) => c.strategy === s);

describe("M5 여러 날 일정의 고치기", () => {
  it("전제: 1/12 종묘와 1/19 경복궁이 충돌한다", async () => {
    const r = await verify({ stops: TRIP, client: "web" }, deps);
    expect(r.segments.map((s) => s.time.verdict)).toEqual(["conflict", expect.anything(), expect.anything(), "conflict", expect.anything()]);
  });

  it("1/19 경복궁 → swap 후보: 1/12·1/13·1/19가 아닌 날, 1/19 구간의 date가 실제로 바뀌고 다른 날은 그대로", async () => {
    const { candidates } = await suggestFix({ stops: TRIP, date: "2027-01-19", segment_idx: GBG }, deps);
    const swap = byStrategy(candidates, "swap_day");
    expect(swap).toBeDefined();
    expect(OTHER_DATES).not.toContain(swap!.date);

    expect(swap!.stops).toHaveLength(TRIP.length);
    expect(swap!.stops.map((s) => s.place)).toEqual(TRIP.map((s) => s.place));
    for (const i of DAY19) expect(swap!.stops[i].date).toBe(swap!.date);
    for (const i of [0, 1, 2]) expect(swap!.stops[i]).toEqual(TRIP[i]);
  });

  it("다른 날(1/12)에 충돌이 따로 있어도 1/19 고치기 후보가 나오고, recheck는 그날 결과다", async () => {
    const { candidates } = await suggestFix({ stops: TRIP, date: "2027-01-19", segment_idx: GBG }, deps);
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.recheck.summary.conflict).toBe(0);
      expect(c.recheck.segments).toHaveLength(DAY19.length);
    }
  });

  it("swap 후보의 날짜는 다른 날과 겹치지 않는다(1/12 종묘 → 1/13·1/19 제외)", async () => {
    const { candidates } = await suggestFix({ stops: TRIP, date: "2027-01-12", segment_idx: 0 }, deps);
    const swap = byStrategy(candidates, "swap_day");
    expect(swap).toBeDefined();
    expect(OTHER_DATES).not.toContain(swap!.date);
    for (const i of [0, 1]) expect(swap!.stops[i].date).toBe(swap!.date);
    for (const i of [2, 3, 4]) expect(swap!.stops[i]).toEqual(TRIP[i]);
  });

  it("replace_place 후보: 1/19 경복궁 구간만 바뀌고 다른 stops는 그대로", async () => {
    const { candidates } = await suggestFix({ stops: TRIP, date: "2027-01-19", segment_idx: GBG }, deps);
    const rep = byStrategy(candidates, "replace_place");
    expect(rep).toBeDefined();
    expect(rep!.date).toBe("2027-01-19");
    expect(rep!.stops[GBG].place).not.toBe("경복궁");
    expect(rep!.stops[GBG].date).toBe("2027-01-19");
    for (const i of [0, 1, 2]) expect(rep!.stops[i]).toEqual(TRIP[i]);
    expect(rep!.stops[4]).toEqual(TRIP[4]);
  });

  it("swap 문구는 그날 기준으로 쓴다(그날 일정을 1월 19일(화)에서 1월 20일(수)로)", async () => {
    const { candidates } = await suggestFix({ stops: TRIP, date: "2027-01-19", segment_idx: GBG }, deps);
    const swap = byStrategy(candidates, "swap_day")!;
    expect(swap.date).toBe("2027-01-20");
    expect(swap.why).toContain("그날 일정을 1월 19일(화)에서 1월 20일(수)로");
    expect(swap.why).not.toContain("일정 전체를");
  });

  it("swap 문구 영어: Moving that day's plan from Jan 19 (Tue) to Jan 20 (Wed)", async () => {
    const { candidates } = await suggestFix({ stops: TRIP, date: "2027-01-19", segment_idx: GBG, lang: "en" }, deps);
    const swap = byStrategy(candidates, "swap_day")!;
    expect(swap.why).toBe("Moving that day's plan from Jan 19 (Tue) to Jan 20 (Wed) removes the conflict.");
  });

  it("하루 일정 swap 문구는 그대로 '일정 전체를'", async () => {
    const oneDay: Stop[] = [{ place: "경복궁", start: "10:00", stay_min: 90 }];
    const { candidates } = await suggestFix({ stops: oneDay, date: "2027-01-19", segment_idx: 0 }, deps);
    const swap = byStrategy(candidates, "swap_day")!;
    expect(swap.why).toMatch(/^일정 전체를 2027-01-20\(수요일\)로 옮기면 충돌이 없습니다\.$/);
  });
});
