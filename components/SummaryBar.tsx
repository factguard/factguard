import StatusDot from "@/components/StatusDot";
import type { VerifyResult } from "@/lib/types";
import { VERDICT_ORDER, WEEKDAY_KO, modeNote } from "@/lib/ui";

// 4가지 개수와 데이터 기준일. 개수는 서버가 센 summary를 그대로 쓴다.
export default function SummaryBar({ result }: { result: VerifyResult }) {
  const note = modeNote(result.mode);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span className="font-semibold">
          {result.date} ({WEEKDAY_KO[result.weekday]})
        </span>
        {VERDICT_ORDER.map((v) => (
          <span key={v} className="inline-flex items-center gap-1">
            <StatusDot verdict={v} />
            <span className="tabular-nums font-semibold">
              {result.summary[v]}
            </span>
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
