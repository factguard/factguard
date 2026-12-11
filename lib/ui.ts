// 판정 → 화면 표시 변환표. 판정을 계산하지 않고, 받은 값을 글자·색으로만 바꾼다.
import type {
  Exception,
  FixCandidate,
  Lang,
  PlaceEntry,
  Prefs,
  Segment,
  Stop,
  TimeVerdict,
  VerifyResult,
  Weekday,
} from "@/lib/types";
import {
  BUFFER_MIN,
  LATE_CONFLICT_MIN,
  WALK_LIMIT_KM,
} from "@/lib/engine/config";

export type VerdictUi = {
  label: string;
  dot: string; // 색 점
  text: string; // 판정 글자 색
  row: string; // 줄 왼쪽 띠와 배경
};

// Tailwind가 찾을 수 있도록 클래스 이름은 문자열 그대로 적는다(조립하지 않는다).
export const VERDICT_UI: Record<TimeVerdict, VerdictUi> = {
  ok: {
    label: "가능",
    dot: "bg-green-600",
    text: "text-green-800",
    row: "border-green-600 bg-green-50",
  },
  tight: {
    label: "빠듯함",
    dot: "bg-yellow-400",
    text: "text-yellow-800",
    row: "border-yellow-400 bg-yellow-50",
  },
  conflict: {
    label: "충돌",
    dot: "bg-red-600",
    text: "text-red-800",
    row: "border-red-600 bg-red-50",
  },
  unknown: {
    label: "확인 필요",
    dot: "bg-zinc-400",
    text: "text-zinc-700",
    row: "border-zinc-400 bg-zinc-50",
  },
};

// 요약 줄에 보이는 순서
export const VERDICT_ORDER: TimeVerdict[] = [
  "ok",
  "tight",
  "conflict",
  "unknown",
];

// 화면용 표시 종류. 판정(time.verdict)은 그대로 두고, 거리·지역(unknown + street)만 "확인 필요"와 따로 보인다.
// 사용자가 확인할 것이 없는 곳이라 "확인 필요"로 세지 않는다. API의 summary는 바꾸지 않는다.
export type DisplayKind = TimeVerdict | "area";

export const AREA_UI: VerdictUi = {
  label: "거리·지역",
  dot: "bg-zinc-300",
  text: "text-zinc-500",
  row: "border-dashed border-zinc-300 bg-white",
};

export const DISPLAY_UI: Record<DisplayKind, VerdictUi> = { ...VERDICT_UI, area: AREA_UI };

export function displayKind(seg: Pick<Segment, "time">): DisplayKind {
  return seg.time.verdict === "unknown" && seg.time.reason === "street" ? "area" : seg.time.verdict;
}

export type SummaryItem = { kind: DisplayKind; count: number };

/**
 * 요약 줄: 구간을 다시 세어 "확인 필요"에서 거리·지역을 빼고, 1개 이상이면 맨 뒤에 "거리·지역 N"을 붙인다.
 * 합계는 API summary 합계와 같다(나누기만 한다).
 */
export function summaryItems(segments: Pick<Segment, "time">[]): SummaryItem[] {
  const counts: Record<DisplayKind, number> = { ok: 0, tight: 0, conflict: 0, unknown: 0, area: 0 };
  for (const seg of segments) counts[displayKind(seg)]++;
  const items: SummaryItem[] = VERDICT_ORDER.map((kind) => ({ kind, count: counts[kind] }));
  if (counts.area > 0) items.push({ kind: "area", count: counts.area });
  return items;
}

export const WEEKDAY_KO: Record<Weekday, string> = {
  mon: "월요일",
  tue: "화요일",
  wed: "수요일",
  thu: "목요일",
  fri: "금요일",
  sat: "토요일",
  sun: "일요일",
};

const TRAVEL_MODE_KO = { walk: "걷기", transit: "대중교통" } as const;

// 시각: 계획 시각이 있으면 그대로, 없으면 도착 예상 시각.
// 글에서 읽은 날짜가 결과 날짜(baseDate)와 다르면 앞에 "12/16 "을 붙인다.
export function segmentTime(seg: Segment, baseDate?: string): string {
  const day =
    baseDate && seg.date !== baseDate
      ? `${Number(seg.date.slice(5, 7))}/${Number(seg.date.slice(8, 10))} `
      : "";
  if (seg.planned_start) return day + seg.planned_start;
  if (seg.arrive_est) return `${day}${seg.arrive_est} 도착 예상`;
  return day + "시각 없음";
}

// 영어(라틴 문자)로 쓴 장소가 공식 장소에 연결되면 "경복궁 · Gyeongbokgung Palace"처럼 함께 보인다.
export function segmentName(seg: Segment): string {
  const { name_ko, query } = seg.place;
  if (name_ko && query !== name_ko && /[A-Za-z]/.test(query)) return `${name_ko} · ${query}`;
  return name_ko ?? query;
}

