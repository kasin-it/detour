"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { LocateFixed, Minus, Plus, RotateCw } from "lucide-react";
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, Marker, Popup } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { LonLat, Trip } from "../../../../agent/lib/trip";
import { cn } from "@/lib/utils";
import { type Pin, PIN_GLYPHS, routeSegments, tripPins, viewBounds } from "./route-geometry";
import { mapPadding, RouteSketch } from "./route-sketch";

const STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

/**
 * How long the map gets before a note says it is taking its time. A map that can't load at all
 * (style unreachable, no WebGL) says so at once; one that finishes late still takes over.
 */
const LOAD_BUDGET_MS = 7_000;

/** "slow" is still loading past the budget; "failed" is a map that will not come without a retry. */
type Status = "loading" | "slow" | "ready" | "failed";

/**
 * The trip on a real map. The route sketch is drawn first and the tiles fade in over it, so
 * there is never an empty box: not while MapLibre loads, and not when it can't (no WebGL, tiles
 * unreachable). One map lives as long as the pane does: a new plan is redrawn on it, so changing
 * the plan never drops back to the sketch. The view keeps framing the route until the traveller
 * moves it themselves.
 */
export function TripMap({
  trip,
  day = 0,
  focusStopId,
  onSelectStop,
  embedded = false,
  className,
}: {
  trip: Trip;
  /** Bring one day (1-based) forward; 0 shows the whole drive. */
  day?: number;
  focusStopId?: string;
  onSelectStop?: (id: string) => void;
  /** The map sits inside a scrolling page: zooming needs ctrl/two fingers so scrolling still works. */
  embedded?: boolean;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const live = useRef<{
    map: MapLibreMap;
    pins: Map<string, { pin: Pin; el: HTMLElement; marker: Marker }>;
    planes: Marker[];
    popup: Popup;
    moved: boolean;
    /** The id of the plan currently on the map. */
    drawn: string | undefined;
    fit: (animate: boolean) => void;
    draw: (trip: Trip) => void;
  } | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [attempt, setAttempt] = useState(0);
  const dark = usePrefersDark();
  // Read inside the map's event handlers, which outlive the render that created them.
  const latest = useRef({ day, onSelectStop, trip });
  latest.current = { day, onSelectStop, trip };

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    let cancelled = false;
    let map: MapLibreMap | undefined;
    let loaded = false;
    setStatus("loading");
    const giveUp = window.setTimeout(() => {
      if (!cancelled && !loaded) setStatus((now) => (now === "loading" ? "slow" : now));
    }, LOAD_BUDGET_MS);
    let settle: number | undefined;
    let resizer: ResizeObserver | undefined;

    void import("maplibre-gl")
      .then((mod) => {
        if (cancelled) return;
        const maplibregl = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
        // Bundlers can't resolve MapLibre's worker; serve the prebuilt module worker from /public.
        maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
        const padding = () => mapPadding(el.getBoundingClientRect());
        const box = viewBounds(latest.current.trip, latest.current.day);
        const m = new maplibregl.Map({
          container: el,
          style: dark ? STYLES.dark : STYLES.light,
          ...(box ? { bounds: box, fitBoundsOptions: { padding: padding(), maxZoom: 13.5 } } : {}),
          attributionControl: false,
          cooperativeGestures: embedded,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          maxZoom: 17,
        });
        map = m;
        m.touchZoomRotate.disableRotation();
        m.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

        const colors = roadColors();
        const popup = new maplibregl.Popup({ className: "detour-popup", closeButton: false, maxWidth: "236px", offset: 16 });
        const pins = new Map<string, { pin: Pin; el: HTMLElement; marker: Marker }>();
        const state = {
          map: m,
          pins,
          planes: [] as Marker[],
          popup,
          moved: false,
          drawn: undefined as string | undefined,
          fit: (animate: boolean) => {
            const target = viewBounds(latest.current.trip, latest.current.day);
            if (target) m.fitBounds(target, { padding: padding(), maxZoom: 13.5, duration: animate ? 650 : 0 });
          },
          // Put a plan on the map: its flights, its road, its pins. Called for the first plan once
          // the style has loaded and again for every later one, on the same map.
          draw: (plan: Trip) => {
            const flights = plan.flights ?? [];
            (m.getSource("flights") as GeoJSONSource | undefined)?.setData({
              type: "FeatureCollection",
              features: flights.map((f) => ({
                type: "Feature" as const,
                properties: {},
                geometry: { type: "LineString" as const, coordinates: arc([f.from.lon, f.from.lat], [f.to.lon, f.to.lat]) },
              })),
            });
            for (const plane of state.planes) plane.remove();
            // The far end of each flight: home on the way out, home again on the way back.
            state.planes = flights.map((f) => {
              const far = f.direction === "return" ? f.to : f.from;
              const plate = document.createElement("div");
              plate.className = "detour-plane";
              plate.textContent = far.iata;
              plate.title = `${far.city} (${far.iata})`;
              return new maplibregl.Marker({ element: plate }).setLngLat([far.lon, far.lat]).addTo(m);
            });

            (m.getSource("route") as GeoJSONSource | undefined)?.setData({
              type: "FeatureCollection",
              features: routeSegments(plan).map((seg) => ({
                type: "Feature" as const,
                properties: { day: seg.day, back: seg.back },
                geometry: { type: "LineString" as const, coordinates: seg.coords },
              })),
            });

            popup.remove();
            for (const entry of pins.values()) entry.marker.remove();
            pins.clear();
            for (const pin of tripPins(plan)) {
              const pinEl = pinElement(pin);
              pinEl.addEventListener("click", (event) => {
                event.stopPropagation();
                latest.current.onSelectStop?.(pin.id);
              });
              // A plate hangs from its glyph: the glyph sits on the town, the name runs off to the right.
              const marker = (
                pin.kind === "stop"
                  ? new maplibregl.Marker({ element: pinEl })
                  : new maplibregl.Marker({ element: pinEl, anchor: "left", offset: [-14, 0] })
              )
                .setLngLat([pin.lon, pin.lat])
                .addTo(m);
              pins.set(pin.id, { pin, el: pinEl, marker });
            }
            markDay(pins, latest.current.day);
            state.drawn = plan.id;
          },
        };
        // Only a gesture counts as the traveller taking over the view; our own fits don't.
        m.on("movestart", (event) => {
          if ((event as { originalEvent?: unknown }).originalEvent) state.moved = true;
        });
        // Before the first load, an error with no source behind it is the style itself failing
        // (offline, tile host down): say so now instead of waiting out the clock. Listening here
        // also keeps MapLibre from printing every failed tile to the console.
        m.on("error", (event) => {
          const fromSource = "sourceId" in event || "tile" in event;
          if (!cancelled && !loaded && !fromSource) setStatus("failed");
        });
        m.on("webglcontextlost", () => !cancelled && setStatus("failed"));
        m.on("webglcontextrestored", () => !cancelled && setStatus("ready"));

        m.on("load", () => {
          if (cancelled) return;
          loaded = true;
          window.clearTimeout(giveUp);
          // The attribution opens itself on wide maps; keep it folded behind its button.
          el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
          el.querySelector(".maplibregl-ctrl-attrib")?.removeAttribute("open");

          const nothing = { type: "FeatureCollection" as const, features: [] };
          m.addSource("flights", { type: "geojson", data: nothing });
          m.addLayer({
            id: "flights",
            type: "line",
            source: "flights",
            layout: { "line-cap": "round" },
            paint: { "line-color": colors.flight, "line-width": 2, "line-dasharray": [1.5, 2.5] },
          });
          m.addSource("route", { type: "geojson", data: nothing });
          const width = (extra: number): ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], 5, 3 + extra, 12, 5.5 + extra];
          m.addLayer({
            id: "route-casing",
            type: "line",
            source: "route",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": colors.casing, "line-width": width(3), "line-opacity": dayOpacity(latest.current.day) },
          });
          m.addLayer({
            id: "route-core",
            type: "line",
            source: "route",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["case", ["boolean", ["get", "back"], false], colors.back, colors.out],
              "line-width": width(0),
              "line-opacity": dayOpacity(latest.current.day),
            },
          });

          state.draw(latest.current.trip);
          live.current = state;

          // Swap the sketch for the map once its first tiles are drawn, or shortly after regardless.
          const show = () => {
            if (cancelled) return;
            window.clearTimeout(settle);
            setStatus("ready");
          };
          void m.once("idle").then(show);
          settle = window.setTimeout(show, 2500);
        });

        // Chat layouts settle after the map is created (panes open, the page scrolls into place).
        // Until the traveller moves the map, keep the route framed through every resize.
        resizer = new ResizeObserver(() => {
          if (!state.moved) state.fit(false);
        });
        resizer.observe(el);
      })
      .catch(() => {
        if (!cancelled) setStatus("failed");
      });

    return () => {
      cancelled = true;
      window.clearTimeout(giveUp);
      window.clearTimeout(settle);
      resizer?.disconnect();
      live.current = null;
      map?.remove();
    };
    // Rebuild only for the other colour scheme or a retry. A different plan is redrawn below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark, attempt, embedded]);

  // A different plan (a rebuild, or a step through earlier ones): redraw it on the map that is
  // already there and frame it, instead of loading a new map.
  useEffect(() => {
    const state = live.current;
    if (!state || status !== "ready" || state.drawn === trip.id) return;
    state.draw(trip);
    state.moved = false;
    state.fit(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id, status]);

  // Bring a day forward: its road at full strength, its stops numbered, the view around it.
  useEffect(() => {
    const state = live.current;
    if (!state || status !== "ready") return;
    for (const layer of ["route-casing", "route-core"]) {
      if (state.map.getLayer(layer)) state.map.setPaintProperty(layer, "line-opacity", dayOpacity(day));
    }
    markDay(state.pins, day);
    state.popup.remove();
    state.moved = false;
    state.fit(true);
  }, [day, status]);

  // Go to a stop picked in the itinerary (or on the map).
  const hadFocus = useRef(false);
  useEffect(() => {
    const state = live.current;
    if (!state || status !== "ready") return;
    let target: { pin: Pin; el: HTMLElement } | undefined;
    for (const entry of state.pins.values()) {
      const selected = focusStopId !== undefined && entry.pin.stopIds.includes(focusStopId);
      entry.el.toggleAttribute("data-selected", selected);
      entry.el.style.zIndex = selected ? "3" : "";
      if (selected) target = entry;
    }
    if (!target) {
      state.popup.remove();
      // Letting go of a stop goes back to where it was picked from: its day, or the whole trip.
      // Without this, pressing "Whole trip" after a close-up of a stop left the map zoomed in.
      if (hadFocus.current) {
        hadFocus.current = false;
        state.moved = false;
        state.fit(true);
      }
      return;
    }
    hadFocus.current = true;
    const { pin } = target;
    state.moved = true;
    state.map.easeTo({ center: [pin.lon, pin.lat], zoom: Math.max(state.map.getZoom(), 10.5), duration: 700 });
    state.popup.setLngLat([pin.lon, pin.lat]).setDOMContent(popupContent(pin)).addTo(state.map);
  }, [focusStopId, status]);

  return (
    <div className={cn("relative isolate overflow-hidden bg-muted", className)}>
      <RouteSketch
        className={cn("absolute inset-0 transition-opacity duration-300", status === "ready" && "pointer-events-none opacity-0")}
        day={day}
        trip={trip}
      />
      <div
        aria-label={`Map of ${trip.title}`}
        className={cn("absolute inset-0 transition-opacity duration-300", status === "ready" ? "opacity-100" : "opacity-0")}
        ref={container}
        role="application"
      />
      {status === "ready" ? (
        <div className="absolute top-3 right-3 z-10 flex flex-col overflow-hidden rounded-md border bg-card text-card-foreground shadow-sm">
          <MapButton label="Zoom in" onClick={() => live.current?.map.zoomIn()}>
            <Plus />
          </MapButton>
          <MapButton label="Zoom out" onClick={() => live.current?.map.zoomOut()}>
            <Minus />
          </MapButton>
          <MapButton
            label="Show the whole route"
            onClick={() => {
              const state = live.current;
              if (!state) return;
              state.moved = false;
              state.fit(true);
            }}
          >
            <LocateFixed />
          </MapButton>
        </div>
      ) : null}
      {status === "failed" || status === "slow" ? (
        // Above the day picker, which sits along the bottom edge on a trip of more than one day.
        <div
          className={cn(
            "absolute right-3 left-3 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md border bg-card px-3 py-2 text-card-foreground text-xs shadow-sm",
            trip.days.length > 1 ? "bottom-14" : "bottom-3",
          )}
          role="status"
        >
          <span>
            {status === "slow"
              ? "The map is taking its time. This is the route on its own until it arrives."
              : "The map tiles didn’t load, so this is the route on its own."}
          </span>
          <button
            className="inline-flex items-center gap-1 rounded-sm font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setAttempt((n) => n + 1)}
            type="button"
          >
            <RotateCw aria-hidden="true" className="size-3.5" /> Load the map again
          </button>
        </div>
      ) : null}
    </div>
  );
}

function MapButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      className="flex size-8 items-center justify-center outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&:not(:first-child)]:border-t [&_svg]:size-4"
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
    </button>
  );
}

function usePrefersDark(): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const read = () => setDark(query.matches);
    read();
    query.addEventListener("change", read);
    return () => query.removeEventListener("change", read);
  }, []);
  return dark;
}

/** The map canvas can't read CSS variables, so resolve the road colours once per map. */
function roadColors(): { casing: string; out: string; back: string; flight: string } {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    casing: read("--road", "#1b2026"),
    out: read("--sign", "#ffc800"),
    back: read("--scenic-road", "#2fb574"),
    flight: read("--motorway", "#1f52bd"),
  };
}

function dayOpacity(day: number): ExpressionSpecification | number {
  return day > 0 ? ["case", ["==", ["get", "day"], day], 1, 0.22] : 1;
}

function markDay(pins: Map<string, { pin: Pin; el: HTMLElement }>, day: number) {
  for (const { pin, el } of pins.values()) {
    const inDay = day > 0 && pin.day === day;
    el.toggleAttribute("data-active", inDay && pin.kind === "stop");
    el.toggleAttribute("data-dim", day > 0 && !inDay && pin.kind === "stop");
  }
}

function pinElement(pin: Pin): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "detour-pin";
  el.dataset.kind = pin.kind;
  const what = pin.kind === "night" ? "Night in" : pin.kind === "home" ? "Start and finish:" : pin.kind === "start" ? "Start:" : pin.kind === "end" ? "Finish:" : "";
  el.setAttribute("aria-label", `${what} ${pin.name}`.trim());
  const mark = document.createElement("span");
  mark.className = "detour-pin-mark";
  if (pin.kind === "stop") {
    mark.textContent = String(pin.order ?? "");
    el.title = pin.name;
  } else {
    mark.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PIN_GLYPHS[pin.kind]}</svg>`;
    const label = document.createElement("span");
    label.className = "detour-pin-label";
    label.textContent = pin.name;
    el.append(label);
    el.style.zIndex = "2";
  }
  el.prepend(mark);
  return el;
}

function popupContent(pin: Pin): HTMLElement {
  const root = document.createElement("div");
  if (pin.imageUrl) {
    const img = document.createElement("img");
    img.className = "detour-popup-photo";
    img.alt = "";
    img.src = pin.imageUrl;
    root.append(img);
  }
  const text = document.createElement("div");
  text.className = "detour-popup-text";
  const name = document.createElement("span");
  name.className = "detour-popup-name";
  name.textContent = pin.name;
  const meta = document.createElement("span");
  meta.className = "detour-popup-meta";
  meta.textContent =
    pin.kind === "night"
      ? pin.stopIds.length > 1
        ? `${pin.stopIds.length} nights here`
        : `Night ${pin.day}`
      : pin.kind === "home"
        ? "Start and finish"
        : pin.kind === "start"
          ? "Start"
          : pin.kind === "end"
            ? "Finish"
            : `Day ${pin.day}, stop ${pin.order ?? ""}`.trim();
  text.append(name, meta);
  root.append(text);
  return root;
}

/** A gentle arc between two points, for drawing flights. */
function arc(a: LonLat, b: LonLat): LonLat[] {
  const pts: LonLat[] = [];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy) || 1;
  const bend = length * 0.18;
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const lift = Math.sin(Math.PI * t) * bend;
    pts.push([a[0] + dx * t - (dy / length) * lift, a[1] + dy * t + (dx / length) * lift]);
  }
  return pts;
}
