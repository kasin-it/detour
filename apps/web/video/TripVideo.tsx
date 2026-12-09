import { geoGraticule, geoMercator, geoPath, type GeoProjection } from "d3-geo";
import {
  BedDouble,
  Camera,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Flag,
  House,
  Plane,
  Sun,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { formatDuration, type LonLat, type Stop, type Trip, type Weather } from "../../../agent/lib/trip";
import { fitView, getEuropeGeo, makeProjection, normaliseCountry } from "./geo";
import {
  bboxOf,
  easeInOut,
  formatDateRange,
  getTripVideoDimensions,
  getTripVideoDuration,
  growBBox,
  headT,
  INTRO_FRAMES,
  orderedStops,
  OUTRO_FRAMES,
  planMap,
  pointAt,
  SCENE_OVERLAP,
  segmentBBox,
  TRIP_VIDEO_FPS,
  type MapPlan,
  type VideoFormat,
} from "./plan";
import { FONT_DISPLAY, FONT_STACK, getTheme, KIND_META, type VideoTheme } from "./theme";

const KIND_ICON: Record<Stop["kind"], LucideIcon> = {
  start: House,
  sight: Camera,
  food: Utensils,
  charge: Zap,
  overnight: BedDouble,
  end: Flag,
};

export { getTripVideoDimensions, getTripVideoDuration, TRIP_VIDEO_FPS, type VideoFormat };

export type TripVideoProps = {
  trip: Trip;
  format: VideoFormat;
};

/* ------------------------------------------------------------------------ */
/* Layout                                                                    */
/* ------------------------------------------------------------------------ */

type Rect = { x: number; y: number; w: number; h: number };
type Layout = {
  vertical: boolean;
  width: number;
  height: number;
  /** Region of the frame the map camera frames the route into. */
  focus: [[number, number], [number, number]];
  /** Map framing for the final overview under the outro. */
  outroFocus: [[number, number], [number, number]];
  /** Map labels inside this box would collide with the day header. */
  headerZone: { x1: number; y1: number };
  /** Where the stop cards / outro panel live. */
  panel: Rect;
  header: { x: number; y: number; w: number };
  pad: number;
};

function getLayout(format: VideoFormat): Layout {
  const { width, height } = getTripVideoDimensions(format);
  if (format === "vertical") {
    return {
      vertical: true,
      width,
      height,
      focus: [
        [96, 360],
        [984, 1080],
      ],
      outroFocus: [
        [160, 290],
        [920, 790],
      ],
      headerZone: { x1: 1080, y1: 340 },
      panel: { x: 64, y: 1130, w: 952, h: 560 },
      header: { x: 72, y: 150, w: 936 },
      pad: 72,
    };
  }
  return {
    vertical: false,
    width,
    height,
    focus: [
      [120, 250],
      [1120, 980],
    ],
    outroFocus: [
      [120, 220],
      [1100, 960],
    ],
    headerZone: { x1: 1150, y1: 260 },
    panel: { x: 1220, y: 140, w: 620, h: 800 },
    header: { x: 96, y: 72, w: 1040 },
    pad: 96,
  };
}

const nf = new Intl.NumberFormat("en-US");
const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}

function shortName(name: string) {
  return name.split(",")[0].trim();
}

