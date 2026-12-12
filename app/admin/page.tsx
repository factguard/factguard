"use client";

import { useState, useSyncExternalStore } from "react";
import placesJson from "@/data/places.json";
import {
  adminAddException,
  adminBacklogCsv,
  adminDeleteException,
  adminListExceptions,
} from "@/lib/api";
import type { Exception, PlaceEntry } from "@/lib/types";
import {
  MCP_TOOLS,
  adminPlaceOptions,
  buildExceptionBody,
  exceptionLine,
  mcpUrl,
  type ExceptionForm,
} from "@/lib/ui";

// 운영자 화면(P7). 관리자 키는 이 화면의 상태에만 두고 어디에도 저장하지 않는다.
// 장소 목록은 data/places.json(실행 중에 바뀌지 않는 파일)에서 cid가 있는 것만 쓴다.
const PLACES = placesJson as PlaceEntry[];
const OPTIONS = adminPlaceOptions(PLACES);

const EMPTY_FORM: ExceptionForm = {
  cid: OPTIONS[0]?.cid ?? "",
  date: "2026-12-14",
  kind: "closed",
  open: "",
  close: "",
  last_entry: "",
  note: "",
};

type ListState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; items: Exception[] };

const noSubscribe = () => () => {};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "알 수 없는 오류가 났습니다.";
}

const input = "rounded-lg border border-zinc-400 bg-white px-3 py-2";
const button =
  "rounded-lg border border-zinc-500 bg-white px-4 py-2 font-semibold hover:bg-zinc-100 disabled:opacity-50";

