import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadAnswers,
  loadExceptions,
  loadHolidays,
  loadPlaces,
  saveExceptions,
} from "@/lib/data";
import type { Exception } from "@/lib/types";

const ORIG_CWD = process.cwd();
const tempDirs: string[] = [];

function makeTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factguard-data-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  process.chdir(ORIG_CWD);
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("lib/data", () => {
  it("실제 data/places.json, data/answers.json, data/holidays.json을 검증해 읽는다", () => {
    const places = loadPlaces();
    const answers = loadAnswers();
    const holidays = loadHolidays();

    expect(places.length).toBeGreaterThan(0);
    expect(places.some((p) => p.key === "gyeongbokgung")).toBe(true);

    expect(answers.length).toBeGreaterThan(0);
    expect(answers.some((a) => a.key === "gyeongbokgung")).toBe(true);
    expect(answers.some((a) => a.key === "gwanghwamun_market")).toBe(true);

    expect(Array.isArray(holidays)).toBe(true);
    expect(holidays.length).toBeGreaterThan(0);
  });

  it('시각이 "25:00"이면 파일명과 key를 포함한 오류를 던진다', () => {
    const dir = makeTempWorkspace();
    const dataDir = path.join(dir, "data");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, "answers.json"),
      JSON.stringify({
        _about: "설명용 키는 무시",
        extra_top_key: 123,
        places: [
          {
            _comment: "항목 설명용 키도 무시",
            key: "bad_time_place",
            cid: "KOP000001",
            name_ko: "잘못된 시각 장소",
            type: "place",
            closed_weekdays: [],
            closed_dates: ["01-01"],
            closed_lunar: [],
            holiday_rule: "none",
            hours: [
              {
                months: [1, 12],
                open: "09:00",
                close: "25:00",
                last_entry: null,
              },
            ],
            source_url: "https://example.com",
            mcp_source_updated_at: "2026-12-01",
            verified_at: null,
          },
        ],
      }),
      "utf8",
    );

    process.chdir(dir);
    expect(() => loadAnswers()).toThrow(/answers\.json.*bad_time_place/);
  });

  it("open >= close, months 범위 초과, closed_dates 형식 오류를 잡는다", () => {
    const dir = makeTempWorkspace();
    const dataDir = path.join(dir, "data");
    fs.mkdirSync(dataDir, { recursive: true });

    const baseAnswer = {
      key: "rule_check",
      cid: "KOP000002",
      name_ko: "규칙 확인",
      type: "place",
      closed_weekdays: [],
      closed_dates: [],
      closed_lunar: [],
      holiday_rule: "none",
      hours: [{ months: [1], open: "18:00", close: "09:00", last_entry: null }],
      source_url: "https://example.com",
      mcp_source_updated_at: null,
      verified_at: null,
    };

    const answersPath = path.join(dataDir, "answers.json");
    fs.writeFileSync(answersPath, JSON.stringify({ places: [baseAnswer] }), "utf8");
    process.chdir(dir);
    expect(() => loadAnswers()).toThrow(/answers\.json.*rule_check/);

    // months 13 오류
    fs.writeFileSync(
      answersPath,
      JSON.stringify({
        places: [
          {
            ...baseAnswer,
            key: "bad_month",
            hours: [{ months: [13], open: "09:00", close: "18:00", last_entry: null }],
          },
        ],
      }),
      "utf8",
    );
    expect(() => loadAnswers()).toThrow(/answers\.json.*bad_month/);

    // closed_dates YYYY-MM-DD(MM-DD 아님) 오류
    fs.writeFileSync(
      answersPath,
      JSON.stringify({
        places: [
          {
            ...baseAnswer,
            key: "bad_closed_date",
            closed_dates: ["2026-01-01"],
            hours: [{ months: [1], open: "09:00", close: "18:00", last_entry: null }],
          },
        ],
      }),
      "utf8",
    );
    expect(() => loadAnswers()).toThrow(/answers\.json.*bad_closed_date/);
  });

  it("holidays.json과 exceptions.json이 없으면 빈 배열을 돌려주고, exceptions는 저장 후 다시 읽으면 같다", () => {
    const dir = makeTempWorkspace();
    process.chdir(dir);

    expect(loadHolidays()).toEqual([]);
    expect(loadExceptions()).toEqual([]);

    const sample: Exception[] = [
      {
        id: "exc-1",
        cid: "KOP000072",
        date: "2026-12-15",
        kind: "closed",
        note: "임시 휴관",
      },
      {
        id: "exc-2",
        cid: "KOP000295",
        date: "2026-12-16",
        kind: "hours",
        open: "10:00",
        close: "16:00",
        last_entry: "15:00",
        note: "단축 운영",
      },
    ];

    saveExceptions(sample);
    expect(fs.existsSync(path.join(dir, "var", "exceptions.json"))).toBe(true);
    expect(loadExceptions()).toEqual(sample);

    // 매번 디스크에서 다시 읽는지 확인
    const updated: Exception[] = [sample[0]];
    fs.writeFileSync(
      path.join(dir, "var", "exceptions.json"),
      JSON.stringify(updated),
      "utf8",
    );
    expect(loadExceptions()).toEqual(updated);
  });

  it("파일 수정 시각이 바뀌면 places 캐시를 다시 읽는다", () => {
    const dir = makeTempWorkspace();
    const dataDir = path.join(dir, "data");
    fs.mkdirSync(dataDir, { recursive: true });
    const placesPath = path.join(dataDir, "places.json");

    fs.writeFileSync(
      placesPath,
      JSON.stringify([
        {
          key: "p1",
          cid: "KOP1",
          name_ko: "장소1",
          names: ["장소1"],
          group: "palace",
        },
      ]),
      "utf8",
    );

    process.chdir(dir);
    expect(loadPlaces().map((p) => p.key)).toEqual(["p1"]);

    fs.writeFileSync(
      placesPath,
      JSON.stringify([
        {
          key: "p1",
          cid: "KOP1",
          name_ko: "장소1",
          names: ["장소1"],
          group: "palace",
        },
        {
          key: "p2",
          cid: "KOP2",
          name_ko: "장소2",
          names: ["장소2"],
          group: "museum",
        },
      ]),
      "utf8",
    );
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(placesPath, future, future);

    expect(loadPlaces().map((p) => p.key)).toEqual(["p1", "p2"]);
  });
});
