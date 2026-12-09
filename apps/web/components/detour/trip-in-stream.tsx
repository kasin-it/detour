"use client";

import type { Trip } from "../../../../agent/lib/trip";
import { useTripWorkspace } from "./send-context";
import { TripCard } from "./trip-card";
import { TripTicket } from "./trip-view";

/**
 * How a built trip shows inside the conversation. In the chat workspace the trip itself
 * lives on the map beside (or over) the chat, so the conversation only carries a ticket
 * that points at it. Without a workspace, the whole trip is shown in place.
 */
export function TripInStream({ trip, warnings }: { trip: Trip; warnings?: readonly string[] }) {
  const workspace = useTripWorkspace();
  if (!workspace) return <TripCard trip={trip} />;
  const current = workspace.trips.at(-1)?.id === trip.id;
  const shown = workspace.beside && workspace.activeId === trip.id;
  return (
    <div className="space-y-2">
      <TripTicket onOpen={() => workspace.show(trip.id)} state={shown ? "shown" : current ? "current" : "earlier"} trip={trip} />
      {warnings?.length ? (
        <ul className="max-w-md space-y-0.5 text-muted-foreground text-xs">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
