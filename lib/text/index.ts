// 판정 문장(P3). 문장은 LLM이 아니라 이 표의 템플릿으로만 만든다.
// 원문: 24시간 프롬프트 런북 ④ P3 표.
//
// 템플릿 표기
//   {key}          params의 값. weekday 코드는 "월요일"/"Monday"로 바뀐다.
//   {key}은/는     바로 앞 값의 받침으로 조사를 고른다(은/는·이/가·을/를·으로/로). 값과 조사 사이의 ' 하나는 건너뛴다.
//   {key:으로/로}  key 값의 받침으로 고른 조사만 쓴다(값과 조사 사이에 괄호가 끼는 경우).
//   [ … ]          안의 값이 하나라도 없으면 그 부분(쉼표 포함)을 통째로 뺀다.
//   배열           [ ] 밖의 값이 모두 있는 첫 문장을 쓴다. 마지막 문장은 값이 없어도 깨지지 않게 쓴다.
import { loadPlaces } from "@/lib/data";
import type { Lang, ReasonCode, Weekday } from "@/lib/types";

export type MessageCode =
  | ReasonCode
  | "fix_swap_day"
  | "fix_swap_day_multi"
  | "fix_not_needed"
  | "fix_replace_place"
  | "next_fix";
export type MessageParams = Record<string, string | number | null | undefined>;

type Template = string | readonly string[];

