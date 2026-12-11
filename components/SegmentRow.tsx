import StatusDot from "@/components/StatusDot";
import type { Segment } from "@/lib/types";
import {
  VERDICT_UI,
  segmentName,
  segmentTime,
  stayText,
  travelText,
} from "@/lib/ui";

// 구간 한 줄. 색은 time.verdict 하나로만 정한다.
export default function SegmentRow({ segment }: { segment: Segment }) {
  const ui = VERDICT_UI[segment.time.verdict];
  const meta = [stayText(segment), travelText(segment)]
    .filter(Boolean)
    .join(" · ");

  return (
    <li
      className={`flex flex-col gap-1 rounded-r-xl border-l-8 px-4 py-3 ${ui.row}`}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <StatusDot verdict={segment.time.verdict} />
        <span className="tabular-nums text-zinc-700">
          {segmentTime(segment)}
        </span>
        <span className="font-semibold">{segmentName(segment)}</span>
        <span className="text-zinc-600">{meta}</span>
      </div>
      <p>{segment.message}</p>
    </li>
  );
}
