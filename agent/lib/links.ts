/** Deep links that open real booking/checkout pages, prefilled. */
import type { BookingLink } from "./trip";

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function bookingComLink(place: string, checkin: string | undefined, adults: number, lat?: number, lon?: number): BookingLink {
  const p = new URLSearchParams({ ss: place, group_adults: String(adults), no_rooms: String(Math.max(1, Math.ceil(adults / 2))) });
  if (checkin) {
    p.set("checkin", checkin);
    p.set("checkout", addDays(checkin, 1));
  }
  if (lat !== undefined && lon !== undefined) {
    p.set("latitude", lat.toFixed(5));
    p.set("longitude", lon.toFixed(5));
  }
  return { label: `Stays in ${place} on Booking.com`, url: `https://www.booking.com/searchresults.html?${p}`, kind: "lodging" };
}

export function googleMapsDirections(points: { lat: number; lon: number }[]): BookingLink | null {
  if (points.length < 2) return null;
  const fmt = (p: { lat: number; lon: number }) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
  const p = new URLSearchParams({
    api: "1",
    origin: fmt(points[0]!),
    destination: fmt(points.at(-1)!),
    travelmode: "driving",
  });
  const mid = points.slice(1, -1).slice(0, 9);
  if (mid.length) p.set("waypoints", mid.map(fmt).join("|"));
  return { label: "Open the drive in Google Maps", url: `https://www.google.com/maps/dir/?${p}`, kind: "transport" };
}

export function activityLink(name: string, date?: string): BookingLink {
  const p = new URLSearchParams({ q: name });
  if (date) p.set("date_from", date);
  return { label: `Tickets & tours: ${name}`, url: `https://www.getyourguide.com/s/?${p}`, kind: "activity" };
}

export function chargerLink(lat: number, lon: number): BookingLink {
  return {
    label: "EV chargers nearby",
    url: `https://www.google.com/maps/search/ev+charging+station/@${lat.toFixed(4)},${lon.toFixed(4)},13z`,
    kind: "fuel",
  };
}

const VIGNETTE_SHOPS: Record<string, string> = {
  Austria: "https://shop.asfinag.at/en/",
  Czechia: "https://edalnice.cz/en/",
  Switzerland: "https://via.admin.ch/shop/dashboard",
  Slovakia: "https://eznamka.sk/en",
  Hungary: "https://ematrica.nemzetiutdij.hu/en",
  Slovenia: "https://evinjeta.dars.si/en",
  Romania: "https://www.roviniete.ro/en",
  Bulgaria: "https://web.bgtoll.bg/",
};

export function vignetteLinks(countries: string[]): BookingLink[] {
  return countries
    .filter((c) => VIGNETTE_SHOPS[c])
    .map((c) => ({ label: `Buy the ${c} motorway vignette (official shop)`, url: VIGNETTE_SHOPS[c]!, kind: "transport" as const }));
}