// M7: 체류를 비워 다음 일정 시각까지로 계산했으면(notes stay_from_gap) "(다음 일정까지)".
export function stayText(seg: Segment): string {
  const how = seg.notes?.includes("stay_from_gap")
    ? " (다음 일정까지)"
    : seg.stay_src === "default"
      ? " (기본)"
      : "";
  return `체류 ${seg.stay_min}분` + how;
}

// 앞 구간에서 이동. 첫 구간처럼 정보가 없으면 null.
export function travelText(seg: Segment): string | null {
  const t = seg.travel_from_prev;
  if (!t) return null;
  if (t.min === null) return "이동 시간 모름";
  const mode = t.mode ? ` ${TRAVEL_MODE_KO[t.mode]}` : "";
  return `이동 ${t.min}분${mode} (추정)`;
}

// cache·snapshot이면 실시간 조회가 아니라는 표시를 붙인다.
export function modeNote(mode: VerifyResult["mode"]): string | null {
  return mode === "live" ? null : "저장된 공식 데이터 기준";
}

// ---------- M4 날짜별 묶기 ----------

const WD_SHORT_KO = ["일", "월", "화", "수", "목", "금", "토"];
const WD_SHORT_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** 날짜 묶음 머리글: "1월 13일 (수)", lang en이면 "Wed, Jan 13". 요일은 UTC로 계산(서버 시간대 영향 없음). */
export function dayHeader(date: string, lang: Lang = "ko"): string {
  const d = new Date(date + "T00:00:00Z");
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const wd = d.getUTCDay();
  return lang === "en"
    ? `${WD_SHORT_EN[wd]}, ${MONTH_EN[m]} ${day}`
    : `${m + 1}월 ${day}일 (${WD_SHORT_KO[wd]})`;
}

export type DayGroup = {
  date: string;
  segments: Segment[];
  summary: Record<TimeVerdict, number>;
};

/** 구간을 날짜로 묶는다. 묶음은 날짜순, 묶음 안은 원래 순서. 개수는 받은 판정을 셀 뿐이다. */
export function groupByDate(result: VerifyResult): DayGroup[] {
  const byDate = new Map<string, Segment[]>();
  for (const seg of result.segments) {
    const list = byDate.get(seg.date);
    if (list) list.push(seg);
    else byDate.set(seg.date, [seg]);
  }
  return [...byDate.keys()].sort().map((date) => {
    const segments = byDate.get(date)!;
    const summary = { ok: 0, tight: 0, conflict: 0, unknown: 0 };
    for (const seg of segments) summary[seg.time.verdict]++;
    return { date, segments, summary };
  });
}

/** 맨 위 요약의 날짜: 하루면 "2026-12-14 (월요일)", 여러 날이면 "2027-01-12~01-14 · 3일 일정". */
export function summaryDateText(result: VerifyResult): string {
  const dates = groupByDate(result).map((g) => g.date);
  if (dates.length <= 1)
    return `${result.date} (${WEEKDAY_KO[result.weekday]})`;
  const first = dates[0];
  const last = dates[dates.length - 1];
  const end = last.slice(0, 4) === first.slice(0, 4) ? last.slice(5) : last;
  return `${first}~${end} · ${dates.length}일 일정`;
}

export const DATE_IGNORED_HINT = "글에 날짜가 있으면 날짜 칸은 무시됩니다";
export const LONG_WAIT_TEXT = "긴 일정은 10~20초 걸릴 수 있어요";

// 이 글자 수 이상인 글은 GPT가 오래 걸린다(2일치 852자에 약 12초, M1 실측).
const LONG_TEXT_CHARS = 400;

/** 글로 보내는 긴 일정이면 불러오는 중에 대기 안내를 띄운다. 장소 목록(예시)은 빠르다. */
export function isLongText(body: {
  text?: string;
  stops?: Stop[];
  date?: string;
}): boolean {
  return !body.stops && (body.text?.length ?? 0) >= LONG_TEXT_CHARS;
}

// ---------- P4 근거·경고 ----------

export const SOURCE_LINE =
  "자료: 서울관광재단 서울관광 MCP(비짓서울 데이터) · 공휴일: 한국천문연구원 특일 정보 · 이동시간은 추정값";

