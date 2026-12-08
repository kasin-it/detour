import { defineTool } from "eve/tools";
import { z } from "zod";
import type { BookingLink, FlightLeg, LonLat, Stop, Trip, TripDay } from "../lib/trip";
import { formatDuration } from "../lib/trip";

const point = z.object({
  name: z.string().min(1).describe("Specific, geocodable name incl. town, e.g. 'Charles Bridge, Prague'."),
  lat: z.number().optional().describe("Approximate latitude. Always provide it when you know the place."),
  lon: z.number().optional().describe("Approximate longitude. Always provide it when you know the place."),
});

const stop = point.extend({
  kind: z.enum(["sight", "food", "charge"]).default("sight"),
  durationMin: z.number().int().positive().optional().describe("Suggested time at the stop."),
  note: z.string().optional().describe("One short line on why this stop is worth it."),
});

const inputSchema = z.object({
  title: z.string().describe("Catchy trip title, max ~40 chars, e.g. 'Alps & Old Towns'."),
  tagline: z.string().describe("One-line hook for the share video."),
  vibe: z.enum(["coast", "alpine", "city", "countryside", "mixed"]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("YYYY-MM-DD of day 1."),
  travelers: z
    .array(
      z.object({
        name: z.string(),
        budgetEur: z.number().optional(),
        mustSee: z.array(z.string()).optional(),
        avoid: z.array(z.string()).optional(),
      }),
    )
    .min(1)
    .describe("Everyone on the trip. Use 'Traveler 1', 'Traveler 2'… if names are unknown."),
  vehicle: z
    .object({
      fuel: z.enum(["petrol", "diesel", "ev"]).default("petrol"),
      consumptionPer100km: z.number().positive().optional().describe("L/100km, or kWh/100km for EVs."),
    })
    .default({ fuel: "petrol" }),
  start: point.describe("Where the trip begins."),
  days: z
    .array(
      z.object({
        title: z.string().describe("Short day title, e.g. 'Into the Alps'."),
        stops: z.array(stop).max(6).describe("Stops in driving order for this day."),
        overnight: point.optional().describe("Where the group sleeps after this day. Omit on the final day."),
      }),
    )
    .min(1)
    .max(14),
  end: point.optional().describe("Final destination if it isn't the last day's last stop (e.g. home for a loop)."),
  flights: z
    .object({
      flyInFrom: point.optional().describe("Fly-drive: home city the group flies FROM to reach `start` on day 1."),
      flyHomeTo: point.optional().describe("Fly-drive: city the group flies home TO after the last day."),
    })
    .optional()
    .describe("Use when the road trip starts/ends far from home. `start` should then be the arrival city (where the rental car is picked up)."),
});

type Input = z.infer<typeof inputSchema>;
type Pt = { name: string; lat: number; lon: number; country?: string };

export default defineTool({
  description:
    "Build (or rebuild) the full road trip: geocodes every stop, routes the drive with real roads, splits it into days, " +
    "adds photos and blurbs from Wikipedia, weather per day, a cost estimate (fuel/charging, tolls & vignettes, hotels, food, " +
    "tickets) and prefilled booking links. The web app renders the result as an interactive map, itinerary and share video. " +
    "Call it again with the full itinerary to apply any change.",
  inputSchema,
  label: { start: ({ title }) => `Planning “${title}”` },
  async execute(input, ctx) {
    const signal = ctx.abortSignal;
    const [{ geocode, drivingRoute, wikiLookup, dailyWeather, mapLimit }, { kmByCountry, estimateCosts, countryAt }, links, { planFlight }] =
      await Promise.all([import("../lib/geo"), import("../lib/costs"), import("../lib/links"), import("../lib/flights")]);
    const warnings: string[] = [];

    const resolve = async (p: { name: string; lat?: number; lon?: number }, near?: Pt): Promise<Pt | null> => {
      if (p.lat !== undefined && p.lon !== undefined) {
        return { name: p.name, lat: p.lat, lon: p.lon, country: await countryAt(p.lon, p.lat).catch(() => undefined) };
      }
      const g = await geocode(p.name, signal, near).catch(() => null);
      if (!g) {
        warnings.push(`Couldn't find "${p.name}" on the map — skipped it.`);
        return null;
      }
      return { name: p.name, lat: g.lat, lon: g.lon, country: g.country };
    };

    const start = await resolve(input.start);
    if (!start) throw new Error(`Couldn't find the start "${input.start.name}". Use a more specific place name.`);

    // Resolve all stops and overnights in parallel (bias toward the start).
    type Slot = { dayIdx: number; kind: "stop" | "overnight" | "end"; src: Input["days"][number]["stops"][number] | Input["start"]; pt: Pt | null };
    const slots: Slot[] = [];
    input.days.forEach((d, dayIdx) => {
      for (const s of d.stops) slots.push({ dayIdx, kind: "stop", src: s, pt: null });
      if (d.overnight && dayIdx < input.days.length - 1) slots.push({ dayIdx, kind: "overnight", src: d.overnight, pt: null });
    });
    if (input.end) slots.push({ dayIdx: input.days.length - 1, kind: "end", src: input.end, pt: null });
    // Places with coordinates resolve offline in parallel; the rest are geocoded
    // in order, each biased toward the previous point (a day's drive away at most).
    await mapLimit(slots, 6, async (slot) => {
      if (slot.src.lat !== undefined && slot.src.lon !== undefined) slot.pt = await resolve(slot.src);
    });
    let prev: Pt = start;
    for (const slot of slots) {
      if (!slot.pt) {
        const g = await geocode(slot.src.name, signal, prev, 900).catch(() => null);
        if (g) slot.pt = { name: slot.src.name, lat: g.lat, lon: g.lon, country: g.country };
        else warnings.push(`Couldn't place "${slot.src.name}" near the route — skipped it. Try a more specific name.`);
      }
      if (slot.pt) prev = slot.pt;
    }
    const placed = slots.filter((s) => s.pt !== null) as (Slot & { pt: Pt })[];

    // Wikipedia: photos + blurbs, and a sanity check on coordinates. Wikipedia's
    // geotags are reliable; when the planner's guess is >15 km off, snap to them.
    const { haversineKm } = await import("../lib/geo");
    const enriched = await mapLimit(placed, 3, async (s) => {
      if (s.kind === "end") return null;
      const w = await wikiLookup(s.pt.name, signal, s.pt, 120).catch(() => null);
      if (!w || w.lat === undefined || w.lon === undefined) return null;
      const off = haversineKm(s.pt, { lat: w.lat, lon: w.lon });
      const same = sameName(s.pt.name, w.title);
      if (off > 15 && !same) return null; // a different place nearby: no photo, keep coords
      if (off > 15) {
        warnings.push(`Moved "${s.pt.name}" ${Math.round(off)} km to its real location.`);
        s.pt = { ...s.pt, lat: w.lat, lon: w.lon, country: (await countryAt(w.lon, w.lat).catch(() => undefined)) ?? s.pt.country };
      }
      return w;
    });

    // One continuous drive: start → (day stops → overnight)* → end.
    const waypoints: Pt[] = [start, ...placed.map((s) => s.pt)];
    const route = await drivingRoute(
      waypoints.map((w) => [w.lon, w.lat] as LonLat),
      signal,
    );

    // Leg i goes from waypoints[i] to waypoints[i+1]; waypoint i+1 is placed[i].
    const dayKm = input.days.map(() => 0);
    const dayMin = input.days.map(() => 0);
    placed.forEach((s, i) => {
      const leg = route.legs[i];
      if (!leg) return;
      dayKm[s.dayIdx]! += leg.distanceKm;
      dayMin[s.dayIdx]! += leg.durationMin;
    });

    // Enrich stops with Wikipedia photos and blurbs.
    const stops: Stop[] = [
      { id: "start", name: start.name, kind: "start", day: 1, lat: start.lat, lon: start.lon, country: start.country },
    ];
    const counters = new Map<number, number>();
    placed.forEach((s, i) => {
      const n = (counters.get(s.dayIdx) ?? 0) + 1;
      counters.set(s.dayIdx, n);
      const w = enriched[i];
      const src = s.src as { kind?: "sight" | "food" | "charge"; durationMin?: number; note?: string };
      stops.push({
        id: s.kind === "end" ? "end" : `d${s.dayIdx + 1}-${n}`,
        name: s.pt.name,
        kind: s.kind === "stop" ? (src.kind ?? "sight") : s.kind,
        day: s.dayIdx + 1,
        lat: s.pt.lat,
        lon: s.pt.lon,
        country: s.pt.country,
        description: src.note ?? w?.extract ?? w?.description,
        imageUrl: w?.imageUrl,
        wikiUrl: w?.url,
        durationMin: src.durationMin,
      });
    });

    const travelers = input.travelers.length;
    const dates = input.days.map((_, i) => (input.startDate ? links.addDays(input.startDate, i) : undefined));
    const weatherFor = input.days.map((_, i) => {
      const anchor = [...stops].reverse().find((s) => s.day === i + 1) ?? start;
      return { lat: anchor.lat, lon: anchor.lon };
    });
    const weather = await mapLimit(input.days, 5, (_, i) =>
      dates[i] ? dailyWeather(weatherFor[i]!.lat, weatherFor[i]!.lon, dates[i]!, signal).catch(() => null) : Promise.resolve(null),
    );

    const kmPerCountry = await kmByCountry(route.coords, route.distanceKm).catch(() => ({}) as Record<string, number>);
    const countries = Object.entries(kmPerCountry)
      .filter(([c, km]) => km > 5 && c !== "Other")
      .map(([c]) => c);

    const days: TripDay[] = input.days.map((d, i) => {
      const dayStops = stops.filter((s) => s.day === i + 1 && s.id !== "start");
      const overnightStop = dayStops.find((s) => s.kind === "overnight");
      const from = i === 0 ? start : stops.find((s) => s.day === i && s.kind === "overnight") ?? start;
      const dayLinks: BookingLink[] = [];
      const dir = links.googleMapsDirections([from, ...dayStops]);
      if (dir) dayLinks.push(dir);
      if (overnightStop) dayLinks.push(links.bookingComLink(overnightStop.name, dates[i], travelers, overnightStop.lat, overnightStop.lon));
      for (const s of dayStops.filter((s) => s.kind === "sight").slice(0, 3)) dayLinks.push(links.activityLink(s.name, dates[i]));
      if (input.vehicle.fuel === "ev") {
        const c = dayStops.find((s) => s.kind === "charge") ?? overnightStop;
        if (c) dayLinks.push(links.chargerLink(c.lat, c.lon));
      }
      if (i === 0) dayLinks.push(...links.vignetteLinks(countries));
      return {
        day: i + 1,
        date: dates[i],
        title: d.title,
        driveKm: Math.round(dayKm[i]!),
        driveMin: Math.round(dayMin[i]!),
        stopIds: dayStops.map((s) => s.id),
        overnight: overnightStop ? { name: overnightStop.name, lat: overnightStop.lat, lon: overnightStop.lon } : undefined,
        weather: weather[i] ?? undefined,
        links: dayLinks,
      };
    });

    // Fly-drive legs.
    const flights: FlightLeg[] = [];
    const lastStop = stops.at(-1) ?? start;
    if (input.flights?.flyInFrom) {
      const home = await resolve(input.flights.flyInFrom);
      if (home)
        flights.push(
          await planFlight({ from: home, to: start, date: input.startDate, passengers: travelers, direction: "outbound" }).catch((e: Error) => {
            warnings.push(`Outbound flight: ${e.message}`);
            return null as never;
          }),
        );
    }
    if (input.flights?.flyHomeTo) {
      const home = await resolve(input.flights.flyHomeTo);
      if (home)
        flights.push(
          await planFlight({ from: lastStop, to: home, date: dates.at(-1), passengers: travelers, direction: "return" }).catch((e: Error) => {
            warnings.push(`Return flight: ${e.message}`);
            return null as never;
          }),
        );
    }
    const flightLegs = flights.filter(Boolean);
    if (flightLegs.length) {
      days[0]!.links.unshift(...flightLegs.filter((f) => f.direction === "outbound").flatMap((f) => f.links));
      days.at(-1)!.links.push(...flightLegs.filter((f) => f.direction === "return").flatMap((f) => f.links));
    }

    const vehicle = {
      fuel: input.vehicle.fuel,
      consumptionPer100km: input.vehicle.consumptionPer100km ?? (input.vehicle.fuel === "ev" ? 18 : input.vehicle.fuel === "diesel" ? 5.8 : 7),
    };
    const costs = estimateCosts({
      kmPerCountry,
      vehicle,
      travelers,
      nights: stops.filter((s) => s.kind === "overnight").map((s) => ({ country: s.country })),
      sights: stops.filter((s) => s.kind === "sight").length,
      days: input.days.length,
      flightsTotal: flightLegs.reduce((sum, f) => sum + ((f.farePerPerson.low + f.farePerPerson.high) / 2) * travelers, 0),
    });

    const trip: Trip = {
      id: crypto.randomUUID().slice(0, 8),
      title: input.title,
      tagline: input.tagline,
      vibe: input.vibe,
      startDate: input.startDate,
      travelers: input.travelers,
      vehicle,
      stops,
      days,
      route: {
        coords: route.coords,
        distanceKm: Math.round(route.distanceKm),
        durationMin: Math.round(route.durationMin),
        countries,
      },
      ...(flightLegs.length ? { flights: flightLegs } : {}),
      costs,
      bookings: [],
      createdAt: new Date().toISOString(),
    };
    return { trip, warnings };
  },
  toModelOutput({ trip, warnings }: { trip: Trip; warnings: string[] }) {
    const lines = [
      `Trip "${trip.title}" (id ${trip.id}) built and shown to the user as an interactive map + itinerary card with a "Make trip video" button.`,
      `Total: ${trip.route.distanceKm} km, ${formatDuration(trip.route.durationMin)} driving, countries: ${trip.route.countries.join(", ") || "n/a"}.`,
      ...trip.days.map(
        (d) =>
          `Day ${d.day}${d.date ? ` (${d.date})` : ""} "${d.title}": ${d.driveKm} km / ${formatDuration(d.driveMin)}; stops: ${d.stopIds
            .map((id) => trip.stops.find((s) => s.id === id)?.name)
            .join(" → ")}${d.overnight ? `; sleep in ${d.overnight.name} (${d.overnight.lat.toFixed(4)},${d.overnight.lon.toFixed(4)})` : ""}${
            d.weather ? `; weather ${d.weather.summary} ${d.weather.tMin}–${d.weather.tMax}°C${d.weather.estimated ? " (typical, not forecast)" : ""}` : ""
          }`,
      ),
      ...(trip.flights ?? []).map(
        (f) =>
          `Flight (${f.direction}) ${f.from.iata} ${f.from.city} → ${f.to.iata} ${f.to.city}${f.date ? ` on ${f.date}` : ""}: ${f.distanceKm} km, ~${formatDuration(f.durationMin)}, typically €${f.farePerPerson.low}–${f.farePerPerson.high}/person one way (estimate; prices via the Google Flights/Skyscanner links).`,
      ),
      `Estimated cost €${trip.costs.total} total, €${trip.costs.perPerson}/person (${trip.costs.flights ? `flights ${trip.costs.flights}, ` : ""}fuel ${trip.costs.fuel}, tolls ${trip.costs.tolls}, lodging ${trip.costs.lodging}, food ${trip.costs.food}, activities ${trip.costs.activities}).`,
      ...trip.costs.notes.map((n) => `- ${n}`),
      ...warnings.map((w) => `Warning: ${w}`),
      "The card already shows all of this — reply with a short highlight summary, not a full repeat.",
    ];
    return { type: "text", value: lines.join("\n") };
  },
});

const GENERIC = new Set([
  "cave", "beach", "praia", "waterfront", "castle", "schloss", "lake", "old", "town", "city", "centre", "center", "fortress",
  "bridge", "square", "church", "cathedral", "national", "park", "museum", "palace", "the", "and", "of", "de", "da", "do", "di", "la", "le",
]);

function words(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !GENERIC.has(w));
}

/** Whether a Wikipedia title plausibly names the same place as the stop. */
function sameName(stopName: string, title: string): boolean {
  const core = words(stopName.split(",")[0] ?? stopName);
  const t = new Set(words(title));
  return core.length > 0 && core.some((w) => t.has(w));
}
