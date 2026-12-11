import { afterEach, describe, expect, test, vi } from "vitest";
import places from "@/data/places.json";
import type { Exception, PlaceEntry } from "@/lib/types";

const KEY = "test-admin-key";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(
  status: number,
  body: unknown,
  contentType = "application/json",
) {
  const fn = vi.fn(
    async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
        headers: { "Content-Type": contentType },
      }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("P7 운영자 폼 — 표시와 입력 검사", () => {
  test("장소 선택 목록은 places.json에서 cid가 있는 것만, 파일 순서대로", async () => {
    const { adminPlaceOptions } = await import("@/lib/ui");
    const opts = adminPlaceOptions(places as PlaceEntry[]);
    expect(opts[0]).toEqual({ cid: "KOP000072", name: "경복궁" });
    expect(opts.some((o) => o.name === "인사동")).toBe(false);
    expect(opts.every((o) => o.cid.length > 0)).toBe(true);
    expect(opts.length).toBe(
      (places as PlaceEntry[]).filter((p) => p.cid).length,
    );
  });

  test("휴관 등록 본문: 시각은 보내지 않고 메모는 다듬는다", async () => {
    const { buildExceptionBody } = await import("@/lib/ui");
    expect(
      buildExceptionBody({
        cid: "KOP000072",
        date: "2026-12-14",
        kind: "closed",
        open: "10:00",
        close: "",
        last_entry: "",
        note: "  시설 점검  ",
      }),
    ).toEqual({
      ok: true,
      body: {
        cid: "KOP000072",
        date: "2026-12-14",
        kind: "closed",
        note: "시설 점검",
      },
    });
  });

  test("시간 변경 본문: 여는·닫는 시각이 필요하고, 여는 시각이 더 빨라야 한다", async () => {
    const { buildExceptionBody } = await import("@/lib/ui");
    const base = {
      cid: "KOP000072",
      date: "2026-12-14",
      kind: "hours" as const,
      last_entry: "",
      note: "",
    };
    expect(
      buildExceptionBody({
        ...base,
        open: "10:00",
        close: "15:00",
        last_entry: "14:00",
      }),
    ).toEqual({
      ok: true,
      body: {
        cid: "KOP000072",
        date: "2026-12-14",
        kind: "hours",
        open: "10:00",
        close: "15:00",
        last_entry: "14:00",
      },
    });
    expect(buildExceptionBody({ ...base, open: "", close: "15:00" })).toEqual({
      ok: false,
      message: "여는 시각과 닫는 시각을 HH:MM으로 적으세요.",
    });
    expect(
      buildExceptionBody({ ...base, open: "16:00", close: "15:00" }),
    ).toEqual({
      ok: false,
      message: "여는 시각이 닫는 시각보다 빨라야 합니다.",
    });
  });

  test("장소·날짜가 없으면 등록하지 않는다", async () => {
    const { buildExceptionBody } = await import("@/lib/ui");
    const form = {
      cid: "",
      date: "2026-12-14",
      kind: "closed" as const,
      open: "",
      close: "",
      last_entry: "",
      note: "",
    };
    expect(buildExceptionBody(form)).toEqual({
      ok: false,
      message: "장소를 고르세요.",
    });
    expect(
      buildExceptionBody({ ...form, cid: "KOP000072", date: "12/14" }),
    ).toEqual({
      ok: false,
      message: "날짜를 고르세요.",
    });
  });

  test("등록 목록 한 줄", async () => {
    const { exceptionLine } = await import("@/lib/ui");
    const ps = places as PlaceEntry[];
    const closed: Exception = {
      id: "a",
      cid: "KOP000072",
      date: "2026-12-14",
      kind: "closed",
      note: "점검",
    };
    const hours: Exception = {
      id: "b",
      cid: "KOP000072",
      date: "2026-12-15",
      kind: "hours",
      open: "10:00",
      close: "15:00",
      last_entry: "14:00",
    };
    expect(exceptionLine(closed, ps)).toBe("경복궁 · 2026-12-14 · 휴관 · 점검");
    expect(exceptionLine(hours, ps)).toBe(
      "경복궁 · 2026-12-15 · 시간 변경 10:00–15:00, 입장 마감 14:00",
    );
    expect(
      exceptionLine({ ...closed, cid: "KOP999999", note: undefined }, ps),
    ).toBe("KOP999999 · 2026-12-14 · 휴관");
  });

  test("MCP 연결 상자: 주소와 도구 3개", async () => {
    const { MCP_TOOLS, mcpUrl } = await import("@/lib/ui");
    expect(mcpUrl("http://localhost:3000")).toBe(
      "http://localhost:3000/api/mcp",
    );
    expect(MCP_TOOLS.map((t) => t.name)).toEqual([
      "verify_itinerary",
      "is_open",
      "suggest_fix",
    ]);
    expect(MCP_TOOLS.every((t) => t.desc.length > 0)).toBe(true);
  });
});

describe("P7 운영자 폼 — 서버 호출", () => {
  test("목록: 키는 x-admin-key 헤더로만 보낸다(주소에 넣지 않는다)", async () => {
    const list: Exception[] = [
      { id: "a", cid: "KOP000072", date: "2026-12-14", kind: "closed" },
    ];
    const fn = stubFetch(200, { exceptions: list });
    const { adminListExceptions } = await import("@/lib/api");
    expect(await adminListExceptions(KEY)).toEqual(list);
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/admin/exceptions");
    expect(new Headers(init.headers).get("x-admin-key")).toBe(KEY);
  });

  test("목록 응답이 배열이어도 받는다", async () => {
    stubFetch(200, []);
    const { adminListExceptions } = await import("@/lib/api");
    expect(await adminListExceptions(KEY)).toEqual([]);
  });

  test("401이면 '관리자 키가 맞지 않습니다'", async () => {
    stubFetch(401, {
      error: { code: "UNAUTHORIZED", message: "unauthorized" },
    });
    const { adminListExceptions } = await import("@/lib/api");
    await expect(adminListExceptions("wrong")).rejects.toThrow(
      "관리자 키가 맞지 않습니다",
    );
  });

  test("등록은 POST 본문, 삭제는 DELETE ?id=", async () => {
    const fn = stubFetch(200, { ok: true });
    const { adminAddException, adminDeleteException } =
      await import("@/lib/api");
    await adminAddException(KEY, {
      cid: "KOP000072",
      date: "2026-12-14",
      kind: "closed",
    });
    let [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect([url, init.method, JSON.parse(String(init.body))]).toEqual([
      "/api/admin/exceptions",
      "POST",
      { cid: "KOP000072", date: "2026-12-14", kind: "closed" },
    ]);
    await adminDeleteException(KEY, "a b");
    [url, init] = fn.mock.calls[1] as unknown as [string, RequestInit];
    expect([url, init.method]).toEqual([
      "/api/admin/exceptions?id=a%20b",
      "DELETE",
    ]);
  });

  test("보강 목록 CSV는 Blob으로 받는다", async () => {
    stubFetch(
      200,
      "kind,cid,name,count,last_seen\n",
      "text/csv; charset=utf-8",
    );
    const { adminBacklogCsv } = await import("@/lib/api");
    const blob = await adminBacklogCsv(KEY);
    expect(await blob.text()).toContain("kind,cid,name,count,last_seen");
  });

  test("API가 아직 없으면(404) 안내 문장", async () => {
    stubFetch(404, "<html>not found</html>", "text/html");
    const { adminListExceptions } = await import("@/lib/api");
    await expect(adminListExceptions(KEY)).rejects.toThrow(
      "서버에 아직 이 기능이 없습니다 (HTTP 404).",
    );
  });
});
