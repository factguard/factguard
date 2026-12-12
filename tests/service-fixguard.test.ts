// 고치기는 대상 구간이 실제로 충돌일 때만 후보를 만든다. 충돌이 아니면 candidates []와 안내 문장.
// 실제 data/를 쓰고, 서울관광 MCP 호출은 막아 스냅샷을 쓴다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test as seoulTest } from "@/lib/official/seoul";
import { suggestFix, type VerifyDeps } from "@/lib/service";
import type { Stop } from "@/lib/types";

const deps: VerifyDeps = { logVerdicts: () => {}, loadLicenseIndex: () => null };

beforeEach(() => {
  seoulTest.reset();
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

const WED_GBG: Stop[] = [{ place: "경복궁", start: "10:00", stay_min: 90 }];

describe("suggestFix — 충돌이 아닌 구간은 고치지 않는다", () => {
  it("2027-01-13(수) 경복궁 10:00 → candidates [] + ko 문장", async () => {
    const r = await suggestFix({ stops: WED_GBG, date: "2027-01-13", segment_idx: 0 }, deps);
    expect(r.candidates).toEqual([]);
    expect(r.message).toBe("이 구간은 충돌이 아니라 고칠 필요가 없습니다.");
  });

  it("lang en → 영어 문장", async () => {
    const r = await suggestFix({ stops: WED_GBG, date: "2027-01-13", segment_idx: 0, lang: "en" }, deps);
    expect(r.candidates).toEqual([]);
    expect(r.message).toBe("This stop has no conflict, so there is nothing to fix.");
  });

  it("충돌 구간(2027-01-19 화 경복궁) → 후보가 나오고 message는 없다(지금 응답 그대로)", async () => {
    const r = await suggestFix({ stops: WED_GBG, date: "2027-01-19", segment_idx: 0 }, deps);
    expect(r.candidates.length).toBeGreaterThan(0);
    expect(r).not.toHaveProperty("message");
  });

  it("여러 날: 다른 날(1/12 종묘)만 충돌이고 대상 날(1/13 창덕궁)은 충돌이 없으면 → candidates []", async () => {
    const trip: Stop[] = [
      { place: "종묘", date: "2027-01-12", start: "10:00", stay_min: 60 },
      { place: "창덕궁", date: "2027-01-13", start: "10:00", stay_min: 90 },
    ];
    const r = await suggestFix({ stops: trip, date: "2027-01-12", segment_idx: 1 }, deps);
    expect(r.candidates).toEqual([]);
    expect(r.message).toBe("이 구간은 충돌이 아니라 고칠 필요가 없습니다.");
    // 같은 일정에서 충돌인 1/12 종묘는 그대로 고친다.
    const conflict = await suggestFix({ stops: trip, date: "2027-01-12", segment_idx: 0 }, deps);
    expect(conflict.candidates.length).toBeGreaterThan(0);
  });

  it("segment_idx 범위 밖은 지금처럼 BAD_INPUT", async () => {
    await expect(suggestFix({ stops: WED_GBG, date: "2027-01-13", segment_idx: 1 }, deps)).rejects.toMatchObject({
      code: "BAD_INPUT",
    });
  });
});
