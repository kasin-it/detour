# detour.

**An eve agent that plans European road trips and fly-drives, books the stays with your approval, and cuts a shareable video of the trip.**

Built for the [eve Builder Challenge](https://eve.dev/challenge).

> "4 days from Berlin to Munich for 2, castles & old towns, mid-December, ~€600 each"

Detour turns that into:

- 🗺️ **A real, drivable route.** Real roads (OSRM), split into days with drive times. Stops come with photos and blurbs from Wikipedia, plus a forecast for each day (or typical weather when the date is far off).
- ✈️ **Fly-drive when it makes sense.** It flies you in to where the road trip starts and home from where it ends. It picks the nearest airports with scheduled service, gives flight times and typical fares, and adds prefilled Google Flights / Skyscanner links.
- 💶 **An honest budget.** Fuel or EV charging at each country's prices, per-km motorway tolls *and* vignettes (Austria, Czechia, Switzerland, Slovakia, Hungary, Slovenia…), hotels at local price levels, food, tickets and flights, plus a per-person split.
- 🛏️ **Booking with a human in the loop.** `search_hotels` finds real hotels near each overnight stop. `book_hotel` always stops for an **Approve / Deny** card in the chat before it runs. Each booking gets a stable idempotency key, so a retry can't double-book.
- 🔗 **Prefilled links for everything else:** Booking.com searches (dates and guests filled in), GetYourGuide tickets, official vignette shops, and the day's drive in Google Maps.
- 👯 **Group mode.** Each person's budget, must-sees and deal-breakers go into one compromise plan, and `split_costs` works out who owes whom.
- 🎬 **A trip video, made in your browser.** A Remotion composition animates the route across a stylised map of Europe, pops a card for each stop, and ends with the totals. Export it as an MP4 in **9:16 (Reels/TikTok)** or **16:9 (X)**, rendered client-side with WebCodecs, then share or download it.
- 🔗 **Share without a database.** The whole trip is compressed into the URL hash (`/t#…`), so any trip can be opened as a standalone page.

## How it uses eve

| eve feature | Where |
| --- | --- |
| Typed tools (`defineTool` + Zod) | `agent/tools/*.ts`: `build_trip`, `find_sights`, `search_flights`, `search_hotels`, `book_hotel`, `split_costs` |
| Human-in-the-loop approval | `book_hotel` uses `approval: { request: always(), prompt }`, and the web chat renders it as an Approve/Deny card |
| `toModelOutput` | Tools return rich JSON (the full trip, geometry, offers) for the UI, while the model sees a compact text summary to keep its context small |
| Activity labels | `label.start(input)` gives live status lines like "Planning 'Alps & Old Towns'" and "Finding hotels in Lagos" |
| Web channel + `useEveAgent` | `apps/web`: Next.js 16 hosting the agent (`withEve`), with tool parts rendered as map, hotel, flight, booking and split cards |
| Durable sessions | Every conversation lives at `/s/<sessionId>`, and a pending approval survives reloads |

## Architecture

```
agent/
  instructions.md        # Detour's persona and planning procedure
  agent.ts               # model: openai/gpt-6-luna-fast via AI Gateway
  tools/                 # the six tools above
  lib/
    trip.ts              # shared Trip model (agent + web + video)
    geo.ts               # Photon/Nominatim geocoding, OSRM routing, Wikipedia, Open-Meteo
    costs.ts             # fuel/toll/vignette/lodging model, offline country detection
    flights.ts           # airports (OurAirports, bundled), fares, links
    hotels.ts            # provider switch: LiteAPI (sandbox/live) or demo
    links.ts             # Booking.com / GetYourGuide / Maps / vignette deep links
apps/web/
  app/_components/       # eve web chat (extended)
  components/detour/     # TripCard + MapLibre map, hotel/flight/booking/split cards
  components/trip-video/ # Player dialog + in-browser MP4 export
  video/                 # Remotion composition (TripVideo)
  app/t/                 # shared-trip page
```

`build_trip` is deliberately **one deterministic tool**. The model designs the itinerary (it's good at that) and passes it in. The tool does the fiddly, error-prone work in code:

- geocoding with a location bias
- snapping the model's coordinates to Wikipedia's geotags when a stop is more than 15 km off
- routing, splitting the route into days, weather, the cost model, and the links

## Run it

Requires Node 26.

```bash
npm install
echo "AI_GATEWAY_API_KEY=..." > .env.local   # Vercel AI Gateway key
ln -s ../../.env.local apps/web/.env.local
npm run dev:web                              # http://localhost:3000
```

Optional:

| Env var | Effect |
| --- | --- |
| `LITEAPI_KEY` | Hotels come from [LiteAPI / Nuitee Connect](https://connect.nuitee.com) instead of the demo provider. A `sand_…` key makes real **sandbox** bookings (rates → prebook → book). A production key makes real bookings. |
| `NEXT_PUBLIC_REMOTION_LICENSE_KEY` | Remotion license key for the in-browser exporter, if your use requires one. |

Without `LITEAPI_KEY`, hotel search returns **real hotels from OpenStreetMap with estimated prices**, and bookings are **simulated and labelled "Demo booking"** everywhere: in the approval prompt, the card, and the agent's reply. The Booking.com link next to it is how you'd actually buy.

## Data sources

- [OpenStreetMap](https://www.openstreetmap.org/copyright) via [OSRM](https://project-osrm.org/), [Photon](https://photon.komoot.io/), [Nominatim](https://nominatim.org/) and [OpenFreeMap](https://openfreemap.org/) tiles
- [Wikipedia](https://en.wikipedia.org/) text and Wikimedia Commons images
- [Open-Meteo](https://open-meteo.com/) weather
- [OurAirports](https://ourairports.com/data/) airports
- [Natural Earth](https://www.naturalearthdata.com/) / world-atlas country shapes

These are public, free services with fair-use limits. Fuel, toll, hotel and fare figures are rounded 2026 averages, shown as estimates (≈).
