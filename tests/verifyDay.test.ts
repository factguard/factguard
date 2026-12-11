import { describe, expect, it, vi } from "vitest";
import { verifyDay } from "@/lib/engine/verifyDay";
import type { Answer, DayItem, Linked, OfficialPlace, Prefs, Stop, TravelFn } from "@/lib/types";
import { CDG, CGG, EXCEPTIONS, HOLIDAYS, NMK } from "./fixtures";

const HERE = { lat: 37.57, lng: 126.98 };

// 좌표가 둘 다 있으면 항상 10분, 하나라도 없으면 모름
function fakeTravel() {
  return vi.fn<TravelFn>((a, b) => (a && b ? { min: 10, mode: "walk" } : { min: null }));
}

function item(
  answer: Answer | null,
  stop: Partial<Stop> = {},
  opts: { linked?: Partial<Linked>; official?: OfficialPlace | null; noCoords?: boolean } = {},
): DayItem {
  const name = answer?.name_ko ?? opts.official?.name_ko ?? "어딘가";
  const linked: Linked = {
    query: name,
    cid: answer?.cid ?? opts.official?.cid,
    name_ko: name,
    match: "alias",
    ...(opts.noCoords ? {} : HERE),
    ...opts.linked,
  };
  return { stop: { place: name, ...stop }, linked, answer, official: opts.official ?? null };
}

function run(date: string, items: DayItem[], prefs?: Prefs, travel: TravelFn = fakeTravel()) {
  return verifyDay({ date, items, holidays: HOLIDAYS, exceptions: EXCEPTIONS, prefs, travel });
}

// 공통 앞 구간: 12-16(수) 창덕궁 10:00 체류 90 → 11:30 출발 → 창경궁 도착 예상 11:40
const FIRST = item(CDG, { start: "10:00", stay_min: 90 });
const WED = "2026-12-16";

describe("verifyDay — 여유와 늦음", () => {
  it("T10 창경궁 11:50 → slack 10 → ok", () => {
    const [, s] = run(WED, [FIRST, item(CGG, { start: "11:50" })]);
    expect(s.arrive_est).toBe("11:40");
    expect(s.time).toMatchObject({ verdict: "ok", slack_min: 10 });
    expect(s.travel_from_prev).toEqual({ min: 10, src: "estimate", mode: "walk" });
  });

  it("T11 창경궁 11:49 → slack 9 → tight tight_slack", () => {
    const [, s] = run(WED, [FIRST, item(CGG, { start: "11:49" })]);
    expect(s.time).toEqual({ verdict: "tight", reason: "tight_slack", slack_min: 9 });
  });

  it("T12 창경궁 11:25 → slack −15 → tight", () => {
    const [, s] = run(WED, [FIRST, item(CGG, { start: "11:25" })]);
    expect(s.time).toMatchObject({ verdict: "tight", reason: "tight_slack", slack_min: -15 });
  });

  it("T13 창경궁 11:24 → slack −16 → conflict late, params.late 16", () => {
    const [, s] = run(WED, [FIRST, item(CGG, { start: "11:24" })]);
    expect(s.time).toMatchObject({ verdict: "conflict", reason: "late", slack_min: -16 });
    expect(s.params.late).toBe(16);
  });

  it("T14 창경궁 시각·체류 없음 → 11:40 기준, 체류 60 default → ok", () => {
    const [, s] = run(WED, [FIRST, item(CGG)]);
    expect(s).toMatchObject({ arrive_est: "11:40", visit_start: "11:40", stay_min: 60, stay_src: "default" });
    expect(s.time.verdict).toBe("ok");
    expect(s.time.slack_min).toBeUndefined();
  });

  it("open이 tight이고 slack도 빠듯하면 open의 reason을 두고 notes에 tight_slack", () => {
    // 종묘는 픽스처에 없으므로 창경궁 임시 운영시간(12-17, 종료 17:00)으로 만든다
    const first = item(CDG, { start: "16:00", stay_min: 15 }); // 16:15 출발 → 16:25 도착
    const [, s] = run("2026-12-17", [first, item(CGG, { start: "16:30", stay_min: 60 })]);
    expect(s.time).toMatchObject({ verdict: "tight", reason: "cut_by_close", slack_min: 5 });
    expect(s.notes).toContain("tight_slack");
  });

  it("open이 tight여도 slack < −15면 conflict late가 이긴다", () => {
    const first = item(CDG, { start: "16:00", stay_min: 15 }); // 16:25 도착 예상
    const [, s] = run("2026-12-17", [first, item(CGG, { start: "16:05", stay_min: 60 })]);
    expect(s.time).toMatchObject({ verdict: "conflict", reason: "late", slack_min: -20 });
  });
});

describe("verifyDay — 이동을 모를 때", () => {
  it("T25 앞 장소 좌표 없음 + 뒤 planned_start 있음 → 그 시각으로 판정, notes travel_unknown", () => {
    const first = item(CDG, { start: "10:00", stay_min: 90 }, { noCoords: true });
    const [, s] = run(WED, [first, item(CGG, { start: "12:00" })]);
    expect(s.travel_from_prev).toEqual({ min: null, src: "none" });
    expect(s.arrive_est).toBeUndefined();
    expect(s.time.verdict).toBe("ok");
    expect(s.notes).toContain("travel_unknown");
  });

  it("T25 앞 장소 좌표 없음 + 뒤 planned_start 없음 → unknown travel_unknown", () => {
    const first = item(CDG, { start: "10:00", stay_min: 90 }, { noCoords: true });
    const [, s] = run(WED, [first, item(CGG)]);
    expect(s.time).toMatchObject({ verdict: "unknown", reason: "travel_unknown" });
  });

  it("T26 첫 구간에는 travel_from_prev가 없다", () => {
    const [s] = run(WED, [FIRST, item(CGG)]);
    expect(s.travel_from_prev).toBeUndefined();
    expect(s.arrive_est).toBeUndefined();
  });

  it("linked 좌표가 없으면 official 좌표를 쓴다", () => {
    const off: OfficialPlace = { ...offBase(), lat: 37.5, lng: 127.0 };
    const first = item(CDG, { start: "10:00", stay_min: 90 }, { noCoords: true, official: off });
    const [, s] = run(WED, [first, item(CGG, { start: "12:00" })]);
    expect(s.travel_from_prev?.min).toBe(10);
  });
});

