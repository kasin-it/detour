/**
 * Road-trip cost model for Europe: fuel/charging by country, vignettes and
 * per-km motorway tolls, lodging/food/activity estimates. Figures are rounded
 * 2026 averages, shown to the user as estimates.
 */
import type { CostBreakdown, LonLat, Trip } from "./trip";

interface CountryInfo {
  iso: string;
  petrol: number;
  diesel: number;
  /** € per km on motorways (distance-based tolls). */
  tollPerKm?: number;
  /** Short-term vignette price in €, bought once per trip. */
  vignette?: { price: number; label: string };
  /** Hotel price multiplier vs EU average. */
  lodging: number;
}

const COUNTRIES: Record<string, CountryInfo> = {
  Germany: { iso: "DE", petrol: 1.75, diesel: 1.66, lodging: 1.0 },
  France: { iso: "FR", petrol: 1.78, diesel: 1.68, tollPerKm: 0.1, lodging: 1.05 },
  Italy: { iso: "IT", petrol: 1.8, diesel: 1.7, tollPerKm: 0.08, lodging: 1.05 },
  Spain: { iso: "ES", petrol: 1.55, diesel: 1.48, tollPerKm: 0.03, lodging: 0.95 },
  Portugal: { iso: "PT", petrol: 1.75, diesel: 1.62, tollPerKm: 0.09, lodging: 0.85 },
  Netherlands: { iso: "NL", petrol: 2.02, diesel: 1.75, lodging: 1.25 },
  Belgium: { iso: "BE", petrol: 1.72, diesel: 1.76, lodging: 1.05 },
  Luxembourg: { iso: "LU", petrol: 1.55, diesel: 1.45, lodging: 1.2 },
  Austria: { iso: "AT", petrol: 1.6, diesel: 1.58, vignette: { price: 12.8, label: "Austria 10-day vignette" }, lodging: 1.05 },
  Switzerland: { iso: "CH", petrol: 1.9, diesel: 1.95, vignette: { price: 42, label: "Swiss motorway vignette (annual)" }, lodging: 1.6 },
  Czechia: { iso: "CZ", petrol: 1.48, diesel: 1.42, vignette: { price: 12.5, label: "Czech 10-day e-vignette" }, lodging: 0.75 },
  Slovakia: { iso: "SK", petrol: 1.55, diesel: 1.48, vignette: { price: 12, label: "Slovak 10-day e-vignette" }, lodging: 0.7 },
  Hungary: { iso: "HU", petrol: 1.55, diesel: 1.55, vignette: { price: 16, label: "Hungarian 10-day e-matrica" }, lodging: 0.7 },
  Slovenia: { iso: "SI", petrol: 1.5, diesel: 1.5, vignette: { price: 16, label: "Slovenian 7-day e-vignette" }, lodging: 0.85 },
  Croatia: { iso: "HR", petrol: 1.48, diesel: 1.45, tollPerKm: 0.07, lodging: 0.9 },
  Poland: { iso: "PL", petrol: 1.4, diesel: 1.43, tollPerKm: 0.03, lodging: 0.7 },
  Denmark: { iso: "DK", petrol: 1.95, diesel: 1.75, lodging: 1.35 },
  Sweden: { iso: "SE", petrol: 1.7, diesel: 1.75, lodging: 1.15 },
  Norway: { iso: "NO", petrol: 2.0, diesel: 1.9, tollPerKm: 0.05, lodging: 1.4 },
  Finland: { iso: "FI", petrol: 1.85, diesel: 1.75, lodging: 1.1 },
  Greece: { iso: "GR", petrol: 1.85, diesel: 1.6, tollPerKm: 0.06, lodging: 0.9 },
  Ireland: { iso: "IE", petrol: 1.75, diesel: 1.7, lodging: 1.3 },
  Romania: { iso: "RO", petrol: 1.45, diesel: 1.5, vignette: { price: 6, label: "Romanian 7-day rovinieta" }, lodging: 0.65 },
  Bulgaria: { iso: "BG", petrol: 1.25, diesel: 1.25, vignette: { price: 8, label: "Bulgarian weekly e-vignette" }, lodging: 0.6 },
  Lithuania: { iso: "LT", petrol: 1.5, diesel: 1.45, lodging: 0.7 },
  Latvia: { iso: "LV", petrol: 1.55, diesel: 1.5, lodging: 0.7 },
  Estonia: { iso: "EE", petrol: 1.6, diesel: 1.55, lodging: 0.8 },
  "United Kingdom": { iso: "GB", petrol: 1.6, diesel: 1.65, lodging: 1.3 },
};

const DEFAULT_COUNTRY: CountryInfo = { iso: "EU", petrol: 1.7, diesel: 1.62, lodging: 1.0 };
const FAST_CHARGE_EUR_PER_KWH = 0.55;
const MOTORWAY_SHARE = 0.7;
const BASE_ROOM_NIGHT = 115;
const FOOD_PER_PERSON_DAY = 38;
const ACTIVITY_PER_PERSON_SIGHT = 14;

type Feature = { properties: { name: string }; geometry: unknown };
let countriesPromise: Promise<Feature[]> | undefined;

