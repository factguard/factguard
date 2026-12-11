import fs from "node:fs";
import path from "node:path";
import { loadAnswers, loadExceptions, loadHolidays, loadPlaces } from "@/lib/data";
import { checkOpen, weekdayOf } from "@/lib/engine/checkOpen";
import { LIMITS } from "@/lib/engine/config";
import { verifyDay, type VerifyDayInput } from "@/lib/engine/verifyDay";
import { buildFixes, type FixPlan } from "@/lib/fix";
import {
  applyLicense,
  loadLicenseIndex,
  lookupLicense,
  normalizeName,
} from "@/lib/license";
import { linkPlace } from "@/lib/link";
import { getPlace, type Mode } from "@/lib/official/seoul";
import { logVerdicts } from "@/lib/store/log";
import { DISCLAIMER, renderMessage, type MessageCode } from "@/lib/text";
import { estimateTravel } from "@/lib/travel/estimate";
import type {
  Answer,
  ApiError,
  DayItem,
  EngineSegment,
  FixCandidate,
  IsOpenResult,
  Lang,
  LicenseHit,
  LicenseIndex,
  LicenseRow,
  Linked,
  OfficialPlace,
  PlaceEntry,
  Prefs,
  Segment,
  Source,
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
  // M3: 모든 stop에 date가 있으면 생략할 수 있다.
  date?: string;
  prefs?: Prefs;
  lang?: Lang;
  client: "web" | "mcp";
};

export type IsOpenRequest = {
  place: string;
  date: string;
  time?: string;
  lang?: Lang;
};

export type SuggestFixRequest = {
  stops: Stop[];
  date: string;
  segment_idx: number;
  prefs?: Prefs;
  lang?: Lang;
  client?: "web" | "mcp";
};

export type { VerifyDayInput };

export type VerifyDayFn = (input: VerifyDayInput) => EngineSegment[];

export type MessageKey = MessageCode | "disclaimer";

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
  loadPlaces?: typeof loadPlaces;
  loadAnswers?: typeof loadAnswers;
  loadHolidays?: typeof loadHolidays;
  loadExceptions?: typeof loadExceptions;
  estimateTravel?: TravelFn;
  verifyDay?: VerifyDayFn;
  renderMessage?: RenderMessageFn;
  extractStops?: ExtractStopsFn | null;
  logVerdicts?: typeof logVerdicts;
  readSnapshotSavedAt?: () => string | null;
  /** L2: 식품 인허가 색인. null이면 인허가 확인 전체를 건너뛴다(결과는 L2 전과 같다). */
  loadLicenseIndex?: () => LicenseIndex | null;
};

// ---------- L2 인허가 조회 연결 ----------
const LICENSE_LABEL = "서울 열린데이터광장 식품 인허가 정보";
const LICENSE_URL: Record<LicenseRow["kind"], string> = {
  general: "https://data.seoul.go.kr/dataList/OA-16094/S/1/datasetView.do",
  rest: "https://data.seoul.go.kr/dataList/OA-16095/S/1/datasetView.do",
  bakery: "https://data.seoul.go.kr/dataList/OA-16084/S/1/datasetView.do",
};

function licenseSource(hit: LicenseHit, index: LicenseIndex): Source {
  const kind = hit.row?.kind;
  return {
    label: LICENSE_LABEL,
    ...(kind ? { url: LICENSE_URL[kind] } : {}),
    as_of: index.data_date,
  };
}

