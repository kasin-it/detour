/**
 * Natural Earth country shapes (world-atlas, 1:50m) trimmed to Europe and its
 * surroundings, prepared once per module load. Bundled with the video code so
 * rendering needs no network.
 */
import { geoBounds, geoMercator, type GeoProjection } from "d3-geo";
import type { Feature, FeatureCollection, MultiLineString } from "geojson";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import atlas from "world-atlas/countries-50m.json";
import type { BBox } from "./plan";

type CountryProps = { name: string };

const topology = atlas as unknown as Topology<{ countries: GeometryCollection<CountryProps> }>;

// Generous Europe + Mediterranean window; anything outside is never on screen.
const WINDOW = { x0: -35, y0: 22, x1: 65, y1: 75 };

function inWindow(f: Feature): boolean {
  const [[x0, y0], [x1, y1]] = geoBounds(f);
  if (y1 < WINDOW.y0 || y0 > WINDOW.y1) return false;
  if (x0 > x1) return true; // crosses the antimeridian (Russia): keep
  return !(x1 < WINDOW.x0 || x0 > WINDOW.x1);
}

let cache: {
  countries: Feature[];
  borders: MultiLineString;
} | null = null;

export function getEuropeGeo() {
  if (cache) return cache;
  const all = feature(topology, topology.objects.countries) as FeatureCollection<
    GeoJSON.Geometry,
    CountryProps
  >;
  const countries = all.features.filter(inWindow);
  const borders = mesh(topology, topology.objects.countries, (a, b) => a !== b);
  cache = { countries, borders };
  return cache;
}

const ALIASES: Record<string, string> = {
  "czech republic": "czechia",
  "united kingdom": "united kingdom",
  uk: "united kingdom",
  "bosnia and herzegovina": "bosnia and herz.",
  "north macedonia": "macedonia",
};

export function normaliseCountry(name: string): string {
  const n = name.trim().toLowerCase();
  return ALIASES[n] ?? n;
}

/** Mercator projection fitting `bbox` into the focus rectangle; returns center + scale for interpolation. */
export function fitView(
  bbox: BBox,
  focus: [[number, number], [number, number]],
): { lon: number; lat: number; logScale: number; cx: number; cy: number } {
  const [[x0, y0], [x1, y1]] = bbox;
  const proj = geoMercator().fitExtent(focus, {
    type: "MultiPoint",
    coordinates: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
  });
  const cx = (focus[0][0] + focus[1][0]) / 2;
  const cy = (focus[0][1] + focus[1][1]) / 2;
  const [lon, lat] = proj.invert?.([cx, cy]) ?? [(x0 + x1) / 2, (y0 + y1) / 2];
  const logScale = Math.log(proj.scale());
  if (![lon, lat, logScale].every(Number.isFinite)) {
    // Degenerate box (zero size / bad input): centre on it at a regional zoom.
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    return {
      lon: Number.isFinite(mx) ? mx : 10,
      lat: Number.isFinite(my) ? my : 50,
      logScale: Math.log(3000),
      cx,
      cy,
    };
  }
  return { lon, lat, logScale, cx, cy };
}

/** Projection placing `view.lon/lat` at screen point `view.cx/cy`. */
export function makeProjection(
  view: { lon: number; lat: number; logScale: number; cx: number; cy: number },
  size: { width: number; height: number },
): GeoProjection {
  return geoMercator()
    .scale(Math.exp(view.logScale))
    .center([view.lon, view.lat])
    .translate([view.cx, view.cy])
    .clipExtent([
      [-40, -40],
      [size.width + 40, size.height + 40],
    ]);
}