async function countryFeatures(): Promise<Feature[]> {
  countriesPromise ??= (async () => {
    const [{ feature }, topo] = await Promise.all([
      import("topojson-client"),
      import("world-atlas/countries-50m.json", { with: { type: "json" } }),
    ]);
    const t = (topo as { default?: unknown }).default ?? topo;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fc = feature(t as any, (t as any).objects.countries) as unknown as { features: Feature[] };
    return fc.features;
  })();
  return countriesPromise;
}

/** Kilometres driven per country along a polyline. */
export async function kmByCountry(coords: LonLat[], totalKm: number): Promise<Record<string, number>> {
  const { geoContains, geoDistance } = await import("d3-geo");
  const features = await countryFeatures();
  const candidates = features.filter((f) => f.properties.name in COUNTRIES || f.properties.name === "Czech Rep.");
  const seg: number[] = [];
  let sum = 0;
  for (let i = 1; i < coords.length; i++) {
    const d = geoDistance(coords[i - 1]!, coords[i]!) * 6371;
    seg.push(d);
    sum += d;
  }
  const scale = sum > 0 ? totalKm / sum : 0;
  const out: Record<string, number> = {};
  let last: Feature | undefined;
  for (let i = 1; i < coords.length; i++) {
    const mid: LonLat = [(coords[i - 1]![0] + coords[i]![0]) / 2, (coords[i - 1]![1] + coords[i]![1]) / 2];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let hit = last && geoContains(last as any, mid) ? last : undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    hit ??= candidates.find((f) => geoContains(f as any, mid));
    if (hit) last = hit;
    const name = normalizeCountry(hit?.properties.name ?? last?.properties.name ?? "Other");
    out[name] = (out[name] ?? 0) + seg[i - 1]! * scale;
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k]!);
  return out;
}

/** Offline country lookup for a coordinate (European countries in the cost table). */
export async function countryAt(lon: number, lat: number): Promise<string | undefined> {
  const { geoContains } = await import("d3-geo");
  const features = await countryFeatures();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hit = features.find((f) => (f.properties.name in COUNTRIES || f.properties.name === "Czech Rep.") && geoContains(f as any, [lon, lat]));
  return hit ? normalizeCountry(hit.properties.name) : undefined;
}

function normalizeCountry(name: string): string {
  if (name === "Czech Rep." || name === "Czech Republic") return "Czechia";
  return name;
}

export function estimateCosts(input: {
  kmPerCountry: Record<string, number>;
  vehicle: Trip["vehicle"];
  travelers: number;
  nights: { country?: string }[];
  sights: number;
  days: number;
  flightsTotal?: number;
}): CostBreakdown {
  const notes: string[] = [];
  let fuel = 0;
  let tolls = 0;
  for (const [country, km] of Object.entries(input.kmPerCountry)) {
    const c = COUNTRIES[country] ?? DEFAULT_COUNTRY;
    const units = (km / 100) * input.vehicle.consumptionPer100km;
    if (input.vehicle.fuel === "ev") fuel += units * FAST_CHARGE_EUR_PER_KWH;
    else fuel += units * (input.vehicle.fuel === "diesel" ? c.diesel : c.petrol);
    if (c.tollPerKm) {
      const t = km * MOTORWAY_SHARE * c.tollPerKm;
      tolls += t;
      if (km > 20) notes.push(`${country}: ~€${Math.round(t)} motorway tolls for ${km} km`);
    }
    if (c.vignette && km > 5) {
      tolls += c.vignette.price;
      notes.push(`${c.vignette.label}: €${Number.isInteger(c.vignette.price) ? c.vignette.price : c.vignette.price.toFixed(2)}`);
    }
  }
  const rooms = Math.max(1, Math.ceil(input.travelers / 2));
  const lodging = input.nights.reduce((sum, n) => {
    const c = (n.country && COUNTRIES[n.country]) || DEFAULT_COUNTRY;
    return sum + BASE_ROOM_NIGHT * c.lodging * rooms;
  }, 0);
  const food = FOOD_PER_PERSON_DAY * input.travelers * input.days;
  const activities = ACTIVITY_PER_PERSON_SIGHT * input.travelers * input.sights;
  const flights = input.flightsTotal ?? 0;
  const total = flights + fuel + tolls + lodging + food + activities;
  if (flights) notes.push("Flights at the midpoint of typical economy fares (check live prices via the links)");
  notes.push(
    input.vehicle.fuel === "ev"
      ? `Charging at ~€${FAST_CHARGE_EUR_PER_KWH}/kWh fast-charge, ${input.vehicle.consumptionPer100km} kWh/100 km`
      : `Fuel at local ${input.vehicle.fuel} averages, ${input.vehicle.consumptionPer100km} L/100 km`,
    `${rooms} ${rooms === 1 ? "room" : "rooms"} a night at local average hotel prices`,
  );
  const r = (n: number) => Math.round(n);
  return {
    currency: "EUR",
    ...(flights ? { flights: r(flights) } : {}),
    fuel: r(fuel),
    tolls: r(tolls),
    lodging: r(lodging),
    food: r(food),
    activities: r(activities),
    total: r(total),
    perPerson: r(total / Math.max(1, input.travelers)),
    notes,
  };
}

export function lodgingMultiplier(country?: string): number {
  return (country && COUNTRIES[country]?.lodging) || 1;
}

export function countryIso(country?: string): string | undefined {
  return country ? COUNTRIES[country]?.iso : undefined;
}
