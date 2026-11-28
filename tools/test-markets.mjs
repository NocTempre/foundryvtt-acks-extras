/**
 * Pure-rules regression tests for the markets feature: availability cell
 * grammar, price-band bracketing, cap math (the crowd multiple, extended
 * search, the all-parties clamp, distinct items), pricing order and copper
 * rounding, magic-item pricing bases, import arrival/loss arithmetic, and the
 * result-band mapping of the arbitrage rules.
 *
 * Every printed figure the rules take is passed in here as a deliberately
 * invented value (never the book's), so a passing test proves the rule reads
 * its argument instead of assuming a number.
 *
 * Run: npm test
 */
import assert from "node:assert";

const { parseCell, priceBandOf, cellFor, partyCap, marketCap, pctMarketStock, remainingFor, itemKeyOf } =
  await import(new URL("../scripts/markets/rules/availability.mjs", import.meta.url));
const { quote, magicQuote, magicBandValueGp, bargainWinner, stepFractionOf, toCopper, toGp } =
  await import(new URL("../scripts/markets/rules/pricing.mjs", import.meta.url));
const { importPlan, dueImports, hubClass, parseHubWait, HUBS, SECONDS_PER_DAY, SECONDS_PER_WEEK } =
  await import(new URL("../scripts/markets/rules/imports.mjs", import.meta.url));
const { tiersNamed, inBackfireBand } = await import(new URL("../scripts/markets/rules/identification.mjs", import.meta.url));
const { requireNumber } = await import(new URL("../scripts/markets/rules/required.mjs", import.meta.url));

// The printed figures, invented. The engine reads the real ones from the
// imported tables; nothing here is a book value.
const CAPS = { crowdMultiplier: 3, marketTotalMultiplier: 6 };
const SWING = { buy: 15, sell: 20 };
const { parseMoneyCp, commissionPlan } =
  await import(new URL("../scripts/markets/rules/commissions.mjs", import.meta.url));

const { isMasterwork, isTemplateCopy, magicBasisOf, marketsFlagOf, capVerdict } =
  await import(new URL("../scripts/markets/rules/goods.mjs", import.meta.url));

/* ------------------------- cell grammar ------------------------- */

assert.deepStrictEqual(parseCell("2,750"), { kind: "qty", n: 2750 }, "comma quantity");
assert.deepStrictEqual(parseCell("1"), { kind: "qty", n: 1 }, "unit quantity");
assert.deepStrictEqual(parseCell("25%"), { kind: "pct", chance: 25 }, "percent cell");
assert.deepStrictEqual(parseCell("-"), { kind: "none" }, "dash");
assert.deepStrictEqual(parseCell("NA"), { kind: "none" }, "JJ NA cell");
assert.deepStrictEqual(parseCell(""), { kind: "none" }, "empty");
assert.deepStrictEqual(parseCell("0.4"), { kind: "none" }, "sub-unit merchandise cells are not item stock");

/* ------------------------- band bracketing ------------------------- */

// Shape mirrors the imported grid (values here are fixture data, not book data).
const BANDS = [
  { band: "le1", minCost: 0, maxCost: 1, byMarketClass: ["100", "50", "25", "10", "5", "2"] },
  { band: "2to10", minCost: 2, maxCost: 10, byMarketClass: ["30", "7", "3", "1", "1", "1"] },
  { band: "11to100", minCost: 11, maxCost: 100, byMarketClass: ["2", "1", "1", "1", "25%", "10%"] },
  { band: "ge101", minCost: 101, maxCost: null, byMarketClass: ["25%", "10%", "3%", "1%", "-", "-"] },
];

assert.strictEqual(priceBandOf(0.3, BANDS).band, "le1", "sub-gp price falls in the floor band");
assert.strictEqual(priceBandOf(1, BANDS).band, "le1", "band edge inclusive");
assert.strictEqual(priceBandOf(1.5, BANDS).band, "2to10", "between integer bounds rounds into the band above the floor");
assert.strictEqual(priceBandOf(10, BANDS).band, "2to10", "upper edge inclusive");
assert.strictEqual(priceBandOf(5000, BANDS).band, "ge101", "open top band");
assert.strictEqual(priceBandOf(0, BANDS), null, "zero cost is not tradeable");
assert.strictEqual(priceBandOf(-4, BANDS), null, "negative cost is not tradeable");

assert.deepStrictEqual(cellFor(BANDS[0], 1), { kind: "qty", n: 100 }, "class I column");
assert.deepStrictEqual(cellFor(BANDS[2], 5), { kind: "pct", chance: 25 }, "class V percent");
assert.deepStrictEqual(cellFor(BANDS[3], 6), { kind: "none" }, "class VI dash");

/* ------------------------- cap math ------------------------- */

const q10 = { kind: "qty", n: 10 };
assert.strictEqual(partyCap(q10), 10, "base cap");
assert.strictEqual(partyCap(q10, { doubled: true, crowdMultiplier: CAPS.crowdMultiplier }), 30, "a claimed crowd month multiplies by the passed multiple");
assert.strictEqual(partyCap(q10, { extraSearchDays: 2 }), 30, "each extended day adds one base increment");
assert.strictEqual(
  partyCap(q10, { doubled: true, crowdMultiplier: CAPS.crowdMultiplier, extraSearchDays: 1 }),
  40,
  "the crowd multiple and search days stack additively"
);
assert.throws(() => partyCap(q10, { doubled: true }), /crowdMultiplier/, "a crowd claim with no printed multiple is refused, not assumed");
assert.strictEqual(marketCap(q10, { marketTotalMultiplier: CAPS.marketTotalMultiplier }), 60, "the all-parties total is the passed multiple of the cell");
assert.throws(() => marketCap(q10), /marketTotalMultiplier/, "a quantity cell with no printed all-parties multiple is refused");

// Party remaining clamps against both its own cap and the market total.
assert.deepStrictEqual(
  remainingFor({ cell: q10, direction: "bought", ledgerRow: { bought: 4 }, totalsRow: { bought: 4 }, ...CAPS }),
  { remaining: 6, capParty: 10, capMarket: 60 },
  "own purchases decrement"
);
assert.strictEqual(
  remainingFor({ cell: q10, direction: "bought", ledgerRow: { bought: 0 }, totalsRow: { bought: 57 }, ...CAPS }).remaining,
  3,
  "other parties' purchases clamp through the market total"
);
assert.strictEqual(
  remainingFor({ cell: q10, direction: "sold", ledgerRow: { bought: 10, sold: 2 }, totalsRow: { sold: 2 }, ...CAPS }).remaining,
  8,
  "sold counter is independent of bought"
);
assert.strictEqual(
  remainingFor({ cell: { kind: "pct", chance: 25 }, direction: "bought", ledgerRow: null, totalsRow: null, exists: true, ...CAPS }).remaining,
  1,
  "existing percent unit is one unit even before the market stock rolls"
);
assert.strictEqual(
  remainingFor({ cell: { kind: "pct", chance: 25 }, direction: "bought", ledgerRow: null, totalsRow: null, exists: false, pctStock: 3, ...CAPS }).remaining,
  0,
  "market stock without a party success is still out of the party's reach"
);
assert.strictEqual(
  remainingFor({ cell: { kind: "pct", chance: 25 }, direction: "bought", ledgerRow: { bought: 1 }, totalsRow: { bought: 1 }, exists: true, pctStock: 3, ...CAPS }).remaining,
  0,
  "the party's one percent unit cannot be bought twice even with market stock left"
);

assert.strictEqual(
  remainingFor({ cell: { kind: "pct", chance: 10 }, direction: "sold", ledgerRow: null, totalsRow: null, exists: false, pctStock: 2, ...CAPS }).remaining,
  1,
  "a failed contact roll still sells into the location's rolled capacity"
);
assert.strictEqual(
  remainingFor({ cell: { kind: "pct", chance: 10 }, direction: "sold", ledgerRow: null, totalsRow: { sold: 2 }, exists: false, pctStock: 2, ...CAPS }).remaining,
  0,
  "the location's sale capacity exhausts across parties"
);
assert.strictEqual(
  remainingFor({ cell: { kind: "pct", chance: 10 }, direction: "sold", ledgerRow: null, totalsRow: null, exists: false, pctStock: 0, ...CAPS }).remaining,
  0,
  "no capacity and no find sells nothing"
);

// A venturer's effective class widens the party's share, not the market:
// party cell reads at the effective class, the total stays the true class.
assert.strictEqual(
  remainingFor({
    cell: { kind: "qty", n: 2 }, // effective class III
    marketCell: { kind: "qty", n: 1 }, // true class IV
    direction: "bought",
    ledgerRow: null,
    totalsRow: { bought: 5 },
    ...CAPS,
  }).remaining,
  1,
  "the true-class total clamps a venturer's wider access"
);
assert.strictEqual(
  remainingFor({
    cell: { kind: "qty", n: 1 }, // effective class guarantees the find
    marketCell: { kind: "pct", chance: 25 }, // true class only chances it
    direction: "bought",
    ledgerRow: null,
    totalsRow: null,
    exists: true, // the guaranteed find floors the market stock
    pctStock: 0,
    ...CAPS,
  }).remaining,
  1,
  "a guaranteed effective-class find stands even when the town's stock rolled zero"
);
assert.strictEqual(
  marketCap({ kind: "none" }, { exists: true }),
  1,
  "a party's find floors even a none cell at the town's class"
);

// Market-wide %-stock: the passed multiple of the chance as guaranteed whole
// units plus at most one roll for the fractional remainder, party roll first.
{
  const m = { marketTotalMultiplier: 7 };
  assert.strictEqual(pctMarketStock(30, { ...m, d100: 10 }).stock, 3, "210%: remainder d100 10 ≤ 10 stocks a third unit");
  assert.strictEqual(pctMarketStock(30, { ...m, d100: 11 }).stock, 2, "210%: remainder failure keeps the two whole units");
  assert.strictEqual(pctMarketStock(100, { marketTotalMultiplier: 3 }).stock, 3, "a whole multiple is whole units, no roll spent");
  assert.strictEqual(pctMarketStock(5, { ...m }), null, "a fractional remainder demands a roll when the floor cannot answer");
  assert.strictEqual(pctMarketStock(5, { ...m, partyFound: true }).stock, 1, "the party's find answers a floor-only cell without a roll");
  assert.strictEqual(pctMarketStock(5, { ...m, d100: 80 }).stock, 0, "a failed remainder with no find stocks nothing");
  assert.strictEqual(pctMarketStock(30, { ...m, partyFound: true, d100: 90 }).stock, 2, "a rolled failure keeps the whole units");
  assert.throws(() => pctMarketStock(5, {}), /marketTotalMultiplier/, "no printed multiple, no stock");
  assert.strictEqual(
    marketCap({ kind: "pct", chance: 5 }, { pctStock: 0, exists: true }),
    1,
    "a party's successful roll floors the market stock at one"
  );
}

assert.strictEqual(itemKeyOf("  Sword "), "sword", "distinct-item key case-folds and trims");
assert.notStrictEqual(itemKeyOf("Sword"), itemKeyOf("Battle Axe"), "distinct items ledger separately");

/* ------------------------- pricing ------------------------- */

assert.strictEqual(toCopper(10), 1000, "gp to copper");
assert.strictEqual(toGp(1234), 12.34, "copper to gp");

// A step is derived from a merchandise row: one price step over the price per stone.
assert.strictEqual(stepFractionOf({ pricePerStone: 20, priceStep: 3 }), 0.15, "the step fraction is priceStep / pricePerStone");
assert.strictEqual(stepFractionOf({ pricePerStone: 8, priceStep: 2 }), 0.25, "each category derives its own fraction");
assert.strictEqual(stepFractionOf(null), null, "no row, no step");
assert.strictEqual(stepFractionOf({ pricePerStone: 20 }), null, "a row with no step prints none");
assert.strictEqual(stepFractionOf({ pricePerStone: 0, priceStep: 3 }), null, "a zero price has no step fraction");
const STEP = stepFractionOf({ pricePerStone: 20, priceStep: 3 });

assert.strictEqual(quote({ costGp: 10, direction: "buy" }).unitCp, 1000, "base buy");
assert.strictEqual(quote({ costGp: 10, direction: "buy", bargain: "party", bargainPct: SWING }).unitCp, 850, "party bargain buys cheaper by the passed buy percentage");
assert.strictEqual(quote({ costGp: 10, direction: "sell", bargain: "party", bargainPct: SWING }).unitCp, 1200, "party bargain sells dearer by the passed sell percentage");
assert.strictEqual(quote({ costGp: 10, direction: "buy", bargain: "merchant", bargainPct: SWING }).unitCp, 1150, "merchant bargain raises the buy by the buy percentage");
assert.strictEqual(quote({ costGp: 10, direction: "sell", bargain: "merchant", bargainPct: SWING }).unitCp, 800, "merchant bargain lowers the sale by the sell percentage");
assert.throws(() => quote({ costGp: 10, direction: "buy", bargain: "party" }), /bargainPct/, "a Bargaining swing with no printed percentage is refused, not assumed");
assert.strictEqual(quote({ costGp: 10, direction: "sell", demandSteps: 3, stepFraction: STEP }).unitCp, 1450, "positive demand steps raise price by the derived fraction");
assert.strictEqual(quote({ costGp: 10, direction: "buy", demandSteps: -2, stepFraction: STEP }).unitCp, 700, "negative demand steps lower price");
{
  const none = quote({ costGp: 10, direction: "sell", demandSteps: 3 });
  assert.strictEqual(none.unitCp, 1000, "no merchandise row: no demand shift is applied");
  assert.deepStrictEqual(none.breakdown.map((b) => b.label), ["base", "demandUnpriced"], "the breakdown says the demand stage was unpriced");
  assert.strictEqual(quote({ costGp: 10, direction: "sell", demandSteps: 0 }).breakdown.length, 1, "no demand modifier, no demand stage");
}
assert.strictEqual(quote({ costGp: 10, direction: "sell", valueMult: 1 / 3 }).unitCp, 333, "condition multiplier rounds to copper");
{
  const q = quote({ costGp: 10, direction: "sell", valueMult: 0.34, demandSteps: 1, stepFraction: STEP, bargain: "party", bargainPct: SWING });
  // 1000 → 340 → 391 → 469 (each stage rounds to copper before the next)
  assert.strictEqual(q.unitCp, 469, "stages apply in order: condition, demand, bargaining");
  assert.deepStrictEqual(q.breakdown.map((b) => b.label), ["base", "condition", "demand", "bargaining"], "breakdown names each stage");
}
assert.strictEqual(quote({ costGp: 1, direction: "sell", demandSteps: -20, stepFraction: STEP }).unitCp, 0, "price never goes negative");

assert.strictEqual(bargainWinner({ partyRanks: 1, merchantRanks: 0 }), "party", "only proficient side wins outright");
assert.strictEqual(bargainWinner({ partyRanks: 0, merchantRanks: 2 }), "merchant", "merchant-only likewise");
assert.strictEqual(bargainWinner({ partyRanks: 1, merchantRanks: 1, opposedWinner: "merchant" }), "merchant", "both proficient defers to the opposed roll");
assert.strictEqual(bargainWinner({}), null, "nobody proficient, no swing");

/* ------------------------- magic pricing ------------------------- */

assert.deepStrictEqual(
  magicQuote({ baseCostGp: 5000, apparentValueGp: 200, identified: "none", direction: "sell" }),
  { unitCp: 20000, basis: "apparent" },
  "unidentified sells at apparent value"
);
assert.deepStrictEqual(
  magicQuote({ baseCostGp: 5000, apparentValueGp: 200, identified: "partial", direction: "sell" }),
  { unitCp: 20000, basis: "apparent" },
  "partial identification still sells at apparent value"
);
assert.deepStrictEqual(
  magicQuote({ baseCostGp: 5000, apparentValueGp: 200, identified: "full", direction: "sell" }),
  { unitCp: 500000, basis: "base" },
  "full identification sells at base cost"
);
assert.deepStrictEqual(
  magicQuote({ baseCostGp: 1500, identified: "full", selfMade: true, direction: "sell", selfMadeTimes: 3 }),
  { unitCp: 450000, basis: "selfMade" },
  "self-made sells at the passed multiple of base"
);
assert.deepStrictEqual(
  magicQuote({ baseCostGp: 500, identified: "full", direction: "buy", buyPct: 130 }),
  { unitCp: 65000, basis: "buyPremium" },
  "buying costs the passed percentage of base"
);
assert.deepStrictEqual(
  magicQuote({ baseCostGp: 500, identified: "full", direction: "buy" }),
  { unitCp: 0, basis: "buyPremium", unpriced: true },
  "a buy with no printed percentage is unpriced, never guessed"
);
assert.deepStrictEqual(
  magicQuote({ baseCostGp: 1500, identified: "full", selfMade: true, direction: "sell" }),
  { unitCp: 0, basis: "selfMade", unpriced: true },
  "a maker's sale with no printed multiple is unpriced"
);
assert.strictEqual(magicBandValueGp({ baseCostGp: 5000, apparentValueGp: 200, identified: "none" }), 200, "unidentified band by apparent value");
assert.strictEqual(magicBandValueGp({ baseCostGp: 5000, apparentValueGp: 200, identified: "full" }), 5000, "identified band by base cost");

/* ------------------------- imports ------------------------- */

// Invented hub shifts and losing result: the shift is whatever the table says.
assert.strictEqual(hubClass(5, 2), 3, "a hub is the passed number of classes larger");
assert.strictEqual(hubClass(5, 3), 2, "a larger passed shift reaches further");
assert.strictEqual(hubClass(2, 3), 1, "hub class never exceeds I");
assert.strictEqual(hubClass(6, 0), 6, "a zero shift stays put");
assert.throws(() => hubClass(4), /hubShift/, "no printed shift, no hub class");
assert.deepStrictEqual(Object.keys(HUBS), ["local", "regional"], "the hub kinds an order can name");