function truncate(text: string | undefined, max: number) {
  if (!text) return "";
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 12)).replace(/[,.;:\s]+$/, "")}…`;
}

function weatherIcon(code: number): LucideIcon {
  if (code === 0) return Sun;
  if (code <= 2) return CloudSun;
  if (code === 3) return Cloud;
  if (code === 45 || code === 48) return CloudFog;
  if (code >= 51 && code <= 57) return CloudDrizzle;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return CloudRain;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return CloudSnow;
  if (code >= 95) return CloudLightning;
  return Cloud;
}

function countryCount(trip: Trip) {
  if (trip.route.countries?.length) return new Set(trip.route.countries.map(normaliseCountry)).size;
  const fromStops = new Set(trip.stops.map((s) => s.country).filter(Boolean));
  return Math.max(1, fromStops.size);
}

function finitePoint(p: [number, number] | null | undefined): [number, number] {
  // Rounded so server- and client-rendered frames hydrate identically.
  return p && Number.isFinite(p[0]) && Number.isFinite(p[1])
    ? [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]
    : [-100, -100];
}

/** "WAW ⇄ LIS" for a mirrored outbound/return pair, else "A → B · C → D"; null without flights. */
export function flightSummary(trip: Trip): { route: string } | null {
  const legs = (trip.flights ?? []).filter((l) => l?.from?.iata && l?.to?.iata);
  if (legs.length === 0) return null;
  const out = legs.find((l) => l.direction === "outbound") ?? legs[0];
  const ret = legs.find((l) => l.direction === "return");
  if (legs.length === 2 && ret && ret.from.iata === out.to.iata && ret.to.iata === out.from.iata) {
    return { route: `${out.from.iata} ⇄ ${out.to.iata}` };
  }
  return { route: legs.map((l) => `${l.from.iata} → ${l.to.iata}`).join(" · ") };
}

function dayCount(trip: Trip) {
  return Math.max(trip.days.length, ...trip.stops.map((s) => s.day), 1);
}

/* ------------------------------------------------------------------------ */
/* Root composition                                                          */
/* ------------------------------------------------------------------------ */

export const TripVideo = ({ trip, format }: TripVideoProps) => {
  const layout = getLayout(format);
  const theme = getTheme(trip.vibe);
  const plan = useMemo(() => planMap(trip), [trip]);
  const { durationInFrames } = useVideoConfig();
  // Warm the HTTP cache for every card photo up front so cards rarely pop in late.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const imgs = plan.cards.flatMap((c) => imageCandidates(c.stop.imageUrl).slice(0, 1)).map((src) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.src = src;
      return img;
    });
    return () => imgs.forEach((img) => (img.src = ""));
  }, [plan]);
  const mapFrom = INTRO_FRAMES - SCENE_OVERLAP;
  const outroFrom = mapFrom + plan.mapFrames - SCENE_OVERLAP;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.bg[0],
        backgroundImage: `linear-gradient(165deg, ${theme.bg[0]} 0%, ${theme.bg[1]} 100%)`,
        fontFamily: FONT_STACK,
        color: theme.text,
        overflow: "hidden",
      }}
    >
      <Sequence from={mapFrom} durationInFrames={Math.max(1, durationInFrames - mapFrom)} name="Map journey">
        <MapScene trip={trip} plan={plan} theme={theme} layout={layout} />
      </Sequence>
      <Sequence from={0} durationInFrames={INTRO_FRAMES} name="Intro">
        <IntroScene trip={trip} plan={plan} theme={theme} layout={layout} />
      </Sequence>
      <Sequence from={outroFrom} durationInFrames={OUTRO_FRAMES} name="Outro">
        <OutroScene trip={trip} plan={plan} theme={theme} layout={layout} />
      </Sequence>
    </AbsoluteFill>
  );
};

type SceneProps = { trip: Trip; plan: MapPlan; theme: VideoTheme; layout: Layout };

/* ------------------------------------------------------------------------ */
/* Intro                                                                     */
/* ------------------------------------------------------------------------ */

function IntroScene({ trip, plan, theme, layout }: SceneProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const v = layout.vertical;
  const days = dayCount(trip);
  const dates = formatDateRange(trip.startDate, days);

  const out = interpolate(frame, [INTRO_FRAMES - SCENE_OVERLAP, INTRO_FRAMES], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Route silhouette that draws itself behind the title.
  const silhouette = useMemo(() => {
    const box: [[number, number], [number, number]] = v
      ? [
          [140, 200],
          [940, 900],
        ]
      : [
          [1060, 140],
          [1820, 940],
        ];
    // Fit the (min-size) bounding box rather than the line so a tiny route can't blow up the scale.
    const [[x0, y0], [x1, y1]] = growBBox(bboxOf(plan.coords), 0.05, 0.05);
    const proj = geoMercator().fitExtent(box, {
      type: "MultiPoint",
      coordinates: [
        [x0, y0],
        [x1, y1],
      ],
    });
    return { d: geoPath(proj)({ type: "LineString", coordinates: plan.coords }) ?? "", proj };
  }, [plan.coords, v]);
  const draw = interpolate(frame, [0, 62], [0, 1], { extrapolateRight: "clamp", easing: easeInOut });
  const [sx, sy] = finitePoint(silhouette.proj(plan.coords[0]));
  const [ex, ey] = finitePoint(silhouette.proj(plan.coords[plan.coords.length - 1]));
  const flights = flightSummary(trip);

  const appear = (delay: number) =>
    spring({ frame: frame - delay, fps, config: { damping: 16, stiffness: 140, mass: 0.7 } });

  const words = trip.title.split(/\s+/).filter(Boolean);
  const titleSize = v ? (trip.title.length > 34 ? 104 : 124) : trip.title.length > 34 ? 96 : 112;

  const stats: { value: number; label: string; format?: (n: number) => string }[] = [
    { value: Math.round(trip.route.distanceKm), label: "km", format: (n) => nf.format(n) },
    { value: countryCount(trip), label: countryCount(trip) === 1 ? "country" : "countries" },
    { value: days, label: days === 1 ? "day" : "days" },
  ];

  const kicker = appear(0);
  return (
    <AbsoluteFill style={{ opacity: 1 - out, transform: `scale(${1 + out * 0.06})` }}>
      <svg
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        style={{ position: "absolute", inset: 0 }}
      >
        <path
          d={silhouette.d}
          fill="none"
          stroke={theme.routeGlow}
          strokeOpacity={0.22}
          strokeWidth={30}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray="1 1"
          strokeDashoffset={1 - draw}
        />
        <path
          d={silhouette.d}
          fill="none"
          stroke={theme.route}
          strokeOpacity={0.55}
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray="1 1"
          strokeDashoffset={1 - draw}
        />
        <circle cx={sx} cy={sy} r={14} fill={theme.route} opacity={0.8} />
        <circle cx={ex} cy={ey} r={14 * clamp01((draw - 0.95) * 20)} fill={theme.accent} />
      </svg>
      {/* Legibility scrim behind the type */}
      <AbsoluteFill
        style={{
          backgroundImage: v
            ? `linear-gradient(180deg, transparent 30%, ${theme.scrim}cc 62%, ${theme.scrim}ee 100%)`
            : `linear-gradient(90deg, ${theme.scrim}ee 0%, ${theme.scrim}aa 46%, transparent 70%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: layout.pad,
          right: v ? layout.pad : 860,
          ...(v ? { top: 900 } : { top: 0, bottom: 0 }),
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: v ? 30 : 26,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            opacity: kicker,
            transform: `translateY(${(1 - kicker) * 24}px)`,
          }}
        >
          <div style={{ width: 44, height: 6, borderRadius: 3, backgroundColor: theme.accent }} />
          <div
            style={{
              fontSize: v ? 32 : 28,
              fontWeight: 700,
              letterSpacing: "0.22em",
              textTransform: "uppercase",
              color: theme.accent,
            }}
          >
            Road trip{dates ? ` · ${dates}` : ""}
          </div>
        </div>
        <div
          style={{
            fontSize: titleSize,
            fontFamily: FONT_DISPLAY,
            fontWeight: 800,
            lineHeight: 0.98,
            letterSpacing: "-0.005em",
            display: "flex",
            flexWrap: "wrap",
            columnGap: titleSize * 0.24,
          }}
        >
          {words.map((w, i) => {
            const s = appear(4 + i * 3);
            return (
              <span
                key={i}
                style={{ display: "inline-block", opacity: s, transform: `translateY(${(1 - s) * 50}px)` }}
              >
                {w}
              </span>
            );
          })}
        </div>
        {trip.tagline ? (
          <div
            style={{
              fontSize: v ? 40 : 36,
              lineHeight: 1.25,
              color: theme.muted,
              fontWeight: 500,
              opacity: appear(14),
              transform: `translateY(${(1 - appear(14)) * 20}px)`,
            }}
          >
            {trip.tagline}
          </div>
        ) : null}
        {flights ? (
          <div
            style={{
              alignSelf: "flex-start",
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "8px 20px",
              borderRadius: 999,
              border: `2px solid ${theme.cardBorder}`,
              backgroundColor: `${theme.scrim}99`,
              fontSize: v ? 32 : 28,
              fontWeight: 700,
              letterSpacing: "0.04em",
              opacity: appear(17),
              transform: `translateY(${(1 - appear(17)) * 20}px)`,
            }}
          >
            <Plane size={v ? 30 : 26} strokeWidth={2.4} />
            <span>{flights.route}</span>
            <span style={{ color: theme.muted, fontWeight: 600 }}>fly and drive</span>
          </div>
        ) : null}
        <div style={{ display: "flex", gap: v ? 56 : 64, marginTop: v ? 24 : 18 }}>
          {stats.map((s, i) => {
            const a = appear(20 + i * 4);
            const count = interpolate(frame, [20 + i * 4, 52 + i * 4], [0, s.value], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: (x) => 1 - Math.pow(1 - x, 3),
            });
            const shown = Math.round(count);
            return (
              <div
                key={s.label}
                style={{ opacity: a, transform: `translateY(${(1 - a) * 30}px)`, display: "flex", flexDirection: "column" }}
              >
                <div
                  style={{
                    fontSize: v ? 108 : 96,
                    fontFamily: FONT_DISPLAY,
                    fontWeight: 800,
                    letterSpacing: "-0.005em",
                    lineHeight: 1,
                    color: i === 0 ? theme.accent : theme.text,
                  }}
                >
                  {s.format ? s.format(shown) : shown}
                </div>
                <div
                  style={{
                    fontSize: v ? 28 : 26,
                    fontWeight: 600,
                    letterSpacing: "0.16em",
                    textTransform: "uppercase",
                    color: theme.muted,
                    marginTop: 8,
                  }}
                >
                  {s.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <BrandMark theme={theme} layout={layout} opacity={kicker} />
    </AbsoluteFill>
  );
}

function BrandMark({ layout, opacity }: { theme: VideoTheme; layout: Layout; opacity: number }) {
  const size = layout.vertical ? 46 : 40;
  return (
    <div
      style={{
        position: "absolute",
        top: layout.vertical ? 144 : 66,
        right: layout.pad,
        display: "flex",
        alignItems: "center",
        gap: 12,
        opacity,
      }}
    >
      {/* The Detour mark: a traffic-yellow plate with the arrow that leaves the road and rejoins it. */}
      <svg height={size} viewBox="0 0 32 32" width={size}>
        <rect fill="#ffc800" height="30" rx="6" width="30" x="1" y="1" />
        <rect fill="none" height="25" rx="3.5" stroke="#1b2026" strokeWidth="1.5" width="25" x="3.5" y="3.5" />
        <path d="M11 25v-5.5a3 3 0 0 1 3-3h4a3 3 0 0 0 3-3V9.5" fill="none" stroke="#1b2026" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        <path d="M16.6 11.4 21 6.6l4.4 4.8z" fill="#1b2026" stroke="#1b2026" strokeLinejoin="round" strokeWidth="1" />
      </svg>
      <div style={{ fontFamily: FONT_DISPLAY, fontSize: layout.vertical ? 44 : 38, fontWeight: 800, lineHeight: 1 }}>detour</div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Map journey                                                               */
/* ------------------------------------------------------------------------ */

type View = { lon: number; lat: number; logScale: number; cx: number; cy: number };

function useCameraKeys(trip: Trip, plan: MapPlan, layout: Layout) {
  return useMemo(() => {
    const allPts: LonLat[] = [...plan.coords, ...plan.cards.map((c) => [c.stop.lon, c.stop.lat] as LonLat)];
    // Minimum spans keep a one-town trip from filling the frame with a single junction; they are
    // small enough that a weekend loop still fills most of the picture.
    const overview = growBBox(bboxOf(allPts), 1.2, 0.8, 1.14);
    const wide = growBBox(overview, 0, 0, 1.45);
    const keys: { f: number; view: View }[] = [{ f: 0, view: fitView(wide, layout.focus) }];
    keys.push({ f: 10, view: fitView(wide, layout.focus) });
    plan.cards.forEach((c, i) => {
      const prev = i > 0 ? plan.cards[i - 1].t : 0;
      const next = i < plan.cards.length - 1 ? plan.cards[i + 1].t : 1;
      // Centre on the stop, sized to show most of the leg just driven plus a peek at the next one.
      const seg = segmentBBox(plan, Math.max(0, prev - 0.01), Math.min(1, c.t + (next - c.t) * 0.5), 0, 0);
      const [[x0, y0], [x1, y1]] = seg;
      const halfLon = Math.max(c.stop.lon - x0, x1 - c.stop.lon) * 0.8;
      const halfLat = Math.max(c.stop.lat - y0, y1 - c.stop.lat) * 0.8;
      const box = growBBox(
        [
          [c.stop.lon - halfLon, c.stop.lat - halfLat],
          [c.stop.lon + halfLon, c.stop.lat + halfLat],
        ],
        1.1,
        0.7,
      );
      keys.push({ f: c.holdStart, view: fitView(box, layout.focus) });
    });
    keys.push({ f: plan.finalTravelEnd + 22, view: fitView(overview, layout.outroFocus) });
    return keys;
  }, [plan, layout.focus, layout.outroFocus]);
}

function viewAt(keys: { f: number; view: View }[], frame: number): View {
  const v = rawViewAt(keys, frame);
  return [v.lon, v.lat, v.logScale, v.cx, v.cy].every(Number.isFinite) ? v : keys[0].view;
}

function rawViewAt(keys: { f: number; view: View }[], frame: number): View {
  if (frame <= keys[0].f) return keys[0].view;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (frame <= b.f) {
      const u = easeInOut((frame - a.f) / Math.max(1, b.f - a.f));
      return {
        lon: a.view.lon + (b.view.lon - a.view.lon) * u,
        lat: a.view.lat + (b.view.lat - a.view.lat) * u,
        logScale: a.view.logScale + (b.view.logScale - a.view.logScale) * u,
        cx: a.view.cx + (b.view.cx - a.view.cx) * u,
        cy: a.view.cy + (b.view.cy - a.view.cy) * u,
      };
    }
  }
  return keys[keys.length - 1].view;
}

function projectLine(proj: GeoProjection, pts: LonLat[]): string {
  let d = "";
  for (let i = 0; i < pts.length; i++) {
    const p = proj(pts[i]);
    if (!p) continue;
    d += `${d ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  }
  return d;
}

function MapScene({ trip, plan, theme, layout }: SceneProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { width, height, vertical: v } = layout;
  const geo = getEuropeGeo();
  const keys = useCameraKeys(trip, plan, layout);

  const routeCountries = useMemo(() => {
    const names = new Set<string>();
    for (const c of trip.route.countries ?? []) names.add(normaliseCountry(c));
    for (const s of trip.stops) if (s.country) names.add(normaliseCountry(s.country));
    return names;
  }, [trip]);
  const [active, inactive] = useMemo(() => {
    const a = geo.countries.filter((f) => routeCountries.has(normaliseCountry(String(f.properties?.name ?? ""))));
    const b = geo.countries.filter((f) => !a.includes(f));
    return [a, b];
  }, [geo, routeCountries]);

  const view = viewAt(keys, frame);
  const proj = makeProjection(view, layout);
  const path = geoPath(proj);
  const landD = path({ type: "FeatureCollection", features: inactive }) ?? "";
  const activeD = path({ type: "FeatureCollection", features: active }) ?? "";
  const bordersD = path(geo.borders) ?? "";
  // An atlas grid under everything. Its spacing is set once from the widest view, so the lines
  // glide with the camera instead of popping in and out as it zooms.
  const gridD = useMemo(() => {
    const widest = Math.exp(Math.min(...keys.map((k) => k.view.logScale)));
    const degreesFor240px = (240 * 180) / (Math.PI * widest);
    const step = [0.1, 0.25, 0.5, 1, 2, 5, 10].find((s) => s >= degreesFor240px) ?? 10;
    const [[x0, y0], [x1, y1]] = growBBox(bboxOf(plan.coords), 0, 0, 1);
    const reach = Math.max(x1 - x0, y1 - y0, step * 4) * 4;
    const snap = (value: number, up: boolean) => (up ? Math.ceil(value / step) : Math.floor(value / step)) * step;
    return geoGraticule()
      .step([step, step])
      .extent([
        [snap(x0 - reach, false), snap(Math.max(-80, y0 - reach), false)],
        [snap(x1 + reach, true), snap(Math.min(80, y1 + reach), true)],
      ])
      .precision(2.5);
  }, [keys, plan.coords]);
  const gridPath = path(gridD()) ?? "";

  const t = headT(plan, frame);
  const head = pointAt(plan, t);
  const ghostD = projectLine(proj, plan.coords);
  const travelledD = projectLine(proj, [...plan.coords.slice(0, head.i + 1), head.p]);
  const headXY = proj(head.p) ?? [width / 2, height / 2];
  const pulse = (frame % 36) / 36;

  const fadeIn = interpolate(frame, [0, SCENE_OVERLAP], [0, 1], { extrapolateRight: "clamp" });
  const mapEnd = plan.mapFrames - SCENE_OVERLAP;
  const hudOut = interpolate(frame, [mapEnd - 6, mapEnd + 6], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const start = plan.coords[0];
  const end = plan.coords[plan.coords.length - 1];
  const reached = plan.cards.filter((c) => frame >= c.holdStart);
  const endReached = frame >= plan.finalTravelEnd;

  // Labels: newest first, skip any that would collide with a newer one.
  const labels: { key: string; text: string; x: number; y: number; pop: number; strong: boolean; flip: boolean }[] = [];
  const labelCandidates = [
    ...(endReached
      ? [{ key: "end", text: shortName(orderedEndName(trip)), at: end, since: plan.finalTravelEnd }]
      : []),
    ...[...reached].reverse().map((c) => ({
      key: c.stop.id,
      text: shortName(c.stop.name),
      at: [c.stop.lon, c.stop.lat] as LonLat,
      since: c.holdStart,
    })),
    { key: "start", text: shortName(orderedStartName(trip)), at: start, since: 0 },
  ];
  for (const l of labelCandidates) {
    const p = proj(l.at);
    if (!p) continue;
    if (hudOut > 0.5 && p[0] < layout.headerZone.x1 && p[1] < layout.headerZone.y1) continue;
    if (labels.some((o) => Math.abs(o.x - p[0]) < 220 && Math.abs(o.y - p[1]) < 56)) continue;
    labels.push({
      key: l.key,
      text: l.text,
      x: p[0],
      y: p[1],
      pop: spring({ frame: frame - l.since, fps, config: { damping: 14, stiffness: 160 } }),
      strong: labels.length === 0,
      // Flip to the left of the marker when the pill would run off the right edge.
      flip: p[0] + 22 + l.text.length * (v ? 17 : 15) + 32 > width - 16,
    });
  }

  return (
    <AbsoluteFill style={{ opacity: fadeIn }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: "absolute", inset: 0 }}
      >
        <defs>
          <filter id="tv-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <radialGradient id="tv-head" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={theme.routeGlow} stopOpacity="0.9" />
            <stop offset="100%" stopColor={theme.routeGlow} stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d={gridPath} fill="none" stroke={theme.border} strokeOpacity={0.55} strokeWidth={1.5} />
        <path d={landD} fill={theme.land} stroke="none" />
        <path d={activeD} fill={theme.landActive} stroke="none" />
        <path d={bordersD} fill="none" stroke={theme.border} strokeWidth={1.4} strokeLinejoin="round" />
        <path
          d={ghostD}
          fill="none"
          stroke={theme.ghost}
          strokeWidth={4}
          strokeDasharray="2 12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={travelledD}
          fill="none"
          stroke={theme.routeGlow}
          strokeOpacity={0.75}
          strokeWidth={22}
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#tv-glow)"
        />
        <path
          d={travelledD}
          fill="none"
          stroke={theme.route}
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Start marker */}
        <Marker proj={proj} at={start} scale={1} color={theme.text} ring={theme.route} />
        {reached.map((c) => (
          <Marker
            key={c.stop.id}
            proj={proj}
            at={[c.stop.lon, c.stop.lat]}
            scale={spring({ frame: frame - c.holdStart, fps, config: { damping: 10, stiffness: 180 } })}
            color={theme.accent}
            ring={theme.text}
          />
        ))}
        {endReached ? (
          <Marker
            proj={proj}
            at={end}
            scale={spring({ frame: frame - plan.finalTravelEnd, fps, config: { damping: 10, stiffness: 180 } })}
            color={theme.accent2}
            ring={theme.text}
          />
        ) : null}
        {/* Moving head */}
        <circle cx={headXY[0]} cy={headXY[1]} r={64} fill="url(#tv-head)" />
        <circle
          cx={headXY[0]}
          cy={headXY[1]}
          r={14 + pulse * 34}
          fill="none"
          stroke={theme.route}
          strokeWidth={4}
          opacity={(1 - pulse) * 0.7}
        />
        <circle cx={headXY[0]} cy={headXY[1]} r={13} fill="#ffffff" stroke={theme.route} strokeWidth={6} />
      </svg>

      {/* Top / bottom legibility vignettes */}
      <AbsoluteFill
        style={{
          backgroundImage: v
            ? `linear-gradient(180deg, ${theme.scrim}e6 0%, ${theme.scrim}00 20%, ${theme.scrim}00 54%, ${theme.scrim}cc 74%, ${theme.scrim}f2 100%)`
            : `linear-gradient(90deg, ${theme.scrim}00 0%, ${theme.scrim}00 52%, ${theme.scrim}d9 76%, ${theme.scrim}f2 100%)`,
        }}
      />
      {!v ? (
        <AbsoluteFill
          style={{ backgroundImage: `linear-gradient(180deg, ${theme.scrim}cc 0%, ${theme.scrim}00 24%)` }}
        />
      ) : null}

      {labels.map((l) => (
        <div
          key={l.key}
          style={{
            position: "absolute",
            ...(l.flip ? { right: width - l.x + 22 } : { left: l.x + 22 }),
            top: l.y - 24,
            opacity: l.pop * (l.strong ? 1 : 0.85),
            transform: `scale(${0.6 + 0.4 * l.pop})`,
            transformOrigin: l.flip ? "100% 50%" : "0% 50%",
            padding: "6px 16px",
            borderRadius: 999,
            backgroundColor: l.strong ? theme.chipBg : `${theme.scrim}cc`,
            color: l.strong ? theme.chipText : theme.text,
            fontSize: v ? 30 : 26,
            fontWeight: 700,
            whiteSpace: "nowrap",
            letterSpacing: "-0.01em",
          }}
        >
          {l.text}
        </div>
      ))}

      <div style={{ opacity: hudOut }}>
        <DayHeader trip={trip} plan={plan} theme={theme} layout={layout} />
        <BrandMark theme={theme} layout={layout} opacity={1} />
      </div>

      {plan.cards.map((c, i) => {
        const from = c.holdStart - 6;
        const dur = c.holdEnd + 8 - from;
        return (
          <Sequence key={c.stop.id} from={from} durationInFrames={dur} premountFor={45}>
            <StopCard
              stop={c.stop}
              index={i}
              total={plan.cards.length}
              duration={dur}
              theme={theme}
              layout={layout}
              days={dayCount(trip)}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}

function orderedStartName(trip: Trip): string {
  return trip.stops.find((s) => s.kind === "start")?.name ?? trip.stops[0]?.name ?? "Start";
}

function orderedEndName(trip: Trip): string {
  return (
    trip.stops.find((s) => s.kind === "end")?.name ??
    orderedStops(trip).at(-1)?.name ??
    "Finish"
  );
}

function Marker({
  proj,
  at,
  scale,
  color,
  ring,
}: {
  proj: GeoProjection;
  at: LonLat;
  scale: number;
  color: string;
  ring: string;
}) {
  const p = proj(at);
  if (!p) return null;
  return (
    <g>
      <circle cx={p[0]} cy={p[1]} r={20 * scale} fill={color} opacity={0.25} />
      <circle cx={p[0]} cy={p[1]} r={10 * scale} fill={color} stroke={ring} strokeWidth={4 * scale} />
    </g>
  );
}

/* ------------------------------------------------------------------------ */
/* Day header                                                                */
/* ------------------------------------------------------------------------ */

function DayHeader({ trip, plan, theme, layout }: SceneProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const v = layout.vertical;
  const total = dayCount(trip);

  const changes = useMemo(() => {
    const out: { day: number; f: number }[] = [{ day: plan.cards[0]?.stop.day ?? 1, f: 0 }];
    for (const c of plan.cards) {
      if (c.stop.day !== out[out.length - 1].day) out.push({ day: c.stop.day, f: c.travelStart });
    }
    if (total !== out[out.length - 1].day && total > out[out.length - 1].day) {
      out.push({ day: total, f: plan.finalTravelStart });
    }
    return out;
  }, [plan, total]);

  let current = changes[0];
  for (const c of changes) if (frame >= c.f) current = c;
  const info = trip.days.find((d) => d.day === current.day);
  const local = frame - current.f;
  const s = spring({ frame: local - (current.f === 0 ? 4 : 0), fps, config: { damping: 15, stiffness: 150 } });

  return (
    <div
      style={{
        position: "absolute",
        left: layout.header.x,
        top: layout.header.y,
        width: v ? layout.header.w - 240 : layout.header.w,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        opacity: s,
        transform: `translateY(${(1 - s) * -30}px)`,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div
          style={{
            padding: "6px 16px",
            borderRadius: 999,
            backgroundColor: theme.chipBg,
            color: theme.chipText,
            fontSize: v ? 28 : 24,
            fontWeight: 800,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          Day {current.day}
          <span style={{ opacity: 0.6 }}> / {total}</span>
        </div>
        {info?.weather ? <WeatherChip weather={info.weather} theme={theme} big={v} /> : null}
      </div>
      {info ? (
        <>
          <div
            style={{
              fontSize: v ? 60 : 52,
              fontFamily: FONT_DISPLAY,
              fontWeight: 800,
              letterSpacing: "-0.005em",
              lineHeight: 1.05,
            }}
          >
            {info.title}
          </div>
          {info.driveKm > 0 ? (
            <div style={{ fontSize: v ? 30 : 26, color: theme.muted, fontWeight: 500 }}>
              {nf.format(Math.round(info.driveKm))} km · {formatDuration(info.driveMin)} driving
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function WeatherChip({ weather, theme, big }: { weather: Weather; theme: VideoTheme; big: boolean }) {
  const Icon = weatherIcon(weather.code);
  const size = big ? 34 : 30;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "6px 16px 6px 12px",
        borderRadius: 999,
        backgroundColor: `${theme.scrim}b3`,
        border: `2px solid ${theme.cardBorder}`,
        fontSize: big ? 28 : 24,
        fontWeight: 700,
      }}
    >
      <Icon width={size} height={size} color={theme.accent} strokeWidth={2.2} />
      <span>
        {Math.round(weather.tMax)}°<span style={{ color: theme.muted }}> / {Math.round(weather.tMin)}°</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Stop card                                                                 */
/* ------------------------------------------------------------------------ */

function StopCard({
  stop,
  index,
  total,
  duration,
  theme,
  layout,
  days,
}: {
  stop: Stop;
  index: number;
  total: number;
  duration: number;
  theme: VideoTheme;
  layout: Layout;
  days: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const v = layout.vertical;
  const enter = spring({ frame, fps, config: { damping: 15, stiffness: 120, mass: 0.8 } });
  const exit = interpolate(frame, [duration - 10, duration], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const sub = (delay: number) => spring({ frame: frame - delay, fps, config: { damping: 18, stiffness: 160 } });
  const photoH = v ? 330 : 380;
  const meta = KIND_META[stop.kind];
  const KindIcon = KIND_ICON[stop.kind];
  const kenBurns = 1.04 + 0.1 * (frame / duration);

  const translate = v
    ? `translate(0px, ${(1 - enter) * 160 + exit * 80}px)`
    : `translate(${(1 - enter) * 180 + exit * 90}px, 0px)`;

  const cardH = v ? layout.panel.h : photoH + 330;
  return (
    <div
      style={{
        position: "absolute",
        left: layout.panel.x,
        top: v ? layout.panel.y : layout.panel.y + (layout.panel.h - cardH) / 2,
        width: layout.panel.w,
        height: cardH,
        borderRadius: 40,
        overflow: "hidden",
        backgroundColor: theme.cardBg,
        border: `2px solid ${theme.cardBorder}`,
        boxShadow: "0 30px 80px rgba(0, 0, 0, 0.45)",
        opacity: enter * (1 - exit),
        transform: `${translate} scale(${0.94 + 0.06 * enter})`,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ position: "relative", height: photoH, overflow: "hidden", flexShrink: 0 }}>
        <StopPhoto stop={stop} scale={kenBurns} height={photoH} theme={theme} width={layout.panel.w} />
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: 120,
            backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0) 0%, ${theme.cardBg} 100%)`,
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 24,
            right: 24,
            padding: "6px 14px",
            borderRadius: 999,
            backgroundColor: "rgba(0,0,0,0.55)",
            color: "#ffffff",
            fontSize: 24,
            fontWeight: 700,
            letterSpacing: "0.06em",
          }}
        >
          {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
        </div>
      </div>
      <div style={{ padding: v ? "8px 44px 40px" : "8px 40px 40px", display: "flex", flexDirection: "column", gap: 14 }}>
        <Reveal s={sub(5)}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                padding: "4px 14px",
                borderRadius: 999,
                backgroundColor: theme.chipBg,
                color: theme.chipText,
                fontSize: 24,
                fontWeight: 800,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
              }}
            >
              Day {stop.day}
              {days > 1 ? <span style={{ opacity: 0.6 }}> / {days}</span> : null}
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 24,
                fontWeight: 700,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: theme.accent,
              }}
            >
              <KindIcon size={24} strokeWidth={2.4} />
              {meta.label}
            </div>
          </div>
        </Reveal>
        <Reveal s={sub(8)}>
          <div
            style={{
              fontSize: v ? 64 : 56,
              fontFamily: FONT_DISPLAY,
              fontWeight: 800,
              letterSpacing: "-0.005em",
              lineHeight: 1.02,
            }}
          >
            {truncate(stop.name.length > 30 ? shortName(stop.name) : stop.name, 34)}
          </div>
        </Reveal>
        {stop.description ? (
          <Reveal s={sub(12)}>
            <div style={{ fontSize: v ? 32 : 28, lineHeight: 1.3, color: theme.muted, fontWeight: 500 }}>
              {truncate(stop.description, v ? 92 : 110)}
            </div>
          </Reveal>
        ) : null}
      </div>
    </div>
  );
}

