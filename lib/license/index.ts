// L1: 서울시 식품 인허가 색인(data/license/index.json, D4가 만든다)으로 식당·카페의 영업·폐업 등록 상태를 찾는다.
// LLM·네트워크 없음. 색인은 수십 MB라 한 번만 읽어 메모리에 둔다.
import fs from "node:fs";
import path from "node:path";
import type {
  EngineSegment,
  LicenseHit,
  LicenseIndex,
  LicenseRow,
  ReasonCode,
} from "@/lib/types";

const INDEX_PATH = "data/license/index.json";

let cached: LicenseIndex | null | undefined;

/** data/license/index.json을 한 번만 읽는다. 파일이 없거나 읽지 못하면 null(인허가 확인을 건너뛴다). */
export function loadLicenseIndex(): LicenseIndex | null {
  if (cached !== undefined) return cached;
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), INDEX_PATH), "utf8");
    const parsed = JSON.parse(raw) as LicenseIndex;
    cached =
      parsed &&
      typeof parsed.by_name === "object" &&
      parsed.by_name !== null &&
      Array.isArray(parsed.open_names)
        ? parsed
        : null;
  } catch {
    cached = null;
  }
  return cached;
}

// ---------- 이름 정규화 ----------
// scripts/license-index-lib.mjs의 normalizeName과 같은 규칙이다(테스트가 둘이 같은지 본다).
//  NFKC → 소문자 → "주식회사"·"유한회사"·"(주)"·"(유)"·"㈜" 제거 → 괄호와 그 안의 글 제거
//  → 공백·하이픈·가운뎃점·마침표·쉼표·&·따옴표 제거 → 끝의 "지점"은 "점"으로
export function normalizeName(s: string): string {
  let t = String(s).normalize("NFKC").toLowerCase();
  for (const w of ["주식회사", "유한회사", "(주)", "(유)", "㈜"])
    t = t.split(w).join("");
  t = t.replace(/\([^)]*\)/g, "");
  t = t.replace(/[\s\-‐‑–—·ㆍ•.,&"'“”‘’`]/g, "");
  if (t.endsWith("지점")) t = t.slice(0, -2) + "점";
  return t;
}

// ---------- 조회 ----------
const HANGUL = /[가-힣]/;
const placeKey = (r: LicenseRow) => `${r.gu}|${r.road}`;

/** 영업 기록을 장소(gu, road)로 센다. 장소가 1곳이거나 구 힌트로 1곳이 정해질 때만 row를 준다. */
function openHit(
  open: LicenseRow[],
  n_closed: number,
  gu_hints: string[],
): LicenseHit {
  const places = new Map<string, LicenseRow>();
  for (const r of open)
    if (!places.has(placeKey(r))) places.set(placeKey(r), r);
  const hit: LicenseHit = { status: "open", n_open: places.size, n_closed };
  const list = [...places.values()];
  if (list.length === 1) hit.row = list[0];
  else {
    const inHint = list.filter((r) => gu_hints.includes(r.gu));
    if (inHint.length === 1) hit.row = inHint[0];
  }
  return hit;
}

/** open_names(정렬됨)에서 q로 시작하고 q와 다른 첫 이름. */
function familyOf(q: string, index: LicenseIndex): string | undefined {
  const names = index.open_names;
  let lo = 0;
  let hi = names.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (names[mid] < q) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < names.length && names[i].startsWith(q); i++)
    if (names[i] !== q) return names[i];
  return undefined;
}

// JSON.parse로 읽은 by_name은 일반 객체라 "constructor"·"__proto__" 같은 이름이 상속 값으로 잡힌다.
// 자기 속성이고 배열일 때만 기록으로 본다(아니면 /api/verify가 500이 났다).
function rowsOf(index: LicenseIndex, key: string): LicenseRow[] {
  if (!Object.hasOwn(index.by_name, key)) return [];
  const rows = index.by_name[key];
  return Array.isArray(rows) ? rows : [];
}

function exampleOf(key: string, index: LicenseIndex): string {
  const rows = rowsOf(index, key);
  return (rows.find((r) => r.state === "open") ?? rows[0])?.name ?? key;
}

// 주소(gu|road) → 그 주소의 영업 기록 정규화 이름들. 폐업 판정 때만 필요해서 처음 쓸 때 만든다.
const openByPlace = new WeakMap<LicenseIndex, Map<string, string[]>>();
function openNamesAt(index: LicenseIndex, key: string): string[] {
  let map = openByPlace.get(index);
  if (!map) {
    map = new Map();
    for (const [name, rows] of Object.entries(index.by_name)) {
      for (const r of rows) {
        if (r.state !== "open" || !r.road) continue;
        const k = placeKey(r);
        const list = map.get(k);
        if (!list) map.set(k, [name]);
        else if (!list.includes(name)) list.push(name);
      }
    }
    openByPlace.set(index, map);
  }
  return map.get(key) ?? [];
}

function looseName(q: string): string {
  let t = q;
  if (t.endsWith("본점")) t = t.slice(0, -2);
  if (t.startsWith("카페")) t = t.slice(2);
  return t;
}

const NONE: LicenseHit = { status: "none", n_open: 0, n_closed: 0 };

