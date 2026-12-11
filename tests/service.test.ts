import { describe, expect, it, vi } from "vitest";
import { isOpenByName, ServiceError, verify, type VerifyDeps, type VerifyDayInput } from "@/lib/service";
import type { EngineSegment, Linked, OfficialPlace, Stop } from "@/lib/types";
import { weekdayOf } from "@/lib/engine/checkOpen";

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

  it("stops가 13개이면 TOO_LONG 오류를 던진다", async () => {
    const stops: Stop[] = Array.from({ length: 13 }, (_, i) => ({ place: `장소${i + 1}` }));

    await expect(
      verify({ stops, date: "2026-12-14", client: "web" }),
    ).rejects.toSatisfy((err: unknown) => err instanceof ServiceError && err.code === "TOO_LONG");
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
