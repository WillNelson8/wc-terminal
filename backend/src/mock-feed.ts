// TEMPORARY demo feed. Proves the live pipeline (feed -> store -> SSE -> UI)
// end to end before the real Kalshi WS client lands in T2, which replaces this
// file wholesale. Numbers are random walks, not real markets.

import type { Market, Match } from "./model.js";
import type { Store } from "./store.js";
import type { SseHub } from "./sse-hub.js";
import type { HealthTracker } from "./health.js";

interface Seed {
  id: string;
  matchId: string;
  title: string;
  yes: number;
  poly: number | null;
}

const SEEDS: Seed[] = [
  { id: "wc-win-bra", matchId: "outright", title: "Brazil to win World Cup", yes: 62, poly: 3.1 },
  { id: "wc-win-arg", matchId: "outright", title: "Argentina to win World Cup", yes: 41, poly: -1.4 },
  { id: "wc-win-fra", matchId: "outright", title: "France to win World Cup", yes: 38, poly: 0.6 },
  { id: "wc-win-eng", matchId: "outright", title: "England to win World Cup", yes: 22, poly: null },
  { id: "bra-cro-bra", matchId: "bra-cro", title: "BRA-CRO: Brazil ML", yes: 58, poly: null },
  { id: "bra-cro-draw", matchId: "bra-cro", title: "BRA-CRO: Draw", yes: 27, poly: 0.6 },
  { id: "eng-usa-usa", matchId: "eng-usa", title: "ENG-USA: USA ML", yes: 34, poly: 4.2 },
  { id: "fra-mar-fra", matchId: "fra-mar", title: "FRA-MAR: France ML", yes: 71, poly: -0.9 },
];

const MATCHES: Match[] = [
  { id: "outright", label: "Outright winner", kickoff: null, live: false, status: "" },
  { id: "bra-cro", label: "BRA vs CRO", kickoff: Date.now() + 3_600_000, live: false, status: "" },
  { id: "eng-usa", label: "ENG vs USA", kickoff: Date.now() - 1_200_000, live: true, status: "63'" },
  { id: "fra-mar", label: "FRA vs MAR", kickoff: Date.now() + 7_200_000, live: false, status: "" },
];

const clamp = (n: number) => Math.max(1, Math.min(99, n));

export function startMockFeed(store: Store, hub: SseHub, health: HealthTracker): () => void {
  const yesById = new Map<string, number>();

  for (const m of MATCHES) store.upsertMatch(m);
  for (const s of SEEDS) {
    yesById.set(s.id, s.yes);
    store.upsertMarket(toMarket(s, s.yes, 0));
  }
  health.mark("kalshi");
  health.mark("polymarket");
  // espn is intentionally left without data so the UI shows a non-fresh source.

  function toMarket(s: Seed, yes: number, delta: number): Market {
    return {
      id: s.id,
      matchId: s.matchId,
      title: s.title,
      yesCents: yes,
      noCents: 100 - yes,
      deltaCents: delta,
      polyDivergence: s.poly,
      spark: [],
      updated: Date.now(),
    };
  }

  const tick = setInterval(() => {
    const moved: Market[] = [];
    for (const s of SEEDS) {
      if (Math.random() < 0.45) continue; // not every market moves every tick
      const prev = yesById.get(s.id)!;
      const next = clamp(prev + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.7 ? 1 : 2));
      yesById.set(s.id, next);
      const market = toMarket(s, next, next - prev);
      store.upsertMarket(market);
      moved.push(market);
    }
    if (moved.length) {
      health.mark("kalshi");
      hub.broadcast({ type: "tick", markets: moved });
    }
  }, 900);

  const healthBeat = setInterval(() => {
    hub.broadcast({ type: "health", health: health.snapshot() });
  }, 2_000);

  return () => {
    clearInterval(tick);
    clearInterval(healthBeat);
  };
}
