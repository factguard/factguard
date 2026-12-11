import fs from "node:fs";
import path from "node:path";
import { loadPlaces } from "@/lib/data";
import type { PlaceEntry } from "@/lib/types";

export type BacklogRow = {
  kind: string;
  cid: string;
  name: string;
  count: number;
  last_seen: string;
};

type VerdictLine = {
  ts?: unknown;
  cid?: unknown;
  key?: unknown;
  verdict?: unknown;
  reason?: unknown;
  fact?: unknown;
  query?: unknown;
};

function resolvePlaceName(
  places: PlaceEntry[],
  cid: string,
  key: string,
  fallback: string,
): string {
  if (cid) {
    const byCid = places.find((p) => p.cid === cid);
    if (byCid) return byCid.name_ko;
  }
  if (key) {
    const byKey = places.find((p) => p.key === key);
    if (byKey) return byKey.name_ko;
  }
  return fallback || key || cid;
}

export function buildBacklog(verdictsPath?: string): BacklogRow[] {
  const filePath = verdictsPath ?? path.join(process.cwd(), "var", "verdicts.jsonl");
  if (!fs.existsSync(filePath)) {
    return [];
  }

  let places: PlaceEntry[] = [];
  try {
    places = loadPlaces();
  } catch {
    places = [];
  }

  const raw = fs.readFileSync(filePath, "utf8");
  const acc = new Map<string, BacklogRow>();

  const bump = (kind: string, cid: string, name: string, ts: string) => {
    const mapKey = `${kind}\0${cid}\0${name}`;
    const existing = acc.get(mapKey);
    if (existing) {
      existing.count += 1;
      if (ts && ts > existing.last_seen) existing.last_seen = ts;
    } else {
      acc.set(mapKey, { kind, cid, name, count: 1, last_seen: ts });
    }
  };

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let parsed: VerdictLine;
    try {
      parsed = JSON.parse(trimmed) as VerdictLine;
    } catch {
      continue;
    }

    const ts = typeof parsed.ts === "string" ? parsed.ts : "";
    const cid = typeof parsed.cid === "string" ? parsed.cid : "";
    const key = typeof parsed.key === "string" ? parsed.key : "";
    const verdict = typeof parsed.verdict === "string" ? parsed.verdict : "";
    const reason = typeof parsed.reason === "string" ? parsed.reason : "";
    const fact = typeof parsed.fact === "string" ? parsed.fact : "";
    const query = typeof parsed.query === "string" ? parsed.query : "";

    // 1) conflict · tight의 reason 코드별
    if ((verdict === "conflict" || verdict === "tight") && reason) {
      const name = resolvePlaceName(places, cid, key, query);
      bump(reason, cid, name, ts);
    }

    // 2) not_in_official (match none, name은 query)
    if (query.length > 0) {
      bump("not_in_official", "", query, ts);
    }

    // 3) stale_official (fact needs_update)
    if (fact === "needs_update") {
      const name = resolvePlaceName(places, cid, key, query);
      bump("stale_official", cid, name, ts);
    }
  }

  return [...acc.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (b.last_seen !== a.last_seen) return b.last_seen.localeCompare(a.last_seen);
    if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
    return a.name.localeCompare(b.name);
  });
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function backlogToCsv(rows: BacklogRow[]): string {
  const header = "kind,cid,name,count,last_seen";
  const body = rows.map((r) =>
    [r.kind, r.cid, r.name, r.count, r.last_seen].map(escapeCsvCell).join(","),
  );
  return `\uFEFF${[header, ...body].join("\r\n")}\r\n`;
}
