// 순서 역전·시간 겹침을 「늦게 도착」과 구분해 안내한다(MCP 2·3차 D06·D07).
// 판정은 그대로 conflict·late이고, notes(order_reversed·overlap)와 문장만 달라진다.
import { describe, expect, it, vi } from "vitest";
import { verifyDay } from "@/lib/engine/verifyDay";
import { renderMessage } from "@/lib/text";
import { noteText } from "@/lib/ui";
import type { Answer, DayItem, Linked, Stop, TravelFn } from "@/lib/types";
import { CDG, CGG, EXCEPTIONS, HOLIDAYS } from "./fixtures";

const HERE = { lat: 37.57, lng: 126.98 };
const WED = "2026-12-16";
const MON = "2026-12-14";

const travelOf = (min: number) => vi.fn<TravelFn>((a, b) => (a && b ? { min, mode: "walk" } : { min: null }));

function item(answer: Answer, stop: Partial<Stop> = {}): DayItem {
  const linked: Linked = { query: answer.name_ko, cid: answer.cid, name_ko: answer.name_ko, match: "alias", ...HERE };
  return { stop: { place: answer.name_ko, ...stop }, linked, answer, official: null };
}

const run = (items: DayItem[], travelMin = 10, date = WED) =>
  verifyDay({ date, items, holidays: HOLIDAYS, exceptions: EXCEPTIONS, travel: travelOf(travelMin) });

describe("순서 역전", () => {
  it("창덕궁 14:00 → 창경궁 11:00: conflict·late, notes order_reversed, 앞 일정 이름·시각", () => {
    const [, b] = run([item(CDG, { start: "14:00" }), item(CGG, { start: "11:00" })]);
    expect(b.time).toMatchObject({ verdict: "conflict", reason: "late" });
    expect(b.notes).toContain("order_reversed");
    expect(b.notes).not.toContain("overlap");
    expect(b.params).toMatchObject({ from: "창덕궁", from_start: "14:00" });
  });

  it("문장: 순서를 바꾸라고 안내한다(ko·en)", () => {
    const [, b] = run([item(CDG, { start: "14:00" }), item(CGG, { start: "11:00" })]);
    const ko = renderMessage("late", b.params, "ko");
    expect(ko).toContain("창덕궁");
    expect(ko).toContain("14:00");
    expect(ko).toContain("순서");
    expect(ko).not.toContain("늦게 도착");
    const en = renderMessage("late", b.params, "en");
    expect(en).toMatch(/order/i);
    expect(en).not.toMatch(/[가-힣]/);
  });

  it("휴무가 먼저: 월요일 창경궁 14:00 → 창덕궁 11:00은 closed_weekday", () => {
    const [, b] = run([item(CGG, { start: "14:00" }), item(CDG, { start: "11:00" })], 10, MON);
    expect(b.time.reason).toBe("closed_weekday");
    expect(b.notes ?? []).not.toContain("order_reversed");
  });
});

describe("시간 겹침", () => {
  it("창덕궁 10:00+120분 → 창경궁 11:00: conflict·late, notes overlap, 앞 일정이 끝나는 시각 12:00", () => {
    const [, b] = run([item(CDG, { start: "10:00", stay_min: 120 }), item(CGG, { start: "11:00" })]);
    expect(b.time).toMatchObject({ verdict: "conflict", reason: "late" });
    expect(b.notes).toContain("overlap");
    expect(b.notes).not.toContain("order_reversed");
    expect(b.params).toMatchObject({ from: "창덕궁", from_end: "12:00" });
  });

  it("문장: 앞 일정과 겹친다고 안내한다(ko·en)", () => {
    const [, b] = run([item(CDG, { start: "10:00", stay_min: 120 }), item(CGG, { start: "11:00" })]);
    const ko = renderMessage("late", b.params, "ko");
    expect(ko).toContain("12:00");
    expect(ko).toContain("겹칩니다");
    expect(ko).not.toContain("늦게 도착");
    expect(renderMessage("late", b.params, "en")).toMatch(/overlap/i);
  });
});

describe("이동 때문에 늦는 경우는 지금처럼", () => {
  it("창덕궁 10:00+60분 → 창경궁 11:05, 이동 30분: 앞 일정은 11:00에 끝나므로 겹침이 아니라 늦게 도착", () => {
    const [, b] = run([item(CDG, { start: "10:00", stay_min: 60 }), item(CGG, { start: "11:05" })], 30);
    expect(b.time).toMatchObject({ verdict: "conflict", reason: "late" });
    expect(b.notes ?? []).not.toContain("overlap");
    expect(b.notes ?? []).not.toContain("order_reversed");
    expect(renderMessage("late", b.params, "ko")).toContain("늦게 도착");
  });

  it("문제없는 일정에는 붙지 않는다", () => {
    const [, b] = run([item(CDG, { start: "10:00", stay_min: 60 }), item(CGG, { start: "12:00" })]);
    expect(b.time.verdict).toBe("ok");
    expect(b.notes ?? []).not.toContain("overlap");
  });
});

describe("근거 화면 문구", () => {
  it("order_reversed·overlap에 한글 설명이 있다", () => {
    expect(noteText("order_reversed")).toBeTruthy();
    expect(noteText("overlap")).toBeTruthy();
  });
});
