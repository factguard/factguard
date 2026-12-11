import { z } from "zod";
import { LIMITS } from "@/lib/engine/config";
import { extractStops } from "@/lib/extract";
import { UpstreamError } from "@/lib/official/seoul";
import { ServiceError, verify } from "@/lib/service";
import {
  allow,
  clientKeyFromRequest,
  payloadTooLargeResponse,
  rateLimitResponse,
  readTextWithinLimit,
} from "@/lib/store/rate";
import type { ApiError } from "@/lib/types";

const StopBodyZ = z.object({
  place: z.string(),
  date: z.string().optional(),
  start: z.string().optional(),
  stay_min: z.number().optional(),
  quote: z.string().optional(),
});

const PrefsBodyZ = z.object({
  buffer: z.enum(["tight", "normal", "relaxed"]).optional(),
  walking: z.enum(["more", "normal", "less"]).optional(),
});

const VerifyBodyZ = z.object({
  text: z.string().max(LIMITS.MAX_TEXT).optional(),
  itinerary_text: z.string().max(LIMITS.MAX_TEXT).optional(),
  stops: z.array(StopBodyZ).optional(),
  // M3: 모든 장소에 date가 있으면 생략할 수 있다(없으면 서비스가 BAD_INPUT).
  date: z.string().optional(),
  prefs: PrefsBodyZ.optional(),
  lang: z.enum(["ko", "en"]).optional(),
});

function errorResponse(code: ApiError["error"]["code"], message: string, status: number): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status });
}

export async function POST(req: Request): Promise<Response> {
  if (!allow(clientKeyFromRequest(req))) {
    return rateLimitResponse();
  }

  const bodyResult = await readTextWithinLimit(req);
  if (!bodyResult.ok) {
    return payloadTooLargeResponse();
  }

  let raw: unknown;
  try {
    raw = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("BAD_INPUT", "올바른 JSON 형식이 아닙니다.", 400);
  }

  const parsed = VerifyBodyZ.safeParse(raw);
  if (!parsed.success) {
    const isTooLong = parsed.error.issues.some(
      (issue) =>
        issue.code === "too_big" &&
        (issue.path[0] === "text" || issue.path[0] === "itinerary_text"),
    );
    if (isTooLong) {
      return errorResponse(
        "TOO_LONG",
        `일정 글은 최대 ${LIMITS.MAX_TEXT}자까지 입력할 수 있습니다.`,
        413,
      );
    }
    return errorResponse("BAD_INPUT", "요청 입력 형식이 올바르지 않습니다.", 400);
  }

  const { text, itinerary_text, stops, date, prefs, lang } = parsed.data;

  try {
    const result = await verify(
      {
        text: text ?? itinerary_text,
        stops,
        date,
        prefs,
        lang,
        client: "web",
      },
      { extractStops },
    );
    return Response.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof ServiceError) {
      return errorResponse(err.code, err.message, err.status);
    }
    if (err instanceof UpstreamError) {
      return errorResponse(
        "UPSTREAM",
        "공식 데이터 서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        502,
      );
    }
    return errorResponse(
      "UPSTREAM",
      "일정 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      500,
    );
  }
}
