// @ts-check
/** The markets guide walked as written: a market made from the sidebar, then its settings, its shop, its coin, its goods and a trader's tab. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, actorRows, coin, drawRoad, indexRows, label, openSheet, putSetting, stored, storedSetting, tab, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */
/** @typedef {{ uuid: string, name: string, pack: string | null, at: Record<string, unknown> }} Row */

/** @type {(ledger: Seats["ledger"], name: string) => Promise<{ uuid: string }>} A character for a market's **Acting as** to offer. */
const person = (ledger, name) => ledger.create("Actor", { name, type: "character" });

/** @type {(judge: Seats["judge"], ledger: Seats["ledger"]) => Promise<string>} A place made a market as the location guide says, its window left open. It needs a character in the world. */
async function market(judge, ledger) {
  const { uuid } = await ledger.create("Actor", { name: "Ford market", type: "acks-extras.location" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "location", "add-a-market");
  return uuid;
}

/** @type {(ledger: Seats["ledger"]) => Promise<{ marcus: string, gold: string }>} Marcus with coin on him, and a second character so that a picker of characters has a choice to make. */
async function trader(ledger) {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character", items: [] });
  const { uuid: gold } = await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 100, coppervalue: 100 } }, { parent: uuid });
  await person(ledger, "Oswin");
  return { marcus: uuid, gold };
}

test("Make a market", { annotation: { type: "replaces", description: "guide:markets#make-a-market" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} What the sidebar's directory holds of this type. */
  const held = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.location", ["system.market.marketClassOverride"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  await person(ledger, "Marcus");
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "markets", "make-a-market");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.market.marketClassOverride": 4 }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Choose the shop sources", { annotation: { type: "replaces", description: "guide:markets#choose-the-shop-sources" } }, async ({ judge }) => {
  const was = await putSetting(judge, "acks-extras", "marketsCatalogExcluded", []);
  try {
    await walkGuide(judge, "markets", "choose-the-shop-sources");
    await storedSetting(judge, "acks-extras", "marketsCatalogExcluded").toContain("world");
  } finally {
    await putSetting(judge, "acks-extras", "marketsCatalogExcluded", was);
  }
});

test("Split the table into market parties", { annotation: { type: "replaces", description: "guide:markets#split-the-table-into-market-parties" } }, async ({ judge }) => {
  await walkGuide(judge, "markets", "split-the-table-into-market-parties");
  await expect(judge.locator('[data-action="removeParty"]').last()).toBeVisible();
});

test("Act as a character, change coin, leave coin", { annotation: { type: "replaces", description: "guide:markets#acting-as, #changing-coin, #leave-coin-at-a-market" } }, async ({ judge, ledger }) => {
  const { marcus, gold } = await trader(ledger);
  const uuid = await market(judge, ledger);
  await walkGuide(judge, "markets", "acting-as");
  await walkGuide(judge, "markets", "changing-coin");
  await stored(judge, gold, "system.quantity").toBe(99);
  await openSheet(judge, uuid);
  const had = await coin(judge, marcus);
  await walkGuide(judge, "markets", "leave-coin-at-a-market");
  await expect.poll(() => coin(judge, marcus)).toBeLessThan(had);
  await expect.poll(() => coin(judge, uuid)).toBeGreaterThan(0);
  // A place that is deleted hands its goods back, so the coin is on Marcus again before Marcus goes too.
  expect((await ledger.sweepTracked({ only: [uuid] })).failed).toEqual([]);
  await expect.poll(() => coin(judge, marcus)).toBe(had);
});

