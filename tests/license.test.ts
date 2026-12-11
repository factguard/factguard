import { describe, expect, test } from "vitest";
import { applyLicense, lookupLicense, normalizeName } from "@/lib/license";
import { normalizeName as scriptNormalize } from "@/scripts/license-index-lib.mjs";
import type {
  EngineSegment,
  LicenseHit,
  LicenseIndex,
  LicenseRow,
  ReasonCode,
  TimeVerdict,
} from "@/lib/types";

// L1: 서울시 식품 인허가 색인으로 식당·카페의 영업·폐업 등록 상태를 찾는다.
// 아래 기록은 12/10 실제 자료의 모양을 본뜬 테스트 값이다.
type R = [
  name: string,
  state: "open" | "closed",
  gu: string,
  road: string,
  closed?: string,
  permitted?: string,
];
const ROWS: R[] = [
  [
    "스타벅스 광화문D타워점",
    "closed",
    "종로구",
    "종로3길 17",
    "2025-09-01",
    "2017-03-01",
  ],
  ["폴 바셋 광화문 디타워점", "open", "종로구", "종로3길 17"],
  ["을지면옥", "open", "종로구", "삼일대로30길 12", undefined, "1985-01-01"],
  ["을지면옥", "closed", "중구", "충무로14길 2-1", "2024-04-08", "1985-01-01"],
  [
    "(주)토속촌삼계탕",
    "open",
    "종로구",
    "자하문로5길 5",
    undefined,
    "1990-07-06",
  ],
  ["토속촌", "closed", "강서구", "강서로 1", "2023-05-01", "2010-01-01"],
  [
    "광화문국밥",
    "closed",
    "영등포구",
    "국제금융로8길 16",
    "2023-12-29",
    "2020-01-01",
  ],
  ["광화문국밥 신세계본점", "open", "중구", "퇴계로 77"],
  ["금돼지 식당", "open", "중구", "다산로 149"],
  [
    "런던베이글뮤지엄 도산점(LONDON BAGEL MUSEUM)",
    "open",
    "강남구",
    "언주로168길 33",
  ],
  ["주식회사 명동교자", "open", "중구", "명동10길 29"],
  ["명동교자", "open", "중구", "명동10길 10"],
  ["명동교자", "open", "서초구", "서초대로 1"],
  ["테라로사 광화문지점", "open", "종로구", "종로 33"],
  [
    "스타커피 종로점",
    "closed",
    "종로구",
    "종로 10",
    "2024-06-30",
    "2019-01-01",
  ],
  ["스타커피 종로1가점", "open", "종로구", "종로 10"],
];

function makeIndex(rows: R[]): LicenseIndex {
  const by_name: Record<string, LicenseRow[]> = {};
  const open = new Set<string>();
  for (const [name, state, gu, road, closed, permitted] of rows) {
    const row: LicenseRow = { name, gu, road, state, kind: "general" };
    if (closed) row.closed = closed;
    if (permitted) row.permitted = permitted;
    const key = normalizeName(name);
    (by_name[key] ??= []).push(row);
    if (state === "open") open.add(key);
  }
  return {
    built_at: "2026-12-12T00:00:00.000Z",
    data_date: "2026-12-10",
    closed_since: "2022-01-01",
    counts: {},
    by_name,
    open_names: [...open].sort(),
  };
}
const INDEX = makeIndex(ROWS);
const look = (q: string, hints: string[] = []) =>
  lookupLicense(q, INDEX, hints);

describe("normalizeName — scripts/build-license-index와 같은 규칙", () => {
  test.each([
    "(주)토속촌삼계탕",
    "주식회사 명동교자",
    "㈜명동교자",
    "런던베이글뮤지엄 도산점(LONDON BAGEL MUSEUM)",
    "테라로사 광화문지점",
    "금돼지 식당",
    "스타벅스 광화문D타워점",
    "Ｃａｆｅ·Ａ&Ｂ. \"원\"-점, '앞'",
  ])("%s", (s) => {
    expect(normalizeName(s)).toBe(scriptNormalize(s));
  });
});

