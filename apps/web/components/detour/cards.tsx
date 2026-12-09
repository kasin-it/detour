"use client";

import { ArrowUpRight, Check, CircleCheck, Star, TriangleAlert } from "lucide-react";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import type { BookingResult, HotelOffer, HotelSearch } from "../../../../agent/lib/hotels";
import type { FlightLeg, Trip } from "../../../../agent/lib/trip";
import { placeLabel } from "../../../../agent/lib/trip";
import type { Split } from "../../../../agent/tools/split_costs";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FlightsCard } from "./flights-card";
import { DetourSendContext } from "./send-context";
import { TripInStream } from "./trip-in-stream";

export { DetourSendContext };

/** Rich rendering for Detour's tools, keyed by tool name. Returns null for anything else. */
export function DetourToolCard({ name, output }: { name: string; output: unknown }) {
  if (output === undefined || output === null) return null;
  switch (name) {
    case "build_trip": {
      const { trip, warnings } = output as { trip?: Trip; warnings?: string[] };
      return trip ? <TripInStream trip={trip} warnings={warnings} /> : null;
    }
    case "search_hotels":
      return <HotelsCard search={output as HotelSearch & { place: string; bookingComUrl: string }} />;
    case "book_hotel":
      return <BookingCard booking={output as BookingResult & { place: string }} />;
    case "search_flights":
      return <FlightsCard legs={(output as { legs: FlightLeg[] }).legs} />;
    case "split_costs":
      return <SplitCard split={output as Split} />;
    default:
      return null;
  }
}

export const RICH_TOOLS = new Set(["build_trip", "search_hotels", "book_hotel", "search_flights", "split_costs"]);

/* Stays */

function HotelsCard({ search }: { search: HotelSearch & { place: string; bookingComUrl: string } }) {
  const send = useContext(DetourSendContext);
  const place = placeLabel(search.place).name;
  const nights = nightsBetween(search.checkin, search.checkout);
  const when = [
    shortDateRange(search.checkin, search.checkout),
    nights ? count(nights, "night") : undefined,
    count(search.adults, "adult"),
  ]
    .filter(Boolean)
    .join(", ");
  const lead = search.offers.some((offer) => offer.imageUrl)
    ? "photo"
    : search.offers.some((offer) => offer.rating)
      ? "rating"
      : "none";

  return (
    <section
      aria-label={`Stays in ${place}`}
      // The rows lay themselves out by the card's own width: it is narrow in the chat rail on a wide screen.
      className="not-prose @container/stays overflow-hidden rounded-lg border bg-card text-card-foreground"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h3 className="font-display font-bold text-xl leading-tight">Stays in {place}</h3>
          <p className="text-muted-foreground text-sm">{when}</p>
        </div>
        <ModeBadge provider={search.provider} sandbox={search.sandbox} what="search" />
      </header>
      {search.offers.length === 0 ? (
        <div className="border-t px-4 py-4 text-sm">
          <p className="font-medium">No rooms came back for those dates.</p>
          <p className="text-muted-foreground">Try the Booking.com search instead.</p>
          <Button asChild className="mt-3 text-motorway hover:text-motorway" size="sm" variant="outline">
            <a href={search.bookingComUrl} rel="noreferrer" target="_blank">
              Search {place} on Booking.com
              <ArrowUpRight />
            </a>
          </Button>
        </div>
      ) : (
        <>
          <ul className="divide-y border-t">
            {search.offers.map((offer, index) => (
              <HotelOfferCard
                key={offer.offerId}
                lead={lead}
                nights={nights}
                offer={offer}
                onPick={
                  send
                    ? () => send(`Book ${offer.hotelName} for €${offer.price.amount}.`)
                    : undefined
                }
                top={index === 0 && search.offers.length > 1}
              />
            ))}
          </ul>
          <p className="border-t px-4 py-3 text-muted-foreground text-sm">
            {search.provider === "demo" ? "Demo prices are estimates. " : null}
            <a
              className="inline-flex items-center gap-1 rounded-sm font-medium text-motorway underline decoration-motorway/40 underline-offset-[3px] outline-none hover:decoration-motorway focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              href={search.bookingComUrl}
              rel="noreferrer"
              target="_blank"
            >
              Compare live prices on Booking.com
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
          </p>
        </>
      )}
    </section>
  );
}

