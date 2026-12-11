// 한 장소가 그 날짜·시각에 관람 가능한지 판정한다. 순수 함수: 네트워크·파일·LLM을 쓰지 않는다.
// 요일은 UTC로 구하고(getUTCDay), 시각은 "HH:MM"을 분으로 바꿔 비교한다. 로컬 시간 메서드를 쓰지 않는다.
import type {
  Answer,
  Exception,
  FactVerdict,
  Holiday,
  HoursRule,
  OfficialPlace,
  ReasonCode,
  TimeVerdict,
  Weekday,
} from "@/lib/types";

export type OpenCheck = {
  verdict: TimeVerdict;
  reason: ReasonCode;
  params: Record<string, string | number>;
  fact: FactVerdict;
  official_text?: string;
  visit_start?: string;
  hours_today?: { open: string; close: string; last_entry?: string };
};

export type CheckOpenInput = {
  answer: Answer | null;
  official: OfficialPlace | null;
  group?: string;
  date: string;
  arrive: string | null;
  stay_min: number;
  holidays: Holiday[];
  exceptions: Exception[];
};

const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAYS_PER_WEEK = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_SLOTS = 3; // 시간제 관람 안내에 보여 줄 회차 수
const WEEKDAY_KO: Record<Weekday, string> = {
  mon: "월요일", tue: "화요일", wed: "수요일", thu: "목요일", fri: "금요일", sat: "토요일", sun: "일요일",
};

export function weekdayOf(date: string): Weekday {
  return WEEKDAYS[new Date(date + "T00:00:00Z").getUTCDay()];
}

function monthOf(date: string): number {
  return Number(date.slice(5, 7));
}

export function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function toHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

type DayHours = { open: string; close: string; last_entry?: string };

// months에 그달이 있고 weekdays가 없거나 그날 요일을 포함하는 규칙. 여러 개면 weekdays가 있는 쪽.
function pickHours(hours: HoursRule[], month: number, wd: Weekday): DayHours | null {
  const fits = hours.filter((h) => h.months.includes(month) && (!h.weekdays || h.weekdays.includes(wd)));
  const rule = fits.find((h) => h.weekdays) ?? fits[0];
  if (!rule) return null;
  return rule.last_entry ? { open: rule.open, close: rule.close, last_entry: rule.last_entry } : { open: rule.open, close: rule.close };
}

// 요일 조건 없이 그달의 대표 운영시간(휴무일 안내 문구용)
function monthHours(hours: HoursRule[], month: number): DayHours | null {
  const rule = hours.find((h) => h.months.includes(month) && !h.weekdays) ?? hours.find((h) => h.months.includes(month));
  if (!rule) return null;
  return rule.last_entry ? { open: rule.open, close: rule.close, last_entry: rule.last_entry } : { open: rule.open, close: rule.close };
}

function hoursText(month: number, h: DayHours): string {
  return `${month}월 ${h.open}~${h.close}` + (h.last_entry ? `(입장 마감 ${h.last_entry})` : "");
}

function closedText(answer: Answer): string | null {
  if (answer.closed_weekdays.length === 0) return null;
  return `정기 휴무 ${answer.closed_weekdays.map((w) => WEEKDAY_KO[w]).join("·")}`;
}

function rawText(official: OfficialPlace): string | undefined {
  const parts: string[] = [];
  if (official.hours_raw) parts.push(official.hours_raw);
  if (official.closed_raw) parts.push(`휴무: ${official.closed_raw}`);
  return parts.length ? parts.join(" · ") : undefined;
}

