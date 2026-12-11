// 충돌 구간을 고친 "계획"을 만드는 순수 함수(A5). 다시 검사하는 일은 service가 한다.
// 날짜 계산은 UTC만 쓰고(로컬 시간 메서드 금지), 거리 계산은 lib/travel의 대원 거리를 쓴다.
import { haversineKm } from "@/lib/travel/estimate";
import type { Answer, LatLng, Linked, PlaceEntry, Stop } from "@/lib/types";

export type FixPlan = {
  strategy: "swap_day" | "replace_place";
  date: string;
  stops: Stop[];
  changed: { from?: string; to?: string; dist_km?: number };
};

export type BuildFixesInput = {
  stops: Stop[];
  date: string;
  segment_idx: number;
  linked: Linked[];
  places: PlaceEntry[];
  answers: Answer[];
  /** swap_day로 쓰지 않을 날짜(여러 날 일정에서 다른 날로 이미 쓰는 날짜). */
  excludeDates?: readonly string[];
};

type PlaceGroup = PlaceEntry["group"];

const SWAP_DAYS = 6;
// 빼는 날짜가 있어도 6개를 채우되, 너무 먼 날까지 가지 않는다.
const SWAP_SEARCH_LIMIT = 60;
const MAX_REPLACE = 6;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const GROUP_ORDER: Partial<Record<PlaceGroup, readonly PlaceGroup[]>> = {
  palace: ["palace", "museum", "landmark", "art"],
  museum: ["museum", "palace", "art", "landmark"],
  art: ["art", "museum", "landmark"],
  landmark: ["landmark", "museum", "palace"],
  market: ["market", "landmark"],
};

const DEFAULT_GROUP_ORDER: readonly PlaceGroup[] = [
  "landmark",
  "museum",
  "palace",
  "art",
  "market",
];

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

function roundKm(km: number): number {
  return Math.round(km * 10) / 10;
}

function coordsOf(target?: { lat?: number; lng?: number }): LatLng | null {
  if (target && typeof target.lat === "number" && typeof target.lng === "number") {
    return { lat: target.lat, lng: target.lng };
  }
  return null;
}

export function buildFixes(input: BuildFixesInput): FixPlan[] {
  const { stops, date, segment_idx, linked, places, answers } = input;
  const excluded = new Set(input.excludeDates ?? []);
  const plans: FixPlan[] = [];

  // ① swap_day: 일정 전체를 date+1, date+2 …로 옮긴 계획 최대 6개(가까운 날 먼저). stops는 그대로.
  //    다른 날로 이미 쓰는 날짜(excludeDates)는 건너뛴다.
  let swaps = 0;
  for (let offset = 1; swaps < SWAP_DAYS && offset <= SWAP_SEARCH_LIMIT; offset++) {
    const next = addDays(date, offset);
    if (excluded.has(next)) continue;
    plans.push({
      strategy: "swap_day",
      date: next,
      stops: stops.map((s) => ({ ...s })),
      changed: {},
    });
    swaps++;
  }

  // ② replace_place: 충돌 구간의 linked.match가 "none"이거나 범위 밖이면 만들지 않는다.
  const targetStop = stops[segment_idx];
  const targetLinked = linked[segment_idx];
  if (!targetStop || !targetLinked || targetLinked.match === "none") {
    return plans;
  }

  const originPlace = places.find(
    (p) =>
      (targetLinked.key !== undefined && p.key === targetLinked.key) ||
      (targetLinked.cid !== undefined && p.cid === targetLinked.cid),
  );
  const originGroup = targetLinked.group ?? originPlace?.group;
  const groupPriority = (originGroup && GROUP_ORDER[originGroup]) ?? DEFAULT_GROUP_ORDER;
  const originCoords = coordsOf(targetLinked) ?? coordsOf(originPlace);
  const fromName = targetLinked.name_ko ?? originPlace?.name_ko ?? targetStop.place;

  // 일정에 이미 있는 장소 집합(cid · key · 이름)
  const usedCids = new Set<string>();
  const usedKeys = new Set<string>();
  const usedNames = new Set<string>();
  for (const l of linked) {
    if (l.cid) usedCids.add(l.cid);
    if (l.key) usedKeys.add(l.key);
    if (l.name_ko) usedNames.add(l.name_ko);
  }
  for (const s of stops) {
    const trimmed = s.place.trim();
    if (trimmed) usedNames.add(trimmed);
  }

  // 정답표 색인(cid 기준)
  const answerByCid = new Map<string, Answer>();
  for (const a of answers) {
    answerByCid.set(a.cid, a);
  }

  const eligible = places.filter((p) => {
    if (!p.cid) return false;
    if (p.group === "street" || p.group === "event") return false;
    if (usedCids.has(p.cid) || usedKeys.has(p.key) || usedNames.has(p.name_ko)) return false;
    const ans = answerByCid.get(p.cid);
    if (!ans) return false;
    if (ans.guided_only) return false;
    return true;
  });

  const picked: { place: PlaceEntry; dist: number | null }[] = [];
  for (const group of groupPriority) {
    const inGroup = eligible
      .filter((p) => p.group === group)
      .map((place) => {
        const c = coordsOf(place);
        const dist = originCoords && c ? haversineKm(originCoords, c) : null;
        return { place, dist };
      })
      .sort(
        (a, b) =>
          (a.dist ?? Number.POSITIVE_INFINITY) - (b.dist ?? Number.POSITIVE_INFINITY),
      );

    for (const cand of inGroup) {
      picked.push(cand);
      if (picked.length >= MAX_REPLACE) break;
    }
    if (picked.length >= MAX_REPLACE) break;
  }

  for (const { place, dist } of picked) {
    const changed: FixPlan["changed"] = { from: fromName, to: place.name_ko };
    if (dist !== null) changed.dist_km = roundKm(dist);
    plans.push({
      strategy: "replace_place",
      date,
      stops: stops.map((s, idx) =>
        idx === segment_idx ? { ...s, place: place.name_ko } : { ...s },
      ),
      changed,
    });
  }

  return plans;
}
