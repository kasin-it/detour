"use client";

import {
  ArrowUpRight,
  BedDouble,
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Copy,
  Flag,
  House,
  Info,
  type LucideIcon,
  MapPinned,
  Maximize2,
  Share2,
  Sun,
  Users,
  Utensils,
  X,
  Zap,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useContext, useEffect, useRef, useState } from "react";
import type { BookingLink, Stop, Trip, TripDay } from "../../../../agent/lib/trip";
import { formatDuration, placeLabel } from "../../../../agent/lib/trip";
import { TripVideoButton } from "@/components/trip-video/TripVideoDialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FlightsCard } from "./flights-card";
import { RouteSketch, useElementSize } from "./route-sketch";
import { DetourSendContext } from "./send-context";
import { encodeTrip } from "./share";

const TripMap = dynamic(() => import("./trip-map").then((m) => m.TripMap), {
  ssr: false,
  // The map's own first frame is this same sketch, so loading the code is invisible.
  loading: () => <div className="size-full bg-muted" />,
});

export type TripLayout = "pane" | "sheet" | "page";

/**
 * A whole trip: the map with the route, then the days as a strip of stops, the way back,
 * what it costs and what to do with it. "pane" and "sheet" fill their container and scroll
 * inside it; "page" is a document that scrolls with the window, map beside the days on wide screens.
 */
