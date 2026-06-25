import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmerican, americanToDecimal, kalshiToDecimal, computeArb, type Leg } from "./manual-arb.js";

test("parseAmerican handles +/- and rejects sub-100 magnitudes", () => {
  assert.equal(parseAmerican("+150"), 150);
  assert.equal(parseAmerican("-155"), -155);
  assert.equal(parseAmerican("200"), 200);
  assert.equal(parseAmerican(""), null);
  assert.equal(parseAmerican("-"), null);
  assert.equal(parseAmerican("50"), null); // magnitude < 100
  assert.equal(parseAmerican("abc"), null);
});

test("americanToDecimal converts both signs", () => {
  assert.equal(americanToDecimal(100), 2);
  assert.equal(americanToDecimal(-200), 1.5);
  assert.equal(americanToDecimal(150), 2.5);
});

test("kalshiToDecimal is fee-adjusted and rejects 0/100", () => {
  assert.equal(kalshiToDecimal(0), null);
  assert.equal(kalshiToDecimal(100), null);
  // 50c + fee(2c) = 52c cost -> 100/52
  assert.ok(Math.abs(kalshiToDecimal(50)! - 100 / 52) < 1e-9);
});

const leg = (label: string, ...c: Array<[string, number, string]>): Leg => ({
  label,
  candidates: c.map(([book, decimal, display]) => ({ book, decimal, display })),
});

test("no arb when implied probabilities sum over 1 (normal vig)", () => {
  // three outcomes each at decimal 2.0 -> implied 1.5 -> big hold, no arb
  const r = computeArb([leg("A", ["F", 2, "+100"]), leg("D", ["F", 2, "+100"]), leg("W", ["F", 2, "+100"])], 100);
  assert.equal(r.complete, true);
  assert.equal(r.arb, false);
  assert.ok(r.holdPct > 0);
});

test("arb when best odds across books sum under 1, with equal-return staking", () => {
  // decimals 3.5 / 4 / 4 -> implied = 0.2857+0.25+0.25 = 0.7857 < 1 -> arb
  const r = computeArb(
    [leg("A", ["F", 3.5, "+250"]), leg("D", ["U", 4, "+300"]), leg("W", ["K", 4, "33c"])],
    100,
  );
  assert.equal(r.arb, true);
  // each leg's stake*decimal should be ~equal (guaranteed return)
  const returns = r.picks.map((p) => p.returnIfWin);
  assert.ok(Math.max(...returns) - Math.min(...returns) < 1e-6);
  assert.ok(r.profit > 0);
  // books chosen are the best per leg
  assert.deepEqual(r.picks.map((p) => p.book), ["F", "U", "K"]);
});

test("incomplete when any outcome has no price", () => {
  const r = computeArb([leg("A", ["F", 2, "+100"]), leg("D"), leg("W", ["F", 2, "+100"])], 100);
  assert.equal(r.complete, false);
});
