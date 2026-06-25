// Kalshi market-data poller (public REST, no auth). Pulls two surfaces:
//   - the outright winner event (48 teams)           -> group "outright"
//   - every open per-game event (Win / Draw / Win)   -> group = game event ticker
// Each game's three outcomes form a mutually-exclusive basket the arb engine
// checks on its own. The signed WebSocket stays a later upgrade.
//
// Prices arrive as *_dollars (0..1 probability). YES cents = round(p * 100).

import type { Store } from "./store.js";
import type { HealthTracker } from "./health.js";
import type { Market, Match } from "./model.js";
import type { Quote } from "./arb-engine.js";
import type { TimeseriesStore, TickRow } from "./timeseries-store.js";
import { pairKey } from "./match.js";
import type { LiveInfo } from "./espn-client.js";

const BASE = "https://api.elections.kalshi.com/trade-api/v2";
const WINNER_EVENT = "KXMENWORLDCUP-26";
const GAME_SERIES = "KXWCGAME";
const SPARK_LEN = 30;

interface KMarket {
  ticker: string;
  yes_sub_title?: string;
  yes_bid_dollars?: number;
  yes_ask_dollars?: number;
  no_ask_dollars?: number;
  last_price_dollars?: number;
  yes_ask_size_fp?: number;
  yes_bid_size_fp?: number; // = depth resting on the NO ask (unified orderbook)
}

const MONTHS: Record<string, number> = {
  JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
  JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11,
};

// "KXWCGAME-26JUN27JORARG" -> kickoff-ish epoch ms (date only), or null.
function kickoffFromTicker(eventTicker: string): number | null {
  const m = eventTicker.match(/-(\d{2})([A-Z]{3})(\d{2})/);
  if (!m) return null;
  const [, yy, mon, dd] = m;
  const month = MONTHS[mon!];
  if (month == null) return null;
  return Date.UTC(2000 + Number(yy), month, Number(dd));
}

const toCents = (d: number | undefined | null): number | null =>
  d == null ? null : Math.round(d * 100);

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return (await r.json()) as T;
}

export function startKalshi(
  store: Store,
  ts: TimeseriesStore,
  health: HealthTracker,
  quotes: Map<string, Quote>,
  liveByPair: Map<string, LiveInfo>,
  onUpdate: () => void,
): () => void {
  store.upsertMatch({ id: "outright", label: "Outright winner", kickoff: null, live: false, status: "" });
  const prevYes = new Map<string, number>();
  const rings = new Map<string, number[]>();

  // Adapt one raw Kalshi market into the canonical model + a quote + spark tick.
  function ingest(km: KMarket, matchId: string, group: string, groupLabel: string, now: number, changed: TickRow[]): void {
    const subtitle = (km.yes_sub_title ?? "").trim();
    if (!subtitle) return;
    const team = subtitle.toLowerCase() === "tie" ? "Draw" : subtitle;
    const prob = km.last_price_dollars ?? km.yes_ask_dollars ?? km.yes_bid_dollars;
    if (prob == null) return;
    const yesCents = Math.round(prob * 100);
    const prev = prevYes.get(km.ticker);
    const delta = prev == null ? 0 : yesCents - prev;
    prevYes.set(km.ticker, yesCents);

    let ring = rings.get(km.ticker);
    if (!ring) {
      ring = ts.recent(km.ticker, SPARK_LEN);
      rings.set(km.ticker, ring);
    }
    if (ring.length === 0 || ring[ring.length - 1] !== yesCents) {
      ring.push(yesCents);
      if (ring.length > SPARK_LEN) ring.shift();
      changed.push({ ticker: km.ticker, ts: now, yes: yesCents });
    }

    const market: Market = {
      id: km.ticker,
      matchId,
      title: team,
      yesCents,
      noCents: 100 - yesCents,
      deltaCents: delta,
      polyDivergence: null,
      spark: [...ring],
      updated: now,
    };
    store.upsertMarket(market);

    quotes.set(km.ticker, {
      ticker: km.ticker,
      team,
      group,
      groupLabel,
      yesAskCents: toCents(km.yes_ask_dollars),
      noAskCents: toCents(km.no_ask_dollars),
      yesAskSize: km.yes_ask_size_fp ?? 0,
      noAskSize: km.yes_bid_size_fp ?? 0,
    });
  }

  // Outright winner. Independent so a games hiccup never suppresses it.
  async function pollWinner(now: number, changed: TickRow[]): Promise<boolean> {
    try {
      const winner = await getJson<{ markets: KMarket[] }>(
        `${BASE}/markets?event_ticker=${WINNER_EVENT}&limit=80`,
      );
      for (const km of winner.markets) {
        ingest(km, "outright", "outright", "Outright winner", now, changed);
      }
      return true;
    } catch (e) {
      console.error("[kalshi] winner poll error:", (e as Error).message);
      return false;
    }
  }

  // Open per-game markets. Independent so a winner hiccup never suppresses it.
  async function pollGames(now: number, changed: TickRow[]): Promise<boolean> {
    try {
      const events = await getJson<{ events: Array<{ event_ticker: string; title?: string }> }>(
        `${BASE}/events?series_ticker=${GAME_SERIES}&status=open&limit=200`,
      );
      const openGames = new Map<string, string>();
      for (const e of events.events) openGames.set(e.event_ticker, e.title ?? e.event_ticker);

      const gameMarkets = await getJson<{ markets: KMarket[] }>(
        `${BASE}/markets?series_ticker=${GAME_SERIES}&limit=400`,
      );
      for (const km of gameMarkets.markets) {
        const ev = km.ticker.slice(0, km.ticker.lastIndexOf("-"));
        const title = openGames.get(ev);
        if (!title) continue; // not an open game
        const teams = title.split(/\s+vs\.?\s+/i);
        const li = teams.length === 2 ? liveByPair.get(pairKey(teams[0]!, teams[1]!)) : undefined;
        store.upsertMatch({
          id: ev,
          label: title,
          kickoff: kickoffFromTicker(ev),
          live: li?.live ?? false,
          status: li?.detail ?? "",
        });
        ingest(km, ev, ev, title, now, changed);
      }
      return true;
    } catch (e) {
      console.error("[kalshi] games poll error:", (e as Error).message);
      return false;
    }
  }

  async function poll(): Promise<void> {
    const now = Date.now();
    const changed: TickRow[] = [];
    const [winnerOk, gamesOk] = await Promise.all([
      pollWinner(now, changed),
      pollGames(now, changed),
    ]);
    ts.insertMany(changed);
    if (winnerOk || gamesOk) health.mark("kalshi");
    else health.markDead("kalshi");
    onUpdate();
  }

  poll();
  const timer = setInterval(poll, 4_000);
  return () => clearInterval(timer);
}
