import { defineTool } from "eve/tools";
import { z } from "zod";
import type { BookingLink, FlightLeg, LonLat, Stop, Trip, TripDay, WayBack } from "../lib/trip";
import { formatDuration, placeLabel } from "../lib/trip";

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
  wayBack: z
    .enum(["different", "same"])
    .optional()
    .describe(
      "Own-car trips that drive home again. 'different': the drive home uses other roads than the way out, with its own stops on the last day(s), so the group sees something new; you design that return leg. " +
        "'same': the quickest road straight home, no new stops. Either way the trip ends at `start` (it is added as `end` if you leave it out). Omit for one-way trips and fly-drives.",
    ),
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
    "tickets) and prefilled booking links. On a round trip it also measures the drive home against the way out. The web app " +
    "shows the result as a map, a day-by-day itinerary and a share video. Call it again with the full itinerary to apply any change.",
  inputSchema,
  label: { start: ({ title }) => `Routing “${title}”` },
  async execute(input, ctx) {
    const signal = ctx.abortSignal;
    const [{ geocode, drivingRoute, quickestDrive, overlapPct, wikiLookup, dailyWeather, mapLimit }, { kmByCountry, estimateCosts, countryAt }, links, { planFlight }] =
      await Promise.all([import("../lib/geo"), import("../lib/costs"), import("../lib/links"), import("../lib/flights")]);
    const { haversineKm } = await import("../lib/geo");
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
    const flyDrive = Boolean(input.flights?.flyInFrom || input.flights?.flyHomeTo);
    // A trip that drives home ends where it began, whether or not the planner spelled that out.
    const end = input.end ?? (input.wayBack && !flyDrive ? { name: input.start.name, lat: start.lat, lon: start.lon } : undefined);
    if (end) slots.push({ dayIdx: input.days.length - 1, kind: "end", src: end, pt: null });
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
    const enriched = await mapLimit(placed, 3, async (s) => {
      if (s.kind === "end") return null;
      const w = await wikiLookup(s.pt.name, signal, s.pt, 120).catch(() => null);
      if (!w) return null;
      // No geotag: wikiLookup only returns such a page when its title is the stop's own name.
      // Use its photo and blurb; there are no coordinates to check the pin against.
      if (w.lat === undefined || w.lon === undefined) return w;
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
    const routeThrough = () =>
      drivingRoute(
        [start, ...placed.map((s) => s.pt)].map((w) => [w.lon, w.lat] as LonLat),
        signal,
      );
    let route = await routeThrough();

    // A pin far from any road is a bad coordinate (a "sea cave" guessed 70 km offshore).
    // Look the name up near where the road goes; failing that, pin it to the road.
    let moved = false;
    await mapLimit(placed, 3, async (s, i) => {
      const off = route.snapKm[i + 1] ?? 0;
      const onRoad = route.snapped[i + 1];
      if (off < 3 || !onRoad) return;
      const near = { lat: onRoad[1], lon: onRoad[0] };
      const g = await geocode(s.pt.name, signal, near, 60).catch(() => null);
      const fixed = g && haversineKm(g, s.pt) > 2 ? { lat: g.lat, lon: g.lon } : near;
      s.pt = { ...s.pt, ...fixed, country: (await countryAt(fixed.lon, fixed.lat).catch(() => undefined)) ?? s.pt.country };
      warnings.push(`"${s.pt.name}" was placed ${Math.round(off)} km from any road; moved the pin to ${g ? "its mapped location" : "the nearest road"}. Check the spot.`);
      moved = true;
    });
    if (moved) route = await routeThrough().catch(() => route);

    // Leg i goes from waypoints[i] to waypoints[i+1]; waypoint i+1 is placed[i].
    const waypoints: Pt[] = [start, ...placed.map((s) => s.pt)];
    const dayKm = input.days.map(() => 0);
    const dayMin = input.days.map(() => 0);
    const dayEnds = input.days.map(() => 0);
    placed.forEach((s, i) => {
      const leg = route.legs[i];
      if (!leg) return;
      dayKm[s.dayIdx]! += leg.distanceKm;
      dayMin[s.dayIdx]! += leg.durationMin;
      dayEnds[s.dayIdx] = route.legEnds[i] ?? dayEnds[s.dayIdx]!;
    });
    // A day with no placed stops ends where the day before did.
    for (let i = 0; i < dayEnds.length; i++) dayEnds[i] = Math.max(dayEnds[i]!, i > 0 ? dayEnds[i - 1]! : 0);

    // The drive home. On a loop, compare it with the way out so the traveller can pick
    // between new roads and the quickest return; on a one-way drive, say how far home is.
    let wayBack: WayBack | undefined;
    let driveHome: Trip["driveHome"];
    const last = waypoints.at(-1)!;
    if (!flyDrive && placed.length >= 2) {
      const homeGapKm = haversineKm(start, last);
      if (homeGapKm < 25 && route.distanceKm > 60) {
        // The turnaround is the waypoint farthest from home; everything after it heads back.
        let turn = 1;
        for (let i = 1; i < waypoints.length - 1; i++) {
          if (haversineKm(start, waypoints[i]!) > haversineKm(start, waypoints[turn]!)) turn = i;
        }
        const coordIndex = route.legEnds[turn - 1] ?? 0;
        const backLegs = route.legs.slice(turn);
        const repeatPct = overlapPct(route.coords.slice(coordIndex), route.coords.slice(0, coordIndex + 1));
        const fastest = await quickestDrive([waypoints[turn]!.lon, waypoints[turn]!.lat], [start.lon, start.lat], signal).catch(() => undefined);
        // The day list marks whole days, so the way back starts on the first day driven mostly
        // after the turnaround. The turnaround itself is often a sight a few hundred metres
        // before that night's bed, and that day still belongs to the way out.
        const backKm = input.days.map(() => 0);
        placed.forEach((s, i) => {
          if (i >= turn) backKm[s.dayIdx]! += route.legs[i]?.distanceKm ?? 0;
        });
        const firstBackDay = backKm.findIndex((km, d) => km > 0 && km >= dayKm[d]! / 2);
        wayBack = {
          mode: repeatPct >= 55 ? "same" : "different",
          fromDay: (firstBackDay >= 0 ? firstBackDay : input.days.length - 1) + 1,
          coordIndex,
          distanceKm: Math.round(backLegs.reduce((sum, l) => sum + l.distanceKm, 0)),
          durationMin: Math.round(backLegs.reduce((sum, l) => sum + l.durationMin, 0)),
          repeatPct,
          ...(fastest ? { fastest: { distanceKm: Math.round(fastest.distanceKm), durationMin: Math.round(fastest.durationMin) } } : {}),
        };
        if (input.wayBack === "different" && wayBack.mode === "same") {
          warnings.push(
            `The way back runs along the way out for ${repeatPct}% of its length, so it is not a different road home. Route the return through other towns (a parallel valley, the other side of the lake or range) and rebuild.`,
          );
        }
      } else if (homeGapKm > 40) {
        const home = await quickestDrive([last.lon, last.lat], [start.lon, start.lat], signal).catch(() => undefined);
        if (home) driveHome = { distanceKm: Math.round(home.distanceKm), durationMin: Math.round(home.durationMin) };
      }
    }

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
        ...(route.legs[i] ? { driveKm: Math.round(route.legs[i]!.distanceKm), driveMin: Math.round(route.legs[i]!.durationMin) } : {}),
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
        dayEnds,
      },
      ...(wayBack ? { wayBack } : {}),
      ...(driveHome ? { driveHome } : {}),
      ...(flightLegs.length ? { flights: flightLegs } : {}),
      costs,
      bookings: [],
      createdAt: new Date().toISOString(),
    };
    return { trip, warnings };
  },
  toModelOutput({ trip, warnings }: { trip: Trip; warnings: string[] }) {
    const lines = [
      `Trip "${trip.title}" (id ${trip.id}) built. The user now sees it next to the chat: the route on a map, the days with every stop, the budget, and a "Make trip video" button.`,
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
      ...(trip.wayBack ? [wayBackLine(trip)] : []),
      ...(trip.driveHome
        ? [
            `This plan ends ${trip.driveHome.distanceKm} km (≈ ${formatDuration(trip.driveHome.durationMin)} of driving) from where it started and has no way home yet. If they are in their own car, ask whether to add the drive home, and offer a different road back (wayBack "different") against the quickest one (wayBack "same").`,
          ]
        : []),
      `Estimated cost €${trip.costs.total} total, €${trip.costs.perPerson}/person (${trip.costs.flights ? `flights ${trip.costs.flights}, ` : ""}fuel ${trip.costs.fuel}, tolls ${trip.costs.tolls}, lodging ${trip.costs.lodging}, food ${trip.costs.food}, activities ${trip.costs.activities}).`,
      ...trip.costs.notes.map((n) => `- ${n}`),
      ...warnings.map((w) => `Warning: ${w}`),
      "They can already see all of this. Reply with your verdict, one line per day, the numbers that matter and the detour; do not repeat the itinerary.",
    ];
    return { type: "text", value: lines.join("\n") };
  },
});

