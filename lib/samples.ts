// 시연용 예시 일정. 글이 아니라 stops 배열을 보내 추출(Gemini)을 건너뛴다.
import type { Stop } from "@/lib/types";

export type Sample = {
  id: "S1" | "S2" | "S3";
  label: string;
  date: string;
  stops: Stop[];
};

export const SAMPLES: Sample[] = [
  {
    id: "S1",
    label: "월요일 궁궐·광화문 마켓",
    date: "2026-12-14",
    stops: [
      { place: "창덕궁", start: "10:00", stay_min: 120 },
      { place: "인사동", start: "12:30" },
      { place: "경복궁", start: "15:40", stay_min: 90 },
      { place: "광화문 마켓", start: "19:00" },
    ],
  },
  {
    id: "S2",
    label: "화요일 경복궁·북촌",
    date: "2026-12-15",
    stops: [
      { place: "경복궁", start: "09:30", stay_min: 120 },
      { place: "국립민속박물관", stay_min: 60 },
      { place: "북촌한옥마을" },
    ],
  },
  {
    id: "S3",
    label: "목요일 명동·N서울타워 야경",
    date: "2026-12-17",
    stops: [
      { place: "명동", start: "19:30" },
      { place: "N서울타워", start: "22:10", stay_min: 60 },
    ],
  },
];

/** 입력창에 보여 줄 한 줄 요약. 보내는 값은 stops 그대로다. */
export function stopsToText(stops: Stop[]): string {
  return stops
    .map(
      (s, i) =>
        `${i + 1}. ${s.start ?? "시각 없음"} ${s.place}${s.stay_min ? ` (${s.stay_min}분)` : ""}`,
    )
    .join("\n");
}
