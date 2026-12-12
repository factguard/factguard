import crypto from "node:crypto";
import type { ApiError } from "@/lib/types";

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function isAdminAuthorized(req: Request): boolean {
  const expected = process.env.ADMIN_KEY;
  if (!expected) return false;
  const provided = req.headers.get("x-admin-key");
  if (!provided) return false;

  return crypto.timingSafeEqual(sha256(expected), sha256(provided));
}

export function unauthorizedResponse(): Response {
  const body: ApiError = {
    error: { code: "UNAUTHORIZED", message: "관리자 인증이 필요합니다." },
  };
  return Response.json(body, { status: 401 });
}