const TEMPLATES: Record<MessageCode, Record<Lang, Template>> = {
  closed_weekday: {
    ko: "{place}은/는 [{weekday} ]정기 휴무입니다.",
    en: "{place} is closed[ on {weekday}s].",
  },
  closed_date: {
    ko: "{place}은/는 이 날[({reason})] 휴관입니다.",
    en: "{place} is closed on this date[ ({reason})].",
  },
  closed_rule: {
    ko: "{place}: 이 날은 휴실일입니다[({note})].",
    en: "{place} is closed on this day[ ({note})].",
  },
  closed_exception: {
    ko: "운영자 공지: {place}은/는 이 날 임시 휴관입니다.[ {note}]",
    en: "Notice: {place} is temporarily closed on this date.[ {note}]",
  },
  closed_after_holiday: {
    ko: "{place}은/는 공휴일 다음 날이라 쉽니다.",
    en: "{place} is closed today, the day after a holiday.",
  },
  event_out_of_period: {
    ko: [
      "{place}은/는 {start}~{end}에만 열립니다.",
      "{place}은/는 이 날 행사 기간이 아닙니다.",
    ],
    en: [
      "{place} runs only {start}–{end}.",
      "{place} is not running on this date.",
    ],
  },
  after_last_entry: {
    ko: [
      "{place} 입장 마감은 {last}입니다.[ {arrive} 도착은 입장할 수 없습니다.]",
      "{place} 입장 마감 시각이 지났습니다.",
    ],
    en: [
      "Last entry at {place} is {last}[; arriving at {arrive} is too late].",
      "Last entry time at {place} has passed.",
    ],
  },
  outside_hours: {
    ko: [
      "{place} 운영시간은 {open}~{close}입니다.[ {arrive}에는 이용할 수 없습니다.]",
      "{place}은/는 이 시각에 운영하지 않습니다.",
    ],
    en: [
      "{place} is open {open}–{close}[; {arrive} is outside those hours].",
      "{place} is not open at this time.",
    ],
  },
  guided_only: {
    ko: [
      "{place}은/는 {weekday}에 해설사 동행 시간제 관람만 합니다.[ 다음 회차: {slots}.]",
      "{place}은/는 이 날 해설사 동행 시간제 관람만 합니다.[ 다음 회차: {slots}.]",
    ],
    en: [
      "{place} allows guided tours only on {weekday}s.[ Next tours: {slots}.]",
      "{place} allows guided tours only on this day.[ Next tours: {slots}.]",
    ],
  },
  guided_no_slot: {
    ko: [
      "{place}은/는 {weekday}에 시간제 관람만 하는데, 도착 뒤 남은 회차가 없습니다.",
      "{place}은/는 이 날 시간제 관람만 하는데, 도착 뒤 남은 회차가 없습니다.",
    ],
    en: [
      "{place} is guided-tour only on {weekday}s and no tours remain after your arrival.",
      "{place} is guided-tour only on this day and no tours remain after your arrival.",
    ],
  },
  cut_by_close: {
    ko: [
      "[입장 마감 {last}, ]종료 {close}라 [{stay}분 ]관람이 빠듯합니다.",
      "[{stay}분 ]관람이 빠듯합니다.",
    ],
    en: [
      "Tight: [last entry {last}, ]closes {close}; a[ {stay}-minute] visit may not fit.",
      "Tight: a[ {stay}-minute] visit may not fit before closing.",
    ],
  },
  // 장소 종류(거리형 포함)와 상관없이 같은 문장. 장소 이름을 넣지 않는다.
  // 순서 역전(from_start)·겹침(from_end)이면 앞 일정 이름을 넣어 까닭을 말한다. 그 밖에는 장소 이름 없이 늦게 도착.
  late: {
    ko: [
      "앞 일정 {from}({from_start})보다 이른 시각입니다. 방문 순서를 바꿔 보세요.",
      "앞 일정 {from}이/가 {from_end}에 끝나 시간이 겹칩니다. 시작을 늦추거나 앞 일정을 줄여 보세요.",
      "계획보다 [{late}분 ]늦게 도착합니다.",
    ],
    en: [
      "Planned before the previous stop, {from} ({from_start}). Try swapping the order.",
      "Overlaps with the previous stop, {from}, which ends at {from_end}. Start later or shorten it.",
      "You would arrive [{late} min ]later than planned.",
    ],
  },
  tight_slack: {
    ko: [
      "이동 뒤 여유가 {slack}분뿐입니다[(기준 {target}분)].",
      "이동 뒤 여유가 빠듯합니다[(기준 {target}분)].",
    ],
    en: [
      "Only {slack} min of margin after travel[ (target {target})].",
      "Little margin after travel[ (target {target} min)].",
    ],
  },
  ok_confirmed: {
    ko: [
      "공식 정보로 확인됨: 오늘 {hours}[, 입장 마감 {last}].",
      "공식 정보로 확인됨[: 입장 마감 {last}].",
    ],
    en: [
      "Confirmed by official data: open {hours} today[, last entry {last}].",
      "Confirmed by official data[: last entry {last}].",
    ],
  },
  ok_wait_open: {
    ko: [
      "{open}에 문을 엽니다.[ 약 {wait}분 기다린 뒤 관람할 수 있습니다.]",
      "문을 열 때까지 [약 {wait}분 ]기다린 뒤 관람할 수 있습니다.",
    ],
    en: [
      "Opens at {open}[; about {wait} min wait].",
      "Wait until it opens[ (about {wait} min)].",
    ],
  },
  ok_event: {
    ko: "행사 기간[({start}~{end})] 중이며 [오늘 {hours} ]운영합니다.",
    en: "Within the event period[ ({start}–{end})][; open {hours} today].",
  },
  no_start_time: {
    ko: "시작 시각이 없어 시간은 확인하지 못했습니다.[ 오늘 운영: {hours}.]",
    en: "No start time given, so timing was not checked.[ Open today: {hours}.]",
  },
  street: {
    ko: "{place}은/는 거리·지역이라 운영시간 판정을 하지 않습니다.",
    en: "{place} is a street or area; opening hours are not checked.",
  },
  not_linked: {
    ko: "'{place}'은/는 서울관광 공식 데이터에서 찾지 못했습니다. 방문 전 직접 확인하세요.",
    en: "'{place}' was not found in official Seoul tourism data; please check before visiting.",
  },
  no_hours: {
    ko: "{place}의 운영시간은 자동으로 판정하지 못했습니다.[ 공식 원문: {raw}]",
    en: "Opening hours for {place} could not be checked automatically.[ Official text: {raw}]",
  },
  license_closed: {
    ko: "{place}은/는 서울시 식품 인허가 데이터에 폐업[({closed})]으로 등록되어 있습니다. 방문 전 확인하세요.",
    en: "{place} is registered as closed[ (since {closed})] in Seoul's food-business license data. Check before you go.",
  },
  license_open: {
    ko: "{place}은/는 서울시 인허가 데이터상 영업 중입니다. 운영시간은 공식 데이터로 확인하지 못했습니다.",
    en: "{place} is registered as operating in Seoul's license data; opening hours could not be confirmed.",
  },
  license_ambiguous: {
    ko: "'{place}'은/는 지점을 특정하지 못했습니다[(예: {example})]. 지점 이름까지 적어 주세요.",
    en: "'{place}' matches several businesses[ (e.g. {example})]; please give the branch name.",
  },
  holiday_rule_unknown: {
    ko: "{place}의 공휴일·명절 운영은 확인하지 못했습니다. 공식 누리집을 확인하세요.",
    en: "Holiday rules for {place} could not be confirmed; check the official site.",
  },
  travel_unknown: {
    ko: "앞 장소의 위치를 몰라 도착 시각을 계산하지 못했습니다.",
    en: "Arrival time could not be estimated (previous location unknown).",
  },
  fix_swap_day: {
    // 날짜는 "…일"로 읽으므로 항상 "로".
    ko: [
      "일정 전체를 {date}[({weekday})]로 옮기면 충돌이 없습니다.",
      "일정 전체를 다른 날로 옮기면 충돌이 없습니다.",
    ],
    en: [
      "Moving the whole day to {date}[ ({weekday})] removes the conflict.",
      "Moving the whole day to another date removes the conflict.",
    ],
  },
  fix_swap_day_multi: {
    // 여러 날 일정: 그날 일정만 옮긴다. 날짜("1월 20일(수)")는 ㄹ받침이라 "로"지만, 값에 따라 {to}의 받침으로 고른다.
    ko: [
      "그날 일정을 {from}에서 {to}으로/로 옮기면 충돌이 없습니다.",
      "그날 일정을 다른 날로 옮기면 충돌이 없습니다.",
    ],
    en: [
      "Moving that day's plan from {from} to {to} removes the conflict.",
      "Moving that day's plan to another date removes the conflict.",
    ],
  },
  fix_not_needed: {
    ko: "이 구간은 충돌이 아니라 고칠 필요가 없습니다.",
    en: "This stop has no conflict, so there is nothing to fix.",
  },
  fix_replace_place: {
    // 표의 "{to}(…)로"는 받침이 있으면 틀리므로 {to}의 받침으로 으로/로를 고른다.
    ko: [
      "{from} 대신 {to}([약 {dist}km, ]그 시각 운영){to:으로/로} 바꾸면 충돌이 없습니다.",
      "[{from} 대신 ]다른 장소로 바꾸면 충돌이 없습니다.",
    ],
    en: [
      "Replace {from} with {to} ([about {dist} km away, ]open at that time).",
      "Replace[ {from}] with another place to remove the conflict.",
    ],
  },
  next_fix: {
    ko: "충돌 구간이 있습니다. suggest_fix를 [segment_idx {idx}으로/로 ]호출하세요.",
    en: "There is a conflict. Call suggest_fix[ with segment_idx {idx}].",
  },
};

