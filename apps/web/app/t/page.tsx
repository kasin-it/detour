"use client";

import { useEffect, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { DetourWordmark } from "@/components/detour/brand";
import { decodeTrip } from "@/components/detour/share";
import { TripCard } from "@/components/detour/trip-card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Shared trip page: the whole trip is encoded in the URL hash, so there is nothing to fetch. */
export default function SharedTripPage() {
  // undefined: not read yet. null: the link doesn't hold a trip.
  const [trip, setTrip] = useState<Trip | null | undefined>(undefined);
  useEffect(() => {
    const read = () => setTrip(decodeTrip(window.location.hash));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (trip) document.title = `${trip.title}, a Detour road trip`;
    else if (trip === null) document.title = "Detour: this link doesn’t lead to a trip";
  }, [trip]);

  return (
    // A link with no trip in it is a dead end, laid out like the other one (not-found).
    <main className={cn("mx-auto flex min-h-dvh w-full flex-col pb-8", trip === null ? "max-w-3xl px-5 sm:px-8" : "max-w-[84rem] px-3 sm:px-6")}>
      {/* Beside a trip the header stays put on wide screens, and the map fills the screen under it (see TripView "page"). */}
      <header
        className={cn(
          "flex items-center justify-between gap-4",
          trip === null ? "py-4 sm:py-6" : "h-16 lg:sticky lg:top-0 lg:z-20 lg:bg-background",
        )}
      >
        <a aria-label="Detour, home" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/">
          <DetourWordmark />
        </a>
        {trip ? (
          <Button asChild size="sm" variant="outline">
            <a href="/">Plan your own trip</a>
          </Button>
        ) : null}
      </header>

      {trip === undefined ? (
        // The page's own shape while the link is read: a map beside a column of days.
        <div aria-busy="true" aria-label="Opening the trip" className="grid flex-1 overflow-hidden rounded-lg border bg-card lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="h-[46vh] min-h-72 bg-muted lg:h-auto" />
          <div className="space-y-4 p-6 lg:p-8">
            <div className="h-9 w-2/3 rounded-md bg-muted" />
            <div className="h-4 w-1/2 rounded-md bg-muted" />
            <div className="h-20 rounded-md bg-muted" />
          </div>
        </div>
      ) : trip === null ? (
        <div className="flex flex-1 flex-col justify-center pb-[12vh]">
          <h1 className="text-balance font-display font-extrabold text-6xl leading-[0.88] tracking-tight sm:text-7xl">
            This link doesn’t lead to a trip.
          </h1>
          <p className="mt-4 max-w-md text-muted-foreground">
            A shared trip travels inside its link, so a link that was cut short in a message arrives with part of the route missing. Ask for it again, copied whole, or start a route of your own.
          </p>
          <div className="mt-6">
            <Button asChild variant="sign">
              <a href="/">Plan a trip</a>
            </Button>
          </div>
        </div>
      ) : (
        <TripCard standalone trip={trip} />
      )}

      {trip ? (
        <p className="mt-6 text-center text-muted-foreground text-xs">
          Routes by OSRM on OpenStreetMap data, photos and notes from Wikipedia, weather by Open-Meteo. Costs are estimates.
        </p>
      ) : null}
    </main>
  );
}
