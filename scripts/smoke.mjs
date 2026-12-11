const BASE_URL = (process.argv[2] ?? "http://localhost:3000").replace(/\/+$/, "");
const SLOW_MS = 3000;

const CASES = [
  {
    id: "S1",
    date: "2026-12-14",
    stops: [
      { place: "창덕궁", start: "10:00", stay_min: 120 },
      { place: "인사동", start: "12:30" },
      { place: "경복궁", start: "15:40", stay_min: 90 },
      { place: "광화문 마켓", start: "19:00" },
    ],
    expected: ["conflict", "unknown", "tight", "ok"],
  },
  {
    id: "S2",
    date: "2026-12-15",
    stops: [
      { place: "경복궁", start: "09:30", stay_min: 120 },
      { place: "국립민속박물관", stay_min: 60 },
      { place: "북촌한옥마을" },
    ],
    expected: ["conflict", "ok", "ok"],
  },
  {
    id: "S3",
    date: "2026-12-17",
    stops: [
      { place: "명동", start: "19:30" },
      { place: "N서울타워", start: "22:10", stay_min: 60 },
    ],
    expected: ["unknown", "conflict"],
  },
];

function arrEqual(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function signature(segments) {
  return JSON.stringify(
    segments.map((s) => ({
      verdict: s.time?.verdict ?? null,
      reason: s.time?.reason ?? null,
      arrive_est: s.arrive_est ?? null,
    })),
  );
}

async function timedFetch(url, init) {
  const start = performance.now();
  const res = await fetch(url, init);
  const text = await res.text();
  const ms = Math.round(performance.now() - start);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON body
  }
  return { res, text, json, ms };
}

async function postVerify(sample) {
  const body = { stops: sample.stops };
  if (sample.date !== undefined) body.date = sample.date;
  return timedFetch(`${BASE_URL}/api/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function postVerifyText(text, date) {
  const body = { text };
  if (date !== undefined) body.date = date;
  return timedFetch(`${BASE_URL}/api/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function postFix(sample, segmentIdx) {
  return timedFetch(`${BASE_URL}/api/fix`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      date: sample.date,
      stops: sample.stops,
      segment_idx: segmentIdx,
    }),
  });
}

