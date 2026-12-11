import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function registerTools(server: McpServer): void {
  server.registerTool(
    "ping",
    {
      description: "MCP 연결 확인용 시험 도구",
      inputSchema: {
        text: z.string().max(20),
      },
    },
    async ({ text }) => ({
      content: [{ type: "text", text: `pong ${text}` }],
    }),
  );
}
