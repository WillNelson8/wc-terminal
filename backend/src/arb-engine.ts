// Internal arbitrage on Kalshi (single venue, exact math). Two structures:
//
//   A) Complementary (one market): buy 1 YES + 1 NO on the same team.
//      Exactly one resolves to 100c, so payout = 100c, cost = yesAsk + noAsk.
//      Edge = 100 - (yesAsk + noAsk) - fees.
//
//   B) Basket (mutually-exclusive set): buy 1 YES on every team in the winner
//      event. Exactly one team wins (100c), cost = sum(yesAsk).
//      Edge = 100 - sum(yesAsk) - sum(fees).
//
// Money-safety rules baked in (design + outside-voice findings):
//   - Taker at the FAR touch: we use ASK prices (what you actually pay), never mid/last.
//   - Convex, ceil-rounded Kalshi fee on BOTH legs.
//   - Liquidity gate: a leg with no size at the touch doesn't count.
//   - Only net-positive edge is returned; the panel is quiet otherwise.

import type { ArbRow } from "./model.js";

export interface Quote {
  ticker: string;
  team: string;
  group: string;      // basket key: "outright" or a game event ticker
  groupLabel: string; // human label for the basket
  yesAskCents: number | null;
  noAskCents: number | null;
  yesAskSize: number; // contracts available at the YES ask
  noAskSize: number;  // contracts available at the NO ask
}

// Kalshi trading fee, rounded UP to the next cent, per leg:
//   fee = ceil( FEE_RATE * contracts * p * (1 - p) )  [dollars] -> cents
// FEE_RATE is the general 0.07 schedule; verify per-market — some series differ.
export const FEE_RATE = 0.07;

export function feeCents(priceCents: number, contracts: number): number {
  const p = priceCents / 100;
  return Math.ceil(FEE_RATE * contracts * p * (1 - p) * 100);
}

export function computeArbs(quotes: Quote[]): ArbRow[] {
  const rows: ArbRow[] = [];

  // A) complementary, per market
  for (const q of quotes) {
    if (q.yesAskCents == null || q.noAskCents == null) continue;
    if (q.yesAskSize <= 0 || q.noAskSize <= 0) continue;
    const gross = q.yesAskCents + q.noAskCents;
    const fee = feeCents(q.yesAskCents, 1) + feeCents(q.noAskCents, 1);
    const net = 100 - gross - fee;
    if (net > 0) {
      rows.push({
        id: `comp:${q.ticker}`,
        label: `${q.team} Yes+No`,
        grossCents: gross,
        feeCents: fee,
        netCents: net,
        maxSize: Math.min(q.yesAskSize, q.noAskSize),
      });
    }
  }

  // B) basket per mutually-exclusive group: buy one YES on every outcome.
  // Exactly one resolves to 100c, so edge = 100 - sum(yesAsk) - sum(fees).
  // Each game's Win/Draw/Win is one group; the outright winner is another.
  const byGroup = new Map<string, Quote[]>();
  for (const q of quotes) {
    if (q.yesAskCents == null || q.yesAskSize <= 0) continue;
    (byGroup.get(q.group) ?? byGroup.set(q.group, []).get(q.group)!).push(q);
  }
  for (const [group, legs] of byGroup) {
    if (legs.length < 2) continue;
    const gross = legs.reduce((s, q) => s + (q.yesAskCents as number), 0);
    const fee = legs.reduce((s, q) => s + feeCents(q.yesAskCents as number, 1), 0);
    const net = 100 - gross - fee;
    if (net > 0) {
      rows.push({
        id: `basket:${group}`,
        label: `${legs[0]!.groupLabel} basket (${legs.length})`,
        grossCents: gross,
        feeCents: fee,
        netCents: net,
        maxSize: Math.min(...legs.map((q) => q.yesAskSize)),
      });
    }
  }

  return rows.sort((a, b) => b.netCents - a.netCents);
}
