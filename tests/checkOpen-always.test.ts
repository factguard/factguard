// 정답표가 없어도 서울관광 MCP 원문이 "24시간"·"상시개방"이고 휴무가 없으면(연중무휴) 가능으로 판정한다.
// 원문은 실제 응답(12/12 실서버)에서 옮겼다. 시간 조건이 붙은 원문은 지금처럼 확인 필요(no_hours).
import { describe, expect, it } from "vitest";
import { checkOpen } from "@/lib/engine/checkOpen";
import type { Exception, OfficialPlace } from "@/lib/types";
import { HOLIDAYS } from "./fixtures";

function off(cid: string, name_ko: string, hours_raw: string | null, closed_raw: string | null): OfficialPlace {
  return { cid, name_ko, hours_raw, closed_raw, business_raw: null, lat: 37.5, lng: 127.0 };
}

const CHEONGGYE = off("KOP000034", "청계천", "상시개방", "연중무휴");
const YEOUIDO = off("KOP012993", "여의도 한강공원", "24시간", "연중무휴");
const SEOULFOREST = off(
  "KOP001838",
  "서울숲",
  "서울숲은 24시간 개방합니다.\n생태숲 : 05:30~21:30 (생태보전구역)\n곤충식물원 : 10:00~17:00 (매주 월 휴관)",
  "연중무휴",
);

const run = (official: OfficialPlace, arrive: string | null = "10:00", opts: { date?: string; stay?: number; exceptions?: Exception[] } = {}) =>
  checkOpen({
    answer: null,
    official,
    date: opts.date ?? "2026-12-14",
    arrive,
    stay_min: opts.stay ?? 60,
    holidays: HOLIDAYS,
    exceptions: opts.exceptions ?? [],
  });

describe("24시간·상시개방 (정답표 없음, 공식 원문만)", () => {
  it.each([
    ["청계천 상시개방", CHEONGGYE],
    ["여의도 한강공원 24시간", YEOUIDO],
    ["서울숲 24시간 개방(아래 시설 시간은 무시)", SEOULFOREST],
  ])("%s → ok ok_confirmed, 00:00~24:00, 공식 원문 그대로", (_, place) => {
    const r = run(place);
    expect(r).toMatchObject({ verdict: "ok", reason: "ok_confirmed", fact: "confirmed", visit_start: "10:00" });
    expect(r.params).toMatchObject({ hours: "00:00~24:00", open: "00:00", close: "24:00", place: place.name_ko });
    expect(r.official_text).toBe(`${place.hours_raw} · 휴무: 연중무휴`);
  });

  it("다른 원문 형태: '매일 00:00 - 24:00', '연중 24시간 상시 개방', '상시 개방', 휴무 칸 없음", () => {
    expect(run(off("A", "북서울꿈의숲", "매일 00:00 - 24:00", null)).verdict).toBe("ok");
    expect(run(off("B", "광화문광장", "도심 열린 광장으로 연중 24시간 상시 개방", "연중무휴")).verdict).toBe("ok");
    expect(run(off("C", "남산공원", "상시 개방", "")).verdict).toBe("ok");
  });

  it("밤늦게·자정 넘어 머물러도 가능(마감에 걸리지 않음)", () => {
    expect(run(YEOUIDO, "23:30", { stay: 120 })).toMatchObject({ verdict: "ok", reason: "ok_confirmed" });
    expect(run(CHEONGGYE, "03:00")).toMatchObject({ verdict: "ok", visit_start: "03:00" });
  });

  it("시작 시각이 없어도 가능(시각과 상관없이 열려 있음), visit_start 없음", () => {
    const r = run(CHEONGGYE, null);
    expect(r).toMatchObject({ verdict: "ok", reason: "ok_confirmed" });
    expect(r.visit_start).toBeUndefined();
  });

  it("운영자 임시 휴관이 먼저: closed_exception", () => {
    const ex: Exception[] = [{ id: "x", cid: "KOP000034", date: "2026-12-14", kind: "closed" }];
    expect(run(CHEONGGYE, "10:00", { exceptions: ex }).reason).toBe("closed_exception");
  });

  it("거리·지역(street)이면 지금처럼 street", () => {
    const r = checkOpen({
      answer: null, official: CHEONGGYE, group: "street", date: "2026-12-14", arrive: "10:00", stay_min: 60, holidays: HOLIDAYS, exceptions: [],
    });
    expect(r.reason).toBe("street");
  });

  it.each([
    ["휴무 칸에 정기 휴무가 있음", off("D", "어느공원", "24시간", "매주 월요일")],
    ["첫 줄이 다른 시간", off("E", "올림픽공원", "05:00~22:00 도보나 자전거 출입 (광장지역은 24:00)", "연중무휴")],
    ["24시간에 조건이 붙음(단, 이후 출입 제한)", off("F", "어느광장", "24시간 개방(단, 22시 이후 출입 제한)", "연중무휴")],
    ["24시간 + 다른 시각이 같은 줄에", off("G", "어느숲", "24시간 (주차장 06:00~22:00)", "연중무휴")],
    ["분수 운영 시간만", off("H", "반포 한강공원", "[달빛 무지개 분수 운영 시간]\n12:00, 19:30", null)],
    ["원문 없음", off("I", "빈곳", null, null)],
    ["24시간 전 예약", off("J", "예약관", "방문 24시간 전 예약 필수", "연중무휴")],
  ])("%s → 지금처럼 unknown no_hours", (_, place) => {
    expect(run(place)).toMatchObject({ verdict: "unknown", reason: "no_hours", fact: "no_info" });
  });
});
