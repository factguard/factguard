import fs from "node:fs";
import path from "node:path";
import { loadPlaces } from "@/lib/data";
import type { PlaceEntry, VerifyResult } from "@/lib/types";

const MAX_QUERY_LEN = 40;

type VerdictLogRow = {
  ts: string;
  client: "web" | "mcp";
  date: string;
  cid: string | null;
  key: string | null;
  verdict: string;
  reason: string;
  fact: string;
  query: string | null;
};

function findPlaceKey(
  places: PlaceEntry[],
  cid?: string,
  nameKo?: string,
): string | null {
  if (cid) {
    const byCid = places.find((p) => p.cid === cid);
    if (byCid) return byCid.key;
  }
  if (nameKo) {
    const byName = places.find((p) => p.name_ko === nameKo);
    if (byName) return byName.key;
  }
  return null;
}

export function logVerdicts(result: VerifyResult, client: "web" | "mcp"): void {
  try {
    if (!result.segments.length) return;

    let places: PlaceEntry[] = [];
    try {
      places = loadPlaces();
    } catch {
      places = [];
    }

    const ts = new Date().toISOString();
    const lines = result.segments
      .map((seg) => {
        const row: VerdictLogRow = {
          ts,
          client,
          date: seg.date,
          cid: seg.place.cid ?? null,
          key: findPlaceKey(places, seg.place.cid, seg.place.name_ko),
          verdict: seg.time.verdict,
          reason: seg.time.reason,
          fact: seg.fact.verdict,
          query:
            seg.place.match === "none"
              ? seg.place.query.trim().slice(0, MAX_QUERY_LEN)
              : null,
        };
        return JSON.stringify(row);
      })
      .join("\n");

    const filePath = path.join(process.cwd(), "var", "verdicts.jsonl");
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, `${lines}\n`, "utf8");
  } catch {
    // 쓰기 실패는 삼키고 판정 응답은 그대로 낸다.
  }
}
