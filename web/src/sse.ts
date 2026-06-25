// SSE hook. Connects to /stream, applies snapshot/tick/health events into state.
// EventSource auto-reconnects; we surface connection loss so the UI can mark the
// whole feed dead rather than showing stale-looking-live prices.

import { useEffect, useRef, useState } from "react";
import type { ArbRow, Market, Match, SourceHealth, StreamEvent } from "./types";

export interface FeedState {
  matches: Match[];
  markets: Map<string, Market>;
  health: SourceHealth[];
  arbs: ArbRow[];
  connected: boolean;
}

export function useFeed(): FeedState {
  const [matches, setMatches] = useState<Match[]>([]);
  const marketsRef = useRef<Map<string, Market>>(new Map());
  const [, force] = useState(0);
  const [health, setHealth] = useState<SourceHealth[]>([]);
  const [arbs, setArbs] = useState<ArbRow[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const es = new EventSource("/stream");
    const rerender = () => force((n) => n + 1);

    const apply = (e: MessageEvent) => {
      const ev = JSON.parse(e.data) as StreamEvent;
      if (ev.type === "snapshot") {
        setMatches(ev.matches);
        marketsRef.current = new Map(ev.markets.map((m) => [m.id, m]));
        setHealth(ev.health);
        setArbs(ev.arbs);
        rerender();
      } else if (ev.type === "tick") {
        for (const m of ev.markets) marketsRef.current.set(m.id, m);
        rerender();
      } else if (ev.type === "health") {
        setHealth(ev.health);
      } else if (ev.type === "arb") {
        setArbs(ev.arbs);
      }
    };

    es.addEventListener("snapshot", apply);
    es.addEventListener("tick", apply);
    es.addEventListener("health", apply);
    es.addEventListener("arb", apply);
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);

    return () => es.close();
  }, []);

  return { matches, markets: marketsRef.current, health, arbs, connected };
}
