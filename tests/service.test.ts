import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  isOpenByName,
  ServiceError,
  suggestFix,
  verify,
  type VerifyDeps,
  type VerifyDayInput,
} from "@/lib/service";
import { logVerdicts } from "@/lib/store/log";
import type { EngineSegment, Linked, OfficialPlace, Stop, VerifyResult } from "@/lib/types";
import { weekdayOf } from "@/lib/engine/checkOpen";
import { LIMITS, TIMEOUT_MS } from "@/lib/engine/config";
import { POST as mcpPost } from "@/app/api/mcp/route";

function makeOfficial(cid: string, name_ko: string, fetched_at: string): OfficialPlace {
  return {
    cid,
    name_ko,
    hours_raw: "09:00~18:00",
    closed_raw: null,
    business_raw: null,
    lat: 37.57,
    lng: 126.97,
    fetched_at,
  };
}

function makeFakeVerifyDay(calls: VerifyDayInput[]) {
  return (input: VerifyDayInput): EngineSegment[] => {
    calls.push(input);
    const wd = weekdayOf(input.date);
    return input.items.map((item, i) => ({
      idx: i,
      place: {
        query: item.stop.place,
        ...(item.linked.cid ? { cid: item.linked.cid } : {}),
        ...(item.linked.name_ko ? { name_ko: item.linked.name_ko } : {}),
        match: item.linked.match,
      },
      date: input.date,
      weekday: wd,
      ...(item.stop.start ? { planned_start: item.stop.start } : {}),
      stay_min: item.stop.stay_min ?? 60,
      stay_src: item.stop.stay_min ? "given" : "default",
      fact: {
        verdict: "confirmed",
        source: {
          ...(item.linked.cid ? { cid: item.linked.cid } : {}),
          label: "서울관광재단 서울관광 MCP",
          as_of: item.official?.fetched_at?.slice(0, 10),
        },
      },
      time: {
        verdict: item.stop.place === "창덕궁" ? "conflict" : "ok",
        reason: item.stop.place === "창덕궁" ? "closed_weekday" : "ok_confirmed",
      },
      fix_hint: item.stop.place === "창덕궁",
      params: { place: item.linked.name_ko ?? item.stop.place, weekday: wd },
    }));
  };
}