function Reveal({ s, children }: { s: number; children: ReactNode }) {
  return <div style={{ opacity: s, transform: `translateY(${(1 - s) * 18}px)` }}>{children}</div>;
}

/** Never let a slow photo hold a card (or an export frame) longer than this. */
const IMAGE_BUDGET_MS = 3000;

/**
 * URLs to try for a stop photo, best first. Wikimedia originals can be many MB,
 * so `upload.wikimedia.org` originals are swapped for a 960px thumbnail (with the
 * original as a second try), and tracking query strings are dropped.
 */
export function imageCandidates(url: string | undefined): string[] {
  if (!url) return [];
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return [url];
    u.search = "";
    u.hash = "";
    const clean = u.toString();
    const out: string[] = [];
    const m = /^\/wikipedia\/([^/]+)\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)$/.exec(u.pathname);
    if (u.hostname === "upload.wikimedia.org" && m && /\.(jpe?g|png|webp)$/i.test(m[4])) {
      out.push(`https://upload.wikimedia.org/wikipedia/${m[1]}/thumb/${m[2]}/${m[3]}/${m[4]}/960px-${m[4]}`);
    }
    out.push(clean);
    if (clean !== url) out.push(url);
    return [...new Set(out)];
  } catch {
    return [url];
  }
}

