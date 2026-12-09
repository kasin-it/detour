/**
 * Free, keyless geo services: Photon (geocoding), OSRM (driving routes),
 * Wikipedia (sights, photos, blurbs), Open-Meteo (weather).
 */
import type { LonLat, Weather } from "./trip";

const UA = "Detour-roadtrip-agent/0.1 (eve builder challenge demo)";

async function getJson<T>(url: string, signal?: AbortSignal, attempts = 2, timeoutMs = 20_000): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      const res = await fetch(url, {
        headers: { "user-agent": UA, accept: "application/json" },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (res.status === 429) {
        const wait = Math.min(4, Number(res.headers.get("retry-after")) || 1.5);
        await new Promise((r) => setTimeout(r, wait * 1000));
        throw new Error(`${new URL(url).host} is rate limiting (429)`);
      }
      if (!res.ok) throw new Error(`${new URL(url).host} responded ${res.status}`);
      return (await res.json()) as T;
    } catch (error) {
      lastError = error;
      if (signal?.aborted) break;
      await new Promise((r) => setTimeout(r, 700 * 2 ** i));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export interface Place {
  name: string;
  lat: number;
  lon: number;
  country?: string;
  countryCode?: string;
  label: string;
}

interface PhotonResponse {
  features: {
    geometry: { coordinates: [number, number] };
    properties: { name?: string; city?: string; country?: string; countrycode?: string; state?: string; type?: string };
  }[];
}

/**
 * Geocode free text (city, landmark, address) with Photon (OSM based).
 * With `near`, picks the candidate closest to that point and rejects anything
 * farther than `maxKm` (so "Bastei Bridge" doesn't land in Cairo).
 */
export async function geocode(
  query: string,
  signal?: AbortSignal,
  near?: { lat: number; lon: number },
  maxKm = 1500,
): Promise<Place | null> {
  const params = new URLSearchParams({ q: query, limit: near ? "8" : "1", lang: "en" });
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lon));
  }
  const data = await getJson<PhotonResponse>(`https://photon.komoot.io/api/?${params}`, signal, 1, 6_000).catch(() =>
    nominatim(query, signal, near),
  );
  let best: PhotonResponse["features"][number] | undefined;
  let bestKm = Infinity;
  for (const f of data.features) {
    const [lon, lat] = f.geometry.coordinates;
    const km = near ? haversineKm(near, { lat, lon }) : 0;
    if (km < bestKm) {
      best = f;
      bestKm = km;
    }
    if (!near) break;
  }
  if (!best || bestKm > maxKm) return null;
  const [lon, lat] = best.geometry.coordinates;
  const p = best.properties;
  const name = p.name ?? query;
  return {
    name,
    lat,
    lon,
    country: p.country,
    countryCode: p.countrycode?.toUpperCase(),
    label: [name, p.city !== name ? p.city : undefined, p.country].filter(Boolean).join(", "),
  };
}

let nominatimQueue: Promise<unknown> = Promise.resolve();

/** Fallback geocoder (OSM Nominatim, max 1 request/second), mapped to Photon's shape. */
async function nominatim(query: string, signal?: AbortSignal, near?: { lat: number; lon: number }): Promise<PhotonResponse> {
  const run = nominatimQueue.then(async () => {
    const params = new URLSearchParams({ q: query, format: "jsonv2", limit: near ? "8" : "1", "accept-language": "en", addressdetails: "1" });
    const rows = await getJson<
      { lat: string; lon: string; name?: string; display_name: string; address?: { country?: string; country_code?: string; city?: string } }[]
    >(`https://nominatim.openstreetmap.org/search?${params}`, signal, 1, 8_000);
    await new Promise((r) => setTimeout(r, 1100));
    return {
      features: rows.map((r) => ({
        geometry: { coordinates: [Number(r.lon), Number(r.lat)] as [number, number] },
        properties: {
          name: r.name || r.display_name.split(",")[0],
          city: r.address?.city,
          country: r.address?.country,
          countrycode: r.address?.country_code,
        },
      })),
    };
  });
  nominatimQueue = run.catch(() => undefined);
  return run;
}

