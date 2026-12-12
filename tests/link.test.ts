import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchItem, SeoulGroup } from "@/lib/official/seoul";

// 서울관광 검색은 가짜로 바꾼다. 장소 목록은 실제 data/places.json을 쓴다.
vi.mock("@/lib/official/seoul", () => ({
  searchPlaces: vi.fn(),
  getKoCid: vi.fn(),
}));

import { getKoCid, searchPlaces } from "@/lib/official/seoul";
import { __test, linkPlace, normalizeName } from "@/lib/link";

const search = vi.mocked(searchPlaces);
const koCid = vi.mocked(getKoCid);

function item(id: string, title: string, address?: string): SearchItem {
  return { id, title, lat: 37.5, lng: 127.0, ...(address ? { address } : {}) };
}

// 분류별 가짜 결과. 적지 않은 분류는 빈 배열.
function results(by: Partial<Record<SeoulGroup, SearchItem[]>>) {
  search.mockImplementation(async (group) => by[group] ?? []);
}

beforeEach(() => {
  __test.reset();
  search.mockReset();
  koCid.mockReset();
  results({});
  koCid.mockResolvedValue(null);
});

describe("normalizeName", () => {
  it("소문자·공백·하이픈·가운뎃점·괄호 속 글을 지운다", () => {
    expect(normalizeName("  N Seoul Tower ")).toBe("nseoultower");
    expect(normalizeName("경복궁(景福宮)")).toBe("경복궁");
    expect(normalizeName("Dongdaemun-Design·Plaza")).toBe(
      "dongdaemundesignplaza",
    );
  });

  it("영문 쉼표·아포스트로피와 맨 앞 관사 the를 지운다", () => {
    expect(normalizeName("The War Memorial of Korea")).toBe(
      normalizeName("War Memorial of Korea"),
    );
    expect(normalizeName("  The   Hyundai, Seoul ")).toBe("hyundaiseoul");
    expect(normalizeName("O’sulloc's Tea House")).toBe("osullocsteahouse");
    // 단어 일부인 the는 지우지 않는다.
    expect(normalizeName("Theater Seoul")).toBe("theaterseoul");
  });
});

describe("linkPlace — 별칭 표", () => {
  it.each([
    ["경복궁", "gyeongbokgung"],
    ["Gyeongbok Palace", "gyeongbokgung"],
    ["N Seoul Tower", "namsan_tower"],
  ])("%s → alias", async (q, key) => {
    const r = await linkPlace(q);
    expect(r).toMatchObject({ query: q, match: "alias", key });
    expect(r.lat).toBeTypeOf("number");
    expect(search).not.toHaveBeenCalled();
  });

  it("인사동 → alias, 거리형, cid 없음", async () => {
    const r = await linkPlace("인사동");
    expect(r).toMatchObject({
      match: "alias",
      key: "insadong",
      group: "street",
    });
    expect(r.cid).toBeUndefined();
  });

  it("광화문 마켓 → alias, 행사", async () => {
    expect(await linkPlace("광화문 마켓")).toMatchObject({
      match: "alias",
      cid: "KOP0rc1ic",
      group: "event",
    });
  });

  it("괄호 속 글은 무시한다", async () => {
    expect(await linkPlace("경복궁(景福宮)")).toMatchObject({
      match: "alias",
      key: "gyeongbokgung",
    });
  });

  it("영문 글 안에 별칭이 통째로 있으면 alias, 여러 개면 가장 긴 별칭", async () => {
    const r = await linkPlace("Gyeongbokgung Palace tour");
    expect(r).toMatchObject({ match: "alias", key: "gyeongbokgung" });
  });
});

