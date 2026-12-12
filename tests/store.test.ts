import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as backlogGet } from "@/app/api/admin/backlog/route";
import {
  DELETE as exceptionsDelete,
  GET as exceptionsGet,
  POST as exceptionsPost,
} from "@/app/api/admin/exceptions/route";
import { POST as verifyPost } from "@/app/api/verify/route";
import { verify } from "@/lib/service";
import { backlogToCsv, buildBacklog } from "@/lib/store/backlog";
import { allow, resetRateLimits } from "@/lib/store/rate";

const ORIG_CWD = process.cwd();
const ORIG_ADMIN_KEY = process.env.ADMIN_KEY;
let tmpDir = "";

beforeEach(() => {
  resetRateLimits();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "factguard-store-"));
  fs.mkdirSync(path.join(tmpDir, "data"), { recursive: true });
  fs.copyFileSync(
    path.join(ORIG_CWD, "data", "places.json"),
    path.join(tmpDir, "data", "places.json"),
  );
  fs.copyFileSync(
    path.join(ORIG_CWD, "data", "answers.json"),
    path.join(tmpDir, "data", "answers.json"),
  );
  fs.copyFileSync(
    path.join(ORIG_CWD, "data", "holidays.json"),
    path.join(tmpDir, "data", "holidays.json"),
  );
  process.chdir(tmpDir);
});

afterEach(() => {
  process.chdir(ORIG_CWD);
  if (ORIG_ADMIN_KEY === undefined) delete process.env.ADMIN_KEY;
  else process.env.ADMIN_KEY = ORIG_ADMIN_KEY;
  resetRateLimits();
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = "";
  }
});

