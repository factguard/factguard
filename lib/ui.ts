// 판정 → 화면 표시 변환표. 판정을 계산하지 않고, 받은 값을 글자·색으로만 바꾼다.
import type {
  FixCandidate,
  Segment,
  Stop,
  TimeVerdict,
  VerifyResult,
  Weekday,
} from "@/lib/types";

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

// ---------- P4 근거·경고 ----------

export const SOURCE_LINE =
  "자료: 서울관광재단 서울관광 MCP(비짓서울 데이터) · 공휴일: 한국천문연구원 특일 정보 · 이동시간은 추정값";

// notes 코드 → 한국어 문장. 여기에 없는 코드는 화면에 보이지 않는다.
const NOTE_KO: Record<string, string> = {
  travel_unknown: "앞 구간 이동시간을 몰라 계획 시각으로 판정",
  stale_official: "서울관광 공식 정보가 90일 넘게 수정되지 않았습니다",
  tight_slack: "이동 뒤 여유가 기준보다 적습니다",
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
    href ? { label: "공식 누리집", value: new URL(href).host, href } : null,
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

/** 글로 검사한 결과에서 고치기에 보낼 stops를 다시 만든다. 머무름은 사용자가 준 것(given)만 넣는다. */
export function stopsFromResult(result: VerifyResult): Stop[] {
  return result.segments.map((s) => ({
    place: s.place.query,
    ...(s.planned_start ? { start: s.planned_start } : {}),
    ...(s.stay_src === "given" ? { stay_min: s.stay_min } : {}),
  }));
}