describe("linkPlace — 서울관광 검색", () => {
  it("경복궁 돌담길 → 이름이 완전히 같은 결과(세 번째)", async () => {
    results({
      attraction: [
        item("A1", "갤러리 A"),
        item("KOP000072", "경복궁"),
        item("X3", "경복궁 돌담길", "서울 종로구 사직로"),
      ],
    });
    const r = await linkPlace("경복궁 돌담길");
    expect(r).toMatchObject({
      match: "search",
      cid: "X3",
      name_ko: "경복궁 돌담길",
      category: "attraction",
      gu: "종로구",
    });
  });

  it("명동 구경 → 비슷한 이름만 있으면 none", async () => {
    results({
      attraction: [item("M1", "명동 난타극장"), item("M2", "명동성당")],
    });
    expect(await linkPlace("명동 구경")).toEqual({
      query: "명동 구경",
      match: "none",
    });
  });

  it("Hidden Garden Cafe → 영문 검색(language: en)에서 못 찾으면 none", async () => {
    expect(await linkPlace("Hidden Garden Cafe")).toEqual({
      query: "Hidden Garden Cafe",
      match: "none",
    });
    expect(search).toHaveBeenCalledWith("attraction", "Hidden Garden Cafe", {
      language: "en",
    });
    expect(koCid).not.toHaveBeenCalled();
  });

  it("한글·영문이 모두 없으면 검색하지 않고 none", async () => {
    expect(await linkPlace("東京タワー")).toEqual({
      query: "東京タワー",
      match: "none",
    });
    expect(search).not.toHaveBeenCalled();
    expect(koCid).not.toHaveBeenCalled();
  });

  it("영문 검색: 완전 일치만 채택하고 ENP cid를 getKoCid(KOP)로 치환하며 영문 제목은 name_ko에 넣지 않는다", async () => {
    search.mockImplementation(async (group, _keyword, opts) => {
      expect(opts?.language).toBe("en");
      if (group === "attraction") {
        return [
          item("ENPtdi6q6", "Lotte World Tower Luggage Storage", "Songpa-gu, Seoul"),
          item("ENP021278", "Lotte World Tower", "300, Olympic-ro, Songpa-gu, Seoul"),
        ];
      }
      return [];
    });
    koCid.mockImplementation(async (cid) =>
      cid === "ENP021278" ? "KOP021278" : null,
    );

    const r = await linkPlace("Lotte World Tower");
    expect(r).toMatchObject({
      query: "Lotte World Tower",
      match: "search",
      cid: "KOP021278",
      category: "attraction",
      lat: 37.5,
      lng: 127.0,
    });
    expect(r.name_ko).toBeUndefined();
    expect(koCid).toHaveBeenCalledWith("ENP021278");
  });

  it("영문 검색: 앞 관사 the·구두점 차이를 무시하고 매칭하며 부분일치는 버린다", async () => {
    search.mockImplementation(async (group, keyword) => {
      if (group === "attraction" && keyword === "War Memorial of Korea") {
        return [item("ENP000321", "The War Memorial of Korea")];
      }
      if (group === "attraction" && keyword === "Lotte World") {
        return [item("ENP021278", "Lotte World Tower")];
      }
      return [];
    });
    koCid.mockImplementation(async (cid) =>
      cid === "ENP000321" ? "KOP000321" : null,
    );

    expect(await linkPlace("War Memorial of Korea")).toMatchObject({
      match: "search",
      cid: "KOP000321",
    });
    expect(await linkPlace("Lotte World")).toEqual({
      query: "Lotte World",
      match: "none",
    });
  });

  it("영문 검색: langCids.ko가 없는 영어 전용 콘텐츠는 ENP cid를 유지한다", async () => {
    search.mockImplementation(async (group) =>
      group === "attraction" ? [item("ENP999999", "English Only Tour")] : [],
    );
    koCid.mockResolvedValue(null);

    expect(await linkPlace("English Only Tour")).toMatchObject({
      match: "search",
      cid: "ENP999999",
      category: "attraction",
    });
  });

  it("토속촌삼계탕 → 식당 분류에서 찾고 주소에서 구를 뽑는다", async () => {
    results({
      restaurant: [
        item("R1", "서울래빗"),
        item("R2", "토속촌삼계탕", "서울특별시 종로구 자하문로5길 5"),
      ],
    });
    expect(await linkPlace("토속촌삼계탕")).toMatchObject({
      match: "search",
      cid: "R2",
      category: "restaurant",
      gu: "종로구",
      lat: 37.5,
      lng: 127.0,
    });
  });

  it("여러 분류에 있으면 attraction → festival → restaurant → shopping 순", async () => {
    results({
      shopping: [item("S1", "테스트 장소")],
      festival: [item("F1", "테스트 장소")],
    });
    expect(await linkPlace("테스트 장소")).toMatchObject({
      cid: "F1",
      category: "festival",
    });
  });

  it("좌표가 없는 검색 결과는 lat·lng를 넣지 않는다", async () => {
    results({
      attraction: [{ id: "N1", title: "좌표없는곳", lat: null, lng: null }],
    });
    const r = await linkPlace("좌표없는곳");
    expect(r.match).toBe("search");
    expect(r).not.toHaveProperty("lat");
  });

  it("네 분류를 동시에 부른다(100ms씩이어도 전체 250ms 안)", async () => {
    search.mockImplementation(
      () => new Promise((res) => setTimeout(() => res([]), 100)),
    );
    const t0 = performance.now();
    await linkPlace("없는장소");
    expect(performance.now() - t0).toBeLessThan(250);
    expect(search).toHaveBeenCalledTimes(4);
    expect(search.mock.calls.map((c) => c[0]).sort()).toEqual([
      "attraction",
      "festival",
      "restaurant",
      "shopping",
    ]);
  });

  it("검색어는 40자까지", async () => {
    const long = "가".repeat(60);
    await linkPlace(long);
    expect(search.mock.calls[0][1]).toHaveLength(40);
  });

  it("같은 query는 캐시를 쓴다", async () => {
    await linkPlace("없는장소");
    await linkPlace("없는장소");
    expect(search).toHaveBeenCalledTimes(4);
  });
});
