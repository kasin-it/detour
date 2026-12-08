import { geocode } from "../agent/lib/geo";
try { console.log(await geocode("Berlin", new AbortController().signal)); } catch (e) { console.error("ERR", e); }