// 정답표가 없는 곳의 공식 원문이 "24시간"·"상시 개방"인지. 첫 줄만 보고(서울숲처럼 아래 줄은 부속 시설 시간),
// 그 줄에 00:00~24:00 밖의 시각이나 조건(단·제외·제한·이후·까지·전 등)이 붙으면 해석하지 않는다.
// 휴무 칸은 비었거나 "연중무휴"·"없음"일 때만. 그 밖의 원문은 지금처럼 해석하지 않고 보여 준다.
const ALWAYS_RE = /24시간|상시개방|^(매일)?00:00[-~]24:00$/;
const CONDITION_RE = /단[,.)\s]|제외|제한|금지|이후|이전|까지|전예약|이내|예약|휴장|휴관|운영안함/;
const NO_CLOSED_RE = /^(연중무휴|무휴|없음|휴무없음|연중개방|상시개방)?$/;

function isAlwaysOpen(official: OfficialPlace): boolean {
  const first = (official.hours_raw ?? "").split("\n").map((l) => l.trim()).find((l) => l.length > 0);
  if (!first) return false;
  const line = first.replace(/\s+/g, "");
  if (!ALWAYS_RE.test(line) || CONDITION_RE.test(line)) return false;
  const times = line.match(/\d{1,2}:\d{2}/g) ?? [];
  if (times.some((t) => t !== "00:00" && t !== "24:00")) return false;
  return NO_CLOSED_RE.test((official.closed_raw ?? "").replace(/\s+/g, ""));
}

