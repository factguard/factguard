import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Answer, Exception, Holiday, PlaceEntry } from "@/lib/types";

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MMDD_RE = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

function isValidMmDd(value: string): boolean {
  if (!MMDD_RE.test(value)) return false;
  // 윤년(2024) 기준으로 02-29까지 허용
  return isValidIsoDate(`2024-${value}`);
}

const TimeZ = z.string().regex(HHMM_RE, "Invalid time format (expected HH:MM)");
const DateZ = z.string().refine(isValidIsoDate, "Invalid date format (expected YYYY-MM-DD)");
const MmDdZ = z.string().refine(isValidMmDd, "Invalid month-day format (expected MM-DD)");
const MonthZ = z.number().int().min(1).max(12);
const WeekdayZ = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);

const PlaceEntryZ: z.ZodType<PlaceEntry> = z.object({
  key: z.string().min(1),
  cid: z.string().min(1).nullable(),
  name_ko: z.string().min(1),
  names: z.array(z.string().min(1)).min(1),
  group: z.enum(["palace", "museum", "art", "landmark", "market", "street", "event"]),
  lat: z.number().optional(),
  lng: z.number().optional(),
  gu: z.string().optional(),
  note: z.string().optional(),
});

const HoursRuleZ = z
  .object({
    months: z.array(MonthZ).min(1),
    weekdays: z.array(WeekdayZ).optional(),
    open: TimeZ,
    close: TimeZ,
    last_entry: TimeZ.nullable(),
  })
  .refine((h) => toMinutes(h.open) < toMinutes(h.close), {
    message: "open must be earlier than close",
    path: ["close"],
  });

const AnswerZ: z.ZodType<Answer> = z.object({
  key: z.string().min(1),
  cid: z.string().min(1),
  name_ko: z.string().min(1),
  type: z.enum(["place", "event"]),
  closed_weekdays: z.array(WeekdayZ),
  closed_dates: z.array(MmDdZ),
  closed_lunar: z.array(z.string()),
  closed_nth_weekday: z
    .array(
      z.object({
        months: z.array(MonthZ).min(1),
        nth: z.number().int().min(1).max(5),
        weekday: WeekdayZ,
        note: z.string(),
      }),
    )
    .optional(),
  holiday_rule: z.enum(["none", "next_weekday_if_holiday", "unknown"]),
  period: z
    .object({
      start: DateZ,
      end: DateZ,
    })
    .refine((p) => p.start <= p.end, {
      message: "period.start must be <= period.end",
      path: ["end"],
    })
    .optional(),
  hours: z.array(HoursRuleZ),
  guided_only: z
    .object({
      weekdays: z.array(WeekdayZ),
      except_holidays: z.boolean(),
      except_last_wed: z.boolean(),
      slots: z.array(
        z.object({
          lang: z.string().min(1),
          times: z.array(TimeZ),
          months: z.array(MonthZ).min(1).optional(),
        }),
      ),
      duration_min: z.number().int().positive(),
    })
    .optional(),
  source_url: z.string(),
  mcp_source_updated_at: DateZ.nullable(),
  verified_at: DateZ.nullable(),
  notes: z.string().optional(),
});

const HolidayZ: z.ZodType<Holiday> = z.object({
  date: DateZ,
  name: z.string().min(1),
});

const ExceptionZ: z.ZodType<Exception> = z
  .object({
    id: z.string().min(1),
    cid: z.string().min(1),
    date: DateZ,
    kind: z.enum(["closed", "hours"]),
    open: TimeZ.optional(),
    close: TimeZ.optional(),
    last_entry: TimeZ.optional(),
    note: z.string().optional(),
  })
  .refine(
    (e) => {
      if (e.open !== undefined && e.close !== undefined) {
        return toMinutes(e.open) < toMinutes(e.close);
      }
      return true;
    },
    {
      message: "open must be earlier than close",
      path: ["close"],
    },
  );

type CacheEntry<T> = {
  mtimeMs: number;
  size: number;
  data: T;
};

const placesCache = new Map<string, CacheEntry<PlaceEntry[]>>();
const answersCache = new Map<string, CacheEntry<Answer[]>>();
const holidaysCache = new Map<string, CacheEntry<Holiday[]>>();

function extractItemKey(item: unknown, index: number): string {
  if (item && typeof item === "object") {
    const rec = item as Record<string, unknown>;
    if (typeof rec.key === "string" && rec.key.length > 0) return rec.key;
    if (typeof rec.id === "string" && rec.id.length > 0) return rec.id;
    if (typeof rec.date === "string" && rec.date.length > 0) return rec.date;
  }
  return `#${index}`;
}

function formatIssues(issues: z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => {
      const p = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${p}${issue.message}`;
    })
    .join("; ");
}

function validateList<T>(relPath: string, rawList: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(rawList)) {
    throw new Error(`Invalid ${relPath}: expected an array`);
  }

  return rawList.map((item, idx) => {
    const parsed = schema.safeParse(item);
    if (!parsed.success) {
      const key = extractItemKey(item, idx);
      throw new Error(`Invalid ${relPath} [key=${key}]: ${formatIssues(parsed.error.issues)}`);
    }
    return parsed.data;
  });
}

function readJsonFile(relPath: string, fullPath: string): unknown {
  const raw = fs.readFileSync(fullPath, "utf8");
  try {
    return JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON in ${relPath}: ${msg}`);
  }
}

function readCached<T>(
  relPath: string,
  cache: Map<string, CacheEntry<T>>,
  optional: boolean,
  parse: (json: unknown) => T,
  fallback: T,
): T {
  const fullPath = path.join(process.cwd(), relPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(fullPath);
  } catch (err) {
    if (optional && (err as NodeJS.ErrnoException).code === "ENOENT") {
      cache.delete(fullPath);
      return fallback;
    }
    throw err;
  }

  const cached = cache.get(fullPath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.data;
  }

  const json = readJsonFile(relPath, fullPath);
  const data = parse(json);
  cache.set(fullPath, { mtimeMs: stat.mtimeMs, size: stat.size, data });
  return data;
}

export function loadPlaces(): PlaceEntry[] {
  const relPath = "data/places.json";
  return readCached(
    relPath,
    placesCache,
    false,
    (json) => validateList(relPath, json, PlaceEntryZ),
    [],
  );
}

export function loadAnswers(): Answer[] {
  const relPath = "data/answers.json";
  return readCached(
    relPath,
    answersCache,
    false,
    (json) => {
      if (!json || typeof json !== "object" || Array.isArray(json)) {
        throw new Error(`Invalid ${relPath}: expected an object with a "places" array`);
      }
      const places = (json as Record<string, unknown>).places;
      return validateList(relPath, places, AnswerZ);
    },
    [],
  );
}

export function loadHolidays(): Holiday[] {
  const relPath = "data/holidays.json";
  return readCached(
    relPath,
    holidaysCache,
    true,
    (json) => validateList(relPath, json, HolidayZ),
    [],
  );
}

export function loadExceptions(): Exception[] {
  const relPath = "var/exceptions.json";
  const fullPath = path.join(process.cwd(), relPath);
  if (!fs.existsSync(fullPath)) {
    return [];
  }
  const json = readJsonFile(relPath, fullPath);
  return validateList(relPath, json, ExceptionZ);
}

export function saveExceptions(list: Exception[]): void {
  const relPath = "var/exceptions.json";
  const validated = validateList(relPath, list, ExceptionZ);
  const fullPath = path.join(process.cwd(), relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
}
