import { describe, expect, it } from "vitest";
import { estimateByDistance, estimateTravel } from "@/lib/travel/estimate";
import type { LatLng, TravelFn } from "@/lib/types";

const GBG: LatLng = { lat: 37.579617, lng: 126.977041 }; // 경복궁
const NMK: LatLng = { lat: 37.523038, lng: 126.982235 }; // 국립중앙박물관
const CDG: LatLng = { lat: 37.578868, lng: 126.989712 }; // 창덕궁
const NFM: LatLng = { lat: 37.579483, lng: 126.978762 }; // 국립민속박물관

describe("estimateByDistance", () => {
  it("1.0km → 18분 walk", () => {
    expect(estimateByDistance(1.0)).toEqual({ min: 18, mode: "walk" });
  });

  it("1.2km는 정확히 상한이라 walk 21분", () => {
    expect(estimateByDistance(1.2)).toEqual({ min: 21, mode: "walk" });
  });

  it("1.21km는 상한을 넘어 transit", () => {
    expect(estimateByDistance(1.21).mode).toBe("transit");
  });

  it("5.0km → 30분 transit", () => {
    expect(estimateByDistance(5.0)).toEqual({ min: 30, mode: "transit" });
  });
});

describe("estimateTravel", () => {
  it("TravelFn 타입에 맞는다", () => {
    const fn: TravelFn = estimateTravel;
    expect(typeof fn).toBe("function");
  });

  it("좌표가 null이면 min null", () => {
    expect(estimateTravel(null, GBG, "normal").min).toBeNull();
    expect(estimateTravel(GBG, null, "normal").min).toBeNull();
  });

  it("경복궁 → 국립중앙박물관 = 35분 transit", () => {
    expect(estimateTravel(GBG, NMK, "normal")).toEqual({ min: 35, mode: "transit" });
  });

  it('창덕궁 → 경복궁 = 20분 walk, walking "less"면 15분 transit', () => {
    expect(estimateTravel(CDG, GBG, "normal")).toEqual({ min: 20, mode: "walk" });
    expect(estimateTravel(CDG, GBG, "less")).toEqual({ min: 15, mode: "transit" });
  });

  it("경복궁 → 국립민속박물관 = 3분 walk", () => {
    expect(estimateTravel(GBG, NFM, "normal")).toEqual({ min: 3, mode: "walk" });
  });
});
