/**
 * Flights for fly-drive trips: nearest airports (OurAirports data, bundled),
 * flight time, a fare estimate band and prefilled search/booking links.
 */
import type { Airport, BookingLink, FlightLeg } from "./trip";
import { haversineKm } from "./geo";

type Row = [iata: string, name: string, city: string, country: string, lat: number, lon: number, large: 0 | 1];

let rows: Row[] | undefined;
async function airports(): Promise<Row[]> {
  if (!rows) {
    const mod = await import("./airports.json", { with: { type: "json" } });
    rows = ((mod as { default?: unknown }).default ?? mod) as Row[];
  }
  return rows;
}

function toAirport(r: Row): Airport {
  return { iata: r[0], name: r[1], city: r[2], country: r[3], lat: r[4], lon: r[5] };
}

/** Best airport for a place: a large airport within 150 km wins over a closer small one. */
export async function nearestAirport(lat: number, lon: number): Promise<Airport & { distanceKm: number }> {
  let best: { r: Row; score: number; km: number } | undefined;
  for (const r of await airports()) {
    const km = haversineKm({ lat, lon }, { lat: r[4], lon: r[5] });
    if (km > 400) continue;
    const score = km - (r[6] ? 110 : 0);
    if (!best || score < best.score) best = { r, score, km };
  }
  if (!best) throw new Error("No airport with scheduled flights within 400 km.");
  return { ...toAirport(best.r), distanceKm: Math.round(best.km) };
}

export async function airportByIata(iata: string): Promise<Airport | undefined> {
  const r = (await airports()).find((a) => a[0] === iata.toUpperCase());
  return r ? toAirport(r) : undefined;
}

export function fareEstimate(km: number): { low: number; high: number } {
  if (km < 800) return { low: 35, high: 120 };
  if (km < 1500) return { low: 55, high: 170 };
  if (km < 3000) return { low: 90, high: 260 };
  return { low: Math.round((km * 0.06) / 10) * 10, high: Math.round((km * 0.14) / 10) * 10 };
}

export function flightLinks(from: Airport, to: Airport, date: string | undefined, passengers: number): BookingLink[] {
  const q = `Flights from ${from.iata} to ${to.iata}${date ? ` on ${date}` : ""} one way for ${passengers} adult${passengers > 1 ? "s" : ""}`;
  const sky = date ? `${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}/` : "";
  return [
    { label: `Google Flights ${from.iata} → ${to.iata}`, url: `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`, kind: "transport" },
    {
      label: `Skyscanner ${from.iata} → ${to.iata}`,
      url: `https://www.skyscanner.net/transport/flights/${from.iata.toLowerCase()}/${to.iata.toLowerCase()}/${sky}?adultsv2=${passengers}`,
      kind: "transport",
    },
  ];
}

export async function planFlight(input: {
  from: { lat: number; lon: number; iata?: string };
  to: { lat: number; lon: number; iata?: string };
  date?: string;
  passengers: number;
  direction: FlightLeg["direction"];
}): Promise<FlightLeg> {
  const from = (input.from.iata && (await airportByIata(input.from.iata))) || (await nearestAirport(input.from.lat, input.from.lon));
  const to = (input.to.iata && (await airportByIata(input.to.iata))) || (await nearestAirport(input.to.lat, input.to.lon));
  if (from.iata === to.iata) throw new Error(`Both ends use ${from.iata}; drive instead of flying.`);
  const km = haversineKm(from, to);
  const fare = fareEstimate(km);
  return {
    id: `${input.direction}-${from.iata}-${to.iata}`,
    direction: input.direction,
    date: input.date,
    from: { iata: from.iata, name: from.name, city: from.city, country: from.country, lat: from.lat, lon: from.lon },
    to: { iata: to.iata, name: to.name, city: to.city, country: to.country, lat: to.lat, lon: to.lon },
    distanceKm: Math.round(km),
    durationMin: Math.round(35 + (km / 800) * 60),
    passengers: input.passengers,
    farePerPerson: { ...fare, currency: "EUR" },
    links: flightLinks(from, to, input.date, input.passengers),
  };
}
