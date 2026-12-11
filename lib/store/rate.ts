import { LIMITS } from "@/lib/engine/config";
import type { ApiError } from "@/lib/types";

export const MAX_BODY_BYTES = 100 * 1024;
const DEFAULT_WINDOW_MS = 60_000;
const MAX_KEYS = 2000;

const buckets = new Map<string, number[]>();

export function allow(
  key: string,
  limit: number = LIMITS.RATE_PER_MIN,
  windowMs: number = DEFAULT_WINDOW_MS,
  now: number = Date.now(),
): boolean {
  const cutoff = now - windowMs;
  const prev = buckets.get(key);
  const recent = prev ? prev.filter((ts) => ts > cutoff) : [];

  if (recent.length >= limit) {
    buckets.set(key, recent);
    return false;
  }

  recent.push(now);
  buckets.set(key, recent);

  if (buckets.size > MAX_KEYS) {
    for (const [k, list] of buckets.entries()) {
      const alive = list.filter((ts) => ts > cutoff);
      if (alive.length === 0) buckets.delete(k);
      else buckets.set(k, alive);
    }
  }

  return true;
}

export function resetRateLimits(): void {
  buckets.clear();
}

export function clientKeyFromRequest(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (!xff) return "local";
  const first = xff.split(",")[0]?.trim();
  return first || "local";
}

export function rateLimitResponse(): Response {
  const body: ApiError = {
    error: {
      code: "RATE_LIMIT",
      message: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    },
  };
  return Response.json(body, { status: 429 });
}

export function payloadTooLargeResponse(): Response {
  const body: ApiError = {
    error: {
      code: "TOO_LONG",
      message: "요청 본문이 너무 큽니다(최대 100KB).",
    },
  };
  return Response.json(body, { status: 413 });
}

export async function readTextWithinLimit(
  req: Request,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<{ ok: true; text: string } | { ok: false }> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const n = Number(cl);
    if (Number.isFinite(n) && n > maxBytes) {
      return { ok: false };
    }
  }

  const buf = await req.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { ok: false };
  }
  return { ok: true, text: new TextDecoder("utf-8").decode(buf) };
}

export async function isBodyTooLarge(
  req: Request,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<boolean> {
  const cl = req.headers.get("content-length");
  if (cl !== null) {
    const n = Number(cl);
    if (Number.isFinite(n) && n > maxBytes) {
      return true;
    }
  }

  const buf = await req.clone().arrayBuffer();
  return buf.byteLength > maxBytes;
}
