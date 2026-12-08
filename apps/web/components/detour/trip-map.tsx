"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { Stop, Trip } from "../../../../agent/lib/trip";
import { tripBounds } from "../../../../agent/lib/trip";

const STYLE = "https://tiles.openfreemap.org/styles/positron";

export const KIND_EMOJI: Record<Stop["kind"], string> = {
  start: "🚗",
  sight: "📸",
  food: "🍽️",
  charge: "⚡",
  overnight: "🛏️",
  end: "🏁",
};

export const DAY_COLORS = ["#f97316", "#0ea5e9", "#a855f7", "#10b981", "#ef4444", "#eab308", "#ec4899", "#14b8a6"];

/** Interactive MapLibre map of the route, stops numbered and coloured by day. */
export function TripMap({
  trip,
  focusStopId,
  onSelectStop,
  className,
}: {
  trip: Trip;
  focusStopId?: string;
  onSelectStop?: (id: string) => void;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const markers = useRef(new Map<string, import("maplibre-gl").Marker>());

  useEffect(() => {
    let cancelled = false;
    let map: import("maplibre-gl").Map | undefined;
    void import("maplibre-gl").then((mod) => {
      const maplibregl = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
      // Bundlers can't resolve MapLibre's worker; serve the prebuilt module worker from /public.
      maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      if (cancelled || !container.current) return;
      const [[w0, s0], [e0, n0]] = tripBounds(trip);
      // Frame the drive; flight arcs (if any) run off toward home.
      const pad = 0.15;
      const w = w0 - pad, s = s0 - pad, e = e0 + pad, n = n0 + pad;
      const m = new maplibregl.Map({
        container: container.current,
        style: STYLE,
        bounds: [w, s, e, n],
        fitBoundsOptions: { padding: 48 },
        attributionControl: { compact: true },
        cooperativeGestures: true,
      });
      map = m;
      mapRef.current = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      m.on("load", () => {
        const map = m;
        if (trip.flights?.length) {
          map.addSource("flights", {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: trip.flights.map((f) => ({
                type: "Feature" as const,
                properties: {},
                geometry: { type: "LineString" as const, coordinates: arc([f.from.lon, f.from.lat], [f.to.lon, f.to.lat]) },
              })),
            },
          });
          map.addLayer({
            id: "flights",
            type: "line",
            source: "flights",
            layout: { "line-cap": "round" },
            paint: { "line-color": "#0284c7", "line-width": 2.5, "line-dasharray": [2, 2] },
          });
          for (const f of trip.flights) {
            for (const a of [f.direction === "return" ? f.to : f.from]) {
              const el = document.createElement("div");
              el.textContent = `✈️ ${a.iata}`;
              el.style.cssText = "background:#0284c7;color:white;font:600 11px system-ui;padding:3px 7px;border-radius:9999px;border:2px solid white;box-shadow:0 2px 8px rgb(0 0 0 / .25)";
              new maplibregl.Marker({ element: el }).setLngLat([a.lon, a.lat]).addTo(map);
            }
          }
        }
        map.addSource("route", {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: trip.route.coords } },
        });
        map.addLayer({
          id: "route-casing",
          type: "line",
          source: "route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.9 },
        });
        map.addLayer({
          id: "route",
          type: "line",
          source: "route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#f97316", "line-width": 4.5 },
        });
        let n = 0;
        for (const stop of trip.stops) {
          const el = document.createElement("button");
          el.type = "button";
          const color = DAY_COLORS[(stop.day - 1) % DAY_COLORS.length]!;
          const label = stop.kind === "start" || stop.kind === "end" || stop.kind === "overnight" ? KIND_EMOJI[stop.kind] : String(++n);
          el.textContent = label;
          el.title = `${stop.name} · Day ${stop.day}`;
          el.style.cssText = `width:28px;height:28px;border-radius:9999px;background:${color};color:white;font:600 12px/28px system-ui;text-align:center;border:2.5px solid white;box-shadow:0 2px 8px rgb(0 0 0 / .25);cursor:pointer;padding:0`;
          el.addEventListener("click", (ev) => {
            ev.stopPropagation();
            onSelectStop?.(stop.id);
          });
          const popup = new maplibregl.Popup({ offset: 18, closeButton: false }).setHTML(
            `<div style="font:13px system-ui;max-width:220px">${stop.imageUrl ? `<img src="${stop.imageUrl}" alt="" style="width:100%;height:100px;object-fit:cover;border-radius:6px;margin-bottom:6px"/>` : ""}<b>${escapeHtml(stop.name)}</b><br/><span style="color:#666">Day ${stop.day} · ${stop.kind}</span></div>`,
          );
          const marker = new maplibregl.Marker({ element: el }).setLngLat([stop.lon, stop.lat]).setPopup(popup).addTo(map);
          markers.current.set(stop.id, marker);
        }
      });
    });
    return () => {
      cancelled = true;
      markers.current.clear();
      map?.remove();
      mapRef.current = null;
    };
    // Rebuild only when the trip itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusStopId) return;
    const stop = trip.stops.find((s) => s.id === focusStopId);
    if (!stop) return;
    map.flyTo({ center: [stop.lon, stop.lat], zoom: Math.max(map.getZoom(), 9), duration: 900 });
    const marker = markers.current.get(focusStopId);
    if (marker && !marker.getPopup()?.isOpen()) marker.togglePopup();
  }, [focusStopId, trip]);

  return <div className={className} ref={container} />;
}

/** A gentle great-circle-ish arc between two points, for drawing flights. */
function arc(a: [number, number], b: [number, number]): [number, number][] {
  const pts: [number, number][] = [];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const bend = Math.hypot(dx, dy) * 0.18;
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const lift = Math.sin(Math.PI * t) * bend;
    pts.push([a[0] + dx * t - (dy / Math.hypot(dx, dy || 1)) * lift, a[1] + dy * t + (dx / Math.hypot(dx, dy || 1)) * lift]);
  }
  return pts;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
