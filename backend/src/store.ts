// In-memory latest-state cache. The UI reads the live view from here; SQLite
// tick history arrives in T3 (timeseries-store) and writes alongside this.

import type { Market, Match, ArbRow } from "./model.js";

export class Store {
  private markets = new Map<string, Market>();
  private matches = new Map<string, Match>();
  private arbs: ArbRow[] = [];

  upsertMatch(m: Match): void {
    this.matches.set(m.id, m);
  }

  upsertMarket(m: Market): void {
    this.markets.set(m.id, m);
  }

  allMarkets(): Market[] {
    return [...this.markets.values()];
  }

  allMatches(): Match[] {
    return [...this.matches.values()];
  }

  setArbs(rows: ArbRow[]): void {
    this.arbs = rows;
  }

  allArbs(): ArbRow[] {
    return this.arbs;
  }
}
