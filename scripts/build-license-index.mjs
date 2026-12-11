// D4: data/raw/의 서울시 식품 인허가 CSV 3개(일반음식점 OA-16094, 휴게음식점 OA-16095, 제과점영업 OA-16084)를
// 읽어 data/license/index.json(LicenseIndex, lib/types.ts)을 만든다. 규칙은 scripts/license-index-lib.mjs.
// 실행: npm run license:build
// 출처: 서울 열린데이터광장 식품 인허가 정보(일반음식점·휴게음식점·제과점영업). data/raw/·data/license/는 git에 올리지 않는다.
import fs from "node:fs";
import path from "node:path";
import {
  IndexBuilder,
  createCsvParser,
  findColumns,
  normalizeName,
} from "./license-index-lib.mjs";

const RAW = "data/raw";
const OUT = "data/license/index.json";
const KINDS = [
  { kind: "general", label: "일반음식점", re: /general|일반음식점|16094/i },
  { kind: "rest", label: "휴게음식점", re: /rest|휴게음식점|16095/i },
  { kind: "bakery", label: "제과점영업", re: /bakery|제과점|16084/i },
];

function pickFiles() {
  const names = fs.existsSync(RAW)
    ? fs.readdirSync(RAW).filter((f) => /\.csv$/i.test(f))
    : [];
  const out = [];
  for (const k of KINDS) {
    const f = names.find((n) => k.re.test(n));
    if (!f) {
      console.error(
        `${k.label} CSV가 ${RAW}/에 없습니다. (있는 파일: ${names.join(", ") || "없음"}) 색인을 만들지 않았습니다.`,
      );
      process.exit(1);
    }
    out.push({ ...k, file: path.join(RAW, f) });
  }
  return out;
}

/** 앞부분을 UTF-8로 엄격하게 읽어 보고 깨지면 EUC-KR. */
function detectEncoding(file) {
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(65536);
  const n = fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);
  // 잘린 마지막 글자 때문에 틀리지 않게 끝 4바이트는 빼고 본다.
  const head = buf.subarray(0, Math.max(0, n - 4));
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(head);
    return "utf-8";
  } catch {
    return "euc-kr";
  }
}

async function readFile(entry, builder) {
  const encoding = detectEncoding(entry.file);
  const decoder = new TextDecoder(encoding);
  let cols = null;
  const parser = createCsvParser((rec) => {
    if (!cols) {
      cols = findColumns(rec); // 못 찾으면 머리글을 보여 주며 멈춘다
      console.log(
        `  인코딩 ${encoding}, 머리글 ${rec.length}개: ${rec.map((h) => h.trim()).join(", ")}`,
      );
      return;
    }
    if (rec.length === 1 && rec[0].trim() === "") return; // 빈 줄
    builder.add(entry.kind, rec, cols);
  });
  await new Promise((resolve, reject) => {
    fs.createReadStream(entry.file)
      .on("data", (chunk) =>
        parser.push(decoder.decode(chunk, { stream: true })),
      )
      .on("end", () => {
        parser.push(decoder.decode());
        parser.end();
        resolve();
      })
      .on("error", reject);
  });
}

// ---------- 확인용 ----------
function meters(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function checks(index) {
  const get = (name) => index.by_name[normalizeName(name)] ?? [];
  const show = (rows) =>
    rows.map((r) => JSON.stringify(r)).join("\n      ") || "(기록 없음)";
  const report = (label, ok, rows) =>
    console.log(
      `  ${ok ? "PASS" : "다름"}  ${label}${ok ? "" : `\n      실제: ${show(rows)}`}`,
    );

  const near = (name, road, want) => {
    const rows = get(name).filter((r) => !road || r.road === road);
    const r = rows.find((x) => x.lat !== undefined);
    const d = r ? meters(r, want) : Infinity;
    report(
      `${name}${road ? `(${road})` : ""} 좌표가 ${want.lat}, ${want.lng}에서 20m 안 — ${Number.isFinite(d) ? `${d.toFixed(1)}m` : "좌표 없음"}`,
      d <= 20,
      get(name),
    );
  };
  near("우래옥", "창경궁로 62-29", { lat: 37.56819, lng: 126.998737 });
  near("토속촌삼계탕", null, { lat: 37.577625, lng: 126.971682 });

  const sb = get("스타벅스 광화문D타워점");
  const sbClosed = sb.filter((r) => r.state === "closed");
  report(
    "스타벅스 광화문D타워점 → closed 1건, 폐업 2025-09-01, 종로구 종로3길 17",
    sbClosed.length === 1 &&
      sbClosed[0].closed === "2025-09-01" &&
      sbClosed[0].gu === "종로구" &&
      sbClosed[0].road === "종로3길 17",
    sb,
  );

  const em = get("을지면옥");
  const emOpen = em.filter((r) => r.state === "open");
  const emClosed = em.filter((r) => r.state === "closed");
  report(
    "을지면옥 → open 1건(종로구), closed 1건(중구, 2024-04-08)",
    emOpen.length === 1 &&
      emOpen[0].gu === "종로구" &&
      emClosed.length === 1 &&
      emClosed[0].gu === "중구" &&
      emClosed[0].closed === "2024-04-08",
    em,
  );

  const gd = get("금돼지식당");
  report(
    "금돼지식당 키에 '금돼지 식당'(중구 다산로 149, 영업)",
    gd.some(
      (r) =>
        r.name === "금돼지 식당" &&
        r.gu === "중구" &&
        r.road === "다산로 149" &&
        r.state === "open",
    ),
    gd,
  );

  const lb = get("런던베이글뮤지엄안국");
  report(
    "런던베이글뮤지엄안국 키에 제과점 영업 기록",
    lb.some((r) => r.kind === "bakery" && r.state === "open"),
    lb,
  );
}

// ---------- 실행 ----------
const t0 = Date.now();
const files = pickFiles();
const builder = new IndexBuilder();
let newest = 0;
for (const f of files) {
  const st = fs.statSync(f.file);
  newest = Math.max(newest, st.mtimeMs);
  console.log(`${f.label} ${f.file} (${(st.size / 1048576).toFixed(1)}MB)`);
  await readFile(f, builder);
  console.log(
    `  읽은 건수 ${builder.counts[`${f.kind}_read`] ?? 0}, 남긴 건수 ${builder.counts[`${f.kind}_kept`] ?? 0}`,
  );
}
const index = builder.finish({
  builtAt: new Date().toISOString(),
  fallbackDate: new Date(newest).toISOString().slice(0, 10),
});
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(index));
const size = fs.statSync(OUT).size;
console.log(
  `\n${OUT} ${(size / 1048576).toFixed(1)}MB · 이름 ${Object.keys(index.by_name).length}개 · 영업 이름 ${index.open_names.length}개 · data_date ${index.data_date}`,
);
console.log(
  "\n확인(12/10 조회 기준 기대값. 다르면 고치지 않고 실제 기록을 보여 준다)",
);
checks(index);
console.log(`\n걸린 시간 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
