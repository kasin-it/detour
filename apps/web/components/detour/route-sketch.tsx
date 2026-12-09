"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Trip } from "../../../../agent/lib/trip";
import { cn } from "@/lib/utils";
import { fitProjection, PIN_GLYPHS, routeSegments, tripPins, viewBounds } from "./route-geometry";

type Size = { width: number; height: number };

/** The padding both the sketch and the live map frame the route with, so one sits on the other. */
export function mapPadding({ width, height }: Size): { top: number; right: number; bottom: number; left: number } {
  const side = Math.round(Math.min(64, Math.max(22, Math.min(width, height) * 0.13)));
  // Town plates run to the right of their point, and the day picker sits along the bottom.
  const plate = Math.round(Math.min(110, width * 0.22));
  return { top: side, right: side + plate, bottom: side + 28, left: side };
}

export function useElementSize<T extends HTMLElement>(): [React.RefObject<T | null>, Size | undefined] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<Size>();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const { width, height } = el.getBoundingClientRect();
      setSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

/**
 * The route drawn straight from the trip's coordinates: no tiles, no network, no WebGL.
 * It is what the map shows the instant a trip exists and what stays if the tiles never
 * arrive, and at thumbnail size it is the picture of a trip in the conversation.
 */
export function RouteSketch({
  trip,
  day = 0,
  labels = true,
  className,
}: {
  trip: Trip;
  /** Highlight one day (1-based); 0 shows the whole drive. */
  day?: number;
  /** Name the overnight towns. Off for thumbnails. */
  labels?: boolean;
  className?: string;
}) {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const drawing = useMemo(() => {
    if (!size || size.width < 8 || size.height < 8) return undefined;
    const box = viewBounds(trip, day);
    if (!box) return undefined;
    const small = Math.min(size.width, size.height) < 160;
    const pad = small ? { top: 12, right: 12, bottom: 12, left: 12 } : mapPadding(size);
    const project = fitProjection(box, size.width, size.height, pad);
    const lines = routeSegments(trip).map((seg) => ({
      ...seg,
      d: seg.coords.map((c, i) => `${i ? "L" : "M"}${project(c).map((v) => v.toFixed(1)).join(" ")}`).join(""),
    }));
    // Stops first, towns after: a town's plate and name are drawn over the dots around it, as on the map.
    const pins = tripPins(trip)
      .map((pin) => ({ ...pin, xy: project([pin.lon, pin.lat]) }))
      .sort((a, b) => Number(a.kind !== "stop") - Number(b.kind !== "stop"));
    return { lines, pins, small };
  }, [trip, day, size]);

  const road = drawing?.small ? 3 : 4.5;
  return (
    <div
      aria-hidden="true"
      className={cn("relative overflow-hidden bg-muted", className)}
      ref={ref}
      // Atlas grid: faint squares under the drawing.
      style={{
        backgroundImage:
          "linear-gradient(to right, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px)",
        backgroundSize: drawing?.small ? "16px 16px" : "40px 40px",
      }}
    >
      {drawing && size ? (
        <svg className="absolute inset-0 size-full" height={size.height} width={size.width}>
          {drawing.lines.map((line, i) => (
            <path
              d={line.d}
              fill="none"
              key={`casing-${i}`}
              opacity={day > 0 && line.day !== day ? 0.25 : 1}
              stroke="var(--road)"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={road + 3}
            />
          ))}
          {drawing.lines.map((line, i) => (
            <path
              d={line.d}
              fill="none"
              key={`core-${i}`}
              opacity={day > 0 && line.day !== day ? 0.25 : 1}
              stroke={line.back ? "var(--scenic-road)" : "var(--sign)"}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={road}
            />
          ))}
          {drawing.pins.map((pin) => {
            const [x, y] = pin.xy;
            if (pin.kind === "stop") {
              return drawing.small ? null : (
                <circle className="fill-card stroke-foreground dark:fill-foreground dark:stroke-card" cx={x} cy={y} key={pin.id} r={5} strokeWidth={2.5} />
              );
            }
            // At thumbnail size a town is a small square; at full size it gets its plate below.
            if (!drawing.small) return null;
            return <rect fill="var(--primary)" height={9} key={pin.id} rx={2.5} stroke="var(--card)" strokeWidth={1.5} width={9} x={x - 4.5} y={y - 4.5} />;
          })}
        </svg>
      ) : null}
      {/* The same plates the live map uses, in the same place: a name covers the road under it rather than tangling with it. */}
      {drawing && !drawing.small
        ? drawing.pins.map((pin) =>
            pin.kind === "stop" ? null : (
              <span
                className="detour-pin pointer-events-none absolute!"
                data-kind={pin.kind}
                key={pin.id}
                style={{ left: pin.xy[0] - 14, top: pin.xy[1] - 14 }}
              >
                <span className="detour-pin-mark">
                  <svg
                    dangerouslySetInnerHTML={{ __html: PIN_GLYPHS[pin.kind] }}
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.25}
                    viewBox="0 0 24 24"
                  />
                </span>
                {labels ? <span className="detour-pin-label">{pin.name}</span> : null}
              </span>
            ),
          )
        : null}
    </div>
  );
}
