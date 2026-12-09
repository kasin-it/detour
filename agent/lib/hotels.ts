/**
 * Hotel provider switch.
 *  - LITEAPI_KEY set → LiteAPI (Nuitee Connect): real rates, prebook → book. A
 *    `sand_…` key books in the sandbox; a production key books for real.
 *  - otherwise → demo provider: real hotels from OpenStreetMap with estimated
 *    prices, and bookings that are clearly marked as simulated.
 */
import { haversineKm } from "./geo";

export interface HotelOffer {
  offerId: string;
  hotelName: string;
  stars?: number;
  address?: string;
  lat: number;
  lon: number;
  distanceKm: number;
  roomName: string;
  boardName?: string;
  refundable?: boolean;
  price: { amount: number; currency: string };
  imageUrl?: string;
  rating?: number;
}

export interface HotelSearch {
  provider: "liteapi" | "demo";
  sandbox: boolean;
  checkin: string;
  checkout: string;
  adults: number;
  offers: HotelOffer[];
}

export interface BookingResult {
  provider: "liteapi" | "demo";
  sandbox: boolean;
  status: "confirmed";
  bookingId: string;
  confirmationCode: string;
  hotelName: string;
  checkin: string;
  checkout: string;
  price: { amount: number; currency: string };
  guest: string;
}

const LITE = "https://api.liteapi.travel/v3.0";
const BOOK = "https://book.liteapi.travel/v3.0";

export function hotelMode(): { provider: "liteapi" | "demo"; sandbox: boolean } {
  const key = process.env.LITEAPI_KEY;
  if (!key) return { provider: "demo", sandbox: true };
  return { provider: "liteapi", sandbox: key.startsWith("sand_") };
}

async function lite<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "X-API-Key": process.env.LITEAPI_KEY!, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { code: number; message: string } } & T;
  if (!res.ok || json.error) throw new Error(`LiteAPI ${json.error?.code ?? res.status}: ${json.error?.message ?? res.statusText}`);
  return json;
}

export async function searchHotels(
  q: { lat: number; lon: number; checkin: string; checkout: string; adults: number; maxPrice?: number; limit: number },
  signal?: AbortSignal,
): Promise<HotelSearch> {
  const mode = hotelMode();
  if (mode.provider === "liteapi") {
    const data = await lite<{
      data?: {
        hotelId: string;
        roomTypes: { offerId: string; rates: { name: string; boardName?: string; retailRate: { total: { amount: number; currency: string }[] }; cancellationPolicies?: { refundableTag?: string } }[] }[];
      }[];
      hotels?: { id: string; name: string; main_photo?: string; address?: string; rating?: number; stars?: number; latitude?: number; longitude?: number }[];
    }>(
      `${LITE}/hotels/rates`,
      {
        latitude: q.lat,
        longitude: q.lon,
        radius: 4000,
        limit: q.limit * 3,
        occupancies: [{ adults: q.adults }],
        currency: "EUR",
        guestNationality: "DE",
        checkin: q.checkin,
        checkout: q.checkout,
        maxRatesPerHotel: 1,
        includeHotelData: true,
        timeout: 8,
      },
      signal,
    );
    const hotels = new Map((data.hotels ?? []).map((h) => [h.id, h]));
    const offers: HotelOffer[] = [];
    for (const h of data.data ?? []) {
      const rt = h.roomTypes[0];
      const rate = rt?.rates[0];
      const total = rate?.retailRate.total[0];
      const meta = hotels.get(h.hotelId);
      if (!rt || !rate || !total || !meta) continue;
      const lat = meta.latitude ?? q.lat;
      const lon = meta.longitude ?? q.lon;
      offers.push({
        offerId: rt.offerId,
        hotelName: meta.name,
        stars: meta.stars,
        address: meta.address,
        lat,
        lon,
        distanceKm: Math.round(haversineKm(q, { lat, lon }) * 10) / 10,
        roomName: rate.name,
        boardName: rate.boardName,
        refundable: rate.cancellationPolicies?.refundableTag === "RFN",
        price: { amount: Math.round(total.amount), currency: total.currency },
        imageUrl: meta.main_photo,
        rating: meta.rating,
      });
    }
    const filtered = offers.filter((o) => q.maxPrice === undefined || o.price.amount <= q.maxPrice);
    return { ...mode, checkin: q.checkin, checkout: q.checkout, adults: q.adults, offers: rank(filtered).slice(0, q.limit) };
  }
  return demoSearch(q, signal);
}

