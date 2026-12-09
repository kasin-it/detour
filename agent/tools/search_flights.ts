import { defineTool } from "eve/tools";
import { z } from "zod";
import type { FlightLeg } from "../lib/trip";
import { formatDuration } from "../lib/trip";

const place = z.object({
  name: z.string(),
  lat: z.number().describe("Approximate latitude."),
  lon: z.number().describe("Approximate longitude."),
  iata: z.string().length(3).optional().describe("Airport code if the user named one."),
});

export default defineTool({
  description:
    "Plan a flight between two places: nearest airports with scheduled service, flight time, a typical fare band, and prefilled " +
    "Google Flights/Skyscanner links to book. Use for flight-only questions or to compare flying vs driving; for fly-drive trips " +
    "pass `flights` to build_trip instead.",
  inputSchema: z.object({
    from: place,
    to: place,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    passengers: z.number().int().min(1).max(9).default(1),
  }),
  label: { start: ({ from, to }) => `Checking flights, ${from.name} to ${to.name}` },
  async execute(input) {
    const { planFlight } = await import("../lib/flights");
    const { haversineKm } = await import("../lib/geo");
    const legs: FlightLeg[] = [
      await planFlight({ from: input.from, to: input.to, date: input.date, passengers: input.passengers, direction: input.returnDate ? "outbound" : "oneway" }),
    ];
    if (input.returnDate) {
      legs.push(await planFlight({ from: input.to, to: input.from, date: input.returnDate, passengers: input.passengers, direction: "return" }));
    }
    const roadKm = Math.round(haversineKm(input.from, input.to) * 1.25);
    return { legs, driveEstimate: { km: roadKm, durationMin: Math.round((roadKm / 85) * 60) } };
  },
  toModelOutput({ legs, driveEstimate }: { legs: FlightLeg[]; driveEstimate: { km: number; durationMin: number } }) {
    return {
      type: "text",
      value: [
        "Shown to the user as flight cards with booking links. Fares are typical bands, not live prices.",
        ...legs.map(
          (f) =>
            `${f.direction}: ${f.from.iata} (${f.from.name}) → ${f.to.iata} (${f.to.name})${f.date ? ` on ${f.date}` : ""}, ${f.distanceKm} km, ~${formatDuration(f.durationMin)} gate to gate, €${f.farePerPerson.low}–${f.farePerPerson.high}/person.`,
        ),
        `Driving instead: ~${driveEstimate.km} km, ~${formatDuration(driveEstimate.durationMin)}.`,
      ].join("\n"),
    };
  },
});
