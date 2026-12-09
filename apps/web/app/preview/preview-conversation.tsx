"use client";

import { emptySessionView } from "eve/events";
import type { EveMessage } from "eve/react";
import { useMemo, useState } from "react";
import type { Stop, Trip, TripDay } from "../../../../agent/lib/trip";
import { ChatShell, MessageList } from "@/app/_components/chat-shell";
import { PromptInput, PromptInputSubmit, PromptInputTextarea } from "@/components/ai-elements/prompt-input";
import { DetourSendContext } from "@/components/detour/send-context";
import flydrive from "./fixtures/trip-flydrive.json";
import loop from "./fixtures/trip-loop.json";
import oneway from "./fixtures/trip-oneway.json";
import same from "./fixtures/trip-same.json";
import misc from "./misc.json";

/**
 * A fortnight with long names, no photos, unnamed travellers and a year boundary: the worst case
 * for every row, plate and switch. Built from the loop's road so it needs no fixture of its own.
 */
function longTrip(base: Trip): Trip {
  const DAYS = 14;
  const visits = base.stops.filter((s) => s.kind === "sight" || s.kind === "food");
  const nights = base.stops.filter((s) => s.kind === "overnight");
  const start = base.stops.find((s) => s.kind === "start")!;
  const end = base.stops.find((s) => s.kind === "end")!;
  const last = base.route.coords.length - 1;
  const stops: Stop[] = [start];
  const days: TripDay[] = [];
  for (let d = 1; d <= DAYS; d++) {
    const picked = [visits[(d * 2) % visits.length]!, visits[(d * 2 + 1) % visits.length]!].map((v, i) => ({
      ...v,
      id: `x${d}-${i}`,
      day: d,
      imageUrl: undefined,
      name: i === 0 ? `Wallfahrtskirche zum Gegeißelten Heiland auf der Wies bei ${v.name}` : v.name,
      description: i === 0 ? undefined : v.description,
    }));
    const night = nights[d % nights.length]!;
    const close: Stop =
      d === DAYS
        ? { ...end, day: d, driveKm: 61, driveMin: 58 }
        : { ...night, id: `x${d}-n`, day: d, imageUrl: undefined, description: undefined, name: d % 4 === 0 ? `Sankt Bartholomä am Königssee, ${night.name}` : night.name };
    stops.push(...picked, close);
    const date = new Date(Date.UTC(2026, 11, 23 + d)).toISOString().slice(0, 10);
    days.push({
      day: d,
      date,
      title: d % 3 === 0 ? "Over the Timmelsjoch and down the long way to the lake, weather allowing" : base.days[(d - 1) % base.days.length]!.title,
      driveKm: 80 + d * 9,
      driveMin: 70 + d * 11,
      stopIds: [...picked.map((v) => v.id), close.id],
      overnight: d === DAYS ? undefined : { name: close.name, lat: close.lat, lon: close.lon },
      weather: d % 5 === 0 ? undefined : { code: d % 2 ? 3 : 73, tMax: 4 - (d % 6), tMin: -8 - (d % 4), summary: "Snow", estimated: d > 7 },
      links: base.days[(d - 1) % base.days.length]!.links,
    });
  }
  return {
    ...base,
    id: "long-14",
    title: "Fourteen days through the Bavarian, Tyrolean and South Tyrolean Alps, lake by lake",
    tagline: "A fortnight of passes, lakes and monasteries, with one rest day nobody will take.",
    travelers: Array.from({ length: 5 }, (_, i) => ({ name: `Traveler ${i + 1}`, budgetEur: i === 0 ? 900 : undefined })),
    stops,
    days,
    route: {
      ...base.route,
      distanceKm: 2340,
      durationMin: 2615,
      countries: ["Germany", "Austria", "Italy", "Switzerland", "Liechtenstein", "Slovenia"],
      dayEnds: days.map((_, i) => Math.round(((i + 1) * last) / DAYS)),
    },
    wayBack: base.wayBack ? { ...base.wayBack, fromDay: 13, coordIndex: Math.round((12 * last) / DAYS) } : undefined,
    costs: { ...base.costs, fuel: 412, tolls: 96, lodging: 4480, food: 2660, activities: 890, total: 8538, perPerson: 1708 },
  };
}

