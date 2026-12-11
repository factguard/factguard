import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { LIMITS } from "@/lib/engine/config";
import { extractStops } from "@/lib/extract";
import { UpstreamError } from "@/lib/official/seoul";
import { isOpenByName, ServiceError, suggestFix, verify } from "@/lib/service";

const DateZ = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("Visit date in Seoul time, YYYY-MM-DD, e.g. 2026-12-14");

const TimeZ = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const StopZ = z.object({
  place: z
    .string()
    .min(1)
    .max(LIMITS.MAX_PLACE_LEN)
    .describe("Place name as written, e.g. Gyeongbokgung or 경복궁"),
  start: TimeZ.optional().describe("Planned arrival time HH:MM (24h)"),
  stay_min: z
    .number()
    .int()
    .min(LIMITS.STAY_MIN)
    .max(LIMITS.STAY_MAX)
    .optional()
    .describe("Planned stay in minutes"),
  date: DateZ.optional(),
});

const PrefsZ = z.object({
  buffer: z
    .enum(["tight", "normal", "relaxed"])
    .optional()
    .describe("tight = no margin, normal = 10 min, relaxed = 20 min"),
  walking: z
    .enum(["more", "normal", "less"])
    .optional()
    .describe("more = walk up to 2 km, normal = 1.2 km, less = 0.6 km before taking transit"),
});

const LangZ = z.enum(["en", "ko"]).optional();

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  openWorldHint: true,
} as const;

function toolError(err: unknown): { isError: true; content: [{ type: "text"; text: string }] } {
  if (err instanceof ServiceError) {
    return {
      isError: true,
      content: [{ type: "text", text: `${err.code}: ${err.message}` }],
    };
  }
  if (err instanceof UpstreamError) {
    return {
      isError: true,
      content: [{ type: "text", text: "UPSTREAM: Failed to fetch official Seoul Tourism data." }],
    };
  }
  return {
    isError: true,
    content: [{ type: "text", text: "INTERNAL: Failed to process request." }],
  };
}

export function registerTools(server: McpServer): void {
  server.registerTool(
    "verify_itinerary",
    {
      description:
        "Use before presenting any Seoul itinerary with dates. Checks closures, opening hours, last entry, guided-only days, event dates and travel time against official Seoul Tourism data. Returns a verdict per stop (ok / tight / conflict / unknown) with the official content ID and data date. If any stop is conflict, call suggest_fix next.",
      inputSchema: {
        stops: z
          .array(StopZ)
          .min(1)
          .max(LIMITS.MAX_STOPS)
          .optional()
          .describe("Preferred. The itinerary as structured stops in visiting order."),
        itinerary_text: z
          .string()
          .max(LIMITS.MAX_TEXT)
          .optional()
          .describe("Use only if you cannot structure the itinerary. Plain text, any language."),
        date: DateZ.optional().describe(
          "Visit date in Seoul time, YYYY-MM-DD. Optional when every stop has its own date (multi-day itinerary); each stop is then checked on its own date.",
        ),
        prefs: PrefsZ.optional(),
        lang: LangZ,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ stops, itinerary_text, date, prefs, lang }) => {
      console.log(`[mcp] verify_itinerary stops=${stops?.length ?? 0} date=${date}`);

      if (!stops?.length && !itinerary_text?.trim()) {
        return {
          isError: true,
          content: [{ type: "text", text: "Provide stops or itinerary_text." }],
        };
      }

      try {
        const result = await verify({
          stops,
          text: itinerary_text,
          date,
          prefs,
          lang: lang ?? "en",
          client: "mcp",
        }, { extractStops });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "is_open",
    {
      description:
        "Use to check whether one Seoul attraction is open at a specific date and time. Returns open/closed, that day's hours and last entry, with the official source.",
      inputSchema: {
        place: z
          .string()
          .min(1)
          .max(LIMITS.MAX_PLACE_LEN)
          .describe("Place name as written, e.g. Gyeongbokgung or 경복궁"),
        date: DateZ,
        time: TimeZ.optional().describe("Planned visit time HH:MM (24h)"),
        lang: LangZ,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ place, date, time, lang }) => {
      try {
        const result = await isOpenByName({
          place,
          date,
          time,
          lang: lang ?? "en",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "suggest_fix",
    {
      description:
        "Use after verify_itinerary returns a conflict. Returns up to 2 alternatives (move the day, or a nearby official attraction that is open), each already re-verified.",
      inputSchema: {
        stops: z
          .array(StopZ)
          .min(1)
          .max(LIMITS.MAX_STOPS)
          .describe("The itinerary as structured stops in visiting order."),
        date: DateZ,
        segment_idx: z
          .number()
          .int()
          .min(0)
          .describe("Zero-based index of the conflicting stop"),
        prefs: PrefsZ.optional(),
        lang: LangZ,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ stops, date, segment_idx, prefs, lang }) => {
      console.log(`[mcp] suggest_fix stops=${stops.length} date=${date} segment_idx=${segment_idx}`);

      try {
        const result = await suggestFix({
          stops,
          date,
          segment_idx,
          prefs,
          lang: lang ?? "en",
          client: "mcp",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );
}
