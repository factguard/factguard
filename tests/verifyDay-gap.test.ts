// M7: 시간 칸을 붙여 짠 일정에서 체류를 비우면 다음 일정 시각까지 머무는 것으로 본다.
import { describe, expect, it, vi } from "vitest";
import { verifyDay } from "@/lib/engine/verifyDay";
import { DEFAULT_STAY_MIN, LIMITS } from "@/lib/engine/config";
import type { Answer, DayItem, Linked, Prefs, Stop, TravelFn } from "@/lib/types";
import { CDG, CGG, EXCEPTIONS, HOLIDAYS } from "./fixtures";

const HERE = { lat: 37.57, lng: 126.98 };
const WED = "2026-12-16";

// 좌표가 둘 다 있으면 항상 10분, 하나라도 없으면 모름
const fakeTravel = () => vi.fn<TravelFn>((a, b) => (a && b ? { min: 10, mode: "walk" } : { min: null }));

function item(answer: Answer, stop: Partial<Stop> = {}, noCoords = false): DayItem {
  const linked: Linked = {
    query: answer.name_ko,
    cid: answer.cid,
    name_ko: answer.name_ko,
    match: "alias",
    ...(noCoords ? {} : HERE),
  };
  return { stop: { place: answer.name_ko, ...stop }, linked, answer, official: null };
}

const run = (items: DayItem[], prefs?: Prefs, travel: TravelFn = fakeTravel(), date = WED) =>
  verifyDay({ date, items, holidays: HOLIDAYS, exceptions: EXCEPTIONS, prefs, travel });

describe("M7 체류 = 다음 일정 시각까지", () => {
  it("창덕궁 10:00(체류 없음) → 창경궁 12:00: 체류 100분(120 − 이동 10 − 여유 10), stay_src default, notes stay_from_gap", () => {
    const [a, b] = run([item(CDG, { start: "10:00" }), item(CGG, { start: "12:00" })]);
    expect(a).toMatchObject({ stay_min: 100, stay_src: "default" });
    expect(a.notes).toContain("stay_from_gap");
    // 다음 구간은 여유 기준만큼 남아 '가능'
    expect(b.arrive_est).toBe("11:50");
    expect(b.time).toMatchObject({ verdict: "ok", slack_min: 10 });
  });

  it("여유 설정만큼 남긴다: 넉넉하게(20분) 90분, 빠듯하게(0분) 110분 — 다음 구간은 둘 다 '가능'", () => {
    const items = [item(CDG, { start: "10:00" }), item(CGG, { start: "12:00" })];
    const relaxed = run(items, { buffer: "relaxed" });
    expect(relaxed[0].stay_min).toBe(90);
    expect(relaxed[1].time.verdict).toBe("ok");
    const tight = run(items, { buffer: "tight" });
    expect(tight[0].stay_min).toBe(110);
    expect(tight[1].time.verdict).toBe("ok");
  });

  it("체류가 길어져 닫는 시각을 넘으면 그 구간이 빠듯함(cut_by_close): 창덕궁 16:30 → 창경궁 19:00", () => {
    const [a] = run([item(CDG, { start: "16:30" }), item(CGG, { start: "19:00" })]);
    expect(a.stay_min).toBe(130);
    expect(a.time).toMatchObject({ verdict: "tight", reason: "cut_by_close" });
  });

  it(`최대 DEFAULT_STAY_MIN의 3배(${DEFAULT_STAY_MIN * 3}분)`, () => {
    const [a] = run([item(CDG, { start: "09:00" }), item(CGG, { start: "18:00" })]);
    expect(a.stay_min).toBe(DEFAULT_STAY_MIN * 3);
    expect(a.notes).toContain("stay_from_gap");
  });

  it(`최소 LIMITS.STAY_MIN(${LIMITS.STAY_MIN}분)`, () => {
    const [a] = run([item(CDG, { start: "10:00" }), item(CGG, { start: "10:05" })]);
    expect(a.stay_min).toBe(LIMITS.STAY_MIN);
  });

  it("체류를 직접 적었으면 그대로(given, 메모 없음)", () => {
    const [a] = run([item(CDG, { start: "10:00", stay_min: 90 }), item(CGG, { start: "12:00" })]);
    expect(a).toMatchObject({ stay_min: 90, stay_src: "given" });
    expect(a.notes ?? []).not.toContain("stay_from_gap");
  });

  it("다음 구간에 시각이 없거나 마지막 구간이면 기본 60분", () => {
    const [a, b] = run([item(CDG, { start: "10:00" }), item(CGG)]);
    expect(a.stay_min).toBe(DEFAULT_STAY_MIN);
    expect(b.stay_min).toBe(DEFAULT_STAY_MIN);
    expect([...(a.notes ?? []), ...(b.notes ?? [])]).not.toContain("stay_from_gap");
  });

  it("다음 장소까지 이동시간을 모르면 기본 60분", () => {
    const [a] = run([item(CDG, { start: "10:00" }), item(CGG, { start: "12:00" }, true)]);
    expect(a.stay_min).toBe(DEFAULT_STAY_MIN);
    expect(a.notes ?? []).not.toContain("stay_from_gap");
  });

  it("이번 기준 도착을 모르면(시각 없음·앞 이동 모름) 기본 60분", () => {
    const first = item(CDG, { start: "09:00", stay_min: 30 }, true);
    const [, b] = run([first, item(CGG), item(CDG, { start: "15:00" })]);
    expect(b.stay_min).toBe(DEFAULT_STAY_MIN);
  });

  it("이동시간 함수는 지금처럼 구간 사이마다 한 번씩만 부른다", () => {
    const travel = fakeTravel();
    run([item(CDG, { start: "10:00" }), item(CGG, { start: "12:00" }), item(CDG, { start: "15:00" })], undefined, travel);
    expect(travel).toHaveBeenCalledTimes(2);
  });
});
