import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import type { BookingResult } from "../lib/hotels";

/** "18–19 Dec" or "30 Dec – 2 Jan". */
function stay(checkin: string, checkout: string): string {
  const fmt = (iso: string, withMonth: boolean) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", withMonth ? { day: "numeric", month: "short", timeZone: "UTC" } : { day: "numeric", timeZone: "UTC" });
  const sameMonth = checkin.slice(0, 7) === checkout.slice(0, 7);
  return sameMonth ? `${fmt(checkin, false)}–${fmt(checkout, true)}` : `${fmt(checkin, true)} – ${fmt(checkout, true)}`;
}

export default defineTool({
  description:
    "Book a hotel offer from search_hotels. The user is always asked to approve in the UI before this runs, " +
    "so call it directly once they've picked an offer (don't ask for confirmation in text too). They pick by hotel name and price; " +
    "use the offerId your search returned for that offer.",
  inputSchema: z.object({
    offerId: z.string(),
    hotelName: z.string(),
    place: z.string(),
    checkin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    checkout: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    totalEur: z.number().positive().describe("Total price shown in the offer."),
    guestFirstName: z.string().default("Detour").describe("The lead guest's first name: a traveller from the trip when you know one."),
    guestLastName: z.string().default("Traveler").describe("The lead guest's surname, when they have given it."),
    guestEmail: z.string().email().default("traveler@example.com").describe("Where the confirmation goes. For a live (charged) booking, ask for it once if you don't have it."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) => {
      const mode = process.env.LITEAPI_KEY
        ? process.env.LITEAPI_KEY.startsWith("sand_")
          ? " (LiteAPI sandbox, no charge)"
          : " — this charges real money"
        : " (demo booking, no charge)";
      return `Book ${input.hotelName} in ${input.place}, ${stay(input.checkin, input.checkout)}, for €${Math.round(input.totalEur)}${mode}?`;
    },
  },
  label: { start: ({ hotelName }) => `Booking ${hotelName}` },
  async execute(input, ctx) {
    const { bookHotel } = await import("../lib/hotels");
    const result = await bookHotel(
      {
        offerId: input.offerId,
        hotelName: input.hotelName,
        checkin: input.checkin,
        checkout: input.checkout,
        firstName: input.guestFirstName,
        lastName: input.guestLastName,
        email: input.guestEmail,
        price: { amount: Math.round(input.totalEur), currency: "EUR" },
        // Stable per approved call, so a retried request can't double-book.
        idempotencyKey: `detour-${ctx.session.id}-${ctx.callId}`,
      },
      ctx.abortSignal,
    );
    return { ...result, place: input.place };
  },
  toModelOutput(r: BookingResult & { place: string }) {
    const mode = r.provider === "demo" ? "SIMULATED demo booking (no LiteAPI key) — say so." : r.sandbox ? "LiteAPI sandbox booking (test, no charge)." : "LIVE booking.";
    return {
      type: "text",
      value: `${mode} Confirmed ${r.hotelName}, ${r.place}, ${r.checkin}→${r.checkout}, €${r.price.amount}, confirmation ${r.confirmationCode}, guest ${r.guest}. The user sees a confirmation card.`,
    };
  },
});
