// Market matching: line up the same team / fixture across Kalshi, Polymarket and
// ESPN. All three label by country name, so a normalized string match works once
// a few naming variants are aliased to a canonical form.

const ALIASES: Record<string, string> = {
  "united states": "usa",
  us: "usa",
  "dr congo": "congo dr",
  "ir iran": "iran",
  "south korea": "korea republic",
  "republic of korea": "korea republic",
  "cote d ivoire": "ivory coast",
  turkiye: "turkey",
  "bosnia and herzegovina": "bosnia herzegovina",
  "cabo verde": "cape verde",
};

export function normalizeTeam(raw: string): string {
  const s = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip accents
    .toLowerCase()
    .replace(/[^a-z]+/g, " ") // hyphens, &, punctuation -> space
    .trim();
  return ALIASES[s] ?? s;
}

// Order-independent key for a fixture, so "A vs B" and "B at A" match.
export function pairKey(a: string, b: string): string {
  return [normalizeTeam(a), normalizeTeam(b)].sort().join("|");
}

// Split a fixture title ("Jordan vs. Argentina", "Congo DR at Colombia") into teams.
export function teamsFromTitle(title: string): [string, string] | null {
  const parts = title.split(/\s+(?:vs\.?|v|at)\s+/i);
  return parts.length === 2 ? [parts[0]!.trim(), parts[1]!.trim()] : null;
}

// Canonical outcome key within a fixture: a team, or "draw".
export function outcomeKey(label: string): string {
  return /^draw|^tie/i.test(label.trim()) ? "draw" : normalizeTeam(label);
}