assert.deepStrictEqual(parseHubWait("3d4 days and"), { dice: "3d4", unit: "day", seconds: SECONDS_PER_DAY }, "a wait counts days");
assert.deepStrictEqual(parseHubWait("1D8 Weeks"), { dice: "1d8", unit: "week", seconds: SECONDS_PER_WEEK }, "a wait counts weeks, case aside");
assert.strictEqual(parseHubWait("3d4 fortnights"), null, "a unit the module has no length for is no wait");
assert.strictEqual(parseHubWait("a while"), null, "a phrase with no dice term is no wait");
assert.strictEqual(parseHubWait(undefined), null, "an unread wait is null");

{
  const days = parseHubWait("3d4 days");
  const weeks = parseHubWait("3d4 weeks");
  const p = importPlan({ roll: 7, wait: days, lostOnRoll: 11, placedTime: 1000 });
  assert.strictEqual(p.lost, false, "a roll other than the printed loss arrives");
  assert.strictEqual(p.arrivalTime, 1000 + 7 * SECONDS_PER_DAY, "a wait in days counts days");
  assert.match(p.detail, /^3d4 → 7 days$/, "the detail names the wait's own dice");
  assert.strictEqual(importPlan({ roll: 5, wait: weeks, lostOnRoll: 11, placedTime: 0 }).arrivalTime, 5 * SECONDS_PER_WEEK, "a wait in weeks counts weeks");
  const lost = importPlan({ roll: 11, wait: weeks, lostOnRoll: 11, placedTime: 0 });
  assert.strictEqual(lost.lost, true, "the printed result is lost in transit");
  assert.strictEqual(lost.arrivalTime, 11 * SECONDS_PER_WEEK, "loss reveals at the would-be arrival");
  assert.strictEqual(importPlan({ roll: 12, wait: days, lostOnRoll: 11, placedTime: 0 }).lost, false, "a roll of 12 is not the loss unless the table says so");
  assert.throws(() => importPlan({ roll: 7, wait: days, placedTime: 0 }), /lostOnRoll/, "no printed losing result, no plan");
  assert.throws(() => importPlan({ roll: 7, wait: null, lostOnRoll: 11, placedTime: 0 }), /wait/, "no printed wait, no plan");
}

const orders = [
  { id: "a", status: "ordered", arrivalTime: 100 },
  { id: "b", status: "ordered", arrivalTime: 200 },
  { id: "c", status: "delivered", arrivalTime: 50 },
];
assert.deepStrictEqual(dueImports(orders, 150).map((o) => o.id), ["a"], "due picks only ripe ordered rows");
assert.deepStrictEqual(dueImports(orders, 500).map((o) => o.id), ["a", "b"], "delivered rows never re-resolve");

/* ------------------------- arbitrage ------------------------- */

const {
  parseStones,
  parseTollCpPerSt,
  marketImpact,
  assessmentOutcome,
  merchMarketPriceCp,
  negotiationOutcome,
  solicitedStones,
  parseTariffPct,
  parseStayFee,
  diceRange,
  tariffOn,
  ASSESSMENT_RESULTS,
  NEGOTIATION_RESULTS,
} = await import(new URL("../scripts/markets/rules/arbitrage.mjs", import.meta.url));

// The cells below are invented in the printed formats; none is a page's.
assert.strictEqual(parseStones("12,345 st"), 12345, "stones with commas");
assert.strictEqual(parseTollCpPerSt("0.7cp/st"), 0.7, "toll per stone");
assert.strictEqual(parseTollCpPerSt("none"), 0, "the word none is no toll");

/* ------------------------- the gate's tariff ------------------------- */

// Every rate, price and die below is invented for these checks.
assert.deepStrictEqual(parseTariffPct("15% and 3%"), { precious: 15, common: 3 }, "the first percentage is the precious rate, the second the common");
assert.deepStrictEqual(parseTariffPct("12.5% and 1.5%"), { precious: 12.5, common: 1.5 }, "decimal rates");
assert.deepStrictEqual(parseTariffPct("None"), { precious: 0, common: 0 }, "the word none charges nothing");
assert.deepStrictEqual(parseTariffPct("-"), { precious: 0, common: 0 }, "a dash charges nothing");
assert.strictEqual(parseTariffPct("15%"), null, "one percentage is not a tariff the gate can read");
assert.strictEqual(parseTariffPct(""), null, "an empty cell is unread, never free");
assert.strictEqual(parseTariffPct(undefined), null, "an absent cell is unread");
assert.deepStrictEqual(parseStayFee("3sp"), { cp: 30, perShp: null }, "a flat daily rate");
assert.deepStrictEqual(parseStayFee("2gp per 40 shp"), { cp: 200, perShp: 40 }, "a ship's rate keeps the structural hit points it covers");
assert.deepStrictEqual(parseStayFee("2 GP PER 40 SHP"), { cp: 200, perShp: 40 }, "case and spacing are forgiven");
assert.deepStrictEqual(parseStayFee("1gp per 1,000 shp"), { cp: 100, perShp: 1000 }, "a thousands comma in the unit");
assert.strictEqual(parseStayFee("2gp per week"), null, "a unit other than structural hit points is unread");
assert.strictEqual(parseStayFee("2gp per 0 shp"), null, "a unit of none covers nothing");
assert.strictEqual(parseStayFee("per 40 shp"), null, "a unit with no coin amount is unread");
assert.strictEqual(parseStayFee("free"), null, "a cell with no coin amount is unread, never free");
assert.strictEqual(parseStayFee(undefined), null, "an absent cell is unread");
assert.deepStrictEqual(diceRange("3d6"), { min: 3, max: 18 }, "a die term's ends");
assert.deepStrictEqual(diceRange(" 1D12 "), { min: 1, max: 12 }, "case and space are forgiven");
assert.strictEqual(diceRange("2d6+1"), null, "a modified throw is not one die term");
assert.strictEqual(diceRange(""), null, "no formula");
{
  const loads = [
    { category: "a", label: "A", stones: 4, basePriceGp: 30, tier: "precious", exempt: false },
    { category: "b", label: "B", stones: 10, basePriceGp: 0.7, tier: "common", exempt: false },
    { category: "c", label: "C", stones: 50, basePriceGp: 0.3, tier: "common", exempt: true },
  ];
  const t = tariffOn(loads, { precious: 15, common: 3 });
  // A: 4 × 30gp × 15% = 18gp = 1800cp; B: 10 × 0.7gp × 3% = 0.21gp = 21cp; C exempt.
  assert.deepStrictEqual(t.lines.map((l) => l.cp), [1800, 21, 0], "each load at its tier's rate, the exempt good at none");
  assert.strictEqual(t.totalCp, 1821, "the tariff is the sum of the loads'");
  assert.strictEqual(t.lines[2].pct, 0, "an exempt load is charged at no rate");
  assert.strictEqual(tariffOn(loads, { precious: 0, common: 0 }).totalCp, 0, "a class with no tariff charges nothing");
  assert.strictEqual(tariffOn([{ category: "d", label: "D", stones: 1, basePriceGp: 0.33, tier: "common", exempt: false }], { precious: 9, common: 3 }).totalCp, 1, "a fraction of a copper rounds up, as the toll does");
  assert.strictEqual(tariffOn([{ category: "e", label: "E", stones: 2, basePriceGp: 10, tier: "", exempt: false }], { precious: 9, common: 3 }).totalCp, 60, "a load of no stated tier is charged as common");
  assert.strictEqual(tariffOn([], { precious: 9, common: 3 }).totalCp, 0, "nothing aboard, nothing charged");
  const kept = tariffOn([{ category: "a", label: "A", stones: 1, basePriceGp: 10, tier: "common", exempt: false, holderName: "Quill", kind: "item" }], { precious: 9, common: 3 }).lines[0];
  assert.deepStrictEqual([kept.holderName, kept.kind], ["Quill", "item"], "a line keeps whose goods it is and what kind");
  assert.deepStrictEqual(tariffOn(loads, { precious: 1, common: 1 }).lines.map((l) => l.kind), ["load", "load", "load"], "a good is a load by default");
}

{
  // Every figure in this block is invented for it, none of them a page's.
  // The family-scaled class is deliberately NOT the largest, so the test
  // proves the class is read.
  const baselines = { 3: 4200, 4: 1100, 5: 450, 6: 130 };
  const of = (cls) => baselines[cls];
  const LIMITS = { impactCap: 7, familyScaledClass: 2, familiesPerImpact: 900 };
  assert.deepStrictEqual(
    marketImpact({ cargoSt: 1300, baselineCargoSt: 2000, marketClass: 1, urbanFamilies: 3000, ...LIMITS }),
    { impact: 1, effectiveClass: 1, rawImpact: 1, cap: 7 },
    "0.65 rounds to impact 1"
  );
  assert.strictEqual(
    marketImpact({ cargoSt: 5000, baselineCargoSt: 130, marketClass: 6, ...LIMITS }).impact,
    7,
    "small markets cap impact at the passed cap"
  );
  assert.strictEqual(
    marketImpact({ cargoSt: 600000, baselineCargoSt: 2500, marketClass: 1, urbanFamilies: 72000, ...LIMITS }).impact,
    7,
    "only the passed family-scaled class scales its cap; another class keeps the plain cap"
  );
  assert.strictEqual(
    marketImpact({ cargoSt: 600000, baselineCargoSt: 2500, marketClass: 2, urbanFamilies: 9900, ...LIMITS }).impact,
    11,
    "the scaled class takes families over the passed rate (9900 / 900) when larger than the cap"
  );
  assert.strictEqual(
    marketImpact({ cargoSt: 600000, baselineCargoSt: 2500, marketClass: 2, urbanFamilies: 1800, ...LIMITS }).impact,
    7,
    "the scaled class never falls below the plain cap"
  );
  const drop = marketImpact({ cargoSt: 300, baselineCargoSt: 4200, marketClass: 3, baselineOfClass: of, ...LIMITS });
  assert.deepStrictEqual(drop, { impact: 1, effectiveClass: 5, rawImpact: 0, cap: 7 }, "impact 0 trades down the classes until 1, and the raw figure stays 0");
  assert.deepStrictEqual(
    marketImpact({ cargoSt: 0, baselineCargoSt: 130, marketClass: 6, baselineOfClass: of, ...LIMITS }),
    { impact: 1, effectiveClass: 6, rawImpact: 0, cap: 7 },
    "the smallest class always trades at impact 1"
  );
  assert.throws(() => marketImpact({ cargoSt: 10, baselineCargoSt: 10, marketClass: 3 }), /impactCap/, "no printed limits, no impact");

  // Entering separately: the printed maximum shared among the party's characters, rounded down.
  for (const entrants of [undefined, 0, 1]) {
    assert.deepStrictEqual(
      marketImpact({ cargoSt: 5000, baselineCargoSt: 130, marketClass: 6, entrants, ...LIMITS }),
      { impact: 7, effectiveClass: 6, rawImpact: 7, cap: 7 },
      `entrants ${entrants} is an entry as one`
    );
  }
  assert.deepStrictEqual(
    marketImpact({ cargoSt: 5000, baselineCargoSt: 130, marketClass: 6, entrants: 3, ...LIMITS }),
    { impact: 2, effectiveClass: 6, rawImpact: 2, cap: 2 },
    "three characters share a maximum of 7 as 2 each"
  );
  assert.strictEqual(marketImpact({ cargoSt: 130, baselineCargoSt: 130, marketClass: 6, entrants: 3, ...LIMITS }).impact, 1, "an impact under the share is its own");
  assert.strictEqual(marketImpact({ cargoSt: 5000, baselineCargoSt: 130, marketClass: 6, entrants: 2, ...LIMITS }).cap, 3, "7 between two rounds down to 3, never to the even 4");
  assert.strictEqual(
    marketImpact({ cargoSt: 600000, baselineCargoSt: 2500, marketClass: 2, urbanFamilies: 9900, entrants: 2, ...LIMITS }).cap,
    3,
    "in the family-scaled class the share is of the printed maximum, not of the scaled one"
  );
  assert.deepStrictEqual(
    marketImpact({ cargoSt: 5000, baselineCargoSt: 4200, marketClass: 3, baselineOfClass: of, entrants: 8, ...LIMITS }),
    { impact: 1, effectiveClass: 6, rawImpact: 0, cap: 0 },
    "a share of none trades down the classes to the smallest, at impact 1"
  );

  // A mercantile network's options, with invented steps and an invented maximum.
  const { networkOptions, pickNetworkOption } = await import(new URL("../scripts/markets/rules/arbitrage.mjs", import.meta.url));
  const entry = { impact: 3, effectiveClass: 4, rawImpact: 3, trueClass: 4, cap: 7 };
  assert.deepStrictEqual(
    networkOptions({ ...entry, classStep: 2, impactStep: 3 }),
    { classOption: { cls: 2, imp: 3 }, impactOption: { cls: 4, imp: 6 } },
    "the class option reads larger at the earned impact; the impact option adds at the market's own class"
  );
  assert.deepStrictEqual(networkOptions({ ...entry, impact: 6, rawImpact: 6, classStep: 2, impactStep: 3 }).impactOption, { cls: 4, imp: 7 }, "the maximum binds the impact option");
  assert.deepStrictEqual(networkOptions({ ...entry, effectiveClass: 1, trueClass: 1, classStep: 2 }).classOption, { cls: 1, imp: 3 }, "Class I stays Class I");
  assert.deepStrictEqual(
    networkOptions({ impact: 1, effectiveClass: 5, rawImpact: 0, trueClass: 3, cap: 7, impactStep: 3 }).impactOption,
    { cls: 3, imp: 3 },
    "a party with no impact takes the step at the market's own class instead of dropping"
  );
  assert.deepStrictEqual(networkOptions({ ...entry, classStep: 0, impactStep: null }), { classOption: null, impactOption: null }, "an absent step is no option");

  // Invented daily stones by class: one good favours the class, the other the impact.
  const columns = { favoursClass: [90, 40, 20, 10, 5, 2], favoursImpact: [12, 11, 10, 10, 5, 2] };
  const at = (good) => (cls, imp) => columns[good][cls - 1] * imp;
  const opts = networkOptions({ ...entry, classStep: 2, impactStep: 3 });
  const base = { cls: entry.effectiveClass, imp: entry.impact };
  assert.strictEqual(pickNetworkOption({ base, ...opts, stonesAt: at("favoursClass") }).used, "class", "auto picks the class where it opens more");
  assert.strictEqual(pickNetworkOption({ base, ...opts, stonesAt: at("favoursImpact") }).used, "impact", "and the impact where that opens more");
  assert.deepStrictEqual(pickNetworkOption({ base, ...opts, mode: "impact", stonesAt: at("favoursClass") }), { cls: 4, imp: 6, used: "impact" }, "a pinned mode takes its option");
  assert.strictEqual(pickNetworkOption({ base, classOption: null, impactOption: null, mode: "class", stonesAt: at("favoursClass") }).used, "base", "a pinned mode with no option trades plain");
  const classOne = networkOptions({ ...entry, effectiveClass: 1, trueClass: 1, classStep: 2, impactStep: 3 });
  assert.strictEqual(pickNetworkOption({ base: { cls: 1, imp: 3 }, ...classOne, stonesAt: at("favoursClass") }).used, "impact", "in Class I the class option opens nothing more, so auto takes the impact");
  for (const good of Object.keys(columns)) {
    const pick = pickNetworkOption({ base, ...opts, stonesAt: at(good) });
    assert.ok(at(good)(pick.cls, pick.imp) >= at(good)(base.cls, base.imp), `auto never opens less than the plain entry (${good})`);
  }
}

// Result columns map BY POSITION: the same total lands in a different named
// band under a different printed column. Bands here are invented, and deliberately
// unlike any book column.
{
  const ASSESS = [
    { min: null, max: 4 },
    { min: 5, max: 7 },
    { min: 8, max: 9 },
    { min: 10, max: 12 },
    { min: 13, max: null },
  ];
  assert.deepStrictEqual(ASSESSMENT_RESULTS, ["false", "failed", "expertise", "partial", "success"], "assessment rungs, printed order");
  assert.deepStrictEqual(NEGOTIATION_RESULTS, ["outrage", "refusal", "continue", "grudging", "agreement"], "negotiation rungs, printed order");
  assert.strictEqual(assessmentOutcome(-3, ASSESS), "false", "an open lower end catches anything below");
  assert.strictEqual(assessmentOutcome(4, ASSESS), "false", "a band's upper edge is inclusive");
  assert.strictEqual(assessmentOutcome(5, ASSESS), "failed", "a band's lower edge is inclusive");
  assert.strictEqual(assessmentOutcome(9, ASSESS), "expertise", "third band");
  assert.strictEqual(assessmentOutcome(11, ASSESS), "partial", "fourth band");
  assert.strictEqual(assessmentOutcome(13, ASSESS), "success", "an open upper end catches anything above");
  assert.strictEqual(assessmentOutcome(40, ASSESS), "success", "far above still lands in the last band");
  // The same total under another column names another rung.
  const SHIFTED = [{ min: null, max: 1 }, { min: 2, max: 3 }, { min: 4, max: 5 }, { min: 6, max: 7 }, { min: 8, max: null }];
  assert.strictEqual(assessmentOutcome(9, SHIFTED), "success", "the mapping follows the passed bands, not fixed thresholds");
  assert.throws(() => assessmentOutcome(7, ASSESS.slice(0, 4)), /five printed bands/, "a column of the wrong length is refused");

  const NEGOTIATE = [
    { min: null, max: 3 },
    { min: 4, max: 6 },
    { min: 7, max: 10 },
    { min: 11, max: 13 },
    { min: 14, max: null },
  ];
  assert.strictEqual(negotiationOutcome(2, 6, NEGOTIATE), "outrage", "lowest band");
  assert.strictEqual(negotiationOutcome(5, 6, NEGOTIATE), "refusal", "second band");
  assert.strictEqual(negotiationOutcome(8, 6, NEGOTIATE), "continue", "third band");
  assert.strictEqual(negotiationOutcome(12, 6, NEGOTIATE), "grudging", "fourth band");
  assert.strictEqual(negotiationOutcome(15, 6, NEGOTIATE), "agreement", "highest band");
  // Natural extremes of 2d6 stand whatever the modifiers made of the total.
  assert.strictEqual(negotiationOutcome(20, 2, NEGOTIATE), "outrage", "a natural minimum counts as the first band despite a high total");
  assert.strictEqual(negotiationOutcome(-5, 12, NEGOTIATE), "agreement", "a natural maximum counts as the last band despite a low total");
  assert.strictEqual(negotiationOutcome(8, 3, NEGOTIATE), "continue", "a natural that is not an extreme leaves the total to decide");
}

