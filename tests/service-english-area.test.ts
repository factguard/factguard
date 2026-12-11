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
});
