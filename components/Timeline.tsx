import SegmentRow from "@/components/SegmentRow";
import SummaryBar from "@/components/SummaryBar";
import type { VerifyResult } from "@/lib/types";

export default function Timeline({ result }: { result: VerifyResult }) {
  return (
    <div className="flex flex-col gap-3">
      <SummaryBar result={result} />
      <ol className="flex flex-col gap-2" aria-label="구간별 판정">
        {result.segments.map((s) => (
          <SegmentRow key={s.idx} segment={s} />
        ))}
      </ol>
      <p className="text-zinc-600">{result.disclaimer}</p>
    </div>
  );
}
