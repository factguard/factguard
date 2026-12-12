import { describe, expect, test } from "vitest";
import {
  DISCLAIMER,
  MESSAGE_CODES,
  renderMessage,
  type MessageCode,
} from "@/lib/text";
import type { Lang } from "@/lib/types";

// 런북 P3 표의 문장에 아래 값을 손으로 채운 기대값이다(코드에서 만든 것이 아니다).
const FULL = {
  weekday: "mon",
  reason: "1월 1일",
  note: "시설 점검",
  start: "2026-12-11",
  end: "2027-01-10",
  last: "16:00",
  arrive: "16:10",
  open: "09:00",
  close: "17:00",
  slots: "16:00(en), 16:20(ko)",
  stay: 90,
  late: 20,
  slack: 5,
  target: 10,
  hours: "09:00~17:00",
  wait: 15,
  closed: "2024-03-01",
  date: "2026-12-14",
  dist: 1.2,
  idx: 0,
};
const KO = {
  ...FULL,
  place: "경복궁",
  raw: "09:00~18:00 (입장 마감 17:00)",
  example: "명동교자 본점",
  from: "창덕궁",
  to: "덕수궁",
};
const EN = {
  ...FULL,
  place: "Gyeongbokgung",
  reason: "Jan 1",
  note: "maintenance",
  raw: "09:00–18:00",
  example: "Myeongdong Kyoja main",
  from: "Changdeokgung",
  to: "Deoksugung",
};

