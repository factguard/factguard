// 판정 → 화면 표시 변환표. 판정을 계산하지 않고, 받은 값을 글자·색으로만 바꾼다.
import type { Segment, TimeVerdict, VerifyResult, Weekday } from "@/lib/types";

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
export function segmentTime(seg: Segment): string {
  if (seg.planned_start) return seg.planned_start;
  if (seg.arrive_est) return `${seg.arrive_est} 도착 예상`;
  return "시각 없음";
}

export function segmentName(seg: Segment): string {
  return seg.place.name_ko ?? seg.place.query;
}

export function stayText(seg: Segment): string {
  return (
    `체류 ${seg.stay_min}분` + (seg.stay_src === "default" ? " (기본)" : "")
  );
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