function rank(offers: HotelOffer[]): HotelOffer[] {
  return offers.sort((a, b) => score(b) - score(a));
}
function score(o: HotelOffer): number {
  return (o.rating ?? (o.stars ?? 3) * 2) * 10 - o.price.amount / 10 - o.distanceKm * 3;
}

export async function bookHotel(
  b: { offerId: string; hotelName: string; checkin: string; checkout: string; firstName: string; lastName: string; email: string; price: { amount: number; currency: string }; idempotencyKey: string },
  signal?: AbortSignal,
): Promise<BookingResult> {
  const mode = hotelMode();
  const guest = `${b.firstName} ${b.lastName}`;
  if (mode.provider === "liteapi") {
    const pre = await lite<{ data: { prebookId: string; price: number; currency: string } }>(
      `${BOOK}/rates/prebook`,
      { offerId: b.offerId, usePaymentSdk: false },
      signal,
    );
    const booked = await lite<{ data: { bookingId: string; hotelConfirmationCode?: string; price?: number; currency?: string; checkin: string; checkout: string } }>(
      `${BOOK}/rates/book`,
      {
        prebookId: pre.data.prebookId,
        clientReference: b.idempotencyKey,
        holder: { firstName: b.firstName, lastName: b.lastName, email: b.email },
        guests: [{ occupancyNumber: 1, firstName: b.firstName, lastName: b.lastName, email: b.email }],
        payment: { method: "ACC_CREDIT_CARD" },
      },
      signal,
    );
    return {
      ...mode,
      status: "confirmed",
      bookingId: booked.data.bookingId,
      confirmationCode: booked.data.hotelConfirmationCode ?? booked.data.bookingId,
      hotelName: b.hotelName,
      checkin: booked.data.checkin ?? b.checkin,
      checkout: booked.data.checkout ?? b.checkout,
      price: { amount: Math.round(booked.data.price ?? pre.data.price), currency: booked.data.currency ?? pre.data.currency },
      guest,
    };
  }
  // Demo provider: deterministic, clearly-simulated confirmation.
  const code = `DTR-${hash(b.idempotencyKey).toString(36).toUpperCase().slice(0, 6)}`;
  return {
    ...mode,
    status: "confirmed",
    bookingId: code,
    confirmationCode: code,
    hotelName: b.hotelName,
    checkin: b.checkin,
    checkout: b.checkout,
    price: b.price,
    guest,
  };
}

/** Avalanche the bits so nearby ids give unrelated prices/ratings. */
function mix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

