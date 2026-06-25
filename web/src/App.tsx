import { useEffect, useState } from "react";
import { useFeed } from "./sse";
import {
  americanToDecimal,
  computeArb,
  formatAmerican,
  kalshiToDecimal,
  parseAmerican,
  type ArbResult,
  type Leg,
} from "./manual-arb";
import type { ArbRow, Market, MatchInfo, NewsItem, SourceHealth } from "./types";

const ARB_BOOKS = ["Fliff", "Underdog"];

export function App() {
  const { matches, markets, health, arbs, connected } = useFeed();
  const [sel, setSel] = useState("outright");
  const [chart, setChart] = useState<{ id: string; title: string } | null>(null);
  const [info, setInfo] = useState<MatchInfo | null>(null);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [odds, setOdds] = useState<Record<string, string>>({});
  const [stake, setStake] = useState("100");

  useEffect(() => {
    fetch("/api/news").then((r) => r.json()).then((d) => setNews(d.items ?? [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (sel === "outright") {
      setInfo(null);
      return;
    }
    let on = true;
    setInfo(null);
    fetch(`/api/matchinfo?id=${encodeURIComponent(sel)}`)
      .then((r) => r.json())
      .then((d) => on && setInfo(d))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [sel]);

  // Outright first, then live games, then the rest by kickoff.
  const rank = (m: { id: string; live: boolean }) => (m.id === "outright" ? 0 : m.live ? 1 : 2);
  const orderedMatches = [...matches].sort(
    (a, b) => rank(a) - rank(b) || (a.kickoff ?? 0) - (b.kickoff ?? 0),
  );
  const selMatch = orderedMatches.find((m) => m.id === sel) ?? orderedMatches[0];
  const rows = [...markets.values()]
    .filter((m) => m.matchId === sel)
    .sort((a, b) => b.yesCents - a.yesCents);
  const selTickers = new Set(rows.map((r) => r.id));
  const selArbs = arbs.filter(
    (a) => a.id === `basket:${sel}` || (a.id.startsWith("comp:") && selTickers.has(a.id.slice(5))),
  );

  // If the stream is down, the feed is dead regardless of last-known health.
  const kalshi = health.find((h) => h.source === "kalshi");
  const pricesStale = !connected || kalshi?.tier !== "fresh";

  return (
    <div className="app">
      <div className="statusbar">
        <span className="brand">WC TERMINAL · KALSHI · read-only</span>
        <span className="health">
          {!connected && <span className="badge dead">STREAM DOWN</span>}
          {health.map((h) => (
            <HealthBadge key={h.source} h={h} live={connected} />
          ))}
        </span>
      </div>

      <div className="chips">
        {orderedMatches.map((m) => (
          <button
            key={m.id}
            className={`chip${m.id === sel ? " on" : ""}${m.live ? " live" : ""}`}
            onClick={() => setSel(m.id)}
          >
            {m.live && <span className="dot" />}
            {m.id === "outright" ? "Outright" : m.label}
          </button>
        ))}
      </div>

      {sel !== "outright" && info?.found && <MatchInfoPanel info={info} />}

      <div className={`panel${pricesStale ? " staleish" : ""}`}>
        <div className="panel-head">
          <span>
            {selMatch?.id === "outright" ? "LIVE PRICES · outright winner" : `LIVE PRICES · ${selMatch?.label ?? ""}`}
            {selMatch?.live && selMatch.status ? ` · LIVE ${selMatch.status}` : ""} · {rows.length} markets
          </span>
          <span>cents · Δ vs last · POLY = divergence pts · click a row for chart</span>
        </div>
        <div className="row head">
          <span className="t-title">MATCH / MARKET</span>
          <span className="cell-r">YES</span>
          <span className="cell-r">NO</span>
          <span className="cell-r">Δ</span>
          <span className="cell-r">POLY</span>
          <span className="cell-r">TREND</span>
        </div>
        {rows.length === 0 ? (
          <div className="empty">connecting to feed…</div>
        ) : (
          rows.map((m) => (
            <PriceRow key={m.id} m={m} onSelect={() => setChart({ id: m.id, title: m.title })} />
          ))
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <span>INTERNAL ARB · net of fee + far-touch</span>
          <span>net-positive only</span>
        </div>
        {selArbs.length === 0 ? (
          <div className="empty">no edge — basket/complement is negative after fees</div>
        ) : (
          <>
            <div className="row arb head">
              <span className="t-title">OPPORTUNITY</span>
              <span className="cell-r">GROSS</span>
              <span className="cell-r">FEE</span>
              <span className="cell-r">NET</span>
              <span className="cell-r">SIZE</span>
            </div>
            {selArbs.map((a) => (
              <ArbRowView key={a.id} a={a} />
            ))}
          </>
        )}
      </div>

      {sel !== "outright" && rows.length >= 2 && (
        <ArbCalculator rows={rows} odds={odds} setOdds={setOdds} stake={stake} setStake={setStake} />
      )}

      <NewsPanel items={news} />

      {chart && <ChartOverlay id={chart.id} title={chart.title} onClose={() => setChart(null)} />}
    </div>
  );
}

function ArbCalculator({
  rows,
  odds,
  setOdds,
  stake,
  setStake,
}: {
  rows: Market[];
  odds: Record<string, string>;
  setOdds: (fn: (o: Record<string, string>) => Record<string, string>) => void;
  stake: string;
  setStake: (s: string) => void;
}) {
  const legs: Leg[] = rows.map((m) => {
    const candidates = [];
    const k = kalshiToDecimal(m.yesCents);
    if (k) candidates.push({ book: "Kalshi", decimal: k, display: `${m.yesCents}¢` });
    for (const b of ARB_BOOKS) {
      const a = parseAmerican(odds[`${m.id}|${b}`] ?? "");
      if (a !== null) candidates.push({ book: b, decimal: americanToDecimal(a), display: formatAmerican(a) });
    }
    return { label: m.title, candidates };
  });
  const result = computeArb(legs, Number(stake) || 0);
  const set = (key: string, v: string) => setOdds((o) => ({ ...o, [key]: v }));

  return (
    <div className="panel">
      <div className="panel-head">
        <span>ARB CALCULATOR · American odds (+150, -120)</span>
        <span>Kalshi live + your Fliff / Underdog</span>
      </div>
      <div className="arbcalc">
        <div className="ac-row ac-head">
          <span>OUTCOME</span>
          <span className="cell-r">KALSHI</span>
          <span className="cell-r">FLIFF</span>
          <span className="cell-r">UNDERDOG</span>
        </div>
        {rows.map((m) => (
          <div className="ac-row" key={m.id}>
            <span className="t-title">{m.title}</span>
            <span className="cell-r t-no">{m.yesCents}¢</span>
            {ARB_BOOKS.map((b) => (
              <span className="cell-r" key={b}>
                <input
                  className="oddsin"
                  placeholder="+/-"
                  value={odds[`${m.id}|${b}`] ?? ""}
                  onChange={(e) => set(`${m.id}|${b}`, e.target.value)}
                />
              </span>
            ))}
          </div>
        ))}
        <div className="ac-stake">
          stake $
          <input className="stakein" value={stake} onChange={(e) => setStake(e.target.value)} />
        </div>
      </div>
      <ArbResultView result={result} />
    </div>
  );
}

function ArbResultView({ result }: { result: ArbResult }) {
  if (!result.complete) {
    return <div className="empty">enter odds so every outcome has at least one price (Kalshi counts as one)</div>;
  }
  return (
    <div className="arbres">
      <div className={result.arb ? "arbwin" : "arbnone"}>
        {result.arb
          ? `ARB +${result.roiPct.toFixed(2)}% · profit $${result.profit.toFixed(2)} on $${result.totalStake.toFixed(0)}`
          : `no arb — ${result.holdPct.toFixed(1)}% hold (need below 0%). cheapest book per outcome:`}
      </div>
      {result.picks.map((p, i) => (
        <div className="ac-row pick" key={i}>
          <span className="t-title">{p.label}</span>
          <span className="edge">{p.book}</span>
          <span className="cell-r t-no">{p.display}</span>
          <span className="cell-r">{result.arb ? `bet $${p.stake.toFixed(2)}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

function MatchInfoPanel({ info }: { info: MatchInfo }) {
  return (
    <div className="panel">
      <div className="panel-head">
        <span>MATCH INFO{info.status ? ` · ${info.status}` : ""}</span>
        <span>{info.venue}</span>
      </div>
      <div className="minfo">
        {info.teams.map((t) => (
          <div key={t.name} className="forms">
            <span className="fteam">{t.name}</span>
            <span className="formrow">
              <span className="flabel">last 5</span>
              {t.form.map((f, i) => (
                <span
                  key={i}
                  className={`fbox ${f.r === "W" ? "fw" : f.r === "L" ? "fl" : "fd"}`}
                  title={`${f.r} ${f.score} v ${f.opp}`}
                >
                  {f.r || "·"}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
      <div className="h2h">
        <div className="sec-label">HEAD TO HEAD</div>
        {info.h2h.length === 0 ? (
          <div className="evtxt">no prior meetings</div>
        ) : (
          info.h2h.map((g, i) => (
            <div key={i} className="h2hrow">
              <span className="evmin">{g.date.slice(0, 4)}</span>
              <span className={g.result === "W" ? "up" : g.result === "L" ? "down" : "flat"}>{g.result || "·"}</span>
              <span>{g.score}</span>
              <span className="t-no">v {g.opp}</span>
              <span className="na">{g.comp}</span>
            </div>
          ))
        )}
      </div>

      {info.lineups.some((l) => l.starters.length > 0) && (
        <div className="lineups">
          {info.lineups
            .filter((l) => l.starters.length > 0)
            .map((l) => (
            <div key={l.team} className="lineup">
              <div className="sec-label">
                {l.team}
                {l.formation ? ` · ${l.formation}` : ""}
              </div>
              <div className="xi">
                {l.starters.map((p, i) => (
                  <div key={i} className="player">
                    <span className="jersey">{p.jersey}</span>
                    <span className="pname">{p.name}</span>
                    <span className="pos">{p.pos}</span>
                  </div>
                ))}
              </div>
              {l.subs.length > 0 && (
                <div className="subs">subs: {l.subs.map((s) => s.name).join(", ")}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {info.events.length > 0 && (
        <div className="events">
          {info.events.map((e, i) => (
            <div key={i} className="evrow">
              <span className="evmin">{e.min}</span>
              <span className={e.goal ? "evgoal" : "evtxt"}>{e.text}</span>
            </div>
          ))}
        </div>
      )}
      {info.news.length > 0 && (
        <div className="matchnews">
          <div className="sec-label">MATCH NEWS</div>
          {info.news.map((n, i) => (
            <a key={i} className="newsrow" href={n.link} target="_blank" rel="noreferrer">
              {n.headline}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function NewsPanel({ items }: { items: NewsItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="panel">
      <div className="panel-head">
        <span>WORLD CUP NEWS</span>
        <span>via ESPN</span>
      </div>
      {items.map((n, i) => (
        <a key={i} className="newsrow" href={n.link} target="_blank" rel="noreferrer">
          {n.headline}
        </a>
      ))}
    </div>
  );
}

function ArbRowView({ a }: { a: ArbRow }) {
  return (
    <div className="row arb">
      <span className="t-title">{a.label}</span>
      <span className="cell-r t-no">{a.grossCents}¢</span>
      <span className="cell-r t-no">{a.feeCents}¢</span>
      <span className="cell-r edge">+{a.netCents}¢</span>
      <span className="cell-r">{a.maxSize}</span>
    </div>
  );
}

function HealthBadge({ h, live }: { h: SourceHealth; live: boolean }) {
  const tier = !live && h.source === "kalshi" ? "dead" : h.tier;
  const age = h.ageMs < 0 ? "—" : `${Math.round(h.ageMs / 1000)}s`;
  const label =
    tier === "dead" ? "DEAD" : tier === "stale" ? `${age} STALE` : age;
  return <span className={`badge ${tier}`}>{h.source.toUpperCase()} {label}</span>;
}

function PriceRow({ m, onSelect }: { m: Market; onSelect: () => void }) {
  const dCls = m.deltaCents > 0 ? "up" : m.deltaCents < 0 ? "down" : "flat";
  const dTxt = `${m.deltaCents > 0 ? "+" : ""}${m.deltaCents}`;
  const poly =
    m.polyDivergence === null ? (
      <span className="na">n/a</span>
    ) : (
      <span className={m.polyDivergence >= 0 ? "edge" : "down"}>
        {m.polyDivergence > 0 ? "+" : ""}
        {m.polyDivergence.toFixed(1)}
      </span>
    );
  return (
    <div className="row price" onClick={onSelect}>
      <span className="t-title">{m.title}</span>
      <span className="cell-r t-yes">{m.yesCents}¢</span>
      <span className="cell-r t-no">{m.noCents}¢</span>
      <span className={`cell-r ${dCls}`}>{dTxt}</span>
      <span className="cell-r">{poly}</span>
      <span className="spark">
        <Sparkline values={m.spark} />
      </span>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const W = 60;
  const H = 16;
  if (values.length < 2) return <svg width={W} height={H} aria-hidden="true" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (W - 2) + 1;
      const y = H - 1 - ((v - min) / span) * (H - 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const dir = values[values.length - 1]! - values[0]!;
  const stroke = dir > 0 ? "var(--up)" : dir < 0 ? "var(--down)" : "var(--flat)";
  return (
    <svg width={W} height={H} aria-hidden="true">
      <polyline points={pts} fill="none" stroke={stroke} strokeWidth="1" />
    </svg>
  );
}

function ChartOverlay({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const [points, setPoints] = useState<Array<{ ts: number; yes: number }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let on = true;
    setLoading(true);
    fetch(`/api/history?ticker=${encodeURIComponent(id)}&n=2000`)
      .then((r) => r.json())
      .then((d) => {
        if (on) {
          setPoints(d.points ?? []);
          setLoading(false);
        }
      })
      .catch(() => on && setLoading(false));
    return () => {
      on = false;
    };
  }, [id]);

  const W = 640;
  const H = 240;
  const PAD = 34;
  const ys = points.map((p) => p.yes);
  const min = ys.length ? Math.min(...ys) : 0;
  const max = ys.length ? Math.max(...ys) : 100;
  const span = max - min || 1;
  const t0 = points.length ? points[0]!.ts : 0;
  const t1 = points.length ? points[points.length - 1]!.ts : 1;
  const tspan = t1 - t0 || 1;
  const xy = (p: { ts: number; yes: number }) => {
    const x = PAD + ((p.ts - t0) / tspan) * (W - PAD * 2);
    const y = PAD + (1 - (p.yes - min) / span) * (H - PAD * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const last = ys.length ? ys[ys.length - 1]! : 0;
  const dir = ys.length ? last - ys[0]! : 0;
  const stroke = dir > 0 ? "var(--up)" : dir < 0 ? "var(--down)" : "var(--flat)";

  return (
    <div className="overlay" onClick={onClose}>
      <div className="chartbox" onClick={(e) => e.stopPropagation()}>
        <div className="chart-head">
          <span>{title}</span>
          <button className="chip" onClick={onClose}>close</button>
        </div>
        {loading ? (
          <div className="empty">loading history…</div>
        ) : points.length < 2 ? (
          <div className="empty">not enough history yet — prices need to move a few times</div>
        ) : (
          <svg width={W} height={H}>
            <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="var(--grid)" />
            <line x1={PAD} y1={PAD} x2={PAD} y2={H - PAD} stroke="var(--grid)" />
            <polyline points={points.map(xy).join(" ")} fill="none" stroke={stroke} strokeWidth="1.5" />
            <text x={4} y={PAD + 4} className="ax">{max}¢</text>
            <text x={4} y={H - PAD} className="ax">{min}¢</text>
            <text x={W - PAD} y={H - 8} className="ax" textAnchor="end">last {last}¢ · {points.length} pts</text>
          </svg>
        )}
      </div>
    </div>
  );
}