/** Out and back before dinner: one day, no night, one traveller, nothing to book. */
function dayTrip(base: Trip): Trip {
  const start = base.stops.find((s) => s.kind === "start")!;
  const end = base.stops.find((s) => s.kind === "end")!;
  const visits = base.stops.filter((s) => s.day === 1 && s.kind !== "start" && s.kind !== "overnight");
  const day = base.days[0]!;
  return {
    ...base,
    id: "day-1",
    title: "Walchensee and back",
    tagline: "Out and back before dinner.",
    travelers: [{ name: "Traveler 1" }],
    stops: [start, ...visits, { ...end, day: 1 }],
    days: [{ ...day, title: "Two lakes and home", stopIds: [...visits.map((v) => v.id), end.id], overnight: undefined, driveKm: base.route.distanceKm, driveMin: base.route.durationMin }],
    route: { ...base.route, dayEnds: [base.route.coords.length - 1] },
    wayBack: undefined,
    costs: { ...base.costs, lodging: 0, food: 38, activities: 0, total: 78, perPerson: 78, notes: base.costs.notes.slice(0, 1) },
  };
}

const TRIPS: Record<string, Trip> = {
  loop: loop as unknown as Trip,
  same: same as unknown as Trip,
  oneway: oneway as unknown as Trip,
  flydrive: flydrive as unknown as Trip,
  long: longTrip(loop as unknown as Trip),
  day: dayTrip(loop as unknown as Trip),
};

const tool = (callId: string, name: string, label: string, output: unknown, extra: Record<string, unknown> = {}) => ({
  type: "tool" as const,
  callId,
  stepIndex: 0,
  kind: "tool" as const,
  name,
  label,
  state: "completed" as const,
  input: {},
  output,
  ...extra,
});

function firstTurn(trip: Trip): EveMessage[] {
  return [
    { id: "u1", role: "user", parts: [{ type: "text", text: "3 days from Munich for 2, lakes and one castle, mid-December, ~€350 each" }] },
    {
      id: "a1",
      role: "assistant",
      parts: [
        { type: "reasoning", text: "Loop south of Munich: Walchensee, Eibsee, Garmisch, then Neuschwanstein and back via Starnberg.", state: "done" },
        tool("c1", "find_sights", "Scouting around Garmisch-Partenkirchen", { place: "Garmisch", sights: [] }),
        tool("c2", "build_trip", `Routing “${trip.title}”`, { trip, warnings: [] }),
        {
          type: "text",
          text: "Short drives, big water, one tourist trap we're doing anyway.\n\n- **Day 1:** Walchensee, then the Eibsee under the Zugspitze. Sleep in Garmisch.\n- **Day 2:** Only 73 km, so we can sleep in. Oberammergau, then Neuschwanstein before the coaches leave.\n- **Day 3:** Home a different way, via the Wieskirche and smoked fish at Lake Starnberg.\n\n323 km in all and **≈ €319 each**, inside both budgets. No vignettes needed.\n\nThe detour: Linderhof Palace, 15 minutes off the road out of Oberammergau. Say the word and it's in. Want me to look at beds in Garmisch and Füssen?",
          state: "done",
        },
      ],
    },
  ] as unknown as EveMessage[];
}

