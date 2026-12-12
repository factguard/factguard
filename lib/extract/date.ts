// 추출한 날짜 문자열("YYYY-MM-DD" 또는 "MM-DD")을 실제 날짜로 정하고, 글에 적힌 요일과 대조한다.
// 연도는 LLM이 아니라 여기서 정한다. 순수 함수, 요일은 UTC로만 계산한다(서버 시간대 영향 없음).
import type { Weekday } from "@/lib/types";

const WEEKDAYS: readonly Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY_KO: Record<Weekday, string> = {
  sun: "일",
  mon: "월",
  tue: "화",
  wed: "수",
  thu: "목",
  fri: "금",
  sat: "토",
};

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MD_RE = /^(\d{2})-(\d{2})$/;
// "MM-DD"를 찾아볼 해 수. 02-29도 8년 안에는 윤년이 있다.
const YEARS_AHEAD = 8;

export type ResolvedDate = { date: string | null; warning?: string };

function isRealDate(d: string): boolean {
  const t = Date.parse(d + "T00:00:00Z");
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

function weekdayOf(d: string): Weekday {
  return WEEKDAYS[new Date(d + "T00:00:00Z").getUTCDay()];
}

function label(year: string | null, month: string, day: string, weekday: Weekday): string {
  const md = `${Number(month)}월 ${Number(day)}일(${WEEKDAY_KO[weekday]})`;
  return year ? `${Number(year)}년 ${md}` : md;
}

function checkWeekday(
  date: string,
  weekday: Weekday | null,
  year: string | null,
  month: string,
  day: string,
): ResolvedDate {
  if (weekday === null) return { date };
  const actual = weekdayOf(date);
  if (actual === weekday) return { date };
  return {
    date,
    warning: `'${label(year, month, day, weekday)}'로 적혀 있지만 ${date}는 ${WEEKDAY_KO[actual]}요일입니다`,
  };
}

export function resolveDate(raw: string | null, weekday: Weekday | null, today: string): ResolvedDate {
  if (raw === null) return { date: null };

  const ymd = YMD_RE.exec(raw);
  if (ymd) {
    if (!isRealDate(raw)) return { date: null, warning: `'${raw}'은(는) 없는 날짜라 비웠습니다` };
    return checkWeekday(raw, weekday, ymd[1], ymd[2], ymd[3]);
  }

  const md = MD_RE.exec(raw);
  if (md) {
    const thisYear = Number(today.slice(0, 4));
    for (let y = thisYear; y <= thisYear + YEARS_AHEAD; y++) {
      const candidate = `${y}-${raw}`;
      // "YYYY-MM-DD" 문자열은 사전순 비교가 곧 날짜순 비교다.
      if (isRealDate(candidate) && candidate >= today) {
        return checkWeekday(candidate, weekday, null, md[1], md[2]);
      }
    }
    return { date: null, warning: `'${raw}'은(는) 없는 날짜라 비웠습니다` };
  }

  return { date: null, warning: `'${raw}'은(는) 날짜 형식이 맞지 않아 비웠습니다` };
}