// 동네·지명은 인허가로 보지 않는다. 같은 이름의 가게가 있어 "명동은 영업 중", "홍대는 지점을 특정하지 못함"처럼
// 잘못 나오기 때문이다(실제 색인에 "명동"이라는 가게가 있다). 빼면 L2 전처럼 '확인 필요'로 남는다.
//  - 정규화 이름이 2글자 이하(명동·홍대·강남·성수·북촌…)
//  - 지명 끝말(…동·역·구·로·길·거리·시장·공원·마을·광장·산·천)
//  - 끝말로 걸리지 않는 3글자 이상 동네 이름
//  - L1b: 호수·로데오·타워·강·섬·궁·백화점·터미널도 지명으로 본다(석촌호수 → "석촌호수집"으로 가던 문제)
const AREA_SUFFIX = /(동|역|구|로|길|거리|시장|공원|마을|광장|산|천|호수|로데오|타워|강|섬|궁|백화점|터미널)$/;
const AREA_NAMES = new Set([
  "이태원",
  "압구정",
  "해방촌",
  "경리단",
  "여의도",
  "광화문",
  "동대문",
  "남대문",
  "더현대서울",
  "명동",
  "성수동",
  "연남동",
  "홍대",
  "송리단길",
  // 영문 지역명(정규화: 소문자, 공백·하이픈 제거). "Myeong-dong" → myeongdong
  "myeongdong",
  "hongdae",
  "hongik",
  "seongsu",
  "itaewon",
  "gangnam",
  "yeouido",
  "cheonggyecheon",
  "seochon",
  "ikseondong",
  "apgujeong",
  "euljiro",
  "haebangchon",
  "gyeongnidan",
  "gyeongnidangil",
  "dongdaemun",
  "namdaemun",
  "gwanghwamun",
  "mangwon",
  "yeonnam",
  "hannam",
  "sinsa",
  "jamsil",
  "thehyundaiseoul",
  "songridangil",
  "yongridangil",
]);
// 영문 이름 끝의 -dong(동)·-gil(길)·street. 한글이 없는 이름에만 쓴다.
const EN_AREA_SUFFIX = /^[a-z0-9]+(dong|gil|street)$/;
// L1b: 업종 일반명. 정규화 이름이 이 말로 시작하면 인허가를 보지 않는다("코리안바베큐" 같은 이름의 가게가 여럿 있다).
const GENERIC_NAMES = ["코리안바베큐", "찜질방", "노래방", "코인노래방", "포차", "브런치"];

function looksLikeArea(query: string): boolean {
  const q = normalizeName(query);
  return q.length <= 2 || AREA_SUFFIX.test(q) || AREA_NAMES.has(q) || EN_AREA_SUFFIX.test(q);
}

// 「궁」「타워」로 끝나는 이름은 명소다. 인허가 조회에서는 빼되(looksLikeArea), 못 찾았다고 거리·지역으로 안내하지 않는다.
const LANDMARK_SUFFIX = /(궁|타워)$/;

/** 거리·지역(street)으로 판정할 이름: 지역 이름 목록에 있거나, 지역 모양이면서 명소 접미사로 끝나지 않는 이름. */
function looksLikeStreet(query: string): boolean {
  const q = normalizeName(query);
  return AREA_NAMES.has(q) || (looksLikeArea(query) && !LANDMARK_SUFFIX.test(q));
}

function looksGeneric(query: string): boolean {
  const q = normalizeName(query);
  return GENERIC_NAMES.some((g) => q.startsWith(g));
}

/**
 * M1c: 못 찾았고(match none) 이름이 두 단어 이상이면 첫 단어를 뺀 이름으로 한 번 더 찾는다
 * ("잠실 롯데월드타워" → "롯데월드타워"). 찾으면 query는 원래 이름으로 둔다.
 */
async function linkWithRetry(linkFn: typeof linkPlace, query: string): Promise<Linked> {
  const first = await linkFn(query);
  if (first.match !== "none") return first;
  const words = query.trim().split(/\s+/);
  if (words.length < 2) return first;
  const second = await linkFn(words.slice(1).join(" "));
  return second.match === "none" ? first : { ...second, query };
}

