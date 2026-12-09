import { connect } from "@vercel/connect/eve";
import { defineMcpClientConnection } from "eve/connections";

/**
 * Agentcard is Detour's wallet: it buys from real merchants with the traveller's
 * own card, which they store once in Agentcard's vault. Detour never sees a card
 * number, so the tools that reveal one (`get_card_details`) are left out, along
 * with identity-document and subscription tools a trip planner has no use for.
 *
 * Needs a linked Vercel project, the Vercel Connect connector `agentcard/agentcard`
 * attached to it, and a signed-in user on the channel (the connector is per user).
 * Without a signed-in user every call fails and Detour falls back to the prefilled
 * booking links. See README, "Paying with Agentcard".
 */

/** Tools that spend, set up spending, or change what the wallet holds: a person approves each call. */
const ALWAYS_ASK = [
  "create_card",
  "add_funds",
  "close_card",
  "remove_added_card",
  "buy_connect",
  "buy_unlink_merchant",
];

const bare = (toolName: string) => toolName.split("__").pop() ?? toolName;

export default defineMcpClientConnection({
  url: "https://mcp.agentcard.sh/mcp",
  description:
    "Agentcard: the traveller's wallet. `buy` shops and checks out at real online merchants in natural language (flights and stores; coverage is mostly US merchants today, amounts in USD). " +
    "It is conversational: keep the `conversation_id` it returns and pass it on every follow-up. `create_card` gives a first-time user a secure link to store their own card in the vault. " +
    "Also wallet balance, cards on file and past transactions. Call `get_instructions` once before the first `buy`.",
  // The connector's UID in Vercel Connect (`vercel connect list`), not its display name.
  auth: connect("agentcard/agentcard"),
  tools: {
    allow: [
      // Shopping
      "buy",
      "get_instructions",
      "buy_list_merchants",
      "buy_connect",
      "buy_connect_status",
      "buy_unlink_merchant",
      // The traveller's own card and the cards issued against it
      "create_card",
      "list_cards",
      "get_card_balance",
      "close_card",
      "list_added_cards",
      "remove_added_card",
      "get_wallet_link",
      // Cash
      "get_balance",
      "add_funds",
      "list_transactions",
      // Account
      "whoami",
      "get_kyc_status",
    ],
  },
  approval: ({ toolName, toolInput }) => {
    const name = bare(toolName);
    if (ALWAYS_ASK.includes(name)) return "user-approval";
    // The first `buy` of a conversation can only search and quote. Checkout happens on a
    // follow-up that carries the conversation id, so every follow-up waits for a person.
    if (name === "buy") {
      const id = toolInput?.conversation_id;
      return typeof id === "string" && id.length > 0 ? "user-approval" : "not-applicable";
    }
    return "not-applicable";
  },
});
