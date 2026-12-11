import { describe, expect, it } from "vitest";
import { checkOpen } from "@/lib/engine/checkOpen";
import type { Answer, Holiday } from "@/lib/types";
import { CDG_NW, EVENT, GUIDED, LUNAR, NEWYEAR, NTH, SEASONAL, TOWER, UNK } from "./fixtures";

const FAKE_HOLIDAY: Holiday[] = [{ date: "2026-12-28", name: "가짜 공휴일" }]; // 월요일

function run(answer: Answer, date: string, arrive: string | null, stay_min = 60, holidays: Holiday[] = []) {
  return checkOpen({ answer, official: null, date, arrive, stay_min, holidays, exceptions: [] });
}

describe("checkOpen 확장 — 공휴일 규칙", () => {
  it("T05 next_weekday_if_holiday: 정기 휴무 월요일이 공휴일이면 연다", () => {
    expect(run(CDG_NW, "2026-12-28", "10:00", 60, FAKE_HOLIDAY)).toMatchObject({ verdict: "ok", reason: "ok_confirmed" });
  });

  it("T06 공휴일 다음 첫 비공휴일(화)은 대신 쉰다 → closed_after_holiday", () => {
    expect(run(CDG_NW, "2026-12-29", "10:00", 60, FAKE_HOLIDAY)).toMatchObject({
      verdict: "conflict",
      reason: "closed_after_holiday",
      fact: "mismatch",
    });
  });

  it("next_weekday_if_holiday: 공휴일이 아닌 정기 휴무일은 그대로 휴무", () => {
    expect(run(CDG_NW, "2026-12-14", "10:00")).toMatchObject({ verdict: "conflict", reason: "closed_weekday" });
  });

  it("holiday_rule unknown + 공휴일인 정기 휴무일 → unknown holiday_rule_unknown", () => {
    expect(run(UNK, "2026-12-28", "10:00", 60, FAKE_HOLIDAY)).toMatchObject({ verdict: "unknown", reason: "holiday_rule_unknown" });
  });

  it("holiday_rule unknown + 공휴일 아닌 정기 휴무일 → conflict closed_weekday", () => {
    expect(run(UNK, "2026-12-14", "10:00")).toMatchObject({ verdict: "conflict", reason: "closed_weekday" });
  });
});

describe("checkOpen 확장 — 날짜·명절·n번째 요일", () => {
  it('closed_dates ["01-01"]: 2027-01-01 → conflict closed_date, params.reason "1월 1일"', () => {
    const r = run(NEWYEAR, "2027-01-01", "10:00");
    expect(r).toMatchObject({ verdict: "conflict", reason: "closed_date" });
    expect(r.params.reason).toBe("1월 1일");
  });

  it('closed_lunar ["설날"] + 공휴일 "설날" → unknown holiday_rule_unknown', () => {
    const r = run(LUNAR, "2027-02-07", "10:00", 60, [{ date: "2027-02-07", name: "설날" }]);
    expect(r).toMatchObject({ verdict: "unknown", reason: "holiday_rule_unknown" });
  });

  it("n번째 요일: 12월 첫째 월요일 2026-12-07 → conflict closed_rule", () => {
    const r = run(NTH, "2026-12-07", "11:00");
    expect(r).toMatchObject({ verdict: "conflict", reason: "closed_rule" });
    expect(r.params.note).toBe("정기 휴실일");
  });

  it("n번째 요일: 둘째 월요일 2026-12-14 → 해당 없음", () => {
    expect(run(NTH, "2026-12-14", "11:00").verdict).toBe("ok");
  });
});

describe("checkOpen 확장 — 행사", () => {
  it("행사 기간 전 12-10 → conflict event_out_of_period, fact mismatch", () => {
    expect(run(EVENT, "2026-12-10", "19:00")).toMatchObject({
      verdict: "conflict",
      reason: "event_out_of_period",
      fact: "mismatch",
    });
  });

  it("기간 안 12-14 19:00 → ok ok_event (params start, end, hours)", () => {
    const r = run(EVENT, "2026-12-14", "19:00");
    expect(r).toMatchObject({ verdict: "ok", reason: "ok_event" });
    expect(r.params).toMatchObject({ start: "2026-12-11", end: "2027-01-10", hours: "17:30~22:00" });
  });

  it("기간 안 2027-01-05 19:00 → ok", () => {
    expect(run(EVENT, "2027-01-05", "19:00")).toMatchObject({ verdict: "ok", reason: "ok_event" });
  });
});

describe("checkOpen 확장 — 운영시간 고르기", () => {
  it("months [11,12,1] 규칙이 12월과 1월에 모두 골라진다", () => {
    expect(run(SEASONAL, "2026-12-16", "10:00").hours_today).toEqual({ open: "09:00", close: "17:30", last_entry: "16:30" });
    expect(run(SEASONAL, "2027-01-06", "10:00").hours_today).toEqual({ open: "09:00", close: "17:30", last_entry: "16:30" });
  });

  it("평일 12-17(목) 22:10 → conflict after_last_entry (마감 22:00)", () => {
    expect(run(TOWER, "2026-12-17", "22:10")).toMatchObject({ verdict: "conflict", reason: "after_last_entry" });
  });

  it("주말 12-19(토) 22:10 체류 60 → tight (마감 22:30, 종료 23:00)", () => {
    expect(run(TOWER, "2026-12-19", "22:10", 60)).toMatchObject({ verdict: "tight", reason: "cut_by_close" });
  });
});

describe("checkOpen 확장 — 시간제 관람", () => {
  it("12-14(월) 15:30 → tight guided_only, slots에 16:00(en)과 16:20(ko)", () => {
    const r = run(GUIDED, "2026-12-14", "15:30");
    expect(r).toMatchObject({ verdict: "tight", reason: "guided_only" });
    expect(String(r.params.slots)).toContain("16:00(en)");
    expect(String(r.params.slots)).toContain("16:20(ko)");
  });

  it("12-14(월) 16:30 → conflict guided_no_slot", () => {
    expect(run(GUIDED, "2026-12-14", "16:30")).toMatchObject({ verdict: "conflict", reason: "guided_no_slot" });
  });

  it("12-14(월) arrive null → unknown no_start_time", () => {
    expect(run(GUIDED, "2026-12-14", null)).toMatchObject({ verdict: "unknown", reason: "no_start_time" });
  });

  it("12-19(토) 15:30 → 자유 관람 규칙으로 판정", () => {
    expect(run(GUIDED, "2026-12-19", "15:30")).toMatchObject({ verdict: "ok", reason: "ok_confirmed" });
  });

  it("12-30(수, 12월 마지막 수요일) 15:30 → 자유 관람", () => {
    expect(run(GUIDED, "2026-12-30", "15:30")).toMatchObject({ verdict: "ok", reason: "ok_confirmed" });
  });

  it("공휴일(except_holidays) → 자유 관람", () => {
    expect(run(GUIDED, "2026-12-28", "15:30", 60, FAKE_HOLIDAY)).toMatchObject({ verdict: "ok", reason: "ok_confirmed" });
  });
});
