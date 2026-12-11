import { describe, expect, test } from "vitest";
import { LICENSE } from "@/lib/engine/config";
import {
  CLOSED_SINCE,
  IndexBuilder,
  MIN_OPEN_DAYS,
  createCsvParser,
  findColumns,
  fromLatLng,
  guOf,
  normDate,
  normalizeName,
  roadOf,
  toLatLng,
  toRow,
} from "@/scripts/license-index-lib.mjs";

// D4: 서울시 식품 인허가 CSV → data/license/index.json. 아래 기록은 실제 자료의 모양을 본뜬 테스트 값이다.
const HEADER_KO = [
  "개방자치단체코드",
  "관리번호",
  "인허가일자",
  "영업상태코드",
  "영업상태명",
  "폐업일자",
  "지번주소",
  "도로명주소",
  "사업장명",
  "데이터갱신일자",
  "업태구분명",
  "좌표정보(X)",
  "좌표정보(Y)",
];
const HEADER_EN = [
  "OPNSFTEAMCODE",
  "MGTNO",
  "APVPERMYMD",
  "TRDSTATEGBN",
  "TRDSTATENM",
  "DCBYMD",
  "SITEWHLADDR",
  "RDNWHLADDR",
  "BPLCNM",
  "UPDATEDT",
  "UPTAENM",
  "X",
  "Y",
];

function rec(o: Partial<Record<string, string>>): string[] {
  const v = {
    permitted: "2010-01-01",
    code: "01",
    stateName: "영업/정상",
    closed: "          ",
    jibun: "",
    road: "",
    name: "",
    updated: "2026-12-09 02:40:00.0",
    uptae: "한식",
    x: "",
    y: "",
    ...o,
  };
  return [
    "3000000",
    "M1",
    v.permitted!,
    v.code!,
    v.stateName!,
    v.closed!,
    v.jibun!,
    v.road!,
    v.name!,
    v.updated!,
    v.uptae!,
    v.x!,
    v.y!,
  ];
}

describe("상수는 lib/engine/config.ts와 같다", () => {
  test("CLOSED_SINCE·MIN_OPEN_DAYS", () => {
    expect(CLOSED_SINCE).toBe(LICENSE.CLOSED_SINCE);
    expect(MIN_OPEN_DAYS).toBe(LICENSE.MIN_OPEN_DAYS);
  });
});

describe("normalizeName — L1 lib/license와 같은 규칙", () => {
  test.each([
    ["(주)토속촌삼계탕", "토속촌삼계탕"],
    ["주식회사 명동교자", "명동교자"],
    ["㈜명동교자", "명동교자"],
    ["유한회사 을지면옥", "을지면옥"],
    ["런던베이글뮤지엄 도산점(LONDON BAGEL MUSEUM)", "런던베이글뮤지엄도산점"],
    ["테라로사 광화문지점", "테라로사광화문점"],
    ["금돼지 식당", "금돼지식당"],
    ["스타벅스 광화문D타워점", "스타벅스광화문d타워점"],
    ["Ｃａｆｅ·Ａ&Ｂ. \"원\"-점, '앞'", "cafeab원점앞"],
  ])("%s → %s", (input, out) => {
    expect(normalizeName(input)).toBe(out);
  });
});

describe("CSV 읽기", () => {
  test('따옴표 안의 쉼표·줄바꿈·""를 처리하고, 조각으로 나뉘어 들어와도 같다', () => {
    const text =
      '"a","b","c"\r\n' +
      '"1","서울특별시 종로구 종로3길 17, D타워 지상1층 104호 (청진동)","x"\r\n' +
      '"2","둘째 줄\n이어짐","say ""hi"""\n' +
      "3,,끝";
    const whole: string[][] = [];
    const p1 = createCsvParser((r: string[]) => whole.push(r));
    p1.push(text);
    p1.end();
    expect(whole).toEqual([
      ["a", "b", "c"],
      ["1", "서울특별시 종로구 종로3길 17, D타워 지상1층 104호 (청진동)", "x"],
      ["2", "둘째 줄\n이어짐", 'say "hi"'],
      ["3", "", "끝"],
    ]);
    const pieces: string[][] = [];
    const p2 = createCsvParser((r: string[]) => pieces.push(r));
    for (let i = 0; i < text.length; i += 7) p2.push(text.slice(i, i + 7));
    p2.end();
    expect(pieces).toEqual(whole);
  });
});

describe("열 찾기", () => {
  test("한글 머리글과 영문 코드 머리글 모두", () => {
    const ko = findColumns(HEADER_KO);
    const en = findColumns(HEADER_EN);
    expect(ko).toEqual(en);
    expect(ko).toMatchObject({
      name: 8,
      code: 3,
      stateName: 4,
      closed: 5,
      permitted: 2,
      road: 7,
      jibun: 6,
      x: 11,
      y: 12,
      updated: 9,
    });
  });

  test("필요한 열이 없으면 머리글을 보여 주며 멈춘다", () => {
    expect(() => findColumns(["사업장명", "인허가일자"])).toThrow(
      /열을 찾지 못했습니다[\s\S]*사업장명, 인허가일자/,
    );
  });
});

