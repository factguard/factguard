import { describe, expect, it } from "vitest";
import { normalizeName } from "@/lib/license";
import { isOpenByName, verify, type VerifyDeps } from "@/lib/service";
import type {
  LicenseIndex,
  LicenseRow,
  Linked,
  OfficialPlace,
  PlaceEntry,
} from "@/lib/types";

// L2: verify()·isOpenByName()에 L1 인허가 조회를 끼운다. linkPlace·getPlace·색인은 가짜, 판정 엔진은 진짜.
// 아래 기록은 12/10 실제 자료의 모양을 본뜬 테스트 값이다.
const ROWS: LicenseRow[] = [
  {
    name: "스타벅스 광화문D타워점",
    gu: "종로구",
    road: "종로3길 17",
    state: "closed",
    closed: "2025-09-01",
    permitted: "2015-08-25",
    kind: "rest",
    lat: 37.571069,
    lng: 126.978929,
  },
  {
    name: "을지면옥",
    gu: "종로구",
    road: "삼일대로30길 12",
    state: "open",
    permitted: "1985-04-15",
    kind: "general",
    lat: 37.57366,
    lng: 126.988613,
  },
  {
    name: "명동교자",
    gu: "중구",
    road: "명동10길 29",
    state: "open",
    kind: "general",
    lat: 37.5625,
    lng: 126.9856,
  },
  {
    name: "명동교자",
    gu: "서초구",
    road: "서초대로 1",
    state: "open",
    kind: "general",
    lat: 37.4919,
    lng: 127.0076,
  },
  {
    name: "토속촌삼계탕",
    gu: "종로구",
    road: "자하문로5길 5",
    state: "closed",
    closed: "2024-01-01",
    permitted: "2000-01-01",
    kind: "general",
  },
];

function makeIndex(rows: LicenseRow[]): LicenseIndex {
  const by_name: Record<string, LicenseRow[]> = {};
  const open = new Set<string>();
  for (const r of rows) {
    const k = normalizeName(r.name);
    (by_name[k] ??= []).push(r);
    if (r.state === "open") open.add(k);
  }
  return {
    built_at: "2026-12-12T00:00:00.000Z",
    data_date: "2026-12-10",
    closed_since: "2022-01-01",
    counts: {},
    by_name,
    open_names: [...open].sort(),
  };
}
const INDEX = makeIndex(ROWS);

// 공식 데이터에 있는 장소(별칭 연결). 좌표가 있어 이동시간이 계산된다.
const KNOWN: Record<string, Linked> = {
  경복궁: {
    query: "경복궁",
    key: "gyeongbokgung",
    cid: "C1",
    name_ko: "경복궁",
    match: "alias",
    group: "palace",
    lat: 37.5796,
    lng: 126.977,
  },
  덕수궁: {
    query: "덕수궁",
    key: "deoksugung",
    cid: "C2",
    name_ko: "덕수궁",
    match: "alias",
    group: "palace",
    lat: 37.5658,
    lng: 126.9751,
  },
  // 서울관광 MCP의 식당 분류로 찾은 곳(정답표 없음)
  토속촌삼계탕: {
    query: "토속촌삼계탕",
    cid: "R1",
    name_ko: "토속촌삼계탕",
    match: "search",
    category: "restaurant",
    lat: 37.5779,
    lng: 126.9717,
  },
};

function official(cid: string, name: string): OfficialPlace {
  return {
    cid,
    name_ko: name,
    hours_raw: cid === "R1" ? "10:00-22:00" : "09:00~18:00",
    closed_raw: null,
    business_raw: null,
    lat: 37.57,
    lng: 126.97,
    address:
      cid === "C2"
        ? "서울특별시 중구 세종대로 99"
        : "서울특별시 종로구 사직로 161",
    fetched_at: "2026-12-10T00:00:00.000Z",
  };
}

const PLACES: PlaceEntry[] = [
  {
    key: "gyeongbokgung",
    cid: "C1",
    name_ko: "경복궁",
    names: ["경복궁"],
    group: "palace",
    gu: "종로구",
  },
];