{
  // Base, step and shifts all invented.
  const base = { basePriceCp: 17, stepCp: 3 };
  const SHIFTS = { largeClassEdge: 3, largeClassShift: 2, smallClassEdge: 4, smallClassShift: 3, sowingShift: 2, harvestShift: 3 };
  assert.strictEqual(
    merchMarketPriceCp({ ...base, roll4d4: 9, dm: -3, marketClass: 1, ...SHIFTS }).priceCp,
    17 - 3 + 6 - 9,
    "steps stack: 4d4-10, the large-class shift, demand"
  );
  assert.strictEqual(
    merchMarketPriceCp({ ...base, roll4d4: 10, dm: 0, marketClass: 3, ...SHIFTS }).steps,
    2,
    "the large-class edge is inclusive"
  );
  assert.strictEqual(
    merchMarketPriceCp({ ...base, roll4d4: 10, dm: 0, marketClass: 4, ...SHIFTS }).priceCp,
    17 - 9,
    "the small-class edge is inclusive and shifts by its own amount"
  );
  assert.strictEqual(
    merchMarketPriceCp({ ...base, roll4d4: 10, dm: 0, marketClass: 4, ...SHIFTS, smallClassEdge: 5 }).steps,
    0,
    "a class between the edges shifts nothing"
  );
  assert.strictEqual(
    merchMarketPriceCp({ ...base, roll4d4: 4, dm: -6, marketClass: 6, ...SHIFTS }).priceCp,
    3,
    "price never falls below one step"
  );
  assert.strictEqual(
    merchMarketPriceCp({ basePriceCp: 20, stepCp: 1, roll4d4: 10, dm: 0, marketClass: 3.5, ...SHIFTS, grain: true, season: "autumn" }).priceCp,
    17,
    "harvest season shifts grain down by the passed amount"
  );
  assert.strictEqual(
    merchMarketPriceCp({ basePriceCp: 20, stepCp: 1, roll4d4: 10, dm: 0, marketClass: 3.5, ...SHIFTS, grain: true, season: "spring" }).priceCp,
    22,
    "sowing season shifts grain up by the passed amount"
  );
  assert.throws(() => merchMarketPriceCp({ ...base, roll4d4: 10, marketClass: 3 }), /largeClassEdge/, "no printed shifts, no price");
}

assert.strictEqual(solicitedStones({ baseStones: 0.4, impact: 2 }), 0.8, "fractional stones accumulate");

/* ------------------------- commissions ------------------------- */

assert.strictEqual(parseMoneyCp("3gp"), 300, "gp money string");
assert.strictEqual(parseMoneyCp("2sp"), 20, "sp money string");
assert.strictEqual(parseMoneyCp("33cp"), 33, "cp money string");
assert.strictEqual(parseMoneyCp("1gp, 33cp"), 133, "compound money string");
assert.strictEqual(parseMoneyCp("10gp / 15gp"), 1000, "dual-rate cell takes the primary variant");
assert.strictEqual(parseMoneyCp("1gp, 33cp / 1gp"), 133, "compound primary before the slash");
assert.strictEqual(parseMoneyCp("-"), 0, "unreadable money is zero");

{
  // Fixture rates, not book data: 66cp/day rate, 20gp/month wage.
  const rateRow = { ratePerDay: "66cp", wagePerMonth: "20gp" };
  const plan = commissionPlan({ costCp: 1000, rateRow, daysPerMonth: 28 });
  assert.strictEqual(plan.days, 16, "days = ceil(cost / daily rate)");
  assert.strictEqual(plan.wagesCp, Math.round((2000 / 28) * 16), "wages prorate the monthly wage over the build");
  assert.strictEqual(commissionPlan({ costCp: 0, rateRow }), null, "no cost, no plan");
  assert.strictEqual(commissionPlan({ costCp: 100, rateRow: { ratePerDay: "-" } }), null, "unreadable rate, no plan");
}

/* ------------------------- item flags: masterwork, magic basis, cap verdict ------------------------- */

{
  const withFlags = (flags, name = "Plain Thing") => ({ name, flags: { "acks-extras": flags } });

  assert.strictEqual(isMasterwork({ name: "Plain Thing" }), false, "no flags, ordinary name: not masterwork");
  assert.strictEqual(isMasterwork({ name: "Masterwork Thing" }), true, "the name still gates");
  assert.strictEqual(isMasterwork(withFlags({ markets: { masterwork: true } })), true, "markets flag gates");
  assert.strictEqual(isMasterwork(withFlags({ markets: { masterwork: false } }, "Masterwork Thing")), false, "markets override beats the name");
  assert.strictEqual(isMasterwork(withFlags({ masterwork: { tier: "someTier" } })), true, "an equipment-sheet tier gates");
  assert.strictEqual(isMasterwork(withFlags({ masterwork: { tier: "none" } })), false, "tier none does not gate");
  assert.strictEqual(isMasterwork(withFlags({ masterwork: { tier: "" } })), false, "an empty tier does not gate");
  assert.strictEqual(isMasterwork(withFlags({ masterwork: { tier: "none" } }, "Masterwork Thing")), true, "tier none falls through to the name");
  assert.strictEqual(
    isMasterwork(withFlags({ markets: { masterwork: false }, masterwork: { tier: "someTier" } })),
    false,
    "an explicit markets override beats the sheet's tier"
  );

  assert.strictEqual(isTemplateCopy({ name: "Sword" }), false, "a plain shop item is a catalogue good");
  assert.strictEqual(isTemplateCopy(withFlags({ skin: { base: "uuid:x", descriptor: "Ornate sword" } }, "Ornate sword")), true, "a kit skin is not");
  assert.strictEqual(isTemplateCopy(withFlags({ templatePart: { kind: "gear" } })), true, "nor is any template part");

  assert.deepStrictEqual(magicBasisOf({ system: { cost: 40 } }), { magic: false, baseGp: 0 }, "mundane items report no magic basis");
  assert.deepStrictEqual(
    magicBasisOf({ system: { cost: 40 }, flags: { "acks-extras": { markets: { magic: true, baseCostGp: 900 } } } }),
    { magic: true, baseGp: 900 },
    "a magic item bands and prices on its flagged base cost"
  );
  assert.deepStrictEqual(
    magicBasisOf({ system: { cost: 40 }, flags: { "acks-extras": { markets: { magic: true } } } }),
    { magic: true, baseGp: 40 },
    "a magic item with no flagged base falls back to its own cost"
  );
  assert.deepStrictEqual(marketsFlagOf(null), {}, "an absent item has an empty flag bag");

  assert.strictEqual(capVerdict({ qty: 3, remaining: 3, enforce: true }), "ok", "a quantity that fits is ok");
  assert.strictEqual(capVerdict({ qty: 4, remaining: 3, enforce: true }), "exceeded", "over the room, enforced: refused");
  assert.strictEqual(capVerdict({ qty: 4, remaining: 3, enforce: false }), "waived", "over the room, not enforced: waived");
  assert.strictEqual(capVerdict({ qty: 1, remaining: 0, enforce: false }), "waived", "an empty shelf is waived, not ok, when not enforced");
}

/* ------------------------- identification thresholds ------------------------- */

{
  const RARITY_KEYS = ["common", "uncommon", "rare", "veryRare", "legendary"];
  // Invented windows: the parse reads whichever tiers the imported text names.
  assert.deepStrictEqual(
    [...tiersNamed("... a common, uncommon, or rare item ...", RARITY_KEYS)].sort(),
    ["common", "rare", "uncommon"],
    "the tiers a window names are the tiers covered"
  );
  assert.deepStrictEqual(
    [...tiersNamed("only rare and very rare things", RARITY_KEYS)].sort(),
    ["rare", "veryRare"],
    "a longer phrase is matched before the phrase inside it, and both can be named"
  );
  assert.deepStrictEqual([...tiersNamed("only very rare things", RARITY_KEYS)], ["veryRare"], "very rare is never also read as rare");
  assert.deepStrictEqual([...tiersNamed("an uncommon one", RARITY_KEYS)], ["uncommon"], "uncommon is never also read as common");
  assert.deepStrictEqual([...tiersNamed("LEGENDARY", RARITY_KEYS)], ["legendary"], "case does not matter");
  assert.strictEqual(tiersNamed("nothing recognizable here", RARITY_KEYS), null, "a window that names no tier yields none");
  assert.strictEqual(tiersNamed(undefined, RARITY_KEYS), null, "no window, no tiers");
  assert.strictEqual(inBackfireBand(2, [2, 4]), true, "a die on the band's floor backfires");
  assert.strictEqual(inBackfireBand(4, [2, 4]), true, "a die on the band's ceiling backfires");
  assert.strictEqual(inBackfireBand(1, [2, 4]), false, "below the band does not");
  assert.strictEqual(inBackfireBand(5, [2, 4]), false, "above the band does not");
  assert.strictEqual(inBackfireBand(3, null), false, "no printed band, no backfire");
  assert.strictEqual(requireNumber("x", "7"), 7, "a numeric string is a number");
  assert.throws(() => requireNumber("x", null), /"x"/, "null is not a printed value");
  assert.throws(() => requireNumber("x", ""), /"x"/, "blank is not a printed value");
  assert.strictEqual(requireNumber("x", 0), 0, "zero is a value");
}

/* ------------------------- the engine's reader of imported figures ------------------------- */

{
  // A stand-in registry holding invented prose tables: what the importer
  // would have stored, with every key optional.
  const STORE = {
    availability: {
      marketRulesProse: { crowdSize: 7, crowdMultiplier: 3, marketTotalMultiplier: 6, localHubShift: 2, localHubWait: "3d4 days and from" },
      bargainingProse: { buyPct: 15, sellPct: 20, rankBonus: 3 },
    },
    magicItems: {
      priceProse: { buyPct: 130 },
      identifyProse: { researchCasterLevel: 9, engineeringTiers: "legendary or very rare", dabblingBackfire: [1, 2] },
    },
    mercantile: {
      merchandiseTypes: { rows: [{ type: "salt", pricePerStone: 20, priceStep: 3 }, { type: "silk", pricePerStone: 0, priceStep: 0 }, { __missing: true, type: "tools" }] },
      impactProse: { impactCap: 7, familyScaledClass: 2 },
      assessmentProse: { bands: [{ min: null, max: 4 }, { min: 5, max: 7 }, { min: 8, max: 9 }, { min: 10, max: 12 }, { min: 13, max: null }] },
      negotiationProse: {
        commonCha: 3, commonRanks: 2, preciousCha: 4, preciousRanks: 5, extraRanks: 2, rankStep: 3, priceSteps: 2,
        bands: [{ min: null, max: 3 }, { min: 4, max: 6 }, { min: 7, max: 10 }, { min: 11, max: 13 }, { min: 14, max: null }],
      },
      tariffProse: { preciousDie: "3d8", commonDie: "1d6" },
      moorageRates: {
        rows: [
          { kind: "ship", berth: "3gp per 20 shp", anchor: "2gp" },
          { kind: "horse", berth: "4sp", anchor: "2cp" },
          { kind: "wagon", berth: "a lot", anchor: "1sp" },
          { __missing: true, kind: "camelDonkeyOx" },
        ],
      },
    },
    demand: {
      rangeOfTrade: {
        rows: [
          { marketClass: 6, road: "17 miles (3 hexes)", water: "41 miles (7 hexes)" },
          { marketClass: 5, road: "1,250 miles", water: "9" },
          { marketClass: 4, road: "29 hexes", water: "33 miles" },
          { __missing: true, marketClass: 3 },
        ],
      },
    },
  };
  globalThis.acksExtras = {
    lib: {
      tables: {
        hasDoc: (doc) => !!STORE[doc],
        getTable: (doc, table) => {
          if (!STORE[doc]?.[table]) throw new Error("no such table");
          return STORE[doc][table];
        },
      },
    },
  };
  globalThis.game = { i18n: { localize: (key) => `«${key}»` } };
  const printed = await import(new URL("../scripts/markets/engine/printed.mjs", import.meta.url));

  assert.deepStrictEqual(printed.marketRules(["crowdSize", "marketTotalMultiplier"]), { crowdSize: 7, marketTotalMultiplier: 6 }, "named figures are read from the table");
  assert.strictEqual(printed.marketRules(["crowdSize", "lostOnRoll"]), null, "a figure the page did not yield makes the whole request null");
  assert.strictEqual(printed.impactLimits(), null, "a table missing one of its keys reads as absent");
  assert.strictEqual(printed.priceShifts(), null, "a table that is not imported reads as absent");
  assert.deepStrictEqual(printed.bargaining(), { buyPct: 15, sellPct: 20, rankBonus: 3 }, "the Bargaining swing and rank bonus");
  assert.deepStrictEqual(printed.magicPrices(["buyPct"]), { buyPct: 130 }, "a magic-item price figure");
  assert.strictEqual(printed.magicPrices(["selfMadeTimes"]), null, "a magic-item figure not yielded is null");
  assert.strictEqual(printed.assessmentBands().length, 5, "a five-band column reads whole");
  assert.deepStrictEqual(
    printed.negotiation().common,
    { cha: 3, ranks: 2 },
    "the typical common merchant is the imported one"
  );
  assert.deepStrictEqual(printed.negotiation().precious, { cha: 4, ranks: 5 }, "the typical precious merchant is the imported one");
  assert.strictEqual(printed.negotiation().rankStep, 3, "the per-rank step");
  assert.strictEqual(printed.negotiation().priceSteps, 2, "the price steps an agreement moves");
  assert.deepStrictEqual(printed.hubWait("local"), { dice: "3d4", unit: "day", seconds: SECONDS_PER_DAY }, "a hub's wait is read from its imported phrase");
  assert.strictEqual(printed.hubWait("regional"), null, "a hub whose wait the page did not yield has none");
  assert.strictEqual(printed.hubWait("orbital"), null, "an unknown hub has no wait");
  assert.deepStrictEqual(printed.tariffDice(), { precious: "3d8", common: "1d6" }, "the randomized tariff's dice per tier");
  STORE.mercantile.tariffProse.commonDie = "a few";
  assert.strictEqual(printed.tariffDice(), null, "a die the page did not yield as one die term reads as absent");
  STORE.mercantile.tariffProse.commonDie = "1d6";
  assert.deepStrictEqual(
    printed.stayRates(),
    {
      ship: { berth: { cp: 300, perShp: 20 }, anchor: { cp: 200, perShp: null } },
      horse: { berth: { cp: 40, perShp: null }, anchor: { cp: 2, perShp: null } },
    },
    "the daily rates by kind; a row with an unread cell and a missing-row placeholder are left out"
  );

  assert.deepStrictEqual(printed.rangeOfTradeFor(6), { road: 17, water: 41 }, "a class's range by road and by water, in miles");
  assert.deepStrictEqual(printed.rangeOfTradeFor("5"), { road: 1250, water: 9 }, "a class given as a string; a grouped figure and a bare one both read");
  assert.strictEqual(printed.rangeOfTradeFor(4), null, "a cell in another unit is no range");
  assert.strictEqual(printed.rangeOfTradeFor(3), null, "a missing-row placeholder is no range");
  assert.strictEqual(printed.rangeOfTradeFor(1), null, "a class the table holds no row for has no range");
  assert.strictEqual(printed.rangeOfTradeFor(7), null, "a class past the table is not clamped onto its last row");
  assert.strictEqual(printed.rangeOfTradeFor(null), null, "no class, no range");
  const ranges = STORE.demand.rangeOfTrade;
  delete STORE.demand.rangeOfTrade;
  assert.strictEqual(printed.rangeOfTradeFor(6), null, "the demand document without the table has no range");
  STORE.demand.rangeOfTrade = { rows: "none" };
  assert.strictEqual(printed.rangeOfTradeFor(6), null, "a table with no row list has no range");
  STORE.demand.rangeOfTrade = ranges;

  const id = printed.identification();
  assert.strictEqual(id.researchCasterLevel, 9, "the research caster level");
  assert.deepStrictEqual([...id.engineeringTiers].sort(), ["legendary", "veryRare"], "the tiers named by the imported window");
  assert.deepStrictEqual(id.dabblingBackfire, [1, 2], "the backfire band");

  // The step fraction is derived per category; no row means no step.
  assert.strictEqual(printed.stepFractionFor("salt"), 0.15, "a category with a row derives priceStep / pricePerStone");
  assert.strictEqual(printed.stepFractionFor("clothing"), null, "a category with no imported row has no step");
  assert.strictEqual(printed.stepFractionFor("silk"), null, "a row whose prices are zero has no step");
  assert.strictEqual(printed.stepFractionFor("tools"), null, "a missing-row placeholder is no row");
  assert.strictEqual(printed.stepFractionFor(null), null, "an item with no category has no step");
  assert.deepStrictEqual(printed.printedError("priceProse"), { error: "printedMissing", table: "«ACKS-MARKETS.ventures.table.priceProse»" }, "a refusal names the table");

  // Losing the registry: every reader answers null, none throws.
  for (const doc of Object.keys(STORE)) delete STORE[doc];
  assert.strictEqual(printed.marketRules(["crowdSize"]), null, "no registry document, no figure");
  assert.strictEqual(printed.bargaining(), null, "no registry document, no swing");
  assert.strictEqual(printed.negotiation(), null, "no registry document, no profile");
  assert.strictEqual(printed.hubWait("local"), null, "no registry document, no wait");
  assert.strictEqual(printed.tariffDice(), null, "no registry document, no dice");
  assert.strictEqual(printed.stayRates(), null, "no registry document, no rates");
  assert.strictEqual(printed.rangeOfTradeFor(6), null, "no registry document, no range");
  assert.deepStrictEqual(printed.identification(), { researchCasterLevel: null, engineeringTiers: null, dabblingBackfire: null }, "no registry document, every threshold null");
  assert.strictEqual(printed.stepFractionFor("salt"), null, "no registry document, no step");
  delete globalThis.acksExtras;
  delete globalThis.game;
}

