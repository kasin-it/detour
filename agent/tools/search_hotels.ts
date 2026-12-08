import { defineTool } from "eve/tools";
import { z } from "zod";
import type { HotelSearch } from "../lib/hotels";

export default defineTool({
  description:
    "Find bookable hotels near an overnight stop for given dates. Returns offers with an offerId to pass to book_hotel. " +
    "The user sees the offers as cards; reply with a short comparison of the best 2-3.",
  inputSchema: z.object({
    place: z.string().describe("Name of the overnight town, for display."),
    lat: z.number(),
    lon: z.number(),
    checkin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    nights: z.number().int().min(1).max(14).default(1),
    adults: z.number().int().min(1).max(12),
    maxTotalEur: z.number().positive().optional().describe("Max total price for the whole stay."),
  }),
  label: { start: ({ place }) => `Finding hotels in ${place}` },
  async execute(input, ctx) {
    const { searchHotels } = await import("../lib/hotels");
    const { addDays, bookingComLink } = await import("../lib/links");
    const checkout = addDays(input.checkin, input.nights);
    const result = await searchHotels(
      { lat: input.lat, lon: input.lon, checkin: input.checkin, checkout, adults: input.adults, maxPrice: input.maxTotalEur, limit: 4 },
      ctx.abortSignal,
    );
    return { place: input.place, ...result, bookingComUrl: bookingComLink(input.place, input.checkin, input.adults, input.lat, input.lon).url };
  },
  toModelOutput(out: HotelSearch & { place: string; bookingComUrl: string }) {
    const mode =
      out.provider === "demo"
        ? "DEMO MODE: real hotels from OpenStreetMap, prices are estimates, bookings are simulated (no LiteAPI key configured). Tell the user, and point to the Booking.com link for a real purchase."
        : out.sandbox
          ? "LiteAPI SANDBOX: real inventory, bookings are test bookings (no charge)."
          : "LiteAPI LIVE: bookings are real and charged.";
    if (out.offers.length === 0) {
      return { type: "text", value: `${mode}\nNo hotels found near ${out.place} for ${out.checkin}→${out.checkout}. Suggest the Booking.com link: ${out.bookingComUrl}` };
    }
    return {
      type: "text",
      value: [
        mode,
        `${out.offers.length} offers near ${out.place}, ${out.checkin}→${out.checkout}, ${out.adults} adults (shown to the user as cards):`,
        ...out.offers.map(
          (o, i) =>
            `${i + 1}. ${o.hotelName}${o.stars ? ` ${o.stars}★` : ""}, ${o.distanceKm} km from centre, ${o.roomName}${o.boardName ? `, ${o.boardName}` : ""}, ${o.refundable ? "refundable" : "non-refundable"}, €${o.price.amount} total${o.rating ? `, rating ${o.rating}` : ""}. offerId=${o.offerId}`,
        ),
      ].join("\n"),
    };
  },
});