function fullConversation(trip: Trip, answered: boolean): EveMessage[] {
  const offer = misc.hotels.offers[0]!;
  const bookInput = {
    offerId: offer.offerId,
    hotelName: offer.hotelName,
    place: "Garmisch-Partenkirchen",
    checkin: "2026-12-18",
    checkout: "2026-12-19",
    totalEur: offer.price.amount,
    guestFirstName: "Ana",
    guestLastName: "Kowalska",
    guestEmail: "ana@example.com",
  };
  return [
    ...firstTurn(TRIPS.loop!),
    { id: "u2", role: "user", parts: [{ type: "text", text: "Yes, find hotels in Garmisch" }] },
    {
      id: "a2",
      role: "assistant",
      parts: [
        tool("c3", "search_hotels", "Checking beds in Garmisch-Partenkirchen", misc.hotels),
        { type: "text", text: "I'd take the Brunnthaler: 300 m from the centre and free to cancel. These are demo prices, so nothing gets charged here.", state: "done" },
      ],
    },
    { id: "u3", role: "user", parts: [{ type: "text", text: `Book ${offer.hotelName}` }] },
    {
      id: "a3",
      role: "assistant",
      parts: [
        answered
          ? tool("c4", "book_hotel", `Booking ${offer.hotelName}`, {
              provider: "demo",
              sandbox: true,
              status: "confirmed",
              bookingId: "DTR-4K9X2M",
              confirmationCode: "DTR-4K9X2M",
              hotelName: offer.hotelName,
              checkin: "2026-12-18",
              checkout: "2026-12-19",
              price: offer.price,
              guest: "Ana Kowalska",
              place: "Garmisch-Partenkirchen",
            }, { input: bookInput })
          : {
              ...tool("c4", "book_hotel", `Booking ${offer.hotelName}`, undefined, { input: bookInput }),
              state: "approval" as const,
              output: undefined,
              interaction: {
                interactionId: "i1",
                turnId: "t3",
                stepIndex: 0,
                status: "open" as const,
                request: {
                  kind: "approval" as const,
                  prompt: `Book ${offer.hotelName} in Garmisch-Partenkirchen, 18–19 Dec, for €${offer.price.amount} (demo booking, no charge)?`,
                  options: [
                    { id: "approve", label: "Approve" },
                    { id: "deny", label: "Deny", style: "danger" as const },
                  ],
                },
              },
            },
        ...(answered ? [{ type: "text" as const, text: "Done. It's a demo booking, so nothing was charged; use the Booking.com link if you want the real thing.", state: "done" as const }] : []),
      ],
    },
    { id: "u4", role: "user", parts: [{ type: "text", text: "Split the costs between Ana, Kuba and me" }] },
    {
      id: "a4",
      role: "assistant",
      parts: [tool("c5", "split_costs", "Splitting the bill", misc.split), { type: "text", text: "Kuba lands €7 over his budget.", state: "done" }],
    },
    { id: "u5", role: "user", parts: [{ type: "text", text: "Should we fly Warsaw to Lisbon instead and drive the coast?" }] },
    {
      id: "a5",
      role: "assistant",
      parts: [
        tool("c6", "search_flights", "Checking flights, Warsaw to Lisbon", { legs: TRIPS.flydrive!.flights }),
        tool("c7", "build_trip", `Routing “${trip.title}”`, {
          trip,
          warnings: trip === TRIPS.flydrive ? ['"Benagil Cave, Lagoa" was placed 71 km from any road; moved the pin to its mapped location. Check the spot.'] : [],
        }),
        { type: "text", text: "Fly in, five days down the coast, fly home.", state: "done" },
        tool("c8", "search_hotels", "Checking beds in Odeceixe", { ...misc.hotels, place: "Odeceixe", offers: [] }),
        { ...tool("c9", "build_trip", "Routing “Nowhere”", undefined), state: "failed" as const, output: undefined, error: { message: "Couldn't find the start \"Nowhere\". Use a more specific place name." } },
      ],
    },
  ] as unknown as EveMessage[];
}