describe("lib/service verify()", () => {
  it("날짜가 다른 stops는 날짜별로 따로 verifyDay를 부르고 extraction_warnings·전체 idx를 맞춘다", async () => {
    const dayCalls: VerifyDayInput[] = [];
    const logSpy = vi.fn();

    const deps: VerifyDeps = {
      linkPlace: async (q): Promise<Linked> => ({
        query: q,
        cid: `CID_${q}`,
        name_ko: q,
        match: "alias",
      }),
      getPlace: async (cid) => ({
        place: makeOfficial(cid, cid, "2026-12-08T10:00:00.000Z"),
        mode: "live",
      }),
      loadAnswers: () => [],
      loadHolidays: () => [],
      loadExceptions: () => [],
      verifyDay: makeFakeVerifyDay(dayCalls),
      logVerdicts: logSpy,
    };

    const stops: Stop[] = [
      { place: "경복궁", start: "10:00" },
      { place: "창덕궁", date: "2026-12-15", start: "11:00" },
      { place: "덕수궁", start: "14:00" },
      { place: "남산서울타워", date: "2026-12-15", start: "18:00" },
    ];

    const res = await verify({ stops, date: "2026-12-14", client: "web", lang: "ko" }, deps);

    expect(dayCalls).toHaveLength(2);
    expect(dayCalls[0].date).toBe("2026-12-14");
    expect(dayCalls[0].items.map((it) => it.stop.place)).toEqual(["경복궁", "덕수궁"]);
    expect(dayCalls[1].date).toBe("2026-12-15");
    expect(dayCalls[1].items.map((it) => it.stop.place)).toEqual(["창덕궁", "남산서울타워"]);

    expect(res.date).toBe("2026-12-14");
    expect(res.weekday).toBe("mon");
    expect(res.segments.map((s) => s.idx)).toEqual([0, 1, 2, 3]);
    expect(res.segments.map((s) => s.date)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-14",
      "2026-12-15",
    ]);
    expect(res.extraction_warnings).toContain("글의 날짜(2026-12-15)로 판정했습니다");
    expect(res.summary).toEqual({ ok: 3, tight: 0, conflict: 1, unknown: 0 });
    expect(res.next).toBeTruthy();
    expect("params" in res.segments[0]).toBe(false);
    expect(logSpy).toHaveBeenCalledWith(res, "web");
  });

  it("mode는 snapshot > cache > live 우선순위로 합치고 data_as_of는 가장 이른 fetched_at 날짜를 쓴다", async () => {
    const baseDeps = (modes: Record<string, "live" | "cache" | "snapshot">): VerifyDeps => ({
      linkPlace: async (q): Promise<Linked> => ({
        query: q,
        cid: q,
        name_ko: q,
        match: "alias",
      }),
      getPlace: async (cid) => ({
        place: makeOfficial(
          cid,
          cid,
          cid === "A" ? "2026-12-09T05:00:00.000Z" : "2026-12-05T12:00:00.000Z",
        ),
        mode: modes[cid],
      }),
      loadAnswers: () => [],
      loadHolidays: () => [],
      loadExceptions: () => [],
      logVerdicts: () => {},
    });

    const stops: Stop[] = [{ place: "A" }, { place: "B" }];

    const rSnapshot = await verify(
      { stops, date: "2026-12-14", client: "mcp" },
      baseDeps({ A: "live", B: "snapshot" }),
    );
    expect(rSnapshot.mode).toBe("snapshot");
    expect(rSnapshot.data_as_of).toBe("2026-12-05");

    const rCache = await verify(
      { stops, date: "2026-12-14", client: "mcp" },
      baseDeps({ A: "live", B: "cache" }),
    );
    expect(rCache.mode).toBe("cache");

    const rLive = await verify(
      { stops, date: "2026-12-14", client: "mcp" },
      baseDeps({ A: "live", B: "live" }),
    );
    expect(rLive.mode).toBe("live");
  });

  it("stops가 같은 날짜에 13개이면 TOO_LONG('하루에 12곳까지') 오류를 던진다", async () => {
    const stops: Stop[] = Array.from({ length: 13 }, (_, i) => ({ place: `장소${i + 1}` }));

    await expect(
      verify({ stops, date: "2026-12-14", client: "web" }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ServiceError &&
        err.code === "TOO_LONG" &&
        err.message.includes("하루에 12곳까지"),
    );

    // date 생략과 명시적 date가 같은 날로 합쳐져 13곳이 되는 경우도 차단
    const mixedStops: Stop[] = [
      ...Array.from({ length: 6 }, (_, i) => ({ place: `장소A${i + 1}` })),
      ...Array.from({ length: 7 }, (_, i) => ({ place: `장소B${i + 1}`, date: "2026-12-14" })),
    ];
    await expect(
      verify({ stops: mixedStops, date: "2026-12-14", client: "web" }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ServiceError &&
        err.code === "TOO_LONG" &&
        err.message.includes("하루에 12곳까지"),
    );
  });

  it("여러 날로 나뉜 일정은 하루 12곳·전체 60곳까지 허용하고 61곳은 TOO_LONG 오류를 던진다", async () => {
    const fastDeps: VerifyDeps = {
      linkPlace: async (q): Promise<Linked> => ({ query: q, cid: `CID_${q}`, name_ko: q, match: "alias" }),
      getPlace: async (cid) => ({ place: makeOfficial(cid, cid, "2026-12-08T10:00:00.000Z"), mode: "live" }),
      loadAnswers: () => [],
      loadHolidays: () => [],
      loadExceptions: () => [],
      loadLicenseIndex: () => null,
      verifyDay: makeFakeVerifyDay([]),
      logVerdicts: () => {},
    };

    const days5 = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
    const stops60: Stop[] = days5.flatMap((d) =>
      Array.from({ length: 12 }, (_, i) => ({ place: `장소_${d}_${i + 1}`, date: d })),
    );
    const res60 = await verify({ stops: stops60, date: "2026-12-14", client: "web" }, fastDeps);
    expect(res60.segments).toHaveLength(60);

    const stops61: Stop[] = [...stops60, { place: "장소_61", date: "2026-12-19" }];
    await expect(
      verify({ stops: stops61, date: "2026-12-14", client: "web" }, fastDeps),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ServiceError && err.code === "TOO_LONG",
    );
  });

  it("M2 config 기준값과 MCP tools 스키마 제한값이 일치한다", async () => {
    expect(LIMITS.MAX_STOPS).toBe(60);
    expect(LIMITS.MAX_STOPS_PER_DAY).toBe(12);
    expect(LIMITS.STAY_MIN).toBe(5);
    expect(LIMITS.STAY_MAX).toBe(720);
    expect(TIMEOUT_MS.LLM).toBe(25000);

    const req = new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    const res = await mcpPost(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result: {
        tools: Array<{
          name: string;
          inputSchema: {
            properties: {
              stops?: {
                maxItems?: number;
                items?: { properties?: { stay_min?: { minimum?: number; maximum?: number } } };
              };
            };
          };
        }>;
      };
    };
    const verifyTool = body.result.tools.find((t) => t.name === "verify_itinerary");
    const fixTool = body.result.tools.find((t) => t.name === "suggest_fix");
    expect(verifyTool?.inputSchema.properties.stops?.maxItems).toBe(60);
    expect(verifyTool?.inputSchema.properties.stops?.items?.properties?.stay_min?.minimum).toBe(5);
    expect(verifyTool?.inputSchema.properties.stops?.items?.properties?.stay_min?.maximum).toBe(720);
    expect(fixTool?.inputSchema.properties.stops?.maxItems).toBe(60);
  });

  it("stay_min이 LIMITS.STAY_MIN~LIMITS.STAY_MAX 범위를 벗어나면 BAD_INPUT 오류를 던진다", async () => {
    await expect(
      verify({ stops: [{ place: "경복궁", stay_min: 4 }], date: "2026-12-14", client: "web" }),
    ).rejects.toSatisfy((err: unknown) => err instanceof ServiceError && err.code === "BAD_INPUT");

    await expect(
      verify({ stops: [{ place: "경복궁", stay_min: 721 }], date: "2026-12-14", client: "web" }),
    ).rejects.toSatisfy((err: unknown) => err instanceof ServiceError && err.code === "BAD_INPUT");
  });

  it("stops가 없고 text만 있으면 extract 부재 시 BAD_INPUT 오류를 던진다", async () => {
    await expect(
      verify({ text: "10시 경복궁", date: "2026-12-14", client: "web" }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ServiceError &&
        err.code === "BAD_INPUT" &&
        err.message === "글 입력은 준비 중입니다. 장소 목록으로 보내 주세요.",
    );
  });
});

describe("판정 문장은 P3(lib/text)로 만든다", () => {
  it("renderMessage를 넘기지 않으면 P3 문장·DISCLAIMER·next_fix가 나온다 (ko·en)", async () => {
    const { renderMessage, DISCLAIMER } = await import("@/lib/text");
    const deps: VerifyDeps = {
      linkPlace: async (q): Promise<Linked> => ({ query: q, cid: `CID_${q}`, name_ko: q, match: "alias" }),
      getPlace: async (cid) => ({ place: makeOfficial(cid, cid, "2026-12-08T10:00:00.000Z"), mode: "live" }),
      loadAnswers: () => [],
      loadHolidays: () => [],
      loadExceptions: () => [],
      verifyDay: makeFakeVerifyDay([]),
      logVerdicts: () => {},
    };
    const stops: Stop[] = [{ place: "창덕궁", start: "10:00" }, { place: "경복궁", start: "15:40" }];

    const ko = await verify({ stops, date: "2026-12-14", client: "web" }, deps);
    expect(ko.segments[0].message).toBe("창덕궁은 월요일 정기 휴무입니다.");
    expect(ko.segments[0].message).toBe(renderMessage("closed_weekday", { place: "창덕궁", weekday: "mon" }, "ko"));
    expect(ko.disclaimer).toBe(DISCLAIMER.ko);
    expect(ko.next).toBe(renderMessage("next_fix", { idx: 0 }, "ko"));

    const en = await verify({ stops, date: "2026-12-14", lang: "en", client: "mcp" }, deps);
    expect(en.segments[0].message).toBe("Changdeokgung is closed on Mondays.");
    expect(en.disclaimer).toBe(DISCLAIMER.en);
  });
});

describe("A3(verifyDay) + P3(lib/text) 통합 연결", () => {
  it("예시 1번 월요일 일정을 실제 verifyDay와 renderMessage로 판정한다", async () => {
    const stops: Stop[] = [
      { place: "창덕궁", start: "10:00", stay_min: 120 },
      { place: "인사동", start: "12:30" },
      { place: "경복궁", start: "15:40", stay_min: 90 },
      { place: "광화문 마켓", start: "19:00" },
    ];

    const res = await verify(
      { stops, date: "2026-12-14", client: "web", lang: "ko" },
      {
        getPlace: async (cid) => ({
          place: makeOfficial(cid, cid, "2026-12-06T18:40:00.000Z"),
          mode: "snapshot",
        }),
        logVerdicts: () => {},
      },
    );

    expect(res.segments.map((s) => s.time.verdict)).toEqual([
      "conflict",
      "unknown",
      "tight",
      "ok",
    ]);
    expect(res.summary).toEqual({ ok: 1, tight: 1, conflict: 1, unknown: 1 });
    expect(res.segments[0].message).toBe("창덕궁은 월요일 정기 휴무입니다.");
    expect(res.segments[1].time.reason).toBe("street");
    expect(res.segments[2].time.reason).toBe("cut_by_close");
    expect(res.segments[3].time.reason).toBe("ok_event");
    expect(res.next).toContain("suggest_fix");
    expect(res.mode).toBe("snapshot");
    expect(res.data_as_of).toBe("2026-12-06");
  });
});

describe("lib/service isOpenByName()", () => {
  it("휴무일은 open: false, 운영 중인 시각은 open: true, 시각 없는 운영일은 open: null을 돌려준다", async () => {
    const fakeDeps: VerifyDeps = {
      getPlace: async (cid) => ({
        place: makeOfficial(cid, cid, "2026-12-06T18:40:00.000Z"),
        mode: "snapshot",
      }),
    };

    const closed = await isOpenByName(
      { place: "창덕궁", date: "2026-12-14", lang: "ko" },
      fakeDeps,
    );
    expect(closed.open).toBe(false);
    expect(closed.reason).toBe("closed_weekday");
    expect(closed.message).toBe("창덕궁은 월요일 정기 휴무입니다.");
    expect(closed.source?.cid).toBe("KOP000295");

    const openNow = await isOpenByName(
      { place: "경복궁", date: "2026-12-14", time: "11:00", lang: "en" },
      fakeDeps,
    );
    expect(openNow.open).toBe(true);
    expect(openNow.reason).toBe("ok_confirmed");
    expect(openNow.hours_today).toEqual({ open: "09:00", close: "17:00", last_entry: "16:00" });

    const noTime = await isOpenByName(
      { place: "경복궁", date: "2026-12-14", lang: "ko" },
      fakeDeps,
    );
    expect(noTime.open).toBeNull();
    expect(noTime.reason).toBe("no_start_time");
  });
});

describe("lib/service suggestFix()", () => {
  it("S1 segment 0에서 화요일(12-15)을 거르고 swap_day(2026-12-16)와 replace_place(국립민속박물관)를 고른다", async () => {
    const getPlaceSpy = vi.fn(async (cid: string) => ({
      place: makeOfficial(cid, cid, "2026-12-06T18:40:00.000Z"),
      mode: "snapshot" as const,
    }));

    const stops: Stop[] = [
      { place: "창덕궁", start: "10:00", stay_min: 120 },
      { place: "인사동", start: "12:30" },
      { place: "경복궁", start: "15:40", stay_min: 90 },
      { place: "광화문 마켓", start: "19:00" },
    ];

    const res = await suggestFix(
      { stops, date: "2026-12-14", segment_idx: 0, lang: "ko" },
      { getPlace: getPlaceSpy },
    );

    expect(res.candidates).toHaveLength(2);
    const [swap, rep] = res.candidates;
    expect(swap.strategy).toBe("swap_day");
    expect(swap.date).toBe("2026-12-16");
    expect(swap.recheck.summary.conflict).toBe(0);
    expect(swap.why).toContain("2026-12-16");

    expect(rep.strategy).toBe("replace_place");
    expect(rep.stops[0].place).toBe("국립민속박물관");
    expect(rep.recheck.summary.conflict).toBe(0);
    expect(rep.why).toContain("국립민속박물관");

    // 같은 요청 안에서 동일 cid는 한 번씩만 조회
    const uniqueCids = new Set(getPlaceSpy.mock.calls.map(([cid]) => cid));
    expect(getPlaceSpy).toHaveBeenCalledTimes(uniqueCids.size);
  });
});

describe("lib/store/log logVerdicts()", () => {
  it("var/verdicts.jsonl에 구간마다 한 줄씩 기록하고 match가 none일 때만 query를 40자로 남긴다", () => {
    const origCwd = process.cwd();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "factguard-log-"));
    try {
      // places.json을 복사해 key 조회도 함께 검증
      fs.mkdirSync(path.join(tmpDir, "data"), { recursive: true });
      fs.copyFileSync(
        path.join(origCwd, "data", "places.json"),
        path.join(tmpDir, "data", "places.json"),
      );
      process.chdir(tmpDir);

      const longQuery = "가".repeat(55);
      const mockResult: VerifyResult = {
        date: "2026-12-14",
        weekday: "mon",
        data_as_of: "2026-12-06",
        mode: "snapshot",
        segments: [
          {
            idx: 0,
            place: { query: "창덕궁", cid: "KOP000295", name_ko: "창덕궁", match: "alias" },
            date: "2026-12-14",
            weekday: "mon",
            stay_min: 120,
            stay_src: "given",
            fact: { verdict: "mismatch", source: { cid: "KOP000295", label: "MCP", as_of: "2026-12-06" } },
            time: { verdict: "conflict", reason: "closed_weekday" },
            message: "창덕궁은 월요일 정기 휴무입니다.",
            fix_hint: true,
          },
          {
            idx: 1,
            place: { query: longQuery, match: "none" },
            date: "2026-12-14",
            weekday: "mon",
            stay_min: 60,
            stay_src: "default",
            fact: { verdict: "no_info", source: { label: "MCP", as_of: "2026-12-06" } },
            time: { verdict: "unknown", reason: "not_linked" },
            message: "찾지 못했습니다.",
            fix_hint: false,
          },
        ],
        summary: { ok: 0, tight: 0, conflict: 1, unknown: 1 },
        extraction_warnings: [],
        disclaimer: "안내",
      };

      logVerdicts(mockResult, "mcp");

      const raw = fs.readFileSync(path.join(tmpDir, "var", "verdicts.jsonl"), "utf8").trim();
      const lines = raw.split("\n").map((l) => JSON.parse(l));
      expect(lines).toHaveLength(2);

      expect(lines[0]).toMatchObject({
        client: "mcp",
        date: "2026-12-14",
        cid: "KOP000295",
        key: "changdeokgung",
        verdict: "conflict",
        reason: "closed_weekday",
        fact: "mismatch",
        query: null,
      });
      expect(typeof lines[0].ts).toBe("string");

      expect(lines[1]).toMatchObject({
        client: "mcp",
        date: "2026-12-14",
        cid: null,
        key: null,
        verdict: "unknown",
        reason: "not_linked",
        fact: "no_info",
        query: "가".repeat(40),
      });
    } finally {
      process.chdir(origCwd);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