function deps(
  index: LicenseIndex | null,
  extra: Partial<VerifyDeps> = {},
): VerifyDeps {
  return {
    linkPlace: async (q) => KNOWN[q] ?? { query: q, match: "none" },
    getPlace: async (cid) => ({ place: official(cid, cid), mode: "live" }),
    loadPlaces: () => PLACES,
    loadAnswers: () => [],
    loadHolidays: () => [],
    loadExceptions: () => [],
    logVerdicts: () => {},
    readSnapshotSavedAt: () => "2026-12-10",
    loadLicenseIndex: () => index,
    ...extra,
  };
}

const DATE = "2026-12-14";

describe("L2 verify()", () => {
  it("색인이 없으면 결과가 그대로다", async () => {
    const stops = [
      { place: "경복궁", start: "10:00" },
      { place: "스타벅스 광화문D타워점", start: "12:00" },
    ];
    const plain = await verify(
      { stops, date: DATE, client: "web" },
      deps(null),
    );
    expect(plain.segments[1].time).toEqual({
      verdict: "unknown",
      reason: "not_linked",
    });
    expect(plain.segments[1].place.match).toBe("none");
  });

  it("not_linked 구간이 license_closed로 바뀌고 summary.conflict가 1 늘어난다", async () => {
    const stops = [
      { place: "경복궁", start: "10:00" },
      { place: "스타벅스 광화문D타워점", start: "12:00" },
    ];
    const before = await verify(
      { stops, date: DATE, client: "web" },
      deps(null),
    );
    const after = await verify(
      { stops, date: DATE, client: "web" },
      deps(INDEX),
    );
    const seg = after.segments[1];
    expect(seg.time).toEqual({ verdict: "conflict", reason: "license_closed" });
    expect(seg.fix_hint).toBe(false);
    expect(seg.fact.verdict).toBe("mismatch");
    expect(seg.fact.official).toBe(
      "인허가: 폐업 2025-09-01 · 종로구 종로3길 17",
    );
    expect(seg.fact.source).toEqual({
      label: "서울 열린데이터광장 식품 인허가 정보",
      url: "https://data.seoul.go.kr/dataList/OA-16095/S/1/datasetView.do",
      as_of: "2026-12-10",
    });
    expect(seg.message).toContain("폐업");
    expect(seg.message).toContain("2025-09-01");
    expect(after.summary.conflict).toBe(before.summary.conflict + 1);
    // license_closed는 고치기 대상이 아니라 다음 단계 안내(next)에 들어가지 않는다
    expect(after.next).toBe(before.next);
  });

  it("인허가 좌표가 들어가면 다음 구간의 travel_from_prev.min이 null이 아니다", async () => {
    const stops = [
      { place: "경복궁", start: "10:00", stay_min: 90 },
      { place: "을지면옥", start: "12:00" },
      { place: "덕수궁", start: "14:00" },
    ];
    const before = await verify(
      { stops, date: DATE, client: "web" },
      deps(null),
    );
    expect(before.segments[2].travel_from_prev?.min ?? null).toBeNull();

    const after = await verify(
      { stops, date: DATE, client: "web" },
      deps(INDEX),
    );
    expect(after.segments[1].place).toMatchObject({
      match: "license",
      name_ko: "을지면옥",
    });
    expect(after.segments[1].time).toEqual({
      verdict: "unknown",
      reason: "license_open",
    });
    expect(after.segments[1].travel_from_prev?.min).not.toBeNull();
    expect(after.segments[2].travel_from_prev?.min).not.toBeNull();
    expect(after.segments[1].fact.source?.url).toContain("OA-16094");
  });

  it("구 힌트: 일정 속 다른 장소의 구로 같은 이름 여러 곳 중 하나를 고른다", async () => {
    // 경복궁(종로구) + 덕수궁(official.address 중구) → 힌트 [종로구, 중구] → 명동교자 중구 1곳
    const stops = [
      { place: "경복궁" },
      { place: "덕수궁" },
      { place: "명동교자" },
    ];
    const r = await verify({ stops, date: DATE, client: "web" }, deps(INDEX));
    expect(r.segments[2].place.match).toBe("license");
    expect(r.segments[2].fact.official).toBe("인허가: 영업 중 · 중구");

    // 힌트가 없으면 지점을 정하지 않아 연결은 none 그대로, 판정만 license_open
    const alone = await verify(
      { stops: [{ place: "명동교자" }], date: DATE, client: "web" },
      deps(INDEX),
    );
    expect(alone.segments[0].place.match).toBe("none");
    expect(alone.segments[0].time.reason).toBe("license_open");
    expect(alone.segments[0].fact.official).toBe(
      "인허가: 영업 중 · 같은 이름 2곳",
    );
  });

  it("서울관광 MCP의 식당(search·restaurant)도 인허가를 본다", async () => {
    const r = await verify(
      {
        stops: [{ place: "토속촌삼계탕", start: "12:00" }],
        date: DATE,
        client: "web",
      },
      deps(INDEX),
    );
    expect(r.segments[0].place.match).toBe("search");
    expect(r.segments[0].time).toEqual({
      verdict: "conflict",
      reason: "license_closed",
    });

    const open = makeIndex([{ ...ROWS[4], state: "open", closed: undefined }]);
    const r2 = await verify(
      {
        stops: [{ place: "토속촌삼계탕", start: "12:00" }],
        date: DATE,
        client: "web",
      },
      deps(open),
    );
    expect(r2.segments[0].time.reason).not.toMatch(/^license_/);
    expect(r2.segments[0].notes).toContain("license_open");
    // 판정이 바뀌지 않은 구간은 서울관광 출처 그대로
    expect(r2.segments[0].fact.source?.label).toBe("서울관광재단 서울관광 MCP");
  });

  it("영문 이름·없는 이름은 그대로(확인 필요)", async () => {
    const r = await verify(
      {
        stops: [{ place: "Hidden Garden Cafe" }, { place: "없는집" }],
        date: DATE,
        client: "web",
      },
      deps(INDEX),
    );
    const plain = await verify(
      {
        stops: [{ place: "Hidden Garden Cafe" }, { place: "없는집" }],
        date: DATE,
        client: "web",
      },
      deps(null),
    );
    expect(r.segments).toEqual(plain.segments);
    expect(r.segments[0].time.reason).toBe("not_linked");
  });
});