describe("admin exceptions API", () => {
  it("관리자 키가 없거나 틀리거나 ADMIN_KEY가 비어 있으면 401을 돌려준다", async () => {
    delete process.env.ADMIN_KEY;
    const resEmptyEnv = await exceptionsGet(
      new Request("http://localhost:3000/api/admin/exceptions", {
        headers: { "x-admin-key": "secret" },
      }),
    );
    expect(resEmptyEnv.status).toBe(401);

    process.env.ADMIN_KEY = "test-admin-secret";
    const resNoHeader = await exceptionsGet(
      new Request("http://localhost:3000/api/admin/exceptions"),
    );
    expect(resNoHeader.status).toBe(401);

    const resWrongHeader = await exceptionsPost(
      new Request("http://localhost:3000/api/admin/exceptions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": "wrong-key",
        },
        body: JSON.stringify({
          cid: "KOP000072",
          date: "2026-12-14",
          kind: "closed",
        }),
      }),
    );
    expect(resWrongHeader.status).toBe(401);

    const resBacklogNoKey = await backlogGet(
      new Request("http://localhost:3000/api/admin/backlog"),
    );
    expect(resBacklogNoKey.status).toBe(401);
  });

  it("임시 휴관을 등록 → 목록 조회 → 삭제하면 정상 반영되고 잘못된 cid는 400을 낸다", async () => {
    process.env.ADMIN_KEY = "test-admin-secret";
    const authHeaders = {
      "Content-Type": "application/json",
      "x-admin-key": "test-admin-secret",
    };

    // 잘못된 cid 거부
    const badCidRes = await exceptionsPost(
      new Request("http://localhost:3000/api/admin/exceptions", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          cid: "KOP_UNKNOWN",
          date: "2026-12-14",
          kind: "closed",
        }),
      }),
    );
    expect(badCidRes.status).toBe(400);

    // 등록
    const postRes = await exceptionsPost(
      new Request("http://localhost:3000/api/admin/exceptions", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          cid: "KOP000072",
          date: "2026-12-14",
          kind: "closed",
          note: "시설 점검",
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as { id: string; cid: string; kind: string };
    expect(created.id).toBeTruthy();
    expect(created.cid).toBe("KOP000072");

    // 목록
    const listRes1 = await exceptionsGet(
      new Request("http://localhost:3000/api/admin/exceptions", {
        headers: { "x-admin-key": "test-admin-secret" },
      }),
    );
    expect(listRes1.status).toBe(200);
    const list1 = (await listRes1.json()) as { id: string }[];
    expect(list1).toHaveLength(1);
    expect(list1[0].id).toBe(created.id);

    // 삭제
    const delRes = await exceptionsDelete(
      new Request(
        `http://localhost:3000/api/admin/exceptions?id=${encodeURIComponent(created.id)}`,
        {
          method: "DELETE",
          headers: { "x-admin-key": "test-admin-secret" },
        },
      ),
    );
    expect(delRes.status).toBe(200);

    // 삭제 후 빈 목록
    const listRes2 = await exceptionsGet(
      new Request("http://localhost:3000/api/admin/exceptions", {
        headers: { "x-admin-key": "test-admin-secret" },
      }),
    );
    expect(await listRes2.json()).toEqual([]);
  });

  it("점검⑤: 임시 휴관 등록 → 경복궁 즉시 conflict(closed_exception) → 삭제 → 다시 tight", async () => {
    process.env.ADMIN_KEY = "test-admin-secret";
    const stops = [
      { place: "창덕궁", start: "10:00", stay_min: 120 },
      { place: "인사동", start: "12:30" },
      { place: "경복궁", start: "15:40", stay_min: 90 },
      { place: "광화문 마켓", start: "19:00" },
    ];
    const fakeDeps = {
      getPlace: async (cid: string) => ({
        place: {
          cid,
          name_ko: cid,
          hours_raw: null,
          closed_raw: null,
          business_raw: null,
          lat: 37.57,
          lng: 126.97,
          fetched_at: "2026-12-06T18:40:00.000Z",
        },
        mode: "snapshot" as const,
      }),
      logVerdicts: () => {},
    };

    const postRes = await exceptionsPost(
      new Request("http://localhost:3000/api/admin/exceptions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": "test-admin-secret",
        },
        body: JSON.stringify({
          cid: "KOP000072",
          date: "2026-12-14",
          kind: "closed",
          note: "임시 점검",
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const { id } = (await postRes.json()) as { id: string };

    const afterAdd = await verify({ stops, date: "2026-12-14", client: "web" }, fakeDeps);
    expect(afterAdd.segments[2].time.verdict).toBe("conflict");
    expect(afterAdd.segments[2].time.reason).toBe("closed_exception");

    const delRes = await exceptionsDelete(
      new Request(`http://localhost:3000/api/admin/exceptions?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "x-admin-key": "test-admin-secret" },
      }),
    );
    expect(delRes.status).toBe(200);

    const afterDel = await verify({ stops, date: "2026-12-14", client: "web" }, fakeDeps);
    expect(afterDel.segments[2].time.verdict).toBe("tight");
  });
});

describe("backlog 집계 및 CSV 응답", () => {
  it("verdicts.jsonl에서 conflict·tight·not_in_official·stale_official을 count 내림차순으로 집계하고 UTF-8 BOM CSV를 만든다", async () => {
    process.env.ADMIN_KEY = "test-admin-secret";

    const lines = [
      {
        ts: "2026-12-11T10:00:00.000Z",
        client: "web",
        date: "2026-12-14",
        cid: "KOP000295",
        key: "changdeokgung",
        verdict: "conflict",
        reason: "closed_weekday",
        fact: "mismatch",
        query: null,
      },
      {
        ts: "2026-12-11T11:00:00.000Z",
        client: "mcp",
        date: "2026-12-14",
        cid: "KOP000295",
        key: "changdeokgung",
        verdict: "conflict",
        reason: "closed_weekday",
        fact: "mismatch",
        query: null,
      },
      {
        ts: "2026-12-11T12:00:00.000Z",
        client: "web",
        date: "2026-12-14",
        cid: "KOP000295",
        key: "changdeokgung",
        verdict: "conflict",
        reason: "closed_weekday",
        fact: "mismatch",
        query: null,
      },
      {
        ts: "2026-12-11T12:30:00.000Z",
        client: "web",
        date: "2026-12-17",
        cid: null,
        key: null,
        verdict: "unknown",
        reason: "not_linked",
        fact: "no_info",
        query: "명동",
      },
      {
        ts: "2026-12-11T12:35:00.000Z",
        client: "web",
        date: "2026-12-17",
        cid: null,
        key: null,
        verdict: "unknown",
        reason: "not_linked",
        fact: "no_info",
        query: "명동",
      },
      {
        ts: "2026-12-11T13:00:00.000Z",
        client: "web",
        date: "2026-12-14",
        cid: "KOP000072",
        key: "gyeongbokgung",
        verdict: "tight",
        reason: "cut_by_close",
        fact: "confirmed",
        query: null,
      },
      {
        ts: "2026-12-11T14:00:00.000Z",
        client: "web",
        date: "2026-12-14",
        cid: "KOP024679",
        key: "ddp",
        verdict: "unknown",
        reason: "no_hours",
        fact: "needs_update",
        query: null,
      },
    ];

    fs.mkdirSync(path.join(tmpDir, "var"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "var", "verdicts.jsonl"),
      `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`,
      "utf8",
    );

    const rows = buildBacklog();
    expect(rows).toEqual([
      {
        kind: "closed_weekday",
        cid: "KOP000295",
        name: "창덕궁",
        count: 3,
        last_seen: "2026-12-11T12:00:00.000Z",
      },
      {
        kind: "not_in_official",
        cid: "",
        name: "명동",
        count: 2,
        last_seen: "2026-12-11T12:35:00.000Z",
      },
      {
        kind: "stale_official",
        cid: "KOP024679",
        name: "동대문디자인플라자 (DDP)",
        count: 1,
        last_seen: "2026-12-11T14:00:00.000Z",
      },
      {
        kind: "cut_by_close",
        cid: "KOP000072",
        name: "경복궁",
        count: 1,
        last_seen: "2026-12-11T13:00:00.000Z",
      },
    ]);

    const csv = backlogToCsv(rows);
    expect(csv.startsWith("\uFEFFkind,cid,name,count,last_seen")).toBe(true);

    const res = await backlogGet(
      new Request("http://localhost:3000/api/admin/backlog", {
        headers: { "x-admin-key": "test-admin-secret" },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const bodyText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    expect(bodyText.startsWith("\uFEFF")).toBe(true);
    expect(bodyText).toContain("closed_weekday,KOP000295,창덕궁,3");
    expect(bodyText).toContain("not_in_official,,명동,2");
    expect(bodyText).toContain("stale_official,KOP024679");
  });
});

describe("속도 제한 및 본문 100KB 제한", () => {
  it("30번까지 허용하고 31번째 호출은 false 및 HTTP 429 RATE_LIMIT를 돌려준다", async () => {
    const now = 1_700_000_000_000;
    for (let i = 0; i < 30; i++) {
      expect(allow("client-a", 30, 60_000, now)).toBe(true);
    }
    expect(allow("client-a", 30, 60_000, now)).toBe(false);
    // 창이 지나면 다시 허용
    expect(allow("client-a", 30, 60_000, now + 60_001)).toBe(true);

    // 라우트 핸들러에서 31번째 요청 429 확인
    resetRateLimits();
    for (let i = 0; i < 30; i++) {
      const r = await verifyPost(
        new Request("http://localhost:3000/api/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "203.0.113.10, 10.0.0.1",
          },
          body: "{",
        }),
      );
      expect(r.status).toBe(400);
    }
    const r31 = await verifyPost(
      new Request("http://localhost:3000/api/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        body: "{",
      }),
    );
    expect(r31.status).toBe(429);
    const body31 = (await r31.json()) as { error: { code: string } };
    expect(body31.error.code).toBe("RATE_LIMIT");
  });

  it("요청 본문이 100KB를 넘으면 HTTP 413을 돌려준다", async () => {
    const huge = "a".repeat(100 * 1024 + 10);
    const r = await verifyPost(
      new Request("http://localhost:3000/api/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.5",
        },
        body: JSON.stringify({ date: "2026-12-14", text: huge }),
      }),
    );
    expect(r.status).toBe(413);
    const body = (await r.json()) as { error: { code: string } };
    expect(body.error.code).toBe("TOO_LONG");
  });

  it("/api/verify에서 text·itinerary_text가 8000자를 넘으면 HTTP 413 TOO_LONG을 돌려준다", async () => {
    const over8000 = "가".repeat(8001);
    const r = await verifyPost(
      new Request("http://localhost:3000/api/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.6",
        },
        body: JSON.stringify({ date: "2026-12-14", text: over8000 }),
      }),
    );
    expect(r.status).toBe(413);
    const body = (await r.json()) as { error: { code: string } };
    expect(body.error.code).toBe("TOO_LONG");
  });
});
