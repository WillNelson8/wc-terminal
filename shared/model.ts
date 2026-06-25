// Canonical internal model (single source of truth for shapes that cross the wire).
// Backend produces these; the UI consumes them over SSE. Backend mirrors these
// in backend/src/model.ts and the UI in web/src/types.ts to keep each toolchain
// self-contained; THIS file is the spec they must agree with.

export type SourceId = "kalshi" | "polymarket" | "espn";

// Three-tier data health (design decision: health is a separate channel from
// price direction; never green/red).
//   fresh  -> within threshold, render normally
//   stale  -> older than per-source threshold, amber + dim, values still shown
//   dead   -> disconnected / no data, grey + strike, show last-good timestamp
export type HealthTier = "fresh" | "stale" | "dead";

export interface SourceHealth {
  source: SourceId;
  tier: HealthTier;
  ageMs: number;        // ms since last successful update
  lastGood: number | null; // epoch ms of last good data, null if never
}

export interface Team {
  code: string;  // e.g. "BRA"
  name: string;  // e.g. "Brazil"
}

// A single tradeable Kalshi contract / outcome.
export interface Market {
  id: string;            // canonical id (stable across sources)
  matchId: string;       // groups markets by fixture/event
  title: string;         // "Brazil to win World Cup", "BRA-CRO: Brazil ML"
  yesCents: number;      // 0..100
  noCents: number;       // 0..100
  deltaCents: number;    // change vs previous tick (signed) -> drives green/red
  polyDivergence: number | null; // signed pts vs Polymarket, null if no confident match
  spark: number[];       // recent YES-cents history (oldest -> newest) for the sparkline
  updated: number;       // epoch ms of last price update
}

export interface Match {
  id: string;
  label: string;         // "BRA vs CRO" or "Outright winner"
  kickoff: number | null; // epoch ms, null for outright/no-kickoff markets
  live: boolean;
  status: string;        // ESPN short detail e.g. "63'", "FT", "" if unknown
}

// Wire events over SSE.
export interface ArbRow {
  id: string;
  label: string;
  grossCents: number;
  feeCents: number;
  netCents: number;
  maxSize: number;
}

export type StreamEvent =
  | { type: "snapshot"; matches: Match[]; markets: Market[]; health: SourceHealth[]; arbs: ArbRow[] }
  | { type: "tick"; markets: Market[] }
  | { type: "health"; health: SourceHealth[] }
  | { type: "arb"; arbs: ArbRow[] };
