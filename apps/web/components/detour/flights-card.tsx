"use client";

import { ArrowUpRight, Plane } from "lucide-react";
import type { BookingLink, FlightLeg } from "../../../../agent/lib/trip";
import { formatDuration } from "../../../../agent/lib/trip";
import { Button } from "@/components/ui/button";

const DIRECTION: Record<FlightLeg["direction"], string> = {
  outbound: "Outbound",
  return: "Return",
  oneway: "One way",
};

/** Flight legs as boarding passes: the route in motorway blue, the fare and booking links on the stub. */
export function FlightsCard({ legs }: { legs: FlightLeg[] }) {
  if (!legs?.length) return null;
  return (
    <div className="not-prose flex flex-col gap-3">
      {legs.map((leg) => (
        <FlightTicket key={leg.id} leg={leg} />
      ))}
    </div>
  );
}

function FlightTicket({ leg }: { leg: FlightLeg }) {
  const direction = DIRECTION[leg.direction];
  const travellers = `${leg.passengers} ${leg.passengers === 1 ? "traveller" : "travellers"}`;
  return (
    <article
      aria-label={`${direction} flight, ${leg.from.city} to ${leg.to.city}`}
      className="overflow-hidden rounded-lg border bg-card text-card-foreground"
    >
      <div className="bg-motorway-soft px-4 pt-3 pb-4">
        <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
          <span className="font-semibold text-motorway">{direction}</span>
          {leg.date ? <span>{humanDate(leg.date)}</span> : null}
        </p>
        <div className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <span className="font-display font-extrabold text-4xl text-motorway leading-none" title={leg.from.name}>
            {leg.from.iata}
          </span>
          <span aria-hidden="true" className="flex items-center gap-2 text-motorway">
            <span className="h-px flex-1 bg-current opacity-40" />
            <Plane className="size-4 rotate-45" />
            <span className="h-px flex-1 bg-current opacity-40" />
          </span>
          <span className="text-right font-display font-extrabold text-4xl text-motorway leading-none" title={leg.to.name}>
            {leg.to.iata}
          </span>
          <span className="max-w-28 truncate text-sm sm:max-w-48">{leg.from.city}</span>
          <span className="flex flex-wrap justify-center gap-x-2 text-center text-muted-foreground text-xs tabular-nums">
            <span>{leg.distanceKm.toLocaleString("en-GB")} km</span>
            <span>≈ {formatDuration(leg.durationMin)}</span>
          </span>
          <span className="max-w-28 justify-self-end truncate text-right text-sm sm:max-w-48">{leg.to.city}</span>
        </div>
      </div>
      <div className="ticket-perforation" />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3">
        <p className="text-sm">
          <span className="font-display font-bold text-xl tabular-nums leading-none">
            ≈ €{leg.farePerPerson.low}–{leg.farePerPerson.high}
          </span>{" "}
          per person
          <span className="block text-muted-foreground text-xs">Typical fare, {travellers}</span>
        </p>
        {leg.links.length ? (
          <div className="flex flex-wrap gap-2">
            {leg.links.map((link) => {
              const site = siteName(link);
              return (
                <Button asChild className="text-motorway hover:text-motorway" key={link.url} size="sm" variant="outline">
                  <a
                    aria-label={`${site}: ${leg.from.iata} to ${leg.to.iata}, opens in a new tab`}
                    href={link.url}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {site}
                    <ArrowUpRight />
                  </a>
                </Button>
              );
            })}
          </div>
        ) : null}
      </div>
    </article>
  );
}

/** The booking site a link goes to, read from its host instead of its label. */
function siteName(link: BookingLink): string {
  let host: string;
  try {
    host = new URL(link.url).hostname.replace(/^www\./, "");
  } catch {
    return link.label;
  }
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return "Google Flights";
  if (/(^|\.)skyscanner\.[a-z.]+$/.test(host)) return "Skyscanner";
  return link.label || host;
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC", weekday: "short" });

/** "2026-07-03" → "Fri 3 Jul". */
function humanDate(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = Object.fromEntries(DAY.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}