/** One offer as a row. Offers rarely carry a photo, so the row is whole without one. */
function HotelOfferCard({
  lead,
  nights,
  offer,
  onPick,
  top,
}: {
  lead: "photo" | "rating" | "none";
  nights?: number;
  offer: HotelOffer;
  onPick?: () => void;
  top: boolean;
}) {
  const room = [offer.roomName, offer.boardName ? lowerFirst(offer.boardName) : undefined].filter(Boolean).join(", ");
  const rating = offer.rating ? (
    <span
      aria-label={`Guest rating ${offer.rating} out of 10`}
      className={cn(
        "flex h-7 w-11 items-center justify-center rounded-[5px] border border-foreground/70 bg-card font-display font-bold text-base tabular-nums leading-none",
        offer.imageUrl && "absolute -bottom-2 -left-2",
      )}
      role="img"
    >
      {offer.rating.toFixed(1)}
    </span>
  ) : null;

  return (
    <li
      className={cn(
        "grid gap-x-3 gap-y-3 px-4 py-4 @lg/stays:gap-x-4",
        lead === "none"
          ? "grid-cols-1 @lg/stays:grid-cols-[minmax(0,1fr)_auto]"
          : "grid-cols-[auto_minmax(0,1fr)] @lg/stays:grid-cols-[auto_minmax(0,1fr)_auto]",
      )}
    >
      {lead === "none" ? null : (
        <div className={cn(lead === "photo" ? "w-16 @lg/stays:w-20" : "w-11")}>
          {/* The rating hangs off the photo's corner, so the box it is placed in is the photo's own. */}
          <div className={cn("relative", offer.imageUrl && "size-16 @lg/stays:size-20")}>
            {offer.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img alt="" className="size-full rounded-md bg-muted object-cover" loading="lazy" src={offer.imageUrl} />
            ) : null}
            {rating}
          </div>
        </div>
      )}
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-base leading-snug">{offer.hotelName}</span>
          {offer.stars ? (
            <span
              aria-label={`${offer.stars}-star hotel`}
              className="inline-flex items-center gap-px text-muted-foreground"
              role="img"
            >
              {Array.from({ length: offer.stars }, (_, i) => (
                <Star aria-hidden="true" className="size-3 fill-current" key={i} />
              ))}
            </span>
          ) : null}
          {top ? (
            <span className="rounded-[5px] border px-1.5 py-px text-muted-foreground text-xs">Top pick</span>
          ) : null}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground text-sm">
          <span>{distanceFromCentre(offer.distanceKm)}</span>
          <span>{room}</span>
          {offer.refundable === undefined ? null : offer.refundable ? (
            <span className="inline-flex items-center gap-1 text-foreground">
              <Check aria-hidden="true" className="size-3.5" />
              Free cancellation
            </span>
          ) : (
            <span>Non-refundable</span>
          )}
        </p>
      </div>
      {/* In a narrow card the price and its button take a row of their own, under the photo and the facts. */}
      <div
        className={cn(
          "col-span-full flex items-end justify-between gap-3 @lg/stays:col-span-1 @lg/stays:row-start-1 @lg/stays:flex-col @lg/stays:items-end",
          lead === "none" ? "@lg/stays:col-start-2" : "@lg/stays:col-start-3",
        )}
      >
        <p className="@lg/stays:text-right">
          <span className="block font-display font-bold text-2xl tabular-nums leading-none">{money(offer.price)}</span>
          <span className="text-muted-foreground text-xs">{nights ? `total for ${count(nights, "night")}` : "total"}</span>
        </p>
        {onPick ? (
          <Button
            aria-label={`Book this room at ${offer.hotelName}`}
            onClick={onPick}
            size="sm"
            variant={top ? "default" : "outline"}
          >
            Book this room
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** A confirmed booking: a ticket in scenic green, with the code and the price on the stub. */
function BookingCard({ booking }: { booking: BookingResult & { place: string } }) {
  return (
    <article
      aria-label={`Booked: ${booking.hotelName}`}
      className="not-prose overflow-hidden rounded-lg border bg-card text-card-foreground"
    >
      <div className="bg-scenic-soft px-4 pt-3 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <p className="flex items-center gap-1.5 font-semibold text-sm">
            <CircleCheck aria-hidden="true" className="size-4 text-scenic" />
            Booked
          </p>
          <ModeBadge provider={booking.provider} sandbox={booking.sandbox} what="booking" />
        </div>
        <h3 className="mt-2 font-display font-bold text-2xl leading-tight">{booking.hotelName}</h3>
        <TicketFacts
          className="mt-2"
          rows={[
            { label: "Place", value: placeLabel(booking.place).name },
            { label: "Dates", value: stayDates(booking.checkin, booking.checkout) },
            ...(guestName(booking.guest) ? [{ label: "Guest", value: guestName(booking.guest) }] : []),
          ]}
        />
      </div>
      <div className="ticket-perforation" />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-4 py-3">
        <p className="text-muted-foreground text-xs">
          Confirmation code
          <span className="block select-all font-display font-bold text-foreground text-xl tracking-wider">
            {booking.confirmationCode}
          </span>
        </p>
        <p className="font-display font-bold text-2xl tabular-nums leading-none">{money(booking.price)}</p>
      </div>
    </article>
  );
}

/** The label and value rows on a ticket's body. */
export function TicketFacts({
  className,
  rows,
}: {
  className?: string;
  rows: readonly { label: string; value: ReactNode }[];
}) {
  return (
    <dl className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5 text-sm", className)}>
      {rows.map((row) => (
        <Fragment key={row.label}>
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="[overflow-wrap:anywhere]">{row.value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/* Cost split */

function SplitCard({ split }: { split: Split }) {
  const items = split.items.slice(0, 6).map((item) => `${item.label} ${euro(item.amountEur)}`);
  if (split.items.length > 6) items.push(`${split.items.length - 6} more`);
  return (
    <section aria-label="Cost split" className="not-prose overflow-hidden rounded-lg border bg-card text-card-foreground">
      <header className="flex items-start justify-between gap-4 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h3 className="font-display font-bold text-xl leading-tight">Cost split</h3>
          <p className="text-muted-foreground text-sm">{items.join(", ")}</p>
        </div>
        <p className="shrink-0 text-right">
          <span className="block font-display font-bold text-2xl tabular-nums leading-none">{euro(split.total)}</span>
          <span className="text-muted-foreground text-xs">total</span>
        </p>
      </header>
      <ul className="divide-y border-t">
        {split.people.map((person) => (
          <li className="flex items-center justify-between gap-4 px-4 py-3" key={person.name}>
            <div className="min-w-0">
              <p className="font-semibold">{person.name}</p>
              <p className="flex flex-wrap gap-x-3 text-sm">
                <BudgetStatus person={person} />
                {person.paid > 0 ? (
                  <span className="text-muted-foreground">Paid {euro(person.paid)} up front</span>
                ) : null}
              </p>
            </div>
            <p className="shrink-0 font-display font-bold text-xl tabular-nums">{euro(Math.round(person.share))}</p>
          </li>
        ))}
      </ul>
      {split.transfers.length ? (
        <div className="border-t px-4 py-3 text-sm">
          <h4 className="font-semibold">Settle up</h4>
          <ul className="mt-0.5">
            {split.transfers.map((transfer) => (
              <li key={`${transfer.from}-${transfer.to}`}>
                {isMe(transfer.from) ? "You pay" : `${transfer.from} pays`} {isMe(transfer.to) ? "you" : transfer.to}{" "}
                <span className="font-semibold tabular-nums">{euro(transfer.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function BudgetStatus({ person }: { person: Split["people"][number] }) {
  if (person.budget === undefined) return null;
  if (!person.overBudget) {
    return (
      <span className="inline-flex items-center gap-1 text-scenic">
        <Check aria-hidden="true" className="size-3.5" />
        Within the {euro(person.budget)} budget
      </span>
    );
  }
  const over = person.share - person.budget;
  return (
    <span className="inline-flex items-center gap-1 text-stop">
      <TriangleAlert aria-hidden="true" className="size-3.5" />
      {euro(over < 1 ? Math.round(over * 100) / 100 : Math.round(over))} over the {euro(person.budget)} budget
    </span>
  );
}

function isMe(name: string): boolean {
  return /^(me|myself|i|you)$/i.test(name.trim());
}

/* Demo, sandbox or live: said plainly wherever money shows. */

type Mode = { provider: "liteapi" | "demo"; sandbox: boolean };

function ModeBadge({ provider, sandbox, what }: Mode & { what: "search" | "booking" }) {
  const live = provider === "liteapi" && !sandbox;
  const label =
    provider === "demo"
      ? what === "search"
        ? "Demo, nothing is charged"
        : "Demo booking, nothing is charged"
      : sandbox
        ? what === "search"
          ? "Sandbox, test booking"
          : "Sandbox test booking, nothing is charged"
        : what === "search"
          ? "Live prices"
          : "Live booking";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[5px] border px-1.5 py-0.5 text-xs",
        // A dashed edge for anything that is not a real purchase.
        live ? "border-foreground/40 font-medium text-foreground" : "border-muted-foreground/50 border-dashed text-muted-foreground",
      )}
    >
      {label}
    </span>
  );
}

/* Approvals */

export interface ApprovalSummary {
  /** What is being approved, as a question. */
  title: string;
  rows: { label: string; value: string }[];
  /** The money at stake, formatted. */
  amount?: string;
  /** What the approve button says; it names what happens. */
  approveLabel?: string;
  /** Whether money moves, said plainly. */
  note?: string;
  /** True when approving charges real money. */
  charges?: boolean;
}

/**
 * What an approval is for, as the facts a ticket shows. One case per tool that needs one;
 * a tool without a case shows its prompt sentence instead.
 */
export function approvalSummary(step: {
  readonly name: string;
  readonly input?: unknown;
  readonly interaction?: { readonly request: { readonly prompt: string } };
}): ApprovalSummary | undefined {
  const prompt = step.interaction?.request.prompt ?? "";
  if (step.name === "book_hotel") return bookHotelApproval(step.input, prompt);
  // Connection tools arrive qualified: "agentcard__buy".
  const [connection, tool] = step.name.includes("__") ? step.name.split("__") : [undefined, step.name];
  if (connection === "agentcard" && tool) return agentcardApproval(tool, step.input);
  return undefined;
}

/**
 * Agentcard is the wallet: these approvals are the moments money can move, so each one says
 * exactly what is sent and what it can cost. Amounts are US dollars, as Agentcard keeps them.
 */
function agentcardApproval(tool: string, input: unknown): ApprovalSummary | undefined {
  const given = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const dollars = (cents: unknown) =>
    typeof cents === "number" && Number.isFinite(cents)
      ? `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : undefined;
  const merchant = typeof given.merchant === "string" ? [{ label: "Merchant", value: given.merchant }] : [];
  switch (tool) {
    case "buy": {
      const request = typeof given.request === "string" ? given.request : undefined;
      return {
        title: "Send this to Agentcard?",
        rows: request ? [{ label: "Message", value: `“${request}”` }] : [],
        approveLabel: "Send it",
        note: "If this confirms an order, your card on file is charged. Agentcard also asks you to approve the exact total on your own device.",
        charges: true,
      };
    }
    case "create_card": {
      const amount = dollars(given.amount_cents);
      return {
        title: "Set up a card with Agentcard?",
        rows: [
          { label: "Kind", value: given.type === "multi_use" ? "Stays open for repeat charges" : "Single use, closes after one charge" },
          ...(given.source === "issued" ? [{ label: "Paid from", value: "Your Agentcard balance" }] : []),
        ],
        amount,
        approveLabel: amount ? `Set up a ${amount} card` : "Set up the card",
        note: "The first time, you get a secure link to store your own card with Agentcard; Detour never sees the number. Cards are live and charge real money when used.",
        charges: true,
      };
    }
    case "add_funds":
      return {
        title: "Add money to your Agentcard balance?",
        rows: [],
        amount: dollars(given.amount_cents),
        approveLabel: "Get the top-up link",
        note: "You pay on Agentcard’s own page; nothing is charged from here.",
        charges: false,
      };
    case "close_card":
      return { title: "Close this Agentcard card?", rows: [], approveLabel: "Close the card", note: "A closed card can’t be charged or reopened." };
    case "remove_added_card":
      return { title: "Take your card off Agentcard?", rows: [], approveLabel: "Take it off", note: "Purchases stop working until you add a card again." };
    case "buy_connect":
      return { title: "Link a merchant account to Agentcard?", rows: merchant, approveLabel: "Start linking", note: "You sign in on the merchant’s own page." };
    case "buy_unlink_merchant":
      return { title: "Unlink this merchant from Agentcard?", rows: merchant, approveLabel: "Unlink it" };
    default:
      return undefined;
  }
}

function bookHotelApproval(input: unknown, prompt: string): ApprovalSummary | undefined {
  const given = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const text = (key: string): string | undefined => {
    const value = given[key];
    return typeof value === "string" && value !== "" ? value : undefined;
  };
  const hotelName = text("hotelName");
  if (!hotelName) return undefined;

  const amount = typeof given.totalEur === "number" && Number.isFinite(given.totalEur) ? euro(Math.round(given.totalEur)) : undefined;
  const place = text("place");
  const checkin = text("checkin");
  const checkout = text("checkout");
  const guest = guestName([text("guestFirstName"), text("guestLastName")].filter(Boolean).join(" "));
  const email = text("guestEmail") === "traveler@example.com" ? undefined : text("guestEmail");
  const rows: ApprovalSummary["rows"] = [];
  if (place) rows.push({ label: "Place", value: placeLabel(place).name });
  if (checkin && checkout) rows.push({ label: "Dates", value: stayDates(checkin, checkout) });
  if (guest) rows.push({ label: "Guest", value: email ? `${guest}, ${email}` : guest });

  const charge = chargeNote(prompt);
  return {
    title: `Book ${hotelName}?`,
    rows,
    amount,
    approveLabel: amount ? (charge?.charges ? `Book and pay ${amount}` : `Book for ${amount}`) : "Book this room",
    ...charge,
  };
}

/** Whether a booking prompt says money moves. */
function chargeNote(prompt: string): Pick<ApprovalSummary, "note" | "charges"> | undefined {
  if (/demo booking, no charge/i.test(prompt)) return { charges: false, note: "Demo booking, nothing is charged" };
  if (/sandbox, no charge/i.test(prompt)) return { charges: false, note: "Sandbox test booking, nothing is charged" };
  if (/charges real money/i.test(prompt)) return { charges: true, note: "Live booking, this charges real money" };
  return undefined;
}

/**
 * The booking tool stands in "Detour Traveler" for a guest it was not given, in whole or in
 * part. Show only what a person actually supplied.
 */
function guestName(name: string): string {
  if (name === "Detour Traveler") return "";
  return name.replace(/^Detour (?=\S)/, "").replace(/ Traveler$/, "");
}

/* Formatting */

function euro(amount: number): string {
  return `€${amount.toLocaleString("en-GB", { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 })}`;
}

function money(price: { amount: number; currency: string }): string {
  return price.currency === "EUR" ? euro(price.amount) : `${price.amount.toLocaleString("en-GB")} ${price.currency}`;
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function distanceFromCentre(km: number): string {
  if (km < 0.05) return "In the centre";
  return km < 1 ? `${Math.round(km * 20) * 50} m from centre` : `${km.toLocaleString("en-GB")} km from centre`;
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC", weekday: "short" });

function dayParts(iso: string): { weekday: string; day: string; month: string; year: number } | undefined {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  const parts = Object.fromEntries(DAY.formatToParts(date).map((part) => [part.type, part.value]));
  return { day: parts.day!, month: parts.month!, weekday: parts.weekday!, year: date.getUTCFullYear() };
}

function nightsBetween(checkin: string, checkout: string): number | undefined {
  const nights = Math.round((Date.parse(checkout.slice(0, 10)) - Date.parse(checkin.slice(0, 10))) / 86_400_000);
  return Number.isFinite(nights) && nights > 0 ? nights : undefined;
}

/** "18–19 Dec", or "30 Dec – 2 Jan" across months. */
function shortDateRange(from: string, to: string): string {
  const a = dayParts(from);
  const b = dayParts(to);
  if (!a || !b) return `${from} to ${to}`;
  return a.month === b.month && a.year === b.year
    ? `${a.day}–${b.day} ${b.month}`
    : `${a.day} ${a.month} – ${b.day} ${b.month}`;
}

/** "Fri 18 – Sat 19 Dec, 1 night". */
function stayDates(checkin: string, checkout: string): string {
  const a = dayParts(checkin);
  const b = dayParts(checkout);
  if (!a || !b) return `${checkin} to ${checkout}`;
  const sameMonth = a.month === b.month && a.year === b.year;
  const range = `${a.weekday} ${a.day}${sameMonth ? "" : ` ${a.month}`} – ${b.weekday} ${b.day} ${b.month}`;
  const nights = nightsBetween(checkin, checkout);
  return nights ? `${range}, ${count(nights, "night")}` : range;
}