// ---- a Range of Trade cell as miles ----
{
  const { parseMiles } = await import(new URL("../scripts/markets/rules/routes.mjs", import.meta.url));
  assert.strictEqual(parseMiles("23 miles (4 hexes)"), 23, "the figure before miles, the hexes beside it ignored");
  assert.strictEqual(parseMiles("2,345 miles"), 2345, "a grouped figure");
  assert.strictEqual(parseMiles("13 mi"), 13, "an abbreviated unit");
  assert.strictEqual(parseMiles(" 31 "), 31, "a bare figure is miles");
  assert.strictEqual(parseMiles(0), 0, "a stored zero is a range of none, not an absent one");
  assert.strictEqual(parseMiles("11 hexes"), null, "another unit is no range");
  assert.strictEqual(parseMiles("about 19 miles"), null, "a cell that does not open with its figure is no range");
  assert.strictEqual(parseMiles("37 miles or more"), 37, "trailing words after the unit do not stop the read");
  assert.strictEqual(parseMiles(-5), null, "a negative stored figure is no range");
  assert.strictEqual(parseMiles(Number.NaN), null, "a non-number is no range");
  assert.strictEqual(parseMiles(""), null, "an empty cell is no range");
  assert.strictEqual(parseMiles(undefined), null, "no cell is no range");
}

// ---- the venture queue: duplicates, withdrawal, the page's bands ----
{
  const { pendingDuplicate, cancelVerdict, assessmentPageBands, ASSESSMENT_RESULTS } = await import(
    new URL("../scripts/markets/rules/arbitrage.mjs", import.meta.url)
  );
  const queue = [
    { id: "a1", kind: "assess", actorUuid: "Actor.A", category: "", status: "pending" },
    { id: "s1", kind: "solicit", actorUuid: "Actor.A", category: "salt", status: "pending" },
    { id: "s0", kind: "solicit", actorUuid: "Actor.A", category: "wool", status: "done" },
    { id: "b1", kind: "assess", actorUuid: "Actor.B", category: "", status: "cancelled" },
  ];
  assert.strictEqual(pendingDuplicate(queue, { kind: "assess", actorUuid: "Actor.A" })?.id, "a1", "a second assessment while one waits is a duplicate");
  assert.strictEqual(pendingDuplicate(queue, { kind: "assess", actorUuid: "Actor.B" }), undefined, "a withdrawn day is no duplicate");
  assert.strictEqual(pendingDuplicate(queue, { kind: "solicit", actorUuid: "Actor.A", category: "salt" })?.id, "s1", "the same merchandise solicited twice");
  assert.strictEqual(pendingDuplicate(queue, { kind: "solicit", actorUuid: "Actor.A", category: "wool" }), undefined, "a resolved solicitation may be repeated");
  assert.strictEqual(pendingDuplicate(queue, { kind: "solicit", actorUuid: "Actor.A", category: "silk" }), undefined, "another merchandise is another day");
  assert.strictEqual(pendingDuplicate(queue, { kind: "assess", actorUuid: "Actor.C" }), undefined, "another trader's day is theirs");

  // Soliciting in a venture: the venture's same good waiting is a duplicate, whoever of it posted it.
  const party = { partyId: "p1", entrantUuid: "" };
  const shared = [
    { id: "v1", kind: "solicit", partyId: "p1", actorUuid: "Actor.A", category: "salt", status: "pending" },
    { id: "v2", kind: "solicit", partyId: "p1", entrantUuid: "Actor.B", actorUuid: "Actor.B", category: "wool", status: "pending" },
    { id: "v3", kind: "assess", partyId: "p1", actorUuid: "Actor.A", category: "", status: "pending" },
  ];
  assert.strictEqual(pendingDuplicate(shared, { kind: "solicit", actorUuid: "Actor.Z", category: "salt", venture: party })?.id, "v1", "a second member of the party soliciting the same good the same day");
  assert.strictEqual(pendingDuplicate(shared, { kind: "solicit", actorUuid: "Actor.Z", category: "silk", venture: party }), undefined, "another good is another day");
  assert.strictEqual(pendingDuplicate(shared, { kind: "solicit", actorUuid: "Actor.C", category: "wool", venture: { partyId: "p1", entrantUuid: "Actor.C" } }), undefined, "another separate entrant's venture is theirs");
  assert.strictEqual(pendingDuplicate(shared, { kind: "solicit", actorUuid: "Actor.B", category: "wool", venture: { partyId: "p1", entrantUuid: "Actor.B" } })?.id, "v2", "an entrant's own good twice");
  assert.strictEqual(pendingDuplicate(shared, { kind: "assess", actorUuid: "Actor.Z", venture: party }), undefined, "assessing stays the assessor's own day");

  const owns = (uuid) => uuid === "Actor.A";
  assert.strictEqual(cancelVerdict(queue[0], { isGM: false, ownsActor: owns }), "ok", "a player withdraws their own pending day");
  assert.strictEqual(cancelVerdict(queue[2], { isGM: false, ownsActor: owns }), "notPending", "a resolved day cannot be withdrawn");
  assert.strictEqual(cancelVerdict(queue[3], { isGM: true, ownsActor: () => false }), "notPending", "nor a withdrawn one, even by the Judge");
  assert.strictEqual(cancelVerdict({ status: "pending", actorUuid: "Actor.B" }, { isGM: false, ownsActor: owns }), "notYours", "another trader's day is refused");
  assert.strictEqual(cancelVerdict({ status: "pending", actorUuid: "Actor.B" }, { isGM: true, ownsActor: owns }), "ok", "the Judge withdraws anyone's");
  assert.strictEqual(cancelVerdict(undefined, { isGM: true, ownsActor: owns }), "notPending", "no such day");

  const page = assessmentPageBands([{ min: null, max: 2 }, { min: 3, max: 5 }, { min: 6, max: 8 }, { min: 9, max: 11 }, { min: 12, max: null }]);
  assert.deepStrictEqual(page.map((b) => b.key), [...ASSESSMENT_RESULTS], "the page's rows carry the outcome names, worst first");
  assert.deepStrictEqual(page[0], { key: "false", max: 2 }, "an open low end is omitted");
  assert.deepStrictEqual(page[4], { key: "success", min: 12 }, "an open high end is omitted");
  assert.strictEqual(assessmentPageBands(null), null, "an unread column gives no page");
  assert.strictEqual(assessmentPageBands([{ min: 1, max: 2 }]), null, "a short column is not the table");

  // Leaving: the row stays, entered no longer; the party's waiting days go with it, and its solicitations.
  const { leaveMarket } = await import(new URL("../scripts/markets/rules/arbitrage.mjs", import.meta.url));
  const state = {
    ventures: [
      { partyId: "p1", monthStartTime: 1000, cargoSt: 40, impact: 2, effectiveClass: 3, tollCp: 400, entered: true },
      { partyId: "p2", monthStartTime: 1000, cargoSt: 10, impact: 1, effectiveClass: 3, tollCp: 100, entered: true },
    ],
    actions: [
      { id: "q1", kind: "solicit", partyId: "p1", actorUuid: "Actor.A", category: "salt", status: "pending" },
      { id: "q2", kind: "assess", partyId: "p1", actorUuid: "Actor.A", category: "", status: "pending" },
      { id: "q3", kind: "extraSearch", partyId: "p1", actorUuid: "Actor.A", category: "", status: "pending" },
      { id: "q4", kind: "solicit", partyId: "p2", actorUuid: "Actor.B", category: "salt", status: "pending" },
      { id: "q5", kind: "solicit", partyId: "p1", actorUuid: "Actor.A", category: "wool", status: "done" },
    ],
    solicitations: [
      { partyId: "p1", category: "salt", monthStartTime: 1000, stones: 5 },
      { partyId: "p1", category: "wool", monthStartTime: 900, stones: 5 },
      { partyId: "p2", category: "salt", monthStartTime: 1000, stones: 3 },
    ],
  };
  const left = leaveMarket(state, { partyId: "p1", monthStart: 1000 });
  assert.deepStrictEqual(left, { ok: true, cancelledIds: ["q1", "q2"], droppedSolicitations: 1 }, "the party's own waiting venture days and this month's solicitations go");
  assert.strictEqual(state.ventures[0].entered, false, "the row stays, entered no longer");
  assert.strictEqual(state.ventures[0].tollCp, 400, "the toll paid is still on record");
  assert.strictEqual(state.ventures[1].entered, true, "another party's entry stands");
  assert.deepStrictEqual(
    state.actions.map((a) => a.status),
    ["cancelled", "cancelled", "pending", "pending", "done"],
    "an extended search, another party's day and a resolved day are untouched"
  );
  assert.deepStrictEqual(
    state.solicitations.map((s) => `${s.partyId}:${s.category}:${s.monthStartTime}`),
    ["p1:wool:900", "p2:salt:1000"],
    "only this party's rows for this month are dropped"
  );
  assert.deepStrictEqual(leaveMarket(state, { partyId: "p1", monthStart: 1000 }), { error: "notEntered" }, "leaving twice is refused");
  assert.deepStrictEqual(leaveMarket(state, { partyId: "p3", monthStart: 1000 }), { error: "notEntered" }, "a party never in is refused");

  // A character who entered separately leaves on their own: the party's other ventures stand.
  const apart = {
    ventures: [
      { partyId: "p1", entrantUuid: "Actor.A", monthStartTime: 1000, entered: true },
      { partyId: "p1", entrantUuid: "Actor.B", monthStartTime: 1000, entered: true },
      { partyId: "p1", monthStartTime: 1000, entered: true },
    ],
    actions: [
      { id: "r1", kind: "solicit", partyId: "p1", entrantUuid: "Actor.A", actorUuid: "Actor.A", category: "salt", status: "pending" },
      { id: "r2", kind: "solicit", partyId: "p1", entrantUuid: "Actor.B", actorUuid: "Actor.B", category: "salt", status: "pending" },
      { id: "r3", kind: "assess", partyId: "p1", actorUuid: "Actor.C", category: "", status: "pending" },
    ],
    solicitations: [
      { partyId: "p1", entrantUuid: "Actor.A", category: "salt", monthStartTime: 1000, stones: 2 },
      { partyId: "p1", entrantUuid: "Actor.B", category: "salt", monthStartTime: 1000, stones: 3 },
      { partyId: "p1", category: "salt", monthStartTime: 1000, stones: 4 },
    ],
  };
  assert.deepStrictEqual(leaveMarket(apart, { partyId: "p1", entrantUuid: "Actor.A", monthStart: 1000 }), { ok: true, cancelledIds: ["r1"], droppedSolicitations: 1 }, "only the entrant's own days and pool go");
  assert.deepStrictEqual(apart.ventures.map((v) => v.entered), [false, true, true], "only the entrant's row is left");
  assert.deepStrictEqual(apart.solicitations.map((s) => s.stones), [3, 4], "the other entrant's pool and the party's stand");
  assert.deepStrictEqual(leaveMarket(apart, { partyId: "p1", monthStart: 1000 }), { ok: true, cancelledIds: ["r3"], droppedSolicitations: 1 }, "the party's key takes the party's rows only");
  assert.deepStrictEqual(apart.ventures.map((v) => v.entered), [false, true, false], "and leaves the separate entrant in");
}

// ---- entering as one party or separately ----
{
  const { ventureKey, inVenture, entryConflict, vehiclesEntered } = await import(new URL("../scripts/markets/rules/arbitrage.mjs", import.meta.url));
  const month = 1000;
  const who = (actorUuid) => ({ partyId: "p1", actorUuid, monthStart: month });
  const row = (entrantUuid, extra = {}) => ({ partyId: "p1", monthStartTime: month, entered: true, ...(entrantUuid === undefined ? {} : { entrantUuid }), ...extra });
  const entry = (entrantUuid, extra = {}) => ({ kind: "enter", partyId: "p1", status: "pending", entrantUuid, ...extra });

  assert.ok(inVenture({ partyId: "p1" }, { partyId: "p1", entrantUuid: "" }), "a row stored before entrants reads as the party's");
  assert.ok(!inVenture({ partyId: "p1", entrantUuid: "Actor.A" }, { partyId: "p1", entrantUuid: "" }), "an entrant's row is not the party's");
  assert.ok(!inVenture({ partyId: "p2" }, { partyId: "p1", entrantUuid: "" }), "another party's row is not this one's");

  assert.deepStrictEqual(ventureKey({ ventures: [row(undefined)] }, who("Actor.B")), { partyId: "p1", entrantUuid: "" }, "a party entered as one: every member acts in its venture");
  assert.deepStrictEqual(ventureKey({ ventures: [row("Actor.A")] }, who("Actor.A")), { partyId: "p1", entrantUuid: "Actor.A" }, "a character entered separately acts in their own");
  assert.deepStrictEqual(ventureKey({ ventures: [row("Actor.A")] }, who("Actor.B")), { partyId: "p1", entrantUuid: "Actor.B" }, "a member who has not entered beside them is not in the party's");
  assert.deepStrictEqual(ventureKey({ actions: [entry("Actor.A")] }, who("Actor.A")), { partyId: "p1", entrantUuid: "Actor.A" }, "a separate entry waiting is the character's own");
  assert.deepStrictEqual(
    ventureKey({ ventures: [row(undefined, { entered: false }), row("Actor.A")] }, who("Actor.A")),
    { partyId: "p1", entrantUuid: "Actor.A" },
    "a party row left earlier gives way to the character's own"
  );
  assert.deepStrictEqual(ventureKey({ ventures: [row("Actor.A", { monthStartTime: 900 })] }, who("Actor.B")), { partyId: "p1", entrantUuid: "" }, "last month's entrants say nothing of this one");
  assert.deepStrictEqual(ventureKey({}, who("Actor.A")), { partyId: "p1", entrantUuid: "" }, "a party not in is the party");

  const as = (mode, actor, characters = 3) => ({ ...who(actor), mode, characters });
  assert.deepStrictEqual(entryConflict({}, as("party", "Actor.A")), { entrants: 0 }, "a party not in enters as one");
  assert.deepStrictEqual(entryConflict({}, as("separately", "Actor.A")), { entrants: 3 }, "the first separate entry counts the party's characters");
  assert.deepStrictEqual(entryConflict({}, as("separately", "Actor.A", 1)), { entrants: 0 }, "a party of one enters as one");
  assert.deepStrictEqual(entryConflict({}, as("sideways", "Actor.A")), { entrants: 0 }, "an unknown mode is an entry as one");
  assert.deepStrictEqual(entryConflict({ ventures: [row(undefined)] }, as("separately", "Actor.B")), { error: "enteredAsParty" }, "a party entered as one refuses a separate entry");
  assert.deepStrictEqual(entryConflict({ actions: [entry("")] }, as("separately", "Actor.B")), { error: "enteredAsParty" }, "as does its entry waiting");
  assert.deepStrictEqual(entryConflict({ ventures: [row(undefined)] }, as("party", "Actor.B")), { error: "alreadyEntered" }, "and a second entry as one");
  assert.deepStrictEqual(entryConflict({ ventures: [row("Actor.A", { entrants: 3 })] }, as("party", "Actor.B")), { error: "enteredSeparately" }, "a character entered separately refuses an entry as one");
  assert.deepStrictEqual(entryConflict({ actions: [entry("Actor.A", { entrants: 3 })] }, as("party", "Actor.B")), { error: "enteredSeparately" }, "as does their entry waiting");
  assert.deepStrictEqual(entryConflict({ ventures: [row("Actor.A", { entrants: 3 })] }, as("separately", "Actor.A")), { error: "alreadyEntered" }, "a character entered separately enters once");
  assert.deepStrictEqual(entryConflict({ ventures: [row("Actor.A", { entrants: 3 })] }, as("separately", "Actor.B", 5)), { entrants: 3 }, "a later entrant reads the count the first stored");
  assert.deepStrictEqual(
    entryConflict({ ventures: [row("Actor.A", { entrants: 2 })], actions: [entry("Actor.B", { entrants: 2 })] }, as("separately", "Actor.C", 3)),
    { error: "separateFull", entrants: 2 },
    "once as many as the count stand or wait, another is refused, at the stored count, not the roster's"
  );
  assert.deepStrictEqual(
    entryConflict({ ventures: [row("Actor.A", { entrants: 3, entered: false })] }, as("separately", "Actor.A", 5)),
    { entrants: 3 },
    "a character who left enters again, at the month's count"
  );
  assert.deepStrictEqual(entryConflict({ ventures: [row("Actor.A", { entrants: 3, entered: false })] }, as("party", "Actor.A")), { entrants: 0 }, "once every entrant has left, the party may enter as one");
  assert.deepStrictEqual(entryConflict({ ventures: [row("Actor.A", { entrants: 3, monthStartTime: 900 })] }, as("party", "Actor.A")), { entrants: 0 }, "last month's entrants refuse nothing");

  const state = {
    ventures: [row(undefined, { vehicleUuids: ["Actor.W1"] }), row("Actor.A", { vehicleUuids: ["Actor.W2"], entered: false }), row("Actor.B", { vehicleUuids: ["Actor.W5"], monthStartTime: 900 })],
    actions: [entry("Actor.C", { vehicleUuids: ["Actor.W3"] }), entry("Actor.D", { vehicleUuids: ["Actor.W4"], status: "cancelled" })],
  };
  assert.deepStrictEqual([...vehiclesEntered(state, month)].sort(), ["Actor.W1", "Actor.W3"], "a vehicle on a standing row or a waiting entry is through the gate; one left, withdrawn or last month's is not");
}

