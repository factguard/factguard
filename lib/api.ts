// 화면 → 서버 호출. 기본은 실제 /api/verify. NEXT_PUBLIC_USE_MOCK=1이면 data/mock/의 가짜 결과를 0.4초 뒤에 돌려준다.
import type {
  ApiError,
  FixCandidate,
  Lang,
  Prefs,
  Stop,
  VerifyResult,
} from "@/lib/types";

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
export type FixResponse = { candidates: FixCandidate[] };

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

/** [고치기] 본문(런북 P6): 지금 화면이 쓰는 stops·date와 고칠 구간 번호. */
export function buildFixBody(input: {
  stops: Stop[];
  date: string;
  segment_idx: number;
}): FixBody {
  return {
    stops: input.stops,
    date: input.date,
    segment_idx: input.segment_idx,
  };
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
