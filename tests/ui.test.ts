import { describe, expect, test } from "vitest";
import mock from "@/data/mock/verify-monday.json";
import type { Segment, VerifyResult } from "@/lib/types";
import {
  VERDICT_ORDER,
  VERDICT_UI,
  WEEKDAY_KO,
  modeNote,
  segmentName,
  segmentTime,
  stayText,
  travelText,
} from "@/lib/ui";

const result = mock as VerifyResult;
const [cdg, insadong, gbg, market] = result.segments;

describe("lib/ui 표시 변환", () => {
  test("판정 4가지 글자", () => {
    expect(VERDICT_ORDER.map((v) => VERDICT_UI[v].label)).toEqual([
      "가능",
      "빠듯함",
      "충돌",
      "확인 필요",
    ]);
  });

  test("가짜 응답 4구간이 서로 다른 4색", () => {
    const dots = result.segments.map((s) => VERDICT_UI[s.time.verdict].dot);
    expect(new Set(dots).size).toBe(4);
  });

  test("요일", () => {
    expect(WEEKDAY_KO[result.weekday]).toBe("월요일");
  });

  test("시각: 계획 시각 → 도착 예상 → 없음", () => {
    expect(segmentTime(cdg)).toBe("10:00");
    const noStart: Segment = { ...gbg, planned_start: undefined };
    expect(segmentTime(noStart)).toBe("13:45 도착 예상");
    expect(segmentTime({ ...noStart, arrive_est: undefined })).toBe(
      "시각 없음",
    );
  });

  test("이름은 name_ko, 없으면 query", () => {
    expect(segmentName(market)).toBe("2026 광화문 마켓");
    expect(
      segmentName({
        ...market,
        place: { query: "Hidden Cafe", match: "none" },
      }),
    ).toBe("Hidden Cafe");
  });

  test("체류: 기본값이면 (기본)", () => {
    expect(stayText(cdg)).toBe("체류 120분");
    expect(stayText(insadong)).toBe("체류 60분 (기본)");
  });

  test("이동: 추정 표시, 첫 구간은 없음, 모르면 모름", () => {
    expect(travelText(cdg)).toBeNull();
    expect(travelText(insadong)).toBe("이동 13분 걷기 (추정)");
    expect(
      travelText({
        ...gbg,
        travel_from_prev: { min: 30, src: "estimate", mode: "transit" },
      }),
    ).toBe("이동 30분 대중교통 (추정)");
    expect(
      travelText({ ...gbg, travel_from_prev: { min: null, src: "none" } }),
    ).toBe("이동 시간 모름");
  });

  test("cache·snapshot이면 저장된 데이터 표시", () => {
    expect(modeNote("live")).toBeNull();
    expect(modeNote("cache")).toBe("저장된 공식 데이터 기준");
    expect(modeNote("snapshot")).toBe("저장된 공식 데이터 기준");
  });
});
