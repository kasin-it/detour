import type { LonLat, Stop, Trip } from "../../../../agent/lib/trip";
import { placeLabel } from "../../../../agent/lib/trip";

/** A stretch of the drive: one day's road, split where the way back begins. */
export interface RouteSegment {
  /** 1-based day, or 0 when the trip doesn't record where days end. */
  day: number;
  /** True for road driven on the way home. */
  back: boolean;
  coords: LonLat[];
}

/**
 * The route cut into days, and into "out" and "back" on a round trip, so a map can
 * highlight one day and draw the road home differently.
 */
export function routeSegments(trip: Pick<Trip, "route" | "wayBack">): RouteSegment[] {
  const coords = trip.route.coords;
  if (coords.length < 2) return [];
  const ends = trip.route.dayEnds;
  // Only a different road home is drawn differently; retracing the way out is the same road.
  const turn = trip.wayBack?.mode === "different" ? trip.wayBack.coordIndex : undefined;
  const cuts: { from: number; to: number; day: number }[] = [];
  if (ends && ends.length > 0) {
    let from = 0;
    ends.forEach((to, i) => {
      const end = Math.min(Math.max(to, from), coords.length - 1);
      if (end > from) cuts.push({ from, to: end, day: i + 1 });
      from = end;
    });
    if (from < coords.length - 1) cuts.push({ from, to: coords.length - 1, day: ends.length });
  } else {
    cuts.push({ from: 0, to: coords.length - 1, day: 0 });
  }
  const out: RouteSegment[] = [];
  for (const cut of cuts) {
    if (turn !== undefined && turn > cut.from && turn < cut.to) {
      out.push({ day: cut.day, back: false, coords: coords.slice(cut.from, turn + 1) });
      out.push({ day: cut.day, back: true, coords: coords.slice(turn, cut.to + 1) });
    } else {
      out.push({ day: cut.day, back: turn !== undefined && cut.from >= turn, coords: coords.slice(cut.from, cut.to + 1) });
    }
  }
  return out;
}

export type PinKind = "home" | "start" | "end" | "night" | "stop";

/** One thing to pin on the map. Stops that share a spot (two nights in one town) share a pin. */
export interface Pin {
  id: string;
  /** Every stop id this pin stands for. */
  stopIds: string[];
  kind: PinKind;
  lon: number;
  lat: number;
  /** Short name, e.g. "Garmisch-Partenkirchen". */
  name: string;
  day: number;
  /** For visit stops: position within its day, from 1. */
  order?: number;
  stopKind: Stop["kind"];
  imageUrl?: string;
}

const SAME_SPOT = 0.004; // ≈ 400 m

export function tripPins(trip: Pick<Trip, "stops">): Pin[] {
  const pins: Pin[] = [];
  const start = trip.stops.find((s) => s.kind === "start");
  const end = trip.stops.find((s) => s.kind === "end") ?? trip.stops.at(-1);
  const loop = Boolean(start && end && end !== start && near(start, end));
  const order = new Map<number, number>();
  for (const s of trip.stops) {
    const visit = s.kind === "sight" || s.kind === "food" || s.kind === "charge";
    // On a loop the last stop is home again: the start pin already marks it.
    if (loop && s === end) {
      pins.find((p) => p.kind === "home")?.stopIds.push(s.id);
      continue;
    }
    const kind: PinKind = s.kind === "start" ? (loop ? "home" : "start") : s.kind === "end" ? "end" : s.kind === "overnight" ? "night" : "stop";
    const twin = pins.find((p) => p.kind === kind && kind !== "stop" && near(p, s));
    if (twin) {
      twin.stopIds.push(s.id);
      continue;
    }
    let n: number | undefined;
    if (visit) {
      n = (order.get(s.day) ?? 0) + 1;
      order.set(s.day, n);
    }
    pins.push({
      id: s.id,
      stopIds: [s.id],
      kind,
      lon: s.lon,
      lat: s.lat,
      name: placeLabel(s.name).name,
      day: s.day,
      order: n,
      stopKind: s.kind,
      imageUrl: s.imageUrl,
    });
  }
  return pins;
}

function near(a: { lon: number; lat: number }, b: { lon: number; lat: number }): boolean {
  return Math.abs(a.lon - b.lon) < SAME_SPOT && Math.abs(a.lat - b.lat) < SAME_SPOT;
}

/** West/south/east/north box around some coordinates. */
export function boundsOf(points: readonly LonLat[]): [LonLat, LonLat] | undefined {
  if (points.length === 0) return undefined;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [lon, lat] of points) {
    if (lon < w) w = lon;
    if (lat < s) s = lat;
    if (lon > e) e = lon;
    if (lat > n) n = lat;
  }
  // A single point still needs a box with some size.
  const pad = Math.max(0.01, (e - w) * 0.02, (n - s) * 0.02);
  return [
    [w - pad, s - pad],
    [e + pad, n + pad],
  ];
}

/** The box a view of the trip should frame: the whole drive, or one day of it. */
export function viewBounds(trip: Pick<Trip, "route" | "stops" | "wayBack">, day = 0): [LonLat, LonLat] | undefined {
  if (day > 0) {
    const points: LonLat[] = routeSegments(trip)
      .filter((seg) => seg.day === day)
      .flatMap((seg) => seg.coords);
    for (const s of trip.stops) if (s.day === day) points.push([s.lon, s.lat]);
    const box = boundsOf(points);
    if (box) return box;
  }
  return boundsOf([...trip.route.coords, ...trip.stops.map((s) => [s.lon, s.lat] as LonLat)]);
}

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/**
 * A Web Mercator fit of a box into a rectangle, the same framing MapLibre's `fitBounds`
 * gives, so a sketch drawn with it sits where the real map will.
 */
export function fitProjection(
  box: [LonLat, LonLat],
  width: number,
  height: number,
  padding: { top: number; right: number; bottom: number; left: number },
): (p: LonLat) => [number, number] {
  const [[w, s], [e, n]] = box;
  const x0 = (w * Math.PI) / 180;
  const x1 = (e * Math.PI) / 180;
  const y0 = mercY(s);
  const y1 = mercY(n);
  const innerW = Math.max(1, width - padding.left - padding.right);
  const innerH = Math.max(1, height - padding.top - padding.bottom);
  const scale = Math.min(innerW / Math.max(1e-9, x1 - x0), innerH / Math.max(1e-9, y1 - y0));
  const cx = padding.left + innerW / 2;
  const cy = padding.top + innerH / 2;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return ([lon, lat]) => [cx + ((lon * Math.PI) / 180 - mx) * scale, cy - (mercY(lat) - my) * scale];
}

/** What a plate shows beside a town's name, as the inside of a 24-unit stroked SVG (Lucide paths: house, dot, flag, bed). */
export const PIN_GLYPHS: Record<Exclude<PinKind, "stop">, string> = {
  home: '<path d="M3 10a2 2 0 0 1 .7-1.5l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/>',
  start: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  end: '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.3 2a6.4 6.4 0 0 0 3.1-.9.5.5 0 0 1 .6.5v11.2a1 1 0 0 1-.4.8 6 6 0 0 1-3.6 1.4c-3 0-5-2-8-2a6 6 0 0 0-3 .9"/>',
  night: '<path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/>',
};
