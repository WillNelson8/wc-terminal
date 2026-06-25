// Minimal config + secrets loader. Reads .env from the repo root (no dotenv dep:
// Node's --env-file would also work, but we parse explicitly to keep the dev
// command simple and dependency-free).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");

function loadEnvFile(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const raw = readFileSync(resolve(repoRoot, ".env"), "utf8");
    for (const line of raw.split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const eq = t.indexOf("=");
      if (eq === -1) continue;
      out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
  } catch {
    // No .env yet: fine for the mock feed.
  }
  return out;
}

const fileEnv = loadEnvFile();
function env(key: string, fallback: string): string {
  return process.env[key] ?? fileEnv[key] ?? fallback;
}

export const config = {
  repoRoot,
  // Dedicated var so a host-injected generic PORT (e.g. a preview runner setting
  // PORT=3000 for the UI) can't make the backend bind the UI's port.
  port: Number(env("BACKEND_PORT", "4000")),
  // "live" = real public Kalshi + Polymarket polling (no key needed).
  // "mock" = the offline demo feed.
  feed: env("FEED", "live") as "live" | "mock",
  kalshi: {
    keyId: env("KALSHI_API_KEY_ID", ""),
    privateKeyPath: env("KALSHI_PRIVATE_KEY_PATH", "./secrets/kalshi_private_key.pem"),
  },
  // Per-source staleness thresholds (ms). Older than `stale` -> amber/dim;
  // older than `dead` (or explicit disconnect) -> grey/strike.
  health: {
    kalshi: { stale: 5_000, dead: 20_000 },
    polymarket: { stale: 15_000, dead: 60_000 },
    espn: { stale: 120_000, dead: 600_000 },
  },
} as const;
