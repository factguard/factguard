import StatusDot from "@/components/StatusDot";
import type { FixCandidate } from "@/lib/types";
import { NO_FIX_TEXT, STRATEGY_KO, WEEKDAY_KO, summaryItems } from "@/lib/ui";

// 고치기 후보 목록(P6). 후보는 서버(/api/fix)가 이미 다시 검사한 결과(recheck)를 들고 온다. 여기서는 보여 주기만 한다.
export type FixState =
  | { idx: number; status: "loading" }
  | { idx: number; status: "error"; message: string }
  | { idx: number; status: "done"; candidates: FixCandidate[]; message?: string };

export default function FixCards({
  state,
  onView,
  onRetry,
}: {
  state: FixState;
  onView: (candidate: FixCandidate) => void;
  onRetry: () => void;
}) {
  if (state.status === "loading") {
    return (
      <p role="status" className="text-zinc-700">
        고칠 방법을 찾는 중입니다…
      </p>
    );
  }

  if (state.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3">
        <p className="font-semibold text-red-800">
          고치기 후보를 가져오지 못했습니다: {state.message}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-red-400 bg-white px-4 py-2 hover:bg-red-100"
        >
          다시 시도
        </button>
      </div>
    );
  }

  // 후보가 없으면 서버가 준 이유(예: 충돌이 아니라 고칠 필요 없음)를, 없으면 기본 문구를 보여 준다.
  if (state.candidates.length === 0) {
    return (
      <p className="font-semibold text-zinc-700">
        {state.message ?? NO_FIX_TEXT}
      </p>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2" aria-label="고치기 후보">
      {state.candidates.map((c, i) => (
        <li
          key={`${c.strategy}-${i}`}
          className="flex flex-col gap-3 rounded-xl border border-zinc-300 bg-white p-4"
        >
          <span className="w-fit rounded-md bg-zinc-900 px-2 py-0.5 text-base font-semibold text-white">
            {STRATEGY_KO[c.strategy]}
          </span>
          <p className="break-words">{c.why}</p>
          <div className="flex flex-col gap-1">
            <span className="text-base text-zinc-600">
              다시 검사한 결과 · {c.recheck.date} (
              {WEEKDAY_KO[c.recheck.weekday]})
            </span>
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              {summaryItems(c.recheck.segments).map(({ kind, count }) => (
                <span key={kind} className="inline-flex items-center gap-1">
                  <StatusDot verdict={kind} />
                  <span className="tabular-nums font-semibold">{count}</span>
                </span>
              ))}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onView(c)}
            className="mt-auto rounded-lg bg-zinc-900 px-4 py-2 font-semibold text-white hover:bg-zinc-700"
          >
            이 일정으로 보기
          </button>
        </li>
      ))}
    </ul>
  );
}