describe("L2 동네·지명은 인허가로 보지 않는다", () => {
  // 실제 색인에는 "명동"이라는 가게(영업)와 "홍대…", "이태원…"으로 시작하는 가게가 있다.
  const areaIndex = makeIndex([
    ...ROWS,
    {
      name: "명동",
      gu: "중구",
      road: "명동길 1",
      state: "open",
      kind: "general",
      lat: 37.56,
      lng: 126.98,
    },
    {
      name: "홍대24시스파 스넥",
      gu: "마포구",
      road: "어울마당로 1",
      state: "open",
      kind: "rest",
    },
    {
      name: "이태원교집합",
      gu: "용산구",
      road: "이태원로 1",
      state: "open",
      kind: "general",
    },
    {
      name: "서울역",
      gu: "중구",
      road: "한강대로 405",
      state: "closed",
      closed: "2023-01-01",
      permitted: "2010-01-01",
      kind: "general",
    },
    {
      name: "광장시장 빈대떡",
      gu: "종로구",
      road: "창경궁로 88",
      state: "open",
      kind: "general",
    },
  ]);

  it.each([
    "명동",
    "홍대",
    "이태원",
    "서울역",
    "광장시장",
    "가로수길",
    "강남구",
  ])("%s → L2 전과 같다", async (place) => {
    const before = await verify(
      { stops: [{ place }], date: DATE, client: "web" },
      deps(null),
    );
    const after = await verify(
      { stops: [{ place }], date: DATE, client: "web" },
      deps(areaIndex),
    );
    expect(after.segments).toEqual(before.segments);
  });

  it("is_open도 인허가로 가지 않는다(L1b부터 not_linked 대신 street)", async () => {
    const r = await isOpenByName(
      { place: "명동", date: DATE },
      deps(areaIndex),
    );
    expect(r.reason).toBe("street");
  });

  it("가게 이름은 그대로 본다(명동교자, 을지면옥)", async () => {
    const r = await verify(
      {
        stops: [
          { place: "명동교자", start: "12:00" },
          { place: "을지면옥", start: "14:00" },
        ],
        date: DATE,
        client: "web",
      },
      deps(areaIndex),
    );
    expect(r.segments.map((s) => s.time.reason)).toEqual([
      "license_open",
      "license_open",
    ]);
  });
});