// notes 코드 → 한국어 문장. 여기에 없는 코드는 화면에 보이지 않는다.
const NOTE_KO: Record<string, string> = {
  travel_unknown: "앞 구간 이동시간을 몰라 계획 시각으로 판정",
  stale_official: "서울관광 공식 정보가 90일 넘게 수정되지 않았습니다",
  tight_slack: "이동 뒤 여유가 기준보다 적습니다",
  license_open: "서울시 식품 인허가 데이터상 영업 중",
  license_closed: "서울시 식품 인허가 데이터에 폐업으로 등록되어 있습니다",
  stay_from_gap: "다음 일정 시각까지 머무는 것으로 계산했습니다",
  order_reversed: "앞 일정보다 이른 시각이라 순서가 뒤바뀌었습니다",
  overlap: "앞 일정이 끝나기 전에 시작해 시간이 겹칩니다",
};

export function noteText(code: string): string | null {
  return NOTE_KO[code] ?? null;
}

// 서버가 준 주소라도 http(s)만 링크로 쓴다(javascript: 등 차단).
export function safeUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export function evidenceTitle(seg: Segment): string {
  return seg.time.verdict === "ok" ? "공식 근거로 확인됨" : "판정 근거";
}

function contentId(seg: Segment): string | undefined {
  return seg.fact.source?.cid ?? seg.place.cid;
}

// 접힌 상태에서도 보이는 근거 한 줄: 공식 값 · 콘텐츠 번호 · 기준일
export function evidenceSummary(seg: Segment): string | null {
  const parts = [
    seg.fact.official,
    contentId(seg),
    seg.fact.source?.as_of,
  ].filter((v): v is string => Boolean(v));
  return parts.length ? parts.join(" · ") : null;
}

export type EvidenceItem = { label: string; value: string; href?: string };

// 펼쳤을 때의 근거 표. 값이 있는 것만 이 순서로 보여 준다.
export function evidenceItems(seg: Segment): EvidenceItem[] {
  const src = seg.fact.source;
  const href = safeUrl(src?.url);
  const items: (EvidenceItem | null)[] = [
    seg.fact.official ? { label: "공식 값", value: seg.fact.official } : null,
    src?.label ? { label: "출처", value: src.label } : null,
    contentId(seg) ? { label: "콘텐츠 번호", value: contentId(seg)! } : null,
    src?.as_of ? { label: "기준일", value: src.as_of } : null,
    // 서울관광 콘텐츠가 있으면 그 장소의 누리집, 없으면(인허가 등) 데이터를 볼 수 있는 페이지
    href
      ? {
          label: contentId(seg) ? "공식 누리집" : "자료 페이지",
          value: new URL(href).host,
          href,
        }
      : null,
    seg.arrive_est ? { label: "도착 예상", value: seg.arrive_est } : null,
    seg.visit_start ? { label: "관람 시작", value: seg.visit_start } : null,
  ];
  return items.filter((i): i is EvidenceItem => i !== null);
}

// ---------- P6 고치기 목록 ----------

export const STRATEGY_KO: Record<FixCandidate["strategy"], string> = {
  swap_day: "요일 바꾸기",
  replace_place: "장소 바꾸기",
};

export const NO_FIX_TEXT = "공식 데이터로 확인된 대안을 찾지 못했습니다.";

export function fixedViewTitle(date: string): string {
  return `고친 일정 · 날짜 ${date}`;
}

/** 글로 검사한 결과에서 고치기에 보낼 stops를 다시 만든다. 머무름은 사용자가 준 것(given)만 넣는다.
 *  여러 날 결과면 구간 날짜도 남긴다(옵션을 바꿔 다시 검사해도 날짜별로 판정되게). */
export function stopsFromResult(result: VerifyResult): Stop[] {
  const multiDay = new Set(result.segments.map((s) => s.date)).size > 1;
  return result.segments.map((s) => ({
    place: s.place.query,
    ...(multiDay ? { date: s.date } : {}),
    ...(s.planned_start ? { start: s.planned_start } : {}),
    ...(s.stay_src === "given" ? { stay_min: s.stay_min } : {}),
  }));
}

// ---------- P7 운영자 폼 ----------

export const ADMIN_KEY_WRONG = "관리자 키가 맞지 않습니다";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 임시 휴관 등록 폼의 장소 목록: cid가 있는 장소만(서울관광 공식 데이터와 이어진 곳). */
export function adminPlaceOptions(
  places: PlaceEntry[],
): { cid: string; name: string }[] {
  return places
    .filter((p): p is PlaceEntry & { cid: string } => Boolean(p.cid))
    .map((p) => ({ cid: p.cid, name: p.name_ko }));
}

export type ExceptionForm = {
  cid: string;
  date: string;
  kind: Exception["kind"];
  open: string;
  close: string;
  last_entry: string;
  note: string;
};

export type ExceptionBody = Omit<Exception, "id">;