export const MESSAGE_CODES = Object.keys(TEMPLATES) as MessageCode[];

export const DISCLAIMER: Record<Lang, string> = {
  ko: "공식 데이터 기준 안내이며 이동시간은 추정입니다. 방문 전 현장 공지를 확인하세요.",
  en: "Based on official data; travel times are estimates. Check on-site notices before visiting.",
};

export const WEEKDAY_NAME: Record<Lang, Record<Weekday, string>> = {
  ko: {
    mon: "월요일",
    tue: "화요일",
    wed: "수요일",
    thu: "목요일",
    fri: "금요일",
    sat: "토요일",
    sun: "일요일",
  },
  en: {
    mon: "Monday",
    tue: "Tuesday",
    wed: "Wednesday",
    thu: "Thursday",
    fri: "Friday",
    sat: "Saturday",
    sun: "Sunday",
  },
};

const PLACE_FALLBACK: Record<Lang, string> = {
  ko: "이 장소",
  en: "this place",
};

// ---------- 조사 ----------

type Particle = "은/는" | "이/가" | "을/를" | "으로/로";
// [받침 있음, 받침 없음, 알 수 없음]
const PARTICLE_FORMS: Record<Particle, readonly [string, string, string]> = {
  "은/는": ["은", "는", "은(는)"],
  "이/가": ["이", "가", "이(가)"],
  "을/를": ["을", "를", "을(를)"],
  "으로/로": ["으로", "로", "(으)로"],
};

type Final = "batchim" | "rieul" | "none" | null;
// 숫자는 읽는 소리로: 영·일·이·삼·사·오·육·칠·팔·구
const DIGIT_FINAL: Final[] = [
  "batchim",
  "rieul",
  "none",
  "batchim",
  "none",
  "none",
  "batchim",
  "rieul",
  "rieul",
  "none",
];

function finalSound(word: string): Final {
  let w = word.trim();
  // 끝의 괄호 설명은 건너뛴다: "덕수궁(대한문)" → "덕수궁"
  while (/\([^()]*\)$/.test(w)) w = w.replace(/\s*\([^()]*\)$/, "").trim();
  const ch = w.at(-1);
  if (!ch) return null;
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    if (jong === 0) return "none";
    return jong === 8 ? "rieul" : "batchim";
  }
  if (ch >= "0" && ch <= "9") return DIGIT_FINAL[Number(ch)];
  return null;
}

function particleFor(word: string, p: Particle): string {
  const [withFinal, withoutFinal, unknown] = PARTICLE_FORMS[p];
  const f = finalSound(word);
  if (f === null) return unknown;
  if (p === "으로/로") return f === "batchim" ? withFinal : withoutFinal; // ㄹ받침은 "로"
  return f === "none" ? withoutFinal : withFinal;
}

// ---------- 값 ----------

const HANGUL_RE = /[가-힣]/;
const PLACE_KEYS = new Set(["place", "from", "to"]);
const SLOT_LANG_RE = /\(([a-z]+)\)$/i;

