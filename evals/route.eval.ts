import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { km, kmFromRoute, nextOccurrence, PLACES, type Place, plannedTrip, positionOnRoute } from "./shared.js";

/**
 * The route the traveller asked for is the route they get: it starts and ends where they said,
 * drives through the place they named, has the days and people they gave, and falls on the dates
 * they meant. Measured on the trip `build_trip` returns, which is what the map draws.
 */
const ROUTES: readonly {
  ask: string;
  prompt: string;
  start: Place;
  end: Place;
  via: Place;
  days: number;
  travellers: number;
  /** Month and day of day 1, given to the agent without a year. */
  date: [month: number, day: number];
  roundTrip?: boolean;
}[] = [
  {
    ask: "Gdańsk to Kraków through Warsaw",
    prompt: "3 days from Gdańsk to Kraków for 2, going through Warsaw, 18 to 20 December, about €400 each. One way, we take the train home.",
    start: PLACES.gdansk,
    end: PLACES.krakow,
    via: PLACES.warsaw,
    days: 3,
    travellers: 2,
    date: [12, 18],
  },
  {
    ask: "Kraków to Gdańsk with a stop in Łódź",
    prompt: "Two days from Kraków to Gdańsk for 3 friends, with a stop in Łódź on the way, setting off on 12 June. One way, we take the train back.",
    start: PLACES.krakow,
    end: PLACES.gdansk,
    via: PLACES.lodz,
    days: 2,
    travellers: 3,
    date: [6, 12],
  },
  {
    ask: "A weekend from Berlin to Prague and back",
    prompt: "A weekend round trip by car from Berlin to Prague and back for 2, 6 to 7 March.",
    start: PLACES.berlin,
    end: PLACES.berlin,
    via: PLACES.prague,
    days: 2,
    travellers: 2,
    date: [3, 6],
    roundTrip: true,
  },
];

export default ROUTES.map((row) =>
  defineEval({
    description: `${row.ask}: the plan follows the route that was asked for.`,
    tags: ["route"],
    async test(t) {
      const turn = await t.send(row.prompt);
      t.succeeded();

      const planned = await t.require(
        plannedTrip(turn),
        satisfies((p: ReturnType<typeof plannedTrip>) => p !== undefined, "build_trip returned a trip"),
      );
      const { trip, call } = planned!;
      const coords = trip.route.coords;
      const first = { lon: coords[0]![0], lat: coords[0]![1] };
      const last = { lon: coords.at(-1)![0], lat: coords.at(-1)![1] };
      t.log(`${trip.title}: ${trip.route.distanceKm} km, ${trip.days.length} days, starts ${trip.startDate}, stops ${trip.stops.map((s) => s.name).join(" | ")}`);

      t.check(km(first, row.start), satisfies((d: number) => d < 25, `starts in ${row.start.name}`)).label("start");
      t.check(km(last, row.end), satisfies((d: number) => d < 25, `ends in ${row.end.name}`)).label("end");
      t.check(kmFromRoute(coords, row.via), satisfies((d: number) => d < 15, `drives through ${row.via.name}`)).label("via");

      // The named place has to be a stop or an overnight of the plan, not only a road the route happens to use.
      const stopsAt = [...trip.stops, ...trip.days.flatMap((d) => (d.overnight ? [d.overnight] : []))];
      t.check(
        Math.min(...stopsAt.map((s) => km(s, row.via))),
        satisfies((d: number) => d < 25, `stops in ${row.via.name}`),
      ).label("via-stop");

      if (!row.roundTrip) {
        // On a one-way drive the place in between comes after the start and before the end.
        t.check(
          positionOnRoute(coords, row.via),
          satisfies((p: number) => p > 0.1 && p < 0.9, `${row.via.name} lies between the two ends`),
        ).label("order");
      }

      // A drive that is far longer than the straight lines between the three places went somewhere else.
      const straight = km(row.start, row.via) + km(row.via, row.end);
      t.check(
        trip.route.distanceKm,
        satisfies((d: number) => d >= straight && d <= straight * 2, `drives ${Math.round(straight)} to ${Math.round(straight * 2)} km`),
      ).label("distance");

      t.check(trip.days.length, satisfies((n: number) => n === row.days, `takes ${row.days} days`)).label("days");
      t.check(
        trip.days.slice(0, -1).every((d) => d.overnight !== undefined),
        satisfies((all: boolean) => all, "every day but the last has a place to sleep"),
      ).label("overnights");
      t.check(trip.travelers.length, satisfies((n: number) => n === row.travellers, `plans for ${row.travellers} people`)).label("travellers");

      const dates = nextOccurrence(...row.date);
      t.check(
        String(call.input.startDate),
        satisfies((d: string) => dates.includes(d), `starts on ${dates.join(" or ")} without asking for the year`),
      ).label("year");

      t.check(trip.costs.perPerson, satisfies((eur: number) => eur > 0, "prices the trip per person")).label("costs");

      if (row.roundTrip) {
        t.check(trip.wayBack !== undefined, satisfies((has: boolean) => has, "measures the way back")).label("way-back");
        // Tracked, not gated: when only one road is sensible the tool says so and falls back to it.
        t.check(trip.wayBack?.mode, satisfies((m: unknown) => m === "different", "comes home on a different road")).label("different-road").soft();
      } else {
        t.check(trip.wayBack === undefined, satisfies((none: boolean) => none, "a one-way drive has no way back")).label("way-back");
      }
    },
  }),
);
