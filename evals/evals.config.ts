import { defineEvalConfig } from "eve/evals";

/**
 * These evals run the real agent with its real tools, so a plan means a model turn plus lookups on
 * free public services (OSRM, Nominatim, Overpass, Wikipedia). Those allow about one request a second,
 * which is why the evals run one at a time and each gets four minutes.
 */
export default defineEvalConfig({ maxConcurrency: 1, timeoutMs: 240_000 });
