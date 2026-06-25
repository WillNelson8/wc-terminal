// Per-match info + news from ESPN's public soccer API (free, no key). Used for
// the MATCH INFO and NEWS panels. ESPN's payload is deeply nested and untyped,
// so we parse defensively with `any` at this boundary and return trimmed,
// strongly-typed shapes. Cached to avoid hammering ESPN.

import { pairKey } from "./match.js";

const B = "https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world";

export interface FormGame {
  r: string; // "W" | "D" | "L"
  score: string;
  opp: string;
}
export interface MatchEvent {
  min: string;
  text: string;
  goal: boolean;
}
export interface NewsItem {
  headline: string;
  link: string;
  published: string; // ISO date, for recency sort; "" if unknown
}

// Merge several news lists into one: dedupe by link/headline, newest first, capped.
export function mergeNews(lists: NewsItem[][], limit = 8): NewsItem[] {
  const seen = new Set<string>();
  const all: NewsItem[] = [];
  for (const it of lists.flat()) {
    const key = (it.link || it.headline).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    all.push(it);
  }
  all.sort((a, b) => (b.published || "").localeCompare(a.published || ""));
  return all.slice(0, limit);
}

// Keep only headlines that mention a participating team. Matches the full name
// or any distinctive word (>=5 chars), so "Congo DR" also matches "Congo" and
// "Korea Republic" matches "Korea" — without false-matching on "and"/"DR".
function teamMatchers(team: string): string[] {
  const t = team.toLowerCase().trim();
  if (!t) return [];
  const words = t.split(/[^a-z]+/).filter((w) => w.length >= 5);
  return [t, ...words];
}

export function filterByTeams(news: NewsItem[], teamA: string, teamB: string): NewsItem[] {
  const keys = [...teamMatchers(teamA), ...teamMatchers(teamB)];
  if (keys.length === 0) return [];
  return news.filter((n) => {
    const h = n.headline.toLowerCase();
    return keys.some((k) => h.includes(k));
  });
}
export interface Player {
  name: string;
  pos: string;
  jersey: string;
}
export interface Lineup {
  team: string;
  formation: string;
  starters: Player[];
  subs: Player[];
}
export interface H2HGame {
  date: string;
  score: string;
  result: string; // W | D | L (for headToHeadGames[0].team)
  opp: string;
  comp: string;
}
export interface MatchInfo {
  found: boolean;
  venue: string;
  status: string;
  teams: Array<{ name: string; form: FormGame[] }>;
  lineups: Lineup[];
  h2h: H2HGame[];
  events: MatchEvent[];
  news: NewsItem[];
}

interface Cached<T> {
  at: number;
  data: T;
}
const infoCache = new Map<string, Cached<MatchInfo>>();
let newsCache: Cached<NewsItem[]> | null = null;

const EMPTY: MatchInfo = {
  found: false,
  venue: "",
  status: "",
  teams: [],
  lineups: [],
  h2h: [],
  events: [],
  news: [],
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function j(url: string): Promise<any> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`espn ${r.status}`);
  return r.json();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toPlayer(p: any): Player {
  return {
    name: p.athlete?.displayName ?? "",
    pos: p.position?.abbreviation ?? "",
    jersey: p.jersey ?? "",
  };
}

// date = YYYYMMDD (the fixture's kickoff day); key = fixture pairKey.
export async function getMatchInfo(date: string, key: string): Promise<MatchInfo> {
  const cacheKey = `${date}|${key}`;
  const cached = infoCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 60_000) return cached.data;
  try {
    const sb = await j(`${B}/scoreboard?dates=${date}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ev = (sb.events ?? []).find((e: any) => {
      const names = (e.competitions?.[0]?.competitors ?? []).map(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (c: any) => c.team?.displayName ?? c.team?.name ?? "",
      );
      return names.length === 2 && pairKey(names[0], names[1]) === key;
    });
    if (!ev) {
      infoCache.set(cacheKey, { at: Date.now(), data: EMPTY });
      return EMPTY;
    }
    // Team ids + names for tailored per-game news.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const comps = (ev.competitions?.[0]?.competitors ?? []) as any[];
    const teamIds = comps.map((c) => c.team?.id).filter(Boolean);
    const teamNames = comps.map((c) => c.team?.displayName ?? "");

    const [sum, ...teamNewsRaw] = await Promise.all([
      j(`${B}/summary?event=${ev.id}`),
      ...teamIds.map((id) => j(`${B}/news?team=${id}`).catch(() => ({ articles: [] }))),
    ]);

    const teamNewsLists: NewsItem[][] = teamNewsRaw.map((r) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (r.articles ?? []).slice(0, 8).map((a: any) => ({
        headline: a.headline ?? "",
        link: a.links?.web?.href ?? "",
        published: a.published ?? "",
      })),
    );
    // Pool both team feeds + the global WC feed, then keep only headlines that
    // mention a participating team -> genuinely per-game (empty if no such story).
    const candidates = mergeNews([...teamNewsLists, await getNews()], 40);
    const matchNews = filterByTeams(candidates, teamNames[0] ?? "", teamNames[1] ?? "").slice(0, 6);

    const info: MatchInfo = {
      found: true,
      venue: sum.gameInfo?.venue?.fullName ?? "",
      status: ev.status?.type?.shortDetail ?? "",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      teams: (sum.lastFiveGames ?? []).map((t: any) => ({
        name: t.team?.displayName ?? "",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        form: (t.events ?? []).slice(0, 5).map((g: any) => ({
          r: g.gameResult ?? "",
          score: g.score ?? "",
          opp: g.opponent?.abbreviation ?? "",
        })),
      })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      lineups: (sum.rosters ?? []).map((r: any) => ({
        team: r.team?.displayName ?? "",
        formation: r.formation ?? "",
        starters: (r.roster ?? [])
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .filter((p: any) => p.starter)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .sort((a: any, b: any) => Number(a.formationPlace ?? 0) - Number(b.formationPlace ?? 0))
          .map(toPlayer),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        subs: (r.roster ?? []).filter((p: any) => !p.starter).map(toPlayer),
      })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      h2h: (sum.headToHeadGames?.[0]?.events ?? []).slice(0, 6).map((g: any) => ({
        date: (g.gameDate ?? "").slice(0, 10),
        score: g.score ?? "",
        result: g.gameResult ?? "",
        opp: g.opponent?.displayName ?? "",
        comp: g.leagueAbbreviation ?? g.leagueName ?? g.competitionName ?? "",
      })),
      events: (sum.keyEvents ?? [])
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((e: any) => /goal|card/i.test(e.type?.text ?? ""))
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((e: any) => ({
          min: e.clock?.displayValue ?? "",
          text: e.text ?? "",
          goal: !!e.scoringPlay,
        })),
      news: matchNews,
    };
    infoCache.set(cacheKey, { at: Date.now(), data: info });
    return info;
  } catch {
    return EMPTY;
  }
}

export async function getNews(): Promise<NewsItem[]> {
  if (newsCache && Date.now() - newsCache.at < 300_000) return newsCache.data;
  try {
    const n = await j(`${B}/news`);
    const data: NewsItem[] = (n.articles ?? [])
      .slice(0, 10)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((a: any) => ({
        headline: a.headline ?? "",
        link: a.links?.web?.href ?? "",
        published: a.published ?? "",
      }));
    newsCache = { at: Date.now(), data };
    return data;
  } catch {
    return newsCache?.data ?? [];
  }
}
