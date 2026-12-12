import { UpstreamError } from "@/lib/official/seoul";
import { isOpenByName, ServiceError } from "@/lib/service";
import { allow, clientKeyFromRequest, rateLimitResponse } from "@/lib/store/rate";
import type { ApiError, Lang } from "@/lib/types";

function errorResponse(code: ApiError["error"]["code"], message: string, status: number): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status });
}

export async function GET(req: Request): Promise<Response> {
  if (!allow(clientKeyFromRequest(req))) {
    return rateLimitResponse();
  }

  const { searchParams } = new URL(req.url);
  const place = searchParams.get("place") ?? "";
  const date = searchParams.get("date") ?? "";
  const timeParam = searchParams.get("time");
  const langParam = searchParams.get("lang");

  if (!place.trim() || !date.trim()) {
    return errorResponse("BAD_INPUT", "place와 date 쿼리 파라미터가 필요합니다.", 400);
  }

  try {
    const result = await isOpenByName({
      place,
      date,
      ...(timeParam ? { time: timeParam } : {}),
      ...(langParam ? { lang: langParam as Lang } : {}),
    });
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
      "운영 여부 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      500,
    );
  }
}