describe("lookupLicense", () => {
  test("스타벅스 광화문D타워점 → closed (같은 주소의 폴 바셋은 앞 3글자가 달라 영향 없음)", () => {
    const hit = look("스타벅스 광화문D타워점");
    expect(hit.status).toBe("closed");
    expect(hit.row?.closed).toBe("2025-09-01");
    expect(hit.n_closed).toBe(1);
  });

  test("을지면옥 → open(종로구). 중구 힌트를 줘도 폐업이 되지 않는다", () => {
    const hit = look("을지면옥");
    expect(hit).toMatchObject({ status: "open", n_open: 1, n_closed: 1 });
    expect(hit.row?.gu).toBe("종로구");
    const hinted = look("을지면옥", ["중구"]);
    expect(hinted.status).toBe("open");
    expect(hinted.row?.gu).toBe("종로구");
  });

  test("토속촌 → ambiguous(토속촌삼계탕이 영업 중) / 토속촌삼계탕·토속촌 삼계탕 → open", () => {
    const hit = look("토속촌");
    expect(hit.status).toBe("ambiguous");
    expect(hit.example).toContain("토속촌삼계탕");
    for (const q of ["토속촌삼계탕", "토속촌 삼계탕"]) {
      const h = look(q);
      expect(h.status).toBe("open");
      expect(h.row?.permitted).toBe("1990-07-06");
    }
  });

  test("광화문국밥 → ambiguous / 금돼지식당 → open / 런던베이글뮤지엄 도산점 → open(괄호 제거)", () => {
    expect(look("광화문국밥")).toMatchObject({
      status: "ambiguous",
      example: "광화문국밥 신세계본점",
    });
    expect(look("금돼지식당").row?.road).toBe("다산로 149");
    expect(look("런던베이글뮤지엄 도산점").status).toBe("open");
  });

  test("명동교자 → open 3곳, row 없음 / 서초구 힌트 → 서초구 / 중구 힌트 → 2곳이라 row 없음", () => {
    const hit = look("명동교자");
    expect(hit).toMatchObject({ status: "open", n_open: 3 });
    expect(hit.row).toBeUndefined();
    expect(look("명동교자", ["서초구"]).row?.gu).toBe("서초구");
    expect(look("명동교자", ["중구"]).row).toBeUndefined();
    expect(look("명동교자", ["중구"]).n_open).toBe(3);
  });

  test("느슨한 이름: 명동교자 본점 → open / 테라로사 광화문점 → open(지점 → 점)", () => {
    expect(look("명동교자 본점")).toMatchObject({ status: "open", n_open: 3 });
    expect(look("테라로사 광화문점").status).toBe("open");
    expect(look("카페 금돼지식당").status).toBe("open");
  });

  test("느슨한 이름으로는 closed·ambiguous를 만들지 않는다", () => {
    // 느슨한 이름 "광화문국밥"·"토속촌"은 폐업 기록뿐 → none
    expect(look("광화문국밥본점").status).toBe("none");
    expect(look("토속촌 본점").status).toBe("none");
  });

  test("스타커피 종로점 → ambiguous(같은 주소에 앞 3글자가 같은 영업 기록)", () => {
    expect(look("스타커피 종로점").status).toBe("ambiguous");
  });

  test("Hidden Garden Cafe → none(한글 없음) / 없는집 → none", () => {
    expect(look("Hidden Garden Cafe")).toEqual({
      status: "none",
      n_open: 0,
      n_closed: 0,
    });
    expect(look("없는집").status).toBe("none");
  });
});

function seg(
  match: EngineSegment["place"]["match"],
  verdict: TimeVerdict,
  reason: ReasonCode,
  extra: Partial<EngineSegment> = {},
): EngineSegment {
  return {
    idx: 1,
    place: { query: "가게", match },
    date: "2026-12-14",
    weekday: "mon",
    stay_min: 60,
    stay_src: "default",
    fact: { verdict: "no_info" },
    time: { verdict, reason },
    fix_hint: verdict === "conflict" && match !== "none",
    params: { place: "가게", weekday: "mon", stay: 60 },
    ...extra,
  };
}
const CLOSED: LicenseHit = {
  status: "closed",
  n_open: 0,
  n_closed: 1,
  row: {
    name: "가게",
    gu: "종로구",
    road: "종로3길 17",
    state: "closed",
    closed: "2025-09-01",
    kind: "rest",
  },
};
const OPEN: LicenseHit = {
  status: "open",
  n_open: 1,
  n_closed: 0,
  row: {
    name: "가게",
    gu: "종로구",
    road: "자하문로5길 5",
    state: "open",
    permitted: "1990-07-06",
    kind: "general",
  },
};
const AMBIG: LicenseHit = {
  status: "ambiguous",
  n_open: 0,
  n_closed: 1,
  example: "토속촌삼계탕",
};

