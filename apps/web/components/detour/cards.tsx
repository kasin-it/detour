"use client";

import { BadgeCheck, BedDouble, ExternalLink, MapPin, Plane, Star } from "lucide-react";
import { createContext, useContext } from "react";
import type { BookingResult, HotelOffer, HotelSearch } from "../../../../agent/lib/hotels";
import type { FlightLeg, Trip } from "../../../../agent/lib/trip";
import { formatDuration } from "../../../../agent/lib/trip";
import type { Split } from "../../../../agent/tools/split_costs";
import { Button } from "@/components/ui/button";
import { TripCard } from "./trip-card";

/** Lets cards send a follow-up message (e.g. "book this hotel") into the chat. */
export const DetourSendContext = createContext<((text: string) => void) | null>(null);

/** Rich rendering for Detour's tools, keyed by tool name. Returns null for anything else. */
export function DetourToolCard({ name, output }: { name: string; output: unknown }) {
  if (output === undefined || output === null) return null;
  switch (name) {
    case "build_trip": {
      const trip = (output as { trip?: Trip }).trip;
      return trip ? (
        <div className="space-y-3">
          {trip.flights?.length ? <FlightsCard legs={trip.flights} /> : null}
          <TripCard trip={trip} />
        </div>
      ) : null;
    }
    case "search_hotels":
      return <HotelsCard search={output as HotelSearch & { place: string; bookingComUrl: string }} />;
    case "book_hotel":
      return <BookingCard booking={output as BookingResult & { place: string }} />;
    case "search_flights":
      return <FlightsCard legs={(output as { legs: FlightLeg[] }).legs} />;
    case "split_costs":
      return <SplitCard split={output as Split} />;
    default:
      return null;
  }
}

export const RICH_TOOLS = new Set(["build_trip", "search_hotels", "book_hotel", "search_flights", "split_costs"]);

function HotelsCard({ search }: { search: HotelSearch & { place: string; bookingComUrl: string } }) {
  const send = useContext(DetourSendContext);
  return (
    <div className="not-prose space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">
          <BedDouble className="mr-1 inline size-4" /> Stays in {search.place} · {search.checkin} → {search.checkout}
        </span>
        <ModeBadge provider={search.provider} sandbox={search.sandbox} />
      </div>
      {search.offers.length === 0 ? (
        <p className="text-muted-foreground text-sm">No offers found.</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {search.offers.map((o) => (
            <HotelOfferCard key={o.offerId} offer={o} onPick={send ? () => send(`Book ${o.hotelName} (offerId ${o.offerId}) for €${o.price.amount}.`) : undefined} />
          ))}
        </div>
      )}
      <a className="inline-flex items-center gap-1 text-muted-foreground text-xs hover:underline" href={search.bookingComUrl} rel="noreferrer" target="_blank">
        Compare live prices on Booking.com <ExternalLink className="size-3" />
      </a>
    </div>
  );
}

