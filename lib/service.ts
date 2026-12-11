import fs from "node:fs";
import path from "node:path";
import { loadAnswers, loadExceptions, loadHolidays } from "@/lib/data";
import { weekdayOf } from "@/lib/engine/checkOpen";
import { DEFAULT_STAY_MIN, LIMITS } from "@/lib/engine/config";
import { linkPlace } from "@/lib/link";
import { getPlace, type Mode } from "@/lib/official/seoul";
import { logVerdicts } from "@/lib/store/log";
import { estimateTravel } from "@/lib/travel/estimate";
import type {
  Answer,
  ApiError,
  DayItem,
  EngineSegment,
  Exception,
  Holiday,
  Lang,
  OfficialPlace,
  Prefs,
  ReasonCode,
  Segment,
  Stop,
  TravelFn,
  VerifyResult,
  Weekday,
} from "@/lib/types";

export type ErrorCode = ApiError["error"]["code"];

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  BAD_INPUT: 400,
  TOO_LONG: 413,
  RATE_LIMIT: 429,
  UPSTREAM: 502,
  UNAUTHORIZED: 401,
};

export class ServiceError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
  }
}

export type VerifyRequest = {
  text?: string;
  stops?: Stop[];
  date: string;
  prefs?: Prefs;
  lang?: Lang;
  client: "web" | "mcp";
};

export type VerifyDayInput = {
  date: string;
  items: DayItem[];
  prefs?: Prefs;
  holidays: Holiday[];
  exceptions: Exception[];
  travel: TravelFn;
};

export type VerifyDayFn = (input: VerifyDayInput) => EngineSegment[];

export type MessageKey = ReasonCode | "next_fix" | "disclaimer";

export type RenderMessageFn = (
  key: MessageKey,
  params: Record<string, string | number>,
  lang: Lang,
) => string;

export type ExtractStopsFn = (
  text: string,
) => Promise<{ stops: Stop[]; warnings?: string[] }>;