function wayBackLine(trip: Trip): string {
  const w = trip.wayBack!;
  const turn = trip.stops.find((s) => {
    const c = trip.route.coords[w.coordIndex];
    return c && Math.abs(s.lon - c[0]) < 0.02 && Math.abs(s.lat - c[1]) < 0.02;
  });
  const from = turn ? ` from ${placeLabel(turn.name).name}` : "";
  const direct = w.fastest ? ` The quickest road straight home${from} is ${w.fastest.distanceKm} km / ${formatDuration(w.fastest.durationMin)}.` : "";
  const quickestAlready = w.fastest !== undefined && w.durationMin - w.fastest.durationMin <= 5;
  if (w.mode === "same") {
    return `Way back (day ${w.fromDay} on${from}): ${w.distanceKm} km / ${formatDuration(w.durationMin)}, retracing the way out (${w.repeatPct}% the same road).${direct} Offer a different road home with a stop or two they have not seen; if they want it, rebuild with wayBack "different" and a return leg through other towns.`;
  }
  return quickestAlready
    ? `Way back (day ${w.fromDay} on${from}): ${w.distanceKm} km / ${formatDuration(w.durationMin)}. It is the quickest road home and still a different one from the way out (${w.repeatPct}% repeats). If they want more to see on the way back, add a stop or two and rebuild with wayBack "different".`
    : `Way back (day ${w.fromDay} on${from}): ${w.distanceKm} km / ${formatDuration(w.durationMin)} on a different road than the way out (${w.repeatPct}% of it repeats roads already driven).${direct} The trip view offers a switch to the quickest road home; if they ask for it, rebuild with wayBack "same".`;
}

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