// ---- known markets: where a mercantile network's shift applies ----
{
  const { marketKnownTo, knownSource, visitStartDay } = await import(new URL("../scripts/markets/rules/known.mjs", import.meta.url));
  const L = "Actor.M1";
  const who = { actorUuid: "Actor.A", partyId: "p1", locationUuid: L };
  // An invented day of 10 seconds; the month opens at 1000 (day 100).
  const dayOf = (t) => Math.floor(t / 10);
  const month = 1000;
  const on = (day) => ({ visitStartDay: day, monthStart: month, dayOf });
  assert.strictEqual(marketKnownTo({}, who, on(102)), false, "a market with no record of the trader is unknown");
  assert.strictEqual(marketKnownTo({ ledger: [{ actorUuid: "Actor.A", time: 1015 }] }, who, on(101)), false, "a row from the visit's own day is the visit itself");
  assert.strictEqual(marketKnownTo({ ledger: [{ actorUuid: "Actor.A", time: 1005 }] }, who, on(101)), true, "a row from an earlier day is a visit before");
  assert.strictEqual(marketKnownTo({ ledger: [{ actorUuid: "Actor.B", time: 1005 }] }, who, on(101)), false, "another trader's rows say nothing");
  assert.strictEqual(marketKnownTo({ ledger: [{ actorUuid: "Actor.A", time: 1050 }] }, who, on(101)), false, "a row dated after the visit began (a clock wound back) is not a visit before");
  assert.strictEqual(marketKnownTo({ actions: [{ kind: "assess", actorUuid: "Actor.A", partyId: "p9", postedTime: 1002 }] }, who, on(101)), true, "a day the trader posted earlier counts");
  assert.strictEqual(marketKnownTo({ actions: [{ kind: "enter", actorUuid: "Actor.Z", partyId: "p1", postedTime: 1002 }] }, who, on(101)), true, "an entry the party posted earlier counts");
  assert.strictEqual(marketKnownTo({ actions: [{ kind: "solicit", actorUuid: "Actor.Z", partyId: "p1", postedTime: 1002 }] }, who, on(101)), false, "another member's other days are theirs");
  assert.strictEqual(marketKnownTo({ actions: [{ kind: "enter", actorUuid: "Actor.Z", partyId: "p1", postedTime: 1012 }] }, who, on(101)), false, "an entry on the visit's own day does not");
  assert.strictEqual(marketKnownTo({ ventures: [{ partyId: "p1", monthStartTime: 700 }] }, who, on(101)), true, "the party's row from an earlier month counts");
  assert.strictEqual(marketKnownTo({ ventures: [{ partyId: "p1", monthStartTime: month }] }, who, on(101)), false, "this month's row alone is the visit itself");
  assert.strictEqual(marketKnownTo({ ventures: [{ partyId: "p2", monthStartTime: 700 }] }, who, on(101)), false, "another party's entry is theirs");
  assert.strictEqual(marketKnownTo({ ventures: [{ partyId: "p1", monthStartTime: 700 }] }, { ...who, partyId: null }, on(101)), false, "no party, no party evidence");
  assert.strictEqual(knownSource({ knownMarkets: [L] }, who, on(100)), "judge", "the Judge's list counts on the first day");
  assert.strictEqual(knownSource({ ledger: [{ actorUuid: "Actor.A", time: 1005 }] }, who, on(101)), "record", "the record says where knowledge came from");
  assert.strictEqual(marketKnownTo({ knownMarkets: ["Actor.M2"] }, who, on(101)), false, "a listing of another market does not");
  assert.strictEqual(marketKnownTo({ knownMarkets: [L] }, { ...who, actorUuid: "" }, on(101)), false, "no trader, nothing known");

  // The current visit: an entered party is on the visit its entry opened.
  const at = 1035; // day 103
  assert.strictEqual(visitStartDay({ partyId: "p1", monthStart: month, at, dayOf }), 103, "a party not entered is on a visit of one day");
  assert.strictEqual(visitStartDay({ ventures: [{ partyId: "p1", monthStartTime: month, entered: true, enteredTime: 1012 }], partyId: "p1", monthStart: month, at, dayOf }), 101, "an entered party's visit began the day its entry was posted");
  const oldRow = [{ partyId: "p1", monthStartTime: month, entered: true, enteredTime: 0 }];
  const entries = [
    { kind: "enter", partyId: "p1", status: "done", postedTime: 1004 },
    { kind: "enter", partyId: "p1", status: "done", postedTime: 1021 },
    { kind: "enter", partyId: "p1", status: "cancelled", postedTime: 1031 },
  ];
  assert.strictEqual(visitStartDay({ ventures: oldRow, actions: entries, partyId: "p1", monthStart: month, at, dayOf }), 102, "a row with no entry time reads the latest entry posted");
  assert.strictEqual(visitStartDay({ ventures: oldRow, partyId: "p1", monthStart: month, at, dayOf }), 100, "and with none, the month's start");
  assert.strictEqual(visitStartDay({ ventures: [{ partyId: "p1", monthStartTime: month, entered: false }], partyId: "p1", monthStart: month, at, dayOf }), 103, "a party that left is on a fresh visit");

  // Entered separately: the visit began with the party's earliest standing entry.
  const apart = [
    { partyId: "p1", entrantUuid: "Actor.Z", monthStartTime: month, entered: true, enteredTime: 1032 },
    { partyId: "p1", entrantUuid: "Actor.A", monthStartTime: month, entered: true, enteredTime: 1012 },
    { partyId: "p1", entrantUuid: "Actor.Y", monthStartTime: month, entered: false, enteredTime: 1002 },
  ];
  assert.strictEqual(visitStartDay({ ventures: apart, partyId: "p1", monthStart: month, at, dayOf }), 101, "the earliest of the entrants standing in, a left one aside");
  const zEntered = [{ kind: "enter", actorUuid: "Actor.A", partyId: "p1", entrantUuid: "Actor.A", status: "done", postedTime: 1012 }];
  const zWho = { actorUuid: "Actor.Z", partyId: "p1", locationUuid: L };
  assert.strictEqual(
    marketKnownTo({ actions: zEntered, ventures: apart }, zWho, on(visitStartDay({ ventures: apart, partyId: "p1", monthStart: month, at, dayOf }))),
    false,
    "a companion's separate entry earlier in the same visit is not a visit before"
  );
  const oldApart = [{ partyId: "p1", entrantUuid: "Actor.A", monthStartTime: month, entered: true }];
  const theirs = [
    { kind: "enter", partyId: "p1", entrantUuid: "Actor.A", status: "done", postedTime: 1014 },
    { kind: "enter", partyId: "p1", status: "done", postedTime: 1024 },
  ];
  assert.strictEqual(visitStartDay({ ventures: oldApart, actions: theirs, partyId: "p1", monthStart: month, at, dayOf }), 101, "a row with no entry time reads its own entrant's entries");

  // Enter on one day, leave and enter again on a later one: the first entry is a visit before.
  const plan = { actions: [{ kind: "enter", actorUuid: "Actor.A", partyId: "p1", status: "done", postedTime: 1003 }] };
  assert.strictEqual(marketKnownTo(plan, who, on(101)), true, "the second entry finds the first");
  assert.strictEqual(marketKnownTo(plan, who, on(100)), false, "and the first entry never finds itself");

  // The day a past row falls on: the calendar's own day length, else 86400 s.
  const { dayOfWorldTime } = await import(new URL("../scripts/lib/world-time.mjs", import.meta.url));
  const savedGame = globalThis.game;
  globalThis.game = { ...(savedGame ?? {}), time: { worldTime: 0, calendar: { days: { hoursPerDay: 2, minutesPerHour: 10, secondsPerMinute: 6 } } } };
  assert.strictEqual(dayOfWorldTime(5 * 120 + 1), 5, "a calendar's own day length counts the days");
  globalThis.game = { ...(savedGame ?? {}), time: { worldTime: 0 } };
  assert.strictEqual(dayOfWorldTime(86400 * 3 + 5), 3, "a clock with no calendar counts days of 86400 seconds");
  assert.strictEqual(dayOfWorldTime(undefined), null, "a reading that is no number is no day");
  globalThis.game = savedGame;

  // One ledger length for every writer.
  const { appendMarketLog, MARKET_LOG_CAP } = await import(new URL("../scripts/location/data/market-log.mjs", import.meta.url));
  const full = Array.from({ length: MARKET_LOG_CAP }, (_, i) => ({ time: i }));
  const appended = appendMarketLog(full, { time: "a" }, { time: "b" });
  assert.strictEqual(appended.length, MARKET_LOG_CAP, "the ledger keeps its cap");
  assert.deepStrictEqual([appended[0].time, appended.at(-1).time], [2, "b"], "and cuts from the oldest end");
  assert.deepStrictEqual(appendMarketLog(undefined, { time: 1 }), [{ time: 1 }], "an empty ledger takes its first row");
}

// ---- a trader's history out of the markets' ledgers ----
{
  const { historyRows, historyNetGp, HISTORY_TYPES } = await import(new URL("../scripts/markets/rules/ledger.mjs", import.meta.url));
  const ledgers = [
    {
      marketUuid: "Actor.M1",
      marketName: "First",
      rows: [
        { time: 100, type: "purchase", note: "A bought", actorUuid: "Actor.A", gp: -12 },
        { time: 300, type: "sale", note: "A sold", actorUuid: "Actor.A", gp: 30 },
        { time: 200, type: "monthRoll", note: "the month rolled", actorUuid: "", gp: 0 },
        { time: 250, type: "purchase", note: "B bought", actorUuid: "Actor.B", gp: -5 },
        { time: 260, type: "hire", note: "A hired someone", actorUuid: "Actor.A" },
      ],
    },
    { marketUuid: "Actor.M2", marketName: "Second", rows: [{ time: 400, type: "ventureAction", note: "A: assess posted", actorUuid: "Actor.A", gp: -3 }] },
  ];
  const mine = historyRows(ledgers, { actorUuids: ["Actor.A"] });
  assert.deepStrictEqual(mine.map((r) => [r.time, r.marketName]), [[400, "Second"], [300, "First"], [100, "First"]], "own rows only, newest first, across markets");
  assert.ok(!HISTORY_TYPES.includes("hire"), "a hire is the market's business, not trade history");
  assert.strictEqual(historyNetGp(mine), 15, "the net coin movement, paid negative");
  assert.strictEqual(historyNetGp([{ gp: -0.1 }, { gp: -0.2 }]), -0.3, "the net is exact to the copper, not a float sum's tail");
  assert.strictEqual(historyNetGp([{ gp: 0.1 }, { gp: 0.2 }, { gp: -0.3 }]), 0, "a net that cancels is zero");
  const { signedGp } = await import(new URL("../scripts/markets/rules/ledger.mjs", import.meta.url));
  assert.deepStrictEqual([signedGp(0), signedGp(12), signedGp(-248.70000000000002), signedGp(0.1 + 0.2), signedGp(-0.004)], ["—", "+12", "-248.7", "+0.3", "—"], "a row's gp reads to the copper with its sign, and nothing under a copper reads as nothing");
  assert.deepStrictEqual(historyRows(ledgers, { actorUuids: ["Actor.A", "Actor.B"], limit: 2 }).map((r) => r.time), [400, 300], "the cap keeps the newest");
  const sameInstant = [
    {
      marketUuid: "Actor.M1",
      marketName: "First",
      rows: [
        { time: 70, type: "purchase", note: "first of three", actorUuid: "Actor.A" },
        { time: 70, type: "purchase", note: "second of three", actorUuid: "Actor.A" },
        { time: 60, type: "purchase", note: "earlier", actorUuid: "Actor.A" },
        { time: 70, type: "sale", note: "third of three", actorUuid: "Actor.A" },
      ],
    },
  ];
  assert.deepStrictEqual(
    historyRows(sameInstant, { actorUuids: ["Actor.A"] }).map((r) => r.note),
    ["third of three", "second of three", "first of three", "earlier"],
    "rows stamped in one instant list the later-appended first, under a note that says newest first"
  );
  assert.deepStrictEqual(historyRows(sameInstant, { actorUuids: ["Actor.A"], limit: 1 }).map((r) => r.note), ["third of three"], "and the cap keeps the newest of them");
  assert.deepStrictEqual(Object.keys(historyRows(sameInstant, { actorUuids: ["Actor.A"] })[0]).sort(), ["actorUuid", "gp", "marketName", "marketUuid", "note", "time", "type"], "a row carries no sort key");
  assert.deepStrictEqual(historyRows(ledgers, { actorUuids: [] }), [], "nobody, nothing");
  assert.deepStrictEqual(historyRows(ledgers, { actorUuids: ["Actor.Z"] }), [], "a stranger sees nothing");
}

// ---- a sale draws its loads across a hold's stacks, or takes nothing ----
{
  const { planLoadDraw } = await import(new URL("../scripts/markets/rules/arbitrage.mjs", import.meta.url));
  const sacks = [{ id: "a", qty: 3 }, { id: "b", qty: 4 }, { id: "c", qty: 2 }];
  assert.deepStrictEqual(planLoadDraw(sacks, 5), { updates: [{ id: "b", qty: 2 }], deletes: ["a"], held: 9, short: false },
    "the first stack empties and the second breaks");
  assert.deepStrictEqual(planLoadDraw(sacks, 7), { updates: [], deletes: ["a", "b"], held: 9, short: false },
    "a draw that lands on a stack's edge breaks nothing");
  assert.deepStrictEqual(planLoadDraw(sacks, 10), { updates: [], deletes: [], held: 9, short: true },
    "short: the plan says what is held and takes nothing");
  assert.deepStrictEqual(planLoadDraw([{ id: "x", qty: 0 }, { id: "y", qty: 2.5 }], 2), { updates: [], deletes: ["y"], held: 2, short: false },
    "an empty stack is passed over; a stack of 2.5 is 2 whole loads, so a draw of 2 leaves nothing and the row is deleted, never written back as a fraction");
  assert.deepStrictEqual(planLoadDraw([{ id: "y", qty: 3.5 }], 2), { updates: [{ id: "y", qty: 1 }], deletes: [], held: 3, short: false },
    "a broken stack keeps a whole number of loads");
  assert.strictEqual(planLoadDraw([{ id: "y", qty: 2.5 }], 3).short, true, "half a load does not make up a third");
  assert.deepStrictEqual(planLoadDraw(null, 0), { updates: [], deletes: [], held: 0, short: false }, "nothing asked, nothing taken");
}

// ---- moorage and stabling: the day's fee where the party waits, and the days charged ----
{
  const { stayPerDay, stayDays, stayOwed, defaultStabledAs, STABLED_AS, STAY_AT, STAY_ANIMALS } = await import(new URL("../scripts/markets/rules/stay.mjs", import.meta.url));
  // Invented rates in the imported shape: a ship's berth by size, the rest flat.
  const rates = {
    ship: { berth: { cp: 30, perShp: 20 }, anchor: { cp: 7, perShp: null } },
    wagon: { berth: { cp: 11, perShp: null }, anchor: { cp: 3, perShp: null } },
    cartElephant: { berth: { cp: 5, perShp: null }, anchor: { cp: 2, perShp: null } },
    horse: { berth: { cp: 4, perShp: null }, anchor: { cp: 1, perShp: null } },
    camelDonkeyOx: { berth: { cp: 3, perShp: null }, anchor: { cp: 1, perShp: null } },
  };
  assert.deepStrictEqual([...STAY_AT], ["berth", "anchor"], "within, or outside");
  assert.deepStrictEqual([...STABLED_AS], ["wagon", "cart", "none"], "a land vehicle is a wagon, a cart, or not stabled");
  assert.deepStrictEqual(Object.values(STAY_ANIMALS), ["cartElephant", "horse", "camelDonkeyOx"], "every animal reads a row the import emits");
  assert.strictEqual(defaultStabledAs("pulled"), "wagon", "a team-drawn vehicle stables as a wagon");
  assert.strictEqual(defaultStabledAs(""), "wagon", "no carriage stated reads as drawn");
  assert.strictEqual(defaultStabledAs("handCarried"), "none", "a vehicle carried by hand is not stabled");

  const party = stayPerDay({
    rates,
    at: "berth",
    ships: [{ name: "Cog", shp: 50 }],
    vehicles: [{ name: "Wain", as: "wagon" }, { name: "Barrow", as: "cart" }, { name: "Litter", as: "none" }],
    animals: { horse: 3, elephant: 1, camelDonkeyOx: 0 },
  });
  assert.deepStrictEqual(party.lines, [
    { unit: "ship", name: "Cog", count: 1, cp: 75 },
    { unit: "wagon", name: "Wain", count: 1, cp: 11 },
    { unit: "cart", name: "Barrow", count: 1, cp: 5 },
    { unit: "elephant", name: "", count: 1, cp: 5 },
    { unit: "horse", name: "", count: 3, cp: 12 },
  ], "a ship pro rata on its size, a wagon and a cart by their rows, each animal counted; nothing for a vehicle not stabled or an animal not counted");
  assert.strictEqual(party.cpPerDay, 108, "the day's fee is the lines' sum");
  assert.strictEqual(party.at, "berth", "the quote says where it waits");
  assert.strictEqual(stayPerDay({ rates, ships: [{ name: "Skiff", shp: 3 }] }).cpPerDay, 5, "a fraction of a copper rounds up");
  const outside = stayPerDay({ rates, at: "anchor", ships: [{ name: "Cog", shp: 50 }], animals: { horse: 2 } });
  assert.deepStrictEqual(outside.lines.map((l) => l.cp), [7, 2], "outside, the other column: a flat anchorage whatever the ship's size");
  assert.strictEqual(stayPerDay({ rates, at: "pier" }).at, "berth", "an unknown place reads as within");
  assert.deepStrictEqual(stayPerDay({ rates, animals: { horse: -2, elephant: 1.7 } }).lines.map((l) => [l.unit, l.count]), [["elephant", 1]], "a count is a whole, never negative, head");
  assert.deepStrictEqual(stayPerDay({ rates: null }), { at: "berth", cpPerDay: 0, lines: [] }, "nothing to stable needs no rates");
  assert.deepStrictEqual(stayPerDay({ rates: null, animals: { horse: 1 } }), { error: "noRate", row: "horse" }, "an unread table refuses what it would price");
  assert.deepStrictEqual(stayPerDay({ rates: { ...rates, wagon: undefined }, vehicles: [{ name: "Wain", as: "wagon" }] }), { error: "noRate", row: "wagon" }, "a row the import left out is refused, never free");
  assert.deepStrictEqual(stayPerDay({ rates, ships: [{ name: "Hulk", shp: 0 }] }), { error: "noShp", name: "Hulk" }, "a ship priced by size needs its size");
  assert.strictEqual(stayPerDay({ rates, at: "anchor", ships: [{ name: "Hulk", shp: 0 }] }).cpPerDay, 7, "a flat rate does not");

  assert.strictEqual(stayDays(10, 10), 1, "arriving and leaving on one day is one day");
  assert.strictEqual(stayDays(10, 12), 3, "both the day of arrival and the day of departure are charged");
  assert.strictEqual(stayDays(12, 10), 1, "a departure read before the arrival is still one day");
  assert.strictEqual(stayDays(null, undefined), 1, "unreadable days are one day");
  assert.deepStrictEqual(stayOwed({ cpPerDay: 108, arrivalDay: 4, departureDay: 6 }), { days: 3, cp: 324 }, "the days at the day's fee");
  assert.deepStrictEqual(stayOwed({ cpPerDay: 0, arrivalDay: 4, departureDay: 30 }), { days: 27, cp: 0 }, "a stay figured free is free whatever its length");
}

