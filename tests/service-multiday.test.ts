// M3: 날짜가 장소마다 다른 일정을 한 번에 판정한다.
import { describe, expect, it } from "vitest";
import { verify, type VerifyDeps } from "@/lib/service";
import type { OfficialPlace, Stop } from "@/lib/types";
import { POST as verifyPost } from "@/app/api/verify/route";
import { POST as mcpPost } from "@/app/api/mcp/route";

function official(cid: string): OfficialPlace {
  return {
    cid,
    name_ko: cid,
    hours_raw: "09:00~18:00",
    closed_raw: null,
    business_raw: null,
    lat: 37.57,
    lng: 126.97,
    fetched_at: "2026-12-06T18:40:00.000Z",
  };
}

// 실제 연결·정답표·verifyDay를 쓰고, 공식 API와 인허가 색인만 막는다(네트워크·큰 파일 없이).
const deps: VerifyDeps = {
  getPlace: async (cid) => ({ place: official(cid), mode: "snapshot" }),
  loadLicenseIndex: () => null,
  logVerdicts: () => {},
};

// 런북 M3: 1/12 화 명동·N서울타워 / 1/13 수 경복궁·국립현대미술관·인사동 / 1/14 목 덕수궁·광장시장
const THREE_DAYS: Stop[] = [
  { place: "명동", date: "2027-01-12", start: "17:30" },
  { place: "N서울타워", date: "2027-01-12", start: "19:30" },
  { place: "경복궁", date: "2027-01-13", start: "09:30" },
  { place: "국립현대미술관", date: "2027-01-13", start: "13:00" },
  { place: "인사동", date: "2027-01-13", start: "16:00" },
  { place: "덕수궁", date: "2027-01-14", start: "13:30" },
  { place: "광장시장", date: "2027-01-14", start: "17:30" },
];

const dateWarnings = (ws: string[]) => ws.filter((w) => w.startsWith("글의 날짜"));

describe("M3 verify — 여러 날", () => {
  it("date 없이 장소마다 date가 있으면 판정한다: 각 날 첫 구간은 이동시간 없음, 1/13 경복궁 ok, 날짜 경고 한 줄", async () => {
    const r = await verify({ stops: THREE_DAYS, client: "web", lang: "ko" }, deps);

    expect(r.segments.map((s) => s.date)).toEqual(THREE_DAYS.map((s) => s.date));
    expect(r.segments.map((s) => s.idx)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const first of [0, 2, 5]) expect(r.segments[first].travel_from_prev ?? null).toBeNull();
    for (const next of [1, 3, 4, 6]) expect(r.segments[next].travel_from_prev).toBeTruthy();

    const gbg = r.segments[2];
    expect(gbg.place.query).toBe("경복궁");
    expect(gbg.weekday).toBe("wed");
    expect(gbg.time.verdict).toBe("ok");

    expect(dateWarnings(r.extraction_warnings)).toEqual(["글의 날짜 3개(2027-01-12~01-14)로 나눠 판정했습니다"]);
  });

  it("VerifyResult.date·weekday는 가장 이른 날짜(장소 순서와 무관)", async () => {
    const shuffled = [THREE_DAYS[5], THREE_DAYS[6], THREE_DAYS[0], THREE_DAYS[1]];
    const r = await verify({ stops: shuffled, client: "web" }, deps);
    expect(r.date).toBe("2027-01-12");
    expect(r.weekday).toBe("tue");
  });

  it("화면 날짜(date)를 함께 보내도 결과는 같고 날짜 경고는 한 줄", async () => {
    const a = await verify({ stops: THREE_DAYS, client: "web" }, deps);
    const b = await verify({ stops: THREE_DAYS, date: "2026-12-16", client: "web" }, deps);
    expect(b.date).toBe("2027-01-12");
    expect(b.segments.map((s) => [s.date, s.time.reason])).toEqual(a.segments.map((s) => [s.date, s.time.reason]));
    expect(dateWarnings(b.extraction_warnings)).toEqual(["글의 날짜 3개(2027-01-12~01-14)로 나눠 판정했습니다"]);
  });

  it("해를 넘기면 범위의 끝에도 연도를 쓴다", async () => {
    const stops: Stop[] = [
      { place: "경복궁", date: "2026-12-30" },
      { place: "덕수궁", date: "2027-01-02" },
    ];
    const r = await verify({ stops, client: "web" }, deps);
    expect(dateWarnings(r.extraction_warnings)).toEqual(["글의 날짜 2개(2026-12-30~2027-01-02)로 나눠 판정했습니다"]);
  });

  it("글의 날짜가 하나면 지금 문구 그대로(화면 날짜와 다를 때만)", async () => {
    const stops: Stop[] = [{ place: "경복궁", date: "2027-01-13" }, { place: "인사동", date: "2027-01-13" }];
    const diff = await verify({ stops, date: "2026-12-16", client: "web" }, deps);
    expect(dateWarnings(diff.extraction_warnings)).toEqual(["글의 날짜(2027-01-13)로 판정했습니다"]);
    const same = await verify({ stops, date: "2027-01-13", client: "web" }, deps);
    expect(dateWarnings(same.extraction_warnings)).toEqual([]);
    const none = await verify({ stops, client: "web" }, deps);
    expect(none.date).toBe("2027-01-13");
    expect(dateWarnings(none.extraction_warnings)).toEqual([]);
  });

  it("date도 없고 날짜 없는 장소가 하나라도 있으면 BAD_INPUT", async () => {
    const stops: Stop[] = [{ place: "경복궁", date: "2027-01-13" }, { place: "인사동" }];
    await expect(verify({ stops, client: "web" }, deps)).rejects.toMatchObject({ code: "BAD_INPUT" });
  });

  it("date가 있으면 형식이 맞아야 한다", async () => {
    await expect(verify({ stops: THREE_DAYS, date: "2027/01/12", client: "web" }, deps)).rejects.toMatchObject({
      code: "BAD_INPUT",
    });
  });
});

describe("M3 /api/verify·MCP 스키마 — date 생략", () => {
  const post = (body: unknown) =>
    verifyPost(
      new Request("http://localhost/api/verify", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.31" },
        body: JSON.stringify(body),
      }),
    );

  it("/api/verify: date 없이 날짜 없는 장소 → 400 BAD_INPUT(형식 오류가 아니라 날짜 안내)", async () => {
    const res = await post({ stops: [{ place: "경복궁" }] });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("BAD_INPUT");
    expect(body.error.message).toContain("날짜");
    expect(body.error.message).not.toBe("요청 입력 형식이 올바르지 않습니다.");
  });

  it("MCP verify_itinerary: inputSchema에서 date가 required가 아니다", async () => {
    const res = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
    );
    const body = (await res.json()) as {
      result: { tools: { name: string; inputSchema: { required?: string[]; properties: Record<string, unknown> } }[] };
    };
    const tool = body.result.tools.find((t) => t.name === "verify_itinerary");
    expect(tool?.inputSchema.properties).toHaveProperty("date");
    expect(tool?.inputSchema.required ?? []).not.toContain("date");
    // 다른 도구는 그대로 date 필수
    const fix = body.result.tools.find((t) => t.name === "suggest_fix");
    expect(fix?.inputSchema.required).toContain("date");
  });
});
