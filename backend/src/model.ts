// Mirror of ../../shared/model.ts (kept local so the backend toolchain is
// self-contained). If you change one, change both.

export type SourceId = "kalshi" | "polymarket" | "espn";
export type HealthTier = "fresh" | "stale" | "dead";

export interface SourceHealth {
  source: SourceId;
  tier: HealthTier;
  ageMs: number;
  lastGood: number | null;
}

export interface Team {
  code: string;
  name: string;
}

export interface Market {
  id: string;
  matchId: string;
  title: string;
  yesCents: number;
  noCents: number;
  deltaCents: number;
  polyDivergence: number | null;
  spark: number[]; // recent YES-cents history (oldest -> newest) for the sparkline
  updated: number;
}

export interface Match {
  id: string;
  label: string;
  kickoff: number | null;
  live: boolean;
  status: string; // ESPN short detail e.g. "63'", "HT", "FT", "" if unknown
}

// An internal-arbitrage opportunity, net of fees and far-touch. Only net-positive
// rows are surfaced (design decision: the panel is quiet unless there's real edge).
export interface ArbRow {
  id: string;
  label: string;       // "England Yes+No" or "Winner basket (48 teams)"
  grossCents: number;  // what you pay (sum of asks)
  feeCents: number;    // modeled Kalshi fee
  netCents: number;    // edge after fee (only >0 surfaced)
  maxSize: number;     // limiting contracts available at the touch
}

export type StreamEvent =
  | { type: "snapshot"; matches: Match[]; markets: Market[]; health: SourceHealth[]; arbs: ArbRow[] }
  | { type: "tick"; markets: Market[] }
  | { type: "health"; health: SourceHealth[] }
  | { type: "arb"; arbs: ArbRow[] };
