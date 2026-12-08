"use client";

import { useEffect, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { TripCard } from "@/components/detour/trip-card";
import { decodeTrip } from "@/components/detour/share";

/** Shared trip page: the whole trip is encoded in the URL hash. */
export default function SharedTripPage() {
  const [trip, setTrip] = useState<Trip | null | undefined>(undefined);
  useEffect(() => {
    const read = () => setTrip(decodeTrip(window.location.hash));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 py-6 sm:py-10">
      <a className="mb-4 inline-block font-semibold text-xl tracking-tight" href="/">
        detour<span className="text-orange-500">.</span>
      </a>
      {trip === undefined ? (
        <div className="h-96 animate-pulse rounded-2xl bg-muted" />
      ) : trip === null ? (
        <p className="text-muted-foreground">This trip link is broken or incomplete.</p>
      ) : (
        <TripCard standalone trip={trip} />
      )}
      <p className="mt-6 text-center text-muted-foreground text-sm">
        Planned with <a className="underline" href="/">Detour</a> · built on eve
      </p>
    </main>
  );
}
