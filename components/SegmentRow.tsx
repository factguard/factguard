"use client";

import { useId, useState } from "react";
import EvidencePanel from "@/components/EvidencePanel";
import StatusDot from "@/components/StatusDot";
import type { Segment } from "@/lib/types";
import {
  DISPLAY_UI,
  displayKind,
  segmentName,
  segmentTime,
  stayText,
  travelText,
} from "@/lib/ui";

// 구간 한 줄. 색은 time.verdict로 정하되, 거리·지역(unknown + street)은 따로 표시한다. 누르면 근거가 아래로 펼쳐진다.
export default function SegmentRow({
  segment,
  baseDate,
  onFix,
  fixBusy = false,
  children,
}: {
  segment: Segment;
  baseDate?: string;
  /** fix_hint가 true인 구간에만 [고치기] 버튼을 그린다(P6). 없으면 버튼도 없다. */
  onFix?: () => void;
  fixBusy?: boolean;
  /** 이 구간의 고치기 후보 목록 */
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const kind = displayKind(segment);
  const ui = DISPLAY_UI[kind];
  const meta = [stayText(segment), travelText(segment)]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className={`rounded-r-xl border-l-8 px-4 py-3 ${ui.row}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full flex-col gap-1 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-900"
      >
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <StatusDot verdict={kind} />
          <span className="tabular-nums text-zinc-700">
            {segmentTime(segment, baseDate)}
          </span>
          <span className="break-words font-semibold">
            {segmentName(segment)}
          </span>
          <span className="text-zinc-600">{meta}</span>
          <span className="ml-auto text-zinc-600">
            {open ? "근거 접기 ▴" : "근거 보기 ▾"}
          </span>
        </span>
        <span className="block break-words">{segment.message}</span>
      </button>
      {open && <EvidencePanel segment={segment} id={panelId} />}
      {segment.fix_hint && onFix && (
        <div className="mt-3 flex flex-col gap-3">
          <button
            type="button"
            onClick={onFix}
            disabled={fixBusy}
            className="w-fit rounded-lg border border-red-600 bg-white px-4 py-2 font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
          >
            고치기
          </button>
          {children}
        </div>
      )}
    </li>
  );
}