function HotelOfferCard({ offer, onPick }: { offer: HotelOffer; onPick?: () => void }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
      {offer.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" className="h-28 w-full object-cover" src={offer.imageUrl} />
      ) : (
        <div className="flex h-16 items-center justify-center bg-gradient-to-br from-orange-100 to-sky-100 text-2xl dark:from-orange-950 dark:to-sky-950">🏨</div>
      )}
      <div className="flex flex-1 flex-col gap-1 p-3">
        <div className="flex items-start justify-between gap-2">
          <span className="font-medium text-sm leading-snug">{offer.hotelName}</span>
          {offer.rating ? <span className="shrink-0 rounded-md bg-emerald-600 px-1.5 py-0.5 font-semibold text-white text-xs">{offer.rating}</span> : null}
        </div>
        <span className="text-muted-foreground text-xs">
          {offer.stars ? (
            <span className="mr-1 inline-flex items-center">
              {Array.from({ length: offer.stars }, (_, i) => (
                <Star className="size-3 fill-amber-400 text-amber-400" key={i} />
              ))}
            </span>
          ) : null}
          <MapPin className="inline size-3" /> {offer.distanceKm} km · {offer.roomName}
          {offer.boardName ? ` · ${offer.boardName}` : ""} · {offer.refundable ? "free cancellation" : "non-refundable"}
        </span>
        <div className="mt-auto flex items-center justify-between pt-2">
          <span className="font-semibold">€{offer.price.amount.toLocaleString()}</span>
          {onPick ? (
            <Button onClick={onPick} size="sm">
              Book this
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function BookingCard({ booking }: { booking: BookingResult & { place: string } }) {
  return (
    <div className="not-prose flex items-start gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
      <BadgeCheck className="mt-0.5 size-6 shrink-0 text-emerald-600" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Booked: {booking.hotelName}</span>
          <ModeBadge provider={booking.provider} sandbox={booking.sandbox} />
        </div>
        <p className="text-muted-foreground text-sm">
          {booking.place} · {booking.checkin} → {booking.checkout} · {booking.guest}
        </p>
        <p className="text-sm">
          Confirmation <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{booking.confirmationCode}</code> · €{booking.price.amount.toLocaleString()}
        </p>
      </div>
    </div>
  );
}

function FlightsCard({ legs }: { legs: FlightLeg[] }) {
  return (
    <div className="not-prose space-y-2">
      {legs.map((f) => (
        <div className="rounded-xl border bg-card p-3" key={f.id}>
          <div className="flex items-center gap-3">
            <div className="text-center">
              <div className="font-semibold text-xl tracking-tight">{f.from.iata}</div>
              <div className="max-w-24 truncate text-muted-foreground text-xs">{f.from.city}</div>
            </div>
            <div className="flex flex-1 flex-col items-center text-muted-foreground text-xs">
              <span className="capitalize">{f.direction === "oneway" ? "one way" : f.direction}{f.date ? ` · ${f.date}` : ""}</span>
              <span className="relative my-1 flex w-full items-center">
                <span className="h-px flex-1 border-t border-dashed" />
                <Plane className="mx-1 size-4 text-sky-600" />
                <span className="h-px flex-1 border-t border-dashed" />
              </span>
              <span>
                {f.distanceKm.toLocaleString()} km · ~{formatDuration(f.durationMin)}
              </span>
            </div>
            <div className="text-center">
              <div className="font-semibold text-xl tracking-tight">{f.to.iata}</div>
              <div className="max-w-24 truncate text-muted-foreground text-xs">{f.to.city}</div>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            <span className="text-sm">
              ≈ €{f.farePerPerson.low}–{f.farePerPerson.high} <span className="text-muted-foreground">/ person · {f.passengers} pax · typical fare</span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              {f.links.map((l) => (
                <a className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs hover:bg-muted" href={l.url} key={l.url} rel="noreferrer" target="_blank">
                  {l.label.split(" ")[0] === "Google" ? "Google Flights" : "Skyscanner"} <ExternalLink className="size-3" />
                </a>
              ))}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function SplitCard({ split }: { split: Split }) {
  return (
    <div className="not-prose overflow-hidden rounded-xl border bg-card text-sm">
      <table className="w-full">
        <thead className="bg-muted/50 text-muted-foreground text-xs">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Who</th>
            <th className="px-3 py-2 text-right font-medium">Share</th>
            <th className="px-3 py-2 text-right font-medium">Budget</th>
          </tr>
        </thead>
        <tbody>
          {split.people.map((p) => (
            <tr className="border-t" key={p.name}>
              <td className="px-3 py-2">{p.name}</td>
              <td className="px-3 py-2 text-right font-medium tabular-nums">€{Math.round(p.share).toLocaleString()}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${p.overBudget ? "text-destructive" : "text-muted-foreground"}`}>
                {p.budget !== undefined ? `€${p.budget.toLocaleString()}${p.overBudget ? " ⚠️" : " ✓"}` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {split.transfers.length ? (
        <div className="space-y-0.5 border-t px-3 py-2 text-xs">
          {split.transfers.map((t) => (
            <div key={`${t.from}-${t.to}`}>
              {t.from} → {t.to}: <b>€{t.amount}</b>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ModeBadge({ provider, sandbox }: { provider: "liteapi" | "demo"; sandbox: boolean }) {
  const label = provider === "demo" ? "Demo booking" : sandbox ? "LiteAPI sandbox" : "Live";
  const cls = provider === "demo" ? "bg-amber-500/15 text-amber-700 dark:text-amber-400" : sandbox ? "bg-sky-500/15 text-sky-700 dark:text-sky-400" : "bg-emerald-500/15 text-emerald-700";
  return <span className={`rounded-full px-2 py-0.5 font-medium text-xs ${cls}`}>{label}</span>;
}
