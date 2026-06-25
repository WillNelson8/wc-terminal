// UI-facing mirror of ../../shared/model.ts. Keep in sync with the backend.

export type SourceId = "kalshi" | "polymarket" | "espn";
export type HealthTier = "fresh" | "stale" | "dead";

export interface SourceHealth {
  source: SourceId;
  tier: HealthTier;
  ageMs: number;
  lastGood: number | null;
}

export interface Market {
  id: string;
  matchId: string;
  title: string;
  yesCents: number;
  noCents: number;
  deltaCents: number;
  polyDivergence: number | null;
  spark: number[];
  updated: number;
}

export interface Match {
  id: string;
  label: string;
  kickoff: number | null;
  live: boolean;
  status: string;
}

export interface ArbRow {
  id: string;
  label: string;
  grossCents: number;
  feeCents: number;
  netCents: number;
  maxSize: number;
}

export interface FormGame {
  r: string; // "W" | "D" | "L"
  score: string;
  opp: string;
}
export interface MatchEvent {
  min: string;
  text: string;
  goal: boolean;
}
export interface NewsItem {
  headline: string;
  link: string;
  published: string;
}
export interface Player {
  name: string;
  pos: string;
  jersey: string;
}
export interface Lineup {
  team: string;
  formation: string;
  starters: Player[];
  subs: Player[];
}
export interface H2HGame {
  date: string;
  score: string;
  result: string;
  opp: string;
  comp: string;
}
export interface MatchInfo {
  found: boolean;
  venue: string;
  status: string;
  teams: Array<{ name: string; form: FormGame[] }>;
  lineups: Lineup[];
  h2h: H2HGame[];
  events: MatchEvent[];
  news: NewsItem[];
}

export type StreamEvent =
  | { type: "snapshot"; matches: Match[]; markets: Market[]; health: SourceHealth[]; arbs: ArbRow[] }
  | { type: "tick"; markets: Market[] }
  | { type: "health"; health: SourceHealth[] }
  | { type: "arb"; arbs: ArbRow[] };
