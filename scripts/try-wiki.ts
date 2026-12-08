import { wikiLookup } from "../agent/lib/geo";
for (const [n, lat, lon] of [["Cape St. Vincent, Sagres", 37.0227, -8.9965], ["Odeceixe, Portugal", 37.4413, -8.7700], ["Setúbal waterfront, Setúbal", 38.5244, -8.8882]] as const) {
  try { const r = await wikiLookup(n, undefined, { lat, lon }); console.log(n, "=>", r?.title, r?.imageUrl?.slice(0, 80)); } catch (e) { console.log(n, "ERR", (e as Error).message); }
}