/** What Detour asks the traveller: a question, a sign-in, a wallet approval, and how each reads once answered. */
function asksConversation(trip: Trip, answered: boolean): EveMessage[] {
  const approval = (id: string, prompt: string) => ({
    interactionId: id,
    turnId: "t2",
    stepIndex: 0,
    status: "open" as const,
    request: {
      kind: "approval" as const,
      prompt,
      options: [
        { id: "approve", label: "Approve" },
        { id: "deny", label: "Deny", style: "danger" as const },
      ],
    },
  });
  return [
    ...firstTurn(trip),
    { id: "u2", role: "user", parts: [{ type: "text", text: "Book the Brunnthaler for real and pay with my card. Here is the voucher." }, { type: "file", filename: "brunnthaler-voucher-december-2026-ana-kowalska.pdf", mediaType: "application/pdf", size: 48_213, url: "https://example.com/voucher.pdf" }] },
    {
      id: "a2",
      role: "assistant",
      parts: [
        {
          type: "interaction",
          interactionId: "q1",
          turnId: "t2",
          stepIndex: 0,
          status: "open",
          request: {
            kind: "question",
            prompt: "Which night is the room for?",
            allowFreeform: true,
            options: [
              { id: "fri", label: "Fri 18 Dec", description: "The night after the Eibsee, as planned" },
              { id: "sat", label: "Sat 19 Dec", description: "Swap the nights and sleep in Füssen first" },
            ],
          },
        },
        { type: "interaction", interactionId: "s0", turnId: "t2", stepIndex: 0, status: "settled", outcome: "accepted", request: { kind: "sign-in", prompt: "", signIn: { name: "liteapi", displayName: "LiteAPI" } } },
        {
          type: "interaction",
          interactionId: "s1",
          turnId: "t2",
          stepIndex: 0,
          status: "open",
          request: {
            kind: "sign-in",
            prompt: "Agentcard is the wallet Detour pays with. Sign in once and it stays connected for this trip.",
            signIn: { name: "agentcard", displayName: "Agentcard", url: "https://example.com/device", userCode: "WDJB-MJHT", instructions: "Enter the code on the page that opens." },
          },
        },
        answered
          ? { ...tool("c21", "agentcard__create_card", "Setting up a card", undefined, { input: { amount_cents: 12900, type: "single_use" } }), state: "approval" as const, output: undefined, interaction: { ...approval("i21", "Create a $129.00 single-use card?"), answer: { interactionId: "i21", optionId: "approve" } } }
          : { ...tool("c21", "agentcard__create_card", "Setting up a card", undefined, { input: { amount_cents: 12900, type: "single_use" } }), state: "approval" as const, output: undefined, interaction: approval("i21", "Create a $129.00 single-use card?") },
        { ...tool("c22", "weather__lookup", "Checking the forecast for the pass", undefined), state: "approval" as const, output: undefined, interaction: approval("i22", "Let Detour read the live road-closure feed for the Fern Pass for the next 24 hours?") },
      ],
    },
    { id: "u3", role: "user", parts: [{ type: "text", text: "And three nights over New Year in Füssen, somewhere nice" }] },
    {
      id: "a3",
      role: "assistant",
      parts: [
        // Live prices, photos, long names, five stars and a second currency: the hotel rows at full stretch.
        tool("c23", "search_hotels", "Checking beds in Füssen", {
          ...misc.hotels,
          place: "Füssen, Germany",
          provider: "liteapi",
          sandbox: false,
          checkin: "2026-12-30",
          checkout: "2027-01-02",
          offers: misc.hotels.offers.slice(0, 3).map((offer, i) => ({
            ...offer,
            offerId: `live-${i}`,
            hotelName: i === 0 ? "Schlosshotel Neuschwanstein am Alpsee, Resort und Spa der Bayerischen Könige" : offer.hotelName,
            stars: i === 0 ? 5 : offer.stars,
            imageUrl: i === 2 ? undefined : (trip.stops.filter((stop) => stop.imageUrl)[i + 2]?.imageUrl ?? undefined),
            roomName: i === 0 ? "Junior suite with lake view and balcony" : offer.roomName,
            boardName: i === 0 ? "Half board" : offer.boardName,
            distanceKm: i === 0 ? 4.2 : offer.distanceKm,
            price: i === 1 ? { amount: 1284, currency: "CHF" } : { amount: offer.price.amount * 3 + (i === 0 ? 1560 : 0), currency: "EUR" },
          })),
        }),
      ],
    },
  ] as unknown as EveMessage[];
}

export function PreviewConversation({ state, trip: tripKey }: { state?: string; trip?: string }) {
  const [answered, setAnswered] = useState(false);
  const view = useMemo(() => emptySessionView(), []);
  const trip = TRIPS[tripKey ?? "flydrive"] ?? TRIPS.flydrive!;
  const messages = useMemo<EveMessage[]>(() => {
    if (state === "landing") return [];
    if (state === "first") return firstTurn(TRIPS[tripKey ?? "loop"] ?? TRIPS.loop!);
    if (state === "asks") return asksConversation(TRIPS.loop!, answered);
    if (state === "planning") {
      return [
        { id: "u1", role: "user", parts: [{ type: "text", text: "3 days from Munich for 2, lakes and one castle" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [
            { type: "reasoning", text: "", state: "done" },
            { ...tool("c2", "build_trip", "Routing “Bavarian Alps & Lakes”", undefined, { input: { title: "Bavarian Alps & Lakes" } }), state: "running" as const, output: undefined },
          ],
        },
      ] as unknown as EveMessage[];
    }
    return fullConversation(trip, answered);
  }, [state, trip, tripKey, answered]);

  const composer = (
    <PromptInput className="rounded-lg border-input bg-card shadow-sm backdrop-blur-none" onSubmit={() => undefined}>
      <PromptInputTextarea className="pr-12" placeholder={messages.length ? "Change the plan, or ask anything" : "5 days around the Alps from Munich, two of us, in June"} />
      <PromptInputSubmit aria-label="Send" className="rounded-md" variant="sign" />
    </PromptInput>
  );

  return (
    <DetourSendContext.Provider value={(text) => window.alert(`Would send: ${text}`)}>
      <ChatShell
        canStartNewChat
        composer={composer}
        conversation={
          <MessageList
            canRespond={() => !answered}
            errorMessage={state === "error" ? "The model is temporarily unavailable. Please try again." : undefined}
            initial={false}
            messages={messages}
            narrow
            onAnswers={() => setAnswered(true)}
            questionsFor={() => []}
            view={view}
          />
        }
        messages={messages}
        onExample={(text) => window.alert(`Would send: ${text}`)}
        showLanding={messages.length === 0}
      />
    </DetourSendContext.Provider>
  );
}
