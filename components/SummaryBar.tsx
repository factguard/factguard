import StatusDot from "@/components/StatusDot";
import type { VerifyResult } from "@/lib/types";
import { modeNote, summaryDateText, summaryItems } from "@/lib/ui";

// 4가지 개수와 데이터 기준일. 개수는 구간을 다시 세어 "확인 필요"에서 거리·지역을 따로 뗀다
// (API summary는 그대로, 화면에서만 나눈다). 거리·지역이 있으면 맨 뒤에 "거리·지역 N".
// 여러 날이면 날짜 자리에 "2027-01-12~01-14 · 3일 일정"(M4).
export default function SummaryBar({ result }: { result: VerifyResult }) {
  const note = modeNote(result.mode);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span className="font-semibold">{summaryDateText(result)}</span>
        {summaryItems(result.segments).map(({ kind, count }) => (
          <span key={kind} className="inline-flex items-center gap-1">
            <StatusDot verdict={kind} />
            <span className="tabular-nums font-semibold">{count}</span>
          </span>
        ))}
      </div>
      <p className="text-zinc-600">
        공식 데이터 기준 {result.data_as_of}
        {note && (
          <span className="ml-2 rounded-md bg-zinc-200 px-2 py-0.5 text-zinc-700">
            {note}
          </span>
        )}
      </p>
    </div>
  );
}
