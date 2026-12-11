// 영문 풀네임 별칭(data/places.json). 서울관광 검색은 가짜로 바꿔, 별칭 표만으로 연결되는지 본다.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/official/seoul", () => ({ searchPlaces: vi.fn(async () => []) }));

import { searchPlaces } from "@/lib/official/seoul";
import { __test, linkPlace } from "@/lib/link";
import { loadPlaces } from "@/lib/data";

beforeEach(() => {
  __test.reset();
  vi.mocked(searchPlaces).mockClear();
});

describe("영문 풀네임 별칭", () => {
  it.each([
    ["National Museum of Modern and Contemporary Art", "mmca_seoul"],
    ["National Museum of Modern and Contemporary Art Seoul", "mmca_seoul"],
    ["National Museum of Modern and Contemporary Art, Seoul", "mmca_seoul"],
    ["MMCA", "mmca_seoul"],
    ["Namsan Seoul Tower", "namsan_tower"],
    ["Seoul Tower", "namsan_tower"],
    ["Namsan N Seoul Tower", "namsan_tower"],
    ["Changdeok Palace", "changdeokgung"],
    ["Changgyeong Palace", "changgyeonggung"],
    ["Deoksu Palace", "deoksugung"],
    ["Gyeonghui Palace", "gyeonghuigung"],
    ["Insa-dong", "insadong"],
    ["남산타워", "namsan_tower"],
    ["남산 타워", "namsan_tower"],
  ])("%s → alias %s", async (q, key) => {
    const r = await linkPlace(q);
    expect(r).toMatchObject({ query: q, match: "alias", key });
    expect(searchPlaces).not.toHaveBeenCalled();
  });

  it("별칭이 두 장소에 겹치지 않는다(정규화 기준)", () => {
    const seen = new Map<string, string>();
    for (const p of loadPlaces()) {
      for (const n of p.names) {
        const k = n.normalize("NFKC").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[\s\-‐‑–—·•‧・]/g, "");
        expect(seen.get(k) ?? p.key, `${n}`).toBe(p.key);
        seen.set(k, p.key);
      }
    }
  });
});