describe("verifyDay — 설정", () => {
  it("buffer: slack 15 → relaxed면 tight, normal이면 ok", () => {
    const items = [FIRST, item(CGG, { start: "11:55" })];
    expect(run(WED, items, { buffer: "relaxed" })[1].time.verdict).toBe("tight");
    expect(run(WED, items, { buffer: "normal" })[1].time.verdict).toBe("ok");
  });

  it("buffer: slack 5 → tight(0분)이면 ok", () => {
    const items = [FIRST, item(CGG, { start: "11:45" })];
    expect(run(WED, items, { buffer: "tight" })[1].time.verdict).toBe("ok");
    expect(run(WED, items)[1].time.verdict).toBe("tight");
  });

  it("walking 값이 travel 함수에 그대로 전달된다", () => {
    const travel = fakeTravel();
    run(WED, [FIRST, item(CGG)], { walking: "less" }, travel);
    expect(travel).toHaveBeenCalledWith(HERE, HERE, "less");
    const travel2 = fakeTravel();
    run(WED, [FIRST, item(CGG)], undefined, travel2);
    expect(travel2).toHaveBeenCalledWith(HERE, HERE, "normal");
  });
});

describe("verifyDay — 우선순위·fix_hint", () => {
  it("휴무가 늦음보다 먼저: 창덕궁 12-14(월) + slack −30 → closed_weekday", () => {
    const first = item(NMK, { start: "10:00", stay_min: 90 }); // 11:40 도착 예상
    const [, s] = run("2026-12-14", [first, item(CDG, { start: "11:10" })]);
    expect(s.time).toMatchObject({ verdict: "conflict", reason: "closed_weekday", slack_min: -30 });
    expect(s.weekday).toBe("mon");
  });

  it("fix_hint: conflict이고 match가 none이 아닐 때만 true", () => {
    const mon = "2026-12-14";
    expect(run(mon, [item(CDG, { start: "10:00" })])[0].fix_hint).toBe(true);
    expect(run(mon, [item(CDG, { start: "10:00" }, { linked: { match: "none" } })])[0].fix_hint).toBe(false);
    expect(run(WED, [item(CDG, { start: "10:00" })])[0].fix_hint).toBe(false);
  });
});

function offBase(): OfficialPlace {
  return {
    cid: "OFF", name_ko: "공식만 있는 곳", hours_raw: "10:00~19:00", closed_raw: null, business_raw: null,
    lat: null, lng: null, fetched_at: "2026-12-06T18:41:30.658Z",
  };
}

describe("verifyDay — 최신성·출처", () => {
  it("answer 없음 + source_updated_at 91일 전 → fact needs_update", () => {
    const off = { ...offBase(), source_updated_at: "2026-09-16" };
    const [s] = run(WED, [item(null, { start: "10:00" }, { official: off })]);
    expect(s.fact.verdict).toBe("needs_update");
  });

  it("answer 없음 + source_updated_at 90일 전 → needs_update 아님", () => {
    const off = { ...offBase(), source_updated_at: "2026-09-17" };
    const [s] = run(WED, [item(null, { start: "10:00" }, { official: off })]);
    expect(s.fact.verdict).toBe("no_info");
  });

  it("answer가 있으면 needs_update가 아니고 notes에 stale_official", () => {
    const off = { ...offBase(), cid: "CDG", source_updated_at: "2026-01-01" };
    const [s] = run(WED, [item(CDG, { start: "10:00" }, { official: off })]);
    expect(s.fact.verdict).toBe("confirmed");
    expect(s.notes).toContain("stale_official");
  });

  it("source: cid, url, label(정답표 확인일), as_of(fetched_at 날짜)", () => {
    const ans = { ...CDG, verified_at: "2026-12-10" };
    const off = { ...offBase(), cid: "CDG", homepage: "https://home.test/" };
    const [s] = run(WED, [item(ans, { start: "10:00" }, { official: off })]);
    expect(s.fact.source).toEqual({
      cid: "CDG",
      url: "https://example.test/",
      label: "서울관광재단 서울관광 MCP · 정답표 확인 2026-12-10",
      as_of: "2026-12-06",
    });
    expect(s.fact.official).toBe("12월 09:00~18:00(입장 마감 17:00) · 정기 휴무 월요일");
  });

  it("answer가 없으면 url은 official.homepage, as_of는 fetched_at 날짜", () => {
    const off = { ...offBase(), homepage: "https://home.test/" };
    const [s] = run(WED, [item(null, { start: "10:00" }, { official: off })]);
    expect(s.fact.source).toEqual({
      cid: "OFF",
      url: "https://home.test/",
      label: "서울관광재단 서울관광 MCP",
      as_of: "2026-12-06",
    });
  });
});