/** 폼 값 → 등록 본문. id는 서버가 만든다. 휴관이면 시각을 보내지 않는다. */
export function buildExceptionBody(
  f: ExceptionForm,
): { ok: true; body: ExceptionBody } | { ok: false; message: string } {
  if (!f.cid) return { ok: false, message: "장소를 고르세요." };
  if (!DATE_RE.test(f.date)) return { ok: false, message: "날짜를 고르세요." };
  const note = f.note.trim();
  const body: ExceptionBody = { cid: f.cid, date: f.date, kind: f.kind };
  if (f.kind === "hours") {
    if (!HHMM_RE.test(f.open) || !HHMM_RE.test(f.close))
      return {
        ok: false,
        message: "여는 시각과 닫는 시각을 HH:MM으로 적으세요.",
      };
    if (f.open >= f.close)
      return { ok: false, message: "여는 시각이 닫는 시각보다 빨라야 합니다." };
    body.open = f.open;
    body.close = f.close;
    if (f.last_entry) {
      if (!HHMM_RE.test(f.last_entry))
        return { ok: false, message: "입장 마감을 HH:MM으로 적으세요." };
      body.last_entry = f.last_entry;
    }
  }
  if (note) body.note = note;
  return { ok: true, body };
}

/** 등록 목록 한 줄: "경복궁 · 2026-12-14 · 휴관 · 메모" */
export function exceptionLine(e: Exception, places: PlaceEntry[]): string {
  const name = places.find((p) => p.cid === e.cid)?.name_ko ?? e.cid;
  const what =
    e.kind === "closed"
      ? "휴관"
      : `시간 변경 ${e.open ?? "?"}–${e.close ?? "?"}` +
        (e.last_entry ? `, 입장 마감 ${e.last_entry}` : "");
  return [name, e.date, what, e.note].filter(Boolean).join(" · ");
}

export function mcpUrl(origin: string): string {
  return `${origin}/api/mcp`;
}

export const MCP_TOOLS: { name: string; desc: string }[] = [
  {
    name: "verify_itinerary",
    desc: "일정 전체를 공식 데이터로 판정(가능·빠듯함·충돌·확인 필요)",
  },
  { name: "is_open", desc: "한 장소가 그 날짜·시각에 여는지 확인" },
  {
    name: "suggest_fix",
    desc: "충돌 구간의 대안 최대 2개(다시 검사까지 끝낸 것)",
  },
];

// ---------- P8 시연 ----------

/** 화면 하단 판정 기준 줄. 숫자는 공용 기준값(lib/engine/config.ts)에서 읽는다. */
export const RULES_LINE = `여유 기준 ${BUFFER_MIN.normal}분 · 지각 기준 ${LATE_CONFLICT_MIN}분 · 이동시간은 추정`;

// ---------- X2 옵션 바 ----------

export type ChosenPrefs = Required<Prefs>;
export const DEFAULT_PREFS: ChosenPrefs = {
  buffer: "normal",
  walking: "normal",
};

type Option<V> = { value: V; label: string; hint: string };

/** 여유(구간 사이 남겨 둘 시간). 분은 lib/engine/config.ts의 BUFFER_MIN. */
export const BUFFER_OPTIONS: Option<ChosenPrefs["buffer"]>[] = [
  { value: "tight", label: "빠듯하게", hint: `${BUFFER_MIN.tight}분` },
  { value: "normal", label: "보통", hint: `${BUFFER_MIN.normal}분` },
  { value: "relaxed", label: "넉넉하게", hint: `${BUFFER_MIN.relaxed}분` },
];

/** 걷기(이 거리까지는 걸어서, 넘으면 대중교통으로 추정). km는 WALK_LIMIT_KM. */
export const WALK_OPTIONS: Option<ChosenPrefs["walking"]>[] = [
  { value: "more", label: "많이", hint: `${WALK_LIMIT_KM.more}km` },
  { value: "normal", label: "보통", hint: `${WALK_LIMIT_KM.normal}km` },
  { value: "less", label: "적게", hint: `${WALK_LIMIT_KM.less}km` },
];

/** 요청에 실을 prefs. 기본값(보통·보통)이면 보내지 않는다(서버 기본값과 같다). */
export function prefsBody(p: ChosenPrefs): Prefs | undefined {
  return p.buffer === "normal" && p.walking === "normal" ? undefined : { ...p };
}

/** 하단 기준 줄. 기본값이면 RULES_LINE과 같다. */
export function rulesLine(p: ChosenPrefs): string {
  const walk =
    p.walking === "normal" ? "" : `(걷기 ${WALK_LIMIT_KM[p.walking]}km까지)`;
  return `여유 기준 ${BUFFER_MIN[p.buffer]}분 · 지각 기준 ${LATE_CONFLICT_MIN}분 · 이동시간은 추정${walk}`;
}
