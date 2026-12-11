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
