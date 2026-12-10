// Runs build_trip, with no model, on a fly-drive, including a stop whose coordinates are deliberately wrong.
// usage: npx jiti scripts/preview-flydrive.ts <out.json>
// The /preview page reads this trip from apps/web/app/preview/fixtures/trip-flydrive.json.
import { writeFileSync } from "node:fs";
import tool from "../agent/tools/build_trip";
const input = {
  title: "Portugal’s Atlantic Coast", tagline: "From Lisbon’s cliffs to Algarve coves, with the wild Atlantic beside you.", vibe: "coast",
  startDate: "2027-05-14",
  travelers: [{ name: "Ola", budgetEur: 1100 }, { name: "Marek", budgetEur: 1000 }, { name: "Zosia" }],
  vehicle: { fuel: "petrol" },
  start: { name: "Lisbon Airport, Lisbon", lat: 38.7742, lon: -9.1342 },
  days: [
    { title: "Lisbon to the Alentejo coast", stops: [{ name: "Cabo Espichel, Sesimbra", kind: "sight", lat: 38.4153, lon: -9.2167, durationMin: 45, note: "A headland with a ruined sanctuary and nothing between us and America." }, { name: "Setúbal waterfront, Setúbal", kind: "food", lat: 38.5215, lon: -8.8932, durationMin: 60, note: "Choco frito for lunch before the coast road." }], overnight: { name: "Sines, Portugal", lat: 37.9561, lon: -8.8698 } },
    { title: "Wild beaches to the Algarve", stops: [{ name: "Porto Covo, Sines", kind: "sight", lat: 37.8517, lon: -8.7921, durationMin: 45 }, { name: "Vila Nova de Milfontes, Odemira", kind: "sight", lat: 37.7239, lon: -8.7822, durationMin: 60 }, { name: "Zambujeira do Mar, Odemira", kind: "sight", lat: 37.5247, lon: -8.7858, durationMin: 45 }], overnight: { name: "Lagos, Portugal", lat: 37.1028, lon: -8.6730 } },
    { title: "Golden cliffs and sea caves", stops: [{ name: "Ponta da Piedade, Lagos", kind: "sight", lat: 37.0807, lon: -8.6694, durationMin: 60 }, { name: "Benagil Cave, Lagoa", kind: "sight", lat: 36.441, lon: -8.424, durationMin: 90 }, { name: "Carvoeiro Boardwalk, Carvoeiro", kind: "sight", lat: 37.0949, lon: -8.4637, durationMin: 45 }], overnight: { name: "Lagos, Portugal", lat: 37.1028, lon: -8.6730 } },
    { title: "Cape Sagres and the wild west", stops: [{ name: "Sagres Fortress, Sagres", kind: "sight", lat: 37.0005, lon: -8.9478, durationMin: 60 }, { name: "Cabo de São Vicente, Sagres", kind: "sight", lat: 37.0229, lon: -8.9965, durationMin: 40 }, { name: "Praia da Arrifana, Aljezur", kind: "sight", lat: 37.2944, lon: -8.8645, durationMin: 60 }], overnight: { name: "Odeceixe, Aljezur", lat: 37.4337, lon: -8.7704 } },
    { title: "Back to Lisbon inland", stops: [{ name: "Alcácer do Sal, Portugal", kind: "sight", lat: 38.3725, lon: -8.5135, durationMin: 45 }] },
  ],
  end: { name: "Lisbon Airport, Lisbon", lat: 38.7742, lon: -9.1342 },
  flights: { flyInFrom: { name: "Warsaw", lat: 52.2297, lon: 21.0122 }, flyHomeTo: { name: "Warsaw", lat: 52.2297, lon: 21.0122 } },
};
// @ts-expect-error direct call for testing
const out = await tool.execute(input, { abortSignal: new AbortController().signal });
// @ts-expect-error
console.log(tool.toModelOutput(out).value);
console.log(out.warnings, out.trip.stops.map((s: any) => `${s.id}:${s.imageUrl ? "img" : "-"}`).join(" "));
writeFileSync(process.argv[2]!, JSON.stringify(out.trip));
