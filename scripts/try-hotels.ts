import { searchHotels } from "../agent/lib/hotels";
const t = Date.now();
const r = await searchHotels({ lat: 50.0875, lon: 14.4213, checkin: "2026-12-18", checkout: "2026-12-19", adults: 2, limit: 4 });
console.log(Date.now() - t, "ms", JSON.stringify(r, null, 1).slice(0, 1200));
