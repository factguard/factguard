// 실제 data/answers.json·data/holidays.json으로 판정한다. 해당 장소가 정답표에 없으면 그 사례는 건너뛴다.
import { describe, expect, it } from "vitest";
import { checkOpen } from "@/lib/engine/checkOpen";
import { loadAnswers, loadHolidays } from "@/lib/data";
import type { Answer, ReasonCode, TimeVerdict } from "@/lib/types";

const answers = loadAnswers();
const holidays = loadHolidays();
const find = (name: string): Answer | undefined => answers.find((a) => a.name_ko === name);

type Case = [name: string, date: string, arrive: string | null, stay: number, verdict: TimeVerdict, reason?: ReasonCode];

const CASES: Case[] = [
  ["창덕궁", "2026-12-14", "10:00", 60, "conflict"],
  ["경복궁", "2026-12-14", "15:40", 90, "tight"],
  ["경복궁", "2026-12-14", "16:10", 60, "conflict"],
  ["남산서울타워", "2026-12-17", "22:10", 60, "conflict"],
  ["2026 광화문 마켓", "2026-12-14", "19:00", 60, "ok"],
  ["경희궁", "2027-01-01", "10:00", 60, "conflict"],
  ["국립민속박물관", "2026-12-14", "10:00", 60, "ok"],
  ["종묘", "2026-12-17", "15:30", 60, "tight", "guided_only"],
  ["종묘", "2026-12-16", "15:30", 60, "ok", "ok_confirmed"],
  ["종묘", "2026-12-15", "10:00", 60, "conflict", "closed_weekday"],
  // 공휴일 휴무 이동(노션 MCP 테스트 6-1 #1·#2): 월요일 휴궁인 창덕궁이 3·1절(월)에는 열고 다음 날(화) 쉰다
  ["창덕궁", "2027-03-01", "10:00", 60, "ok"],
  ["창덕궁", "2027-03-02", "10:00", 60, "conflict", "closed_after_holiday"],
];

describe("실제 정답표로 판정", () => {
  for (const [name, date, arrive, stay, verdict, reason] of CASES) {
    const answer = find(name);
    it.skipIf(!answer)(`${name} ${date} ${arrive} 체류 ${stay} → ${verdict}${reason ? " " + reason : ""}`, () => {
      const r = checkOpen({ answer: answer!, official: null, date, arrive, stay_min: stay, holidays, exceptions: [] });
      expect(r.verdict).toBe(verdict);
      if (reason) expect(r.reason).toBe(reason);
    });
  }
});

// 2027년 월력요항(우주항공청 2026-06-29 발표, 한국천문연구원 달력자료와 같음). 일요일과 겹친 날도 공휴일로 넣는다.
describe("D3 공휴일 범위", () => {
  it("2026-12 ~ 2027-12를 덮는다(2027년 24일: 월력요항의 국경일·대체공휴일·노동절·제헌절 등 24일)", () => {
    const y2027 = holidays.filter((h) => h.date.startsWith("2027-"));
    expect(y2027).toHaveLength(24);
    const dates = new Set(holidays.map((h) => h.date));
    for (const d of ["2026-12-25", "2027-01-01", "2027-02-09", "2027-03-01", "2027-05-03", "2027-05-13", "2027-07-17", "2027-09-15", "2027-10-11", "2027-12-27"]) {
      expect(dates.has(d), d).toBe(true);
    }
    expect(dates.has("2027-03-02")).toBe(false);
    expect([...dates].every((d) => d >= "2026-12-01" && d <= "2027-12-31")).toBe(true);
  });
});
