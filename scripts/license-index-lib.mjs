// D4: 서울시 식품 인허가 CSV → LicenseIndex(lib/types.ts) 만들기의 순수 함수 모음.
// scripts/build-license-index.mjs가 파일을 읽어 이 함수들로 색인을 만든다. 테스트는 tests/license-index.test.ts.
import proj4 from "proj4";

// lib/engine/config.ts의 LICENSE와 같은 값(스크립트는 .mjs라 TS를 import하지 않는다. 테스트가 둘이 같은지 본다).
export const CLOSED_SINCE = "2022-01-01";
export const MIN_OPEN_DAYS = 180;

// ---------- 이름 정규화 ----------
// L1의 lib/license에서도 똑같은 규칙을 쓴다:
//  NFKC → 소문자 → "주식회사"·"유한회사"·"(주)"·"(유)"·"㈜" 제거 → 괄호와 그 안의 글 제거
//  → 공백·하이픈·가운뎃점·마침표·쉼표·&·따옴표 제거 → 끝의 "지점"은 "점"으로
export function normalizeName(s) {
  let t = String(s).normalize("NFKC").toLowerCase();
  // NFKC가 "㈜"를 "(주)"로 바꾸므로 "(주)" 제거로 둘 다 지워진다.
  for (const w of ["주식회사", "유한회사", "(주)", "(유)", "㈜"])
    t = t.split(w).join("");
  t = t.replace(/\([^)]*\)/g, "");
  t = t.replace(/[\s\-‐‑–—·ㆍ•.,&"'“”‘’`]/g, "");
  if (t.endsWith("지점")) t = t.slice(0, -2) + "점";
  return t;
}

// ---------- CSV (따옴표 안의 쉼표·줄바꿈·"" 처리, 조각 단위로 받는다) ----------
export function createCsvParser(onRow) {
  let row = [];
  let field = "";
  let inQuotes = false;
  let quoteSeen = false; // 따옴표 안에서 " 를 하나 본 상태(다음 글자로 닫힘/"" 판단)
  let started = false; // 이 줄에 글자가 하나라도 있었는지

  function endField() {
    row.push(field);
    field = "";
  }
  function endRow() {
    endField();
    onRow(row);
    row = [];
    started = false;
  }

  return {
    push(chunk) {
      for (let i = 0; i < chunk.length; i++) {
        const c = chunk[i];
        if (inQuotes) {
          if (quoteSeen) {
            quoteSeen = false;
            if (c === '"') {
              field += '"';
              continue;
            }
            inQuotes = false; // 닫는 따옴표였다. 이 글자는 따옴표 밖에서 다시 본다.
          } else if (c === '"') {
            quoteSeen = true;
            continue;
          } else {
            field += c;
            continue;
          }
        }
        if (c === '"' && field === "") {
          inQuotes = true;
          started = true;
        } else if (c === ",") {
          endField();
          started = true;
        } else if (c === "\n") {
          endRow();
        } else if (c === "\r") {
          // \r\n의 \r은 버린다.
        } else {
          field += c;
          started = true;
        }
      }
    },
    end() {
      if (quoteSeen) {
        quoteSeen = false;
        inQuotes = false;
      }
      if (started || field !== "" || row.length > 0) endRow();
    },
  };
}

// ---------- 열 찾기 (한글 머리글·영문 코드 모두) ----------
const COLUMNS = {
  name: ["사업장명", "BPLCNM"],
  code: ["영업상태코드", "TRDSTATEGBN"],
  stateName: ["영업상태명", "TRDSTATENM"],
  closed: ["폐업일자", "DCBYMD"],
  permitted: ["인허가일자", "APVPERMYMD"],
  road: ["도로명주소", "RDNWHLADDR"],
  jibun: ["지번주소", "SITEWHLADDR"],
  uptae: ["업태구분명", "UPTAENM"],
  x: ["좌표정보(X)", "좌표정보(x)", "X"],
  y: ["좌표정보(Y)", "좌표정보(y)", "Y"],
  updated: ["데이터갱신일자", "UPDATEDT"],
};
const REQUIRED = [
  "name",
  "code",
  "stateName",
  "closed",
  "permitted",
  "road",
  "jibun",
  "x",
  "y",
];

export function findColumns(header) {
  const clean = header.map((h) => String(h).replace(/^﻿/, "").trim());
  const cols = {};
  for (const [key, names] of Object.entries(COLUMNS)) {
    const i = clean.findIndex((h) => names.includes(h));
    if (i >= 0) cols[key] = i;
  }
  const missing = REQUIRED.filter((k) => cols[k] === undefined);
  if (missing.length) {
    throw new Error(
      `필요한 열을 찾지 못했습니다: ${missing.join(", ")}\n머리글: ${clean.join(", ")}`,
    );
  }
  return cols;
}

// ---------- 값 ----------
export function normDate(s) {
  const t = String(s ?? "").trim();
  if (/^\d{8}$/.test(t))
    return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  return undefined;
}

/** 주소의 "서울특별시 ○○구". 도로명주소가 비면 지번주소. 없으면 "". */
export function guOf(road, jibun) {
  const addr = String(road ?? "").trim() || String(jibun ?? "").trim();
  const m =
    addr.match(/서울특별시\s+(\S+구)(?:\s|$)/) ??
    addr.match(/(?:^|\s)(\S+구)\s/);
  return m ? m[1] : "";
}

/** 도로명주소에서 구 다음의 "길 이름 건물번호" (예: "종로3길 17"). */
export function roadOf(road) {
  const s = String(road ?? "").trim();
  if (!s) return "";
  const rest = s
    .replace(/^서울특별시\s+\S+구\s+/, "")
    .split(",")[0]
    .replace(/\s*\(.*$/, "")
    .trim();
  const m = rest.match(/^(\S+)\s+(지하\s+)?(\d+(?:-\d+)?)/);
  return m ? `${m[1]} ${m[2] ?? ""}${m[3]}` : rest;
}

// 좌표계 EPSG:5174(중부원점, Bessel). EPSG:2097을 쓰면 약 250m 어긋난다.
const EPSG5174 =
  "+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43";
const toWgs = proj4(EPSG5174, "WGS84");
const round6 = (n) => Math.round(n * 1e6) / 1e6;

/** X·Y(EPSG:5174) → { lat, lng } 소수 6자리. 숫자가 아니면 null. */
export function toLatLng(x, y) {
  const xs = String(x ?? "").trim();
  const ys = String(y ?? "").trim();
  if (!xs || !ys) return null;
  const xn = Number(xs);
  const yn = Number(ys);
  if (!Number.isFinite(xn) || !Number.isFinite(yn)) return null;
  const [lng, lat] = toWgs.forward([xn, yn]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat: round6(lat), lng: round6(lng) };
}

/** 위경도 → X·Y(EPSG:5174). 시험용. */
export function fromLatLng(lat, lng) {
  return toWgs.inverse([lng, lat]);
}

function daysBetween(a, b) {
  return (
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000
  );
}

/**
 * CSV 한 줄 → LicenseRow. 남기지 않을 기록이면 null.
 * 영업(코드 "01", 코드가 없으면 상태명에 "영업")은 모두.
 * 폐업(코드 "03")은 폐업일자가 CLOSED_SINCE 이후이고 영업 기간(폐업일자 − 인허가일자)이 MIN_OPEN_DAYS 이상인 것만.
 */
export function toRow(rec, cols, kind) {
  const name = String(rec[cols.name] ?? "").trim();
  if (!name) return null;
  const code = String(rec[cols.code] ?? "").trim();
  const stateName = String(rec[cols.stateName] ?? "").trim();
  const permitted = normDate(rec[cols.permitted]);
  const closed = normDate(rec[cols.closed]);

  let state;
  if (code === "01" || (!code && stateName.includes("영업"))) state = "open";
  else if (code === "03") {
    if (!closed || closed < CLOSED_SINCE) return null;
    if (!permitted || daysBetween(permitted, closed) < MIN_OPEN_DAYS)
      return null;
    state = "closed";
  } else return null;

  const roadAddr = rec[cols.road];
  const row = {
    name,
    gu: guOf(roadAddr, rec[cols.jibun]),
    road: roadOf(roadAddr),
    state,
  };
  if (state === "closed") row.closed = closed;
  if (permitted) row.permitted = permitted;
  row.kind = kind;
  const ll = toLatLng(rec[cols.x], rec[cols.y]);
  if (ll) {
    row.lat = ll.lat;
    row.lng = ll.lng;
  }
  return row;
}

// ---------- 색인 ----------
export class IndexBuilder {
  constructor() {
    this.byName = Object.create(null);
    this.openNames = new Set();
    this.counts = {};
    this.maxUpdated = undefined;
  }

  add(kind, rec, cols) {
    this.counts[`${kind}_read`] = (this.counts[`${kind}_read`] ?? 0) + 1;
    this.counts[`${kind}_kept`] ??= 0;
    if (cols.updated !== undefined) {
      const u = normDate(rec[cols.updated]);
      if (u && (!this.maxUpdated || u > this.maxUpdated)) this.maxUpdated = u;
    }
    const row = toRow(rec, cols, kind);
    if (!row) return;
    const key = normalizeName(row.name);
    if (!key) return;
    this.counts[`${kind}_kept`] += 1;
    (this.byName[key] ??= []).push(row);
    if (row.state === "open") this.openNames.add(key);
  }

  finish({ builtAt, fallbackDate }) {
    return {
      built_at: builtAt,
      data_date: this.maxUpdated ?? fallbackDate,
      closed_since: CLOSED_SINCE,
      counts: this.counts,
      by_name: this.byName,
      open_names: [...this.openNames].sort(),
    };
  }
}
