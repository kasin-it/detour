/**
 * Pure timeline + geometry planning for the trip video. No React here so the
 * duration can be computed cheaply (e.g. by the Player host) and unit-tested.
 */
import type { LonLat, Stop, Trip } from "../../../agent/lib/trip";

export type VideoFormat = "vertical" | "landscape";

export const TRIP_VIDEO_FPS = 30;

/** Intro card length. */
export const INTRO_FRAMES = 84;
/** Outro overlay length (the map keeps running underneath). */
export const OUTRO_FRAMES = 96;
/** Cross-fade overlap between intro → map and map → outro. */
export const SCENE_OVERLAP = 14;

const LEAD_IN = 22;
const HOLD = 44;
const MIN_TRAVEL = 14;
const TAIL = 40;
const MAX_CARDS = 8;
const MIN_MAP = 20 * TRIP_VIDEO_FPS - INTRO_FRAMES - OUTRO_FRAMES + 2 * SCENE_OVERLAP;
const MAX_MAP = 30 * TRIP_VIDEO_FPS - INTRO_FRAMES - OUTRO_FRAMES + 2 * SCENE_OVERLAP;

export function getTripVideoDimensions(format: VideoFormat): { width: number; height: number } {
  return format === "vertical" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
}

export type CardPlan = {
  stop: Stop;
  /** Route fraction (0..1) where the stop sits. */
  t: number;
  travelStart: number;
  holdStart: number;
  holdEnd: number;
};

export type MapPlan = {
  coords: LonLat[];
  /** Cumulative distance fraction for each coord (0..1). */
  cum: number[];
  cards: CardPlan[];
  /** Frame when the head starts its last leg to the end of the route. */
  finalTravelStart: number;
  /** Frame when the head reaches the end of the route. */
  finalTravelEnd: number;
  /** Map scene length before the outro starts overlapping. */
  mapFrames: number;
};

const CARD_KINDS = new Set<Stop["kind"]>(["sight", "overnight", "food"]);
const PRIORITY: Record<Stop["kind"], number> = {
  sight: 3,
  overnight: 3,
  food: 1,
  charge: 0,
  start: 0,
  end: 0,
};

/** Stops in itinerary order: by day, then by position in `days[].stopIds`, then input order. */
export function orderedStops(trip: Trip): Stop[] {
  const pos = new Map<string, number>();
  for (const d of trip.days) d.stopIds.forEach((id, i) => pos.set(id, i));
  // Start leads its day and end closes it even when they're missing from `stopIds`.
  const rank = (s: Stop) => (s.kind === "start" ? -1 : s.kind === "end" ? 10_000 : (pos.get(s.id) ?? 5_000));
  return trip.stops
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.day - b.s.day || rank(a.s) - rank(b.s) || a.i - b.i)
    .map(({ s }) => s);
}

function isLonLat(c: unknown): c is LonLat {
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90;
}

/** Route polyline, falling back to the stops (in itinerary order) when the route is missing or has ~zero length. */
function routeCoords(trip: Trip): LonLat[] {
  const valid = (trip.route?.coords ?? []).filter(isLonLat);
  if (valid.length >= 2 && pathLength(valid) > 0.02) return valid;
  const fromStops = orderedStops(trip)
    .map((s) => [s.lon, s.lat] as LonLat)
    .filter(isLonLat);
  if (fromStops.length >= 2 && pathLength(fromStops) > 0.02) return fromStops;
  const p = fromStops[0] ?? valid[0] ?? ([10, 50] as LonLat);
  return [p, [p[0] + 0.05, p[1] + 0.05]];
}

function pathLength(pts: LonLat[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += dist(pts[i - 1], pts[i]);
  return d;
}

/** Equirectangular distance in "degrees", good enough for route fractions. */
function dist(a: LonLat, b: LonLat): number {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * k, a[1] - b[1]);
}

function cumulative(coords: LonLat[]): number[] {
  const out = [0];
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + dist(coords[i - 1], coords[i]));
  const total = out[out.length - 1] || 1;
  return out.map((d) => d / total);
}

/**
 * Route fraction of the point nearest to `p`, not earlier than `minT`. Among
 * near-equal matches the earliest wins, so loop routes (start == end) and roads
 * driven twice don't snap a stop onto the return leg.
 */
function locate(coords: LonLat[], cum: number[], p: LonLat, minT: number): number {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const hits: { t: number; d: number }[] = [];
  for (let i = 0; i < coords.length - 1; i++) {
    if (cum[i + 1] < minT) continue;
    const [ax, ay] = coords[i];
    const [bx, by] = coords[i + 1];
    const dx = (bx - ax) * k;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let u = len2 === 0 ? 0 : (((p[0] - ax) * k) * dx + (p[1] - ay) * dy) / len2;
    u = Math.max(0, Math.min(1, u));
    const rawT = cum[i] + u * (cum[i + 1] - cum[i]);
    // Points clearly behind the previous stop don't count (small overlap is fine: same-place stops).
    if (rawT < minT - 0.01) continue;
    const t = Math.max(minT, rawT);
    const d = Math.hypot((ax + u * (bx - ax) - p[0]) * k, ay + u * (by - ay) - p[1]);
    if (Number.isFinite(t) && Number.isFinite(d)) hits.push({ t, d });
  }
  if (hits.length === 0) return minT;
  const best = Math.min(...hits.map((h) => h.d));
  const tolerance = best + Math.max(0.03, best * 0.5); // ~3 km slack
  return hits.find((h) => h.d <= tolerance)?.t ?? minT;
}

