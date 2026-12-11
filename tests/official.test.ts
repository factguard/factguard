import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError, __test, callSeoulTool, getKoCid, getPlace, searchPlaces } from "@/lib/official/seoul";
import { TIMEOUT_MS } from "@/lib/engine/config";

// docs/ref/detail-gyeongbokgung.json 모양을 줄인 것. description은 버려져야 한다.
const detail = {
  id: "KOP000072",
  title: "경복궁",
  description: "아주 긴 소개 문장",
  location: { address: "서울 종로구 사직로 161 (세종로, 경복궁)", lat: 37.579617, lng: 126.977041 },
  schedule: { startDate: null, endDate: null, confirmed: false },
  contact: { phone: "02-3700-3900", homepage: "https://royal.khs.go.kr/" },
  operating: { hours: "11월 ~ 12월 : 09:00~17:00(입장마감 16:00)", businessDays: "수~월", closedDays: "화요일" },
  sourceUpdatedAt: "2026-10-07",
  fetchedAt: "2026-12-06T18:41:30.658Z",
};

function sse(inner: unknown) {
  const rpc = { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(inner) }] } };
  return new Response(`event: message\ndata: ${JSON.stringify(rpc)}\n\n`, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

// 응답하지 않다가 abort되면 AbortError로 끝나는 fetch
function hangingFetch() {
  return vi.fn((_url: string, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  });
}

beforeEach(() => {
  __test.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("lib/official/seoul", () => {
  it("① SSE 응답을 OfficialPlace로 바꾸고 긴 설명은 버린다", async () => {
    const fetchMock = vi.fn(async () => sse({ results: detail, status: "ok", message: "조회에 성공했습니다." }));
    vi.stubGlobal("fetch", fetchMock);

    const { place, mode } = await getPlace("KOP000072");

    expect(mode).toBe("live");
    expect(place).toEqual({
      cid: "KOP000072",
      name_ko: "경복궁",
      hours_raw: "11월 ~ 12월 : 09:00~17:00(입장마감 16:00)",
      closed_raw: "화요일",
      business_raw: "수~월",
      lat: 37.579617,
      lng: 126.977041,
      address: "서울 종로구 사직로 161 (세종로, 경복궁)",
      homepage: "https://royal.khs.go.kr/",
      source_updated_at: "2026-10-07",
      fetched_at: "2026-12-06T18:41:30.658Z",
      schedule: { start: null, end: null, confirmed: false },
    });
    expect(JSON.stringify(place)).not.toContain("긴 소개");

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ method: "tools/call", params: { name: "get_content_detail", arguments: { id: "KOP000072" } } });
  });

  it('② status "empty"는 NotFoundError', async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse({ results: null, status: "empty", message: "없음" })));
    await expect(callSeoulTool("get_content_detail", { id: "KOP999999" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('③ 타임아웃이면(재시도 포함) 스냅샷으로 대체하고 mode "snapshot"', async () => {
    const dir = await mkdtemp(join(tmpdir(), "fg-snap-"));
    const snapPath = join(dir, "places.json");
    const snapPlace = {
      cid: "KOP000072", name_ko: "경복궁", hours_raw: "스냅샷 시간", closed_raw: "화요일", business_raw: null,
      lat: null, lng: null,
    };
    await writeFile(snapPath, JSON.stringify({ saved_at: "2026-12-06T00:00:00Z", places: { KOP000072: snapPlace } }));
    __test.setSnapshotPath(snapPath);

    vi.useFakeTimers();
    const fetchMock = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);

    const p = getPlace("KOP000072");
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS.SEOUL * 2 + 100);
    const { place, mode } = await p;

    expect(fetchMock).toHaveBeenCalledTimes(2); // 처음 + 재시도 1회
    expect(mode).toBe("snapshot");
    expect(place.hours_raw).toBe("스냅샷 시간");
  });

  it("④ 10분 안의 두 번째 호출은 캐시를 쓴다", async () => {
    const fetchMock = vi.fn(async () => sse({ results: detail, status: "ok", message: "" }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await getPlace("KOP000072");
    const second = await getPlace("KOP000072");

    expect(first.mode).toBe("live");
    expect(second.mode).toBe("cache");
    expect(second.place).toEqual(first.place);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// 요청 본문의 params.arguments를 꺼낸다
function argsOf(fetchMock: ReturnType<typeof vi.fn>, call = 0): Record<string, unknown> {
  const init = fetchMock.mock.calls[call][1] as RequestInit;
  return JSON.parse(String(init.body)).params.arguments;
}

describe("lib/official/seoul — 영어 검색과 langCids.ko", () => {
  const enDetail = { ...detail, id: "ENP021278", title: "Gyeongbokgung Palace", langCids: { ko: "KOP021278", en: "ENP021278" } };

  it("searchPlaces에 language:'en'을 주면 arguments에 language가 들어간다", async () => {
    const fetchMock = vi.fn(async () => sse({ results: [], status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    await searchPlaces("attraction", "Gyeongbokgung", { language: "en" });
    expect(argsOf(fetchMock)).toEqual({ category_group: "attraction", keyword: "Gyeongbokgung", language: "en" });
  });

  it("language를 안 주면 language 키 자체가 없다", async () => {
    const fetchMock = vi.fn(async () => sse({ results: [], status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    await searchPlaces("attraction", "경복궁");
    await searchPlaces("attraction", "경복궁", { start_date: "2026-12-14" });
    expect(argsOf(fetchMock, 0)).not.toHaveProperty("language");
    expect(argsOf(fetchMock, 1)).not.toHaveProperty("language");
  });

  it("getKoCid('KOP000072')는 호출 없이 그대로", async () => {
    const fetchMock = vi.fn(async () => sse({ results: detail, status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getKoCid("KOP000072")).toBe("KOP000072");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("getKoCid('ENP021278')는 langCids.ko를 돌려주고, 두 번째는 캐시(fetch 1회)", async () => {
    const fetchMock = vi.fn(async () => sse({ results: enDetail, status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getKoCid("ENP021278")).toBe("KOP021278");
    expect(await getKoCid("ENP021278")).toBe("KOP021278");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(argsOf(fetchMock)).toEqual({ id: "ENP021278" });
  });

  it("__test.reset()이 getKoCid 캐시도 비운다", async () => {
    const fetchMock = vi.fn(async () => sse({ results: enDetail, status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    await getKoCid("ENP021278");
    __test.reset();
    await getKoCid("ENP021278");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("langCids가 없으면 null", async () => {
    const { langCids: _drop, ...noLang } = enDetail;
    void _drop;
    vi.stubGlobal("fetch", vi.fn(async () => sse({ results: noLang, status: "ok" })));
    expect(await getKoCid("ENP021278")).toBeNull();
  });

  it("langCids에 ko가 없으면 null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse({ results: { ...enDetail, langCids: { en: "ENP021278" } }, status: "ok" })));
    expect(await getKoCid("ENP021278")).toBeNull();
  });

  it("upstream 실패(HTTP 500)면 던지지 않고 null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("err", { status: 500 })));
    await expect(getKoCid("ENP021278")).resolves.toBeNull();
  });

  it("없는 cid(status empty)도 null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse({ results: null, status: "empty" })));
    await expect(getKoCid("ENP999999")).resolves.toBeNull();
  });
});