export function checkOpen(input: CheckOpenInput): OpenCheck {
  const { answer, official, group, date, arrive, stay_min, holidays, exceptions } = input;
  const wd = weekdayOf(date);
  const month = monthOf(date);
  const params: Record<string, string | number> = { weekday: wd, stay: stay_min };
  const name = answer?.name_ko ?? official?.name_ko;
  if (name) params.place = name;
  if (arrive) params.arrive = arrive;

  // 0) 거리·지역
  if (group === "street") return { verdict: "unknown", reason: "street", params, fact: "not_checkable" };

  // 1) 연결된 자료 없음
  if (!answer && !official) return { verdict: "unknown", reason: "not_linked", params, fact: "no_info" };

  // 2) 임시 휴관·임시 운영시간
  const cid = answer?.cid ?? official?.cid;
  const todays = exceptions.filter((e) => e.cid === cid && e.date === date);
  const closedEx = todays.find((e) => e.kind === "closed");
  if (closedEx) {
    if (closedEx.note) params.note = closedEx.note;
    return { verdict: "conflict", reason: "closed_exception", params, fact: "mismatch" };
  }
  const hoursEx = todays.find((e) => e.kind === "hours");

  let today: DayHours | null = null;
  let official_text: string | undefined;
  let eventPeriod: { start: string; end: string } | null = null;

  if (hoursEx) {
    // 예외 값만 쓴다. last_entry가 없으면 그날은 입장 마감이 없다(정답표 값을 섞지 않는다).
    if (!hoursEx.open || !hoursEx.close) return { verdict: "unknown", reason: "no_hours", params, fact: "no_info" };
    today = hoursEx.last_entry
      ? { open: hoursEx.open, close: hoursEx.close, last_entry: hoursEx.last_entry }
      : { open: hoursEx.open, close: hoursEx.close };
    if (hoursEx.note) params.note = hoursEx.note;
    official_text = hoursText(month, today);
  } else {
    // 3) 정답표 없음: 공식 원문을 해석하지 않고 그대로 보여 준다.
    if (!answer) {
      const raw = official ? rawText(official) : undefined;
      // 3-1) 24시간·상시 개방(휴무 없음): 시각과 상관없이 가능. 마감이 없어 체류가 자정을 넘어도 걸리지 않는다.
      if (official && isAlwaysOpen(official)) {
        Object.assign(params, { open: "00:00", close: "24:00", hours: "00:00~24:00" });
        return {
          verdict: "ok",
          reason: "ok_confirmed",
          params,
          fact: "confirmed",
          ...(raw ? { official_text: raw } : {}),
          ...(arrive ? { visit_start: arrive } : {}),
        };
      }
      if (raw) params.raw = raw;
      return { verdict: "unknown", reason: "no_hours", params, fact: "no_info", ...(raw ? { official_text: raw } : {}) };
    }

    const isHoliday = (d: string) => holidays.some((h) => h.date === d);
    // 휴무 계열 충돌. 안내 문구는 휴무를 앞에 둔다.
    const closed = (reason: ReasonCode): OpenCheck => {
      const mh = monthHours(answer.hours, month);
      const text = [closedText(answer), mh ? hoursText(month, mh) : null].filter(Boolean).join(" · ");
      return { verdict: "conflict", reason, params, fact: "mismatch", ...(text ? { official_text: text } : {}) };
    };

    // a) 행사 기간
    if (answer.type === "event" && answer.period) {
      const { start, end } = answer.period;
      params.start = start;
      params.end = end;
      if (date < start || date > end) {
        return {
          verdict: "conflict",
          reason: "event_out_of_period",
          params,
          fact: "mismatch",
          official_text: `행사 기간 ${start}~${end}`,
        };
      }
      eventPeriod = answer.period;
    }

    // b) 날짜 휴무 (MM-DD)
    if (answer.closed_dates.includes(date.slice(5))) {
      params.reason = `${month}월 ${Number(date.slice(8, 10))}일`;
      return closed("closed_date");
    }

    // c) 명절: 연휴 중 당일만 쉬는지 데이터로 구분할 수 없다
    const holidayToday = holidays.find((h) => h.date === date);
    if (holidayToday && answer.closed_lunar.some((n) => holidayToday.name.includes(n))) {
      params.holiday = holidayToday.name;
      return { verdict: "unknown", reason: "holiday_rule_unknown", params, fact: "confirmed" };
    }

    // d) 정기 휴무 + 공휴일 규칙
    const closedDay = (d: string) => answer.closed_weekdays.includes(weekdayOf(d));
    if (answer.holiday_rule === "none") {
      if (closedDay(date)) return closed("closed_weekday");
    } else if (answer.holiday_rule === "next_weekday_if_holiday") {
      if (closedDay(date) && !isHoliday(date)) return closed("closed_weekday");
      if (!closedDay(date) && closedAfterHoliday(date, closedDay, isHoliday)) return closed("closed_after_holiday");
    } else {
      if (closedDay(date) && isHoliday(date)) {
        if (holidayToday) params.holiday = holidayToday.name;
        return { verdict: "unknown", reason: "holiday_rule_unknown", params, fact: "confirmed" };
      }
      if (closedDay(date)) return closed("closed_weekday");
    }

    // e) n번째 요일 휴무
    const nth = Math.ceil(Number(date.slice(8, 10)) / 7);
    const nthRule = answer.closed_nth_weekday?.find((r) => r.months.includes(month) && r.weekday === wd && r.nth === nth);
    if (nthRule) {
      params.note = nthRule.note;
      return closed("closed_rule");
    }

    // f) 시간제 관람
    const g = answer.guided_only;
    if (
      g &&
      g.weekdays.includes(wd) &&
      !(g.except_holidays && isHoliday(date)) &&
      !(g.except_last_wed && wd === "wed" && monthOf(addDays(date, 7)) !== month)
    ) {
      const h = pickHours(answer.hours, month, wd);
      if (h) {
        params.hours = `${h.open}~${h.close}`;
        if (h.last_entry) params.last = h.last_entry;
      }
      params.duration = g.duration_min;
      const guidedBase = {
        params,
        ...(h ? { hours_today: h, official_text: [hoursText(month, h), closedText(answer)].filter(Boolean).join(" · ") } : {}),
      };
      if (arrive === null) return { verdict: "unknown", reason: "no_start_time", fact: "confirmed", ...guidedBase };
      const next = nextSlots(g.slots, month, toMin(arrive));
      if (next.length === 0) return { verdict: "conflict", reason: "guided_no_slot", fact: "confirmed", ...guidedBase };
      params.slots = next.map((s) => `${s.time}(${s.lang})`).join(", ");
      return { verdict: "tight", reason: "guided_only", fact: "confirmed", visit_start: next[0].time, ...guidedBase };
    }

    // 6) 그날 운영시간
    today = pickHours(answer.hours, month, wd);
    if (!today) return { verdict: "unknown", reason: "no_hours", params, fact: "no_info" };
    official_text = [hoursText(month, today), closedText(answer)].filter(Boolean).join(" · ");
    if (eventPeriod) official_text = `행사 기간 ${eventPeriod.start}~${eventPeriod.end} · ${hoursText(month, today)}`;
  }

  params.open = today.open;
  params.close = today.close;
  params.hours = `${today.open}~${today.close}`;
  if (today.last_entry) params.last = today.last_entry;
  const base = { params, official_text, hours_today: today };

  // 7) 시작 시각 없음
  if (arrive === null) return { verdict: "unknown", reason: "no_start_time", fact: "confirmed", ...base };

  // 8) 입장 마감·운영 종료 뒤 도착
  const arriveMin = toMin(arrive);
  const openMin = toMin(today.open);
  const closeMin = toMin(today.close);
  const visitMin = Math.max(arriveMin, openMin);
  const visit_start = toHHMM(visitMin);
  const deadline = today.last_entry ? toMin(today.last_entry) : closeMin;
  if (visitMin >= deadline) {
    return {
      verdict: "conflict",
      reason: today.last_entry ? "after_last_entry" : "outside_hours",
      fact: "confirmed",
      visit_start,
      ...base,
    };
  }

  // 9) 관람 중 종료
  if (visitMin + stay_min > closeMin) {
    return { verdict: "tight", reason: "cut_by_close", fact: "confirmed", visit_start, ...base };
  }

  // 10) 가능. 행사 기간 안이면 ok_event
  if (eventPeriod) return { verdict: "ok", reason: "ok_event", fact: "confirmed", visit_start, ...base };
  if (arriveMin < openMin) {
    params.wait = openMin - arriveMin;
    return { verdict: "ok", reason: "ok_wait_open", fact: "confirmed", visit_start, ...base };
  }
  return { verdict: "ok", reason: "ok_confirmed", fact: "confirmed", visit_start, ...base };
}

