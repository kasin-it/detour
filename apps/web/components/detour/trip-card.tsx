"use client";

import {
  CalendarDays,
  Car,
  Check,
  Copy,
  ExternalLink,
  Fuel,
  Hotel,
  MapPinned,
  Route,
  Share2,
  Ticket,
  Users,
  Zap,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { BookingLink, Trip } from "../../../../agent/lib/trip";
import { formatDuration } from "../../../../agent/lib/trip";
import { TripVideoButton } from "@/components/trip-video/TripVideoDialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { encodeTrip } from "./share";
import { DAY_COLORS, KIND_EMOJI } from "./trip-map";

const TripMap = dynamic(() => import("./trip-map").then((m) => m.TripMap), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-muted" />,
});

const LINK_ICON: Record<BookingLink["kind"], typeof Hotel> = {
  lodging: Hotel,
  activity: Ticket,
  transport: Route,
  fuel: Zap,
  other: ExternalLink,
};

export function TripCard({ trip, standalone = false }: { trip: Trip; standalone?: boolean }) {
  const [focus, setFocus] = useState<string>();
  const [openDay, setOpenDay] = useState<number>(1);
  const stopsById = new Map(trip.stops.map((s) => [s.id, s]));
  const start = trip.stops[0];

  return (
    <div className="not-prose w-full overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm">
      <div className={cn("relative w-full", standalone ? "h-[52vh] min-h-80" : "h-72 sm:h-80")}>
        <TripMap className="size-full" focusStopId={focus} onSelectStop={setFocus} trip={trip} />
      </div>

      <div className="space-y-5 p-4 sm:p-5">
        <header className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs uppercase tracking-wide">
            <span>{trip.days.length} days</span>
            <span>·</span>
            <span>{trip.route.countries.join(" · ") || "Europe"}</span>
            {trip.startDate ? (
              <>
                <span>·</span>
                <span>{formatDate(trip.startDate)}</span>
              </>
            ) : null}
          </div>
          <h3 className="font-semibold text-2xl tracking-tight">{trip.title}</h3>
          <p className="text-muted-foreground text-sm">{trip.tagline}</p>
        </header>

        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat icon={Route} label="Distance" value={`${trip.route.distanceKm.toLocaleString()} km`} />
          <Stat icon={Car} label="Driving" value={formatDuration(trip.route.durationMin)} />
          <Stat icon={Users} label="Travellers" value={String(trip.travelers.length)} />
          <Stat accent icon={Fuel} label="Per person" value={`≈ €${trip.costs.perPerson.toLocaleString()}`} />
        </dl>

        <ol className="space-y-2">
          {trip.days.map((day) => {
            const open = openDay === day.day;
            const color = DAY_COLORS[(day.day - 1) % DAY_COLORS.length];
            return (
              <li className="overflow-hidden rounded-xl border" key={day.day}>
                <button
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50"
                  onClick={() => setOpenDay(open ? 0 : day.day)}
                  type="button"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full font-semibold text-sm text-white" style={{ background: color }}>
                    {day.day}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{day.title}</span>
                    <span className="block truncate text-muted-foreground text-xs">
                      {day.date ? `${formatDate(day.date)} · ` : ""}
                      {day.driveKm} km · {formatDuration(day.driveMin)}
                      {day.overnight ? ` · sleep in ${day.overnight.name}` : ""}
                    </span>
                  </span>
                  {day.weather ? (
                    <span className="shrink-0 text-right text-xs" title={day.weather.estimated ? "Typical weather for the date (no forecast yet)" : "Forecast"}>
                      <span className="block">{weatherEmoji(day.weather.code)} {day.weather.tMax}°</span>
                      <span className="block text-muted-foreground">{day.weather.estimated ? "typical" : "forecast"}</span>
                    </span>
                  ) : null}
                </button>
                {open ? (
                  <div className="space-y-3 border-t bg-muted/20 px-3 py-3">
                    <ul className="space-y-2">
                      {(day.day === 1 && start ? [start.id, ...day.stopIds] : day.stopIds).map((id) => {
                        const s = stopsById.get(id);
                        if (!s) return null;
                        return (
                          <li key={id}>
                            <button
                              className={cn(
                                "flex w-full items-start gap-3 rounded-lg p-1.5 text-left hover:bg-background",
                                focus === id && "bg-background ring-1 ring-border",
                              )}
                              onClick={() => setFocus(id)}
                              type="button"
                            >
                              {s.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img alt="" className="size-14 shrink-0 rounded-md object-cover" loading="lazy" src={s.imageUrl} />
                              ) : (
                                <span className="flex size-14 shrink-0 items-center justify-center rounded-md bg-muted text-2xl">{KIND_EMOJI[s.kind]}</span>
                              )}
                              <span className="min-w-0">
                                <span className="block font-medium text-sm">
                                  {KIND_EMOJI[s.kind]} {s.name}
                                  {s.durationMin ? <span className="font-normal text-muted-foreground"> · {formatDuration(s.durationMin)}</span> : null}
                                </span>
                                {s.description ? <span className="line-clamp-2 block text-muted-foreground text-xs">{s.description}</span> : null}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {day.links.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {day.links.map((l) => {
                          const Icon = LINK_ICON[l.kind];
                          return (
                            <a
                              className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs hover:bg-muted"
                              href={l.url}
                              key={l.url}
                              rel="noreferrer"
                              target="_blank"
                            >
                              <Icon className="size-3.5" />
                              {l.label}
                            </a>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>

        <CostTable trip={trip} />

        {trip.bookings.length ? (
          <div className="space-y-1.5">
            {trip.bookings.map((b) => (
              <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm" key={b.id}>
                <Check className="size-4 text-emerald-600" /> {b.title} · {b.reference}
              </div>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <TripVideoButton trip={trip} />
          <ShareButton trip={trip} />
          {!standalone ? (
            <Button asChild variant="ghost">
              <a href={`/t#${encodeTrip(trip)}`} rel="noreferrer" target="_blank">
                <MapPinned /> Open full page
              </a>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value, accent }: { icon: typeof Route; label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border px-3 py-2">
      <dt className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Icon className="size-3.5" /> {label}
      </dt>
      <dd className={cn("font-semibold text-lg tabular-nums", accent && "text-orange-600")}>{value}</dd>
    </div>
  );
}

function CostTable({ trip }: { trip: Trip }) {
  const c = trip.costs;
  const rows: [string, number][] = [
    [trip.vehicle.fuel === "ev" ? "Charging" : "Fuel", c.fuel],
    ["Tolls & vignettes", c.tolls],
    ["Hotels", c.lodging],
    ["Food", c.food],
    ["Tickets", c.activities],
  ];
  const max = Math.max(...rows.map((r) => r[1]), 1);
  return (
    <details className="group rounded-xl border px-3 py-2.5">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm">
        <span className="font-medium">Estimated budget</span>
        <span className="tabular-nums">
          ≈ €{c.total.toLocaleString()} total · <b>€{c.perPerson.toLocaleString()}</b> / person
        </span>
      </summary>
      <div className="mt-3 space-y-1.5">
        {rows.map(([label, v]) => (
          <div className="grid grid-cols-[8rem_1fr_4rem] items-center gap-2 text-xs" key={label}>
            <span className="text-muted-foreground">{label}</span>
            <span className="h-2 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full bg-orange-500" style={{ width: `${(v / max) * 100}%` }} />
            </span>
            <span className="text-right tabular-nums">€{v.toLocaleString()}</span>
          </div>
        ))}
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-muted-foreground text-xs">
          {c.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function ShareButton({ trip }: { trip: Trip }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      onClick={async () => {
        const url = `${window.location.origin}/t#${encodeTrip(trip)}`;
        if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) {
          await navigator.share({ title: trip.title, text: trip.tagline, url }).catch(() => undefined);
          return;
        }
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
      variant="outline"
    >
      {copied ? <Check /> : navigatorCanShare() ? <Share2 /> : <Copy />}
      {copied ? "Link copied" : "Share trip"}
    </Button>
  );
}

function navigatorCanShare() {
  return typeof navigator !== "undefined" && "share" in navigator && /Mobi|Android/i.test(navigator.userAgent);
}

function formatDate(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

export function weatherEmoji(code: number): string {
  if (code === 0) return "☀️";
  if (code <= 2) return "🌤️";
  if (code === 3) return "☁️";
  if (code <= 48) return "🌫️";
  if (code <= 67 || (code >= 80 && code <= 82)) return "🌧️";
  if (code <= 77 || code === 85 || code === 86) return "🌨️";
  return "⛈️";
}

export { CalendarDays };
