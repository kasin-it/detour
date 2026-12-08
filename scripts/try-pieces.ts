import { geocode, drivingRoute, wikiLookup, dailyWeather } from "../agent/lib/geo";
import { kmByCountry } from "../agent/lib/costs";
const t = (l: string, s: number) => console.log(l, Date.now() - s, "ms");
let s = Date.now(); const a = await geocode("Berlin"); const b = await geocode("Prague"); t("geocode x2", s); console.log(a, b);
s = Date.now(); const r = await drivingRoute([[a!.lon, a!.lat], [b!.lon, b!.lat]]); t("route", s); console.log(r.distanceKm, r.coords.length);
s = Date.now(); console.log((await wikiLookup("Bastei Bridge", undefined, { lat: 50.96, lon: 14.07 }))?.title); t("wiki", s);
s = Date.now(); console.log(await dailyWeather(50.08, 14.43, "2026-12-18")); t("weather", s);
s = Date.now(); console.log(await kmByCountry(r.coords, r.distanceKm)); t("countries", s);
