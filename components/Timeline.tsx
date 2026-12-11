import FixCards, { type FixState } from "@/components/FixCards";
import SegmentRow from "@/components/SegmentRow";
import StatusDot from "@/components/StatusDot";
import SummaryBar from "@/components/SummaryBar";
import Warnings, { SourceNote } from "@/components/Warnings";
import type { FixCandidate, Segment, VerifyResult } from "@/lib/types";
import { VERDICT_ORDER, dayHeader, groupByDate } from "@/lib/ui";

// onFix를 넘기면 fix_hint 구간에 [고치기]가 생기고, fix 상태의 후보 카드가 그 구간 아래에 붙는다(P6).
// M4: 날짜가 여럿이면 날짜별로 묶어 머리글과 그날의 개수를 단다. 하루면 지금처럼 머리글 없이.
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
  const groups = groupByDate(result);

  const row = (s: Segment, baseDate: string) => (
    <SegmentRow
      key={s.idx}
      segment={s}
      baseDate={baseDate}
      onFix={onFix && (() => onFix(s.idx))}
      fixBusy={fix?.status === "loading"}
    >
      {fix && fix.idx === s.idx && onFix && onView && (
        <FixCards state={fix} onView={onView} onRetry={() => onFix(s.idx)} />
      )}
    </SegmentRow>
  );

  return (
    <div className="flex flex-col gap-3">
      <SummaryBar result={result} />
      <Warnings warnings={result.extraction_warnings} />
      {groups.length <= 1 ? (
        <ol className="flex flex-col gap-2" aria-label="구간별 판정">
          {result.segments.map((s) => row(s, result.date))}
        </ol>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((g) => {
            const title = dayHeader(g.date);
            return (
              <section key={g.date} className="flex flex-col gap-2">
                <h3 className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-zinc-300 pb-2">
                  <span className="text-xl font-bold">{title}</span>
                  {VERDICT_ORDER.map((v) => (
                    <span
                      key={v}
                      className="inline-flex items-center gap-1 text-base"
                    >
                      <StatusDot verdict={v} />
                      <span className="tabular-nums font-semibold">
                        {g.summary[v]}
                      </span>
                    </span>
                  ))}
                </h3>
                <ol
                  className="flex flex-col gap-2"
                  aria-label={`${title} 구간별 판정`}
                >
                  {g.segments.map((s) => row(s, g.date))}
                </ol>
              </section>
            );
          })}
        </div>
      )}
      <SourceNote disclaimer={result.disclaimer} />
    </div>
  );
}
