import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  allow,
  clientKeyFromRequest,
  isBodyTooLarge,
  payloadTooLargeResponse,
  rateLimitResponse,
} from "@/lib/store/rate";
import { registerTools } from "@/lib/tools";

const FALLBACK_INSTRUCTIONS = "서울 여행 일정 검증 MCP 서버입니다.";
let cachedInstructions: string | null = null;

function getServerInstructions(): string {
  if (cachedInstructions !== null) return cachedInstructions;
  try {
    const filePath = path.join(process.cwd(), "prompts", "server-instructions.md");
    const content = fs.readFileSync(filePath, "utf8").trim();
    cachedInstructions = content || FALLBACK_INSTRUCTIONS;
  } catch {
    cachedInstructions = FALLBACK_INSTRUCTIONS;
  }
  return cachedInstructions;
}

export async function POST(req: Request): Promise<Response> {
  if (!allow(clientKeyFromRequest(req))) {
    return rateLimitResponse();
  }
  if (await isBodyTooLarge(req)) {
    return payloadTooLargeResponse();
  }

  const server = new McpServer(
    { name: "seoul-factguard", version: "0.1.0" },
    { instructions: getServerInstructions() },
  );
  registerTools(server);

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}
