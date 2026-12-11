// 하루 일정의 구간별 판정. 순수 함수: 네트워크·파일·LLM을 쓰지 않는다. 이동시간은 주입받은 travel로만 구한다.
// 장소 하나의 열림 판정은 checkOpen에 맡기고, 여기서는 구간 사이의 도착 예상·여유·늦음을 합친다.
import { BUFFER_MIN, DEFAULT_STAY_MIN, LATE_CONFLICT_MIN, STALE_DAYS } from "@/lib/engine/config";
import { checkOpen, toHHMM, toMin, weekdayOf } from "@/lib/engine/checkOpen";
import type {
  DayItem,
  EngineSegment,
  Exception,
  FactVerdict,
  Holiday,
  LatLng,
  Prefs,
  ReasonCode,
  Source,
  TimeVerdict,
  TravelFn,
} from "@/lib/types";

export type VerifyDayInput = {
  date: string;
  items: DayItem[];
  holidays: Holiday[];
  exceptions: Exception[];
  prefs?: Prefs;
  travel: TravelFn;
};

const SOURCE_LABEL = "서울관광재단 서울관광 MCP";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function coordsOf(item: DayItem): LatLng | null {
  const { linked, official } = item;
  if (typeof linked.lat === "number" && typeof linked.lng === "number") return { lat: linked.lat, lng: linked.lng };
  if (official && typeof official.lat === "number" && typeof official.lng === "number") {
    return { lat: official.lat, lng: official.lng };
  }
  return null;
}

// date와 공식 정보 갱신일 사이의 날 수(둘 다 날짜 부분만 UTC로 비교)
function daysBetween(from: string, to: string): number {
  return (Date.parse(to.slice(0, 10) + "T00:00:00Z") - Date.parse(from.slice(0, 10) + "T00:00:00Z")) / MS_PER_DAY;
}

function sourceOf(item: DayItem, cid: string | undefined): Source {
  const { answer, official } = item;
  const source: Source = {
    label: SOURCE_LABEL + (answer?.verified_at ? ` · 정답표 확인 ${answer.verified_at}` : ""),
  };
  if (cid) source.cid = cid;
  const url = answer?.source_url ?? official?.homepage;
  if (url) source.url = url;
  const asOf = official?.fetched_at?.slice(0, 10) ?? answer?.verified_at ?? undefined;
  if (asOf) source.as_of = asOf;
  return source;
}

export function verifyDay(input: VerifyDayInput): EngineSegment[] {
  const { date, items, holidays, exceptions, prefs, travel } = input;
  const weekday = weekdayOf(date);
  const walking = prefs?.walking ?? "normal";
  const buffer = BUFFER_MIN[prefs?.buffer ?? "normal"];

  const segments: EngineSegment[] = [];
  let prev: { coords: LatLng | null; departMin: number | null } | null = null;

  items.forEach((item, idx) => {
    const { stop, linked, answer, official } = item;
    const stay = stop.stay_min ?? DEFAULT_STAY_MIN;
    const stay_src: EngineSegment["stay_src"] = stop.stay_min != null ? "given" : "default";
    const coords = coordsOf(item);
    const plannedMin = stop.start ? toMin(stop.start) : null;
    const notes: string[] = [];

    let travel_from_prev: EngineSegment["travel_from_prev"];
    let arriveEstMin: number | null = null;
    let travelUnknown = false;

    if (prev) {
      const t = travel(prev.coords, coords, walking);
      travel_from_prev = { min: t.min, src: t.min === null ? "none" : "estimate" };
      if (t.mode) travel_from_prev.mode = t.mode;
      travelUnknown = t.min === null;
      if (prev.departMin !== null && t.min !== null) arriveEstMin = prev.departMin + t.min;
    }

    const slack = plannedMin !== null && arriveEstMin !== null ? plannedMin - arriveEstMin : null;
    const baseMin =
      plannedMin !== null && arriveEstMin !== null
        ? Math.max(plannedMin, arriveEstMin)
        : (plannedMin ?? arriveEstMin);

    const open = checkOpen({
      answer,
      official,
      group: linked.group,
      date,
      arrive: baseMin !== null ? toHHMM(baseMin) : null,
      stay_min: stay,
      holidays,
      exceptions,
    });

    const params = { ...open.params };
    let verdict: TimeVerdict = open.verdict;
    let reason: ReasonCode = open.reason;

    if (open.verdict === "conflict") {
      // 휴무·입장 마감이 항상 먼저
    } else if (slack !== null && slack < -LATE_CONFLICT_MIN) {
      verdict = "conflict";
      reason = "late";
      params.late = -slack;
    } else if (slack !== null && slack < buffer) {
      if (open.verdict === "tight") {
        notes.push("tight_slack");
      } else {
        verdict = "tight";
        reason = "tight_slack";
      }
    } else if (baseMin === null && travelUnknown) {
      verdict = "unknown";
      reason = "travel_unknown";
    }

    // 앞 구간 이동을 몰라 planned_start만으로 판정함
    if (travelUnknown && plannedMin !== null) notes.push("travel_unknown");

    let fact: FactVerdict = open.fact;
    const sourceUpdated = official?.source_updated_at;
    const stale = !!sourceUpdated && daysBetween(sourceUpdated, date) > STALE_DAYS;
    if (stale && !answer) fact = "needs_update";
    if (stale && answer) notes.push("stale_official");

    const cid = linked.cid ?? answer?.cid ?? official?.cid;
    const name_ko = linked.name_ko ?? answer?.name_ko ?? official?.name_ko;

    const seg: EngineSegment = {
      idx,
      place: { query: linked.query || stop.place, match: linked.match },
      date,
      weekday,
      stay_min: stay,
      stay_src,
      fact: { verdict: fact, source: sourceOf(item, cid) },
      time: slack !== null ? { verdict, reason, slack_min: slack } : { verdict, reason },
      fix_hint: verdict === "conflict" && linked.match !== "none",
      params,
    };
    if (cid) seg.place.cid = cid;
    if (name_ko) seg.place.name_ko = name_ko;
    if (stop.start) seg.planned_start = stop.start;
    if (arriveEstMin !== null) seg.arrive_est = toHHMM(arriveEstMin);
    if (open.visit_start) seg.visit_start = open.visit_start;
    if (travel_from_prev) seg.travel_from_prev = travel_from_prev;
    if (open.official_text) seg.fact.official = open.official_text;
    if (notes.length) seg.notes = notes;
    segments.push(seg);

    // 다음 구간의 출발 = (visit_start ?? planned_start ?? arrive_est) + 체류
    const startMin = open.visit_start ? toMin(open.visit_start) : (plannedMin ?? arriveEstMin);
    prev = { coords, departMin: startMin !== null ? startMin + stay : null };
  });

  return segments;
}