const EXPECTED: Record<MessageCode, { ko: string; en: string }> = {
  closed_weekday: {
    ko: "경복궁은 월요일 정기 휴무입니다.",
    en: "Gyeongbokgung is closed on Mondays.",
  },
  closed_date: {
    ko: "경복궁은 이 날(1월 1일) 휴관입니다.",
    en: "Gyeongbokgung is closed on this date (Jan 1).",
  },
  closed_rule: {
    ko: "경복궁: 이 날은 휴실일입니다(시설 점검).",
    en: "Gyeongbokgung is closed on this day (maintenance).",
  },
  closed_exception: {
    ko: "운영자 공지: 경복궁은 이 날 임시 휴관입니다. 시설 점검",
    en: "Notice: Gyeongbokgung is temporarily closed on this date. maintenance",
  },
  closed_after_holiday: {
    ko: "경복궁은 공휴일 다음 날이라 쉽니다.",
    en: "Gyeongbokgung is closed today, the day after a holiday.",
  },
  event_out_of_period: {
    ko: "경복궁은 2026-12-11~2027-01-10에만 열립니다.",
    en: "Gyeongbokgung runs only 2026-12-11–2027-01-10.",
  },
  after_last_entry: {
    ko: "경복궁 입장 마감은 16:00입니다. 16:10 도착은 입장할 수 없습니다.",
    en: "Last entry at Gyeongbokgung is 16:00; arriving at 16:10 is too late.",
  },
  outside_hours: {
    ko: "경복궁 운영시간은 09:00~17:00입니다. 16:10에는 이용할 수 없습니다.",
    en: "Gyeongbokgung is open 09:00–17:00; 16:10 is outside those hours.",
  },
  guided_only: {
    ko: "경복궁은 월요일에 해설사 동행 시간제 관람만 합니다. 다음 회차: 16:20(ko), 16:00(en).",
    en: "Gyeongbokgung allows guided tours only on Mondays. Next tours: 16:00(en), 16:20(ko).",
  },
  guided_no_slot: {
    ko: "경복궁은 월요일에 시간제 관람만 하는데, 도착 뒤 남은 회차가 없습니다.",
    en: "Gyeongbokgung is guided-tour only on Mondays and no tours remain after your arrival.",
  },
  cut_by_close: {
    ko: "입장 마감 16:00, 종료 17:00라 90분 관람이 빠듯합니다.",
    en: "Tight: last entry 16:00, closes 17:00; a 90-minute visit may not fit.",
  },
  late: {
    ko: "계획보다 20분 늦게 도착합니다.",
    en: "You would arrive 20 min later than planned.",
  },
  tight_slack: {
    ko: "이동 뒤 여유가 5분뿐입니다(기준 10분).",
    en: "Only 5 min of margin after travel (target 10).",
  },
  ok_confirmed: {
    ko: "공식 정보로 확인됨: 오늘 09:00~17:00, 입장 마감 16:00.",
    en: "Confirmed by official data: open 09:00–17:00 today, last entry 16:00.",
  },
  ok_wait_open: {
    ko: "09:00에 문을 엽니다. 약 15분 기다린 뒤 관람할 수 있습니다.",
    en: "Opens at 09:00; about 15 min wait.",
  },
  ok_event: {
    ko: "행사 기간(2026-12-11~2027-01-10) 중이며 오늘 09:00~17:00 운영합니다.",
    en: "Within the event period (2026-12-11–2027-01-10); open 09:00–17:00 today.",
  },
  no_start_time: {
    ko: "시작 시각이 없어 시간은 확인하지 못했습니다. 오늘 운영: 09:00~17:00.",
    en: "No start time given, so timing was not checked. Open today: 09:00–17:00.",
  },
  street: {
    ko: "경복궁은 거리·지역이라 운영시간 판정을 하지 않습니다.",
    en: "Gyeongbokgung is a street or area; opening hours are not checked.",
  },
  not_linked: {
    ko: "'경복궁'은 서울관광 공식 데이터에서 찾지 못했습니다. 방문 전 직접 확인하세요.",
    en: "'Gyeongbokgung' was not found in official Seoul tourism data; please check before visiting.",
  },
  no_hours: {
    ko: "경복궁의 운영시간은 자동으로 판정하지 못했습니다. 공식 원문: 09:00~18:00 (입장 마감 17:00)",
    en: "Opening hours for Gyeongbokgung could not be checked automatically. Official text: 09:00–18:00",
  },
  license_closed: {
    ko: "경복궁은 서울시 식품 인허가 데이터에 폐업(2024-03-01)으로 등록되어 있습니다. 방문 전 확인하세요.",
    en: "Gyeongbokgung is registered as closed (since 2024-03-01) in Seoul's food-business license data. Check before you go.",
  },
  license_open: {
    ko: "경복궁은 서울시 인허가 데이터상 영업 중입니다. 운영시간은 공식 데이터로 확인하지 못했습니다.",
    en: "Gyeongbokgung is registered as operating in Seoul's license data; opening hours could not be confirmed.",
  },
  license_ambiguous: {
    ko: "'경복궁'은 지점을 특정하지 못했습니다(예: 명동교자 본점). 지점 이름까지 적어 주세요.",
    en: "'Gyeongbokgung' matches several businesses (e.g. Myeongdong Kyoja main); please give the branch name.",
  },
  holiday_rule_unknown: {
    ko: "경복궁의 공휴일·명절 운영은 확인하지 못했습니다. 공식 누리집을 확인하세요.",
    en: "Holiday rules for Gyeongbokgung could not be confirmed; check the official site.",
  },
  travel_unknown: {
    ko: "앞 장소의 위치를 몰라 도착 시각을 계산하지 못했습니다.",
    en: "Arrival time could not be estimated (previous location unknown).",
  },
  fix_swap_day: {
    ko: "일정 전체를 2026-12-14(월요일)로 옮기면 충돌이 없습니다.",
    en: "Moving the whole day to 2026-12-14 (Monday) removes the conflict.",
  },
  // 공용 값(from 창덕궁, to 덕수궁)으로 채운 모양. 실제 날짜 값은 아래 "여러 날 고치기 문구"에서 본다.
  // "{to}로"는 받침이 있으면 틀리므로 {to}의 받침으로 으로/로를 고른다(날짜 "…일(수)"는 ㄹ받침이라 "로").
  fix_not_needed: {
    ko: "이 구간은 충돌이 아니라 고칠 필요가 없습니다.",
    en: "This stop has no conflict, so there is nothing to fix.",
  },
  fix_swap_day_multi: {
    ko: "그날 일정을 창덕궁에서 덕수궁으로 옮기면 충돌이 없습니다.",
    en: "Moving that day's plan from Changdeokgung to Deoksugung removes the conflict.",
  },
  // 표는 "{to}(…)로"이지만 받침이 있으면 "으로"가 맞다(덕수궁 → 으로).
  fix_replace_place: {
    ko: "창덕궁 대신 덕수궁(약 1.2km, 그 시각 운영)으로 바꾸면 충돌이 없습니다.",
    en: "Replace Changdeokgung with Deoksugung (about 1.2 km away, open at that time).",
  },
  // 표는 "{idx}로"이지만 0은 "영"이라 "으로"가 맞다.
  next_fix: {
    ko: "충돌 구간이 있습니다. suggest_fix를 segment_idx 0으로 호출하세요.",
    en: "There is a conflict. Call suggest_fix with segment_idx 0.",
  },
};

