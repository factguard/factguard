// A5: 충돌 구간 고치기 계획(buildFixes) 단위 테스트.
import { describe, expect, it } from "vitest";
import { loadAnswers, loadPlaces } from "@/lib/data";
import { buildFixes } from "@/lib/fix";
import type { Linked, PlaceEntry, Stop } from "@/lib/types";

const places = loadPlaces();
const answers = loadAnswers();

function linkFromPlaces(query: string): Linked {
  const found = places.find(
    (p) => p.name_ko === query || p.names.includes(query),
  );
  if (!found) return { query, match: "none" };
  const out: Linked = {
    query,
    key: found.key,
    name_ko: found.name_ko,
    match: "alias",
    group: found.group,
  };
  if (found.cid) out.cid = found.cid;
  if (found.gu) out.gu = found.gu;
  if (found.lat !== undefined && found.lng !== undefined) {
    out.lat = found.lat;
    out.lng = found.lng;
  }
  return out;
}

// 부록 E의 S1: 월요일(2026-12-14) 궁궐·광화문 마켓
const S1_DATE = "2026-12-14";
const S1_STOPS: Stop[] = [
  { place: "창덕궁", start: "10:00", stay_min: 120 },
  { place: "인사동", start: "12:30" },
  { place: "경복궁", start: "15:40", stay_min: 90 },
  { place: "광화문 마켓", start: "19:00" },
];
const S1_LINKED: Linked[] = S1_STOPS.map((s) => linkFromPlaces(s.place));