export type VerifyDeps = {
  linkPlace?: typeof linkPlace;
  getPlace?: typeof getPlace;
  loadAnswers?: typeof loadAnswers;
  loadHolidays?: typeof loadHolidays;
  loadExceptions?: typeof loadExceptions;
  estimateTravel?: TravelFn;
  verifyDay?: VerifyDayFn;
  renderMessage?: RenderMessageFn;
  extractStops?: ExtractStopsFn | null;
  logVerdicts?: typeof logVerdicts;
  readSnapshotSavedAt?: () => string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_SOURCE_LABEL = "서울관광재단 서울관광 MCP";

const WEEKDAY_KO: Record<Weekday, string> = {
  mon: "월요일",
  tue: "화요일",
  wed: "수요일",
  thu: "목요일",
  fri: "금요일",
  sat: "토요일",
  sun: "일요일",
};

function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

// A의 verifyDay(A3)가 아직 없을 때 쓰는 같은 시그니처의 임시 함수(모두 unknown).
function fallbackVerifyDay(input: VerifyDayInput): EngineSegment[] {
  const wd = weekdayOf(input.date);
  return input.items.map((item, idx) => {
    const stayMin = item.stop.stay_min ?? DEFAULT_STAY_MIN;
    const staySrc: "given" | "default" = item.stop.stay_min !== undefined ? "given" : "default";
    const cid = item.linked.cid ?? item.answer?.cid ?? item.official?.cid;
    const nameKo = item.linked.name_ko ?? item.answer?.name_ko ?? item.official?.name_ko;
    const asOf = item.official?.fetched_at?.slice(0, 10);

    const reason: ReasonCode =
      item.linked.group === "street"
        ? "street"
        : item.linked.match === "none"
          ? "not_linked"
          : "no_hours";

    const factVerdict = item.linked.group === "street" ? "not_checkable" : "no_info";

    return {
      idx,
      place: {
        query: item.stop.place,
        ...(cid ? { cid } : {}),
        ...(nameKo ? { name_ko: nameKo } : {}),
        match: item.linked.match,
      },
      date: input.date,
      weekday: wd,
      ...(item.stop.start ? { planned_start: item.stop.start } : {}),
      stay_min: stayMin,
      stay_src: staySrc,
      fact: {
        verdict: factVerdict,
        source: {
          ...(cid ? { cid } : {}),
          label: DEFAULT_SOURCE_LABEL,
          ...(asOf ? { as_of: asOf } : {}),
        },
      },
      time: {
        verdict: "unknown",
        reason,
      },
      fix_hint: false,
      params: {
        place: nameKo ?? item.stop.place,
        weekday: wd,
      },
    };
  });
}

// P의 lib/text가 아직 없을 때 쓰는 임시 템플릿 렌더러.
function fallbackRenderMessage(
  key: MessageKey,
  params: Record<string, string | number>,
  lang: Lang,
): string {
  const place = String(params.place ?? "해당 장소");
  const wdKey = String(params.weekday ?? "") as Weekday;
  const wdKo = WEEKDAY_KO[wdKey] ?? wdKey;

  if (lang === "en") {
    switch (key) {
      case "closed_weekday":
        return `${place} is regularly closed on ${wdKey}.`;
      case "closed_date":
      case "closed_rule":
      case "closed_after_holiday":
        return `${place} is closed on this date.`;
      case "closed_exception":
        return `${place} has a temporary closure notice on this date.`;
      case "event_out_of_period":
        return `${place} is outside its official event period.`;
      case "after_last_entry":
        return `Arrival is after last entry (${params.last ?? ""}) at ${place}.`;
      case "outside_hours":
        return `Arrival is outside operating hours (${params.hours ?? ""}) at ${place}.`;
      case "guided_only":
        return `${place} requires a guided tour slot on this day.`;
      case "guided_no_slot":
        return `No guided tour slot is available at ${place} after arrival.`;
      case "cut_by_close":
        return `Planned stay at ${place} is cut short by closing time (${params.close ?? ""}).`;
      case "late":
        return `Travel time makes arrival at ${place} later than planned.`;
      case "tight_slack":
        return `Schedule buffer before ${place} is tight.`;
      case "ok_confirmed":
        return `${place} is open at the planned time.`;
      case "ok_wait_open":
        return `${place} opens shortly after arrival.`;
      case "ok_event":
        return `${place} is open during its official event period.`;
      case "no_start_time":
        return `No start time provided for ${place}, so exact timing could not be verified.`;
      case "street":
        return `${place} is a street/area without fixed operating hours.`;
      case "not_linked":
        return `${place} could not be matched to official Seoul Tourism data.`;
      case "no_hours":
        return `Official operating hours for ${place} are not yet verified.`;
      case "holiday_rule_unknown":
        return `Holiday operating rules for ${place} are not confirmed.`;
      case "travel_unknown":
        return `Travel time to ${place} could not be estimated.`;
      case "license_closed":
        return `${place} appears closed in Seoul food business license records.`;
      case "license_open":
        return `${place} is active in Seoul food business license records.`;
      case "license_ambiguous":
        return `Multiple Seoul license records match ${place}; please verify directly.`;
      case "next_fix":
        return `There is a conflict. Call suggest_fix with segment_idx ${params.idx ?? 0}.`;
      case "disclaimer":
        return "Based on official data; travel times are estimates. Check on-site notices before visiting.";
    }
  }

  switch (key) {
    case "closed_weekday":
      return `${place}은(는) ${wdKo} 정기 휴무입니다.`;
    case "closed_date":
    case "closed_rule":
    case "closed_after_holiday":
      return `${place}은(는) 해당 날짜 휴무입니다.`;
    case "closed_exception":
      return `${place}은(는) 임시 휴관으로 등록되어 있습니다.`;
    case "event_out_of_period":
      return `${place}은(는) 공식 행사 기간이 아닙니다.`;
    case "after_last_entry":
      return `${place}의 입장 마감(${params.last ?? ""}) 이후 도착합니다.`;
    case "outside_hours":
      return `${place}의 운영시간(${params.hours ?? ""}) 밖입니다.`;
    case "guided_only":
      return `${place}은(는) 해당 요일 시간제 관람으로 운영합니다.`;
    case "guided_no_slot":
      return `${place}의 도착 시각 이후 이용 가능한 시간제 관람 회차가 없습니다.`;
    case "cut_by_close":
      return `${place}의 종료 시각(${params.close ?? ""}) 때문에 계획한 관람 시간이 빠듯합니다.`;
    case "late":
      return `이전 장소에서 이동하면 ${place} 예정 시각보다 늦게 도착합니다.`;
    case "tight_slack":
      return `${place} 도착 여유 시간이 빠듯합니다.`;
    case "ok_confirmed":
      return `${place}은(는) 예정 시각에 정상 운영합니다.`;
    case "ok_wait_open":
      return `${place}은(는) 개장 전 도착해 잠시 대기 후 입장할 수 있습니다.`;
    case "ok_event":
      return `${place}은(는) 공식 행사 기간 중 운영합니다.`;
    case "no_start_time":
      return `${place}의 시작 시각이 없어 운영시간 충돌 여부를 확정하지 못했습니다.`;
    case "street":
      return `${place}은(는) 거리·지역이라 운영시간 판정을 하지 않습니다.`;
    case "not_linked":
      return `${place}은(는) 서울관광 공식 데이터와 연결하지 못했습니다.`;
    case "no_hours":
      return `${place}의 판정 가능한 운영시간 정보가 아직 없습니다.`;
    case "holiday_rule_unknown":
      return `${place}의 공휴일 운영 규칙이 확인되지 않았습니다.`;
    case "travel_unknown":
      return `${place}까지의 이동시간을 추정하지 못했습니다.`;
    case "license_closed":
      return `${place}은(는) 서울시 식품 인허가 기준 폐업 상태입니다.`;
    case "license_open":
      return `${place}은(는) 서울시 식품 인허가 기준 영업 중입니다.`;
    case "license_ambiguous":
      return `${place}과 일치하는 인허가 정보가 여러 건이라 확인이 필요합니다.`;
    case "next_fix":
      return `충돌 구간이 있습니다. suggest_fix를 segment_idx ${params.idx ?? 0}으로 호출하세요.`;
    case "disclaimer":
      return "공식 데이터 기준 안내이며 이동시간은 추정입니다. 방문 전 현장 공지를 확인하세요.";
  }
}

function defaultReadSnapshotSavedAt(): string | null {
  try {
    const snapPath = path.join(process.cwd(), "data", "snapshot", "places.json");
    const parsed = JSON.parse(fs.readFileSync(snapPath, "utf8")) as { saved_at?: unknown };
    if (typeof parsed.saved_at === "string") {
      const datePart = parsed.saved_at.slice(0, 10);
      if (isValidIsoDate(datePart)) return datePart;
    }
    return null;
  } catch {
    return null;
  }
}

function validateStops(stops: Stop[]): void {
  if (!Array.isArray(stops) || stops.length === 0) {
    throw new ServiceError("BAD_INPUT", "장소 목록(stops)은 최소 1개 이상이어야 합니다.");
  }
  if (stops.length > LIMITS.MAX_STOPS) {
    throw new ServiceError(
      "TOO_LONG",
      `장소는 최대 ${LIMITS.MAX_STOPS}개까지 확인할 수 있습니다.`,
    );
  }
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (!s || typeof s.place !== "string" || s.place.trim().length === 0) {
      throw new ServiceError("BAD_INPUT", `${i + 1}번째 장소 이름이 비어 있습니다.`);
    }
    if (s.place.length > LIMITS.MAX_PLACE_LEN) {
      throw new ServiceError(
        "TOO_LONG",
        `장소 이름은 최대 ${LIMITS.MAX_PLACE_LEN}자까지 입력할 수 있습니다.`,
      );
    }
    if (s.start !== undefined && !HHMM_RE.test(s.start)) {
      throw new ServiceError("BAD_INPUT", `시각 형식이 올바르지 않습니다(${s.start}). HH:MM 형식을 사용해 주세요.`);
    }
    if (s.date !== undefined && !isValidIsoDate(s.date)) {
      throw new ServiceError("BAD_INPUT", `날짜 형식이 올바르지 않습니다(${s.date}). YYYY-MM-DD 형식을 사용해 주세요.`);
    }
    if (
      s.stay_min !== undefined &&
      (!Number.isInteger(s.stay_min) || s.stay_min < 5 || s.stay_min > 720)
    ) {
      throw new ServiceError("BAD_INPUT", "체류 시간(stay_min)은 5~720 사이의 정수여야 합니다.");
    }
  }
}