describe("L2 isOpenByName()", () => {
  it("폐업 등록 → open false, license_closed, 인허가 출처", async () => {
    const r = await isOpenByName(
      { place: "스타벅스 광화문D타워점", date: DATE },
      deps(INDEX),
    );
    expect(r.open).toBe(false);
    expect(r.reason).toBe("license_closed");
    expect(r.message).toContain("폐업");
    expect(r.source?.label).toBe("서울 열린데이터광장 식품 인허가 정보");
  });

  it("영업 등록 → open null(운영시간 모름), license_open / 색인이 없으면 not_linked", async () => {
    const r = await isOpenByName(
      { place: "을지면옥", date: DATE },
      deps(INDEX),
    );
    expect(r).toMatchObject({ open: null, reason: "license_open" });
    const none = await isOpenByName(
      { place: "을지면옥", date: DATE },
      deps(null),
    );
    expect(none.reason).toBe("not_linked");
  });
});

describe("L2 색인 이름이 Object 기본 속성과 같을 때", () => {
  it("verify가 예외 없이 끝나고 그 구간은 L2 전과 같다", async () => {
    const stops = [
      { place: "경복궁", start: "10:00" },
      { place: "카페 constructor" },
      { place: "(맛집)__proto__" },
    ];
    const before = await verify(
      { stops, date: DATE, client: "web" },
      deps(null),
    );
    const after = await verify(
      { stops, date: DATE, client: "web" },
      deps(INDEX),
    );
    expect(after.segments).toEqual(before.segments);
  });

  it("isOpenByName도 예외 없이 not_linked", async () => {
    const r = await isOpenByName(
      { place: "카페 constructor", date: DATE },
      deps(INDEX),
    );
    expect(r.reason).toBe("not_linked");
  });
});

