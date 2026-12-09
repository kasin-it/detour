"use client";

import type { Trip } from "../../../../agent/lib/trip";
import { TripView } from "./trip-view";

/**
 * A trip on its own, outside a conversation: the shared-trip page, or anywhere a chat
 * workspace isn't there to hold the map.
 */
export function TripCard({ trip, standalone = false }: { trip: Trip; standalone?: boolean }) {
  if (standalone) return <TripView layout="page" trip={trip} />;
  return (
    <div className="h-[44rem] max-h-[85dvh] w-full overflow-hidden rounded-lg border">
      <TripView layout="sheet" trip={trip} />
    </div>
  );
}
