// 화면 → 서버 호출. 기본은 실제 /api/verify. NEXT_PUBLIC_USE_MOCK=1이면 data/mock/의 가짜 결과를 0.4초 뒤에 돌려준다.
import type {
  ApiError,
  Exception,
  FixCandidate,
  Lang,
  Prefs,
  Stop,
  VerifyResult,
} from "@/lib/types";
import { ADMIN_KEY_WRONG, type ExceptionBody } from "@/lib/ui";

export type VerifyBody = {
  stops?: Stop[];
  text?: string;
  date: string;
  prefs?: Prefs;
  lang?: Lang;
};
export type FixBody = {
  stops: Stop[];
  date: string;
  segment_idx: number;
  prefs?: Prefs;
  lang?: Lang;
};
// message: 후보를 만들지 않은 이유(대상 구간이 충돌이 아님). 없을 수 있다.
export type FixResponse = { candidates: FixCandidate[]; message?: string };

// process.env.NEXT_PUBLIC_*는 이 모양 그대로 써야 빌드 때 값이 들어간다(변수로 꺼내면 안 됨).
const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "1";
const MOCK_DELAY_MS = 400;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isApiError(v: unknown): v is ApiError {
  return typeof v === "object" && v !== null && "error" in v;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    // 서버에 아직 그 API가 없으면(예: /api/fix 연결 전) Next가 HTML 404를 돌려준다.
    if (res.status === 404)
      throw new Error("서버에 아직 이 기능이 없습니다 (HTTP 404).");
    throw new Error(`서버 응답을 읽지 못했습니다 (HTTP ${res.status}).`);
  }
  if (isApiError(data)) throw new Error(data.error.message);
  if (!res.ok) throw new Error(`요청이 실패했습니다 (HTTP ${res.status}).`);
  return data as T;
}

/** [검사] 본문(런북 P5): 예시를 골랐으면 { stops, date }, 글을 붙여 넣었으면 { text, date }. */
export function buildVerifyBody(input: {
  text: string;
  stops: Stop[] | null;
  date: string;
}): VerifyBody {
  return input.stops
    ? { stops: input.stops, date: input.date }
    : { text: input.text.trim(), date: input.date };
}

/** [고치기] 본문(런북 P6): 지금 화면이 쓰는 stops·date와 고칠 구간 번호. 옵션 바(X2)에서 고른 prefs가 있으면 싣는다. */
export function buildFixBody(input: {
  stops: Stop[];
  date: string;
  segment_idx: number;
  prefs?: Prefs;
}): FixBody {
  const body: FixBody = {
    stops: input.stops,
    date: input.date,
    segment_idx: input.segment_idx,
  };
  if (input.prefs) body.prefs = input.prefs;
  return body;
}

export async function verify(body: VerifyBody): Promise<VerifyResult> {
  if (USE_MOCK) {
    await wait(MOCK_DELAY_MS);
    return (await import("@/data/mock/verify-monday.json"))
      .default as VerifyResult;
  }
  return post<VerifyResult>("/api/verify", body);
}

export async function fix(body: FixBody): Promise<FixResponse> {
  if (USE_MOCK) {
    await wait(MOCK_DELAY_MS);
    return (await import("@/data/mock/fix-monday.json")).default as FixResponse;
  }
  return post<FixResponse>("/api/fix", body);
}

// ---------- 운영자(P7). 관리자 키는 x-admin-key 헤더로만 보낸다(주소·저장소에 두지 않는다). ----------

async function adminRequest(
  url: string,
  key: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("x-admin-key", key);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new Error("서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  if (res.ok) return res;
  if (res.status === 401) throw new Error(ADMIN_KEY_WRONG);
  if (res.status === 404)
    throw new Error("서버에 아직 이 기능이 없습니다 (HTTP 404).");
  let message = `요청이 실패했습니다 (HTTP ${res.status}).`;
  try {
    const data: unknown = await res.json();
    if (isApiError(data)) message = data.error.message;
  } catch {
    // 본문이 JSON이 아니면 상태 코드 문장을 쓴다.
  }
  throw new Error(message);
}

export async function adminListExceptions(key: string): Promise<Exception[]> {
  const res = await adminRequest("/api/admin/exceptions", key);
  const data: unknown = await res.json();
  if (Array.isArray(data)) return data as Exception[];
  if (
    typeof data === "object" &&
    data !== null &&
    Array.isArray((data as { exceptions?: unknown }).exceptions)
  )
    return (data as { exceptions: Exception[] }).exceptions;
  throw new Error("등록 목록을 읽지 못했습니다.");
}

export async function adminAddException(
  key: string,
  body: ExceptionBody,
): Promise<void> {
  await adminRequest("/api/admin/exceptions", key, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function adminDeleteException(
  key: string,
  id: string,
): Promise<void> {
  await adminRequest(
    `/api/admin/exceptions?id=${encodeURIComponent(id)}`,
    key,
    { method: "DELETE" },
  );
}

export async function adminBacklogCsv(key: string): Promise<Blob> {
  const res = await adminRequest("/api/admin/backlog", key);
  return res.blob();
}
