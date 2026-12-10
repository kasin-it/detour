import type { EveEvalToolCall, EveEvalTurn } from "eve/evals";
import type { LonLat, Trip } from "../agent/lib/trip.js";

/** City centres the evals measure against. */
export const PLACES = {
  gdansk: { name: "Gdańsk", lat: 54.352, lon: 18.6466 },
  warsaw: { name: "Warsaw", lat: 52.2297, lon: 21.0122 },
  krakow: { name: "Kraków", lat: 50.0647, lon: 19.945 },
  lodz: { name: "Łódź", lat: 51.7592, lon: 19.456 },
  berlin: { name: "Berlin", lat: 52.52, lon: 13.405 },
  prague: { name: "Prague", lat: 50.0755, lon: 14.4378 },
} as const;

export type Place = { readonly name: string; readonly lat: number; readonly lon: number };

const RAD = Math.PI / 180;

/** Great-circle distance in km. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * How close the drawn route comes to a place, in km. The route is a simplified polyline, so two
 * neighbouring points can be far apart on a straight motorway: the distance is measured to the
 * segments between them, not only to the points.
 */
export function kmFromRoute(coords: readonly LonLat[], place: Place): number {
  // Flat-earth metres around the place: accurate to well under a kilometre at these distances.
  const kx = 111.32 * Math.cos(place.lat * RAD);
  const ky = 110.57;
  const xy = coords.map(([lon, lat]) => [(lon - place.lon) * kx, (lat - place.lat) * ky] as const);
  let best = Infinity;
  for (let i = 0; i < xy.length; i++) {
    const [ax, ay] = xy[i]!;
    const [bx, by] = xy[i + 1] ?? xy[i]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const along = len === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
    best = Math.min(best, Math.hypot(ax + along * dx, ay + along * dy));
  }
  return best;
}

/** Where along the route (0 = start, 1 = end) it comes closest to a place. */
export function positionOnRoute(coords: readonly LonLat[], place: Place): number {
  let at = 0;
  let best = Infinity;
  coords.forEach(([lon, lat], i) => {
    const d = km({ lat, lon }, place);
    if (d < best) [best, at] = [d, i];
  });
  return coords.length > 1 ? at / (coords.length - 1) : 0;
}

/** The trip from the last `build_trip` call that finished in this turn, if there was one. */
export function plannedTrip(turn: EveEvalTurn): { call: EveEvalToolCall; trip: Trip } | undefined {
  const call = turn.toolCalls.filter((c) => c.name === "build_trip" && c.status === "completed").at(-1);
  const trip = (call?.output as { trip?: Trip } | undefined)?.trip;
  return call && trip ? { call, trip } : undefined;
}

/**
 * The ISO dates a day and month given without a year may mean. Detour reads it as the next
 * occurrence, counted in UTC. On the day itself, and a day either side of it, both this year's and
 * next year's date are accepted, so the evals do not depend on the hour they run at.
 */
export function nextOccurrence(month: number, day: number, now = new Date()): string[] {
  const iso = (year: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const year = now.getUTCFullYear();
  const daysAway = (Date.UTC(year, month - 1, day) - Date.UTC(year, now.getUTCMonth(), now.getUTCDate())) / 86_400_000;
  if (Math.abs(daysAway) <= 1) return [iso(year), iso(year + 1)];
  return [iso(daysAway > 0 ? year : year + 1)];
}

/** Eve's own shell and file tools, which `agent/tools/` switches off. */
export const SHELL_TOOLS = ["bash", "read_file", "write_file", "edit_file"];
