// Runs build_trip, with no model, on a round trip with a different road home, an out-and-back, or a one-way drive.
// usage: npx jiti scripts/preview-trip.ts <loop|same|oneway> [out.json]
// The /preview page reads its trips from apps/web/app/preview/fixtures/trip-<name>.json; pass that path to refresh one.
import { writeFileSync } from "node:fs";
import tool from "../agent/tools/build_trip";

const SCENARIOS: Record<string, unknown> = {
  loop: {
    title: "Bavarian Alps & Lakes", tagline: "Three days of lakes, peaks and one fairytale castle", vibe: "alpine",
    startDate: "2026-12-18",
    travelers: [{ name: "Ana", budgetEur: 350 }, { name: "Kuba", budgetEur: 350 }],
    vehicle: { fuel: "petrol" },
    wayBack: "different",
    start: { name: "Munich, Germany", lat: 48.1374, lon: 11.5755 },
    days: [
      { title: "Lakes under the Zugspitze", stops: [{ name: "Walchensee, Kochel am See, Germany", kind: "sight", lat: 47.59, lon: 11.34, durationMin: 60, note: "Turquoise water under the Herzogstand; walk the shore from Urfeld." }, { name: "Eibsee, Grainau, Germany", kind: "sight", lat: 47.456, lon: 10.973, durationMin: 90 }], overnight: { name: "Garmisch-Partenkirchen, Germany", lat: 47.4917, lon: 11.0955 } },
      { title: "Passion plays and a fairytale", stops: [{ name: "Oberammergau, Germany", kind: "sight", lat: 47.597, lon: 11.066, durationMin: 45 }, { name: "Neuschwanstein Castle, Schwangau, Germany", kind: "sight", lat: 47.5576, lon: 10.7498, durationMin: 150 }], overnight: { name: "Füssen, Germany", lat: 47.5709, lon: 10.7 } },
      { title: "Home by the lake", stops: [{ name: "Wieskirche, Steingaden, Germany", kind: "sight", lat: 47.6811, lon: 10.9003, durationMin: 40 }, { name: "Fischerei Sebald, Starnberg, Germany", kind: "food", lat: 47.997, lon: 11.343, durationMin: 60, note: "Smoked whitefish on the lakeshore before the last stretch." }] },
    ],
  },
  same: {
    title: "Prague and Back", tagline: "Two days, one bridge, the same road home", vibe: "city",
    startDate: "2026-12-12",
    travelers: [{ name: "Traveler 1" }, { name: "Traveler 2" }],
    vehicle: { fuel: "diesel" },
    wayBack: "same",
    start: { name: "Berlin, Germany", lat: 52.52, lon: 13.405 },
    days: [
      { title: "South to Prague", stops: [{ name: "Bastei Bridge, Lohmen, Germany", kind: "sight", lat: 50.9619, lon: 14.0736 }], overnight: { name: "Prague, Czechia", lat: 50.0875, lon: 14.4213 } },
      { title: "Old town, then home", stops: [{ name: "Charles Bridge, Prague, Czechia", kind: "sight", lat: 50.0865, lon: 14.4114 }] },
    ],
  },
  oneway: {
    title: "Old Towns & Alps", tagline: "Three days, three countries, zero regrets", vibe: "mixed",
    startDate: "2026-12-18",
    travelers: [{ name: "Ana" }, { name: "Kuba" }],
    vehicle: { fuel: "petrol" },
    start: { name: "Berlin, Germany", lat: 52.52, lon: 13.405 },
    days: [
      { title: "Saxon Switzerland to Prague", stops: [{ name: "Bastei Bridge, Lohmen, Germany", kind: "sight", lat: 50.9619, lon: 14.0736 }], overnight: { name: "Prague, Czechia", lat: 50.0875, lon: 14.4213 } },
      { title: "Bohemia to the Danube", stops: [{ name: "Český Krumlov Castle, Český Krumlov, Czechia", kind: "sight", lat: 48.8127, lon: 14.3175 }], overnight: { name: "Salzburg, Austria", lat: 47.8095, lon: 13.055 } },
      { title: "Into Bavaria", stops: [{ name: "Herreninsel, Chiemsee, Germany", kind: "sight", lat: 47.86, lon: 12.4 }] },
    ],
    end: { name: "Munich, Germany", lat: 48.1374, lon: 11.5755 },
  },
};
const name = process.argv[2] ?? "loop";
const t0 = Date.now();
// @ts-expect-error direct call for testing
const out = await tool.execute(SCENARIOS[name], { abortSignal: new AbortController().signal });
// @ts-expect-error
console.log(tool.toModelOutput(out).value);
const t = out.trip;
console.log("coords", t.route.coords.length, "dayEnds", t.route.dayEnds, "wayBack", JSON.stringify(t.wayBack), "driveHome", JSON.stringify(t.driveHome), "ms", Date.now() - t0);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(out.trip));
