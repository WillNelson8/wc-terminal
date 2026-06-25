# WC Terminal

Personal, read-only "Bloomberg terminal" for the 2026 World Cup on Kalshi.
Local-first, single-user. The app never places trades — you read signals and
click buy in Kalshi yourself.

## Requirements

- **Node.js 24 or newer** (uses the built-in `node:sqlite` module). Check with `node -v`.
- macOS or Linux (the `./start` launcher is a bash script). On Windows use WSL.

## Run it

```bash
git clone https://github.com/WillNelson8/wc-terminal.git
cd wc-terminal
./start
```

First run installs dependencies and creates `.env` from `.env.example`. Then open:

**http://localhost:3000**

Stop with Ctrl-C (stops backend + UI together). No API key is needed — it runs
on public read endpoints out of the box.

## What's here (all live)

- **Real live data, no API key needed.** Public read endpoints only:
  - Kalshi Men's World Cup winner markets (48 teams) + every open per-game
    market (Win / Draw / Win) via public REST polling.
  - Polymarket implied probabilities (winner + per-game) via the Gamma API.
  - ESPN public soccer API for live scores, lineups, form, head-to-head, and
    per-game news.
- **Divergence:** POLY column = Kalshi implied % − Polymarket implied %, signed.
- **Internal arb engine:** complementary + winner-basket edges, net of Kalshi's
  convex fee, far-touch (ask) pricing, liquidity-gated.
- **Manual cross-book arb calculator:** enter Fliff / Underdog American odds
  (+150 / -120) per match; it finds arbitrage vs Kalshi and the exact stake per
  leg for equal return.
- **SQLite tick history + sparklines** that survive restarts; click any price
  row for a full price chart.
- **Match info panel:** venue, live status, last-5 form, goals/cards timeline,
  starting XIs, head-to-head, and tailored per-game news.
- Dense terminal UI, sorted most-likely-first, with three-tier health badges.

Read-only: nothing here trades or touches money.

Note: this uses Kalshi's PUBLIC market-data REST (no auth). The authenticated
WebSocket (tick-level real time + your account) is an optional later upgrade and
is the only thing that would need a Kalshi API key.

## Layout

```
backend/   Node/TS service (node:http + SSE), in-memory store, SQLite history, feeds
web/       Vite + React terminal UI
shared/    canonical model spec (mirrored into each package)
.env       your config (gitignored; optional Kalshi key)
```

## Config (`.env`)

| Key | Meaning |
|-----|---------|
| `BACKEND_PORT` | backend port (default 4000; the UI on :3000 proxies to it) |
| `FEED` | `live` (default, real public data) or `mock` (demo feed) |
| `KALSHI_API_KEY_ID` | optional Kalshi API key id (only for the future authed WS) |
| `KALSHI_PRIVATE_KEY_PATH` | optional path to your Kalshi RSA private key |

## Tests

```bash
npm test
```
