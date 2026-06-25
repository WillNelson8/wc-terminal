// Per-source data-health tracker. The core safety affordance: a tool you act on
// by hand must never show stale data as if it were live.
//
//   mark(source)        every time fresh data arrives
//   markDead(source)    on disconnect / token failure
//
//        +----------- data arrives -----------+
//        v                                    |
//   [FRESH] --age > stale--> [STALE] --age > dead OR disconnect--> [DEAD]
//        ^------------------- data arrives ----------------------------+
//
import type { SourceHealth, SourceId, HealthTier } from "./model.js";
import { config } from "./config.js";

interface Entry {
  lastGood: number | null;
  forcedDead: boolean;
}

const sources: SourceId[] = ["kalshi", "polymarket"];

export class HealthTracker {
  private entries = new Map<SourceId, Entry>(
    sources.map((s) => [s, { lastGood: null, forcedDead: false }]),
  );

  mark(source: SourceId): void {
    this.entries.set(source, { lastGood: Date.now(), forcedDead: false });
  }

  markDead(source: SourceId): void {
    const e = this.entries.get(source);
    if (e) e.forcedDead = true;
  }

  private tier(source: SourceId, ageMs: number, forcedDead: boolean): HealthTier {
    const t = config.health[source];
    if (forcedDead || ageMs >= t.dead) return "dead";
    if (ageMs >= t.stale) return "stale";
    return "fresh";
  }

  snapshot(): SourceHealth[] {
    const now = Date.now();
    return sources.map((source) => {
      const e = this.entries.get(source)!;
      const ageMs = e.lastGood === null ? Infinity : now - e.lastGood;
      const tier =
        e.lastGood === null && !e.forcedDead
          ? "dead"
          : this.tier(source, ageMs, e.forcedDead);
      return {
        source,
        tier,
        ageMs: Number.isFinite(ageMs) ? ageMs : -1,
        lastGood: e.lastGood,
      };
    });
  }
}
