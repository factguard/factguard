// 「궁」「타워」로 끝나는 이름은 명소 이름이다. 못 찾았다고 거리·지역(street)으로 안내하지 않는다(MCP 3차 E03·E05).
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
const reasonOf = async (place: string, d = deps()) =>
  (await verify({ stops: [{ place, start: "12:00" }], date: DATE, client: "web" }, d)).segments[0].time.reason;

describe("못 찾은 명소 이름(궁·타워) → street가 아니라 not_linked", () => {
  it.each(["경봉궁", "운현궁", "남산 타워", "롯데월드타워", "63빌딩 타워"])("%s → not_linked", async (place) => {
    expect(await reasonOf(place)).toBe("not_linked");
  });

  it("is_open: 경봉궁 → not_linked", async () => {
    const r = await isOpenByName({ place: "경봉궁", date: DATE }, deps());
    expect(r.reason).toBe("not_linked");
  });

  it("검색으로 찾았지만 공식 상세가 없는 타워도 street로 바꾸지 않는다", async () => {
    const d = deps();
    d.linkPlace = async (q) => ({ query: q, cid: "KOP0000077", match: "search", category: "attraction" });
    d.getPlace = async () => {
      throw new Error("상세 없음");
    };
    expect(await reasonOf("어느타워", d)).not.toBe("street");
  });

  it.each(["명동", "성수동", "광화문", "익선동", "경리단길", "망원시장", "남산"])("동네·거리 이름 %s → 지금처럼 street", async (place) => {
    expect(await reasonOf(place)).toBe("street");
  });
});
