import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { FixCandidate, VerifyResult } from "@/lib/types";
import verifyMonday from "@/data/mock/verify-monday.json";
import fixMonday from "@/data/mock/fix-monday.json";

// lib/types.ts를 그대로 옮긴 스키마. strictObject라 모르는 필드도 실패한다.
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const weekday = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
const match = z.enum(["alias", "search", "license", "none"]);

const reasonCode = z.enum([
  "closed_weekday", "closed_date", "closed_rule", "closed_exception", "closed_after_holiday",
  "event_out_of_period", "after_last_entry", "outside_hours", "guided_only", "guided_no_slot",
  "cut_by_close", "late", "tight_slack", "ok_confirmed", "ok_wait_open", "ok_event",
  "no_start_time", "street", "not_linked", "no_hours", "holiday_rule_unknown", "travel_unknown",
  "license_closed", "license_open", "license_ambiguous",
]);

const source = z.strictObject({
  cid: z.string().optional(),
  url: z.string().optional(),
  label: z.string().min(1),
  as_of: date.optional(),
});

const stop = z.strictObject({
  place: z.string().min(1),
  date: date.optional(),
  start: hhmm.optional(),
  stay_min: z.number().int().positive().optional(),
  quote: z.string().optional(),
});

const segment = z.strictObject({
  idx: z.number().int().nonnegative(),
  place: z.strictObject({ query: z.string(), cid: z.string().optional(), name_ko: z.string().optional(), match }),
  date,
  weekday,
  planned_start: hhmm.optional(),
  arrive_est: hhmm.optional(),
  visit_start: hhmm.optional(),
  stay_min: z.number().int().positive(),
  stay_src: z.enum(["given", "default"]),
  travel_from_prev: z
    .strictObject({
      min: z.number().nullable(),
      src: z.enum(["estimate", "none"]),
      mode: z.enum(["walk", "transit"]).optional(),
    })
    .optional(),
  fact: z.strictObject({
    verdict: z.enum(["confirmed", "mismatch", "needs_update", "no_info", "not_checkable"]),
    official: z.string().optional(),
    source: source.optional(),
  }),
  time: z.strictObject({
    verdict: z.enum(["ok", "tight", "conflict", "unknown"]),
    reason: reasonCode,
    slack_min: z.number().optional(),
  }),
  message: z.string().min(1),
  notes: z.array(z.string()).optional(),
  fix_hint: z.boolean(),
});

const verifyResult = z.strictObject({
  date,
  weekday,
  data_as_of: date,
  mode: z.enum(["live", "cache", "snapshot"]),
  segments: z.array(segment),
  summary: z.strictObject({
    ok: z.number().int(),
    tight: z.number().int(),
    conflict: z.number().int(),
    unknown: z.number().int(),
  }),
  extraction_warnings: z.array(z.string()),
  next: z.string().optional(),
  disclaimer: z.string().min(1),
});

const fixCandidate = z.strictObject({
  strategy: z.enum(["swap_day", "replace_place"]),
  why: z.string().min(1),
  date,
  stops: z.array(stop),
  recheck: verifyResult,
});

const fixResponse = z.strictObject({ candidates: z.array(fixCandidate) });

// 스키마가 lib/types.ts보다 느슨해지면 여기서 타입 오류가 난다.
const asVerify: (v: z.infer<typeof verifyResult>) => VerifyResult = (v) => v;
const asFix: (v: z.infer<typeof fixCandidate>) => FixCandidate = (v) => v;

// 판정 개수가 summary와 맞는지, 모든 구간에 source.label이 있는지.
function checkConsistency(r: VerifyResult) {
  const count = { ok: 0, tight: 0, conflict: 0, unknown: 0 };
  for (const s of r.segments) count[s.time.verdict]++;
  expect(count).toEqual(r.summary);
  r.segments.forEach((s, i) => {
    expect(s.idx).toBe(i);
    expect(s.date).toBe(r.date);
    expect(s.weekday).toBe(r.weekday);
    expect(s.fact.source?.label).toBeTruthy();
  });
}

describe("data/mock", () => {
  it("verify-monday.json과 fix-monday.json이 lib/types.ts 형식에 맞는다", () => {
    const verify = asVerify(verifyResult.parse(verifyMonday));
    checkConsistency(verify);

    const fix = fixResponse.parse(fixMonday).candidates.map(asFix);
    expect(fix.map((c) => c.strategy)).toEqual(["swap_day", "replace_place"]);
    for (const c of fix) {
      expect(c.recheck.date).toBe(c.date);
      checkConsistency(c.recheck);
    }
  });
});