export function lookupLicense(
  query: string,
  index: LicenseIndex,
  gu_hints: string[],
): LicenseHit {
  // 0) 데이터가 한글 상호다
  if (!HANGUL.test(query)) return { ...NONE };
  // 1)
  const q = normalizeName(query);
  if (!q) return { ...NONE };
  const exact = rowsOf(index, q);
  const open = exact.filter((r) => r.state === "open");
  const closed = exact.filter((r) => r.state === "closed");

  // 2) 어느 구에든 같은 이름의 영업 기록이 있으면 open
  if (open.length) return openHit(open, closed.length, gu_hints);

  const family = familyOf(q, index);

  // 3) 폐업 기록만 있을 때
  if (closed.length) {
    // a) 같은 이름으로 시작하는 다른 영업 이름 (예: "토속촌" → "토속촌삼계탕")
    if (family)
      return {
        status: "ambiguous",
        n_open: 0,
        n_closed: closed.length,
        example: exampleOf(family, index),
      };
    // b) 같은 주소에 앞 3글자가 같은 영업 기록 (이름만 바꿔 다시 인허가를 받은 경우)
    const head = q.slice(0, 3);
    for (const r of closed) {
      const twin = openNamesAt(index, placeKey(r)).find(
        (n) => n !== q && n.slice(0, 3) === head,
      );
      if (twin)
        return {
          status: "ambiguous",
          n_open: 0,
          n_closed: closed.length,
          example: exampleOf(twin, index),
        };
    }
    // c) 폐업일이 가장 늦은 기록
    const row = closed.reduce((a, b) =>
      (b.closed ?? "") > (a.closed ?? "") ? b : a,
    );
    return { status: "closed", n_open: 0, n_closed: closed.length, row };
  }

  // 4) 완전일치가 없을 때
  if (family)
    return {
      status: "ambiguous",
      n_open: 0,
      n_closed: 0,
      example: exampleOf(family, index),
    };
  const loose = looseName(q);
  if (loose && loose !== q) {
    const rows = rowsOf(index, loose);
    const looseOpen = rows.filter((r) => r.state === "open");
    // 느슨한 이름으로는 영업만 인정한다(closed·ambiguous를 만들지 않는다)
    if (looseOpen.length)
      return openHit(looseOpen, rows.length - looseOpen.length, gu_hints);
  }
  return { ...NONE };
}

// ---------- 판정에 반영 ----------
// 공식 데이터의 휴무·기간 판정. 인허가 폐업보다 먼저다.
const OFFICIAL_CLOSED: ReadonlySet<ReasonCode> = new Set<ReasonCode>([
  "closed_weekday",
  "closed_date",
  "closed_rule",
  "closed_exception",
  "closed_after_holiday",
  "event_out_of_period",
]);

function withNote(seg: EngineSegment, note: string): EngineSegment {
  const notes = seg.notes ?? [];
  return notes.includes(note) ? seg : { ...seg, notes: [...notes, note] };
}

function placeName(seg: EngineSegment): string {
  const p = seg.params.place;
  return p !== undefined && p !== ""
    ? String(p)
    : (seg.place.name_ko ?? seg.place.query);
}

function officialLine(hit: LicenseHit): string {
  const r = hit.row;
  if (hit.status === "closed") {
    return [
      "인허가: 폐업" + (r?.closed ? ` ${r.closed}` : ""),
      [r?.gu, r?.road].filter(Boolean).join(" "),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (!r) return `인허가: 영업 중 · 같은 이름 ${hit.n_open}곳`;
  return ["인허가: 영업 중", r.permitted ? `인허가일 ${r.permitted}` : "", r.gu]
    .filter(Boolean)
    .join(" · ");
}

/**
 * 인허가 조회 결과를 구간 판정에 반영한다. 원래 구간은 바꾸지 않고 새 객체를 돌려준다.
 * 대상: place.match가 "none"·"license"인 구간, 또는 category가 "restaurant"인 구간(서울관광 MCP의 식당).
 */
export function applyLicense(
  seg: EngineSegment,
  hit: LicenseHit | null,
  category?: string,
): EngineSegment {
  const target =
    seg.place.match === "none" ||
    seg.place.match === "license" ||
    category === "restaurant";
  if (!target || !hit || hit.status === "none") return seg;
  const reason = seg.time.reason;
  const place = placeName(seg);

  if (hit.status === "closed") {
    if (OFFICIAL_CLOSED.has(reason)) return withNote(seg, "license_closed");
    const params: Record<string, string | number> = { place };
    if (hit.row?.closed) params.closed = hit.row.closed;
    return {
      ...seg,
      time: { verdict: "conflict", reason: "license_closed" },
      fact: { ...seg.fact, verdict: "mismatch", official: officialLine(hit) },
      params,
      fix_hint: false,
    };
  }

  if (hit.status === "open") {
    if (reason !== "not_linked") return withNote(seg, "license_open");
    return {
      ...seg,
      time: { verdict: "unknown", reason: "license_open" },
      fact: { ...seg.fact, verdict: "no_info", official: officialLine(hit) },
      params: { place },
    };
  }

  // ambiguous
  if (reason !== "not_linked") return seg;
  const params: Record<string, string | number> = { place };
  if (hit.example) params.example = hit.example;
  return {
    ...seg,
    time: { verdict: "unknown", reason: "license_ambiguous" },
    params,
  };
}
