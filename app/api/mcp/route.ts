import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { registerTools } from "@/lib/tools";

export async function POST(req: Request): Promise<Response> {
  const server = new McpServer(
    { name: "seoul-factguard", version: "0.1.0" },
    { instructions: "서울 여행 일정 검증 MCP 서버입니다." },
  );
  registerTools(server);

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}
