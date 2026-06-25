// Manual cross-book arbitrage calculator for a 3-way match (Win / Draw / Win).
// You enter American odds per book; Kalshi's live price is folded in as a third
// source (fee-adjusted). For each outcome we take the BEST price across books,
// and if the implied probabilities sum under 1 there's an arb — with the stake
// split that returns the same amount whichever outcome hits.

export function parseAmerican(s: string): number | null {
  const t = s.trim().replace(/^\+/, "");
  if (t === "" || t === "-") return null;
  const n = Number(t);
  // American odds have magnitude >= 100 (e.g. +100, -155).
  if (!Number.isFinite(n) || Math.abs(n) < 100) return null;
  return n;
}

export function americanToDecimal(a: number): number {
  return a > 0 ? 1 + a / 100 : 1 + 100 / -a;
}

export function formatAmerican(a: number): string {
  return a > 0 ? `+${a}` : `${a}`;
}

// Kalshi: buy YES at `yesCents`, pay the convex ceil-rounded fee, win 100c.
export function kalshiToDecimal(yesCents: number, feeRate = 0.07): number | null {
  if (yesCents <= 0 || yesCents >= 100) return null;
  const p = yesCents / 100;
  const feeCents = Math.ceil(feeRate * p * (1 - p) * 100);
  const cost = yesCents + feeCents;
  return cost >= 100 ? null : 100 / cost;
}

export interface Candidate {
  book: string;
  decimal: number;
  display: string;
}
export interface Leg {
  label: string;
  candidates: Candidate[];
}
export interface Pick {
  label: string;
  book: string;
  display: string;
  decimal: number;
  stake: number;
  returnIfWin: number;
}
export interface ArbResult {
  complete: boolean; // every outcome has at least one price
  arb: boolean;
  impliedSum: number;
  holdPct: number; // (impliedSum - 1) * 100; negative = arb
  roiPct: number;
  profit: number;
  totalStake: number;
  picks: Pick[];
}

function best(c: Candidate[]): Candidate | null {
  return c.length ? c.reduce((a, b) => (b.decimal > a.decimal ? b : a)) : null;
}

export function computeArb(legs: Leg[], totalStake: number): ArbResult {
  const empty: ArbResult = {
    complete: false, arb: false, impliedSum: 0, holdPct: 0, roiPct: 0, profit: 0, totalStake, picks: [],
  };
  if (legs.length < 2) return empty;
  const bests = legs.map((l) => best(l.candidates));
  if (bests.some((b) => b === null)) return empty;

  const impliedSum = bests.reduce((s, b) => s + 1 / b!.decimal, 0);
  const picks: Pick[] = legs.map((l, i) => {
    const b = bests[i]!;
    const stake = totalStake * (1 / b.decimal) / impliedSum;
    return { label: l.label, book: b.book, display: b.display, decimal: b.decimal, stake, returnIfWin: stake * b.decimal };
  });
  const payout = impliedSum > 0 ? totalStake / impliedSum : 0;
  return {
    complete: true,
    arb: impliedSum < 1,
    impliedSum,
    holdPct: (impliedSum - 1) * 100,
    roiPct: (1 / impliedSum - 1) * 100,
    profit: payout - totalStake,
    totalStake,
    picks,
  };
}
