import FixCards, { type FixState } from "@/components/FixCards";
import SegmentRow from "@/components/SegmentRow";
import SummaryBar from "@/components/SummaryBar";
import Warnings, { SourceNote } from "@/components/Warnings";
import type { FixCandidate, VerifyResult } from "@/lib/types";

// onFix를 넘기면 fix_hint 구간에 [고치기]가 생기고, fix 상태의 후보 카드가 그 구간 아래에 붙는다(P6).
export default function Timeline({
  result,
  onFix,
  fix,
  onView,
}: {
  result: VerifyResult;
  onFix?: (idx: number) => void;
  fix?: FixState | null;
  onView?: (candidate: FixCandidate) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <SummaryBar result={result} />
      <Warnings warnings={result.extraction_warnings} />
      <ol className="flex flex-col gap-2" aria-label="구간별 판정">
        {result.segments.map((s) => (
          <SegmentRow
            key={s.idx}
            segment={s}
            baseDate={result.date}
            onFix={onFix && (() => onFix(s.idx))}
            fixBusy={fix?.status === "loading"}
          >
            {fix && fix.idx === s.idx && onFix && onView && (
              <FixCards
                state={fix}
                onView={onView}
                onRetry={() => onFix(s.idx)}
              />
            )}
          </SegmentRow>
        ))}
      </ol>
      <SourceNote disclaimer={result.disclaimer} />
    </div>
  );
}
