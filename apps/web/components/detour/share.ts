import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import type { Trip } from "../../../../agent/lib/trip";

/** The whole trip lives in the URL hash, so shared links need no database. */
export function encodeTrip(trip: Trip): string {
  return compressToEncodedURIComponent(JSON.stringify(trip));
}

export function decodeTrip(hash: string): Trip | null {
  try {
    const json = decompressFromEncodedURIComponent(hash.replace(/^#/, ""));
    if (!json) return null;
    const trip = JSON.parse(json) as Trip;
    return Array.isArray(trip.stops) && Array.isArray(trip.days) ? trip : null;
  } catch {
    return null;
  }
}
