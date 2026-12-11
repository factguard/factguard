// M1c: GPT가 뽑은 장소 이름을 코드로 다듬는다(끝의 활동어, 앞의 큰 지역 접두어).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __test, extractStops } from "@/lib/extract";
import { cleanPlaceName } from "@/lib/extract/clean";

describe("cleanPlaceName", () => {
  it.each([
    ["강남 코엑스", "코엑스"],
    ["명동 번화가", "명동"],
    ["광장시장 한식 점심", "광장시장 한식"],
    ["홍대 포차 거리 디너", "홍대 포차 거리"],
    ["연남동 브런치 점심", "연남동"],
    ["명동 번화가 산책", "명동"],
    ["경복궁 관람", "경복궁"],
    ["북촌 투어", "북촌"],
    ["익선동 구경", "익선동"],
    ["토속촌 삼계탕 식사", "토속촌 삼계탕"],
    ["남산 케이블카 승강장 이동", "남산 케이블카 승강장"],
    ["인사동 저녁", "인사동"],
    ["서울 N서울타워", "N서울타워"],
    ["강북 북한산", "북한산"],
  ])("%s → %s", (input, expected) => {
    expect(cleanPlaceName(input)).toBe(expected);
  });

  it.each([
    ["점심", "다 지워지면 원래 이름"],
    ["산책 관람", "다 지워지면 원래 이름"],
    ["강남 역", "접두어 뒤가 2글자 미만이면 그대로"],
    ["서울숲", "접두어 뒤에 공백이 없으면 그대로"],
    ["강남역", "공백이 없으면 그대로"],
    ["잠실 롯데월드타워", "목록에 없는 지역명은 그대로"],
    ["토속촌 삼계탕", "바꿀 것이 없음"],
    ["점심시간 카페", "끝 단어만 본다"],
  ])("%s → 그대로 (%s)", (input) => {
    expect(cleanPlaceName(input)).toBe(input);
  });
});

type Raw = {
  place: string;
  date: string | null;
  weekday: string | null;
  start: string | null;
  stay_min: number | null;
  quote: string;
};

describe("extractStops — 받은 직후 이름 다듬기", () => {
  beforeEach(() => {
    __test.reset();
    __test.setRetryDelay(0);
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("MODEL_PRIMARY", "primary-model");
    vi.stubEnv("MODEL_FALLBACK", "fallback-model");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("place는 다듬고 quote는 그대로 둔다", async () => {
    const stops: Raw[] = [
      { place: "강남 코엑스", date: null, weekday: null, start: "10:00", stay_min: null, quote: "10:00 | 강남 코엑스 별마당 도서관" },
      { place: "명동 번화가", date: null, weekday: null, start: "18:00", stay_min: null, quote: "18:00 | 명동 번화가 산책" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ stops }), refusal: null } }],
          }),
          { status: 200 },
        ),
      ),
    );
    const r = await extractStops("10:00 | 강남 코엑스 별마당 도서관\n18:00 | 명동 번화가 산책", { today: "2026-12-12" });

    expect(r.stops.map((s) => [s.place, s.quote])).toEqual([
      ["코엑스", "10:00 | 강남 코엑스 별마당 도서관"],
      ["명동", "18:00 | 명동 번화가 산책"],
    ]);
    expect(r.warnings).toEqual([]);
  });
});

describe("cleanPlaceName — 동네 이름 첫 단어는 지우지 않는다", () => {
  it.each(["여의도 한강공원", "용산 용리단길", "홍대 포차 거리", "성수동 팝업스토어", "광화문 교보문고", "인사동 쌈지길"])(
    "%s → 그대로",
    (name) => {
      expect(cleanPlaceName(name)).toBe(name);
    },
  );
});

describe("extractStops — 누락 경고는 추출된 이름·quote에 그 단어가 있으면 내지 않는다", () => {
  beforeEach(() => {
    __test.reset();
    __test.setRetryDelay(0);
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("MODEL_PRIMARY", "primary-model");
    vi.stubEnv("MODEL_FALLBACK", "fallback-model");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const reply = (stops: Raw[]) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ stops }), refusal: null } }],
          }),
          { status: 200 },
        ),
      ),
    );
  const TEXT = "17:30 | 인사동 쌈지길 & 조계사 이동 (도보 15분): 한국 전통 공예품 구경";

  it("GPT가 '쌈지길'만 뽑아도 quote에 인사동이 있으면 인사동 누락 경고가 없다", async () => {
    reply([{ place: "쌈지길", date: null, weekday: null, start: "17:30", stay_min: null, quote: "17:30 | 인사동 쌈지길 & 조계사 이동" }]);
    const r = await extractStops(TEXT, { today: "2026-12-12" });
    expect(r.stops.map((s) => s.place)).toEqual(["쌈지길"]);
    expect(r.warnings.filter((w) => w.includes("추출되지 않았습니다"))).toEqual([]);
  });

  it("'인사동 쌈지길'로 뽑으면 이름 그대로, 경고 없음", async () => {
    reply([{ place: "인사동 쌈지길", date: null, weekday: null, start: "17:30", stay_min: null, quote: "17:30 | 인사동 쌈지길 & 조계사 이동" }]);
    const r = await extractStops(TEXT, { today: "2026-12-12" });
    expect(r.stops.map((s) => s.place)).toEqual(["인사동 쌈지길"]);
    expect(r.warnings.filter((w) => w.includes("추출되지 않았습니다"))).toEqual([]);
  });

  it("이름에도 quote에도 없으면 지금처럼 경고한다", async () => {
    reply([{ place: "쌈지길", date: null, weekday: null, start: "17:30", stay_min: null, quote: "17:30 | 쌈지길" }]);
    const r = await extractStops(TEXT, { today: "2026-12-12" });
    expect(r.warnings).toContain("'인사동'이(가) 글에 있지만 추출되지 않았습니다");
  });
});

describe("cleanPlaceName — 인근", () => {
  it("서울역 인근 → 서울역", () => {
    expect(cleanPlaceName("서울역 인근")).toBe("서울역");
  });
  it("인근만 있으면 그대로", () => {
    expect(cleanPlaceName("인근")).toBe("인근");
  });
});