function mergeMode(modes: Mode[]): Mode {
  if (modes.includes("snapshot")) return "snapshot";
  if (modes.includes("cache")) return "cache";
  return "live";
}

function computeDataAsOf(
  officials: (OfficialPlace | null)[],
  readSnapshotSavedAt: () => string | null,
): string {
  const fetchedDates: string[] = [];
  for (const o of officials) {
    if (o?.fetched_at) {
      const d = o.fetched_at.slice(0, 10);
      if (isValidIsoDate(d)) fetchedDates.push(d);
    }
  }
  if (fetchedDates.length > 0) {
    fetchedDates.sort();
    return fetchedDates[0];
  }
  const snapDate = readSnapshotSavedAt();
  if (snapDate) return snapDate;
  return new Date().toISOString().slice(0, 10);
}

export async function verify(req: VerifyRequest, deps: VerifyDeps = {}): Promise<VerifyResult> {
  if (!req || typeof req.date !== "string" || !isValidIsoDate(req.date)) {
    throw new ServiceError("BAD_INPUT", "날짜(date)는 YYYY-MM-DD 형식이어야 합니다.");
  }
  if (req.lang !== undefined && req.lang !== "ko" && req.lang !== "en") {
    throw new ServiceError("BAD_INPUT", "지원하지 않는 언어(lang)입니다.");
  }
  if (req.prefs !== undefined) {
    const { buffer, walking } = req.prefs;
    if (buffer !== undefined && !["tight", "normal", "relaxed"].includes(buffer)) {
      throw new ServiceError("BAD_INPUT", "지원하지 않는 buffer 설정입니다.");
    }
    if (walking !== undefined && !["more", "normal", "less"].includes(walking)) {
      throw new ServiceError("BAD_INPUT", "지원하지 않는 walking 설정입니다.");
    }
  }
  if (req.text !== undefined) {
    if (typeof req.text !== "string") {
      throw new ServiceError("BAD_INPUT", "일정 글(text) 형식이 올바르지 않습니다.");
    }
    if (req.text.length > LIMITS.MAX_TEXT) {
      throw new ServiceError(
        "TOO_LONG",
        `일정 글은 최대 ${LIMITS.MAX_TEXT}자까지 입력할 수 있습니다.`,
      );
    }
  }

  const lang: Lang = req.lang ?? "ko";
  const extractionWarnings: string[] = [];
  let stops: Stop[];

  // 1) stops가 없고 text가 있으면 extractStops를 부른다.
  if (req.stops === undefined) {
    if (req.text !== undefined && req.text.trim().length > 0) {
      if (!deps.extractStops) {
        throw new ServiceError("BAD_INPUT", "글 입력은 준비 중입니다. 장소 목록으로 보내 주세요.");
      }
      const extracted = await deps.extractStops(req.text);
      stops = extracted.stops;
      if (extracted.warnings?.length) extractionWarnings.push(...extracted.warnings);
    } else {
      throw new ServiceError("BAD_INPUT", "장소 목록(stops) 또는 일정 글(text)을 입력해 주세요.");
    }
  } else {
    stops = req.stops;
  }

  // 2) 제한 및 형식 검사
  validateStops(stops);

  const linkPlaceFn = deps.linkPlace ?? linkPlace;
  const getPlaceFn = deps.getPlace ?? getPlace;
  const loadAnswersFn = deps.loadAnswers ?? loadAnswers;
  const loadHolidaysFn = deps.loadHolidays ?? loadHolidays;
  const loadExceptionsFn = deps.loadExceptions ?? loadExceptions;
  const estimateTravelFn = deps.estimateTravel ?? estimateTravel;
  const verifyDayFn = deps.verifyDay ?? fallbackVerifyDay;
  const renderMessageFn = deps.renderMessage ?? fallbackRenderMessage;
  const logVerdictsFn = deps.logVerdicts ?? logVerdicts;
  const readSnapshotSavedAtFn = deps.readSnapshotSavedAt ?? defaultReadSnapshotSavedAt;

  // 3) stop마다 linkPlace
  const linkedList = await Promise.all(stops.map((s) => linkPlaceFn(s.place)));

  // 4) cid가 있으면 getPlace + loadAnswers에서 answer 찾기
  const answersByCid = new Map<string, Answer>();
  for (const a of loadAnswersFn()) {
    answersByCid.set(a.cid, a);
  }

  const fetchedList = await Promise.all(
    linkedList.map(async (linked): Promise<{ place: OfficialPlace; mode: Mode } | null> => {
      if (!linked.cid) return null;
      try {
        return await getPlaceFn(linked.cid);
      } catch {
        return null;
      }
    }),
  );

  const officials = fetchedList.map((f) => f?.place ?? null);
  const modes = fetchedList.filter((f): f is { place: OfficialPlace; mode: Mode } => f !== null).map((f) => f.mode);

  const items: DayItem[] = stops.map((stop, i) => {
    const linked = linkedList[i];
    const answer = linked.cid ? (answersByCid.get(linked.cid) ?? null) : null;
    return { stop, linked, answer, official: officials[i] };
  });

  // 5) 날짜별로 묶어 verifyDay 호출
  const groups = new Map<string, { origIdx: number; item: DayItem }[]>();
  const warnedDates = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const stopDate = items[i].stop.date;
    const itemDate = stopDate ?? req.date;
    if (stopDate && stopDate !== req.date && !warnedDates.has(stopDate)) {
      warnedDates.add(stopDate);
      extractionWarnings.push(`글의 날짜(${stopDate})로 판정했습니다`);
    }
    const list = groups.get(itemDate);
    if (list) list.push({ origIdx: i, item: items[i] });
    else groups.set(itemDate, [{ origIdx: i, item: items[i] }]);
  }

  const holidays = loadHolidaysFn();
  const exceptions = loadExceptionsFn();

  const engineSegments: EngineSegment[] = new Array(items.length);
  for (const [groupDate, entries] of groups.entries()) {
    const daySegs = verifyDayFn({
      date: groupDate,
      items: entries.map((e) => e.item),
      prefs: req.prefs,
      holidays,
      exceptions,
      travel: estimateTravelFn,
    });
    for (let j = 0; j < entries.length; j++) {
      const origIdx = entries[j].origIdx;
      engineSegments[origIdx] = { ...daySegs[j], idx: origIdx };
    }
  }

  const dataAsOf = computeDataAsOf(officials, readSnapshotSavedAtFn);
  const mode = mergeMode(modes);

  // 6) EngineSegment -> Segment (message 렌더링, params 제거)
  const segments: Segment[] = engineSegments.map((es) => {
    const { params, ...rest } = es;
    const message = renderMessageFn(rest.time.reason, params, lang);
    const source = rest.fact.source
      ? { ...rest.fact.source, as_of: rest.fact.source.as_of ?? dataAsOf }
      : {
          ...(rest.place.cid ? { cid: rest.place.cid } : {}),
          label: DEFAULT_SOURCE_LABEL,
          as_of: dataAsOf,
        };
    return {
      ...rest,
      fact: { ...rest.fact, source },
      message,
    };
  });

  // 7) VerifyResult 조립
  const summary = { ok: 0, tight: 0, conflict: 0, unknown: 0 };
  for (const seg of segments) {
    summary[seg.time.verdict]++;
  }

  const firstDate = stops[0].date ?? req.date;
  const firstConflict = segments.find((s) => s.time.verdict === "conflict");
  const result: VerifyResult = {
    date: firstDate,
    weekday: weekdayOf(firstDate),
    data_as_of: dataAsOf,
    mode,
    segments,
    summary,
    extraction_warnings: extractionWarnings,
    ...(firstConflict
      ? { next: renderMessageFn("next_fix", { idx: firstConflict.idx }, lang) }
      : {}),
    disclaimer: renderMessageFn("disclaimer", {}, lang),
  };

  // 8) 판정 로그 기록
  logVerdictsFn(result, req.client);

  return result;
}
