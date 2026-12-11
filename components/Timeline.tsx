import SegmentRow from "@/components/SegmentRow";
import SummaryBar from "@/components/SummaryBar";
import Warnings, { SourceNote } from "@/components/Warnings";
import type { VerifyResult } from "@/lib/types";

export default function Timeline({ result }: { result: VerifyResult }) {
  return (
    <div className="flex flex-col gap-3">
      <SummaryBar result={result} />
      <Warnings warnings={result.extraction_warnings} />
      <ol className="flex flex-col gap-2" aria-label="구간별 판정">
        {result.segments.map((s) => (
          <SegmentRow key={s.idx} segment={s} baseDate={result.date} />
        ))}
      </ol>
      <SourceNote disclaimer={result.disclaimer} />
    </div>
  );
}
