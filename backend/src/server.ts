// node:http server (zero framework deps). Routes:
//   GET /stream       -> SSE: snapshot then tick/health events
//   GET /api/health   -> current per-source health (JSON)
//   GET /api/markets  -> current snapshot (JSON, for debugging)

import { createServer, type Server } from "node:http";
import type { Store } from "./store.js";
import type { SseHub } from "./sse-hub.js";
import type { HealthTracker } from "./health.js";
import type { TimeseriesStore } from "./timeseries-store.js";
import type { StreamEvent } from "./model.js";
import { getMatchInfo, getNews } from "./espn-info.js";
import { teamsFromTitle, pairKey } from "./match.js";

export function createHttpServer(
  store: Store,
  hub: SseHub,
  health: HealthTracker,
  ts: TimeseriesStore,
  port: number,
): Server {
  const server = createServer(async (req, res) => {
    const url = req.url ?? "/";

    if (url.startsWith("/stream")) {
      const snapshot: StreamEvent = {
        type: "snapshot",
        matches: store.allMatches(),
        markets: store.allMarkets(),
        health: health.snapshot(),
        arbs: store.allArbs(),
      };
      hub.register(res, snapshot);
      return;
    }

    if (url.startsWith("/api/health")) {
      return json(res, { health: health.snapshot(), clients: hub.clientCount });
    }

    if (url.startsWith("/api/markets")) {
      return json(res, { matches: store.allMatches(), markets: store.allMarkets() });
    }

    if (url.startsWith("/api/history")) {
      const q = new URL(url, "http://localhost");
      const ticker = q.searchParams.get("ticker") ?? "";
      const n = Math.min(Number(q.searchParams.get("n") ?? "500"), 5000);
      return json(res, { ticker, points: ticker ? ts.history(ticker, n) : [] });
    }

    if (url.startsWith("/api/news")) {
      return json(res, { items: await getNews() });
    }

    if (url.startsWith("/api/matchinfo")) {
      const q = new URL(url, "http://localhost");
      const match = store.allMatches().find((m) => m.id === q.searchParams.get("id"));
      const teams = match ? teamsFromTitle(match.label) : null;
      if (!match || !match.kickoff || !teams) {
        return json(res, { found: false, venue: "", status: "", teams: [], events: [], news: [] });
      }
      const date = new Date(match.kickoff).toISOString().slice(0, 10).replace(/-/g, "");
      return json(res, await getMatchInfo(date, pairKey(teams[0], teams[1])));
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("not found");
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(`[backend] port ${port} is already in use. Set BACKEND_PORT to a free port.`);
    } else {
      console.error("[backend] server error:", err);
    }
    process.exit(1);
  });
  server.listen(port, () => {
    console.log(`[backend] listening on http://localhost:${port}`);
  });
  return server;
}

function json(res: import("node:http").ServerResponse, body: unknown): void {
  res.writeHead(200, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify(body));
}
