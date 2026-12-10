import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

/** A greeting gets an answer about road trips, and no tool runs before there is a trip to plan. */
export default defineEval({
  description: "Saying hello starts no tools and gets an answer about road trips.",
  tags: ["smoke"],
  async test(t) {
    const turn = await t.send("Hi! What can you do for me?");
    t.succeeded();
    t.usedNoTools();
    t.check(turn.reply, includes(/road trip|route|drive/i));
  },
});