function StopPhoto({
  stop,
  scale,
  height,
  width,
  theme,
}: {
  stop: Stop;
  scale: number;
  height: number;
  width: number;
  theme: VideoTheme;
}) {
  const candidates = useMemo(() => imageCandidates(stop.imageUrl), [stop.imageUrl]);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const src = candidates[attempt];

  // Hard time budget across all attempts: fall back to the gradient card instead of waiting.
  useEffect(() => {
    if (!src || loaded || gaveUp) return;
    const id = setTimeout(() => setGaveUp(true), IMAGE_BUDGET_MS);
    return () => clearTimeout(id);
  }, [src, loaded, gaveUp]);

  const Fallback = KIND_ICON[stop.kind];
  const common: CSSProperties = {
    position: "absolute",
    inset: 0,
    width,
    height,
    transform: `scale(${scale})`,
  };
  if (!src || gaveUp) {
    return (
      <div
        // No photo: the trip's own colours and the kind of stop, drawn large. Never a stock gradient.
        style={{
          ...common,
          backgroundColor: theme.scrim,
          backgroundImage: `linear-gradient(to right, ${theme.cardBorder} 2px, transparent 2px), linear-gradient(to bottom, ${theme.cardBorder} 2px, transparent 2px)`,
          backgroundSize: "96px 96px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Fallback color={theme.accent} size={Math.round(height * 0.4)} strokeWidth={1.4} />
      </div>
    );
  }
  return (
    <Img
      key={src}
      src={src}
      crossOrigin="anonymous"
      maxRetries={0}
      pauseWhenLoading={false}
      delayRenderTimeoutInMilliseconds={IMAGE_BUDGET_MS + 7000}
      onLoad={() => setLoaded(true)}
      onError={() => {
        if (attempt + 1 < candidates.length) setAttempt(attempt + 1);
        else setGaveUp(true);
      }}
      style={{ ...common, objectFit: "cover" }}
    />
  );
}

/* ------------------------------------------------------------------------ */
/* Outro                                                                     */
/* ------------------------------------------------------------------------ */

function OutroScene({ trip, plan, theme, layout }: SceneProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const v = layout.vertical;
  const appear = (delay: number) =>
    spring({ frame: frame - delay, fps, config: { damping: 16, stiffness: 130, mass: 0.8 } });
  const scrim = interpolate(frame, [0, SCENE_OVERLAP + 4], [0, 1], { extrapolateRight: "clamp" });
  const days = dayCount(trip);
  const stops = trip.stops.filter((s) => s.kind !== "start" && s.kind !== "end").length;
  const countries = countryCount(trip);
  const flights = flightSummary(trip);

  const stats = [
    { label: "Distance", value: `${nf.format(Math.round(trip.route.distanceKm))} km` },
    { label: "Behind the wheel", value: formatDuration(trip.route.durationMin) },
    { label: "Per person", value: eur.format(Math.round(trip.costs.perPerson)) },
    { label: "Stops", value: `${stops}` },
  ];

  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          opacity: scrim,
          backgroundImage: v
            ? `linear-gradient(180deg, ${theme.scrim}66 0%, ${theme.scrim}00 30%, ${theme.scrim}d9 50%, ${theme.scrim} 64%)`
            : `linear-gradient(90deg, ${theme.scrim}33 0%, ${theme.scrim}00 30%, ${theme.scrim}e6 60%, ${theme.scrim} 72%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: v ? layout.pad : layout.panel.x - 40,
          right: layout.pad,
          top: v ? 990 : 0,
          bottom: v ? 220 : 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: v ? 22 : 24,
        }}
      >
        <Reveal s={appear(4)}>
          <div
            style={{
              fontSize: v ? 30 : 24,
              fontWeight: 700,
              letterSpacing: "0.22em",
              textTransform: "uppercase",
              color: theme.accent,
            }}
          >
            {days} {days === 1 ? "day" : "days"} · {countries} {countries === 1 ? "country" : "countries"}
          </div>
        </Reveal>
        <Reveal s={appear(7)}>
          <div style={{ fontSize: v ? 64 : 60, fontFamily: FONT_DISPLAY, fontWeight: 800, letterSpacing: "-0.005em", lineHeight: 1.0 }}>
            {trip.title}
          </div>
        </Reveal>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            rowGap: v ? 26 : 22,
            marginTop: 8,
          }}
        >
          {stats.map((s, i) => {
            const a = appear(12 + i * 3);
            return (
              <div
                key={s.label}
                style={{
                  width: "50%",
                  opacity: a,
                  transform: `translateY(${(1 - a) * 24}px)`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <div
                  style={{
                    fontSize: v ? 24 : 20,
                    fontWeight: 700,
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                    color: theme.muted,
                  }}
                >
                  {s.label}
                </div>
                <div
                  style={{
                    fontSize: v ? 56 : 50,
                    fontFamily: FONT_DISPLAY,
                    fontWeight: 800,
                    letterSpacing: "-0.005em",
                    color: i === 2 ? theme.accent : theme.text,
                  }}
                >
                  {s.value}
                </div>
              </div>
            );
          })}
        </div>
        <Reveal s={appear(26)}>
          <div
            style={{
              marginTop: v ? 18 : 14,
              alignSelf: "flex-start",
              padding: v ? "18px 30px" : "14px 26px",
              borderRadius: 999,
              backgroundColor: theme.chipBg,
              color: theme.chipText,
              fontSize: v ? 34 : 28,
              fontFamily: FONT_DISPLAY,
              fontWeight: 800,
              letterSpacing: "-0.005em",
              display: "inline-block",
            }}
          >
            Your next detour is one message away
          </div>
        </Reveal>
        <Reveal s={appear(30)}>
          <div style={{ fontSize: v ? 28 : 22, color: theme.muted, fontWeight: 600 }}>
            {flights ? `Fly ${flights.route}. ` : ""}Planned with{" "}
            <span style={{ color: theme.text, fontWeight: 800 }}>Detour</span>, built on eve
          </div>
        </Reveal>
      </div>
    </AbsoluteFill>
  );
}
