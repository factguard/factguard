import crypto from "node:crypto";
import { z } from "zod";
import { loadExceptions, loadPlaces, saveExceptions } from "@/lib/data";
import { isAdminAuthorized, unauthorizedResponse } from "@/lib/store/adminAuth";
import { payloadTooLargeResponse, readTextWithinLimit } from "@/lib/store/rate";
import type { ApiError, Exception } from "@/lib/types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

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

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

const optionalTime = z
  .string()
  .optional()
  .transform((v) => {
    const trimmed = v?.trim();
    return trimmed ? trimmed : undefined;
  });

const CreateExceptionZ = z.object({
  cid: z.string().trim().min(1),
  date: z.string().trim(),
  kind: z.enum(["closed", "hours"]),
  open: optionalTime,
  close: optionalTime,
  last_entry: optionalTime,
  note: z
    .string()
    .max(200)
    .optional()
    .transform((v) => {
      const trimmed = v?.trim();
      return trimmed ? trimmed : undefined;
    }),
});

function errorResponse(code: ApiError["error"]["code"], message: string, status: number): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status });
}

export async function GET(req: Request): Promise<Response> {
  if (!isAdminAuthorized(req)) return unauthorizedResponse();
  return Response.json(loadExceptions(), { status: 200 });
}

export async function POST(req: Request): Promise<Response> {
  if (!isAdminAuthorized(req)) return unauthorizedResponse();

  const bodyResult = await readTextWithinLimit(req);
  if (!bodyResult.ok) return payloadTooLargeResponse();

  let raw: unknown;
  try {
    raw = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("BAD_INPUT", "올바른 JSON 형식이 아닙니다.", 400);
  }

  const parsed = CreateExceptionZ.safeParse(raw);
  if (!parsed.success) {
    return errorResponse("BAD_INPUT", "요청 입력 형식이 올바르지 않습니다.", 400);
  }

  const { cid, date, kind, open, close, last_entry, note } = parsed.data;

  const places = loadPlaces();
  if (!places.some((p) => p.cid === cid)) {
    return errorResponse("BAD_INPUT", "등록되지 않은 장소 cid입니다.", 400);
  }

  if (!isValidIsoDate(date)) {
    return errorResponse("BAD_INPUT", "날짜(date)는 YYYY-MM-DD 형식이어야 합니다.", 400);
  }

  if (open !== undefined && !HHMM_RE.test(open)) {
    return errorResponse("BAD_INPUT", "여는 시각(open)은 HH:MM 형식이어야 합니다.", 400);
  }
  if (close !== undefined && !HHMM_RE.test(close)) {
    return errorResponse("BAD_INPUT", "닫는 시각(close)은 HH:MM 형식이어야 합니다.", 400);
  }
  if (last_entry !== undefined && !HHMM_RE.test(last_entry)) {
    return errorResponse("BAD_INPUT", "입장 마감(last_entry)은 HH:MM 형식이어야 합니다.", 400);
  }

  if (kind === "hours") {
    if (!open || !close) {
      return errorResponse("BAD_INPUT", "시간 변경에는 open과 close가 필요합니다.", 400);
    }
    if (toMinutes(open) >= toMinutes(close)) {
      return errorResponse("BAD_INPUT", "여는 시각(open)은 닫는 시각(close)보다 빨라야 합니다.", 400);
    }
  }

  const created: Exception = {
    id: crypto.randomUUID(),
    cid,
    date,
    kind,
    ...(kind === "hours" && open ? { open } : {}),
    ...(kind === "hours" && close ? { close } : {}),
    ...(kind === "hours" && last_entry ? { last_entry } : {}),
    ...(note ? { note } : {}),
  };

  const current = loadExceptions();
  saveExceptions([...current, created]);
  return Response.json(created, { status: 201 });
}

export async function DELETE(req: Request): Promise<Response> {
  if (!isAdminAuthorized(req)) return unauthorizedResponse();

  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) {
    return errorResponse("BAD_INPUT", "삭제할 id 쿼리 파라미터가 필요합니다.", 400);
  }

  const current = loadExceptions();
  const next = current.filter((e) => e.id !== id);
  if (next.length === current.length) {
    return errorResponse("BAD_INPUT", "해당 id의 등록 항목을 찾을 수 없습니다.", 404);
  }

  saveExceptions(next);
  return Response.json({ ok: true, id }, { status: 200 });
}
