import tool from "../agent/tools/build_trip";
const input = {
  title: "Old Towns & Alps", tagline: "Four days, three countries, zero regrets", vibe: "mixed",
  startDate: "2026-12-18",
  travelers: [{ name: "Ana" }, { name: "Kuba" }],
  vehicle: { fuel: "petrol" },
  start: { name: "Berlin", lat: 52.52, lon: 13.405 },
  days: [
    { title: "Saxon Switzerland to Prague", stops: [{ name: "Bastei Bridge, Saxon Switzerland", kind: "sight", lat: 50.9619, lon: 14.0736 }], overnight: { name: "Prague", lat: 50.0875, lon: 14.4213 } },
    { title: "Prague to Vienna", stops: [{ name: "Český Krumlov Castle", kind: "sight" }], overnight: { name: "Vienna" } },
    { title: "Lakes", stops: [{ name: "Hallstatt", kind: "sight" }], overnight: { name: "Salzburg" } },
    { title: "Into Bavaria", stops: [{ name: "Neuschwanstein Castle", kind: "sight" }] },
  ],
  end: { name: "Munich" },
};
const t0 = Date.now();
// @ts-expect-error direct call for testing
const out = await tool.execute(input, { abortSignal: new AbortController().signal });
// @ts-expect-error
console.log(tool.toModelOutput(out).value);
console.log("stops with images:", out.trip.stops.filter((s: any) => s.imageUrl).length, "/", out.trip.stops.length, "coords", out.trip.route.coords.length, "ms", Date.now() - t0);
console.log(JSON.stringify(out.trip.days[0].links, null, 1).slice(0, 800));