describe("applyLicense", () => {
  test("match none·not_linked + closed → conflict·license_closed·fix_hint false", () => {
    const out = applyLicense(seg("none", "unknown", "not_linked"), CLOSED);
    expect(out.time).toEqual({ verdict: "conflict", reason: "license_closed" });
    expect(out.fact.verdict).toBe("mismatch");
    expect(out.fact.official).toBe(
      "인허가: 폐업 2025-09-01 · 종로구 종로3길 17",
    );
    expect(out.params).toEqual({ place: "가게", closed: "2025-09-01" });
    expect(out.fix_hint).toBe(false);
  });

  test("match none·not_linked + open → unknown·license_open", () => {
    const out = applyLicense(seg("none", "unknown", "not_linked"), OPEN);
    expect(out.time).toEqual({ verdict: "unknown", reason: "license_open" });
    expect(out.fact).toMatchObject({
      verdict: "no_info",
      official: "인허가: 영업 중 · 인허가일 1990-07-06 · 종로구",
    });
    expect(out.params).toEqual({ place: "가게" });
  });

  test("match none·not_linked + ambiguous → unknown·license_ambiguous, example", () => {
    const out = applyLicense(seg("none", "unknown", "not_linked"), AMBIG);
    expect(out.time).toEqual({
      verdict: "unknown",
      reason: "license_ambiguous",
    });
    expect(out.params).toEqual({ place: "가게", example: "토속촌삼계탕" });
  });

  test("match license·late(conflict) + closed → license_closed로 바뀐다", () => {
    const out = applyLicense(
      seg("license", "conflict", "late", {
        time: { verdict: "conflict", reason: "late", slack_min: -40 },
      }),
      CLOSED,
    );
    expect(out.time).toEqual({ verdict: "conflict", reason: "license_closed" });
    expect(out.fix_hint).toBe(false);
  });

  test("match license·tight_slack + open → 판정 그대로, notes에 license_open", () => {
    const before = seg("license", "tight", "tight_slack", {
      time: { verdict: "tight", reason: "tight_slack", slack_min: 5 },
    });
    const out = applyLicense(before, OPEN);
    expect(out.time).toEqual(before.time);
    expect(out.notes).toEqual(["license_open"]);
  });

  test("restaurant·no_hours + closed → conflict·license_closed / + open → no_hours 그대로, notes에 license_open", () => {
    const base = seg("search", "unknown", "no_hours", {
      fact: { verdict: "no_info", official: "매일 11:00~21:00" },
    });
    expect(applyLicense(base, CLOSED, "restaurant").time).toEqual({
      verdict: "conflict",
      reason: "license_closed",
    });
    const open = applyLicense(base, OPEN, "restaurant");
    expect(open.time.reason).toBe("no_hours");
    expect(open.notes).toEqual(["license_open"]);
    expect(open.fact.official).toBe("매일 11:00~21:00");
  });

  test("restaurant·closed_weekday + closed → 판정 그대로, notes에 license_closed", () => {
    const base = seg("search", "conflict", "closed_weekday", {
      notes: ["stale_official"],
    });
    const out = applyLicense(base, CLOSED, "restaurant");
    expect(out.time).toEqual(base.time);
    expect(out.notes).toEqual(["stale_official", "license_closed"]);
    expect(base.notes).toEqual(["stale_official"]); // 원래 구간은 바꾸지 않는다
  });

  test("대상이 아니면 그대로: 궁궐(alias) 구간, 식당이 아닌 search 구간, hit null·none", () => {
    const palace = seg("alias", "conflict", "late");
    expect(applyLicense(palace, CLOSED)).toEqual(palace);
    const attraction = seg("search", "unknown", "no_hours");
    expect(applyLicense(attraction, CLOSED, "attraction")).toEqual(attraction);
    const none = seg("none", "unknown", "not_linked");
    expect(applyLicense(none, null)).toEqual(none);
    expect(
      applyLicense(none, { status: "none", n_open: 0, n_closed: 0 }),
    ).toEqual(none);
  });

  test("open인데 지점을 못 정했으면(row 없음) 곳 수를 적는다", () => {
    const out = applyLicense(seg("none", "unknown", "not_linked"), {
      status: "open",
      n_open: 3,
      n_closed: 0,
    });
    expect(out.fact.official).toBe("인허가: 영업 중 · 같은 이름 3곳");
  });
});

describe("색인 이름이 Object 기본 속성과 같을 때(리뷰: /api/verify 500)", () => {
  // JSON.parse로 읽은 by_name은 일반 객체라 constructor·__proto__가 상속 값으로 잡힌다.
  test.each(["카페 constructor", "(맛집)__proto__", "카페 __proto__"])(
    "%s → none, 예외 없음",
    (q) => {
      expect(() => look(q)).not.toThrow();
      expect(look(q).status).toBe("none");
    },
  );

  test("JSON으로 읽은 색인에서도 같다", () => {
    const parsed = JSON.parse(JSON.stringify(INDEX)) as LicenseIndex;
    expect(lookupLicense("카페 constructor", parsed, []).status).toBe("none");
    expect(lookupLicense("(맛집)__proto__", parsed, []).status).toBe("none");
  });
});