export interface RouteResult {
  coords: LonLat[];
  distanceKm: number;
  durationMin: number;
  legs: { distanceKm: number; durationMin: number }[];
  /** For each leg, the index into `coords` where it ends (so `coords[legEnds[i]]` is waypoint i+1). */
  legEnds: number[];
  /** How far each input point was from the road it got snapped to, in km. */
  snapKm: number[];
  /** Where each input point landed on the road network. */
  snapped: LonLat[];
}

interface OsrmRoute {
  code: string;
  message?: string;
  routes?: { distance: number; duration: number; geometry: { coordinates: LonLat[] }; legs: { distance: number; duration: number }[] }[];
  waypoints?: { location: LonLat; distance: number }[];
}

const OSRM = "https://router.project-osrm.org/route/v1/driving";

/** Driving route through the waypoints, in order (OSRM public demo server). */
export async function drivingRoute(points: LonLat[], signal?: AbortSignal): Promise<RouteResult> {
  if (points.length < 2) {
    return { coords: points, distanceKm: 0, durationMin: 0, legs: [], legEnds: [], snapKm: points.map(() => 0), snapped: points };
  }
  const path = points.map(([lon, lat]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(";");
  const data = await getJson<OsrmRoute>(`${OSRM}/${path}?overview=full&geometries=geojson`, signal, 3);
  const route = data.routes?.[0];
  if (data.code !== "Ok" || !route) throw new Error(`No driving route found (${data.message ?? data.code}).`);
  const legs = route.legs.map((l) => ({ distanceKm: l.distance / 1000, durationMin: l.duration / 60 }));
  const { coords, legEnds } = splitByLegs(route.geometry.coordinates, legs.map((l) => l.distanceKm), 600);
  return {
    coords,
    distanceKm: route.distance / 1000,
    durationMin: route.duration / 60,
    legs,
    legEnds,
    snapKm: (data.waypoints ?? []).map((w) => w.distance / 1000),
    snapped: (data.waypoints ?? []).map((w) => w.location),
  };
}

/** Distance and time of the quickest drive between two points, without the geometry. */
export async function quickestDrive(from: LonLat, to: LonLat, signal?: AbortSignal): Promise<{ distanceKm: number; durationMin: number }> {
  const path = [from, to].map(([lon, lat]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(";");
  const data = await getJson<OsrmRoute>(`${OSRM}/${path}?overview=false`, signal, 2);
  const route = data.routes?.[0];
  if (data.code !== "Ok" || !route) throw new Error(`No driving route found (${data.message ?? data.code}).`);
  return { distanceKm: route.distance / 1000, durationMin: route.duration / 60 };
}

/**
 * Cut the full route geometry at each waypoint and simplify every leg on its own.
 * Cutting by distance travelled (not by nearest vertex) stays correct when a route
 * passes the same place twice, and simplifying per leg keeps loops from collapsing
 * to their shared start and end point.
 */
export function splitByLegs(full: LonLat[], legKm: number[], max: number): { coords: LonLat[]; legEnds: number[] } {
  if (full.length < 2 || legKm.length === 0) return { coords: full.map(round), legEnds: legKm.map(() => Math.max(0, full.length - 1)) };
  const along: number[] = [0];
  for (let i = 1; i < full.length; i++) along.push(along[i - 1]! + haversineKm(pt(full[i - 1]!), pt(full[i]!)));
  const geomKm = along.at(-1)!;
  const totalKm = legKm.reduce((a, b) => a + b, 0) || 1;
  const cuts: number[] = [0];
  let travelled = 0;
  let from = 0;
  for (let l = 0; l < legKm.length; l++) {
    travelled += legKm[l]!;
    let idx = full.length - 1;
    if (l < legKm.length - 1) {
      const target = (travelled / totalKm) * geomKm;
      idx = from;
      while (idx < full.length - 1 && along[idx]! < target) idx++;
      if (idx > from && target - along[idx - 1]! < along[idx]! - target) idx--;
    }
    cuts.push(Math.max(idx, from));
    from = cuts.at(-1)!;
  }
  const coords: LonLat[] = [];
  const legEnds: number[] = [];
  for (let l = 0; l < legKm.length; l++) {
    const piece = full.slice(cuts[l]!, cuts[l + 1]! + 1);
    const budget = Math.max(6, Math.round((legKm[l]! / totalKm) * max));
    const simple = piece.length <= 2 ? piece.map(round) : simplify(piece, budget);
    for (let i = coords.length ? 1 : 0; i < simple.length; i++) coords.push(simple[i]!);
    if (coords.length === 0) coords.push(round(full[cuts[l]!]!));
    legEnds.push(coords.length - 1);
  }
  return { coords, legEnds };
}

function pt([lon, lat]: LonLat): { lat: number; lon: number } {
  return { lat, lon };
}

/**
 * Share (0–100) of `path` that runs within `withinKm` of `other`, by length.
 * Used to tell whether a drive home retraces the way out.
 */
export function overlapPct(path: LonLat[], other: LonLat[], withinKm = 1.2): number {
  if (path.length < 2 || other.length < 2) return 0;
  const lat0 = (path[0]![1] * Math.PI) / 180;
  const kx = 111.32 * Math.cos(lat0);
  const ky = 110.57;
  const xy = (p: LonLat): [number, number] => [p[0] * kx, p[1] * ky];
  const segs = other.slice(1).map((b, i) => [xy(other[i]!), xy(b)] as const);
  const near = ([x, y]: [number, number]) => {
    for (const [[x1, y1], [x2, y2]] of segs) {
      if (Math.min(x1, x2) - withinKm > x || Math.max(x1, x2) + withinKm < x || Math.min(y1, y2) - withinKm > y || Math.max(y1, y2) + withinKm < y) continue;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      if (Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= withinKm) return true;
    }
    return false;
  };
  let total = 0;
  let shared = 0;
  for (let i = 1; i < path.length; i++) {
    const a = xy(path[i - 1]!);
    const b = xy(path[i]!);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    // Sample every ~0.5 km so long simplified segments are judged along their length.
    const steps = Math.max(1, Math.ceil(len / 0.5));
    let hit = 0;
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      if (near([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) hit++;
    }
    total += len;
    shared += len * (hit / steps);
  }
  return total === 0 ? 0 : Math.round((shared / total) * 100);
}

/** Reduce a polyline to at most `max` points with Douglas–Peucker, keeping shape. */
export function simplify(coords: LonLat[], max: number): LonLat[] {
  if (coords.length <= max) return coords.map(round);
  let tolerance = 0.0005;
  let out = coords;
  while (out.length > max && tolerance < 1) {
    out = douglasPeucker(coords, tolerance);
    tolerance *= 1.6;
  }
  return out.map(round);
}

function round([lon, lat]: LonLat): LonLat {
  return [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5];
}

function douglasPeucker(points: LonLat[], eps: number): LonLat[] {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    const [x1, y1] = points[a]!;
    const [x2, y2] = points[b]!;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i]!;
      // Degenerate segment (loop routes start and end at the same point): use point distance.
      const d = len < 1e-9 ? Math.hypot(x - x1, y - y1) : Math.abs(dy * x - dx * y + x2 * y1 - y2 * x1) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx !== -1 && maxD > eps) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export interface WikiPlace {
  title: string;
  lat?: number;
  lon?: number;
  description?: string;
  extract?: string;
  imageUrl?: string;
  url: string;
  distanceKm?: number;
}

interface WikiQuery {
  query?: {
    pages?: Record<
      string,
      {
        title: string;
        index?: number;
        coordinates?: { lat: number; lon: number }[];
        description?: string;
        extract?: string;
        thumbnail?: { source: string };
      }
    >;
  };
}

function wikiPages(data: WikiQuery): WikiPlace[] {
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pages.map((p) => ({
    title: p.title,
    lat: p.coordinates?.[0]?.lat,
    lon: p.coordinates?.[0]?.lon,
    description: p.description,
    extract: p.extract ? trimSentences(cleanExtract(p.extract), 220) : undefined,
    imageUrl: p.thumbnail?.source,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`,
  }));
}

/**
 * Wikipedia leads open with pronunciation and native-name asides:
 * "Sines (Portuguese pronunciation: [ˈsinɨʃ] ) is a town…". Drop them so the blurb reads like a caption.
 */
export function cleanExtract(text: string): string {
  let out = text;
  for (let i = 0; i < 3; i++) {
    const next = out.replace(/\s*\((?:[^()]|\([^()]*\))*\)/, (m) =>
      /pronunciation|pronounced|\[|\/|listen|IPA|:\s|;/.test(m) ? "" : `\u0000${m}`,
    );
    if (next === out) break;
    out = next;
  }
  return out
    .replace(/\u0000/g, "")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function trimSentences(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const dot = cut.lastIndexOf(". ");
  return dot > 60 ? cut.slice(0, dot + 1) : `${cut.trimEnd()}…`;
}

/**
 * Lookups repeat whenever a trip is rebuilt, and a town that hosts two nights is asked for
 * twice at once; keep the in-flight request so both get the same answer.
 */
const wikiCache = new Map<string, Promise<WikiPlace[]>>();

// Wikipedia throttles bursts; keep at most 2 requests in flight.
let wikiActive = 0;
const wikiWaiters: (() => void)[] = [];
async function wikiQueue<T>(fn: () => Promise<T>): Promise<T> {
  while (wikiActive >= 2) await new Promise<void>((r) => wikiWaiters.push(r));
  wikiActive++;
  try {
    return await fn();
  } finally {
    wikiActive--;
    wikiWaiters.shift()?.();
  }
}

const WIKI_PROPS = {
  prop: "coordinates|pageimages|extracts|description",
  exintro: "1",
  explaintext: "1",
  exsentences: "2",
  exlimit: "max",
  pithumbsize: "800",
  format: "json",
  formatversion: "1",
  origin: "*",
};

/** Notable Wikipedia places around a point, with photos and blurbs. */
export async function sightsNear(
  lat: number,
  lon: number,
  radiusKm: number,
  limit: number,
  signal?: AbortSignal,
): Promise<WikiPlace[]> {
  const params = new URLSearchParams({
    action: "query",
    generator: "geosearch",
    ggscoord: `${lat}|${lon}`,
    ggsradius: String(Math.min(10000, Math.round(radiusKm * 1000))),
    ggslimit: String(Math.min(50, limit * 3)),
    ...WIKI_PROPS,
  });
  const data = await wikiQueue(() => getJson<WikiQuery>(`https://en.wikipedia.org/w/api.php?${params}`, signal, 3));
  return wikiPages(data)
    .filter((p) => p.imageUrl && p.extract && !/^(List of|Category:)/.test(p.title))
    .map((p) => ({ ...p, distanceKm: p.lat !== undefined ? haversineKm({ lat, lon }, { lat: p.lat, lon: p.lon! }) : undefined }))
    .slice(0, limit);
}

function wikiSearch(query: string, signal?: AbortSignal): Promise<WikiPlace[]> {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "3",
    ...WIKI_PROPS,
  });
  const url = `https://en.wikipedia.org/w/api.php?${params}`;
  let pages = wikiCache.get(url);
  if (!pages) {
    pages = wikiQueue(() => getJson<WikiQuery>(url, signal, 4)).then(wikiPages);
    wikiCache.set(url, pages);
    // A failed request must not poison the cache.
    pages.catch(() => wikiCache.delete(url));
  }
  return pages;
}

/**
 * Best Wikipedia page for a named place, optionally checked to be near a point.
 * Tries the full name first ("Sagres Fortress, Sagres"), then the part before the comma.
 *
 * Pages are ranked by how well the title fits the stop: one that names it ("Charles Bridge")
 * beats one that shares a word, which beats the search's first hit for the stop's own name
 * (how "Suntago Water World" finds "Park of Poland"), which beats the page of the town it is
 * in. An article about something that happened there is never used:
 * "Kraków Old Town" once came back with a news article about a shooting in Kraków.
 * A page with no coordinates is only used when its title is the stop's own name.
 */
export async function wikiLookup(
  name: string,
  signal?: AbortSignal,
  near?: { lat: number; lon: number },
  maxKm = 40,
): Promise<WikiPlace | null> {
  const short = name.split(",")[0]!.trim();
  const wanted = titleWords(short);
  const whole = titleWords(name);
  let best: { page: WikiPlace; score: number } | null = null;
  for (const query of short && short !== name ? [name, short] : [name]) {
    const pages = await wikiSearch(query, signal);
    for (const [i, p] of pages.entries()) {
      // What the search puts first for the stop's own name is its best guess at an alias.
      const score = titleMatch(p, wanted, whole, query === short && i === 0);
      if (score <= 0) continue;
      if (near) {
        // Only trust pages geotagged close to the point (stops "Setúbal waterfront" from
        // matching a storm article), unless the title is exactly the stop's name.
        if (p.lat === undefined || p.lon === undefined) {
          if (score < 1) continue;
        } else if (haversineKm(near, { lat: p.lat, lon: p.lon }) > maxKm) continue;
      }
      if (score > (best?.score ?? 0)) best = { page: p, score };
    }
    // A page with the stop's own name needs no second search.
    if (best && best.score >= 1) break;
  }
  return best?.page ?? null;
}

const TITLE_NOISE = new Set(["the", "and", "of", "in", "at", "on", "de", "la", "le", "del", "der", "von", "van", "san", "st"]);
const EVENT =
  /\b(shooting|massacre|pogrom|riot|attack|bombing|murder|killing|ghetto|genocide|siege|uprising|disaster|crash|derailment|explosion|earthquake|flood|storm|hurricane|protest|election)s?\b/i;

function titleWords(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !TITLE_NOISE.has(w)),
  );
}

/**
 * How well a page fits a stop: 0 (do not use) up to 1 (the title is the stop's name).
 * `wanted` is the stop's own name, `whole` adds the town after the comma.
 */
function titleMatch(page: WikiPlace, wanted: Set<string>, whole: Set<string>, topHit: boolean): number {
  const words = titleWords(page.title);
  if (words.size === 0 || wanted.size === 0) return 0;
  // "2026 Kraków shooting", "Storm Ciarán (2023)": a year the stop does not have marks an event.
  for (const w of words) if (/^(1[5-9]|20)\d\d$/.test(w) && !whole.has(w)) return 0;
  const shared = [...words].filter((w) => wanted.has(w)).length;
  const overlap = shared / new Set([...words, ...wanted]).size;
  // The title names most of the stop.
  if (shared > 0 && overlap >= 0.5) return overlap;
  // Weaker matches are how an article about something that happened there gets in.
  if (EVENT.test(`${page.title} ${page.description ?? ""}`)) return 0;
  if (shared > 0) return 0.2; // shares a word with the stop
  if (topHit) return 0.12; // a different title, but the search's first answer for this name
  if ([...words].every((w) => whole.has(w))) return 0.1; // the town the stop is in
  return 0.05;
}

const WMO: Record<number, string> = {
  0: "Clear sky",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Rime fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Rain showers",
  81: "Rain showers",
  82: "Violent showers",
  85: "Snow showers",
  86: "Snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm, hail",
  99: "Thunderstorm, hail",
};

export function weatherSummary(code: number): string {
  return WMO[code] ?? "Mixed";
}

/**
 * Daily weather for a place and date. Uses the real forecast within 15 days,
 * otherwise last year's observed weather on the same date as an estimate.
 */
export async function dailyWeather(lat: number, lon: number, date: string, signal?: AbortSignal): Promise<Weather | null> {
  const target = new Date(`${date}T12:00:00Z`);
  const days = (target.getTime() - Date.now()) / 86_400_000;
  const common = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto`;
  let url: string;
  let estimated = false;
  if (days >= -1 && days <= 15) {
    url = `https://api.open-meteo.com/v1/forecast?${common}&start_date=${date}&end_date=${date}`;
  } else {
    const past = new Date(target);
    past.setUTCFullYear(past.getUTCFullYear() - (days > 15 ? 1 : 0));
    while (past.getTime() > Date.now() - 5 * 86_400_000) past.setUTCFullYear(past.getUTCFullYear() - 1);
    const d = past.toISOString().slice(0, 10);
    url = `https://archive-api.open-meteo.com/v1/archive?${common}&start_date=${d}&end_date=${d}`;
    estimated = true;
  }
  const data = await getJson<{ daily?: { weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[] } }>(
    url,
    signal,
  );
  const d = data.daily;
  if (!d || d.weather_code[0] === undefined || d.weather_code[0] === null) return null;
  const code = d.weather_code[0];
  return {
    code,
    tMax: Math.round(d.temperature_2m_max[0]!),
    tMin: Math.round(d.temperature_2m_min[0]!),
    summary: weatherSummary(code),
    ...(estimated ? { estimated: true } : {}),
  };
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
