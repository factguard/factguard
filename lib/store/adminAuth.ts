import crypto from "node:crypto";
import type { ApiError } from "@/lib/types";

export function isAdminAuthorized(req: Request): boolean {
  const expected = process.env.ADMIN_KEY;
  if (!expected) return false;
  const provided = req.headers.get("x-admin-key");
  if (!provided) return false;

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function unauthorizedResponse(): Response {
  const body: ApiError = {
    error: { code: "UNAUTHORIZED", message: "관리자 인증이 필요합니다." },
  };
  return Response.json(body, { status: 401 });
}
