import { defineTool } from "eve/tools";
import { z } from "zod";
import type { WikiPlace } from "../lib/geo";

export default defineTool({
  description:
    "Discover notable sights (with photos) around a point, from Wikipedia. Use it for inspiration or to check what is worth stopping for near a town.",
  inputSchema: z.object({
    place: z.string().describe("Name of the area, for display."),
    lat: z.number(),
    lon: z.number(),
    radiusKm: z.number().min(1).max(10).default(8),
  }),
  label: { start: ({ place }) => `Looking for sights near ${place}` },
  async execute(input, ctx) {
    const { sightsNear } = await import("../lib/geo");
    const sights = await sightsNear(input.lat, input.lon, input.radiusKm, 8, ctx.abortSignal);
    return { place: input.place, sights };
  },
  toModelOutput({ place, sights }: { place: string; sights: WikiPlace[] }) {
    return {
      type: "text",
      value: sights.length
        ? `Sights near ${place}:\n${sights
            .map((s) => `- ${s.title}${s.distanceKm !== undefined ? ` (${s.distanceKm.toFixed(1)} km)` : ""} [${s.lat?.toFixed(4)},${s.lon?.toFixed(4)}]: ${s.description ?? s.extract ?? ""}`)
            .join("\n")}`
        : `No notable sights found near ${place}.`,
    };
  },
});