export function TripView({
  trip,
  layout,
  warnings,
  version,
  onClose,
}: {
  trip: Trip;
  layout: TripLayout;
  /** What the planner had to move or drop while building this plan. */
  warnings?: readonly string[];
  /** Position among the plans built in this conversation, with a way to step between them. */
  version?: { index: number; count: number; onStep: (delta: -1 | 1) => void };
  onClose?: () => void;
}) {
  const [day, setDay] = useState(0);
  const [focus, setFocus] = useState<string>();
  const details = useRef<HTMLDivElement>(null);
  // A new plan starts from the whole route.
  useEffect(() => {
    setDay(0);
    setFocus(undefined);
    details.current?.scrollTo({ top: 0 });
  }, [trip.id]);

  const pickStop = (id: string) => {
    setFocus(id);
    // With one day brought forward, a stop from another day brings its own day with it:
    // otherwise the map would go to a pin on a dimmed stretch of road.
    const stopDay = trip.stops.find((s) => s.id === id)?.day;
    if (stopDay !== undefined) setDay((current) => (current !== 0 && current !== stopDay ? stopDay : current));
    // A stop picked on the map shows itself in the list.
    const row = details.current?.querySelector<HTMLElement>(`[data-stop="${CSS.escape(id)}"]`);
    row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const pickDay = (next: number) => {
    setFocus(undefined);
    setDay((current) => (current === next ? 0 : next));
  };

  const page = layout === "page";
  // Beside the chat the trip measures its own box: wide enough, and the days sit next to a
  // full-height map; otherwise the map sits over them. The order in the document follows what is
  // on screen (chat, days, map), so the keyboard walks the page the way the eye does.
  const [frame, frameSize] = useElementSize<HTMLDivElement>();
  const sideBySide = layout === "pane" && (frameSize?.width ?? 0) >= 896;
  const map = (
    <div
      key="map"
      className={cn(
        "relative",
        page
          ? // On a wide page the map stays in view under the page's 4rem header while the days scroll past it.
            "h-[46vh] min-h-72 lg:sticky lg:top-16 lg:h-[calc(100dvh-4rem)]"
          : layout === "sheet"
            ? "h-[38vh] min-h-60 shrink-0"
            : sideBySide
              ? "h-full min-h-0 min-w-0 flex-1"
              : "h-[46%] min-h-64 shrink-0",
      )}
    >
      <TripMap
        // The page's sheet can't clip its sticky map, so the map rounds its own outer corners there.
        className={cn("size-full", page && "lg:rounded-l-[7px]")}
        day={day}
        embedded={layout !== "pane"}
        focusStopId={focus}
        onSelectStop={pickStop}
        trip={trip}
      />
      <DaySwitch day={day} days={trip.days} onPick={pickDay} wayBackFrom={trip.wayBack?.mode === "different" ? trip.wayBack.fromDay : undefined} />
      {version || onClose ? (
        <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
          {onClose ? (
            <button
              aria-label="Close the trip"
              className="flex size-8 items-center justify-center rounded-md border bg-card text-card-foreground shadow-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onClose}
              type="button"
            >
              <X className="size-4" />
            </button>
          ) : null}
          {version && version.count > 1 ? <VersionStepper {...version} /> : null}
        </div>
      ) : null}
    </div>
  );

  const body = (
    <div className={cn("space-y-7 px-4 pt-5 pb-8 sm:px-6", page && "lg:px-8 lg:pt-8")}>
      <TripHeader page={page} trip={trip} />
      {warnings?.length ? <Warnings warnings={warnings} /> : null}
      <Figures trip={trip} />
      {trip.flights?.length ? <FlightsCard legs={trip.flights} /> : null}
      <Days day={day} focus={focus} onPickDay={pickDay} onPickStop={pickStop} trip={trip} />
      <Budget trip={trip} />
      <Actions standalone={page} trip={trip} />
    </div>
  );

  if (page) {
    return (
      <div className="not-prose w-full overflow-hidden rounded-lg border bg-card text-card-foreground lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:overflow-visible">
        {map}
        <div className="@container/details" ref={details}>
          {body}
        </div>
      </div>
    );
  }
  const days = (
    <div
      className={cn(
        "@container/details min-h-0 overflow-y-auto",
        sideBySide ? "w-[29rem] flex-none border-r" : "flex-1 border-t",
      )}
      key="details"
      ref={details}
    >
      {body}
    </div>
  );
  return (
    <div className="size-full min-h-0" ref={frame}>
      <section
        aria-label={trip.title}
        className={cn("not-prose flex h-full min-h-0 bg-card text-card-foreground", sideBySide ? "flex-row" : "flex-col")}
      >
        {/* Keyed, so switching between the two arrangements moves the map instead of rebuilding it. */}
        {sideBySide ? [days, map] : [map, days]}
      </section>
    </div>
  );
}

/** The day picker laid over the map: the whole trip, or one day brought forward. */
function DaySwitch({
  day,
  days,
  onPick,
  wayBackFrom,
}: {
  day: number;
  days: readonly TripDay[];
  onPick: (day: number) => void;
  wayBackFrom?: number;
}) {
  // A long trip has more days than the map is wide: the numbers scroll, and an arrow at the
  // edge says there are more that way.
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const read = () => {
      const before = el.scrollLeft > 1;
      const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((prev) => (prev.before === before && prev.after === after ? prev : { before, after }));
    };
    read();
    el.addEventListener("scroll", read, { passive: true });
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", read);
      observer.disconnect();
    };
  }, [days.length]);
  // Keep the day in focus in view. Set the offset by hand: scrollIntoView would also move the page.
  useEffect(() => {
    const el = scroller.current;
    const pressed = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && pressed) el.scrollTo({ left: pressed.offsetLeft - (el.clientWidth - pressed.offsetWidth) / 2 });
  }, [day]);

  if (days.length < 2) return null;
  const page = (direction: -1 | 1) => {
    const el = scroller.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.75 });
  };
  const item = "flex h-8 min-w-8 shrink-0 items-center justify-center px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  const edge = "absolute inset-y-0 z-10 flex w-6 items-center justify-center bg-card text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  return (
    <div
      aria-label="Show on the map"
      className="absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-4.5rem)] overflow-hidden rounded-md border bg-card text-card-foreground shadow-sm"
      role="group"
    >
      <button
        aria-pressed={day === 0}
        className={cn(item, day === 0 ? "bg-primary font-semibold text-primary-foreground" : "hover:bg-muted")}
        onClick={() => onPick(0)}
        type="button"
      >
        Whole trip
      </button>
      <div className="relative flex min-w-0 border-l">
        {more.before ? (
          <button aria-label="Earlier days" className={cn(edge, "left-0 border-r")} onClick={() => page(-1)} type="button">
            <ChevronLeft className="size-4" />
          </button>
        ) : null}
        <div className="flex min-w-0 overflow-x-auto motion-safe:scroll-smooth [scrollbar-width:none]" ref={scroller}>
          {days.map((d) => {
            const back = wayBackFrom !== undefined && d.day >= wayBackFrom;
            return (
              <button
                aria-label={`Day ${d.day}: ${d.title}`}
                aria-pressed={day === d.day}
                className={cn(
                  item,
                  "border-l font-display font-bold text-base tabular-nums first:border-l-0",
                  day === d.day ? (back ? "bg-scenic-road text-sign-foreground" : "bg-sign text-sign-foreground") : "hover:bg-muted",
                )}
                key={d.day}
                onClick={() => onPick(d.day)}
                title={`Day ${d.day}: ${d.title}`}
                type="button"
              >
                {d.day}
              </button>
            );
          })}
        </div>
        {more.after ? (
          <button aria-label="Later days" className={cn(edge, "right-0 border-l")} onClick={() => page(1)} type="button">
            <ChevronRight className="size-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function VersionStepper({ index, count, onStep }: { index: number; count: number; onStep: (delta: -1 | 1) => void }) {
  const button = "flex size-8 items-center justify-center outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-35";
  return (
    <div className="flex items-center overflow-hidden rounded-md border bg-card text-card-foreground text-sm shadow-sm">
      <button aria-label="Earlier plan" className={button} disabled={index === 0} onClick={() => onStep(-1)} type="button">
        <ChevronLeft className="size-4" />
      </button>
      <span className="px-1.5 tabular-nums">
        {index === count - 1 ? "Current plan" : `Plan ${index + 1} of ${count}`}
      </span>
      <button aria-label="Later plan" className={button} disabled={index === count - 1} onClick={() => onStep(1)} type="button">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

function TripHeader({ trip, page }: { trip: Trip; /** On its own page the trip's name is the page's heading. */ page: boolean }) {
  const names = trip.travelers.map((t) => t.name).filter((n) => !/^traveler \d+$/i.test(n));
  const who = names.length === trip.travelers.length && names.length > 0 ? listOf(names) : `${trip.travelers.length} ${trip.travelers.length === 1 ? "traveller" : "travellers"}`;
  const first = trip.days[0]?.date;
  const last = trip.days.at(-1)?.date;
  const where = trip.route.countries.length ? listOf(trip.route.countries) : undefined;
  const Title = page ? "h1" : "h2";
  return (
    <header>
      <Title className="text-balance font-display font-extrabold text-4xl leading-[0.95] tracking-tight">{trip.title}</Title>
      {trip.tagline ? <p className="mt-2 max-w-prose text-muted-foreground text-sm">{trip.tagline}</p> : null}
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {first ? (
          <Fact icon={CalendarDays}>{last && last !== first ? dateRange(first, last) : formatDate(first)}</Fact>
        ) : null}
        {where ? <Fact icon={MapPinned}>{where}</Fact> : null}
        <Fact icon={Users}>{who}</Fact>
      </ul>
    </header>
  );
}

function Fact({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
      {children}
    </li>
  );
}

function Warnings({ warnings }: { warnings: readonly string[] }) {
  return (
    <div className="flex gap-2.5 rounded-md bg-muted px-3 py-2.5 text-sm">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <ul className="space-y-1">
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

/** The four numbers a trip is judged by, set like distances on a sign. */
function Figures({ trip }: { trip: Trip }) {
  const nights = trip.days.filter((d) => d.overnight).length;
  const people = trip.travelers.length;
  const figures: { value: string; label: string }[] = [
    { value: `${trip.route.distanceKm.toLocaleString("en-GB")} km`, label: "on the road" },
    { value: clock(trip.route.durationMin), label: "at the wheel" },
    { value: `${trip.days.length} ${trip.days.length === 1 ? "day" : "days"}`, label: nights ? `${nights} ${nights === 1 ? "night" : "nights"}` : "no overnight" },
    { value: `≈ ${euro(trip.costs.perPerson)}`, label: people > 1 ? "each, all in" : "all in" },
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y py-4 @xl/details:grid-cols-4">
      {figures.map((f) => (
        <div className="flex flex-col-reverse" key={f.label}>
          <dt className="text-muted-foreground text-xs">{f.label}</dt>
          <dd className="font-display font-bold text-3xl leading-none">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const KIND_ICON: Record<Stop["kind"], LucideIcon> = {
  start: House,
  sight: Camera,
  food: Utensils,
  charge: Zap,
  overnight: BedDouble,
  end: Flag,
};

function Days({
  trip,
  day,
  focus,
  onPickDay,
  onPickStop,
}: {
  trip: Trip;
  day: number;
  focus?: string;
  onPickDay: (day: number) => void;
  onPickStop: (id: string) => void;
}) {
  const send = useContext(DetourSendContext);
  const byId = new Map(trip.stops.map((s) => [s.id, s]));
  const start = trip.stops.find((s) => s.kind === "start");
  const back = trip.wayBack;
  return (
    <ol className="space-y-6">
      {trip.days.map((d) => {
        // Green marks a different road home; a drive back along the way out stays the route's yellow.
        const homeward = back?.mode === "different" && d.day >= back.fromDay;
        const stops = d.stopIds.map((id) => byId.get(id)).filter((s): s is Stop => s !== undefined);
        const from = d.day === 1 ? start : trip.days[d.day - 2]?.overnight;
        return (
          <li key={d.day}>
            {back && d.day === back.fromDay ? <WayBackNote trip={trip} /> : null}
            <DayHeader active={day === d.day} day={d} homeward={homeward} onPick={() => onPickDay(d.day)} />
            <ol className="mt-1">
              {from ? <Origin name={placeLabel(from.name).name} homeward={homeward} first={d.day === 1} /> : null}
              {stops.map((s, i) => (
                <StopRow
                  finishWord={back ? "Home again in" : "Finish in"}
                  date={d.date}
                  homeward={homeward}
                  key={s.id}
                  last={i === stops.length - 1}
                  onPick={() => onPickStop(s.id)}
                  onRoom={
                    send && s.kind === "overnight"
                      ? () => send(`Find a room in ${placeLabel(s.name).name}${d.date ? ` for the night of ${formatDate(d.date)}` : ""}.`)
                      : undefined
                  }
                  selected={focus === s.id}
                  stop={s}
                />
              ))}
            </ol>
            <DayLinks links={d.links} />
          </li>
        );
      })}
      {trip.driveHome ? (
        <li>
          <DriveHomeNote trip={trip} />
        </li>
      ) : null}
    </ol>
  );
}

function DayHeader({ day, active, homeward, onPick }: { day: TripDay; active: boolean; homeward: boolean; onPick: () => void }) {
  return (
    <button
      aria-pressed={active}
      className="group flex w-full items-start gap-3 rounded-md py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onPick}
      title={active ? "Show the whole trip on the map" : `Show day ${day.day} on the map`}
      type="button"
    >
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-md font-display font-extrabold text-xl tabular-nums leading-none",
          active ? (homeward ? "bg-scenic-road text-sign-foreground" : "bg-sign text-sign-foreground") : "bg-primary text-primary-foreground",
        )}
      >
        {day.day}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display font-bold text-xl leading-tight group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
          {day.title}
        </span>
        <span className="block text-muted-foreground text-xs tabular-nums">
          {[day.date ? formatDate(day.date) : undefined, `${day.driveKm} km`, `${clock(day.driveMin)} at the wheel`].filter(Boolean).join(", ")}
        </span>
      </span>
      {day.weather ? <WeatherNote weather={day.weather} /> : null}
    </button>
  );
}

function WeatherNote({ weather }: { weather: NonNullable<TripDay["weather"]> }) {
  const Icon = weatherIcon(weather.code);
  return (
    <span
      className="shrink-0 text-right text-xs"
      title={`${weather.summary}. ${weather.estimated ? "Typical for the date, too far ahead for a forecast." : "Forecast."}`}
    >
      <span className="flex items-center justify-end gap-1 font-medium text-sm tabular-nums">
        <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
        {weather.tMax}°<span className="font-normal text-muted-foreground">{weather.tMin}°</span>
      </span>
      <span className="text-muted-foreground">{weather.estimated ? "typical" : "forecast"}</span>
    </span>
  );
}

/**
 * How far down a row its place name sits, so the node on the road lands beside the name:
 * under the line that gives the drive there, or at the top of a row that has none.
 */
const NODE_AT = { name: 20, afterDrive: 35, top: 17 } as const;

/** The strip's left edge: a length of road with a node on it. */
function Road({
  homeward,
  node,
  at = "name",
  first,
  last,
}: {
  homeward: boolean;
  node: "dot" | "plate";
  /** Where the place name is in the row this road runs beside. */
  at?: keyof typeof NODE_AT;
  first?: boolean;
  last?: boolean;
}) {
  const y = NODE_AT[at];
  return (
    <span aria-hidden="true" className="relative w-9 shrink-0 self-stretch">
      <span
        className={cn("absolute left-1/2 w-[5px] -translate-x-1/2 border-road border-x", homeward ? "bg-scenic-road" : "bg-sign", !last && "bottom-0")}
        style={{ top: first ? y : 0, height: last ? y : undefined }}
      />
      <span
        className={cn(
          "absolute left-1/2 -translate-x-1/2 -translate-y-1/2",
          // A stop is the same light dot here as on the map, in both themes.
          node === "dot"
            ? "size-3.5 rounded-full border-[2.5px] border-foreground bg-card dark:border-card dark:bg-foreground"
            : "size-4 rounded-[4px] border-2 border-card bg-primary",
        )}
        style={{ top: y }}
      />
    </span>
  );
}

function Origin({ name, homeward, first }: { name: string; homeward: boolean; first: boolean }) {
  return (
    <li className="flex">
      <Road first homeward={homeward} node="plate" />
      <span className="flex min-h-10 items-center text-sm">
        <span className="text-muted-foreground">{first ? "Set off from" : "Leave"}&nbsp;</span>
        <span className="font-medium">{name}</span>
      </span>
    </li>
  );
}

function StopRow({
  stop,
  date,
  homeward,
  selected,
  last,
  onPick,
  onRoom,
  finishWord = "Finish in",
}: {
  stop: Stop;
  date?: string;
  homeward: boolean;
  selected: boolean;
  last: boolean;
  onPick: () => void;
  onRoom?: () => void;
  /** How the last stop of the trip is introduced: "Finish in", or "Home again in" on a round trip. */
  finishWord?: string;
}) {
  const { name, locality } = placeLabel(stop.name);
  const Icon = KIND_ICON[stop.kind];
  const night = stop.kind === "overnight";
  const home = stop.kind === "end";
  if (home) {
    // Where the trip ends needs no photo and no blurb: one line, like the line it set off with.
    return (
      <li className="flex" data-stop={stop.id}>
        <Road at={stop.driveMin !== undefined && stop.driveKm ? "afterDrive" : "top"} homeward={homeward} last node="plate" />
        <div className="min-w-0 flex-1">
          {stop.driveMin !== undefined && stop.driveKm ? (
            <p className="-mt-1 pb-1 text-muted-foreground text-xs tabular-nums">
              {clock(stop.driveMin)}, {stop.driveKm} km
            </p>
          ) : null}
          <button
            className={cn(
              "flex min-h-8 items-center rounded-md px-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
              selected && "bg-sign-soft",
            )}
            onClick={onPick}
            title="Show on the map"
            type="button"
          >
            <span className="text-muted-foreground">{finishWord}&nbsp;</span>
            <span className="font-medium">{name}</span>
          </button>
        </div>
      </li>
    );
  }
  const drive = stop.driveMin !== undefined && stop.driveKm !== undefined && stop.driveKm > 0 ? `${clock(stop.driveMin)}, ${stop.driveKm} km` : undefined;
  return (
    <li className="flex" data-stop={stop.id}>
      <Road at={drive ? "afterDrive" : "top"} homeward={homeward} last={last} node={night ? "plate" : "dot"} />
      <div className="min-w-0 flex-1 pb-1">
        {drive ? <p className="-mt-1 pb-1 text-muted-foreground text-xs tabular-nums">{drive}</p> : null}
        <div className={cn("flex items-start gap-3 rounded-md", selected && "bg-sign-soft")}>
          <button
            className="flex min-w-0 flex-1 items-start gap-3 rounded-md p-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onPick}
            title="Show on the map"
            type="button"
          >
            {stop.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img alt="" className="size-14 shrink-0 rounded-[5px] bg-muted object-cover" loading="lazy" src={stop.imageUrl} />
            ) : (
              <span className="flex size-14 shrink-0 items-center justify-center rounded-[5px] bg-muted text-muted-foreground">
                <Icon className="size-5" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-sm leading-snug">
                {night ? <span className="font-normal text-muted-foreground">Night in </span> : null}
                {name}
              </span>
              <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
                {!night ? (
                  <span className="inline-flex items-center gap-1">
                    <Icon aria-hidden="true" className="size-3.5" />
                    {stop.kind === "food" ? "Food" : stop.kind === "charge" ? "Charging" : "Stop"}
                  </span>
                ) : null}
                {locality ? <span>{locality}</span> : null}
                {stop.durationMin ? <span>allow {formatDuration(stop.durationMin)}</span> : null}
              </span>
              {stop.description ? <span className="mt-0.5 line-clamp-2 text-xs leading-snug">{stop.description}</span> : null}
            </span>
          </button>
        </div>
        {onRoom ? (
          <div className="mt-1 pl-1.5">
            <Button onClick={onRoom} size="sm" variant="outline">
              <BedDouble /> Find a room{date ? ` for ${formatDate(date)}` : ""}
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

const TICKETS = /^tickets for /i;

function DayLinks({ links: all }: { links: readonly BookingLink[] }) {
  // Flights have their own tickets above, with these same links on them.
  const links = all.filter((l) => !/google\.com\/travel\/flights|skyscanner\./.test(l.url));
  if (!links.length) return null;
  // A day can have a ticket link per stop: say "Tickets for" once and list the places after it.
  const tickets = links.filter((l) => l.kind === "activity" && TICKETS.test(l.label));
  const rest = links.filter((l) => !tickets.includes(l));
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-9 text-sm">
      {rest.map((l) => (
        <li key={l.url}>
          <OutLink href={l.url}>{l.label}</OutLink>
        </li>
      ))}
      {tickets.length ? (
        <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-muted-foreground">Tickets for</span>
          {tickets.map((l) => (
            <OutLink href={l.url} key={l.url} label={`${l.label}, opens in a new tab`}>
              {l.label.replace(TICKETS, "")}
            </OutLink>
          ))}
        </li>
      ) : null}
    </ul>
  );
}

/** A link that leaves Detour, in motorway blue. */
function OutLink({ href, label, children }: { href: string; label?: string; children: React.ReactNode }) {
  return (
    <a
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-sm text-motorway underline decoration-motorway/40 underline-offset-[3px] outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring"
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      {children}
      <ArrowUpRight aria-hidden="true" className="size-3.5" />
    </a>
  );
}

/** On a round trip: how the road home compares with the way out, and the switch between the two. */
function WayBackNote({ trip }: { trip: Trip }) {
  const send = useContext(DetourSendContext);
  const back = trip.wayBack!;
  const different = back.mode === "different";
  const extra = back.fastest ? back.durationMin - back.fastest.durationMin : undefined;
  // On a loop the quickest road home is often a new road already: then there is nothing quicker
  // to switch to, and the offer becomes the opposite one.
  const alreadyQuickest = different && extra !== undefined && extra <= 5;
  const fresh = 100 - back.repeatPct;
  const title = !different
    ? "The way back is the road you came on"
    : alreadyQuickest
      ? "The way back is the quickest road, and a new one"
      : "The way back is a different road";
  const offer = !different
    ? { label: "Find a different road home", message: "Plan a different road home, so we see something new on the way back." }
    : alreadyQuickest
      ? { label: "Add a stop or two on the way home", message: "Plan the way back with a stop or two we haven’t seen, even if it takes longer." }
      : { label: "Take the quickest road home instead", message: "Take the quickest road home instead of the different way back." };
  return (
    <div className={cn("mb-4 rounded-lg px-4 py-3.5", different ? "bg-scenic-soft" : "bg-muted")}>
      <p className={cn("font-display font-bold text-xl leading-tight", different && "text-scenic")}>{title}</p>
      <p className="mt-1 text-sm">
        {different ? (
          <>
            {back.distanceKm} km and {clock(back.durationMin)} home, {fresh}% of it on roads the way out didn’t use.
            {extra !== undefined && extra > 5 ? ` The quickest road would save ${formatDuration(extra)}.` : ""}
          </>
        ) : (
          <>
            {back.distanceKm} km and {clock(back.durationMin)} home, retracing {back.repeatPct}% of the way out. Another road would show you something new.
          </>
        )}
      </p>
      {send ? (
        <div className="mt-3">
          <Button onClick={() => send(offer.message)} size="sm" variant="outline">
            {offer.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** A one-way drive: how far home is, and the offer to plan it. */
function DriveHomeNote({ trip }: { trip: Trip }) {
  const send = useContext(DetourSendContext);
  const home = trip.driveHome!;
  const start = trip.stops.find((s) => s.kind === "start");
  const end = trip.stops.at(-1);
  return (
    <div className="rounded-lg bg-muted px-4 py-3.5">
      <p className="font-display font-bold text-xl leading-tight">
        This plan ends in {end ? placeLabel(end.name).name : "another town"}
      </p>
      <p className="mt-1 text-sm">
        {start ? `${placeLabel(start.name).name} is` : "Home is"} {home.distanceKm} km away, about {clock(home.durationMin)} at the wheel by the quickest road.
      </p>
      {send ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => send("Add the drive home on a different road, with a stop or two we haven’t seen.")} size="sm" variant="outline">
            Add a different road home
          </Button>
          <Button onClick={() => send("Add the quickest drive home.")} size="sm" variant="outline">
            Add the quickest way home
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** One bar for the whole budget, cut by what the money goes on. */
function Budget({ trip }: { trip: Trip }) {
  const c = trip.costs;
  const parts = (
    [
      ["Flights", c.flights ?? 0],
      [trip.vehicle.fuel === "ev" ? "Charging" : "Fuel", c.fuel],
      ["Tolls and vignettes", c.tolls],
      ["Rooms", c.lodging],
      ["Food", c.food],
      ["Tickets", c.activities],
    ] as [string, number][]
  ).filter(([, v]) => v > 0);
  const total = parts.reduce((sum, [, v]) => sum + v, 0) || 1;
  // One hue, stepped: the split reads without turning the budget into a rainbow.
  const tones = ["bg-foreground", "bg-foreground/75", "bg-foreground/55", "bg-foreground/40", "bg-foreground/25", "bg-foreground/15"];
  const budgets = trip.travelers.filter((t) => t.budgetEur !== undefined);
  return (
    <section aria-label="Budget">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-display font-bold text-2xl leading-tight">What it costs</h3>
        <p className="text-sm tabular-nums">
          ≈ {euro(c.total)} in all{trip.travelers.length > 1 ? `, ≈ ${euro(c.perPerson)} each` : ""}
        </p>
      </div>
      <div aria-hidden="true" className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-[3px]">
        {parts.map(([label, v], i) => (
          <span className={tones[i % tones.length]} key={label} style={{ width: `${(v / total) * 100}%` }} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 text-sm">
        {parts.map(([label, v], i) => (
          <div className="col-span-3 grid grid-cols-subgrid items-center" key={label}>
            <span aria-hidden="true" className={cn("size-2.5 rounded-[2px]", tones[i % tones.length])} />
            <dt>{label}</dt>
            <dd className="text-right tabular-nums">{euro(v)}</dd>
          </div>
        ))}
      </dl>
      {budgets.length ? (
        <ul className="mt-3 space-y-0.5 border-t pt-3 text-sm">
          {budgets.map((t) => {
            const over = c.perPerson - (t.budgetEur ?? 0);
            return (
              <li className="flex flex-wrap justify-between gap-x-4" key={t.name}>
                <span>
                  {t.name}, {euro(t.budgetEur ?? 0)} budget
                </span>
                <span className={cn("tabular-nums", over > 0 ? "font-medium text-stop" : "text-scenic")}>
                  {over > 0 ? `${euro(over)} over` : over === 0 ? "exactly on it" : `${euro(-over)} to spare`}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <ul className="mt-3 space-y-0.5 text-muted-foreground text-xs">
        {c.notes.map((n) => (
          <li key={n}>{countNoun(n)}</li>
        ))}
        <li>Estimates from 2026 averages, not quotes.</li>
      </ul>
    </section>
  );
}

function Actions({ trip, standalone }: { trip: Trip; standalone: boolean }) {
  return (
    <div className="flex flex-wrap gap-2 border-t pt-5">
      <TripVideoButton trip={trip} />
      <ShareButton trip={trip} />
      {standalone ? null : (
        <Button asChild variant="ghost">
          <a aria-label="Full page, opens in a new tab" href={`/t#${encodeTrip(trip)}`} rel="noreferrer" target="_blank">
            <Maximize2 /> Full page
          </a>
        </Button>
      )}
    </div>
  );
}

function ShareButton({ trip }: { trip: Trip }) {
  const [copied, setCopied] = useState(false);
  const [mobile, setMobile] = useState(false);
  useEffect(() => setMobile("share" in navigator && /Mobi|Android/i.test(navigator.userAgent)), []);
  return (
    <Button
      onClick={async () => {
        const url = `${window.location.origin}/t#${encodeTrip(trip)}`;
        if (mobile) {
          await navigator.share({ title: trip.title, text: trip.tagline, url }).catch(() => undefined);
          return;
        }
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
      variant="outline"
    >
      {copied ? <Check /> : mobile ? <Share2 /> : <Copy />}
      {copied ? "Link copied" : mobile ? "Share the trip" : "Copy link"}
    </Button>
  );
}

/** A trip as it shows in the conversation: its route at thumbnail size and its three numbers. */
export function TripTicket({
  trip,
  state,
  onOpen,
}: {
  trip: Trip;
  /** "shown": this plan is on the map now. "current": the newest plan. "earlier": replaced by a later one. */
  state: "shown" | "current" | "earlier";
  onOpen?: () => void;
}) {
  const facts = [
    `${trip.days.length} ${trip.days.length === 1 ? "day" : "days"}`,
    `${trip.route.distanceKm.toLocaleString("en-GB")} km`,
    `≈ ${euro(trip.costs.perPerson)}${trip.travelers.length > 1 ? " each" : ""}`,
  ];
  return (
    <button
      className={cn(
        "not-prose group flex w-full max-w-md items-stretch gap-3 overflow-hidden rounded-lg border bg-card p-2 text-left text-card-foreground outline-none hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring",
      )}
      onClick={onOpen}
      type="button"
    >
      {/* A plan that was replaced steps back: its picture fades and its name goes quiet, the words stay readable. */}
      <RouteSketch className={cn("size-20 shrink-0 rounded-[5px]", state === "earlier" && "opacity-55")} labels={false} trip={trip} />
      <span className="flex min-w-0 flex-1 flex-col justify-center py-0.5">
        <span className={cn("line-clamp-2 font-display font-bold text-xl leading-[1.05]", state === "earlier" && "text-muted-foreground")}>{trip.title}</span>
        <span className="mt-1 text-muted-foreground text-xs tabular-nums">{facts.join(", ")}</span>
        <span className="mt-1.5 flex items-center gap-1.5 text-xs">
          {state === "shown" ? (
            <>
              <span aria-hidden="true" className="size-2 rounded-full border border-road bg-sign" /> On the map
            </>
          ) : (
            <span className="font-medium underline decoration-foreground/30 underline-offset-[3px] group-hover:decoration-current">
              {state === "earlier" ? "Earlier plan, show it on the map" : "Show on the map"}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

/** A trip that is still being routed: the ticket's shape, with the road being drawn. */
export function TripTicketPending({ title }: { title?: string }) {
  return (
    <div
      aria-live="polite"
      className="not-prose flex w-full max-w-md items-stretch gap-3 overflow-hidden rounded-lg border border-dashed bg-card p-2 text-card-foreground"
    >
      <div
        aria-hidden="true"
        className="size-20 shrink-0 overflow-hidden rounded-[5px] bg-muted"
        style={{
          backgroundImage:
            "linear-gradient(to right, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}
      >
        <svg className="size-full" viewBox="0 0 80 80">
          <path className="detour-drawing" d="M14 66c10-4 6-18 16-22s14 6 22-4 4-18 14-26" fill="none" pathLength={100} stroke="var(--road)" strokeLinecap="round" strokeWidth={6} />
          <path className="detour-drawing" d="M14 66c10-4 6-18 16-22s14 6 22-4 4-18 14-26" fill="none" pathLength={100} stroke="var(--sign)" strokeLinecap="round" strokeWidth={3} />
        </svg>
      </div>
      <span className="flex min-w-0 flex-1 flex-col justify-center py-0.5">
        <span className="line-clamp-2 font-display font-bold text-xl leading-[1.05]">{title || "Your route"}</span>
        <span className="mt-1 text-muted-foreground text-xs">Putting it on real roads, then pricing it and checking the weather.</span>
      </span>
    </div>
  );
}

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length > 4) return `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`;
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function euro(amount: number): string {
  return `€${Math.round(amount).toLocaleString("en-GB")}`;
}

/** The planner writes "1 room(s) per night"; say "1 room" or "2 rooms". */
function countNoun(note: string): string {
  return note.replace(/\b(\d+) (\w+)\(s\)/g, (_, n: string, noun: string) => `${n} ${noun}${n === "1" ? "" : "s"}`);
}

/** "5 h 44" on signs and figures; minutes only under an hour. */
function clock(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

const DAY_FORMAT: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" };

function formatDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", DAY_FORMAT);
}

function dateRange(from: string, to: string): string {
  const a = new Date(`${from}T12:00:00Z`);
  const b = new Date(`${to}T12:00:00Z`);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const start = a.toLocaleDateString("en-GB", sameMonth ? { weekday: "short", day: "numeric", timeZone: "UTC" } : DAY_FORMAT);
  return `${start} to ${b.toLocaleDateString("en-GB", DAY_FORMAT)}`;
}

function weatherIcon(code: number): LucideIcon {
  if (code === 0) return Sun;
  if (code <= 2) return CloudSun;
  if (code === 3) return Cloud;
  if (code <= 48) return CloudFog;
  if (code <= 67 || (code >= 80 && code <= 82)) return CloudRain;
  if (code <= 77 || code === 85 || code === 86) return CloudSnow;
  return CloudLightning;
}
