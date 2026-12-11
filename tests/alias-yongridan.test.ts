// M1c: "용리단길"은 별칭 표(data/places.json)로 공식 "용산 용리단길"(KOPrqbz6d)에 연결된다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test as linkTest, linkPlace } from "@/lib/link";

beforeEach(() => {
  linkTest.reset();
  // 별칭은 로컬 표로만 찾는다. 서울관광 MCP 검색은 막는다.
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

describe("용리단길 별칭", () => {
  it.each(["용리단길", "용산 용리단길"])("%s → alias KOPrqbz6d", async (q) => {
    const linked = await linkPlace(q);
    expect(linked).toMatchObject({ query: q, match: "alias", cid: "KOPrqbz6d", name_ko: "용산 용리단길", gu: "용산구" });
    expect(typeof linked.lat).toBe("number");
    expect(typeof linked.lng).toBe("number");
  });
});
