// 일정 글(text) 입력 연결: /api/verify와 MCP verify_itinerary가 extractStops를 verify의 deps로 넘기는지 본다.
// extractStops는 가짜(vi.mock), fetch도 가짜라 실제 GPT·서울관광 MCP 호출은 없다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "@/lib/service";
import type { VerifyResult } from "@/lib/types";

const extractStopsMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/extract", () => ({ extractStops: extractStopsMock }));
// 판정 로그 파일(var/verdicts.jsonl)에 테스트 결과가 남지 않게 한다.
vi.mock("@/lib/store/log", () => ({ logVerdicts: vi.fn() }));

import { POST as verifyPOST } from "@/app/api/verify/route";
import { POST as mcpPOST } from "@/app/api/mcp/route";
import { __test as seoulTest } from "@/lib/official/seoul";

const TEXT = "10:00 창덕궁 2시간";
const EXTRACTED = {
  stops: [{ place: "창덕궁", start: "10:00", stay_min: 120, quote: TEXT }],
  warnings: [],
};

function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  extractStopsMock.mockReset();
  seoulTest.reset();
  // 외부 호출은 모두 실패시킨다(공식 데이터는 스냅샷·정답표로 대신한다).
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("network disabled in test");
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("/api/verify 글 입력", () => {
  it("① text를 보내면 extractStops가 불리고 창덕궁 구간이 판정된다", async () => {
    extractStopsMock.mockResolvedValue(EXTRACTED);

    const res = await verifyPOST(
      jsonRequest("http://localhost/api/verify", { date: "2026-12-14", text: TEXT }),
    );

    expect(res.status).toBe(200);
    expect(extractStopsMock).toHaveBeenCalledTimes(1);
    expect(extractStopsMock).toHaveBeenCalledWith(TEXT);

    const body = (await res.json()) as VerifyResult;
    expect(body.segments).toHaveLength(1);
    expect(body.segments[0].place.name_ko).toBe("창덕궁");
    // 2026-12-14는 월요일 → 창덕궁 정기 휴무
    expect(body.segments[0].time.verdict).toBe("conflict");
  });

  it("③ extractStops가 ServiceError(UPSTREAM)를 던지면 502와 메시지를 그대로 준다", async () => {
    const message = "일정 글을 읽지 못했습니다. 잠시 후 다시 시도하거나 장소 목록으로 보내 주세요.";
    extractStopsMock.mockRejectedValue(new ServiceError("UPSTREAM", message));

    const res = await verifyPOST(
      jsonRequest("http://localhost/api/verify", { date: "2026-12-14", text: TEXT }),
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: { code: "UPSTREAM", message } });
  });
});

describe("MCP verify_itinerary 글 입력", () => {
  it("② itinerary_text를 주면 extractStops가 불린다", async () => {
    extractStopsMock.mockResolvedValue(EXTRACTED);

    const res = await mcpPOST(
      jsonRequest(
        "http://localhost/api/mcp",
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "verify_itinerary",
            arguments: { itinerary_text: TEXT, date: "2026-12-14" },
          },
        },
        { Accept: "application/json, text/event-stream" },
      ),
    );

    expect(res.status).toBe(200);
    const rpc = (await res.json()) as {
      result: { isError?: boolean; content: { type: string; text: string }[] };
    };
    expect(extractStopsMock).toHaveBeenCalledWith(TEXT);
    expect(rpc.result.isError).toBeFalsy();
    const result = JSON.parse(rpc.result.content[0].text) as VerifyResult;
    expect(result.segments[0].place.name_ko).toBe("창덕궁");
    expect(result.segments[0].time.verdict).toBe("conflict");
  });
});
