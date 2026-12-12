import { describe, expect, it } from "vitest";
import { checkOpen } from "@/lib/engine/checkOpen";
import type { Answer, OfficialPlace } from "@/lib/types";
import { CDG, CGG, EXCEPTIONS, GBG, HOLIDAYS, JM, NMK, NST, OFFICIAL_ONLY } from "./fixtures";

// 12/14 월, 12/15 화, 12/16 수, 12/17 목, 12/19 토
function run(
  answer: Answer | null,
  date: string,
  arrive: string | null,
  stay_min = 60,
  extra: { official?: OfficialPlace | null; group?: string } = {},
) {
  return checkOpen({
    answer,
    official: extra.official ?? null,
    group: extra.group,
    date,
    arrive,
    stay_min,
    holidays: HOLIDAYS,
    exceptions: EXCEPTIONS,
  });
}

describe("checkOpen", () => {
  it("T01 창덕궁 월요일 → conflict closed_weekday, fact mismatch", () => {
    const r = run(CDG, "2026-12-14", "10:00");
    expect(r).toMatchObject({ verdict: "conflict", reason: "closed_weekday", fact: "mismatch" });
    expect(r.params).toMatchObject({ place: "창덕궁", weekday: "mon" });
  });

  it("T02 경복궁 화요일 → conflict closed_weekday", () => {
    expect(run(GBG, "2026-12-15", "10:00")).toMatchObject({ verdict: "conflict", reason: "closed_weekday" });
  });

  it("T04 창덕궁 수요일 10:00 체류 90 → ok ok_confirmed, fact confirmed", () => {
    const r = run(CDG, "2026-12-16", "10:00", 90);
    expect(r).toMatchObject({ verdict: "ok", reason: "ok_confirmed", fact: "confirmed", visit_start: "10:00" });
    expect(r.hours_today).toEqual({ open: "09:00", close: "18:00", last_entry: "17:00" });
    expect(r.official_text).toBe("12월 09:00~18:00(입장 마감 17:00) · 정기 휴무 월요일");
  });

  it("T07 국립중앙박물관 임시 휴관일 → conflict closed_exception", () => {
    expect(run(NMK, "2026-12-16", "11:00")).toMatchObject({ verdict: "conflict", reason: "closed_exception" });
  });

  it("T08 창경궁 임시 운영시간(종료 17:00) 16:30 체류 60 → tight cut_by_close", () => {
    const r = run(CGG, "2026-12-17", "16:30", 60);
    expect(r).toMatchObject({ verdict: "tight", reason: "cut_by_close" });
    expect(r.params).toMatchObject({ close: "17:00" });
  });

  it("임시 운영시간에 last_entry가 없으면 입장 마감 없음(정답표 20:00을 섞지 않음)", () => {
    const r = run(CGG, "2026-12-17", "17:00", 30);
    expect(r).toMatchObject({ verdict: "conflict", reason: "outside_hours" });
    expect(r.hours_today).toEqual({ open: "09:00", close: "17:00" });
  });

  it("T15 종묘 16:30 = 입장 마감 → conflict after_last_entry", () => {
    expect(run(JM, "2026-12-16", "16:30")).toMatchObject({ verdict: "conflict", reason: "after_last_entry" });
  });

  it("T16 종묘 16:29 체류 60 → ok (17:29 ≤ 17:30)", () => {
    expect(run(JM, "2026-12-16", "16:29", 60)).toMatchObject({ verdict: "ok", reason: "ok_confirmed" });
  });

  it("T17 종묘 16:29 체류 62 → tight cut_by_close", () => {
    expect(run(JM, "2026-12-16", "16:29", 62)).toMatchObject({ verdict: "tight", reason: "cut_by_close" });
  });

  it("T18 창덕궁 08:30 체류 60 → ok ok_wait_open, visit_start 09:00, wait 30", () => {
    const r = run(CDG, "2026-12-16", "08:30", 60);
    expect(r).toMatchObject({ verdict: "ok", reason: "ok_wait_open", visit_start: "09:00" });
    expect(r.params.wait).toBe(30);
  });

  it("T19 N서울타워 토요일 22:00 체류 90 → tight cut_by_close", () => {
    expect(run(NST, "2026-12-19", "22:00", 90)).toMatchObject({ verdict: "tight", reason: "cut_by_close" });
  });

  it("거리형 → unknown street, fact not_checkable", () => {
    expect(run(null, "2026-12-16", "10:00", 60, { group: "street" })).toMatchObject({
      verdict: "unknown",
      reason: "street",
      fact: "not_checkable",
    });
  });

  it("answer·official 모두 없음 → unknown not_linked, fact no_info", () => {
    expect(run(null, "2026-12-16", "10:00")).toMatchObject({ verdict: "unknown", reason: "not_linked", fact: "no_info" });
  });

  it("answer 없고 공식 원문만 → unknown no_hours, 원문을 해석 없이 이어 붙임", () => {
    const r = run(null, "2026-12-16", "10:00", 60, { official: OFFICIAL_ONLY });
    expect(r).toMatchObject({ verdict: "unknown", reason: "no_hours", fact: "no_info" });
    expect(r.official_text).toBe("10:00~19:00 · 휴무: 매주 월요일");
    expect(r.params.raw).toBe("10:00~19:00 · 휴무: 매주 월요일");
  });

  it("공식 원문이 둘 다 없으면 official_text와 params.raw를 넣지 않음", () => {
    const bare = { ...OFFICIAL_ONLY, hours_raw: null, closed_raw: null };
    const r = run(null, "2026-12-16", "10:00", 60, { official: bare });
    expect(r.reason).toBe("no_hours");
    expect(r.official_text).toBeUndefined();
    expect(r.params.raw).toBeUndefined();
  });

  it("창덕궁 수요일 arrive null → unknown no_start_time, params.hours", () => {
    const r = run(CDG, "2026-12-16", null);
    expect(r).toMatchObject({ verdict: "unknown", reason: "no_start_time", fact: "confirmed" });
    expect(r.params.hours).toBe("09:00~18:00");
  });

  it("창덕궁 월요일 arrive null → 휴무가 먼저: conflict closed_weekday", () => {
    expect(run(CDG, "2026-12-14", null)).toMatchObject({ verdict: "conflict", reason: "closed_weekday" });
  });
});