/** 공식 데이터에 없는(match none) 지명은 거리·지역으로 판정한다(not_linked 대신 street 이유). */
function asStreetIfArea(linked: Linked, query: string): Linked {
  if (linked.match !== "none" || linked.group || !looksLikeStreet(query)) return linked;
  return { ...linked, group: "street" };
}

/**
 * 검색으로 찾았지만 공식 상세를 받지 못한 지명도 거리·지역으로 본다(not_linked 대신 street).
 * 예: 영어 검색의 Hongdae·Itaewon은 KOP cid로 바뀌지만 상세가 없어 판정할 자료가 없다.
 */
function asStreetIfNoOfficial(linked: Linked, official: OfficialPlace | null, query: string): Linked {
  if (linked.match !== "search" || official || linked.group || !looksLikeStreet(query)) return linked;
  return { ...linked, group: "street" };
}

/** 인허가를 볼 구간: 공식 데이터에 없는 곳, 또는 서울관광 MCP의 식당 분류로 찾은 곳. 동네·지명·업종 일반명은 뺀다. */
function licenseTarget(linked: Linked, query: string): boolean {
  if (looksLikeArea(query) || looksGeneric(query)) return false;
  return (
    linked.match === "none" ||
    (linked.match === "search" && linked.category === "restaurant")
  );
}

function guOfAddress(address: string | undefined): string | undefined {
  return address?.match(/서울특별시\s+(\S+구)(?:\s|$)/)?.[1];
}

