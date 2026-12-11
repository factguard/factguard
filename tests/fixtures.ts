// 테스트 전용 고정값. 실제 운영시간이 아니다(판정 규칙을 시험하려고 정한 값).
import type { Answer, Exception, Holiday, OfficialPlace, Weekday } from "@/lib/types";

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function answer(
  cid: string,
  name_ko: string,
  closed_weekdays: Weekday[],
  open: string,
  close: string,
  last_entry: string | null,
): Answer {
  return {
    key: cid.toLowerCase(),
    cid,
    name_ko,
    type: "place",
    closed_weekdays,
    closed_dates: [],
    closed_lunar: [],
    holiday_rule: "none",
    hours: [{ months: ALL_MONTHS, open, close, last_entry }],
    source_url: "https://example.test/",
    mcp_source_updated_at: null,
    verified_at: null,
  };
}

export const CDG = answer("CDG", "창덕궁", ["mon"], "09:00", "18:00", "17:00");
export const GBG = answer("GBG", "경복궁", ["tue"], "09:00", "18:00", "17:00");
export const JM = answer("JM", "종묘", ["tue"], "09:00", "17:30", "16:30");
export const CGG = answer("CGG", "창경궁", ["mon"], "09:00", "21:00", "20:00");
export const NMK = answer("NMK", "국립중앙박물관", [], "10:00", "18:00", "17:30");
export const NST = answer("NST", "N서울타워", [], "10:00", "23:00", "22:30");

export const EXCEPTIONS: Exception[] = [
  { id: "ex-1", cid: "NMK", date: "2026-12-16", kind: "closed" },
  { id: "ex-2", cid: "CGG", date: "2026-12-17", kind: "hours", open: "09:00", close: "17:00" },
];

export const HOLIDAYS: Holiday[] = [];

// 정답표 없이 공식 원문만 있는 장소
export const OFFICIAL_ONLY: OfficialPlace = {
  cid: "OFF",
  name_ko: "공식만 있는 곳",
  hours_raw: "10:00~19:00",
  closed_raw: "매주 월요일",
  business_raw: null,
  lat: null,
  lng: null,
};

// ---------- A2b 확장 규칙용 (테스트 전용 값) ----------

export const CDG_NW: Answer = { ...CDG, key: "cdg_nw", holiday_rule: "next_weekday_if_holiday" };
export const UNK: Answer = { ...answer("UNK", "공휴일규칙모름", ["mon"], "09:00", "18:00", "17:00"), holiday_rule: "unknown" };
export const NEWYEAR: Answer = { ...answer("NY", "신정휴무관", [], "09:00", "18:00", "17:00"), closed_dates: ["01-01"] };
export const LUNAR: Answer = { ...answer("LN", "명절휴무관", [], "09:00", "18:00", "17:00"), closed_lunar: ["설날"] };
export const NTH: Answer = {
  ...answer("NTH", "첫째월요일휴관", [], "10:00", "18:00", "17:30"),
  closed_nth_weekday: [{ months: [3, 6, 9, 12], nth: 1, weekday: "mon", note: "정기 휴실일" }],
};
export const EVENT: Answer = {
  ...answer("EV", "겨울 마켓", [], "17:30", "22:00", null),
  type: "event",
  period: { start: "2026-12-11", end: "2027-01-10" },
  hours: [{ months: ALL_MONTHS, weekdays: ["sun", "mon", "tue", "wed", "thu"], open: "17:30", close: "22:00", last_entry: null }],
};
export const SEASONAL: Answer = {
  ...answer("SEA", "계절시간관", [], "09:00", "18:00", "17:00"),
  hours: [
    { months: [2, 3, 4, 5, 9, 10], open: "09:00", close: "18:00", last_entry: "17:00" },
    { months: [6, 7, 8], open: "09:00", close: "18:30", last_entry: "17:30" },
    { months: [11, 12, 1], open: "09:00", close: "17:30", last_entry: "16:30" },
  ],
};
export const TOWER: Answer = {
  ...answer("TW", "주말연장타워", [], "10:00", "22:30", "22:00"),
  hours: [
    { months: ALL_MONTHS, weekdays: ["mon", "tue", "wed", "thu", "fri"], open: "10:00", close: "22:30", last_entry: "22:00" },
    { months: ALL_MONTHS, weekdays: ["sat", "sun"], open: "10:00", close: "23:00", last_entry: "22:30" },
  ],
};
export const GUIDED: Answer = {
  ...answer("GD", "시간제관람궁", ["tue"], "09:00", "17:30", "16:30"),
  guided_only: {
    weekdays: ["mon", "wed", "thu", "fri"],
    except_holidays: true,
    except_last_wed: true,
    duration_min: 60,
    slots: [
      { lang: "ko", times: ["09:20", "10:20", "11:20", "12:20", "13:20", "14:20", "15:20", "16:20"] },
      { lang: "en", times: ["10:00", "12:00", "14:00", "16:00"] },
    ],
  },
};
