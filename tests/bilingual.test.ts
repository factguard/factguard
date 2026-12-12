// 영어로 쓴 장소는 공식 한국어 이름과 함께 보여 준다(웹 이름·영어 문장). 한국어 입력과 한국어 문장은 그대로.
// 실제 data/를 쓰고, 서울관광 MCP 호출은 막아 스냅샷을 쓴다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test as seoulTest } from "@/lib/official/seoul";
import { isOpenByName, verify, type VerifyDeps } from "@/lib/service";
import type { Segment } from "@/lib/types";
import { segmentName } from "@/lib/ui";

const deps: VerifyDeps = { logVerdicts: () => {}, loadLicenseIndex: () => null };
const TUE = "2026-12-15"; // 경복궁 화요일 휴무
const EN_NAME = "Gyeongbokgung Palace";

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

const seg = (query: string, name_ko?: string) =>
  ({ place: { query, match: name_ko ? "alias" : "none", ...(name_ko ? { name_ko } : {}) } }) as Segment;

describe("웹 segmentName — 영어 입력은 한국어 이름과 함께", () => {
  it("영어 입력 → '경복궁 · Gyeongbokgung Palace'", () => {
    expect(segmentName(seg(EN_NAME, "경복궁"))).toBe("경복궁 · Gyeongbokgung Palace");
  });
  it("한국어 입력 → '경복궁'", () => {
    expect(segmentName(seg("경복궁", "경복궁"))).toBe("경복궁");
    expect(segmentName(seg("경복궁 근정전", "경복궁"))).toBe("경복궁");
  });
  it("연결 실패(name_ko 없음) → query 그대로", () => {
    expect(segmentName(seg("Hidden Cafe"))).toBe("Hidden Cafe");
  });
  it("영어 입력이 name_ko와 같으면 병기하지 않는다", () => {
    expect(segmentName(seg("N서울타워", "N서울타워"))).toBe("N서울타워");
  });
});

describe("verify 메시지 — en만 'query (name_ko)'", () => {
  const one = async (place: string, lang: "ko" | "en") =>
    (await verify({ stops: [{ place, start: "10:00", stay_min: 90 }], date: TUE, lang, client: "web" }, deps)).segments[0];

  it("영어 입력 + en → message에 'Gyeongbokgung Palace (경복궁)'", async () => {
    const s = await one(EN_NAME, "en");
    expect(s.time.verdict).toBe("conflict");
    expect(s.message).toContain("Gyeongbokgung Palace (경복궁)");
  });

  it("영어 입력 + ko → 지금 문장 그대로(한국어 입력과 같은 문장)", async () => {
    const en = await one(EN_NAME, "ko");
    const ko = await one("경복궁", "ko");
    expect(en.message).toBe(ko.message);
    expect(en.message).toBe("경복궁은 화요일 정기 휴무입니다.");
  });

  it("한국어 입력 + en → 병기하지 않는다(지금처럼)", async () => {
    const s = await one("경복궁", "en");
    expect(s.message).not.toContain("(경복궁)");
    expect(s.message).not.toMatch(/[가-힣]/);
  });
});

describe("is_open 메시지 — 같은 규칙", () => {
  it("영어 입력 + en → 'Gyeongbokgung Palace (경복궁)'", async () => {
    const r = await isOpenByName({ place: EN_NAME, date: TUE, lang: "en" }, deps);
    expect(r.open).toBe(false);
    expect(r.message).toContain("Gyeongbokgung Palace (경복궁)");
  });
  it("영어 입력 + ko → 한국어 입력과 같은 문장", async () => {
    const a = await isOpenByName({ place: EN_NAME, date: TUE, lang: "ko" }, deps);
    const b = await isOpenByName({ place: "경복궁", date: TUE, lang: "ko" }, deps);
    expect(a.message).toBe(b.message);
  });
  it("한국어 입력 + en → 병기하지 않는다", async () => {
    const r = await isOpenByName({ place: "경복궁", date: TUE, lang: "en" }, deps);
    expect(r.message).not.toContain("(경복궁)");
  });
});

describe("MCP 안내문", () => {
  it("영어 장소는 두 이름을 함께 보여 주라는 줄이 있다", () => {
    const text = readFileSync(join(process.cwd(), "prompts", "server-instructions.md"), "utf8");
    expect(text).toContain(
      "- If the user wrote a place in English, show both names: the user's name and the official Korean name from place.name_ko, e.g. Gyeongbokgung Palace (경복궁).",
    );
  });
});