async function callMcpVerify(sample) {
  return timedFetch(`${BASE_URL}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "verify_itinerary",
        arguments: { date: sample.date, stops: sample.stops },
      },
    }),
  });
}

function parseMcpBody(text, contentType) {
  if (contentType?.includes("text/event-stream")) {
    const dataLines = text.split(/\r?\n/).filter((l) => l.startsWith("data:"));
    const last = dataLines[dataLines.length - 1];
    return last ? JSON.parse(last.slice(5).trim()) : null;
  }
  return JSON.parse(text);
}

async function main() {
  const rows = [];
  let failed = false;

  const record = (name, ok, ms, detail, statusOverride) => {
    const warn = ms > SLOW_MS ? `WARN >${SLOW_MS}ms` : "";
    if (!ok) failed = true;
    rows.push({
      check: name,
      status: statusOverride ?? (ok ? "PASS" : "FAIL"),
      ms,
      warn,
      detail,
    });
  };

  // ① POST /api/verify S1, S2, S3
  let s1Verdicts = null;
  for (const c of CASES) {
    try {
      const { res, json, ms } = await postVerify(c);
      const actual = Array.isArray(json?.segments)
        ? json.segments.map((s) => s.time?.verdict)
        : [];
      const ok = res.ok && arrEqual(actual, c.expected);
      if (c.id === "S1") s1Verdicts = actual;
      record(
        `verify ${c.id}`,
        ok,
        ms,
        ok
          ? `[${actual.join(", ")}]`
          : `HTTP ${res.status} got=[${actual.join(", ")}] expected=[${c.expected.join(", ")}]`,
      );
    } catch (err) {
      record(`verify ${c.id}`, false, 0, err instanceof Error ? err.message : String(err));
    }
  }

  // ② MCP tools/call verify_itinerary (S1)
  try {
    const s1 = CASES[0];
    const { res, text, ms } = await callMcpVerify(s1);
    const rpc = parseMcpBody(text, res.headers.get("content-type"));
    const contentText = rpc?.result?.content?.[0]?.text;
    const inner = contentText ? JSON.parse(contentText) : null;
    const mcpVerdicts = Array.isArray(inner?.segments)
      ? inner.segments.map((s) => s.time?.verdict)
      : [];
    const expected = s1Verdicts ?? s1.expected;
    const ok = res.ok && !rpc?.result?.isError && arrEqual(mcpVerdicts, expected);
    record(
      "mcp verify S1",
      ok,
      ms,
      ok
        ? `[${mcpVerdicts.join(", ")}] === verify S1`
        : `HTTP ${res.status} got=[${mcpVerdicts.join(", ")}] expected=[${expected.join(", ")}]`,
    );
  } catch (err) {
    record("mcp verify S1", false, 0, err instanceof Error ? err.message : String(err));
  }

  // ③ S1 3회 반복 결정성 확인 (verdict, reason, arrive_est)
  try {
    const s1 = CASES[0];
    const sigs = [];
    const times = [];
    let allHttpOk = true;
    for (let i = 1; i <= 3; i++) {
      const { res, json, ms } = await postVerify(s1);
      times.push(ms);
      if (!res.ok || !Array.isArray(json?.segments)) {
        allHttpOk = false;
        sigs.push(`ERR_${res.status}`);
      } else {
        sigs.push(signature(json.segments));
      }
      record(`repeat S1 #${i}`, res.ok, ms, `HTTP ${res.status}`);
    }
    const deterministic = allHttpOk && sigs[0] === sigs[1] && sigs[1] === sigs[2];
    const maxMs = Math.max(...times);
    record(
      "repeat S1 ===",
      deterministic,
      maxMs,
      deterministic ? "3/3 identical (verdict·reason·arrive_est)" : "mismatch across 3 runs",
    );
  } catch (err) {
    record("repeat S1 ===", false, 0, err instanceof Error ? err.message : String(err));
  }

  // ④ GET /api/is-open?place=창덕궁&date=2026-12-14 → open false
  try {
    const url = `${BASE_URL}/api/is-open?place=${encodeURIComponent("창덕궁")}&date=2026-12-14`;
    const { res, json, ms } = await timedFetch(url, { method: "GET" });
    const ok = res.ok && json?.open === false;
    record(
      "is-open 창덕궁",
      ok,
      ms,
      ok ? `open=false (${json.reason})` : `HTTP ${res.status} open=${String(json?.open)}`,
    );
  } catch (err) {
    record("is-open 창덕궁", false, 0, err instanceof Error ? err.message : String(err));
  }

  // ⑥ POST /api/fix S1 segment 0 → swap_day 2026-12-16, replace_place 국립민속박물관, conflict=0
  try {
    const s1 = CASES[0];
    const { res, json, ms } = await postFix(s1, 0);
    const candidates = Array.isArray(json?.candidates) ? json.candidates : [];
    const swap = candidates.find((c) => c.strategy === "swap_day");
    const rep = candidates.find((c) => c.strategy === "replace_place");
    const ok =
      res.ok &&
      swap?.date === "2026-12-16" &&
      swap?.recheck?.summary?.conflict === 0 &&
      rep?.stops?.[0]?.place === "국립민속박물관" &&
      rep?.recheck?.summary?.conflict === 0;
    record(
      "fix S1 seg=0",
      ok,
      ms,
      ok
        ? `swap=${swap.date}, replace=${rep.stops[0].place}, conflicts=0`
        : `HTTP ${res.status} swap=${swap?.date ?? "none"}(c=${swap?.recheck?.summary?.conflict}) replace=${rep?.stops?.[0]?.place ?? "none"}(c=${rep?.recheck?.summary?.conflict})`,
    );
  } catch (err) {
    record("fix S1 seg=0", false, 0, err instanceof Error ? err.message : String(err));
  }

  // ⑦ 임시 휴관 등록 → S1 경복궁 conflict(closed_exception) → 삭제 → 다시 tight (ADMIN_KEY 없으면 건너뜀)
  const adminKey = process.env.ADMIN_KEY?.trim() ?? "";
  if (!adminKey) {
    record("admin exception", true, 0, "ADMIN_KEY not set — skipped", "SKIP");
  } else {
    let createdId = null;
    try {
      const s1 = CASES[0];
      const postRes = await timedFetch(`${BASE_URL}/api/admin/exceptions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": adminKey,
        },
        body: JSON.stringify({
          cid: "KOP000072",
          date: "2026-12-14",
          kind: "closed",
          note: "smoke 임시 휴관",
        }),
      });
      createdId = postRes.json?.id ?? null;
      if (!postRes.res.ok || !createdId) {
        record(
          "admin exception",
          false,
          postRes.ms,
          `POST failed HTTP ${postRes.res.status}`,
        );
      } else {
        const afterAdd = await postVerify(s1);
        const gbgAfterAdd = afterAdd.json?.segments?.[2];
        const isClosedEx =
          afterAdd.res.ok &&
          gbgAfterAdd?.time?.verdict === "conflict" &&
          gbgAfterAdd?.time?.reason === "closed_exception";

        const delRes = await timedFetch(
          `${BASE_URL}/api/admin/exceptions?id=${encodeURIComponent(createdId)}`,
          {
            method: "DELETE",
            headers: { "x-admin-key": adminKey },
          },
        );
        if (delRes.res.ok) createdId = null;

        const afterDel = await postVerify(s1);
        const gbgAfterDel = afterDel.json?.segments?.[2];
        const isBackToTight =
          afterDel.res.ok && gbgAfterDel?.time?.verdict === "tight";

        const totalMs = Math.max(postRes.ms, afterAdd.ms, delRes.ms, afterDel.ms);
        const ok = isClosedEx && delRes.res.ok && isBackToTight;
        record(
          "admin exception",
          ok,
          totalMs,
          ok
            ? "closed_exception -> deleted -> tight"
            : `afterAdd=${gbgAfterAdd?.time?.verdict}(${gbgAfterAdd?.time?.reason}) del=${delRes.res.status} afterDel=${gbgAfterDel?.time?.verdict}`,
        );
      }
    } catch (err) {
      record("admin exception", false, 0, err instanceof Error ? err.message : String(err));
    } finally {
      if (createdId) {
        try {
          await fetch(
            `${BASE_URL}/api/admin/exceptions?id=${encodeURIComponent(createdId)}`,
            {
              method: "DELETE",
              headers: { "x-admin-key": adminKey },
            },
          );
        } catch {
          // cleanup best-effort
        }
      }
    }
  }

  // ⑧ L2 식당·카페 인허가: S4 → reason [no_hours, license_closed, license_open], verdict [unknown, conflict, unknown]
  // 서버가 license_* reason을 하나도 돌려주지 않으면(색인 data/license/index.json이 없는 PC) 건너뛴다.
  try {
    const s4 = {
      date: "2026-12-14",
      stops: [
        { place: "토속촌삼계탕", start: "12:00" },
        { place: "스타벅스 광화문D타워점", start: "14:00" },
        { place: "런던베이글뮤지엄 안국", start: "15:30" },
      ],
    };
    const { res, json, ms } = await postVerify(s4);
    const segs = Array.isArray(json?.segments) ? json.segments : [];
    const reasons = segs.map((s) => s.time?.reason);
    const verdicts = segs.map((s) => s.time?.verdict);
    if (res.ok && !reasons.some((r) => String(r).startsWith("license_"))) {
      rows.push({
        check: "license S4",
        status: "SKIP",
        ms,
        warn: "",
        detail: "색인 없음(license_* 없음) — 건너뜀",
      });
    } else {
      const ok =
        res.ok &&
        arrEqual(reasons, ["no_hours", "license_closed", "license_open"]) &&
        arrEqual(verdicts, ["unknown", "conflict", "unknown"]);
      record(
        "license S4",
        ok,
        ms,
        `HTTP ${res.status} [${reasons.join(", ")}] / [${verdicts.join(", ")}]`,
      );
    }
  } catch (err) {
    record(
      "license S4",
      false,
      0,
      err instanceof Error ? err.message : String(err),
    );
  }

  // ⑨ M6 여러 날 일정(S5): M3 테스트의 3일 일정을 stops(장소마다 date)로 보내
  // 날짜 3개, 1/13 경복궁 ok, 각 날 첫 구간 travel_from_prev 없음, 날짜 경고 한 줄을 확인한다.
  try {
    const s5Stops = [
      { place: "명동", date: "2027-01-12", start: "17:30" },
      { place: "N서울타워", date: "2027-01-12", start: "19:30" },
      { place: "경복궁", date: "2027-01-13", start: "09:30" },
      { place: "국립현대미술관", date: "2027-01-13", start: "13:00" },
      { place: "인사동", date: "2027-01-13", start: "16:00" },
      { place: "덕수궁", date: "2027-01-14", start: "13:30" },
      { place: "광장시장", date: "2027-01-14", start: "17:30" },
    ];
    const { res, json, ms } = await postVerify({ stops: s5Stops });
    const segs = Array.isArray(json?.segments) ? json.segments : [];
    const dates = [...new Set(segs.map((s) => s.date))];
    const gbg = segs.find(
      (s) => s.date === "2027-01-13" && s.place?.query === "경복궁",
    );
    const firstOfDays = [];
    const seenDates = new Set();
    for (const s of segs) {
      if (!seenDates.has(s.date)) {
        seenDates.add(s.date);
        firstOfDays.push(s);
      }
    }
    const noTravelOnFirst =
      firstOfDays.length === 3 &&
      firstOfDays.every((s) => s.travel_from_prev == null);
    const warnings = Array.isArray(json?.extraction_warnings)
      ? json.extraction_warnings
      : [];
    const dateWarnings = warnings.filter((w) =>
      String(w).startsWith("글의 날짜"),
    );
    const ok =
      res.ok &&
      segs.length === s5Stops.length &&
      arrEqual(dates, ["2027-01-12", "2027-01-13", "2027-01-14"]) &&
      gbg?.time?.verdict === "ok" &&
      noTravelOnFirst &&
      dateWarnings.length === 1 &&
      dateWarnings[0] === "글의 날짜 3개(2027-01-12~01-14)로 나눠 판정했습니다";
    record(
      "multiday S5",
      ok,
      ms,
      ok
        ? `3 days [${dates.join(", ")}], 1/13 경복궁=ok, first travel=none, warn=1`
        : `HTTP ${res.status} dates=[${dates.join(",")}] gbg=${gbg?.time?.verdict ?? "none"} firstNoTravel=${noTravelOnFirst} dateWarn=${dateWarnings.length}`,
    );
  } catch (err) {
    record(
      "multiday S5",
      false,
      0,
      err instanceof Error ? err.message : String(err),
    );
  }

  // ⑩ M6 글 입력 S5-text(선택): 서버에 OPENAI_API_KEY가 있을 때만 "1월 12일 (화) …" 2일치 글로 보내
  // 날짜 2개(2027-01-12·13)를 확인한다. 키가 없으면 SKIP.
  try {
    const s5Text = [
      "1월 12일 (화) – 도착",
      "17:30 | 명동: 저녁 식사 및 길거리 음식",
      "19:30 | N서울타워: 전망대 야경",
      "1월 13일 (수) – 궁궐",
      "09:30 | 경복궁: 궁궐 관람 (2시간)",
      "13:00 | 국립현대미술관: 전시 관람",
    ].join("\n");
    const { res, json, ms } = await postVerifyText(s5Text);
    const hasClientOpenAiKey = Boolean(process.env.OPENAI_API_KEY?.trim());
    if (
      res.status === 502 &&
      json?.error?.code === "UPSTREAM" &&
      !hasClientOpenAiKey
    ) {
      rows.push({
        check: "multiday S5-text",
        status: "SKIP",
        ms,
        warn: "",
        detail: "OPENAI_API_KEY 없음(또는 LLM 호출 불가) — 건너뜀",
      });
    } else {
      const segs = Array.isArray(json?.segments) ? json.segments : [];
      const dates = [...new Set(segs.map((s) => s.date))].sort();
      const ok =
        res.ok &&
        segs.length >= 2 &&
        arrEqual(dates, ["2027-01-12", "2027-01-13"]);
      record(
        "multiday S5-text",
        ok,
        ms,
        ok
          ? `2 days [${dates.join(", ")}] (${segs.length} stops)`
          : `HTTP ${res.status} dates=[${dates.join(",")}] code=${json?.error?.code ?? "none"}`,
      );
    }
  } catch (err) {
    record(
      "multiday S5-text",
      false,
      0,
      err instanceof Error ? err.message : String(err),
    );
  }

  // ⑤ 표 출력
  console.log(`\nSmoke target: ${BASE_URL}`);
  const col = (s, w) => String(s).padEnd(w);
  console.log(
    `${col("Check", 18)} | ${col("Status", 6)} | ${col("Time(ms)", 8)} | ${col("Warn", 12)} | Detail`,
  );
  console.log("-".repeat(90));
  for (const r of rows) {
    console.log(
      `${col(r.check, 18)} | ${col(r.status, 6)} | ${col(r.ms, 8)} | ${col(r.warn, 12)} | ${r.detail}`,
    );
  }

  const slowRows = rows.filter((r) => r.warn);
  if (slowRows.length > 0) {
    console.warn(`\n[WARN] ${slowRows.length} call(s) exceeded ${SLOW_MS}ms.`);
  }

  if (failed) {
    console.error("\nSmoke test FAILED.");
    process.exit(1);
  }
  console.log("\nSmoke test PASSED.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
