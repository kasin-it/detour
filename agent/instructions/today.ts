import { defineDynamic, defineInstructions } from "eve/instructions";

/**
 * Tells Detour what day it is. Without it the model has no idea which year "18–20 December"
 * falls in and spends its one question asking.
 */
export default defineDynamic(() => {
  const now = new Date();
  const day = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const dayAndMonth = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  const year = now.getUTCFullYear();
  // The years are spelled out because "the next occurrence" alone was sometimes read as next year.
  return defineInstructions({
    content:
      `Today is ${day} (${now.toISOString().slice(0, 10)}). ` +
      `A date given without a year means its next occurrence: a day after ${dayAndMonth} is still ahead this year, so it is in ${year}; ` +
      `a day that has already gone by this year is in ${year + 1}. ` +
      "Use that year and mention it in passing. Never ask which year.",
  });
});
