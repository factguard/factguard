"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import type { FixState } from "@/components/FixCards";
import InputPanel from "@/components/InputPanel";
import OptionsBar from "@/components/OptionsBar";
import Timeline from "@/components/Timeline";
import { buildFixBody, fix, verify, type VerifyBody } from "@/lib/api";
import type { FixCandidate, Stop, VerifyResult } from "@/lib/types";
import {
  DEFAULT_PREFS,
  LONG_WAIT_TEXT,
  fixedViewTitle,
  isLongText,
  prefsBody,
  rulesLine,
  stopsFromResult,
  type ChosenPrefs,
} from "@/lib/ui";

type State =
  | { status: "idle" }
  // long: 글로 보낸 긴 일정이면 대기 안내를 띄운다(M4).
  | { status: "loading"; long: boolean }
  | { status: "error"; message: string; last: VerifyBody }
  | {
      status: "done";
      result: VerifyResult;
      // 지금 검사한 일정(고치기에 보낼 stops). 예시면 보낸 stops, 글이면 결과에서 다시 만든 것.
      stops: Stop[];
      fix: FixState | null;
      // [이 일정으로 보기]로 고른 후보. 있으면 결과 영역에 그 recheck를 보여 준다.
      view: FixCandidate | null;
    };

type Action =
  | { type: "start"; long: boolean }
  | { type: "fail"; message: string; last: VerifyBody }
  | { type: "done"; result: VerifyResult; stops: Stop[] }
  | { type: "fix"; fix: FixState }
  | { type: "view"; candidate: FixCandidate | null };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "start":
      return { status: "loading", long: action.long };
    case "fail":
      return { status: "error", message: action.message, last: action.last };
    case "done":
      return {
        status: "done",
        result: action.result,
        stops: action.stops,
        fix: null,
        view: null,
      };
    case "fix":
      // 늦게 온 응답이 다른 검사 결과에 붙지 않게, 결과가 있을 때만 받는다.
      return state.status === "done" ? { ...state, fix: action.fix } : state;
    case "view":
      return state.status === "done"
        ? { ...state, view: action.candidate }
        : state;
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "알 수 없는 오류가 났습니다.";
}

export default function Home() {
  const [state, dispatch] = useReducer(reducer, { status: "idle" });
  const resultRef = useRef<HTMLElement>(null);
  // X2 옵션 바: 고른 여유·걷기와, 다시 검사할 때 쓸 마지막 일정(같은 stops로 prefs만 바꾼다).
  const [prefs, setPrefs] = useState<ChosenPrefs>(DEFAULT_PREFS);
  const [ctx, setCtx] = useState<{ stops: Stop[]; date: string } | null>(null);

  // 보여 주는 결과가 바뀌면(검사 완료, 고친 일정 보기, 원래 일정으로) 결과 영역을 화면 위로 올린다.
  const shown =
    state.status === "done"
      ? (state.view?.recheck ?? state.result)
      : state.status;
  useEffect(() => {
    if (typeof shown === "object") {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [shown]);

  async function run(body: VerifyBody) {
    dispatch({ type: "start", long: isLongText(body) });
    try {
      const result = await verify(body);
      const stops = body.stops ?? stopsFromResult(result);
      setCtx({ stops, date: result.date });
      dispatch({ type: "done", result, stops });
    } catch (e) {
      dispatch({ type: "fail", message: errorText(e), last: body });
    }
  }

  async function runFix(idx: number) {
    if (state.status !== "done") return;
    const body = buildFixBody({
      stops: state.stops,
      date: state.result.date,
      segment_idx: idx,
      prefs: prefsBody(prefs),
    });
    dispatch({ type: "fix", fix: { idx, status: "loading" } });
    try {
      const { candidates, message } = await fix(body);
      dispatch({
        type: "fix",
        fix: { idx, status: "done", candidates, ...(message ? { message } : {}) },
      });
    } catch (e) {
      dispatch({
        type: "fix",
        fix: { idx, status: "error", message: errorText(e) },
      });
    }
  }

  function changePrefs(next: ChosenPrefs) {
    setPrefs(next);
    if (ctx) run({ stops: ctx.stops, date: ctx.date, prefs: prefsBody(next) });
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

        <InputPanel
          busy={state.status === "loading"}
          onSubmit={(body) => run({ ...body, prefs: prefsBody(prefs) })}
        />

        <section
          ref={resultRef}
          aria-live="polite"
          className="flex scroll-mt-4 flex-col gap-3"
        >
          {/* 고친 일정을 보는 중에는 숨긴다(그 결과는 고칠 때의 기준으로 이미 다시 검사됨) */}
          {ctx && !(state.status === "done" && state.view) && (
            <OptionsBar
              value={prefs}
              disabled={state.status === "loading"}
              onChange={changePrefs}
            />
          )}

          {state.status === "idle" && (
            <p className="text-zinc-600">
              예시를 고르거나 일정을 붙여 넣고 [검사]를 누르세요.
            </p>
          )}

          {state.status === "loading" && (
            <div role="status" className="flex flex-col gap-2">
              <p>공식 데이터와 대조하는 중입니다…</p>
              {state.long && <p className="text-zinc-600">{LONG_WAIT_TEXT}</p>}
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

          {state.status === "done" && state.view && (
            <>
              {/* 고친 일정: 서버가 이미 다시 검사한 recheck를 그대로 보여 준다(다시 호출하지 않는다). */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-600 bg-green-50 px-4 py-3">
                <div className="flex flex-col gap-1">
                  <p className="font-semibold">
                    {fixedViewTitle(state.view.date)}
                  </p>
                  <p className="break-words text-zinc-700">{state.view.why}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "view", candidate: null })}
                  className="rounded-lg border border-zinc-500 bg-white px-4 py-2 font-semibold hover:bg-zinc-100"
                >
                  원래 일정으로
                </button>
              </div>
              <Timeline result={state.view.recheck} />
            </>
          )}

          {state.status === "done" && !state.view && (
            <Timeline
              result={state.result}
              onFix={runFix}
              fix={state.fix}
              onView={(candidate) => dispatch({ type: "view", candidate })}
            />
          )}
        </section>

        {/* 판정 기준(시연 중 질문에 바로 답하도록 항상 보인다) */}
        <footer className="border-t border-zinc-200 pt-4 text-base text-zinc-600">
          {rulesLine(prefs)}
        </footer>
      </main>
    </div>
  );
}