// 시간제 관람 회차("15:40(ja), 16:00(en), 16:20(ko)")에서 요청 lang 회차를 앞에 두고 나머지는 기존 순서를 유지한다.
function orderSlots(s: string, lang: Lang): string {
  const items = s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (items.length <= 1) return s;
  const preferred: string[] = [];
  const rest: string[] = [];
  for (const item of items) {
    const m = SLOT_LANG_RE.exec(item);
    if (m && m[1].toLowerCase() === lang) preferred.push(item);
    else rest.push(item);
  }
  if (preferred.length === 0) return s;
  return [...preferred, ...rest].join(", ");
}

// 영어 문장의 장소 이름: data/places.json에서 한글 이름이 같은 항목의 첫 영문 이름. 없으면 원래 이름 그대로.
function englishPlaceName(name: string): string {
  try {
    const p = loadPlaces().find(
      (x) => x.name_ko === name || x.names.includes(name),
    );
    return p?.names.find((n) => !HANGUL_RE.test(n)) ?? name;
  } catch {
    return name;
  }
}

function formatValue(
  key: string,
  v: MessageParams[string],
  lang: Lang,
): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return undefined;
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
  }
  const s = String(v).replace(/\s+/g, " ").trim();
  if (s === "" || s === "undefined" || s === "null" || s === "NaN")
    return undefined;
  if (key === "weekday" && s in WEEKDAY_NAME[lang])
    return WEEKDAY_NAME[lang][s as Weekday];
  const out = key === "slots" ? orderSlots(s, lang) : s;
  if (lang === "en") {
    if (PLACE_KEYS.has(key) && HANGUL_RE.test(out)) return englishPlaceName(out);
    // 엔진이 넘기는 "09:00~17:00"을 영어 표기 "09:00–17:00"로
    return out.replace(/(\d{1,2}:\d{2}) ?~ ?(\d{1,2}:\d{2})/g, "$1–$2");
  }
  return out;
}

const KEY_RE = /\{(\w+)(?::[^}]*)?\}/g;
const GROUP_RE = /\[([^\]]*)\]/g;
const FILL_RE =
  /\{(\w+)(?::(은\/는|이\/가|을\/를|으로\/로))?\}(')?(은\/는|이\/가|을\/를|으로\/로)?/g;

function keysIn(s: string): string[] {
  return [...s.matchAll(KEY_RE)].map((m) => m[1]);
}

function requiredKeys(tpl: string): string[] {
  return keysIn(tpl.replace(GROUP_RE, ""));
}

// ---------- 문장 만들기 ----------

export function renderMessage(
  code: MessageCode,
  params: MessageParams = {},
  lang: Lang = "ko",
): string {
  // A3: 여유가 음수(−15~−1분)여도 tight_slack이 된다. "여유가 −10분뿐"이 되지 않게 늦게 도착하는 문장으로 쓴다.
  if (
    code === "tight_slack" &&
    typeof params.slack === "number" &&
    params.slack < 0
  ) {
    return renderMessage("late", { ...params, late: -params.slack }, lang);
  }

  const values = new Map<string, string>();
  for (const [k, v] of Object.entries(params)) {
    const s = formatValue(k, v, lang);
    if (s !== undefined) values.set(k, s);
  }
  const placeMissing = !values.has("place");
  if (placeMissing) values.set("place", PLACE_FALLBACK[lang]);

  const entry = TEMPLATES[code][lang];
  const list = typeof entry === "string" ? [entry] : entry;
  let tpl =
    list.find((t) => requiredKeys(t).every((k) => values.has(k))) ??
    list[list.length - 1];
  // 장소 이름을 모르면 따옴표로 감싸지 않는다: "'이 장소'는" → "이 장소는"
  if (placeMissing) tpl = tpl.replaceAll("'{place}'", "{place}");

  const withGroups = tpl.replace(GROUP_RE, (_, inner: string) =>
    keysIn(inner).every((k) => values.has(k)) ? inner : "",
  );

  // 한 번에 바꾼다. 값 안에 {…}가 있어도 다시 바꾸지 않는다.
  const filled = withGroups.replace(
    FILL_RE,
    (
      _,
      key: string,
      only: Particle | undefined,
      quote: string | undefined,
      after: Particle | undefined,
    ) => {
      const v = values.get(key);
      if (v === undefined) return "";
      if (only) return particleFor(v, only);
      return v + (quote ?? "") + (after ? particleFor(v, after) : "");
    },
  );

  let out = filled
    .replace(/\(\s*\)/g, "")
    .replace(/\(\s+/g, "(")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:)])/g, "$1")
    .trim();
  if (lang === "en") out = out.replace(/^[a-z]/, (c) => c.toUpperCase());
  return out;
}