/* ------------------------- the shop's sources ------------------------- */
{
  const { WORLD_SOURCE, normalizeExcluded, sourceOfUuid, sourceAllowed, excludedFromPicks } = await import(new URL("../scripts/markets/rules/sources.mjs", import.meta.url));
  assert.strictEqual(sourceOfUuid("Item.w1"), WORLD_SOURCE, "a world item is the world's");
  assert.strictEqual(sourceOfUuid("Compendium.mod.alpha.Item.a1"), "mod.alpha", "a compendium item is its pack's");
  assert.strictEqual(sourceOfUuid("Actor.x1.Item.e1"), null, "an item embedded on an actor is no source");
  assert.strictEqual(sourceOfUuid("Compendium.mod.beasts.Actor.m1"), null, "a compendium actor is no source");
  assert.strictEqual(sourceOfUuid("Item."), null, "a uuid with no id is no source");
  assert.strictEqual(sourceOfUuid(""), null, "no uuid is no source");
  assert.deepStrictEqual(normalizeExcluded(["mod.alpha", "", 3, "mod.alpha", "world"]), ["mod.alpha", "world"], "the stored list is cleaned: strings, each once");
  assert.deepStrictEqual(normalizeExcluded("mod.alpha"), [], "a list that is not an array excludes nothing");
  assert.ok(sourceAllowed("mod.alpha", []) && !sourceAllowed("mod.alpha", ["mod.alpha"]) && !sourceAllowed(null, []), "a source is drawn on unless left out; no source never is");
  assert.deepStrictEqual(
    excludedFromPicks([{ key: "world", included: true }, { key: "mod.alpha", included: false }, { key: "mod.beta", included: true }], ["mod.beta", "mod.gone"]),
    ["mod.gone", "mod.alpha"],
    "a save leaves out what is unticked, takes back what is ticked, and keeps a pack it did not list out"
  );
  const { effectiveExcluded, excludedFromPicks: fromPicks, judgeIncludedFromPicks } = await import(new URL("../scripts/markets/rules/sources.mjs", import.meta.url));
  assert.deepStrictEqual(effectiveExcluded(["mod.alpha"], ["j.one", "j.two"], ["j.two"]), ["mod.alpha", "j.one"], "a Judge shelf is out unless ticked, beside what the Judge left out");
  assert.deepStrictEqual(effectiveExcluded([], ["j.one"], ["j.one"]), [], "a ticked Judge shelf is in");
  assert.deepStrictEqual(effectiveExcluded(["j.one"], ["j.one"], ["j.one"]), ["j.one"], "a shelf left out by name is out though ticked");
  assert.deepStrictEqual(effectiveExcluded(["mod.alpha"], undefined, undefined), ["mod.alpha"], "with no Judge shelves nothing is added");
  const { pickerListsRow } = await import(new URL("../scripts/markets/rules/sources.mjs", import.meta.url));
  assert.deepStrictEqual(
    [[0, true, false], [0, false, false], [3, true, false], [3, false, false], [0, false, true], [0, true, true], [3, false, true], [3, true, true]].map(([count, included, judge]) => pickerListsRow({ count, included, judge })),
    [false, true, true, true, false, true, true, true],
    "an empty compendium is drawn only while unticked, an empty Judge shelf only while ticked, and one with items always"
  );
  const picks = [{ key: "world", included: true }, { key: "j.one", included: true, judge: true }, { key: "j.two", included: false, judge: true }, { key: "mod.alpha", included: false }];
  assert.deepStrictEqual(judgeIncludedFromPicks(picks, ["j.two", "j.gone"]), ["j.gone", "j.one"], "a save records a ticked Judge shelf, drops an unticked one, and keeps a shelf it did not list");
  assert.deepStrictEqual(fromPicks(picks, ["j.one", "mod.beta"]), ["mod.beta", "mod.alpha"], "a Judge shelf never joins the excluded list, ticked or not");

  // A world of three sources. Pack alpha comes first and holds a class-kit copy
  // named "Sword"; pack beta holds the base "Sword"; the world holds a Lantern.
  const docs = new Map();
  const doc = (uuid, data, parent = null) => {
    const d = { uuid, documentName: "Item", parent, pack: uuid.startsWith("Compendium.") ? uuid.split(".").slice(1, 3).join(".") : null, name: data.name, ...data, toObject: () => structuredClone(data) };
    docs.set(uuid, d);
    return d;
  };
  const kitSword = doc("Compendium.mod.alpha.Item.k1", { name: "Sword", type: "weapon", system: { cost: 10 }, flags: { "acks-extras": { skin: "fighter" } } });
  const rope = doc("Compendium.mod.alpha.Item.r1", { name: "Rope", type: "item", system: { cost: 1 }, flags: {} });
  const baseSword = doc("Compendium.mod.beta.Item.s1", { name: "Sword", type: "weapon", system: { cost: 10 }, flags: {} });
  const lantern = doc("Item.w1", { name: "Lantern", type: "item", system: { cost: 10 }, flags: {} });
  const embedded = doc("Actor.x1.Item.e1", { name: "Sword", type: "weapon", system: { cost: 10 }, flags: {} }, {});
  const packOf = (collection, members) => {
    const index = members.map((m) => ({ _id: m.uuid.split(".").pop(), uuid: m.uuid, ...m.toObject() }));
    return { collection, documentName: "Item", index, getIndex: async () => index, getDocument: async (id) => docs.get(`Compendium.${collection}.Item.${id}`) ?? null };
  };
  let excluded = [];
  let judgeIncluded = [];
  const saved = { game: globalThis.game, fromUuid: globalThis.fromUuid, Hooks: globalThis.Hooks };
  globalThis.game = {
    settings: { get: (_module, key) => ({ marketsCatalogExcluded: excluded, marketsCatalogJudgeIncluded: judgeIncluded })[key] },
    items: [lantern],
    packs: [{ ...packOf("mod.alpha", [kitSword, rope]), metadata: { packageType: "module", label: "Alpha" } }, { ...packOf("mod.beta", [baseSword]), metadata: { packageType: "module", label: "Beta" } }],
  };
  globalThis.fromUuid = async (uuid) => docs.get(uuid) ?? null;
  globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
  const { listedSource, orderedSource, shopPacks } = await import(new URL("../scripts/markets/engine/catalog-sources.mjs", import.meta.url));
  const { buildCatalog } = await import(new URL("../scripts/markets/engine/trade.mjs", import.meta.url));
  const market = { system: { market: { goods: { masterworkContact: false } } }, items: [] };
  const listed = async () => Object.fromEntries((await buildCatalog(market)).map((r) => [r.name, r.sourceUuid]));

  assert.deepStrictEqual(await listed(), { Lantern: lantern.uuid, Rope: rope.uuid, Sword: baseSword.uuid }, "every source lists, each row carrying its document; a kit copy is passed over for the base");
  assert.strictEqual((await listedSource({ sourceUuid: baseSword.uuid, itemName: "Sword" }))?.uuid, baseSword.uuid, "a row is bought as its own document");
  assert.strictEqual((await listedSource({ itemName: "Sword" }))?.uuid, kitSword.uuid, "by name alone the first copy answers, which is why a row carries its uuid");
  assert.strictEqual(await listedSource({ sourceUuid: embedded.uuid, itemName: "Sword" }), null, "an item embedded on an actor is never bought from");

  excluded = ["mod.beta"];
  assert.deepStrictEqual(await listed(), { Lantern: lantern.uuid, Rope: rope.uuid }, "a pack left out lists nothing, and a kit copy does not stand in for its base");
  assert.deepStrictEqual(shopPacks().map((p) => p.collection), ["mod.alpha"], "the shop's packs are the ones not left out");
  assert.strictEqual(await listedSource({ sourceUuid: baseSword.uuid, itemName: "Sword" }), null, "a row of a pack left out is refused");
  assert.strictEqual((await orderedSource({ sourceUuid: baseSword.uuid, itemName: "Sword" }))?.uuid, baseSword.uuid, "a paid order arrives as what it was placed for, left out since or not");
  assert.strictEqual((await orderedSource({ sourceUuid: "Compendium.mod.beta.Item.gone", itemName: "Rope" }))?.uuid, rope.uuid, "an order whose document is gone arrives by name from the shop's sources");

  excluded = [];
  globalThis.game.packs[1].visible = false;
  assert.deepStrictEqual(shopPacks().map((p) => p.collection), ["mod.alpha"], "a pack this seat cannot open is not one of the shop's");
  assert.deepStrictEqual(await listed(), { Lantern: lantern.uuid, Rope: rope.uuid }, "and none of its items is listed there");
  delete globalThis.game.packs[1].visible;

  excluded = ["world", "mod.alpha", "mod.beta"];
  assert.deepStrictEqual(await listed(), {}, "nothing ticked lists nothing");
  assert.strictEqual(await listedSource({ itemName: "Lantern" }), null, "the world's items left out are not bought by name");
  assert.strictEqual((await orderedSource({ itemName: "Lantern" }))?.uuid, lantern.uuid, "an order placed before orders kept their source still arrives, by name from anywhere");

  // A Judge's own shelf is left out until the Judge ticks it; a library shelf of the ACKS line is not.
  const { libraryPackLabel, judgeLine } = await import(new URL("../scripts/lib/library.mjs", import.meta.url));
  const idol = doc("Compendium.world.judge-items.Item.i1", { name: "Idol", type: "item", system: { cost: 50 }, flags: {} });
  const lamp = doc("Compendium.world.acks-items.Item.l1", { name: "Lamp", type: "item", system: { cost: 3 }, flags: {} });
  const shelf = (collection, label, members) => ({ ...packOf(collection, members), metadata: { packageType: "world", label } });
  game.packs.push(shelf("world.judge-items", libraryPackLabel("Item", judgeLine("Adventure")), [idol]), shelf("world.acks-items", libraryPackLabel("Item"), [lamp]));
  excluded = [];
  judgeIncluded = [];
  assert.deepStrictEqual(await listed(), { Lamp: lamp.uuid, Lantern: lantern.uuid, Rope: rope.uuid, Sword: baseSword.uuid }, "a Judge shelf's items are not listed by default, and the ACKS library shelf's are");
  assert.deepStrictEqual(shopPacks().map((p) => p.collection), ["mod.alpha", "mod.beta", "world.acks-items"], "a Judge shelf is not one of the shop's packs");
  assert.strictEqual(await listedSource({ sourceUuid: idol.uuid, itemName: "Idol" }), null, "a row naming a Judge shelf's item is refused");
  assert.strictEqual(await listedSource({ itemName: "Idol" }), null, "and a Judge shelf's item is not bought by name");
  assert.strictEqual(await orderedSource({ sourceUuid: "Compendium.mod.beta.Item.gone", itemName: "Idol" }), null, "nor delivered by name to an order whose document is gone");
  judgeIncluded = ["world.judge-items"];
  assert.strictEqual((await listed()).Idol, idol.uuid, "a shelf the Judge has ticked lists");
  assert.strictEqual((await listedSource({ itemName: "Idol" }))?.uuid, idol.uuid, "and answers a purchase by name");
  excluded = ["world.judge-items"];
  assert.strictEqual((await listed()).Idol, undefined, "a shelf left out by name stays out though it is ticked");
  excluded = [];
  judgeIncluded = ["world.gone"];
  assert.strictEqual((await listed()).Idol, undefined, "a tick on another shelf takes this one in no more than none");
  game.packs.length -= 2;
  judgeIncluded = [];

  globalThis.game = saved.game;
  globalThis.fromUuid = saved.fromUuid;
  globalThis.Hooks = saved.Hooks;
}

// ---- the city gate's toll and duty: the pure rules ----
{
  const { roundHalfEven } = await import(new URL("../scripts/markets/rules/arbitrage.mjs", import.meta.url));
  const { parseDiceTerm, scaleDice, diceSpan, merchandiseStonesOf, cityTollOn, dutyOn } = await import(new URL("../scripts/markets/rules/gate-toll.mjs", import.meta.url));

  assert.deepStrictEqual([0.5, 1.5, 2.5, 3.5, 2.56, 0.49, 0].map(roundHalfEven), [0, 2, 2, 4, 3, 0, 0], "a half goes to the even whole; anything else to the nearest");

  assert.deepStrictEqual(parseDiceTerm(" 4D6 + 2 "), { count: 4, faces: 6, mod: 2 }, "spaces and case are tolerated");
  assert.deepStrictEqual(parseDiceTerm("d6"), { count: 1, faces: 6, mod: 0 }, "a bare die is one die");
  assert.deepStrictEqual(parseDiceTerm("2d8-1"), { count: 2, faces: 8, mod: -1 }, "a negative modifier");
  for (const junk of ["", null, "6", "2d", "0d6", "2d0", "2d6x", "2d6+", "a few"]) assert.strictEqual(parseDiceTerm(junk), null, `${JSON.stringify(junk)} is no dice term`);

  assert.strictEqual(scaleDice("4d6+2", 3), "12d6+6", "the count and the modifier both multiply");
  assert.strictEqual(scaleDice("2d8-1", 2), "4d8-2", "a negative modifier scales too");
  assert.strictEqual(scaleDice("d6", 2), "2d6", "a bare die gains its count");
  assert.strictEqual(scaleDice("3d4", 2), "6d4", "no modifier, none written");
  assert.strictEqual(scaleDice("4d6+2", 0), null, "no unit, no throw");
  assert.strictEqual(scaleDice("4d6+2", -1), null, "a negative unit count is no throw");
  assert.strictEqual(scaleDice("4d6+2", 1.5), null, "units are whole");
  assert.strictEqual(scaleDice("lots", 2), null, "junk dice scale to nothing");

  assert.deepStrictEqual(diceSpan("2d6+3"), { min: 5, max: 15 }, "the modifier moves both ends");
  assert.deepStrictEqual(diceSpan("d4-1"), { min: 0, max: 3 }, "a negative modifier");
  assert.strictEqual(diceSpan("lots"), null, "junk has no span");

  const rows = [
    { kind: "load", stones: 12, weightSt: 99 },
    { kind: "item", stones: 40, weightSt: 3 },
    { kind: "load", stones: 1.5 },
  ];
  assert.strictEqual(merchandiseStonesOf(rows), 16.5, "a load counts its stones, an item the weight of its stack and not its pieces");
  assert.strictEqual(merchandiseStonesOf(null), 0, "no rows, no stones");

  assert.deepStrictEqual(cityTollOn({ merchandiseSt: 12, dice: "2d4+1", perStones: 5 }), { units: 2, formula: "4d4+2", range: { minCp: 600, maxCp: 1800 } }, "12 stones over 5 are 2 units; the range is in copper");
  assert.deepStrictEqual(cityTollOn({ merchandiseSt: 2, dice: "2d4+1", perStones: 5 }), { units: 0, formula: null, range: { minCp: 0, maxCp: 0 } }, "under half a unit owes nothing");
  assert.strictEqual(cityTollOn({ merchandiseSt: 2.5, dice: "d4", perStones: 5 }).units, 0, "half a unit rounds to the even zero");
  assert.strictEqual(cityTollOn({ merchandiseSt: 7.5, dice: "d4", perStones: 5 }).units, 2, "one and a half units round to the even two");
  assert.strictEqual(cityTollOn({ merchandiseSt: 12, dice: "2d4+1", perStones: 0 }).formula, null, "stones per throw not above none owes nothing");

  const goods = [
    { category: "salt", label: "Salt", valueCp: 1001, exempt: true, kind: "load" },
    { category: "weapons", label: "Sword", valueCp: 1000, kind: "item" },
    { category: "silk", label: "Silk", valueCp: null, kind: "load" },
  ];
  const duty = dutyOn(goods, 3);
  assert.deepStrictEqual(duty.lines.map((l) => [l.category, l.pct, l.cp]), [["salt", 3, 31], ["weapons", 3, 30], ["silk", 3, 0]], "each line rounds up to a copper; an exempt good and an item are charged; an unvalued line is not");
  assert.strictEqual(duty.totalCp, 61, "the total is the lines'");
  assert.strictEqual(dutyOn(goods, 0).totalCp, 0, "a rate of none charges nothing");
  assert.strictEqual(dutyOn(goods, -2).totalCp, 0, "a rate below none charges nothing");
}