test("Find something in the shop", { annotation: { type: "replaces", description: "guide:markets#find-something-in-the-shop" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Tarn lantern", type: "item", system: { cost: 3 } });
  await person(ledger, "Marcus");
  await market(judge, ledger);
  await walkGuide(judge, "markets", "find-something-in-the-shop");
  await expect(judge.locator("[data-shop-search]")).toHaveValue("Tarn");
});

test("Make a good and set its demand", { annotation: { type: "replaces", description: "guide:markets#make-a-good-of-your-own, #set-a-goods-demand, #the-clock" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The goods of this name in the Items directory. */
  const salts = async () => {
    /** @type {unknown} */
    const rows = await indexRows(judge, "acks-extras.merchandise");
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null && r.name === "Tarn salt");
  };
  const before = new Set((await salts()).map((r) => r.uuid));
  const made = async () => (await salts()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "markets", "make-a-good-of-your-own");
    await expect.poll(async () => (await made()).length).toBe(1);
    await person(ledger, "Marcus");
    const uuid = await market(judge, ledger);
    await walkGuide(judge, "markets", "set-a-goods-demand");
    await expect(judge.getByRole("spinbutton", { name: label("ACKS-MARKETS.ventures.desk.setDemandGood", { label: "Tarn salt" }) })).toHaveValue("2");
    await openSheet(judge, uuid);
    await walkGuide(judge, "markets", "the-clock");
    await stored(judge, uuid, "system.market.marketClassOverride").toBe(4);
    // The month gone by fills the market's hiring pool some seconds after the clock has moved.
    await stored(judge, uuid, "system.market.candidates.length").toBeGreaterThan(0);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});

test("Show a character's Trade tab", { annotation: { type: "replaces", description: "guide:markets#show-a-characters-trade-tab" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "markets", "show-a-characters-trade-tab");
  await expect(judge.locator('[data-action="tab"][data-tab="trade"]')).toBeVisible();
});

test("Read a partial report", { annotation: { type: "replaces", description: "guide:markets#read-a-partial-report" } }, async ({ judge, ledger }) => {
  const { marcus } = await trader(ledger);
  const beliefs = [{ category: "reedBaskets", dm: 1, label: "Reed baskets" }, { category: "eelJars", dm: -2, label: "Eel jars" }, { category: "marshSalt", dm: null, label: "Marsh salt" }];
  const report = await ledger.create("Item", { name: "Ford market, assessed", type: "acks-extras.marketReport", system: { marketName: "Ford market", assessorUuid: marcus, outcome: "partial", beliefs } }, { parent: marcus });
  await openSheet(judge, report.uuid);
  await walkGuide(judge, "markets", "read-a-partial-report");
  await stored(judge, report.uuid, "system.beliefs.2.dm").toBe(null);
});

test("Announce a trip", { annotation: { type: "replaces", description: "guide:markets#announce-a-trip" } }, async ({ judge, ledger }) => {
  const place = (/** @type {string} */ name) => ledger.create("Actor", { name, type: "acks-extras.location", system: { market: { marketClassOverride: 4 } } });
  const [ford, harbor] = [await place("Old ford"), await place("Old harbor")];
  const { marcus } = await trader(ledger);
  const scene = await ledger.create("Scene", { name: "Old road", width: 1200, height: 800, padding: 0, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  await ledger.create("Token", { name: "Old ford", actorId: ford.id, actorLink: true, x: 300, y: 300 }, { parent: scene.uuid });
  await ledger.create("Token", { name: "Old harbor", actorId: harbor.id, actorLink: true, x: 700, y: 300 }, { parent: scene.uuid });
  await ledger.create("Token", { name: "Marcus", actorId: marcus.split(".").at(-1), actorLink: true, x: 300, y: 300 }, { parent: scene.uuid });
  const sheet = await openSheet(judge, ford.uuid);
  await tab(sheet, "ventures");
  await walkGuide(judge, "markets", "announce-a-trip");
  await stored(judge, ford.uuid, "system.market.goods.trips.0.miles.road").toBe(24);
  await stored(judge, ford.uuid, "system.market.goods.trips.0.flags.0").toBe("easyWays");
});

test("Draw a trade route", { annotation: { type: "replaces", description: "guide:markets#draw-a-trade-route" } }, async ({ judge, ledger }) => {
  const place = (/** @type {string} */ name) => ledger.create("Actor", { name, type: "acks-extras.location", system: { market: { marketClassOverride: 4 } } });
  const [ford, harbor] = [await place("Old ford"), await place("Old harbor")];
  const scene = await ledger.create("Scene", { name: "Old road", width: 1200, height: 800, padding: 0, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  const parent = { parent: scene.uuid };
  for (const [{ id }, x] of /** @type {[{ id: string }, number][]} */ ([[ford, 300], [harbor, 700]])) await ledger.create("Token", { actorId: id, actorLink: true, x, y: 300 }, parent);
  // Up and over: longer than the straight line of 24 miles.
  await drawRoad(judge, ledger, scene.uuid, [[350, 350], [550, 200], [750, 350]]);
  await openSheet(judge, ford.uuid);
  await walkGuide(judge, "markets", "draw-a-trade-route");
  await stored(judge, ford.uuid, "system.market.goods.tradeRoutes.0.marketUuid").toBe(harbor.uuid);
  await stored(judge, ford.uuid, "system.market.goods.tradeRoutes.0.miles").toBe(30);
});
