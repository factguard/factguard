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

export function checkOpen(input: CheckOpenInput): OpenCheck {
  const { answer, official, group, date, arrive, stay_min, exceptions } = input;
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
      if (raw) params.raw = raw;
      return { verdict: "unknown", reason: "no_hours", params, fact: "no_info", ...(raw ? { official_text: raw } : {}) };
    }

    // 4) 정기 휴무
    if (answer.closed_weekdays.includes(wd)) {
      const mh = monthHours(answer.hours, month);
      const text = [closedText(answer), mh ? hoursText(month, mh) : null].filter(Boolean).join(" · ");
      return {
        verdict: "conflict",
        reason: "closed_weekday",
        params,
        fact: "mismatch",
        ...(text ? { official_text: text } : {}),
      };
    }

    // 5) A2b에서 추가할 자리: 행사 기간, 날짜 휴무, 공휴일 규칙, n번째 요일, 시간제 관람

    // 6) 그날 운영시간
    today = pickHours(answer.hours, month, wd);
    if (!today) return { verdict: "unknown", reason: "no_hours", params, fact: "no_info" };
    official_text = [hoursText(month, today), closedText(answer)].filter(Boolean).join(" · ");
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

  // 10) 가능
  if (arriveMin < openMin) {
    params.wait = openMin - arriveMin;
    return { verdict: "ok", reason: "ok_wait_open", fact: "confirmed", visit_start, ...base };
  }
  return { verdict: "ok", reason: "ok_confirmed", fact: "confirmed", visit_start, ...base };
}
