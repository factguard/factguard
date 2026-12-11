import { isAdminAuthorized, unauthorizedResponse } from "@/lib/store/adminAuth";
import { backlogToCsv, buildBacklog } from "@/lib/store/backlog";

export async function GET(req: Request): Promise<Response> {
  if (!isAdminAuthorized(req)) return unauthorizedResponse();

  const rows = buildBacklog();
  const csv = backlogToCsv(rows);

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="backlog.csv"',
    },
  });
}