describe("L1b 지명·업종 일반명은 인허가로 보지 않는다", () => {
  // 실제 색인에서 엉뚱한 예시가 나온 이름들을 본뜬다.
  const l1bIndex = makeIndex([
    { name: "석촌호수집", gu: "송파구", road: "석촌호수로 1", state: "open", kind: "general" },
    { name: "압구정로데오김밥", gu: "강남구", road: "압구정로 1", state: "open", kind: "general" },
    { name: "더현대서울 로라스블랑", gu: "영등포구", road: "여의대로 108", state: "open", kind: "rest" },
    { name: "코리안바베큐", gu: "중구", road: "명동길 1", state: "open", kind: "general" },
    { name: "코리안바베큐", gu: "마포구", road: "와우산로 1", state: "open", kind: "general" },
    { name: "코리안바베큐", gu: "강남구", road: "테헤란로 1", state: "open", kind: "general" },
    { name: "토속촌삼계탕", gu: "종로구", road: "자하문로5길 5", state: "open", kind: "general" },
    { name: "무교동북어국집", gu: "중구", road: "을지로1길 38", state: "open", kind: "general" },
    { name: "명동", gu: "중구", road: "명동길 1", state: "open", kind: "general" },
  ]);
  // 이 묶음에서는 모두 공식 데이터에 없다(match none).
  const noneDeps = () =>
    deps(l1bIndex, { linkPlace: async (q) => ({ query: q, match: "none" }) });

  it.each([
    ["석촌호수", "호수"],
    ["압구정 로데오", "로데오"],
    ["더현대 서울", "지명 목록"],
  ])("%s(%s) → 인허가 없이 street 이유", async (place) => {
    const r = await verify({ stops: [{ place, start: "12:00" }], date: DATE, client: "web" }, noneDeps());
    const seg = r.segments[0];
    expect(seg.time.reason).toBe("street");
    expect(seg.place.match).toBe("none");
    expect(seg.message).toContain("거리·지역");
  });

  it("코리안 바베큐(K-BBQ) → 업종 일반명이라 인허가를 보지 않는다(not_linked)", async () => {
    const r = await verify(
      { stops: [{ place: "코리안 바베큐(K-BBQ)", start: "19:00" }], date: DATE, client: "web" },
      noneDeps(),
    );
    expect(r.segments[0].time.reason).toBe("not_linked");
    expect(r.segments[0].place.match).toBe("none");
  });

  it("토속촌 삼계탕·무교동북어국집은 license_open을 유지한다", async () => {
    const r = await verify(
      {
        stops: [
          { place: "토속촌 삼계탕", start: "12:00" },
          { place: "무교동북어국집", start: "14:00" },
        ],
        date: DATE,
        client: "web",
      },
      noneDeps(),
    );
    expect(r.segments.map((s) => s.time.reason)).toEqual(["license_open", "license_open"]);
  });

  it("명동(공식 데이터에 없음) → street 이유, 색인의 '명동' 가게로 가지 않는다", async () => {
    const r = await verify({ stops: [{ place: "명동", start: "18:00" }], date: DATE, client: "web" }, noneDeps());
    expect(r.segments[0].time.reason).toBe("street");
    expect(r.segments[0].message).toContain("거리·지역");
  });

  it("is_open: 명동 → street 이유", async () => {
    const r = await isOpenByName({ place: "명동", date: DATE }, noneDeps());
    expect(r.reason).toBe("street");
    expect(r.message).toContain("거리·지역");
    expect(r.open).toBeNull();
  });
});

describe("M1c 연결: 못 찾으면 첫 단어를 빼고 한 번 더 찾는다", () => {
  const TOWER: Linked = {
    query: "롯데월드타워",
    cid: "T1",
    name_ko: "롯데월드타워",
    match: "alias",
    group: "landmark",
    lat: 37.5126,
    lng: 127.1026,
  };
  const calls: string[] = [];
  const towerDeps = () =>
    deps(null, {
      linkPlace: async (q) => {
        calls.push(q);
        return q === "롯데월드타워" ? { ...TOWER, query: q } : { query: q, match: "none" };
      },
    });

  it("잠실 롯데월드타워 → 롯데월드타워로 연결, query는 원래 이름", async () => {
    calls.length = 0;
    const r = await verify({ stops: [{ place: "잠실 롯데월드타워", start: "15:00" }], date: DATE, client: "web" }, towerDeps());
    expect(calls).toEqual(["잠실 롯데월드타워", "롯데월드타워"]);
    expect(r.segments[0].place).toMatchObject({ query: "잠실 롯데월드타워", cid: "T1", match: "alias" });
  });

  it("한 단어 이름은 다시 찾지 않는다", async () => {
    calls.length = 0;
    await verify({ stops: [{ place: "어딘가", start: "15:00" }], date: DATE, client: "web" }, towerDeps());
    expect(calls).toEqual(["어딘가"]);
  });

  it("다시 찾아도 없으면 원래 결과(none)를 쓴다", async () => {
    calls.length = 0;
    const r = await verify({ stops: [{ place: "어느 가게", start: "15:00" }], date: DATE, client: "web" }, towerDeps());
    expect(calls).toEqual(["어느 가게", "가게"]);
    expect(r.segments[0].place).toMatchObject({ query: "어느 가게", match: "none" });
  });

  it("is_open도 같다", async () => {
    calls.length = 0;
    const r = await isOpenByName({ place: "잠실 롯데월드타워", date: DATE }, towerDeps());
    expect(calls).toEqual(["잠실 롯데월드타워", "롯데월드타워"]);
    expect(r.source?.cid).toBe("T1");
  });
});