describe("값 바꾸기", () => {
  test("날짜", () => {
    expect(normDate("20250901")).toBe("2025-09-01");
    expect(normDate("2025-09-01")).toBe("2025-09-01");
    expect(normDate("2025-09-01 10:00:00.0")).toBe("2025-09-01");
    expect(normDate("          ")).toBeUndefined();
    expect(normDate("")).toBeUndefined();
  });

  test("구와 도로명", () => {
    const addr = "서울특별시 종로구 종로3길 17, D타워 지상1층 104호 (청진동)";
    expect(guOf(addr, "")).toBe("종로구");
    expect(roadOf(addr)).toBe("종로3길 17");
    expect(roadOf("서울특별시 중구 창경궁로 62-29 (주교동)")).toBe(
      "창경궁로 62-29",
    );
    expect(roadOf("서울특별시 중구 다산로 149, 1층 (신당동)")).toBe(
      "다산로 149",
    );
    expect(guOf("", "서울특별시 중구 충무로2가 12-1")).toBe("중구");
    expect(roadOf("")).toBe("");
  });

  test("좌표: EPSG:5174 ↔ 위경도, 소수 6자리", () => {
    const [x, y] = fromLatLng(37.56819, 126.998737);
    expect(x).toBeGreaterThan(190000);
    expect(x).toBeLessThan(210000);
    expect(toLatLng(String(x), String(y))).toEqual({
      lat: 37.56819,
      lng: 126.998737,
    });
    expect(toLatLng("", "")).toBeNull();
    expect(toLatLng("abc", "1")).toBeNull();
  });
});

describe("남길 기록", () => {
  const cols = findColumns(HEADER_KO);

  test("영업은 모두 남긴다(코드 01, 코드가 없으면 상태명에 '영업')", () => {
    const row = toRow(
      rec({
        name: "금돼지 식당",
        road: "서울특별시 중구 다산로 149, 1층 (신당동)",
        permitted: "20170101",
      }),
      cols,
      "general",
    );
    expect(row).toEqual({
      name: "금돼지 식당",
      gu: "중구",
      road: "다산로 149",
      state: "open",
      permitted: "2017-01-01",
      kind: "general",
    });
    expect(
      toRow(rec({ name: "가", code: "", stateName: "영업/정상" }), cols, "rest")
        ?.state,
    ).toBe("open");
  });

  test("폐업은 2022-01-01 이후, 180일 넘게 영업한 것만", () => {
    const closed = toRow(
      rec({
        name: "스타벅스 광화문D타워점",
        code: "03",
        stateName: "폐업",
        permitted: "2017-03-01",
        closed: "2025-09-01",
        road: "서울특별시 종로구 종로3길 17, D타워 지상1층 104호 (청진동)",
      }),
      cols,
      "rest",
    );
    expect(closed).toMatchObject({
      state: "closed",
      closed: "2025-09-01",
      gu: "종로구",
      road: "종로3길 17",
    });
    expect(
      toRow(
        rec({
          name: "옛집",
          code: "03",
          permitted: "2010-01-01",
          closed: "2021-12-31",
        }),
        cols,
        "general",
      ),
    ).toBeNull();
    expect(
      toRow(
        rec({
          name: "팝업",
          code: "03",
          permitted: "2025-06-01",
          closed: "2025-09-01",
        }),
        cols,
        "general",
      ),
    ).toBeNull();
    expect(
      toRow(
        rec({ name: "휴업", code: "02", stateName: "휴업" }),
        cols,
        "general",
      ),
    ).toBeNull();
  });

  test("좌표가 있을 때만 lat·lng", () => {
    const [x, y] = fromLatLng(37.577625, 126.971682);
    const row = toRow(
      rec({ name: "토속촌삼계탕", x: String(x), y: String(y) }),
      cols,
      "general",
    );
    expect(row).toMatchObject({ lat: 37.577625, lng: 126.971682 });
    expect(
      toRow(rec({ name: "좌표없음" }), cols, "general"),
    ).not.toHaveProperty("lat");
  });
});

describe("색인", () => {
  test("by_name·open_names·counts·data_date", () => {
    const cols = findColumns(HEADER_KO);
    const b = new IndexBuilder();
    const records = [
      rec({
        name: "을지면옥",
        road: "서울특별시 종로구 삼일대로30길 12 (낙원동)",
        updated: "2026-12-08 01:00:00.0",
      }),
      rec({
        name: "을지면옥",
        code: "03",
        stateName: "폐업",
        permitted: "1985-01-01",
        closed: "2024-04-08",
        road: "서울특별시 중구 충무로14길 2-1 (입정동)",
        updated: "2026-12-09 02:40:00.0",
      }),
      rec({ name: "금돼지 식당", road: "서울특별시 중구 다산로 149 (신당동)" }),
      rec({ name: "휴업집", code: "02", stateName: "휴업" }),
    ];
    for (const r of records) b.add("general", r, cols);
    const idx = b.finish({
      builtAt: "2026-12-12T00:00:00.000Z",
      fallbackDate: "2026-12-01",
    });
    expect(idx.closed_since).toBe("2022-01-01");
    expect(idx.data_date).toBe("2026-12-09");
    expect(idx.counts).toEqual({ general_read: 4, general_kept: 3 });
    expect(
      idx.by_name["을지면옥"].map((r: { state: string; gu: string }) => [
        r.state,
        r.gu,
      ]),
    ).toEqual([
      ["open", "종로구"],
      ["closed", "중구"],
    ]);
    expect(idx.by_name["금돼지식당"][0].name).toBe("금돼지 식당");
    expect(idx.open_names).toEqual(["금돼지식당", "을지면옥"]);
    expect(idx.built_at).toBe("2026-12-12T00:00:00.000Z");
  });

  test("갱신일이 없으면 파일 날짜를 쓴다", () => {
    const b = new IndexBuilder();
    const idx = b.finish({ builtAt: "x", fallbackDate: "2026-12-01" });
    expect(idx.data_date).toBe("2026-12-01");
  });
});