async function demoSearch(
  q: { lat: number; lon: number; checkin: string; checkout: string; adults: number; maxPrice?: number; limit: number },
  signal?: AbortSignal,
): Promise<HotelSearch> {
  const { countryAt, lodgingMultiplier } = await import("./costs");
  let elements: { id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags: Record<string, string> }[] = [];
  // True once a source has answered, even with nothing. A source that is busy or down is not
  // the same as a town with no hotels, and the traveller is told which one it was.
  let answered = false;
  // Primary: Nominatim "hotel" search bounded to ~3.5 km around the point. It allows one request
  // a second and answers 429 past that, which happens right after a trip was geocoded: wait, retry.
  for (let attempt = 0; attempt < 3 && !answered && !signal?.aborted; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
    try {
      const dLat = 0.032;
      const dLon = 0.032 / Math.cos((q.lat * Math.PI) / 180);
      const params = new URLSearchParams({
        q: "hotel",
        format: "jsonv2",
        limit: "40",
        bounded: "1",
        viewbox: `${q.lon - dLon},${q.lat + dLat},${q.lon + dLon},${q.lat - dLat}`,
        extratags: "1",
        addressdetails: "1",
        "accept-language": "en",
      });
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: { "user-agent": "Detour-roadtrip-agent/0.1", accept: "application/json" },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const rows = (await res.json()) as {
          osm_id: number;
          lat: string;
          lon: string;
          name?: string;
          category?: string;
          type?: string;
          extratags?: Record<string, string> | null;
          address?: Record<string, string>;
        }[];
        elements = rows
          .filter((r) => r.name && r.category === "tourism" && (r.type === "hotel" || r.type === "guest_house"))
          .map((r) => ({
            id: r.osm_id,
            lat: Number(r.lat),
            lon: Number(r.lon),
            tags: {
              name: r.name!,
              ...(r.extratags ?? {}),
              ...(r.address?.road ? { "addr:street": r.address.road } : {}),
              ...(r.address?.house_number ? { "addr:housenumber": r.address.house_number } : {}),
              ...(r.address?.city ? { "addr:city": r.address.city } : r.address?.town ? { "addr:city": r.address.town } : {}),
            },
          }));
        answered = true;
      }
    } catch {
      /* try again, then fall back to Overpass */
    }
  }
  const query = `[out:json][timeout:20];nwr["tourism"="hotel"]["name"](around:3500,${q.lat},${q.lon});out center tags 60;`;
  const endpoints = elements.length ? [] : ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: "POST",
        body: new URLSearchParams({ data: query }),
        headers: { "user-agent": "Detour-roadtrip-agent/0.1" },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
      });
      if (!res.ok || !res.headers.get("content-type")?.includes("json")) continue;
      elements = ((await res.json()) as { elements: typeof elements }).elements;
      answered = true;
      break;
    } catch {
      /* try the next mirror */
    }
  }
  if (!answered) {
    throw new Error("The hotel lookup did not answer (the OpenStreetMap search is busy). No rooms were checked; try again in a moment.");
  }
  const nights = Math.max(1, Math.round((Date.parse(q.checkout) - Date.parse(q.checkin)) / 86_400_000));
  const mult = lodgingMultiplier(await countryAt(q.lon, q.lat).catch(() => undefined));
  const rooms = Math.max(1, Math.ceil(q.adults / 2));
  const offers: HotelOffer[] = elements
    .map((e) => {
      const lat = e.lat ?? e.center?.lat ?? q.lat;
      const lon = e.lon ?? e.center?.lon ?? q.lon;
      const stars = Number.parseInt(e.tags.stars ?? "", 10);
      const s = Number.isFinite(stars) ? Math.min(5, Math.max(1, stars)) : undefined;
      const h = mix(hash(`${e.id}`));
      const perNight = (45 + (s ?? 3) ** 2 * 9 + (h % 35)) * mult;
      return {
        offerId: `demo:${e.id}:${q.checkin}:${q.checkout}:${q.adults}`,
        hotelName: e.tags.name!,
        stars: s,
        address: [e.tags["addr:street"], e.tags["addr:housenumber"], e.tags["addr:city"]].filter(Boolean).join(" ") || undefined,
        lat,
        lon,
        distanceKm: Math.round(haversineKm(q, { lat, lon }) * 10) / 10,
        roomName: q.adults > 2 ? `${rooms} double rooms` : "Double room",
        boardName: h % 3 === 0 ? "Breakfast included" : "Room only",
        refundable: h % 2 === 0,
        price: { amount: Math.round(perNight * nights * rooms), currency: "EUR" },
        rating: Math.min(9.8, Math.round((6.9 + (s ?? 3) * 0.35 + ((h >>> 4) % 14) / 10) * 10) / 10),
      } satisfies HotelOffer;
    })
    .filter((o) => q.maxPrice === undefined || o.price.amount <= q.maxPrice);
  return { provider: "demo", sandbox: true, checkin: q.checkin, checkout: q.checkout, adults: q.adults, offers: rank(offers).slice(0, q.limit) };
}
