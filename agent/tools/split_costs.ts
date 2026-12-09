import { defineTool } from "eve/tools";
import { z } from "zod";

const item = z.object({
  label: z.string(),
  amountEur: z.number().nonnegative(),
  paidBy: z.string().optional().describe("Who paid it up front, if anyone."),
  sharedBy: z.array(z.string()).optional().describe("Only these people share it (opt-in activities). Omit = everyone."),
});

export interface Split {
  people: { name: string; share: number; paid: number; balance: number; budget?: number; overBudget: boolean }[];
  transfers: { from: string; to: string; amount: number }[];
  total: number;
  items: z.infer<typeof item>[];
}

export default defineTool({
  description:
    "Split the trip's costs fairly between travellers: shared costs evenly, opt-in items only among those who join, " +
    "and settle up who pays whom (minimal transfers). Flags anyone over their budget.",
  inputSchema: z.object({
    people: z.array(z.object({ name: z.string(), budgetEur: z.number().optional() })).min(2),
    items: z.array(item).min(1).describe("E.g. fuel, tolls, each hotel, food, each optional activity."),
  }),
  label: { start: () => "Splitting the bill" },
  async execute({ people, items }) {
    const names = people.map((p) => p.name);
    const share = new Map(names.map((n) => [n, 0]));
    const paid = new Map(names.map((n) => [n, 0]));
    for (const it of items) {
      const group = (it.sharedBy?.length ? it.sharedBy : names).filter((n) => share.has(n));
      for (const n of group) share.set(n, share.get(n)! + it.amountEur / group.length);
      if (it.paidBy && paid.has(it.paidBy)) paid.set(it.paidBy, paid.get(it.paidBy)! + it.amountEur);
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const rows = people.map((p) => {
      const s = share.get(p.name)!;
      const pd = paid.get(p.name)!;
      return { name: p.name, share: r2(s), paid: r2(pd), balance: r2(pd - s), budget: p.budgetEur, overBudget: p.budgetEur !== undefined && s > p.budgetEur };
    });
    // Greedy settle-up between debtors and creditors (only for amounts someone actually paid).
    const debt = rows.filter((r) => r.balance < -0.005).map((r) => ({ n: r.name, v: -r.balance }));
    const cred = rows.filter((r) => r.balance > 0.005).map((r) => ({ n: r.name, v: r.balance }));
    const transfers: Split["transfers"] = [];
    for (const d of debt) {
      for (const c of cred) {
        if (d.v < 0.005) break;
        const x = Math.min(d.v, c.v);
        if (x < 0.005) continue;
        transfers.push({ from: d.n, to: c.n, amount: r2(x) });
        d.v -= x;
        c.v -= x;
      }
    }
    return { people: rows, transfers, total: r2(items.reduce((s, i) => s + i.amountEur, 0)), items } satisfies Split;
  },
  toModelOutput(s: Split) {
    return {
      type: "text",
      value: [
        `Total €${s.total}. Shares (shown to the user as a table):`,
        ...s.people.map((p) => `- ${p.name}: €${p.share}${p.budget !== undefined ? ` (budget €${p.budget}${p.overBudget ? ", OVER" : ""})` : ""}`),
        ...(s.transfers.length ? ["Settle up:", ...s.transfers.map((t) => `- ${t.from} → ${t.to}: €${t.amount}`)] : []),
      ].join("\n"),
    };
  },
});
