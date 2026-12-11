"use client";

import { useEffect, useReducer, useRef } from "react";
import InputPanel from "@/components/InputPanel";
import Timeline from "@/components/Timeline";
import { verify, type VerifyBody } from "@/lib/api";
import type { VerifyResult } from "@/lib/types";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string; last: VerifyBody }
  | { status: "done"; result: VerifyResult };

type Action =
  | { type: "start" }
  | { type: "fail"; message: string; last: VerifyBody }
  | { type: "done"; result: VerifyResult };

function reducer(_state: State, action: Action): State {
  switch (action.type) {
    case "start":
      return { status: "loading" };
    case "fail":
      return { status: "error", message: action.message, last: action.last };
    case "done":
      return { status: "done", result: action.result };
  }
}

export default function Home() {
  const [state, dispatch] = useReducer(reducer, { status: "idle" });
  const resultRef = useRef<HTMLElement>(null);

  // 결과가 나오면 결과 영역을 화면 위로 올려 4구간이 한 화면에 보이게 한다.
  useEffect(() => {
    if (state.status === "done") {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [state]);

  async function run(body: VerifyBody) {
    dispatch({ type: "start" });
    try {
      dispatch({ type: "done", result: await verify(body) });
    } catch (e) {
      dispatch({
        type: "fail",
        message: e instanceof Error ? e.message : "알 수 없는 오류가 났습니다.",
        last: body,
      });
    }
  }

  return (
    // 다크 모드에서도 글자가 보이도록 화면 배경을 직접 정한다.
    <div className="flex-1 bg-zinc-50 text-zinc-900">
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-10 text-lg">
        <header className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold">서울 팩트가드</h1>
          <p className="text-zinc-700">
            AI가 짜 준 서울 여행 일정을 서울관광재단 공식 데이터로 확인합니다.
          </p>
        </header>

        <InputPanel busy={state.status === "loading"} onSubmit={run} />

        <section
          ref={resultRef}
          aria-live="polite"
          className="flex scroll-mt-4 flex-col gap-3"
        >
          {state.status === "idle" && (
            <p className="text-zinc-600">
              예시를 고르거나 일정을 붙여 넣고 [검사]를 누르세요.
            </p>
          )}

          {state.status === "loading" && (
            <div role="status" className="flex flex-col gap-2">
              <p>공식 데이터와 대조하는 중입니다…</p>
              {/* 구간 자리 회색 막대 4개 */}
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className="h-16 animate-pulse rounded-r-xl border-l-8 border-zinc-300 bg-zinc-200"
                />
              ))}
            </div>
          )}

          {state.status === "error" && (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 rounded-xl border border-red-300 bg-red-50 p-5"
            >
              <p className="font-semibold text-red-800">
                검사하지 못했습니다: {state.message}
              </p>
              <button
                type="button"
                onClick={() => run(state.last)}
                className="rounded-lg border border-red-400 px-4 py-2 hover:bg-red-100"
              >
                다시 시도
              </button>
            </div>
          )}

          {state.status === "done" && <Timeline result={state.result} />}
        </section>
      </main>
    </div>
  );
}