export default function AdminPage() {
  const [key, setKey] = useState("");
  const [list, setList] = useState<ListState>({ status: "idle" });
  const [form, setForm] = useState<ExceptionForm>(EMPTY_FORM);
  const [formMsg, setFormMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  // 서버에서 그릴 때는 주소를 모르므로 빈 값, 브라우저에서 현재 주소.
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );

  const hasKey = key.trim().length > 0;

  async function load() {
    setList({ status: "loading" });
    try {
      setList({ status: "done", items: await adminListExceptions(key) });
    } catch (e) {
      setList({ status: "error", message: errorText(e) });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const built = buildExceptionBody(form);
    if (!built.ok) {
      setFormMsg({ ok: false, text: built.message });
      return;
    }
    setBusy(true);
    setFormMsg(null);
    try {
      await adminAddException(key, built.body);
      setFormMsg({ ok: true, text: "등록했습니다." });
      await load();
    } catch (err) {
      setFormMsg({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await adminDeleteException(key, id);
      await load();
    } catch (err) {
      setList({ status: "error", message: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  async function downloadCsv() {
    setCsvMsg(null);
    try {
      const blob = await adminBacklogCsv(key);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "backlog.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setCsvMsg(errorText(err));
    }
  }

  // 폼을 고치면 지난 등록 결과 문장은 지운다.
  const set = <K extends keyof ExceptionForm>(k: K, v: ExceptionForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFormMsg(null);
  };

  return (
    <div className="flex-1 bg-zinc-50 text-zinc-900">
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-10 text-lg">
        <header className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold">서울 팩트가드 · 운영자</h1>
          <p className="text-zinc-700">
            임시 휴관·시간 변경을 등록하면 다음 검사부터 바로 반영됩니다.
          </p>
        </header>

        {/* 관리자 키 */}
        <section className="flex flex-wrap items-end gap-3 rounded-xl border border-zinc-300 bg-white p-6">
          <label className="flex flex-col gap-2">
            <span className="font-semibold">관리자 키</span>
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className={input}
            />
          </label>
          <button
            type="button"
            onClick={load}
            disabled={!hasKey || list.status === "loading"}
            className={button}
          >
            등록 목록 불러오기
          </button>
          <span className="text-base text-zinc-600">
            키는 이 화면에만 있고 저장하지 않습니다.
          </span>
        </section>

        {/* 등록 폼 */}
        <form
          onSubmit={submit}
          className="flex flex-col gap-4 rounded-xl border border-zinc-300 bg-white p-6"
        >
          <h2 className="text-xl font-bold">임시 휴관 등록</h2>
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-2">
              <span className="font-semibold">장소</span>
              <select
                value={form.cid}
                onChange={(e) => set("cid", e.target.value)}
                className={input}
              >
                {OPTIONS.map((o) => (
                  <option key={o.cid} value={o.cid}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-2">
              <span className="font-semibold">날짜</span>
              <input
                type="date"
                value={form.date}
                onChange={(e) => set("date", e.target.value)}
                className={input}
              />
            </label>
            <fieldset className="flex flex-col gap-2">
              <legend className="font-semibold">종류</legend>
              <div className="flex gap-4 py-2">
                {(
                  [
                    ["closed", "휴관"],
                    ["hours", "시간 변경"],
                  ] as const
                ).map(([v, label]) => (
                  <label key={v} className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="kind"
                      value={v}
                      checked={form.kind === v}
                      onChange={() => set("kind", v)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          {form.kind === "hours" && (
            <div className="flex flex-wrap gap-4">
              {(
                [
                  ["open", "여는 시각"],
                  ["close", "닫는 시각"],
                  ["last_entry", "입장 마감(선택)"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="flex flex-col gap-2">
                  <span className="font-semibold">{label}</span>
                  <input
                    type="time"
                    value={form[k]}
                    onChange={(e) => set(k, e.target.value)}
                    className={input}
                  />
                </label>
              ))}
            </div>
          )}

          <label className="flex flex-col gap-2">
            <span className="font-semibold">메모(선택)</span>
            <input
              type="text"
              value={form.note}
              onChange={(e) => set("note", e.target.value)}
              maxLength={200}
              placeholder="예) 시설 점검으로 임시 휴관"
              className={input}
            />
          </label>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              disabled={!hasKey || busy}
              className="rounded-lg bg-zinc-900 px-8 py-3 font-semibold text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-400"
            >
              등록
            </button>
            {formMsg && (
              <span
                role={formMsg.ok ? "status" : "alert"}
                className={
                  formMsg.ok
                    ? "font-semibold text-green-800"
                    : "font-semibold text-red-800"
                }
              >
                {formMsg.text}
              </span>
            )}
          </div>
        </form>

        {/* 등록 목록 */}
        <section
          aria-live="polite"
          className="flex flex-col gap-3 rounded-xl border border-zinc-300 bg-white p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">등록 목록</h2>
            <button
              type="button"
              onClick={downloadCsv}
              disabled={!hasKey}
              className={button}
            >
              보강 목록 CSV 내려받기
            </button>
          </div>
          {csvMsg && (
            <p role="alert" className="font-semibold text-red-800">
              CSV를 내려받지 못했습니다: {csvMsg}
            </p>
          )}
          {list.status === "idle" && (
            <p className="text-zinc-600">
              관리자 키를 넣고 [등록 목록 불러오기]를 누르세요.
            </p>
          )}
          {list.status === "loading" && <p role="status">불러오는 중입니다…</p>}
          {list.status === "error" && (
            <p role="alert" className="font-semibold text-red-800">
              {list.message}
            </p>
          )}
          {list.status === "done" && list.items.length === 0 && (
            <p className="text-zinc-600">등록된 임시 휴관이 없습니다.</p>
          )}
          {list.status === "done" && list.items.length > 0 && (
            <ul className="flex flex-col gap-2">
              {list.items.map((e) => (
                <li
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 px-4 py-2"
                >
                  <span className="break-words">
                    {exceptionLine(e, PLACES)}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(e.id)}
                    disabled={busy}
                    className="rounded-lg border border-red-500 px-3 py-1 font-semibold text-red-800 hover:bg-red-50 disabled:opacity-50"
                  >
                    삭제
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* MCP 연결 */}
        <section className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-zinc-100 p-4 text-base">
          <h2 className="font-bold">MCP 연결</h2>
          <p>
            주소{" "}
            <code className="break-all rounded bg-white px-2 py-0.5">
              {mcpUrl(origin)}
            </code>
          </p>
          <ul className="flex flex-col gap-1">
            {MCP_TOOLS.map((t) => (
              <li key={t.name}>
                <code className="rounded bg-white px-1">{t.name}</code> —{" "}
                {t.desc}
              </li>
            ))}
          </ul>
          <p className="text-zinc-700">
            이 화면의 판정과 MCP 도구는 같은 함수를 씁니다.
          </p>
        </section>
      </main>
    </div>
  );
}
