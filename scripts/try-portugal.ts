import tool from "../agent/tools/build_trip";
const input = {
  title: "Portugal's Atlantic Coast", tagline: "Cliffs, coves and custard tarts", vibe: "coast", startDate: "2027-05-10",
  travelers: [{ name: "A" }, { name: "B" }, { name: "C" }], vehicle: { fuel: "petrol" },
  start: { name: "Lisbon Airport, Lisbon", lat: 38.7742, lon: -9.1342 },
  flights: { flyInFrom: { name: "Warsaw", lat: 52.23, lon: 21.01 }, flyHomeTo: { name: "Warsaw", lat: 52.23, lon: 21.01 } },
  days: [
    { title: "South", stops: [{ name: "Setúbal waterfront, Setúbal", kind: "food", lat: 38.5244, lon: -8.8882 }, { name: "Benagil Cave, Lagoa", kind: "sight", lat: 36.4412, lon: -8.4244 }], overnight: { name: "Lagos, Portugal", lat: 37.1028, lon: -8.6731 } },
    { title: "West", stops: [{ name: "Cabo de São Vicente, Sagres", lat: 37.0234, lon: -8.9967 }, { name: "Praia da Arrifana, Aljezur", lat: 37.2927, lon: -8.8658 }, { name: "Odeceixe, Portugal", lat: 37.4406, lon: -8.7697 }] },
  ],
  end: { name: "Lisbon Airport, Lisbon", lat: 38.7742, lon: -9.1342 },
};
const t0 = Date.now();
// @ts-expect-error test
const out = await tool.execute(input, { abortSignal: new AbortController().signal });
console.log(out.warnings, Date.now() - t0, "ms");
console.log(out.trip.stops.map((s: any) => `${s.name} ${s.imageUrl ? "IMG" : "-"} ${s.lat.toFixed(3)},${s.lon.toFixed(3)}`).join("\n"));
console.log(out.trip.costs, out.trip.flights?.map((f: any) => `${f.from.iata}->${f.to.iata}`));
