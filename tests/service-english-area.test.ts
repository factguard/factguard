// 공식 데이터에 없는(match none) 영문 동네·지역 이름은 not_linked 대신 street(거리·지역).
import { describe, expect, it } from "vitest";
import { isOpenByName, verify, type VerifyDeps } from "@/lib/service";

const deps = (): VerifyDeps => ({
  linkPlace: async (q) => ({ query: q, match: "none" }),
  getPlace: async () => {
    throw new Error("match none이라 부르지 않는다");
  },
  loadPlaces: () => [],
  loadAnswers: () => [],
  loadHolidays: () => [],
  loadExceptions: () => [],
  logVerdicts: () => {},
  readSnapshotSavedAt: () => "2026-12-10",
  loadLicenseIndex: () => null,
});

const DATE = "2026-12-14";
const reasonOf = async (place: string) =>
  (await verify({ stops: [{ place, start: "12:00" }], date: DATE, client: "web" }, deps())).segments[0].time.reason;

describe("영문 동네·지역 이름 → street", () => {
  it.each([
    "Myeongdong", "Myeong-dong", "Hongdae", "Seongsu", "Seongsu-dong", "Itaewon", "Gangnam", "Yeouido",
    "Cheonggyecheon", "Seochon", "Ikseon-dong", "Ikseondong", "Yeonnam-dong", "Apgujeong", "Euljiro",
    "Garosu-gil", "Haebangchon", "Dongdaemun", "Namdaemun", "Gwanghwamun", "Samcheong-dong", "Mangwon",
    "Myeongdong Shopping Street", "Hongdae Street",
  ])("%s → street", async (place) => {
    expect(await reasonOf(place)).toBe("street");
  });

  it.each(["Myeongdong Kyoja", "Gwangjang Bindaetteok", "Onion Anguk", "London Bagel Museum"])(
    "%s(가게 이름) → 지금처럼 not_linked",
    async (place) => {
      expect(await reasonOf(place)).toBe("not_linked");
    },
  );

  it("is_open: Myeongdong → street", async () => {
    const r = await isOpenByName({ place: "Myeongdong", date: DATE }, deps());
    expect(r.reason).toBe("street");
  });

  it("검색으로 찾았지만 공식 상세가 없는 지역 이름(실서버 Hongdae KOP000032·Itaewon KOP002077) → street, verify·is_open", async () => {
    const d = deps();
    d.linkPlace = async (q) => ({ query: q, cid: q === "Hongdae" ? "KOP000032" : "ENP0000001", match: "search", category: "attraction" });
    const r = await verify({ stops: [{ place: "Hongdae", start: "12:00" }, { place: "Itaewon", start: "15:00" }], date: DATE, client: "web" }, d);
    expect(r.segments.map((s) => s.time.reason)).toEqual(["street", "street"]);
    expect((await isOpenByName({ place: "Hongdae", date: DATE }, d)).reason).toBe("street");
  });

  it("검색으로 찾았지만 공식 상세가 없는 가게 이름은 그대로 not_linked", async () => {
    const d = deps();
    d.linkPlace = async (q) => ({ query: q, cid: "KOP0000009", match: "search", category: "restaurant" });
    const r = await verify({ stops: [{ place: "Myeongdong Kyoja", start: "12:00" }], date: DATE, client: "web" }, d);
    expect(r.segments[0].time.reason).toBe("not_linked");
  });

  it("한국어 cid(KOP)로 찾은 곳은 지역 이름이어도 그대로(공식 데이터로 판정)", async () => {
    const d = deps();
    d.linkPlace = async (q) => ({ query: q, cid: "KOP0000001", name_ko: "명동 쇼핑", match: "search", category: "shopping" });
    d.getPlace = async (cid) => ({
      place: { cid, name_ko: "명동 쇼핑", hours_raw: "각 매장에 따라 차이가 있음", closed_raw: null, business_raw: null, lat: 37.56, lng: 126.98 },
      mode: "live",
    });
    const r = await verify({ stops: [{ place: "Myeongdong", start: "12:00" }], date: DATE, client: "web" }, d);
    expect(r.segments[0].time.reason).toBe("no_hours");
  });
});
