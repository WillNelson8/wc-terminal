import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeNews, filterByTeams, type NewsItem } from "./espn-info.js";

const n = (headline: string, link: string, published = ""): NewsItem => ({ headline, link, published });

test("mergeNews dedupes by link and keeps newest first", () => {
  const a = [n("A", "l1", "2026-06-23"), n("B", "l2", "2026-06-21")];
  const b = [n("A dup", "l1", "2026-06-23"), n("C", "l3", "2026-06-25")];
  const out = mergeNews([a, b]);
  assert.deepEqual(out.map((x) => x.link), ["l3", "l1", "l2"]); // newest -> oldest, l1 once
});

test("mergeNews dedupes by headline when link missing", () => {
  const out = mergeNews([[n("Same", ""), n("Same", "")]]);
  assert.equal(out.length, 1);
});

test("mergeNews respects the limit", () => {
  const many = Array.from({ length: 12 }, (_, i) => n(`H${i}`, `l${i}`, `2026-06-${10 + i}`));
  assert.equal(mergeNews([many], 8).length, 8);
});

test("filterByTeams keeps only headlines mentioning a team", () => {
  const items = [n("Argentina cruise past Jordan", "l1"), n("Brazil draw Mexico", "l2"), n("Transfer rumor", "l3")];
  const out = filterByTeams(items, "Argentina", "Jordan");
  assert.deepEqual(out.map((x) => x.link), ["l1"]);
});