/** 연결된 장소들의 구(PlaceEntry.gu → Linked.gu → 공식 주소). 같은 이름 여러 곳 중 하나를 고르는 데 쓴다. */
function buildGuHints(
  linkedList: Linked[],
  officials: (OfficialPlace | null)[],
  places: PlaceEntry[],
): string[] {
  const byKey = new Map(places.map((p) => [p.key, p]));
  const hints = new Set<string>();
  linkedList.forEach((l, i) => {
    if (l.match === "none") return;
    const gu =
      (l.key ? byKey.get(l.key)?.gu : undefined) ??
      l.gu ??
      guOfAddress(officials[i]?.address ?? undefined);
    if (gu) hints.add(gu);
  });
  return [...hints];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_SOURCE_LABEL = "서울관광재단 서울관광 MCP";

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

// 판정 문장은 P3(lib/text)의 템플릿으로만 만든다. disclaimer는 고정 문구 DISCLAIMER.
function p3RenderMessage(
  key: MessageKey,
  params: Record<string, string | number>,
  lang: Lang,
): string {
  return key === "disclaimer" ? DISCLAIMER[lang] : renderMessage(key, params, lang);
}

// 영어 문장에서만: 영어(라틴 문자)로 쓴 장소가 공식 한국어 이름과 다르면 {place}를 "query (name_ko)"로 넘긴다
// (예: "Gyeongbokgung Palace (경복궁) is closed on Tuesdays."). ko는 손대지 않는다(조사 계산 그대로).
// params.place가 없는 문장(장소 이름을 안 쓰는 문장)은 그대로 둔다.
function bilingualParams(
  params: Record<string, string | number>,
  query: string,
  nameKo: string | undefined,
  lang: Lang,
): Record<string, string | number> {
  if (lang !== "en" || params.place === undefined || !nameKo) return params;
  if (query === nameKo || !/[A-Za-z]/.test(query)) return params;
  return { ...params, place: `${query} (${nameKo})` };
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

function validateStops(stops: Stop[], defaultDate: string | undefined): void {
  if (!Array.isArray(stops) || stops.length === 0) {
    throw new ServiceError("BAD_INPUT", "장소 목록(stops)은 최소 1개 이상이어야 합니다.");
  }
  if (stops.length > LIMITS.MAX_STOPS) {
    throw new ServiceError(
      "TOO_LONG",
      `장소는 최대 ${LIMITS.MAX_STOPS}개까지 확인할 수 있습니다.`,
    );
  }
  const perDay = new Map<string, number>();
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
      (!Number.isInteger(s.stay_min) || s.stay_min < LIMITS.STAY_MIN || s.stay_min > LIMITS.STAY_MAX)
    ) {
      throw new ServiceError(
        "BAD_INPUT",
        `체류 시간(stay_min)은 ${LIMITS.STAY_MIN}~${LIMITS.STAY_MAX} 사이의 정수여야 합니다.`,
      );
    }
    const day = s.date ?? defaultDate ?? "";
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  for (const count of perDay.values()) {
    if (count > LIMITS.MAX_STOPS_PER_DAY) {
      throw new ServiceError(
        "TOO_LONG",
        `하루에 ${LIMITS.MAX_STOPS_PER_DAY}곳까지 확인할 수 있습니다.`,
      );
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
  if (!req || (req.date !== undefined && (typeof req.date !== "string" || !isValidIsoDate(req.date)))) {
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
  validateStops(stops, req.date);
  // M3: date가 없으면 모든 장소에 날짜가 있어야 한다. 판정 기준일은 가장 이른 날짜.
  if (req.date === undefined && stops.some((s) => !s.date)) {
    throw new ServiceError("BAD_INPUT", "날짜(date)를 입력해 주세요. 장소마다 날짜가 있으면 생략할 수 있습니다.");
  }
  const stopDates = [...new Set(stops.map((s) => s.date).filter((d): d is string => !!d))].sort();
  const baseDate = req.date ?? stopDates[0];

  const linkPlaceFn = deps.linkPlace ?? linkPlace;
  const getPlaceFn = deps.getPlace ?? getPlace;
  const loadAnswersFn = deps.loadAnswers ?? loadAnswers;
  const loadHolidaysFn = deps.loadHolidays ?? loadHolidays;
  const loadExceptionsFn = deps.loadExceptions ?? loadExceptions;
  const estimateTravelFn = deps.estimateTravel ?? estimateTravel;
  const verifyDayFn = deps.verifyDay ?? verifyDay;
  const renderMessageFn = deps.renderMessage ?? p3RenderMessage;
  const logVerdictsFn = deps.logVerdicts ?? logVerdicts;
  const readSnapshotSavedAtFn = deps.readSnapshotSavedAt ?? defaultReadSnapshotSavedAt;

  // 3) stop마다 linkPlace
  const linkedList = (await Promise.all(stops.map((s) => linkWithRetry(linkPlaceFn, s.place)))).map((l, i) =>
    asStreetIfArea(l, stops[i].place),
  );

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
  officials.forEach((o, i) => {
    linkedList[i] = asStreetIfNoOfficial(linkedList[i], o, stops[i].place);
  });
  const modes = fetchedList.filter((f): f is { place: OfficialPlace; mode: Mode } => f !== null).map((f) => f.mode);

  // 4-1) L2: 공식 데이터에 없는 곳·서울관광 MCP 식당은 인허가 색인을 본다. 색인이 없으면 건너뛴다.
  const licenseIndex = (deps.loadLicenseIndex ?? loadLicenseIndex)();
  const hits: (LicenseHit | null)[] = stops.map(() => null);
  if (licenseIndex) {
    const guHints = buildGuHints(
      linkedList,
      officials,
      (deps.loadPlaces ?? loadPlaces)(),
    );
    for (let i = 0; i < stops.length; i++) {
      const linked = linkedList[i];
      if (!licenseTarget(linked, stops[i].place)) continue;
      const hit = lookupLicense(stops[i].place, licenseIndex, guHints);
      hits[i] = hit;
      // 지점이 정해지고 좌표가 있으면 그 자리로 연결한다(다음 구간의 이동시간 계산이 이어진다).
      const row = hit.row;
      if (
        linked.match === "none" &&
        row &&
        typeof row.lat === "number" &&
        typeof row.lng === "number"
      ) {
        linkedList[i] = {
          query: linked.query,
          match: "license",
          name_ko: row.name,
          lat: row.lat,
          lng: row.lng,
          gu: row.gu,
        };
      }
    }
  }

  const items: DayItem[] = stops.map((stop, i) => {
    const linked = linkedList[i];
    const answer = linked.cid ? (answersByCid.get(linked.cid) ?? null) : null;
    return { stop, linked, answer, official: officials[i] };
  });

  // 5) 날짜별로 묶어 verifyDay 호출
  // M3: 글의 날짜가 여럿이면 한 줄로 알린다(9일이면 9줄이 되지 않게). 하나면 화면 날짜와 다를 때만.
  if (stopDates.length >= 2) {
    const first = stopDates[0];
    const last = stopDates[stopDates.length - 1];
    const lastLabel = last.slice(0, 4) === first.slice(0, 4) ? last.slice(5) : last;
    extractionWarnings.push(`글의 날짜 ${stopDates.length}개(${first}~${lastLabel})로 나눠 판정했습니다`);
  } else if (stopDates.length === 1 && req.date !== undefined && stopDates[0] !== req.date) {
    extractionWarnings.push(`글의 날짜(${stopDates[0]})로 판정했습니다`);
  }
  const groups = new Map<string, { origIdx: number; item: DayItem }[]>();
  for (let i = 0; i < items.length; i++) {
    const itemDate = items[i].stop.date ?? baseDate;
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

  // 5-1) L2: 인허가 결과를 판정에 반영한다. 인허가로 판정이 바뀐 구간은 출처도 인허가 데이터로 바꾼다.
  if (licenseIndex) {
    for (let i = 0; i < engineSegments.length; i++) {
      const hit = hits[i];
      if (!hit) continue;
      const before = engineSegments[i];
      const after = applyLicense(before, hit, linkedList[i].category);
      if (after.time.reason !== before.time.reason) {
        after.fact = {
          ...after.fact,
          source: licenseSource(hit, licenseIndex),
        };
      }
      engineSegments[i] = after;
    }
  }

  const dataAsOf = computeDataAsOf(officials, readSnapshotSavedAtFn);
  const mode = mergeMode(modes);

  // 6) EngineSegment -> Segment (message 렌더링, params 제거)
  const segments: Segment[] = engineSegments.map((es) => {
    const { params, ...rest } = es;
    const message = renderMessageFn(
      rest.time.reason,
      bilingualParams(params, rest.place.query, rest.place.name_ko, lang),
      lang,
    );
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

  // M3: 가장 이른 판정 날짜(장소 순서와 무관)
  const firstDate = [...groups.keys()].sort()[0];
  // 고치기 안내는 고칠 수 있는 충돌(fix_hint)만. 인허가 폐업(license_closed)은 대상이 아니다.
  const firstConflict = segments.find(
    (s) => s.time.verdict === "conflict" && s.fix_hint,
  );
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

export async function isOpenByName(
  req: IsOpenRequest,
  deps: VerifyDeps = {},
): Promise<IsOpenResult> {
  if (!req || typeof req.place !== "string" || req.place.trim().length === 0) {
    throw new ServiceError("BAD_INPUT", "장소 이름(place)을 입력해 주세요.");
  }
  if (req.place.length > LIMITS.MAX_PLACE_LEN) {
    throw new ServiceError(
      "TOO_LONG",
      `장소 이름은 최대 ${LIMITS.MAX_PLACE_LEN}자까지 입력할 수 있습니다.`,
    );
  }
  if (typeof req.date !== "string" || !isValidIsoDate(req.date)) {
    throw new ServiceError("BAD_INPUT", "날짜(date)는 YYYY-MM-DD 형식이어야 합니다.");
  }
  if (req.time !== undefined && !HHMM_RE.test(req.time)) {
    throw new ServiceError("BAD_INPUT", `시각 형식이 올바르지 않습니다(${req.time}). HH:MM 형식을 사용해 주세요.`);
  }
  if (req.lang !== undefined && req.lang !== "ko" && req.lang !== "en") {
    throw new ServiceError("BAD_INPUT", "지원하지 않는 언어(lang)입니다.");
  }

  const lang: Lang = req.lang ?? "ko";
  const linkPlaceFn = deps.linkPlace ?? linkPlace;
  const getPlaceFn = deps.getPlace ?? getPlace;
  const loadAnswersFn = deps.loadAnswers ?? loadAnswers;
  const loadHolidaysFn = deps.loadHolidays ?? loadHolidays;
  const loadExceptionsFn = deps.loadExceptions ?? loadExceptions;
  const renderMessageFn = deps.renderMessage ?? p3RenderMessage;
  const readSnapshotSavedAtFn = deps.readSnapshotSavedAt ?? defaultReadSnapshotSavedAt;

  let linked = asStreetIfArea(await linkWithRetry(linkPlaceFn, req.place), req.place);
  let official: OfficialPlace | null = null;
  if (linked.cid) {
    try {
      const fetched = await getPlaceFn(linked.cid);
      official = fetched.place;
    } catch {
      official = null;
    }
  }
  linked = asStreetIfNoOfficial(linked, official, req.place);
  const answer = linked.cid
    ? (loadAnswersFn().find((a) => a.cid === linked.cid) ?? null)
    : null;

  const checked = checkOpen({
    answer,
    official,
    group: linked.group,
    date: req.date,
    arrive: req.time ?? null,
    stay_min: 0,
    holidays: loadHolidaysFn(),
    exceptions: loadExceptionsFn(),
  });

  // L2: 공식 데이터에 없는 곳·서울관광 MCP 식당은 인허가를 본다. 판정이 바뀌면 인허가 기준으로 답한다.
  const licenseIndex = (deps.loadLicenseIndex ?? loadLicenseIndex)();
  if (licenseIndex && licenseTarget(linked, req.place)) {
    const hit = lookupLicense(req.place, licenseIndex, []);
    const seg: EngineSegment = {
      idx: 0,
      place: { query: req.place, match: linked.match },
      date: req.date,
      weekday: weekdayOf(req.date),
      stay_min: 0,
      stay_src: "default",
      fact: { verdict: checked.fact },
      time: { verdict: checked.verdict, reason: checked.reason },
      fix_hint: false,
      params: checked.params,
    };
    const out = applyLicense(seg, hit, linked.category);
    if (out.time.reason !== checked.reason) {
      return {
        open: out.time.verdict === "conflict" ? false : null,
        reason: out.time.reason,
        message: renderMessageFn(
          out.time.reason,
          bilingualParams(out.params, req.place, String(out.params.place ?? ""), lang),
          lang,
        ),
        source: licenseSource(hit, licenseIndex),
      };
    }
  }

  const open: boolean | null =
    checked.verdict === "ok" || checked.verdict === "tight"
      ? true
      : checked.verdict === "conflict"
        ? false
        : null;

  const message = renderMessageFn(
    checked.reason,
    bilingualParams(checked.params, req.place, answer?.name_ko ?? official?.name_ko, lang),
    lang,
  );
  const cid = linked.cid ?? answer?.cid ?? official?.cid;
  const url = answer?.source_url ?? official?.homepage;
  const asOf =
    official?.fetched_at?.slice(0, 10) ??
    answer?.verified_at ??
    readSnapshotSavedAtFn() ??
    new Date().toISOString().slice(0, 10);

  const source: Source = {
    label: DEFAULT_SOURCE_LABEL + (answer?.verified_at ? ` · 정답표 확인 ${answer.verified_at}` : ""),
    ...(cid ? { cid } : {}),
    ...(url ? { url } : {}),
    as_of: asOf,
  };

  return {
    open,
    reason: checked.reason,
    message,
    ...(checked.hours_today ? { hours_today: checked.hours_today } : {}),
    source,
  };
}

function changedSegmentRank(recheck: VerifyResult, segmentIdx: number): number {
  const verdict = recheck.segments[segmentIdx]?.time.verdict;
  if (verdict === "ok") return 0;
  if (verdict === "tight") return 1;
  return 2;
}

const SHORT_WEEKDAY: Record<Lang, Record<Weekday, string>> = {
  ko: { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" },
  en: { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" },
};
const EN_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "1월 19일(화)" / "Jan 19 (Tue)". 요일은 UTC로만 계산한다. */
function shortDate(date: string, lang: Lang): string {
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const wd = SHORT_WEEKDAY[lang][weekdayOf(date)];
  return lang === "ko" ? `${m}월 ${d}일(${wd})` : `${EN_MONTH[m - 1]} ${d} (${wd})`;
}

/**
 * fromDate: 여러 날 일정에서 옮기는 날(그날). 주면 "1월 19일(화) → 1월 20일(수)"처럼 그날 기준으로 쓴다.
 * 없으면(하루 일정) 지금까지와 같다.
 */
function buildFixWhy(
  plan: FixPlan,
  lang: Lang,
  renderMessageFn: RenderMessageFn,
  fromDate?: string,
): string {
  if (plan.strategy === "swap_day") {
    if (fromDate) {
      return renderMessageFn(
        "fix_swap_day_multi",
        { from: shortDate(fromDate, lang), to: shortDate(plan.date, lang) },
        lang,
      );
    }
    return renderMessageFn(
      "fix_swap_day",
      { date: plan.date, weekday: weekdayOf(plan.date) },
      lang,
    );
  }
  const params: Record<string, string | number> = {};
  if (plan.changed.from) params.from = plan.changed.from;
  if (plan.changed.to) params.to = plan.changed.to;
  if (plan.changed.dist_km !== undefined) params.dist = plan.changed.dist_km;
  return renderMessageFn("fix_replace_place", params, lang);
}

// message는 후보를 만들지 않은 이유(대상 구간이 충돌이 아님). 충돌이면 없다(지금 응답 그대로).
export type SuggestFixResult = { candidates: FixCandidate[]; message?: string };

export async function suggestFix(
  req: SuggestFixRequest,
  deps: VerifyDeps = {},
): Promise<SuggestFixResult> {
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

  validateStops(req.stops, req.date);

  if (
    !Number.isInteger(req.segment_idx) ||
    req.segment_idx < 0 ||
    req.segment_idx >= req.stops.length
  ) {
    throw new ServiceError(
      "BAD_INPUT",
      `segment_idx는 0~${req.stops.length - 1} 사이의 정수여야 합니다.`,
    );
  }

  const lang: Lang = req.lang ?? "ko";
  const client = req.client ?? "web";
  const linkPlaceFn = deps.linkPlace ?? linkPlace;
  const baseGetPlaceFn = deps.getPlace ?? getPlace;
  const loadPlacesFn = deps.loadPlaces ?? loadPlaces;
  const loadAnswersFn = deps.loadAnswers ?? loadAnswers;
  const renderMessageFn = deps.renderMessage ?? p3RenderMessage;

  // 같은 suggestFix 요청 안에서 동일 cid 조회를 캐시해 외부 호출이 늘지 않게 한다.
  const reqPlaceCache = new Map<string, Promise<{ place: OfficialPlace; mode: Mode }>>();
  const cachedGetPlace: typeof getPlace = (cid) => {
    let pending = reqPlaceCache.get(cid);
    if (!pending) {
      pending = baseGetPlaceFn(cid);
      reqPlaceCache.set(cid, pending);
    }
    return pending;
  };

  // M5: 고치기는 충돌 구간의 "그날"만 기준으로 한다. stop.date가 없으면 req.date로 본다.
  const dateOf = (s: Stop) => s.date ?? req.date;
  const dayDate = dateOf(req.stops[req.segment_idx]);
  const dayIdx = req.stops.flatMap((s, i) => (dateOf(s) === dayDate ? [i] : []));
  const localIdx = dayIdx.indexOf(req.segment_idx);
  const dayStops = dayIdx.map((i) => req.stops[i]);
  const otherDates = [...new Set(req.stops.map(dateOf).filter((d) => d !== dayDate))];
  // 여러 날이거나 그날 stop에 날짜가 적혀 있으면 계획의 stops에 날짜를 실제로 넣는다
  // (verify는 stop.date ?? req.date를 쓰므로 plan.date만 바꾸면 날짜가 바뀌지 않는다).
  // 날짜가 없는 하루 일정은 지금까지와 같다.
  const multiDay = otherDates.length > 0;
  const writeDates = multiDay || dayStops.some((s) => s.date !== undefined);

  const places = loadPlacesFn();
  const answers = loadAnswersFn();

  const recheckDeps: VerifyDeps = {
    ...deps,
    linkPlace: linkPlaceFn,
    getPlace: cachedGetPlace,
    loadPlaces: loadPlacesFn,
    loadAnswers: () => answers,
    renderMessage: renderMessageFn,
    logVerdicts: () => {},
  };

  // 대상 구간이 실제로 충돌일 때만 고친다. 그날 stops를 먼저 판정해 보고, 충돌이 아니면 후보를 만들지 않는다.
  const current = await verify(
    { stops: dayStops, date: dayDate, prefs: req.prefs, lang, client },
    recheckDeps,
  );
  const target = current.segments.find((s) => s.idx === localIdx);
  if (target?.time.verdict !== "conflict") {
    return { candidates: [], message: renderMessageFn("fix_not_needed", {}, lang) };
  }

  const linked = await Promise.all(dayStops.map((s) => linkWithRetry(linkPlaceFn, s.place)));

  const plans = buildFixes({
    stops: dayStops,
    date: dayDate,
    segment_idx: localIdx,
    linked,
    places,
    answers,
    excludeDates: otherDates,
  }).map((plan): FixPlan =>
    writeDates ? { ...plan, stops: plan.stops.map((s) => ({ ...s, date: plan.date })) } : plan,
  );

  const evaluated: { plan: FixPlan; recheck: VerifyResult; order: number }[] = [];
  for (let i = 0; i < plans.length; i++) {
    const plan = plans[i];
    const recheck = await verify(
      {
        stops: plan.stops,
        date: plan.date,
        prefs: req.prefs,
        lang,
        client,
      },
      recheckDeps,
    );
    if (recheck.summary.conflict === 0) {
      evaluated.push({ plan, recheck, order: i });
    }
  }

  const candidates: FixCandidate[] = [];
  const strategies: FixPlan["strategy"][] = ["swap_day", "replace_place"];
  for (const strategy of strategies) {
    const group = evaluated
      .filter((e) => e.plan.strategy === strategy)
      .sort((a, b) => {
        const rankDiff =
          changedSegmentRank(a.recheck, localIdx) -
          changedSegmentRank(b.recheck, localIdx);
        return rankDiff !== 0 ? rankDiff : a.order - b.order;
      });
    const best = group[0];
    if (!best) continue;
    // 응답 stops: 전체 일정에서 그날 구간만 계획으로 바꾼 목록(원래 순서). recheck는 그날 결과.
    const stops = multiDay ? req.stops.map((s) => ({ ...s })) : best.plan.stops;
    if (multiDay) dayIdx.forEach((orig, j) => (stops[orig] = best.plan.stops[j]));
    candidates.push({
      strategy: best.plan.strategy,
      why: buildFixWhy(best.plan, lang, renderMessageFn, multiDay ? dayDate : undefined),
      date: best.plan.date,
      stops,
      recheck: best.recheck,
    });
  }

  return { candidates };
}