function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") + n * MS_PER_DAY).toISOString().slice(0, 10);
}

// next_weekday_if_holiday: 바로 앞 정기 휴무일이 공휴일이었고, 그날부터 어제까지 모두 공휴일이면
// 오늘(그 뒤 첫 비공휴일)이 대신 쉰다.
function closedAfterHoliday(date: string, closedDay: (d: string) => boolean, isHoliday: (d: string) => boolean): boolean {
  if (isHoliday(date)) return false;
  for (let back = 1; back <= DAYS_PER_WEEK; back++) {
    const d = addDays(date, -back);
    if (!isHoliday(d)) return false;
    if (closedDay(d)) return true;
  }
  return false;
}

type Slot = { lang: string; times: string[]; months?: number[] };

// 도착 이후 회차 중 언어별로 가장 가까운 것을 시각순으로 최대 MAX_SLOTS개
function nextSlots(slots: Slot[], month: number, arriveMin: number): { lang: string; time: string }[] {
  const nearest = new Map<string, string>();
  for (const s of slots) {
    if (s.months && !s.months.includes(month)) continue;
    for (const t of s.times) {
      if (toMin(t) < arriveMin) continue;
      const cur = nearest.get(s.lang);
      if (!cur || toMin(t) < toMin(cur)) nearest.set(s.lang, t);
    }
  }
  return [...nearest.entries()]
    .map(([lang, time]) => ({ lang, time }))
    .sort((a, b) => toMin(a.time) - toMin(b.time))
    .slice(0, MAX_SLOTS);
}