export function planMap(trip: Trip): MapPlan {
  const coords = routeCoords(trip);
  const cum = cumulative(coords);

  // Locate every candidate stop along the route (monotonic in itinerary order).
  let minT = 0;
  let candidates = orderedStops(trip)
    .filter((s) => CARD_KINDS.has(s.kind) && isLonLat([s.lon, s.lat]))
    .map((stop) => {
      const t = locate(coords, cum, [stop.lon, stop.lat], minT);
      minT = t;
      return { stop, t };
    });

  // Cap the number of cards: drop the lowest-priority stop sitting closest to a neighbour.
  while (candidates.length > MAX_CARDS) {
    const lowest = Math.min(...candidates.map((c) => PRIORITY[c.stop.kind]));
    let dropIdx = -1;
    let dropGap = Infinity;
    candidates.forEach((c, i) => {
      if (PRIORITY[c.stop.kind] !== lowest) return;
      const prev = i > 0 ? candidates[i - 1].t : 0;
      const next = i < candidates.length - 1 ? candidates[i + 1].t : 1;
      const gap = Math.min(c.t - prev, next - c.t);
      if (gap <= dropGap) {
        dropGap = gap;
        dropIdx = i;
      }
    });
    candidates = candidates.filter((_, i) => i !== dropIdx);
  }

  const n = candidates.length;
  const target = Math.max(MIN_MAP, Math.min(MAX_MAP, n * (HOLD + 24) + LEAD_IN + TAIL + 60));
  const legs = n + 1;
  const budget = Math.max(legs * MIN_TRAVEL, target - LEAD_IN - TAIL - n * HOLD);
  const extra = budget - legs * MIN_TRAVEL;

  const cards: CardPlan[] = [];
  let f = LEAD_IN;
  let prevT = 0;
  for (const c of candidates) {
    const travel = Math.round(MIN_TRAVEL + extra * (c.t - prevT));
    cards.push({ stop: c.stop, t: c.t, travelStart: f, holdStart: f + travel, holdEnd: f + travel + HOLD });
    f += travel + HOLD;
    prevT = c.t;
  }
  const finalTravelStart = f;
  const finalTravelEnd = f + Math.round(MIN_TRAVEL + extra * (1 - prevT));
  return { coords, cum, cards, finalTravelStart, finalTravelEnd, mapFrames: finalTravelEnd + TAIL };
}

export function getTripVideoDuration(trip: Trip): number {
  return INTRO_FRAMES + planMap(trip).mapFrames + OUTRO_FRAMES - 2 * SCENE_OVERLAP;
}

/** Ease in-out cubic. */
export function easeInOut(x: number): number {
  const v = Math.max(0, Math.min(1, x));
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
}

/** Route fraction reached by the moving head at map-local frame `frame`. */
export function headT(plan: MapPlan, frame: number): number {
  let prevT = 0;
  for (const c of plan.cards) {
    if (frame < c.travelStart) return prevT;
    if (frame < c.holdStart) {
      return prevT + (c.t - prevT) * easeInOut((frame - c.travelStart) / (c.holdStart - c.travelStart));
    }
    prevT = c.t;
  }
  if (frame < plan.finalTravelStart) return prevT;
  if (frame < plan.finalTravelEnd) {
    return prevT + (1 - prevT) * easeInOut((frame - plan.finalTravelStart) / (plan.finalTravelEnd - plan.finalTravelStart));
  }
  return 1;
}

/** Coordinate at route fraction t, plus the index of the last full vertex before it. */
export function pointAt(plan: MapPlan, t: number): { p: LonLat; i: number } {
  const { coords, cum } = plan;
  if (t <= 0) return { p: coords[0], i: 0 };
  if (t >= 1) return { p: coords[coords.length - 1], i: coords.length - 1 };
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = cum[hi] - cum[lo] || 1;
  const u = (t - cum[lo]) / span;
  const a = coords[lo];
  const b = coords[hi];
  return { p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], i: lo };
}

export type BBox = [LonLat, LonLat];

/** Bounding box of the route between two fractions, grown to a minimum span. */
export function segmentBBox(plan: MapPlan, t0: number, t1: number, minLon = 2.6, minLat = 1.6): BBox {
  const pts: LonLat[] = [pointAt(plan, t0).p, pointAt(plan, t1).p];
  plan.coords.forEach((c, i) => {
    if (plan.cum[i] >= t0 && plan.cum[i] <= t1) pts.push(c);
  });
  return growBBox(bboxOf(pts), minLon, minLat);
}

export function bboxOf(pts: LonLat[]): BBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [
    [x0, y0],
    [x1, y1],
  ];
}

export function growBBox([[x0, y0], [x1, y1]]: BBox, minLon: number, minLat: number, factor = 1): BBox {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const w = Math.max(minLon, (x1 - x0) * factor) / 2;
  const h = Math.max(minLat, (y1 - y0) * factor) / 2;
  return [
    [cx - w, cy - h],
    [cx + w, cy + h],
  ];
}

/** Human date range like "13–16 May 2027" (UTC, no timezone drift). */
export function formatDateRange(startDate: string | undefined, days: number): string | null {
  if (!startDate) return null;
  const start = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + Math.max(0, days - 1) * 86_400_000);
  const d = (x: Date) => x.getUTCDate();
  const m = (x: Date) => x.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
  const y = (x: Date) => x.getUTCFullYear();
  if (days <= 1) return `${d(start)} ${m(start)} ${y(start)}`;
  if (y(start) !== y(end)) return `${d(start)} ${m(start)} ${y(start)} – ${d(end)} ${m(end)} ${y(end)}`;
  if (m(start) !== m(end)) return `${d(start)} ${m(start)} – ${d(end)} ${m(end)} ${y(end)}`;
  return `${d(start)}–${d(end)} ${m(end)} ${y(end)}`;
}
