// Polymarket Gamma poller (public, no auth). Reads two surfaces, both used as a
// fair-value/divergence SIGNAL (we can't trade Polymarket, US-geoblocked):
//   - "World Cup Winner" event  -> team -> winner probability  (outright)
//   - every WC game (tag 102232) -> fixture pairKey -> outcome -> probability
//
// Game outcomes are the 3-way: a team's name or "draw".

import type { HealthTracker } from "./health.js";
import { normalizeTeam, pairKey, teamsFromTitle, outcomeKey } from "./match.js";

const WINNER = "https://gamma-api.polymarket.com/events?slug=world-cup-winner";
const GAMES = "https://gamma-api.polymarket.com/events?tag_id=102232&closed=false&limit=300";

interface PolyMarket {
  groupItemTitle?: string;
  question?: string;
  outcomePrices?: string;
  lastTradePrice?: number;
}
interface PolyEvent {
  title?: string;
  markets?: PolyMarket[];
}

function yesProb(m: PolyMarket): number | null {
  try {
    if (m.outcomePrices) {
      const p = parseFloat(JSON.parse(m.outcomePrices)[0]);
      if (!Number.isNaN(p)) return p;
    }
  } catch {
    /* fall through */
  }
  return typeof m.lastTradePrice === "number" ? m.lastTradePrice : null;
}

export function startPolymarket(
  health: HealthTracker,
  polyProb: Map<string, number>, // outright: team -> winner prob
  polyGames: Map<string, Map<string, number>>, // game: pairKey -> (outcomeKey -> prob)
  onUpdate: () => void,
): () => void {
  async function poll(): Promise<void> {
    try {
      const [winnerRes, gamesRes] = await Promise.all([fetch(WINNER), fetch(GAMES)]);
      if (!winnerRes.ok) throw new Error(`gamma winner ${winnerRes.status}`);
      if (!gamesRes.ok) throw new Error(`gamma games ${gamesRes.status}`);

      // outright winner
      const winnerEvents = (await winnerRes.json()) as PolyEvent[];
      for (const m of winnerEvents[0]?.markets ?? []) {
        const team = (m.groupItemTitle ?? m.question ?? "").trim();
        const p = yesProb(m);
        if (team && p != null) polyProb.set(normalizeTeam(team), p);
      }

      // per-game 3-way
      const gameEvents = (await gamesRes.json()) as PolyEvent[];
      polyGames.clear();
      for (const ev of gameEvents) {
        const teams = teamsFromTitle(ev.title ?? "");
        if (!teams) continue;
        const key = pairKey(teams[0], teams[1]);
        const outcomes = new Map<string, number>();
        for (const m of ev.markets ?? []) {
          const label = (m.groupItemTitle ?? m.question ?? "").trim();
          const p = yesProb(m);
          if (label && p != null) outcomes.set(outcomeKey(label), p);
        }
        if (outcomes.size) polyGames.set(key, outcomes);
      }

      health.mark("polymarket");
      onUpdate();
    } catch (e) {
      console.error("[polymarket] poll error:", (e as Error).message);
      health.markDead("polymarket");
      onUpdate();
    }
  }

  poll();
  const timer = setInterval(poll, 10_000);
  return () => clearInterval(timer);
}
