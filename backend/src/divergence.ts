// Divergence = Kalshi implied prob - Polymarket implied prob, in percentage
// points (signed). Positive (blue in the UI) = Kalshi prices the outcome higher.
// null = no confident Polymarket match. A SIGNAL, not arbitrage (Polymarket is
// US-geoblocked), feeding manual Kalshi bets.
//
// Outright winner markets compare team -> winner prob.
// Game markets compare (fixture pairKey, outcome) -> 3-way prob.

import type { Store } from "./store.js";
import { normalizeTeam, pairKey, teamsFromTitle, outcomeKey } from "./match.js";

export function recomputeDivergence(
  store: Store,
  polyProb: Map<string, number>,
  polyGames: Map<string, Map<string, number>>,
): void {
  // matchId -> fixture pairKey (from the match label), for game markets.
  const matchPair = new Map<string, string>();
  for (const m of store.allMatches()) {
    if (m.id === "outright") continue;
    const teams = teamsFromTitle(m.label);
    if (teams) matchPair.set(m.id, pairKey(teams[0], teams[1]));
  }

  for (const m of store.allMarkets()) {
    let p: number | undefined;
    if (m.matchId === "outright") {
      p = polyProb.get(normalizeTeam(m.title));
    } else {
      const key = matchPair.get(m.matchId);
      if (key) p = polyGames.get(key)?.get(outcomeKey(m.title));
    }
    m.polyDivergence = p == null ? null : Math.round((m.yesCents / 100 - p) * 1000) / 10;
  }
}