describe("buildFixes — S1 창덕궁(palace) 충돌 구간", () => {
  const plans = buildFixes({
    stops: S1_STOPS,
    date: S1_DATE,
    segment_idx: 0,
    linked: S1_LINKED,
    places,
    answers,
  });

  const swapPlans = plans.filter((p) => p.strategy === "swap_day");
  const replacePlans = plans.filter((p) => p.strategy === "replace_place");

  it("swap_day 6개를 date+1(12-15)부터 가까운 날짜순으로 만들고 stops는 그대로 둔다", () => {
    expect(swapPlans).toHaveLength(6);
    expect(swapPlans.map((p) => p.date)).toEqual([
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    for (const p of swapPlans) {
      expect(p.stops).toEqual(S1_STOPS);
      expect(p.stops).not.toBe(S1_STOPS);
    }
  });

  it("replace_place 6개를 palace → museum → landmark 순(같은 group 내 거리순)으로 만든다", () => {
    expect(replacePlans).toHaveLength(6);
    expect(replacePlans.map((p) => p.changed.to)).toEqual([
      "창경궁",
      "덕수궁",
      "경희궁",
      "국립민속박물관",
      "국립중앙박물관",
      "북촌한옥마을",
    ]);

    // palace 3곳의 직선거리 오름차순 확인
    const palaceDists = replacePlans.slice(0, 3).map((p) => p.changed.dist_km!);
    expect(palaceDists[0]).toBeLessThan(palaceDists[1]);
    expect(palaceDists[1]).toBeLessThan(palaceDists[2]);

    // museum 2곳의 직선거리 오름차순 확인
    const museumDists = replacePlans.slice(3, 5).map((p) => p.changed.dist_km!);
    expect(museumDists[0]).toBeLessThan(museumDists[1]);
  });

  it("종묘(시간제 관람)·경복궁(일정에 있음)·서울역사박물관(정답표 없음)·인사동·광화문 마켓은 후보에 없다", () => {
    const names = replacePlans.map((p) => p.changed.to);
    expect(names).not.toContain("종묘");
    expect(names).not.toContain("경복궁");
    expect(names).not.toContain("창덕궁");
    expect(names).not.toContain("서울역사박물관");
    expect(names).not.toContain("인사동");
    expect(names).not.toContain("2026 광화문 마켓");
    expect(names).not.toContain("광화문 마켓");
  });

  it("replace_place는 원래 날짜를 유지하고 충돌 구간의 place만 바꾸며 start·stay_min과 나머지 구간은 유지한다", () => {
    for (const plan of replacePlans) {
      expect(plan.date).toBe(S1_DATE);
      expect(plan.changed.from).toBe("창덕궁");
      expect(typeof plan.changed.dist_km).toBe("number");
      expect(plan.stops[0]).toEqual({
        place: plan.changed.to,
        start: "10:00",
        stay_min: 120,
      });
      expect(plan.stops.slice(1)).toEqual(S1_STOPS.slice(1));
    }
  });
});

describe("buildFixes — 그룹별 우선순위 및 경계 사례", () => {
  it('충돌 구간의 linked.match가 "none"이면 swap_day만 만들고 replace_place는 만들지 않는다', () => {
    const stops: Stop[] = [{ place: "알 수 없는 장소", start: "10:00", stay_min: 60 }];
    const linked: Linked[] = [{ query: "알 수 없는 장소", match: "none" }];

    const plans = buildFixes({
      stops,
      date: "2026-12-14",
      segment_idx: 0,
      linked,
      places,
      answers,
    });

    expect(plans.filter((p) => p.strategy === "swap_day")).toHaveLength(6);
    expect(plans.filter((p) => p.strategy === "replace_place")).toHaveLength(0);
  });

  it("museum → [museum, palace, art, landmark] 순서로 후보를 고른다", () => {
    const stops: Stop[] = [{ place: "국립민속박물관", start: "10:00", stay_min: 60 }];
    const linked: Linked[] = [linkFromPlaces("국립민속박물관")];

    const replaceNames = buildFixes({
      stops,
      date: "2026-12-14",
      segment_idx: 0,
      linked,
      places,
      answers,
    })
      .filter((p) => p.strategy === "replace_place")
      .map((p) => p.changed.to);

    // museum(국립중앙박물관) → palace(거리순 5곳: 경복궁, 창덕궁, 경희궁, 창경궁, 덕수궁)
    expect(replaceNames).toEqual([
      "국립중앙박물관",
      "경복궁",
      "창덕궁",
      "경희궁",
      "창경궁",
      "덕수궁",
    ]);
  });

  it("art → [art, museum, landmark] 순서로 후보를 고르고 palace는 넣지 않는다", () => {
    const stops: Stop[] = [{ place: "국립현대미술관 서울", start: "10:00", stay_min: 60 }];
    const linked: Linked[] = [linkFromPlaces("국립현대미술관 서울")];

    const replaceNames = buildFixes({
      stops,
      date: "2026-12-14",
      segment_idx: 0,
      linked,
      places,
      answers,
    })
      .filter((p) => p.strategy === "replace_place")
      .map((p) => p.changed.to);

    // art 없음 → museum(국립민속박물관, 국립중앙박물관) → landmark(북촌한옥마을, 남산서울타워)
    expect(replaceNames).toEqual([
      "국립민속박물관",
      "국립중앙박물관",
      "북촌한옥마을",
      "남산서울타워",
    ]);
  });

  it("landmark → [landmark, museum, palace] 순서로 후보를 고른다", () => {
    const stops: Stop[] = [{ place: "남산서울타워", start: "19:00", stay_min: 60 }];
    const linked: Linked[] = [linkFromPlaces("남산서울타워")];

    const replaceNames = buildFixes({
      stops,
      date: "2026-12-17",
      segment_idx: 0,
      linked,
      places,
      answers,
    })
      .filter((p) => p.strategy === "replace_place")
      .map((p) => p.changed.to);

    // landmark(북촌한옥마을) → museum(국립중앙박물관, 국립민속박물관) → palace(거리순 3곳: 덕수궁, 경희궁, 창경궁)
    expect(replaceNames).toEqual([
      "북촌한옥마을",
      "국립중앙박물관",
      "국립민속박물관",
      "덕수궁",
      "경희궁",
      "창경궁",
    ]);
  });

  it("market → [market, landmark] 순서로 후보를 고르고 palace·museum·art는 넣지 않는다", () => {
    const stops: Stop[] = [{ place: "광장시장", start: "12:00", stay_min: 60 }];
    const linked: Linked[] = [linkFromPlaces("광장시장")];

    const replaceNames = buildFixes({
      stops,
      date: "2026-12-14",
      segment_idx: 0,
      linked,
      places,
      answers,
    })
      .filter((p) => p.strategy === "replace_place")
      .map((p) => p.changed.to);

    // market 없음 → landmark(북촌한옥마을, 남산서울타워)만
    expect(replaceNames).toEqual(["북촌한옥마을", "남산서울타워"]);
  });

  it("연말 날짜에서 swap_day가 월·연도를 정확히 넘긴다(UTC 기준)", () => {
    const stops: Stop[] = [{ place: "창덕궁", start: "10:00" }];
    const linked: Linked[] = [linkFromPlaces("창덕궁")];

    const swapDates = buildFixes({
      stops,
      date: "2026-12-29",
      segment_idx: 0,
      linked,
      places,
      answers,
    })
      .filter((p) => p.strategy === "swap_day")
      .map((p) => p.date);

    expect(swapDates).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
    ]);
  });

  it("좌표가 없어도 오류 없이 후보를 만들고 dist_km만 생략한다", () => {
    const noCoordPlaces: PlaceEntry[] = places.map((p) =>
      p.key === "changdeokgung" ? { ...p, lat: undefined, lng: undefined } : p,
    );
    const linkedNoCoord: Linked[] = [
      { query: "창덕궁", key: "changdeokgung", cid: "KOP000295", name_ko: "창덕궁", match: "alias", group: "palace" },
    ];
    const replacePlans = buildFixes({
      stops: [{ place: "창덕궁", start: "10:00" }],
      date: "2026-12-14",
      segment_idx: 0,
      linked: linkedNoCoord,
      places: noCoordPlaces,
      answers,
    }).filter((p) => p.strategy === "replace_place");

    expect(replacePlans).toHaveLength(6);
    for (const p of replacePlans) {
      expect(p.changed.dist_km).toBeUndefined();
    }
  });
});

describe("buildFixes — M5 swap 날짜에서 다른 날 제외", () => {
  const stops: Stop[] = [{ place: "종묘", start: "10:00" }];
  const base = { stops, segment_idx: 0, linked: [linkFromPlaces("종묘")], places, answers };
  const swapDates = (excludeDates?: string[]) =>
    buildFixes({ ...base, date: "2027-01-12", excludeDates })
      .filter((p) => p.strategy === "swap_day")
      .map((p) => p.date);

  it("빼는 날짜가 없으면 지금처럼 +1~+6일", () => {
    expect(swapDates()).toEqual(["2027-01-13", "2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17", "2027-01-18"]);
  });

  it("다른 날로 쓰는 날짜를 건너뛰고 6개를 채운다(가까운 날 먼저)", () => {
    expect(swapDates(["2027-01-13", "2027-01-15"])).toEqual([
      "2027-01-14",
      "2027-01-16",
      "2027-01-17",
      "2027-01-18",
      "2027-01-19",
      "2027-01-20",
    ]);
  });
});
