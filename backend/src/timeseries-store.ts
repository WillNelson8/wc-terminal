// Durable price-tick history (Node's built-in node:sqlite, WAL, batched writes).
// Sparklines are driven by an in-memory ring hydrated from here at boot, so they
// survive restarts; this file is the source of truth and enables longer charts.
//
//   poll --(changed price)--> insertMany(batch) --> ticks table
//   boot --------------------> recent(ticker, N) --> hydrate ring
//   boot --------------------> prune(retentionMs)

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { config } from "./config.js";

export interface TickRow {
  ticker: string;
  ts: number;
  yes: number;
}

export class TimeseriesStore {
  private db: DatabaseSync;
  private insertStmt;
  private recentStmt;

  constructor() {
    const path = resolve(config.repoRoot, "data", "ticks.db");
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA synchronous = NORMAL");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS ticks (ticker TEXT NOT NULL, ts INTEGER NOT NULL, yes INTEGER NOT NULL)",
    );
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_ticks_ticker_ts ON ticks (ticker, ts)");
    this.insertStmt = this.db.prepare("INSERT INTO ticks (ticker, ts, yes) VALUES (?, ?, ?)");
    this.recentStmt = this.db.prepare(
      "SELECT yes FROM ticks WHERE ticker = ? ORDER BY ts DESC LIMIT ?",
    );
  }

  insertMany(rows: TickRow[]): void {
    if (rows.length === 0) return;
    this.db.exec("BEGIN");
    try {
      for (const r of rows) this.insertStmt.run(r.ticker, r.ts, r.yes);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // Oldest -> newest YES values for a ticker.
  recent(ticker: string, limit: number): number[] {
    const rows = this.recentStmt.all(ticker, limit) as Array<{ yes: number }>;
    return rows.map((r) => r.yes).reverse();
  }

  // Oldest -> newest {ts, yes} for the expand-to-chart view.
  history(ticker: string, limit: number): Array<{ ts: number; yes: number }> {
    const rows = this.db
      .prepare("SELECT ts, yes FROM ticks WHERE ticker = ? ORDER BY ts DESC LIMIT ?")
      .all(ticker, limit) as Array<{ ts: number; yes: number }>;
    return rows.reverse();
  }

  prune(retentionMs: number): void {
    this.db.prepare("DELETE FROM ticks WHERE ts < ?").run(Date.now() - retentionMs);
  }
}
