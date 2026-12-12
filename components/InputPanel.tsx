"use client";

import { useState } from "react";
import type { Stop } from "@/lib/types";
import { buildVerifyBody, type VerifyBody } from "@/lib/api";
import { LIMITS } from "@/lib/engine/config";
import { DATE_IGNORED_HINT } from "@/lib/ui";
import { INJECTION_SAMPLE, SAMPLES, stopsToText } from "@/lib/samples";

const DEFAULT_DATE = "2026-12-14";

type Props = { busy: boolean; onSubmit: (body: VerifyBody) => void };

export default function InputPanel({ busy, onSubmit }: Props) {
  const [text, setText] = useState("");
  const [date, setDate] = useState(DEFAULT_DATE);
  // 예시를 고르면 stops를 그대로 보낸다. 사용자가 글을 고치면 글(text)로 보낸다.
  const [stops, setStops] = useState<Stop[] | null>(null);

  const tooLong = text.length > LIMITS.MAX_TEXT;
  const canSubmit =
    !busy &&
    text.trim().length > 0 &&
    !tooLong &&
    /^\d{4}-\d{2}-\d{2}$/.test(date);

  function pickSample(id: string) {
    const s = SAMPLES.find((x) => x.id === id);
    if (!s) return;
    setStops(s.stops);
    setText(stopsToText(s.stops));
    setDate(s.date);
  }

  function pickInjection() {
    setStops(null);
    setText(INJECTION_SAMPLE.text);
    setDate(INJECTION_SAMPLE.date);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit(buildVerifyBody({ text, stops, date }));
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-xl border border-zinc-300 bg-white p-6"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold">예시</span>
        {SAMPLES.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => pickSample(s.id)}
            disabled={busy}
            className="rounded-lg border border-zinc-400 px-4 py-2 hover:bg-zinc-100 disabled:opacity-50"
          >
            {s.label}
          </button>
        ))}
        {/* 글 입력칸을 I-02 문장으로 채우기만 한다. 검사는 [검사]를 눌러야 한다. */}
        <button
          type="button"
          onClick={pickInjection}
          disabled={busy}
          className="rounded-lg border border-dashed border-red-500 px-4 py-2 text-red-800 hover:bg-red-50 disabled:opacity-50"
        >
          {INJECTION_SAMPLE.label}
        </button>
      </div>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">일정 붙여 넣기</span>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStops(null);
          }}
          rows={8}
          placeholder={
            "다른 AI가 짜 준 서울 여행 일정을 그대로 붙여 넣으세요.\n예) 10:00 창덕궁 2시간 → 12:30 인사동 점심 → 15:40 경복궁"
          }
          className="rounded-lg border border-zinc-400 p-3 leading-relaxed"
          aria-describedby="text-count"
        />
        <span
          id="text-count"
          className={tooLong ? "font-semibold text-red-700" : "text-zinc-600"}
        >
          {text.length.toLocaleString()} / {LIMITS.MAX_TEXT.toLocaleString()}자
          {tooLong && " — 글이 너무 깁니다. 줄여 주세요."}
          {stops && " · 예시 일정(장소 목록)으로 검사합니다"}
        </span>
      </label>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-2">
          <span className="font-semibold">방문 날짜</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-zinc-400 px-3 py-2"
            required
            aria-describedby="date-hint"
          />
          <span id="date-hint" className="text-base text-zinc-600">
            {DATE_IGNORED_HINT}
          </span>
        </label>
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-lg bg-zinc-900 px-8 py-3 font-semibold text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-400"
        >
          {busy ? "검사 중…" : "검사"}
        </button>
      </div>
    </form>
  );
}