// ---- the city gate's toll and duty: the quote and its settlement ----
{
  const { MODULE_ID } = await import(new URL("../scripts/markets/constants.mjs", import.meta.url));
  const monthStart = 0;
  const STORE = {
    mercantile: {
      merchandiseTypes: { rows: [{ type: "salt", pricePerStone: 20, priceStep: 3 }, { type: "armorWeapons", pricePerStone: 0, priceStep: 0 }] },
      marketCharacteristics: { rows: [{ marketClass: 3, toll: "2cp/st", tariff: "4% precious, 2% common" }] },
    },
    cityTravel: { gateTolls: { toll: { dice: "2d4+1", perStones: 5 }, duty: { dicePercent: "1d6" } } },
  };
  let domain = null;
  let cited = true;
  globalThis.acksExtras = {
    lib: { tables: { hasDoc: (doc) => !!STORE[doc], getTable: (doc, table) => { if (!STORE[doc]?.[table]) throw new Error("no such table"); return STORE[doc][table]; }, citeOf: (doc, table) => (cited ? `${doc}/${table}` : null) } },
    domains: { domainOf: () => domain },
  };
  globalThis.game = {
    i18n: { localize: (key) => `«${key}»`, format: (key, data = {}) => `${key}|${Object.entries(data).map(([k, v]) => `${k}=${v}`).join(",")}` },
    settings: { get: (_m, key) => (key === "marketsRandomTariff" ? false : key === "marketParties" ? [] : null) },
    users: { get: () => null },
    user: { isGM: true },
    actors: [],
    items: [],
    time: { worldTime: 0 },
  };
  globalThis.Hooks = { on() {}, once() {}, callAll() {} };
  let next = 0;
  const rigged = {};
  const thrown = [];
  globalThis.Roll = class {
    constructor(formula) { this.formula = formula; }
    async evaluate() { thrown.push(this.formula); this.total = rigged[this.formula] ?? next; return this; }
  };
  const plain = (data) => ({ ...data, toObject() { return this; } });
  const sacks = plain({ _id: "sacks", id: "sacks", type: "item", name: "Sacks", flags: { [MODULE_ID]: { markets: { merchandise: true, category: "salt" } } }, system: { quantity: 12, cost: 20, weight6: 0 } });
  const blade = plain({ _id: "blade", id: "blade", type: "weapon", name: "Blade", system: { cost: 10, weight6: 18 } });
  const trader = { uuid: "Actor.trader", id: "trader", name: "Trader", items: [sacks, blade], testUserPermission: () => true };
  const place = (gateToll, prices = [{ category: "salt", monthStartTime: monthStart, priceCp: 2500 }]) => ({
    system: { marketClass: 3, market: { goods: { gateToll, merchPrices: prices, demand: [], demandOverrides: [], demandDerived: [] } } },
  });
  const gate = await import(new URL("../scripts/markets/engine/gate.mjs", import.meta.url));
  const withBlade = { forSale: ["Actor.trader|blade"] };

  assert.strictEqual(gate.gateTollOf(place("city")), "city", "a market set to the city's toll charges it");
  assert.strictEqual(gate.gateTollOf(place(null)), "class", "a market that names none defers to the class's");
  assert.strictEqual(gate.gateTollOf(place("class")), "class", "the class's, named");
  assert.strictEqual(gate.gateTollOf({ system: {} }), "class", "a place with no goods is the class's");

  const printedTolls = await import(new URL("../scripts/markets/engine/printed.mjs", import.meta.url));
  assert.deepStrictEqual(printedTolls.cityGateTolls(), { toll: { dice: "2d4+1", perStones: 5 }, duty: { dicePercent: "1d6" }, cite: "cityTravel/gateTolls" }, "the accessor reads the toll, the duty and the page");

  // The city's way: 12 stones of salt and a blade of 3 stone are 15 stones, 3 whole units.
  const q = gate.entryQuote(place("city"), trader, withBlade);
  assert.strictEqual(q.error, undefined, "the quote reads");
  assert.strictEqual(q.gateToll, "city", "the quote says whose way it is");
  assert.deepStrictEqual(q.toll, { dice: "2d4+1", perStones: 5, merchandiseSt: 15, units: 3, formula: "6d4+3", range: { minCp: 900, maxCp: 2700 } }, "the toll counts the load's stones and the item's weight, not its pieces");
  assert.strictEqual(q.tollCp, null, "the toll is thrown at the gate, so it is not yet a figure");
  assert.deepStrictEqual([q.rates, q.dice, q.tariff, q.range], [null, null, null, null], "the class's tariff does not apply");
  assert.strictEqual(q.duty.dice, "1d6", "the duty's dice are the imported ones");
  assert.deepStrictEqual(q.duty.pctRange, { min: 1, max: 6 }, "its percent runs the dice's ends");
  assert.deepStrictEqual(q.duty.unpriced, [], "every good has a price");
  assert.deepStrictEqual(q.duty.lines.map((l) => [l.kind, l.category, l.valueCp]), [["load", "salt", 30000], ["item", "armorWeapons", 1000]], "a load is valued at this month's market price, an item at the market's buy price");
  assert.deepStrictEqual(q.duty.range, { minCp: 300 + 10, maxCp: 1800 + 60 }, "the duty's range is each line's, rounded up, at the percent's ends");
  assert.strictEqual(q.stay.cpPerDay, 0, "the stay is figured as ever");

  // A price from another month is no price.
  const stale = gate.entryQuote(place("city", [{ category: "salt", monthStartTime: 99, priceCp: 2500 }]), trader, withBlade);
  assert.deepStrictEqual(stale.duty.unpriced, ["salt"], "a category with no price this month is named");
  assert.strictEqual(stale.duty.range, null, "and the range is unknown while any good is unpriced");
  assert.strictEqual(stale.toll.units, 3, "the toll does not depend on prices");
  assert.strictEqual(gate.entryQuote(place("city", []), trader, { prices: [{ category: "salt", monthStartTime: monthStart, priceCp: 100 }] }).duty.lines[0].valueCp, 1200, "the prices option stands in for the location's own");

  // Smuggled goods are in neither base.
  const hidden = gate.entryQuote(place("city"), trader, { smuggled: ["Actor.trader|blade"] });
  assert.strictEqual(hidden.toll.merchandiseSt, 12, "a smuggled item adds nothing to the toll's base");
  assert.deepStrictEqual(hidden.duty.lines.map((l) => l.category), ["salt"], "nor to the duty's");
  assert.strictEqual(hidden.smuggled.length, 1, "it is carried as smuggled");
  const lone = gate.entryQuote(place("city"), trader, { smuggled: ["Actor.trader|sacks"] });
  assert.strictEqual(lone.toll.merchandiseSt, 0, "a smuggled load adds nothing either");
  assert.deepStrictEqual([lone.toll.units, lone.tollCp, lone.toll.formula], [0, 0, null], "no unit owed is a toll of nothing, not an unthrown one");

  // Waivers.
  const sneaked = gate.entryQuote(place("city"), trader, { ...withBlade, sneak: true });
  assert.deepStrictEqual([sneaked.tollCp, sneaked.toll, sneaked.duty, sneaked.gateToll], [0, null, null, "city"], "sneaking in pays neither");
  domain = { uuid: "Actor.domain", name: "Domain", system: { rulerUuid: "Actor.trader" } };
  const ruled = gate.entryQuote(place("city"), trader, withBlade);
  assert.deepStrictEqual([ruled.tollCp, ruled.toll, ruled.duty], [0, null, null], "the Ruler's Privilege waives both");
  assert.deepStrictEqual(ruled.privilege, { uuid: "Actor.domain", name: "Domain" }, "and names whose it is");
  assert.deepStrictEqual(await gate.settleToll(ruled), { tollCp: 0, roll: null }, "a waived toll throws nothing");
  assert.strictEqual((await gate.settleTariff(ruled)).totalCp, 0, "a waived duty charges nothing");
  domain = null;

  // A table the page did not give.
  delete STORE.cityTravel;
  assert.deepStrictEqual(gate.entryQuote(place("city"), trader, withBlade), { error: "printedMissing", table: "«ACKS-MARKETS.ventures.table.gateTolls»" }, "without the imported tolls the gate refuses and names them");
  assert.strictEqual(gate.entryQuote(place("class"), trader, withBlade).error, undefined, "a class market does not need them");
  STORE.cityTravel = { gateTolls: { toll: { dice: "lots", perStones: 5 } } };
  assert.strictEqual(gate.entryQuote(place("city"), trader).error, "printedMissing", "toll dice that do not read refuse");
  STORE.cityTravel = { gateTolls: { toll: { dice: "d4", perStones: 0 } } };
  assert.strictEqual(gate.entryQuote(place("city"), trader).error, "printedMissing", "stones per throw not above none refuse");
  STORE.cityTravel = { gateTolls: { toll: { dice: "d4", perStones: 5 }, duty: { dicePercent: "lots" } } };
  assert.strictEqual(gate.entryQuote(place("city"), trader).error, "printedMissing", "a duty that does not read refuses");
  STORE.cityTravel = { gateTolls: { toll: { dice: "2d4+1", perStones: 5 } } };
  const bare = gate.entryQuote(place("city"), trader, withBlade);
  assert.strictEqual(bare.duty, null, "a table with no duty charges none");
  assert.strictEqual(printedTolls.cityGateTolls().duty, null, "the accessor reports no duty as none");
  assert.deepStrictEqual(await gate.settleTariff(bare), { totalCp: 0, lines: [], rates: { precious: 0, common: 0 }, rolls: [] }, "and throws nothing for it");
  assert.strictEqual(thrown.length, 0, "no throw has been made yet");
  STORE.cityTravel = { gateTolls: { toll: { dice: "2d4+1", perStones: 5 }, duty: { dicePercent: "1d6" } } };

  // The class's way is as it was.
  const rr = gate.entryQuote(place(null), trader, withBlade);
  assert.strictEqual(rr.gateToll, "class", "a market with no switch is the class's");
  assert.strictEqual(rr.tollCp, 0, "the class's toll is on capacity, and none was declared");
  assert.deepStrictEqual(rr.tariff.lines.map((l) => l.category), ["salt", "armorWeapons"], "its tariff assesses the same goods");
  assert.deepStrictEqual([rr.toll, rr.duty], [null, null], "and carries no city charge");
  assert.deepStrictEqual(rr.rates, { precious: 4, common: 2 }, "its tariff rates are the printed ones");
  const rrOther = gate.entryQuote(place("class"), trader, { otherSt: 3 });
  assert.strictEqual(rrOther.tollCp, 6, "the class toll on 3 stones");
  assert.deepStrictEqual(await gate.settleToll(rrOther), { tollCp: 6, roll: null }, "the class's toll is not thrown");
  assert.deepStrictEqual((await gate.settleTariff(rrOther)).rolls, [], "nor its tariff");

  // Settlement: one throw each, in gp for the toll and a percent for the duty.
  next = 9;
  assert.deepStrictEqual(await gate.settleToll(q), { tollCp: 900, roll: { formula: "6d4+3", total: 9 } }, "the toll is one throw of the scaled dice, in gp");
  assert.deepStrictEqual(thrown, ["6d4+3"], "thrown once");
  thrown.length = 0;
  next = 4;
  const settled = await gate.settleTariff(q);
  assert.deepStrictEqual(thrown, ["1d6"], "the duty is thrown once, as one percent");
  assert.deepStrictEqual(settled.rolls, [{ tier: "duty", formula: "1d6", total: 4 }], "recorded");
  assert.deepStrictEqual(settled.rates, { precious: 4, common: 4 }, "the same percent under both tiers");
  assert.strictEqual(settled.totalCp, 1200 + 40, "4% of the load and the item, each rounded up");
  assert.deepStrictEqual(settled.lines.map((l) => l.cp), [1200, 40], "per line");
  thrown.length = 0;
  const free = { ...q, toll: { ...q.toll, units: 0, formula: null } };
  assert.deepStrictEqual(await gate.settleToll(free), { tollCp: 0, roll: null }, "no unit, no throw");
  assert.deepStrictEqual(thrown, [], "nothing thrown");
  assert.strictEqual((await gate.settleTariff({ ...q, duty: { ...q.duty, lines: [] } })).rolls.length, 0, "a duty with no goods to assess is not thrown");

  // ---- the entry: one payment of the thrown toll and duty, the Enter dialog's figures, the Judge's switch ----
  STORE.mercantile.impactProse = { impactCap: 7, familyScaledClass: 2, familiesPerImpact: 3 };
  STORE.mercantile.priceShiftProse = { largeClassEdge: 1, largeClassShift: 2, smallClassEdge: 6, smallClassShift: 2, sowingShift: 1, harvestShift: 1 };
  globalThis.foundry = {
    utils: {
      deepClone: (x) => structuredClone(x),
      randomID: () => "rid",
      escapeHTML: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;"),
    },
    applications: { api: { ApplicationV2: class {}, DialogV2: class {}, HandlebarsApplicationMixin: (B) => B }, sheets: { ItemSheetV2: class {}, ActorSheetV2: class {} } },
  };
  game.users = { get: () => null, filter: () => [] };
  globalThis.ChatMessage = { create: async () => ({}), getSpeaker: () => ({}) };
  const spends = [];
  let purse = true;
  const ns = (await import(new URL("../scripts/namespace.mjs", import.meta.url))).acksExtras;
  const savedLib = ns.lib;
  ns.lib = { ...(ns.lib ?? {}), money: { transferCoin: async (o) => { spends.push({ gp: o.gp, reason: o.reason }); return { ok: purse }; } } };
  globalThis.fromUuid = async (uuid) => (uuid === trader.uuid ? trader : null);
  globalThis.fromUuidSync = (uuid) => (uuid === trader.uuid ? trader : null);
  const ventures = await import(new URL("../scripts/markets/engine/ventures.mjs", import.meta.url));
  const tab = await import(new URL("../scripts/markets/apps/trade-tab.mjs", import.meta.url));

  const market = (gateToll, prices) => {
    const location = { uuid: "Actor.market", name: "Market", updates: [], ...place(gateToll, prices) };
    Object.assign(location.system.market.goods, { actions: [], ventures: [], marketLog: [], solicitations: [] });
    location.update = async function (data) { this.updates.push(data); };
    return location;
  };
  const enter = (location, extra = {}) => ventures.postVentureAction(location, { kind: "enter", actorUuid: trader.uuid, forSale: ["Actor.trader|blade"], ...extra });
  const reset = () => { spends.length = 0; thrown.length = 0; for (const k of Object.keys(rigged)) delete rigged[k]; purse = true; };

  // A city entry with the month's salt price not yet rolled: rolled now, written with the entry, the duty on it.
  reset();
  Object.assign(rigged, { "6d4+3": 9, "1d6": 4, "4d4": 12 });
  const fresh = market("city", []);
  assert.deepStrictEqual(await enter(fresh), { ok: true, resolveTime: 86400 }, "a city entry is posted");
  assert.deepStrictEqual(thrown, ["4d4", "6d4+3", "1d6"], "the missing price is rolled, then the toll and the duty are thrown once each");
  assert.strictEqual(spends.length, 1, "one payment for toll and duty");
  assert.strictEqual(spends[0].gp, (900 + Math.ceil(12 * 2600 * 0.04) + 40) / 100, "toll 9gp, duty 4% of 12 st at the rolled price of 26gp and of the blade's 10gp");
  assert.match(spends[0].reason, /^«ACKS-MARKETS\.ventures\.gateToll\.reason» \(toll 6d4\+3 → 9gp; duty 1d6 → 4%\)$/, "the spend reason names both throws");
  const wrote = fresh.updates[0];
  assert.deepStrictEqual(wrote["system.market.goods.merchPrices"].map((p) => [p.category, p.monthStartTime, p.priceCp]), [["salt", monthStart, 2600]], "the rolled price is written with the entry");
  const action = wrote["system.market.goods.actions"][0];
  assert.strictEqual(action.gateToll, "city", "the action keeps which toll the gate charged, for the row it becomes");
  assert.match(action.detail, /toll 9gp \(6d4\+3 → 9gp\); duty 12\.88gp \(1d6 → 4%\)/, "the posted detail names the toll's throw and the duty's");
  assert.deepStrictEqual([action.tollCp, action.tariffCp], [900, 1288], "the action keeps what each came to, the duty in the tariff's field");
  assert.match(wrote["system.market.marketLog"][0].note, /\(21\.88gp: toll 9gp, duty 12\.88gp \(toll 6d4\+3 → 9gp; duty 1d6 → 4%\) paid\)/, "the ledger note names both throws");
  assert.strictEqual(wrote["system.market.marketLog"][0].gp, -21.88, "and the one payment");

  // A ledger row names its resolution in a field of its own, never in the note a reader sees.
  reset();
  const stamped = market("city", []);
  Object.assign(rigged, { "6d4+3": 9, "1d6": 4, "4d4": 12 });
  await enter(stamped, { resolutionId: "Res12345" });
  const stampedRow = stamped.updates[0]["system.market.marketLog"][0];
  assert.strictEqual(stampedRow.ref, "Res12345", "the row carries the resolution in its ref");
  assert.ok(!/Res12345|\[/.test(stampedRow.note), "and the note shows no document id in brackets");
  // A repeated resolution is refused on the ref; the note's text is never read for one.
  const seen = market("city", []);
  seen.system.market.marketLog = [{ time: 1, type: "ventureTrade", note: "bought 2 st salt", actorUuid: trader.uuid, gp: -3, ref: "Dup00001" }];
  assert.deepStrictEqual(await ventures.tradeMerchandise(seen, { actorUuid: trader.uuid, category: "salt", stones: 2, direction: "buy", resolutionId: "Dup00001" }), { error: "duplicate" }, "a venture trade whose ref is already in the ledger is refused");
  const unseen = market("city", []);
  unseen.system.market.marketLog = [{ time: 1, type: "ventureTrade", note: "bought 2 st salt [Dup00001]", actorUuid: trader.uuid, gp: -3 }];
  assert.notDeepStrictEqual(await ventures.tradeMerchandise(unseen, { actorUuid: trader.uuid, category: "salt", stones: 2, direction: "buy", resolutionId: "Dup00001" }), { error: "duplicate" }, "a note's text is not read for a resolution");
  const tradeEngine = await import(new URL("../scripts/markets/engine/trade.mjs", import.meta.url));
  assert.deepStrictEqual(await tradeEngine.purchase(seen, { buyerUuid: trader.uuid, itemName: "Rope", qty: 1, resolutionId: "Dup00001" }), { error: "duplicate" }, "a purchase whose ref is already in the ledger is refused");

  // A price already rolled this month is not rolled again, and nothing is written for it.
  reset();
  Object.assign(rigged, { "6d4+3": 5, "1d6": 2 });
  const priced = market("city");
  await enter(priced);
  assert.deepStrictEqual(thrown, ["6d4+3", "1d6"], "no price roll");
  assert.strictEqual(spends[0].gp, (500 + Math.ceil(12 * 2500 * 0.02) + 20) / 100, "the duty is on the month's price as it stands");
  assert.strictEqual("system.market.goods.merchPrices" in priced.updates[0], false, "no price to write");

  // The class's way is as it was: the toll on capacity, the tariff's printed rates, nothing thrown.
  reset();
  const classic = market(null);
  await enter(classic, { cargoSt: 3 });
  assert.deepStrictEqual(thrown, [], "nothing is thrown");
  assert.strictEqual(spends[0].gp, (6 + Math.ceil(12 * 2000 * 0.02) + Math.ceil(1000 * 0.02)) / 100, "toll 2cp a stone on 3 st, then the tariff at the class's printed common rate on the goods' base prices");
  assert.strictEqual(spends[0].reason, "«ACKS-MARKETS.ventures.tollTariffReason»", "the class's reason");
  assert.strictEqual(classic.updates[0]["system.market.goods.actions"][0].gateToll, "class", "a class-toll entry says so");
  assert.match(classic.updates[0]["system.market.goods.actions"][0].detail, /toll 0\.06gp; tariff /, "its detail says tariff, with no throw");
  assert.strictEqual("system.market.goods.merchPrices" in classic.updates[0], false, "and writes no price");

  // The waivers pay nothing and throw nothing.
  reset();
  domain = { uuid: "Actor.domain", name: "Domain", system: { rulerUuid: "Actor.trader" } };
  const waived = market("city");
  await enter(waived);
  assert.deepStrictEqual([spends.length, thrown.length], [0, 0], "the Ruler's Privilege pays and throws nothing");
  domain = null;
  const slipped = market("city");
  await enter(slipped, { sneak: true });
  assert.deepStrictEqual([spends.length, thrown.length], [0, 0], "sneaking in pays and throws nothing");

  // A purse that falls short pays none, and the entry is not posted.
  reset();
  purse = false;
  Object.assign(rigged, { "6d4+3": 9, "1d6": 4, "4d4": 12 });
  const broke = market("city", []);
  assert.deepStrictEqual(await enter(broke), { error: "insufficientGold" }, "refused");
  assert.strictEqual(broke.updates.length, 0, "nothing is written, the rolled price included");

  // The Judge's switch writes the name of the toll now in force's other.
  const actions = tab.TRADE_TAB_ACTIONS;
  const sheet = (location) => ({ actor: location, rendered: 0, render() { this.rendered++; } });
  const judge = market(null);
  const judgeSheet = { ...sheet(judge), updates: [] };
  judge.update = async function (data) { this.updates.push(data); Object.assign(this.system.market.goods, { gateToll: data["system.market.goods.gateToll"] }); };
  await actions.toggleGateToll.call(judgeSheet);
  assert.deepStrictEqual(judge.updates, [{ "system.market.goods.gateToll": "city" }], "a market with no switch goes to the city's");
  await actions.toggleGateToll.call(judgeSheet);
  assert.deepStrictEqual(judge.updates[1], { "system.market.goods.gateToll": "class" }, "and back to the class's, written by name");
  game.user.isGM = false;
  await actions.toggleGateToll.call(judgeSheet);
  assert.strictEqual(judge.updates.length, 2, "a player cannot switch it");
  game.user.isGM = true;

  // The Enter dialog's figures and the tooltips that give their parts.
  const html = tab.gateQuoteHtml(market("city"), trader, withBlade);
  const tips = [...html.matchAll(/data-tooltip-text="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(html.includes("ventures.quote.cityToll|min=9,max=27"), "the toll shows as the gp it can come to");
  assert.ok(html.includes("ventures.quote.cityDuty|min=1,max=6,minGp=3.1,maxGp=18.6"), "the duty shows its percent span and the gp it comes to");
  assert.deepStrictEqual(tips.slice(0, 2), [
    "ACKS-MARKETS.ventures.quote.cityTollTip|units=3,dice=2d4+1,stones=15,per=5 (cityTravel/gateTolls)",
    "ACKS-MARKETS.ventures.quote.cityDutyTip|dice=1d6,min=1,max=6 (cityTravel/gateTolls)",
  ], "the toll's and the duty's tooltips name their parts with the quote's numbers and the page");
  assert.deepStrictEqual(tips.slice(2), [
    "ACKS-MARKETS.ventures.quote.cityLineLoadTip|stones=12,price=25",
    "ACKS-MARKETS.ventures.quote.cityLineItemTip|stones=1,price=10",
  ], "each good's value says where its price came from");
  assert.ok(!/title=/.test(html), "no title attribute");
  assert.ok(!/ventures\.quote\.cityDutyOpen/.test(html), "every good is priced, so the duty's gp are shown");
  cited = false;
  assert.ok(!/\(cityTravel/.test(tab.gateQuoteHtml(market("city"), trader, withBlade)), "with no page recorded the tooltip carries none and no empty brackets");
  assert.ok(!/\(\)/.test(tab.gateQuoteHtml(market("city"), trader, withBlade)), "no empty brackets");
  cited = true;
  const open = tab.gateQuoteHtml(market("city", []), trader, withBlade);
  assert.ok(open.includes("ventures.quote.cityDutyOpen|min=1,max=6"), "a good with no price this month leaves the duty's gp out");
  assert.ok(!/minGp/.test(open), "no gp figure in its place");
  assert.ok(tab.gateQuoteHtml(market("city"), trader, { smuggled: ["Actor.trader|sacks"] }).includes("ventures.quote.cityTollNone"), "no unit of stones owed reads as no toll");
  assert.ok(tab.gateQuoteHtml(market(null), trader, withBlade).includes("ventures.quote.toll|"), "a class market's dialog is the class's");
  assert.ok(!/cityToll/.test(tab.gateQuoteHtml(market(null), trader, withBlade)), "and shows nothing of the city's");

  // ---- one market's venture lists: one writer, writing in order ----
  const writes = await import(new URL("../scripts/markets/engine/market-writes.mjs", import.meta.url));
  // A document that takes a write after a lag, as a socket round trip does: the data lands only when the update resolves.
  const lagging = (location, lagMs = 5) => {
    location.update = async function (data) {
      await new Promise((resolve) => setTimeout(resolve, lagMs));
      for (const [path, value] of Object.entries(data)) {
        const keys = path.split(".");
        const last = keys.pop();
        keys.reduce((o, k) => o[k], this)[last] = structuredClone(value);
      }
      this.updates.push(data);
    };
    return location;
  };
  const queued = { id: "Pre00001", kind: "solicit", partyId: "party", actorUuid: trader.uuid, category: "salt", status: "pending", postedTime: 0, resolveTime: 1e9 };

  // Two writes issued back to back on one market both land: the second reads the lists the first saved.
  reset();
  const busy = lagging(market(null));
  busy.system.market.goods.actions = [structuredClone(queued)];
  const [withdrawn, entered] = await Promise.all([
    ventures.cancelVentureAction(busy, { actionId: "Pre00001" }),
    enter(busy, { cargoSt: 3, resolutionId: "New00001" }),
  ]);
  assert.deepStrictEqual([withdrawn, entered.ok], [{ ok: true }, true], "both writes are accepted");
  assert.deepStrictEqual(busy.system.market.goods.actions.map((a) => [a.id, a.status]), [["Pre00001", "cancelled"], ["New00001", "pending"]], "the withdrawal and the entry both stand: neither wrote the other's row back");
  assert.deepStrictEqual(busy.system.market.marketLog.map((l) => l.ref), ["Pre00001", "New00001"], "and so do both ledger rows, in the order the writes ran");

  // A write that throws does not stop the one behind it, and the one behind it still lands.
  reset();
  const flaky = lagging(market(null));
  const landed = flaky.update;
  let failing = true;
  flaky.update = async function (data) {
    if (failing) {
      failing = false;
      throw new Error("update refused");
    }
    return landed.call(this, data);
  };
  const [lost, kept] = await Promise.allSettled([enter(flaky, { cargoSt: 3, resolutionId: "Bad00001" }), ventures.postVentureAction(flaky, { kind: "enter", actorUuid: trader.uuid, cargoSt: 3, resolutionId: "Ok000001", forSale: ["Actor.trader|blade"] })]);
  assert.strictEqual(lost.status, "rejected", "the write that threw reports it to its caller");
  assert.strictEqual(kept.status, "fulfilled", "the write behind it ran");
  assert.deepStrictEqual(flaky.system.market.goods.actions.map((a) => a.id), ["Ok000001"], "and landed");

  // The chain itself: each write starts after the one before it has settled, a market's chain is its own, and a throw leaves it open.
  const order = [];
  const step = (name, ms, fail = false) => async () => {
    order.push(`${name}:start`);
    await new Promise((resolve) => setTimeout(resolve, ms));
    order.push(`${name}:end`);
    if (fail) throw new Error(name);
    return name;
  };
  const results = await Promise.allSettled([
    writes.serializeMarketWrite({ uuid: "Actor.a" }, step("one", 10, true)),
    writes.serializeMarketWrite({ uuid: "Actor.a" }, step("two", 1)),
    writes.serializeMarketWrite({ uuid: "Actor.b" }, step("other", 1)),
  ]);
  assert.deepStrictEqual(order, ["one:start", "other:start", "other:end", "one:end", "two:start", "two:end"], "one market's writes run one at a time, another market's alongside");
  assert.deepStrictEqual(results.map((r) => r.status), ["rejected", "fulfilled", "fulfilled"], "a throw rejects its own caller only");

  // While a GM is connected, a seat that owns the market relays its write; with none connected it writes here.
  const savedUser = game.user;
  const savedUsers = game.users;
  const emitted = [];
  game.socket = { emit: (channel, message) => emitted.push(message) };
  const owned = market(null);
  owned.testUserPermission = () => true;
  game.user = { id: "player", isGM: false };
  game.users = { get: () => null, filter: () => [], activeGM: { id: "judge" } };
  assert.strictEqual(await ventures.performVentureAction(owned, { kind: "enter", actorUuid: trader.uuid, cargoSt: 3 }), undefined, "the relay answers nothing without socketlib");
  assert.strictEqual(owned.updates.length, 0, "an owner's seat does not write a market a GM is connected to");
  assert.deepStrictEqual(emitted.map((m) => [m.action, m.payload.locationUuid, m.payload.requestUserId]), [["marketsVentureAction", "Actor.market", "player"]], "it asks the GM, as itself");
  game.user = { id: "second", isGM: true };
  assert.strictEqual(await ventures.performVentureLeave(owned, { actorUuid: trader.uuid }), undefined, "a GM who is not the active one does not write either");
  assert.strictEqual(owned.updates.length + emitted.length, 1, "it neither writes nor takes the player's relay path");
  game.user = { id: "player", isGM: false };
  game.users = { get: () => null, filter: () => [], activeGM: null };
  owned.system.market.goods.actions = [structuredClone(queued)];
  const here = await ventures.performVentureCancel(owned, { actionId: "Pre00001" });
  assert.deepStrictEqual(here, { ok: true }, "with no GM connected the owner writes here");
  assert.strictEqual(owned.updates.length, 1, "and the write landed");
  game.user = savedUser;
  game.users = savedUsers;
  delete game.socket;

  ns.lib = savedLib;
  delete globalThis.foundry;
  delete globalThis.fromUuid;
  delete globalThis.fromUuidSync;
  delete globalThis.ChatMessage;
  delete globalThis.acksExtras;
  delete globalThis.game;
  delete globalThis.Hooks;
  delete globalThis.Roll;
}

// ---- the merchant's Bargaining figures are the Judge's: a seat that is not given the control cannot send them ----
{
  globalThis.acksExtras = { lib: { tables: { hasDoc: () => false, getTable: () => { throw new Error("no such table"); }, citeOf: () => null } }, location: { reach: { depositReach: () => ({ can: true }) } } };
  globalThis.game = {
    i18n: { localize: (key) => key, format: (key) => key },
    settings: { get: () => null },
    users: { get: (id) => ({ judge: { id: "judge", isGM: true }, player: { id: "player", isGM: false } })[id] ?? null },
    user: { id: "judge", isGM: true },
    scenes: [],
    time: { worldTime: 0 },
  };
  globalThis.Hooks = { on() {}, once() {}, callAll() {} };
  globalThis.foundry = { utils: { deepClone: (x) => structuredClone(x), randomID: () => "rid" } };
  const rope = { id: "rope", _id: "rope", type: "item", name: "Rope", system: { cost: 1, quantity: 1 }, toObject() { return this; } };
  const seller = { uuid: "Actor.seller", id: "seller", name: "Seller", items: Object.assign([rope], { get: (id) => (id === "rope" ? rope : null) }), testUserPermission: (user) => user.id === "player" };
  globalThis.fromUuid = async (uuid) => (uuid === seller.uuid ? seller : null);
  const ns = (await import(new URL("../scripts/namespace.mjs", import.meta.url))).acksExtras;
  const savedReach = ns.location;
  ns.location = { reach: { depositReach: () => ({ can: true }) } };
  const location = { uuid: "Actor.place", documentName: "Actor", type: "acks-extras.location", name: "Place", system: { marketClass: 3, market: { goods: { demand: [], demandOverrides: [], demandDerived: [], merchPrices: [] }, marketLog: [] } }, items: [] };
  const trade = await import(new URL("../scripts/markets/engine/trade.mjs", import.meta.url));
  const sale = (requestUserId) => trade.sell(location, { sellerUuid: seller.uuid, itemId: "rope", qty: 1, merchantRanks: 3, merchantCha: -3, requestUserId });
  // With no Bargaining swing imported, a merchant who holds ranks cannot be priced: the engine stops at the printed table the figure needs.
  assert.strictEqual((await sale(null)).error, "printedMissing", "the Judge's own figure is read: the merchant's ranks need the Bargaining table");
  assert.notStrictEqual((await sale("player")).error, "printedMissing","a Player's payload cannot set the merchant's ranks: the figure is the Judge's");
  const { merchantFigures } = await import(new URL("../scripts/markets/rules/pricing.mjs", import.meta.url));
  assert.deepStrictEqual(merchantFigures({ merchantRanks: 2, merchantCha: -2 }, true), { merchantRanks: 2, merchantCha: -2 }, "the Judge's figures stand");
  assert.deepStrictEqual(merchantFigures({ merchantRanks: 2, merchantCha: -2 }, false), { merchantRanks: 0, merchantCha: null }, "any other seat's are the defaults, whatever the payload says");
  assert.deepStrictEqual(merchantFigures({}, true), { merchantRanks: 0, merchantCha: null }, "a Judge who typed none gets the defaults, and a blank Charisma adds nothing");
  assert.strictEqual(merchantFigures({ merchantRanks: 2, merchantCha: null }, true).merchantCha, null, "a Judge's blank Charisma is null");
  assert.strictEqual(merchantFigures({ merchantRanks: 2, merchantCha: "" }, true).merchantCha, null, "a Judge's empty-string Charisma is null");
  assert.strictEqual(merchantFigures({ merchantRanks: 2, merchantCha: NaN }, true).merchantCha, null, "a Judge's non-finite Charisma is null");
  assert.strictEqual(merchantFigures({ merchantRanks: 2, merchantCha: 2 }, true).merchantCha, 2, "a Judge's typed Charisma stands");
  assert.strictEqual(merchantFigures({ merchantRanks: 2, merchantCha: 0 }, true).merchantCha, 0, "a typed zero is a figure, not blank");
  assert.strictEqual(merchantFigures({ merchantRanks: 2, merchantCha: 2 }, false).merchantCha, null, "a Player's typed Charisma is not read");
  const { typedFigure } = await import(new URL("../scripts/markets/rules/pricing.mjs", import.meta.url));
  assert.deepStrictEqual(["", undefined, null, "x"].map(typedFigure), [null, null, null, null], "a blank, missing or non-numeric field submits null");
  assert.deepStrictEqual(["2", "-1", "0", 3].map(typedFigure), [2, -1, 0, 3], "a typed field submits its number, zero included");
  assert.strictEqual(merchantFigures({ merchantRanks: 3 }, true).merchantRanks, 3, "ranks are unchanged: a Judge's stand");
  assert.strictEqual(merchantFigures({ merchantRanks: 3 }, false).merchantRanks, 0, "ranks are unchanged: any other seat's are none");
  ns.location = savedReach;
  delete globalThis.fromUuid;
  delete globalThis.foundry;
  delete globalThis.acksExtras;
  delete globalThis.game;
  delete globalThis.Hooks;
}

{
  // Core's dismissal clears `managerid` and leaves `retainer.enabled` on: such a
  // character is free, so the implicit party counts them and the pickers offer them.
  const saved = { game: globalThis.game, Hooks: globalThis.Hooks };
  const character = (id, retainer) => ({ id, uuid: `Actor.${id}`, type: "character", hasPlayerOwner: true, system: { retainer } });
  const roster = [
    character("pc", { enabled: false, managerid: "" }),
    character("dismissed", { enabled: true, managerid: "" }),
    character("hired", { enabled: true, managerid: "pc" }),
  ];
  globalThis.game = { actors: roster, settings: { get: () => [] } };
  globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
  const { partyMembers, DEFAULT_PARTY_ID } = await import(new URL("../scripts/markets/engine/parties.mjs", import.meta.url));
  assert.deepStrictEqual(partyMembers(DEFAULT_PARTY_ID).map((a) => a.id), ["pc", "dismissed"], "a dismissed character is a buyer candidate, a hired one is not");
  globalThis.game = saved.game;
  if (saved.game === undefined) delete globalThis.game;
  if (saved.Hooks === undefined) delete globalThis.Hooks;

  // The pickers and the party configuration ask the same question, through lib's one reader.
  const { readFileSync } = await import("node:fs");
  for (const file of ["apps/commission-dialog.mjs", "apps/purchase-dialog.mjs", "apps/party-config.mjs", "apps/trade-tab.mjs", "engine/parties.mjs"]) {
    const source = readFileSync(new URL(`../scripts/markets/${file}`, import.meta.url), "utf8");
    assert.ok(!/retainer\?\.enabled/.test(source), `${file} reads who is in service through inService, not the retainer block's enabled flag`);
    assert.ok(/\binService\(/.test(source), `${file} calls inService`);
  }
}

console.log("test-markets: OK (availability, caps, pricing, magic pricing, imports, commissions, arbitrage, result bands, venture queue, ledger, item flags, identification, printed reader, load draws, moorage and stabling, shop sources, city gate toll and duty, the city entry's payment, the Enter dialog's figures, the Judge's switch and the merchant's figures)");