const LANGS: Lang[] = ["ko", "en"];

describe("renderMessage — 표 그대로", () => {
  test("코드 목록이 ReasonCode 25개 + 고치기 5개", () => {
    expect(MESSAGE_CODES).toHaveLength(30);
    expect([...MESSAGE_CODES].sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const code of Object.keys(EXPECTED) as MessageCode[]) {
    test(`${code} ko`, () =>
      expect(renderMessage(code, KO, "ko")).toBe(EXPECTED[code].ko));
    test(`${code} en`, () =>
      expect(renderMessage(code, EN, "en")).toBe(EXPECTED[code].en));
  }
});

describe("빈 값이 있어도 문장이 깨지지 않는다", () => {
  const bad = /undefined|null|NaN|[{}[\]]/;
  for (const lang of LANGS) {
    test(`모든 코드 ${lang}: 값이 전부 있을 때`, () => {
      for (const code of MESSAGE_CODES) {
        const s = renderMessage(code, lang === "ko" ? KO : EN, lang);
        expect(s.trim().length, code).toBeGreaterThan(0);
        expect(s, code).not.toMatch(bad);
      }
    });
    test(`모든 코드 ${lang}: 값이 하나도 없을 때`, () => {
      for (const code of MESSAGE_CODES) {
        const s = renderMessage(code, {}, lang);
        expect(s.trim().length, code).toBeGreaterThan(0);
        expect(s, code).not.toMatch(bad);
        expect(s, code).not.toMatch(/\s{2}|\s[.,;:)]|\(\)/);
      }
    });
  }

  test("값이 undefined·null·빈 글자·NaN이면 없는 것으로 본다", () => {
    const p = {
      place: "경복궁",
      hours: "09:00~17:00",
      last: undefined,
      x: null,
      y: "",
      z: NaN,
    };
    expect(renderMessage("ok_confirmed", p as never, "ko")).toBe(
      "공식 정보로 확인됨: 오늘 09:00~17:00.",
    );
  });

  test("입장 마감이 없으면 쉼표까지 뺀다", () => {
    expect(renderMessage("ok_confirmed", { hours: "09:00~17:00" }, "ko")).toBe(
      "공식 정보로 확인됨: 오늘 09:00~17:00.",
    );
    expect(renderMessage("ok_confirmed", { hours: "09:00~17:00" }, "en")).toBe(
      "Confirmed by official data: open 09:00–17:00 today.",
    );
    expect(
      renderMessage("cut_by_close", { close: "17:00", stay: 90 }, "ko"),
    ).toBe("종료 17:00라 90분 관람이 빠듯합니다.");
    expect(
      renderMessage("cut_by_close", { close: "17:00", stay: 90 }, "en"),
    ).toBe("Tight: closes 17:00; a 90-minute visit may not fit.");
  });

  test('raw가 없으면 "공식 원문" 부분을 뺀다', () => {
    expect(renderMessage("no_hours", { place: "광장시장" }, "ko")).toBe(
      "광장시장의 운영시간은 자동으로 판정하지 못했습니다.",
    );
    expect(renderMessage("no_hours", { place: "Gwangjang Market" }, "en")).toBe(
      "Opening hours for Gwangjang Market could not be checked automatically.",
    );
  });

  test("place가 없으면 '이 장소'로 쓰고 따옴표를 뺀다", () => {
    expect(renderMessage("not_linked", {}, "ko")).toBe(
      "이 장소는 서울관광 공식 데이터에서 찾지 못했습니다. 방문 전 직접 확인하세요.",
    );
    expect(renderMessage("not_linked", {}, "en")).toBe(
      "This place was not found in official Seoul tourism data; please check before visiting.",
    );
    expect(renderMessage("closed_weekday", { weekday: "tue" }, "ko")).toBe(
      "이 장소는 화요일 정기 휴무입니다.",
    );
  });

  test("필수 값이 없으면 대신 쓰는 문장", () => {
    expect(
      renderMessage("event_out_of_period", { place: "광화문 마켓" }, "ko"),
    ).toBe("광화문 마켓은 이 날 행사 기간이 아닙니다.");
    expect(renderMessage("after_last_entry", { place: "경복궁" }, "ko")).toBe(
      "경복궁 입장 마감 시각이 지났습니다.",
    );
    expect(
      renderMessage(
        "after_last_entry",
        { place: "경복궁", last: "16:00" },
        "ko",
      ),
    ).toBe("경복궁 입장 마감은 16:00입니다.");
  });
});

describe("조사와 요일", () => {
  test("받침에 따라 은/는 (런북 사례)", () => {
    const ko = (place: string) =>
      renderMessage("closed_weekday", { place, weekday: "mon" }, "ko");
    expect(ko("창덕궁")).toBe("창덕궁은 월요일 정기 휴무입니다.");
    expect(ko("경복궁")).toBe("경복궁은 월요일 정기 휴무입니다.");
    expect(ko("종묘")).toBe("종묘는 월요일 정기 휴무입니다.");
    expect(ko("N서울타워")).toBe("N서울타워는 월요일 정기 휴무입니다.");
    expect(ko("덕수궁(대한문)")).toBe(
      "덕수궁(대한문)은 월요일 정기 휴무입니다.",
    );
  });

  test("한글이 아니면 은(는)", () => {
    expect(renderMessage("street", { place: "DDP" }, "ko")).toBe(
      "DDP은(는) 거리·지역이라 운영시간 판정을 하지 않습니다.",
    );
  });

  test("따옴표 뒤 조사도 앞 글자 받침으로", () => {
    expect(renderMessage("not_linked", { place: "명동 구경" }, "ko")).toMatch(
      /^'명동 구경'은 /,
    );
    expect(renderMessage("not_linked", { place: "토속촌" }, "ko")).toMatch(
      /^'토속촌'은 /,
    );
    expect(renderMessage("not_linked", { place: "인사동 거리" }, "ko")).toMatch(
      /^'인사동 거리'는 /,
    );
  });

  test("으로/로: 받침 없음·ㄹ받침은 로, 나머지는 으로", () => {
    const fix = (to: string) =>
      renderMessage(
        "fix_replace_place",
        { from: "창덕궁", to, dist: 1.2 },
        "ko",
      );
    expect(fix("종묘")).toBe(
      "창덕궁 대신 종묘(약 1.2km, 그 시각 운영)로 바꾸면 충돌이 없습니다.",
    );
    expect(fix("국립현대미술관 서울")).toBe(
      "창덕궁 대신 국립현대미술관 서울(약 1.2km, 그 시각 운영)로 바꾸면 충돌이 없습니다.",
    );
    expect(fix("덕수궁")).toBe(
      "창덕궁 대신 덕수궁(약 1.2km, 그 시각 운영)으로 바꾸면 충돌이 없습니다.",
    );
    expect(
      renderMessage(
        "fix_replace_place",
        { from: "창덕궁", to: "덕수궁" },
        "ko",
      ),
    ).toBe("창덕궁 대신 덕수궁(그 시각 운영)으로 바꾸면 충돌이 없습니다.");
  });

  test("숫자는 읽는 소리로 (1 일→로, 3 삼→으로)", () => {
    expect(renderMessage("next_fix", { idx: 1 }, "ko")).toBe(
      "충돌 구간이 있습니다. suggest_fix를 segment_idx 1로 호출하세요.",
    );
    expect(renderMessage("next_fix", { idx: 3 }, "ko")).toBe(
      "충돌 구간이 있습니다. suggest_fix를 segment_idx 3으로 호출하세요.",
    );
  });

  test("요일 코드는 월요일·Monday로, 이미 바뀐 값은 그대로", () => {
    expect(
      renderMessage("guided_no_slot", { place: "종묘", weekday: "thu" }, "ko"),
    ).toMatch(/^종묘는 목요일에 /);
    expect(
      renderMessage(
        "closed_weekday",
        { place: "Jongmyo", weekday: "sun" },
        "en",
      ),
    ).toBe("Jongmyo is closed on Sundays.");
    expect(
      renderMessage(
        "closed_weekday",
        { place: "종묘", weekday: "화요일" },
        "ko",
      ),
    ).toBe("종묘는 화요일 정기 휴무입니다.");
  });
});

describe("값 다듬기", () => {
  test("공식 원문의 줄바꿈·연속 공백은 공백 하나로", () => {
    expect(
      renderMessage(
        "no_hours",
        { place: "경희궁", raw: "09:00 - 18:00\n\n휴무:  월요일 " },
        "ko",
      ),
    ).toBe(
      "경희궁의 운영시간은 자동으로 판정하지 못했습니다. 공식 원문: 09:00 - 18:00 휴무: 월요일",
    );
  });

  test("소수는 한 자리까지", () => {
    expect(
      renderMessage(
        "fix_replace_place",
        { from: "A", to: "종묘", dist: 1.234 },
        "ko",
      ),
    ).toContain("약 1.2km");
    expect(
      renderMessage(
        "fix_replace_place",
        { from: "A", to: "종묘", dist: 2 },
        "ko",
      ),
    ).toContain("약 2km");
  });

  test("값 안의 {…}는 다시 바꾸지 않는다", () => {
    expect(
      renderMessage("no_hours", { place: "경희궁", raw: "{place}" }, "ko"),
    ).toBe(
      "경희궁의 운영시간은 자동으로 판정하지 못했습니다. 공식 원문: {place}",
    );
  });

  test("여유가 음수인 tight_slack은 늦게 도착하는 문장으로", () => {
    expect(renderMessage("tight_slack", { slack: -10, target: 10 }, "ko")).toBe(
      "계획보다 10분 늦게 도착합니다.",
    );
    expect(renderMessage("tight_slack", { slack: -10, target: 10 }, "en")).toBe(
      "You would arrive 10 min later than planned.",
    );
    expect(renderMessage("tight_slack", { slack: 0, target: 10 }, "ko")).toBe(
      "이동 뒤 여유가 0분뿐입니다(기준 10분).",
    );
  });

  test("late는 장소 종류와 상관없이 같은 문장(거리형 인사동도)", () => {
    const expected = "계획보다 16분 늦게 도착합니다.";
    expect(renderMessage("late", { place: "인사동", late: 16 }, "ko")).toBe(
      expected,
    );
    expect(renderMessage("late", { place: "경복궁", late: 16 }, "ko")).toBe(
      expected,
    );
    expect(renderMessage("late", { late: 16 }, "ko")).toBe(expected);
    expect(renderMessage("late", { place: "Insadong", late: 16 }, "en")).toBe(
      "You would arrive 16 min later than planned.",
    );
    expect(renderMessage("late", {}, "ko")).toBe("계획보다 늦게 도착합니다.");
  });

  test("lang을 빼면 한국어", () => {
    expect(renderMessage("travel_unknown", {})).toBe(
      EXPECTED.travel_unknown.ko,
    );
  });
});

test("DISCLAIMER는 표 그대로", () => {
  expect(DISCLAIMER.ko).toBe(
    "공식 데이터 기준 안내이며 이동시간은 추정입니다. 방문 전 현장 공지를 확인하세요.",
  );
  expect(DISCLAIMER.en).toBe(
    "Based on official data; travel times are estimates. Check on-site notices before visiting.",
  );
});

describe("영어 문장 다듬기 (MCP 기본 언어가 en)", () => {
  test("한글 장소 이름은 장소 목록의 영문 이름으로 바꾼다", () => {
    expect(renderMessage("closed_weekday", { place: "창덕궁", weekday: "mon" }, "en")).toBe(
      "Changdeokgung is closed on Mondays.",
    );
    expect(renderMessage("closed_weekday", { place: "2026 광화문 마켓", weekday: "mon" }, "en")).toBe(
      "Gwanghwamun Market is closed on Mondays.",
    );
    expect(
      renderMessage("fix_replace_place", { from: "창덕궁", to: "국립민속박물관", dist: 1.0 }, "en"),
    ).toBe("Replace Changdeokgung with National Folk Museum (about 1 km away, open at that time).");
  });

  test("장소 목록에 없는 한글 이름은 그대로 둔다, 한국어 문장은 바꾸지 않는다", () => {
    expect(renderMessage("not_linked", { place: "명동" }, "en")).toBe(
      "'명동' was not found in official Seoul tourism data; please check before visiting.",
    );
    expect(renderMessage("closed_weekday", { place: "창덕궁", weekday: "mon" }, "ko")).toBe(
      "창덕궁은 월요일 정기 휴무입니다.",
    );
  });

  test("영어에서는 시각 범위의 ~를 –로", () => {
    expect(
      renderMessage("ok_event", { start: "2026-12-11", end: "2027-01-10", hours: "17:30~22:00" }, "en"),
    ).toBe("Within the event period (2026-12-11–2027-01-10); open 17:30–22:00 today.");
    expect(renderMessage("ok_confirmed", { hours: "09:00~17:00", last: "16:00" }, "ko")).toBe(
      "공식 정보로 확인됨: 오늘 09:00~17:00, 입장 마감 16:00.",
    );
  });
});

describe("시간제 관람 회차 정렬 (M8)", () => {
  test("lang에 맞는 회차가 먼저 오고 나머지는 기존 순서를 유지한다", () => {
    const slots = "15:40(ja), 16:00(en), 16:20(ko)";
    expect(
      renderMessage("guided_only", { place: "종묘", weekday: "thu", slots }, "en"),
    ).toBe(
      "Jongmyo allows guided tours only on Thursdays. Next tours: 16:00(en), 15:40(ja), 16:20(ko).",
    );
    expect(
      renderMessage("guided_only", { place: "종묘", weekday: "thu", slots }, "ko"),
    ).toBe(
      "종묘는 목요일에 해설사 동행 시간제 관람만 합니다. 다음 회차: 16:20(ko), 15:40(ja), 16:00(en).",
    );
  });

  test("en 요청 시 ko·zh 뒤에 있는 en 회차도 맨 앞으로 온다", () => {
    const slots = "10:20(ko), 11:00(zh), 12:00(en)";
    expect(
      renderMessage("guided_only", { place: "종묘", weekday: "mon", slots }, "en"),
    ).toBe(
      "Jongmyo allows guided tours only on Mondays. Next tours: 12:00(en), 10:20(ko), 11:00(zh).",
    );
    expect(
      renderMessage("guided_only", { place: "종묘", weekday: "mon", slots }, "ko"),
    ).toBe(
      "종묘는 월요일에 해설사 동행 시간제 관람만 합니다. 다음 회차: 10:20(ko), 11:00(zh), 12:00(en).",
    );
  });

  test("요청 lang 회차가 없거나 하나뿐이면 순서를 바꾸지 않는다", () => {
    expect(
      renderMessage(
        "guided_only",
        { place: "종묘", weekday: "fri", slots: "15:40(ja), 16:00(en)" },
        "ko",
      ),
    ).toBe(
      "종묘는 금요일에 해설사 동행 시간제 관람만 합니다. 다음 회차: 15:40(ja), 16:00(en).",
    );
    expect(
      renderMessage(
        "guided_only",
        { place: "종묘", weekday: "fri", slots: "16:20(ko)" },
        "en",
      ),
    ).toBe(
      "Jongmyo allows guided tours only on Fridays. Next tours: 16:20(ko).",
    );
  });

  test("같은 언어 회차가 여럿이면 그 순서를 유지한 채 앞에 둔다", () => {
    expect(
      renderMessage(
        "guided_only",
        { place: "종묘", weekday: "mon", slots: "09:20(ko), 10:00(en), 10:20(ko), 12:00(en)" },
        "en",
      ),
    ).toBe(
      "Jongmyo allows guided tours only on Mondays. Next tours: 10:00(en), 12:00(en), 09:20(ko), 10:20(ko).",
    );
  });
});

describe("여러 날 고치기 문구(fix_swap_day_multi)", () => {
  test("ko: 그날 일정을 {from}에서 {to}로", () => {
    expect(renderMessage("fix_swap_day_multi", { from: "1월 19일(화)", to: "1월 20일(수)" }, "ko")).toBe(
      "그날 일정을 1월 19일(화)에서 1월 20일(수)로 옮기면 충돌이 없습니다.",
    );
  });
  test("ko: 받침 있는 요일이어도 날짜(…일)는 ㄹ받침이라 '로'", () => {
    expect(renderMessage("fix_swap_day_multi", { from: "1월 19일(화)", to: "1월 21일(목)" }, "ko")).toBe(
      "그날 일정을 1월 19일(화)에서 1월 21일(목)로 옮기면 충돌이 없습니다.",
    );
  });
  test("en", () => {
    expect(renderMessage("fix_swap_day_multi", { from: "Jan 19 (Tue)", to: "Jan 20 (Wed)" }, "en")).toBe(
      "Moving that day's plan from Jan 19 (Tue) to Jan 20 (Wed) removes the conflict.",
    );
  });
  test("값이 없으면 날짜 없이", () => {
    expect(renderMessage("fix_swap_day_multi", {}, "ko")).toBe("그날 일정을 다른 날로 옮기면 충돌이 없습니다.");
    expect(renderMessage("fix_swap_day_multi", {}, "en")).toBe("Moving that day's plan to another date removes the conflict.");
  });
});
