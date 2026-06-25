import { test } from "node:test";
import assert from "node:assert/strict";
import { computeArbs, feeCents, type Quote } from "./arb-engine.js";

test("fee is convex and rounded up to the cent", () => {
  assert.equal(feeCents(50, 1), 2); // 0.07*0.25=1.75c -> 2
  assert.equal(feeCents(30, 1), 2); // 0.07*0.21=1.47c -> 2
  assert.equal(feeCents(1, 1), 1); // tiny but rounds up to 1
  assert.equal(feeCents(0, 1), 0); // p=0 -> no fee
});

const g = (over: Partial<Quote>): Quote => ({
  ticker: "A", team: "A", group: "g", groupLabel: "G",
  yesAskCents: 0, noAskCents: 0, yesAskSize: 0, noAskSize: 0, ...over,
});

test("a fair/overround book yields no arb", () => {
  assert.deepEqual(
    computeArbs([g({ yesAskCents: 60, noAskCents: 41, yesAskSize: 10, noAskSize: 10 })]),
    [],
  );
});

test("a crossed complementary book yields net-positive arb at the far touch", () => {
  const r = computeArbs([
    g({ ticker: "ENG", team: "England", yesAskCents: 45, noAskCents: 45, yesAskSize: 5, noAskSize: 8 }),
  ]);
  const comp = r.find((x) => x.id === "comp:ENG");
  assert.ok(comp, "expected a complementary arb");
  assert.equal(comp!.grossCents, 90);
  assert.equal(comp!.feeCents, 4); // 2 + 2
  assert.equal(comp!.netCents, 6); // 100 - 90 - 4
  assert.equal(comp!.maxSize, 5); // limited by the smaller leg
});

test("liquidity gate: no size at the touch is not an arb", () => {
  assert.deepEqual(
    computeArbs([g({ yesAskCents: 45, noAskCents: 45, yesAskSize: 0, noAskSize: 8 })]),
    [],
  );
});

test("basket arb fires per group when YES asks sum under 100 net of fees", () => {
  const q: Quote[] = [
    g({ ticker: "A", team: "A", group: "game1", yesAskCents: 30, noAskCents: 71, yesAskSize: 4, noAskSize: 4 }),
    g({ ticker: "B", team: "B", group: "game1", yesAskCents: 30, noAskCents: 71, yesAskSize: 9, noAskSize: 9 }),
    g({ ticker: "C", team: "C", group: "game1", yesAskCents: 30, noAskCents: 71, yesAskSize: 9, noAskSize: 9 }),
  ];
  const basket = computeArbs(q).find((x) => x.id === "basket:game1");
  assert.ok(basket, "expected a basket arb");
  assert.equal(basket!.grossCents, 90);
  assert.equal(basket!.feeCents, 6); // 3 legs * 2
  assert.equal(basket!.netCents, 4);
  assert.equal(basket!.maxSize, 4);
});

test("separate groups do not combine into one basket", () => {
  const q: Quote[] = [
    g({ ticker: "A", team: "A", group: "g1", yesAskCents: 30, yesAskSize: 5 }),
    g({ ticker: "B", team: "B", group: "g2", yesAskCents: 30, yesAskSize: 5 }),
  ];
  // each group has a single leg -> no basket; no false cross-group arb
  assert.deepEqual(computeArbs(q).filter((x) => x.id.startsWith("basket:")), []);
});
