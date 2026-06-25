// Boot. Wires the feed -> store -> SSE pipeline. Supervisor/auto-restart and the
// real Kalshi client land in later tasks; for now a guard logs crashes loudly so
// a dead backend is never mistaken for a quiet one.

import { config } from "./config.js";
import { Store } from "./store.js";
import { SseHub } from "./sse-hub.js";
import { HealthTracker } from "./health.js";
import { createHttpServer } from "./server.js";
import { startMockFeed } from "./mock-feed.js";
import { startKalshi } from "./kalshi-client.js";
import { startPolymarket } from "./polymarket-client.js";
import { recomputeDivergence } from "./divergence.js";
import { computeArbs, type Quote } from "./arb-engine.js";
import { TimeseriesStore } from "./timeseries-store.js";
import { startEspn, type LiveInfo } from "./espn-client.js";

const store = new Store();
const hub = new SseHub();
const health = new HealthTracker();
const ts = new TimeseriesStore();
ts.prune(30 * 24 * 60 * 60 * 1000); // keep ~30 days of ticks

createHttpServer(store, hub, health, ts, config.port);

// team -> Polymarket implied probability, shared between the poly client and
// the divergence recompute.
const polyProb = new Map<string, number>();
// fixture pairKey -> (outcomeKey -> Polymarket prob), for per-game divergence.
const polyGames = new Map<string, Map<string, number>>();
// ticker -> latest Kalshi quote (ask/size), shared with the arb engine.
const quotes = new Map<string, Quote>();
// fixture pair key -> ESPN live status, shared with the kalshi poller.
const liveByPair = new Map<string, LiveInfo>();

function pushUpdate(): void {
  recomputeDivergence(store, polyProb, polyGames);
  store.setArbs(computeArbs([...quotes.values()]));
  hub.broadcast({ type: "tick", markets: store.allMarkets() });
  hub.broadcast({ type: "arb", arbs: store.allArbs() });
  hub.broadcast({ type: "health", health: health.snapshot() });
}

let stopFeed: () => void;
if (config.feed === "mock") {
  stopFeed = startMockFeed(store, hub, health);
  console.log("[backend] MOCK feed running. Open the UI on :3000.");
} else {
  const stopK = startKalshi(store, ts, health, quotes, liveByPair, pushUpdate);
  const stopP = startPolymarket(health, polyProb, polyGames, pushUpdate);
  const stopE = startEspn(liveByPair, pushUpdate);
  stopFeed = () => {
    stopK();
    stopP();
    stopE();
  };
  console.log("[backend] LIVE feed: Kalshi (REST) + Polymarket (Gamma) + ESPN (live status). UI on :3000.");
}

function shutdown(signal: string) {
  console.log(`[backend] ${signal} received, shutting down.`);
  stopFeed();
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("uncaughtException", (err) => {
  console.error("[backend] uncaughtException:", err);
});
process.on("unhandledRejection", (err) => {
  console.error("[backend] unhandledRejection:", err);
});
