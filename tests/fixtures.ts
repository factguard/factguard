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