describe("M1c 보정: 첫 단어 빼기는 못 찾았을 때만, 이름은 원래대로", () => {
  const OFFICIAL: Record<string, Linked> = {
    // 전체 이름으로 서울관광 MCP 검색 연결
    "여의도 한강공원": {
      query: "여의도 한강공원",
      cid: "KOP012993",
      name_ko: "여의도한강공원",
      match: "search",
      category: "attraction",
      lat: 37.5284,
      lng: 126.9327,
    },
    // 전체 이름으로 별칭 연결
    "용산 용리단길": {
      query: "용산 용리단길",
      key: "yongridangil",
      cid: "Y1",
      name_ko: "용리단길",
      match: "alias",
      group: "street",
      lat: 37.5296,
      lng: 126.9707,
    },
    // 첫 단어를 빼야 찾는 곳
    쌈지길: { query: "쌈지길", cid: "S1", name_ko: "쌈지길", match: "alias", group: "landmark", lat: 37.5744, lng: 126.985 },
    // 첫 단어를 빼면 엉뚱하게 잡히는 이름(전체 이름이 먼저 잡혀야 한다)
    한강공원: { query: "한강공원", cid: "WRONG", name_ko: "다른한강공원", match: "search", category: "attraction" },
  };
  const calls: string[] = [];
  const nameDeps = () =>
    deps(null, {
      linkPlace: async (q) => {
        calls.push(q);
        const hit = OFFICIAL[q];
        return hit ? { ...hit, query: q } : { query: q, match: "none" };
      },
    });
  const one = async (place: string) => {
    calls.length = 0;
    const r = await verify({ stops: [{ place, start: "15:00" }], date: DATE, client: "web" }, nameDeps());
    return r.segments[0];
  };

  it("여의도 한강공원 → 전체 이름의 search 연결 유지(첫 단어를 빼지 않는다)", async () => {
    const seg = await one("여의도 한강공원");
    expect(calls).toEqual(["여의도 한강공원"]);
    expect(seg.place).toMatchObject({ query: "여의도 한강공원", cid: "KOP012993", match: "search" });
    expect(seg.time.reason).not.toBe("street");
  });

  it("용산 용리단길 → 전체 이름의 연결 유지", async () => {
    const seg = await one("용산 용리단길");
    expect(calls).toEqual(["용산 용리단길"]);
    expect(seg.place).toMatchObject({ query: "용산 용리단길", cid: "Y1", match: "alias" });
  });

  it("홍대 포차 거리 → 보조로도 못 찾으면 이름은 원래 전체 이름", async () => {
    const seg = await one("홍대 포차 거리");
    expect(calls).toEqual(["홍대 포차 거리", "포차 거리"]);
    expect(seg.place.query).toBe("홍대 포차 거리");
    expect(seg.place.match).toBe("none");
    expect(seg.place.name_ko).toBeUndefined();
  });

  it("인사동 쌈지길 → 쌈지길로 연결, query는 '인사동 쌈지길', name_ko만 공식 이름", async () => {
    const seg = await one("인사동 쌈지길");
    expect(calls).toEqual(["인사동 쌈지길", "쌈지길"]);
    expect(seg.place).toMatchObject({ query: "인사동 쌈지길", cid: "S1", name_ko: "쌈지길", match: "alias" });
  });

  it("looksLikeArea는 원래 전체 이름으로 본다(성수동 팝업스토어는 지명이 아님 → not_linked)", async () => {
    const seg = await one("성수동 팝업스토어");
    expect(seg.place.query).toBe("성수동 팝업스토어");
    expect(seg.time.reason).toBe("not_linked");
  });
});
