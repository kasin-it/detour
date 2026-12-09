/**
 * Shared trip model. The agent's `build_trip` tool produces a `Trip`; the web
 * app renders it as a map + itinerary, and the Remotion video animates it.
 * Keep this file dependency-free (types + tiny pure helpers) so both the agent
 * bundle and the Next.js app can import it.
 */

export type LonLat = [lon: number, lat: number];

export type StopKind = "start" | "sight" | "food" | "charge" | "overnight" | "end";

export interface Stop {
  id: string;
  name: string;
  kind: StopKind;
  /** 1-based trip day this stop belongs to. */
  day: number;
  lat: number;
  lon: number;
  /** One-line blurb (from Wikipedia or the agent). */
  description?: string;
  /** Square-ish photo URL (Wikimedia thumbnail), if one was found. */
  imageUrl?: string;
  wikiUrl?: string;
  /** Suggested time spent at the stop. */
  durationMin?: number;
  country?: string;
  /** The drive from the previous stop to this one. */
  driveKm?: number;
  driveMin?: number;
}

export interface Weather {
  /** Daily max/min in °C. */
  tMax: number;
  tMin: number;
  /** WMO weather code from Open-Meteo. */
  code: number;
  summary: string;
  /** true when this is a climate-normal estimate rather than a real forecast. */
  estimated?: boolean;
}

export interface BookingLink {
  label: string;
  url: string;
  kind: "lodging" | "activity" | "transport" | "fuel" | "other";
}

export interface TripDay {
  day: number;
  /** ISO date (YYYY-MM-DD) when the trip has a start date. */
  date?: string;
  title: string;
  driveKm: number;
  driveMin: number;
  stopIds: string[];
  /** Where the group sleeps at the end of this day (absent on the last day). */
  overnight?: { name: string; lat: number; lon: number };
  weather?: Weather;
  links: BookingLink[];
}

export interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
}

export interface FlightLeg {
  id: string;
  /** outbound = fly to the road trip's start; return = fly home from its end. */
  direction: "outbound" | "return" | "oneway";
  date?: string;
  from: Airport;
  to: Airport;
  distanceKm: number;
  durationMin: number;
  passengers: number;
  /** Typical economy fare band per person, one way. */
  farePerPerson: { low: number; high: number; currency: "EUR" };
  links: BookingLink[];
}

export interface CostBreakdown {
  currency: "EUR";
  /** Flights for the whole group (midpoint of the fare band); 0 for drive-only trips. */
  flights?: number;
  fuel: number;
  tolls: number;
  lodging: number;
  food: number;
  activities: number;
  total: number;
  perPerson: number;
  notes: string[];
}

export interface Booking {
  id: string;
  kind: "hotel" | "flight" | "activity";
  provider: "liteapi" | "duffel" | "stripe" | "link";
  status: "confirmed" | "pending" | "cancelled";
  title: string;
  detail: string;
  day?: number;
  price: { amount: number; currency: string };
  reference: string;
  sandbox: boolean;
}

/**
 * The drive home on a round trip by car, measured against the way out so the
 * traveller can choose between seeing something new and getting back fast.
 */
export interface WayBack {
  /** "different": comes home on roads the way out didn't use. "same": retraces the way out. */
  mode: "different" | "same";
  /** First trip day whose driving heads home. */
  fromDay: number;
  /** Index into `route.coords` where the way back begins (the turnaround). */
  coordIndex: number;
  distanceKm: number;
  durationMin: number;
  /** Share of the way back (0–100) that runs along roads already driven on the way out. */
  repeatPct: number;
  /** The quickest drive straight home from the turnaround, for comparison. */
  fastest?: { distanceKm: number; durationMin: number };
}

export interface Traveler {
  name: string;
  budgetEur?: number;
  mustSee?: string[];
  avoid?: string[];
}

export interface Trip {
  id: string;
  title: string;
  tagline: string;
  /** Visual theme hint for the map + video. */
  vibe: "coast" | "alpine" | "city" | "countryside" | "mixed";
  startDate?: string;
  travelers: Traveler[];
  vehicle: { fuel: "petrol" | "diesel" | "ev"; consumptionPer100km: number };
  stops: Stop[];
  days: TripDay[];
  route: {
    /** Simplified polyline of the whole drive. */
    coords: LonLat[];
    distanceKm: number;
    durationMin: number;
    countries: string[];
    /** For each day, the index into `coords` where that day's driving ends. */
    dayEnds?: number[];
  };
  /** Round trips by car: how the drive home compares with the way out. */
  wayBack?: WayBack;
  /**
   * One-way drives with no flight home: the quickest drive back to the start,
   * so the app can offer to plan it. Absent for loops and fly-drives.
   */
  driveHome?: { distanceKm: number; durationMin: number };
  /** Fly-drive legs: flight to the start and/or home from the end. */
  flights?: FlightLeg[];
  costs: CostBreakdown;
  bookings: Booking[];
  createdAt: string;
}

export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "Eibsee, Grainau, Germany" → { name: "Eibsee", locality: "Grainau" }. */
export function placeLabel(full: string): { name: string; locality?: string } {
  const parts = full.split(",").map((p) => p.trim()).filter(Boolean);
  const name = parts[0] ?? full;
  const locality = parts.slice(1).find((p) => p.toLowerCase() !== name.toLowerCase() && !COUNTRY_WORDS.has(p.toLowerCase()));
  return locality ? { name, locality } : { name };
}

const COUNTRY_WORDS = new Set(
  [
    "germany", "france", "italy", "spain", "portugal", "netherlands", "belgium", "luxembourg", "austria", "switzerland", "czechia",
    "czech republic", "slovakia", "hungary", "slovenia", "croatia", "poland", "denmark", "sweden", "norway", "finland", "greece",
    "ireland", "romania", "bulgaria", "lithuania", "latvia", "estonia", "united kingdom", "uk", "england", "scotland", "wales",
  ],
);

/** The `[from, to]` slice of `route.coords` driven on a 1-based day, when the trip records it. */
export function dayCoordRange(trip: Pick<Trip, "route">, day: number): [number, number] | undefined {
  const ends = trip.route.dayEnds;
  if (!ends || ends[day - 1] === undefined) return undefined;
  const from = day === 1 ? 0 : (ends[day - 2] ?? 0);
  return [from, ends[day - 1]!];
}

export function tripBounds(trip: Pick<Trip, "route" | "stops">): [LonLat, LonLat] {
  const pts: LonLat[] = [...trip.route.coords, ...trip.stops.map((s) => [s.lon, s.lat] as LonLat)];
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const [lon, lat] of pts) {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  }
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}
