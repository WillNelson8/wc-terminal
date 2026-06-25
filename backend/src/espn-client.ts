// ESPN scoreboard (public, unofficial) for live-game status only. We don't trade
// on it; it tells us which Kalshi fixtures are in-play so the UI can surface them.
// Best-effort: unofficial endpoint, so failures are swallowed (games just won't
// show LIVE rather than breaking the feed).

import { pairKey } from "./match.js";

const URL = "https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world/scoreboard";

export interface LiveInfo {
  live: boolean; // ESPN state === "in"
  detail: string; // "63'", "HT", "FT", "Scheduled"
}

interface EspnResp {
  events?: Array<{
    status?: { type?: { state?: string; shortDetail?: string } };
    competitions?: Array<{ competitors?: Array<{ team?: { displayName?: string; name?: string } }> }>;
  }>;
}

export function startEspn(liveByPair: Map<string, LiveInfo>, onUpdate: () => void): () => void {
  async function poll(): Promise<void> {
    try {
      const r = await fetch(URL);
      if (!r.ok) throw new Error(`espn ${r.status}`);
      const j = (await r.json()) as EspnResp;
      const next = new Map<string, LiveInfo>();
      for (const e of j.events ?? []) {
        const teams = (e.competitions?.[0]?.competitors ?? [])
          .map((c) => c.team?.displayName ?? c.team?.name ?? "")
          .filter(Boolean);
        if (teams.length < 2) continue;
        const state = e.status?.type?.state ?? "";
        next.set(pairKey(teams[0]!, teams[1]!), {
          live: state === "in",
          detail: e.status?.type?.shortDetail ?? "",
        });
      }
      liveByPair.clear();
      for (const [k, v] of next) liveByPair.set(k, v);
      onUpdate();
    } catch {
      // unofficial endpoint; never let it break the feed
    }
  }
  poll();
  const timer = setInterval(poll, 30_000);
  return () => clearInterval(timer);
}
