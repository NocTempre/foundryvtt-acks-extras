// @ts-check
/**
 * What a reader of the book alone expects of the trade route tools where they
 * are likeliest to break: how much a trader's own assessment tells a player, a
 * false report, two steady routes over the same two markets, two covenants on
 * one road, and how far down a realm a charter reaches. No printed figure is
 * stated: one the page gives is read off the Judge's window first.
 */
// owner-asked: "the must pass list includes antagonistic tests"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, key: string) => Promise<string>} goodRef
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(key: string, data?: object) => string} label
 * @property {(within: Locator) => Promise<unknown>} pressTitle
 * @property {(text: string) => string | RegExp} pagedText
 */

const { expect, trading, play, fillSocket } = fixtures;
const { says, pane, figure, type, town, traveller, steadyData, routeByHand, steadyEnds, traderWindow, demandAt, demandShown, goodsAt } = trading;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, openSheet, tab, shut, stored, playerIds, goodRef, advanceMonths, dialog, label, pressTitle, pagedText } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const GOODS = "system.market.goods";
const GOOD = "pottery";
const DOMAIN = "acks-extras.domain";
const OWNER = 3;
/** The way between, shorter than any market's range. */
const NEAR = 5;
const COIN = { name: "Gold", type: "money", system: { quantity: 5000, coppervalue: 100 } };

/** @type {(key: string, data?: object) => string} */
const D = (key, data) => label(`ACKS-DOMAINS.${key}`, data);
/** @type {(page: Page, uuid: string) => Promise<void>} Read a route's demand at one of its two markets. */
async function readAt(page, uuid) {
  const side = pane(page, "demand").locator(`[data-action="readAt"][data-uuid="${uuid}"]`);
  await side.click();
  await expect(side).toHaveAttribute("aria-pressed", "true");
}

/**
 * Two markets joined by a route, and a player's trader who has been to both.
 * @param {Seats} seats
 */
async function road({ judge, ledger }) {
  const { player: seat } = await playerIds(judge);
  const ford = await ledger.create("Actor", town("Old ford", 3, { [GOOD]: 3 }));
  const harbor = await ledger.create("Actor", town("Old harbor", 4, { [GOOD]: -2 }));
  const marcus = await ledger.create("Actor", traveller("Marcus", [ford.uuid, harbor.uuid], { ownership: { default: 0, [seat]: OWNER } }));
  await ledger.create("Item", COIN, { parent: marcus.uuid });
  // A trader deals only where they stand: a map of each market, Marcus on both.
  for (const market of [ford, harbor]) await trading.mapOf(ledger, [market, marcus], 0);
  await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, miles: NEAR });
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
  // The one good the Judge's page has a figure for: its name, and where it stands.
  await readAt(judge, harbor.uuid);
  const [good = "", , , , now = ""] = (await demandShown(judge)).find(([, , own]) => own === "-2") ?? [];
  expect(now, "the route moves the harbor").not.toBe("");
  return { ford, harbor, marcus, good, now };
}

/** @type {(page: Page, good: string) => Promise<string[]>} a good's row as the open window shows it: there, own, shift, now */
const rowOf = async (page, good) => (await demandShown(page)).find(([name]) => name === good)?.slice(1) ?? [];

test("a trader's own assessment tells a player where each good stands, not what the route moved nor how the market not assessed lies @corpus", NEW, async ({ judge, player, ledger }) => {
  test.setTimeout(600_000);
  await advanceMonths(judge, 1);
  const { ford, harbor, marcus, good, now } = await road({ judge, player, ledger });
  await trading.assessAt(judge, { market: harbor.uuid, trader: marcus.uuid });

  const win = await traderWindow(judge, player, marcus.uuid);
  const between = says("between", { from: "Old ford", to: "Old harbor" });
  await trading.pickRoute(player, between);
  await readAt(player, harbor.uuid);
  expect(await rowOf(player, good)).toEqual(["", "", "", now]);
  // Not one good says anything of the other market, or which way the route pulls.
  expect((await demandShown(player)).filter(([, there, own, shift]) => there !== "" || own !== "" || shift !== "")).toEqual([]);
  await readAt(player, ford.uuid);
  expect(await rowOf(player, good), "the harbor as assessed, and nothing of the ford").toEqual([now, "", "", ""]);
  expect((await demandShown(player)).filter(([, , ...ofFord]) => ofFord.some((told) => told !== ""))).toEqual([]);
  await expect(pane(player, "demand")).toContainText(says("notAssessed"));

  // Nor does the trader's own route page, with both markets and the good picked.
  await trading.turnTo(player, "steady");
  const pottery = await goodRef(judge, GOOD);
  await steadyEnds(player, [ford.uuid, harbor.uuid], [pottery, pottery]);
  await expect(pane(player, "steady")).not.toContainText(says("demandAt", { dm: "+3", market: "Old ford" }));
  await expect(pane(player, "steady")).not.toContainText("+3");
  await shut(win);

  // The other market assessed as well: both figures stand, still not taken apart.
  await trading.assessAt(judge, { market: ford.uuid, trader: marcus.uuid });
  await trading.routesOf(player, marcus.uuid);
  await trading.pickRoute(player, between);
  await readAt(player, harbor.uuid);
  expect(await rowOf(player, good)).toEqual(["+3", "", "", now]);
  await readAt(player, ford.uuid);
  expect(await rowOf(player, good)).toEqual([now, "", "", "+3"]);
});

test("a false report is shown as believed, with no hint of it, and the Judge's figures stand @corpus", NEW, async ({ judge, player, ledger }) => {
  const { ford, harbor, marcus, good, now } = await road({ judge, player, ledger });
  const truth = await rowOf(judge, good);
  const told = (/** @type {Made} */ market, /** @type {string} */ marketName, /** @type {number} */ dm, /** @type {object} */ more) => trading.reported(judge, {
    marketUuid: market.uuid, marketName, assessorUuid: marcus.uuid, ownerUuid: marcus.uuid, beliefs: [{ category: GOOD, dm, own: null, label: "Pottery" }], ...more,
  });
  await told(ford, "Old ford", -7, { outcome: "false" });
  await told(harbor, "Old harbor", Number(now.replace("−", "-")), {});

  await traderWindow(judge, player, marcus.uuid);
  await trading.pickRoute(player, says("between", { from: "Old ford", to: "Old harbor" }));
  await readAt(player, harbor.uuid);
  expect(await rowOf(player, good)).toEqual(["−7", "", "", now]);
  await readAt(player, ford.uuid);
  expect(await rowOf(player, good)).toEqual([now, "", "", "−7"]);
  await expect(pane(player, "demand")).not.toContainText(label("ACKS-MARKETS.report.outcome.false"));
  await expect(pane(player, "demand")).not.toContainText("+3");

  // The Judge reads what is, and no market was moved by the lie.
  expect(await rowOf(judge, good)).toEqual(truth);
  expect([await demandAt(judge, ford.uuid, GOOD), await demandAt(judge, harbor.uuid, GOOD)].map(Number)).toEqual([3, Number(now.replace("−", "-"))]);
});

test("a second steady route in other goods over the same two markets stands beside the first, and one in the same goods is told of @corpus", NEW, async ({ judge, ledger }) => {
  const [ford, harbor] = [await ledger.create("Actor", town("Old ford", 4, { [GOOD]: 1 })), await ledger.create("Actor", town("Old harbor", 4, { [GOOD]: 1 }))];
  await trading.mapOf(ledger, [ford, harbor]);
  const marcus = await ledger.create("Actor", traveller("Marcus", [ford.uuid, harbor.uuid]));
  // The power held twice, so two routes are allowed.
  for (const at of [1, 2]) await ledger.create("Item", { name: "Steady Trade Route", type: "ability", sort: at }, { parent: marcus.uuid });
  const [salt, silk, pottery, tools] = [await goodRef(judge, "salt"), await goodRef(judge, "silk"), await goodRef(judge, GOOD), await goodRef(judge, "tools")];
  await trading.routesOf(judge, marcus.uuid);
  const page = pane(judge, "steady");
  const ok = page.locator('[data-action="ok"]');
  const twin = says("twin", { name: "Marcus" });
  await steadyEnds(judge, [ford.uuid, harbor.uuid], [salt, silk]);
  await ok.click();
  await stored(judge, marcus.uuid, "items.length").toBe(3);
  await page.locator('[data-action="newSteady"]').click();
  await steadyEnds(judge, [ford.uuid, harbor.uuid], [pottery, tools]);
  await expect(page).not.toContainText(twin);
  await expect(page).not.toContainText(says("full", { name: "Marcus", limit: 2 }));
  await ok.click();
  await stored(judge, marcus.uuid, "items.length").toBe(4);
  await expect(page).toContainText(says("ofLimit", { n: 2, limit: 2 }));
  // One trader's picture on the line, however many routes they run along it.
  expect(await trading.facesDrawn(judge)).toEqual(["Marcus"]);

  // Each good at the market it was set for, and at no other.
  const chip = label("ACKS-MARKETS.goods.route");
  const carried = async (/** @type {Made} */ { uuid }) => Object.entries(await goodsAt(judge, { market: uuid, trader: marcus.uuid })).flatMap(([good, text]) => (text.includes(chip) ? [good] : [])).sort((a, b) => a.localeCompare(b));
  expect(await carried(ford)).toEqual([GOOD, "salt"]);
  expect(await carried(harbor)).toEqual(["silk", "tools"]);

  await page.locator('[data-action="dropSteady"]').click();
  await judge.getByRole("dialog").locator('[data-action="yes"]').click();
  await stored(judge, marcus.uuid, "items.length").toBe(3);
  expect(await carried(ford)).toEqual(["salt"]);
  expect(await carried(harbor)).toEqual(["silk"]);
  await steadyEnds(judge, [ford.uuid, harbor.uuid], [salt, silk]);
  await expect(page).toContainText(twin);
});

test("two covenants run one road in the same good, each at full worth, and a player sees nothing of the other's trade @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const [ford, harbor] = [await ledger.create("Actor", town("Old ford", 4, { [GOOD]: 1 })), await ledger.create("Actor", town("Old harbor", 4, { [GOOD]: 1 }))];
  await trading.mapOf(ledger, [ford, harbor]);
  const both = [ford.uuid, harbor.uuid];
  const marcus = await ledger.create("Actor", traveller("Marcus", both, { ownership: { default: 0, [seat]: OWNER } }));
  const quinta = await ledger.create("Actor", traveller("Quinta", both));
  await ledger.create("Item", steadyData("Down the reeds", [ford.uuid, harbor.uuid], [GOOD, GOOD]), { parent: marcus.uuid });
  const marketParties = [{ id: "reeds", name: "The reeds", memberUuids: [marcus.uuid] }, { id: "eels", name: "The eels", memberUuids: [quinta.uuid] }];
  await play.withSettings(judge, { marketParties }, async () => {
    await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, miles: NEAR });
    // Another trader's route over the same road in the same good is no copy of the first.
    await traderWindow(judge, judge, quinta.uuid);
    const pottery = await goodRef(judge, GOOD);
    await steadyEnds(judge, [ford.uuid, harbor.uuid], [pottery, pottery]);
    const page = pane(judge, "steady");
    for (const name of ["Marcus", "Quinta"]) await expect(page).not.toContainText(says("twin", { name }));
    await expect(page).toContainText(says("sharesRoad"));
    const [other] = ["Marcus"];
    await expect(page.getByRole("button", { name: other, exact: true })).toBeVisible();
    await page.locator('[data-action="ok"]').click();
    await stored(judge, quinta.uuid, "items.length").toBe(1);
    const chip = label("ACKS-MARKETS.goods.route");
    for (const { uuid } of [marcus, quinta]) expect((await goodsAt(judge, { market: ford.uuid, trader: uuid }))[GOOD]).toContain(chip);

    await trading.pickRoute(judge, says("between", { from: "Old ford", to: "Old harbor" }));
    await trading.turnTo(judge, "traffic");
    const traffic = pane(judge, "traffic");
    const [reeds, eels, all] = [figure(traffic, "load", "reeds"), figure(traffic, "load", "eels"), traffic.locator("tfoot")];
    await type(reeds, 137);
    await type(eels, 84);
    await expect(all).toContainText("221");
    for (const name of ["Marcus", "Quinta"]) await expect(traffic).toContainText(name);

    // The player's window: their own trader, and no figure the other's could be taken from.
    const win = await traderWindow(judge, player, marcus.uuid);
    await expect(player.locator('[data-action="tab"][data-tab="traffic"]')).toHaveCount(0);
    const mine = win.getByRole("button", { name: says("between", { from: "Old ford", to: "Old harbor" }), exact: true });
    await expect(mine).toHaveCount(2);
    for (const theirs of ["Quinta", "The eels", "221", "84"]) await expect(win).not.toContainText(theirs);
    expect(await trading.facesDrawn(player)).toEqual(["Marcus"]);
    await mine.last().click();
    await trading.turnTo(player, "steady");
    await expect(pane(player, "steady")).toBeVisible();
    await expect(pane(player, "steady")).not.toContainText(says("sharesRoad"));

    // None typed for one covenant is a figure, and the other's stands.
    await type(reeds, 0);
    await expect(all).toContainText("84");
    await expect(eels).toHaveValue("84");
    await expect(reeds).toHaveValue("0");
  });
});

/** @type {(sheet: Locator, uuid: string) => Promise<void>} Put one more good into the one charter a domain's Monopolies page holds. */
const giveGood = (sheet, uuid) => fillSocket(sheet.locator('[data-bucket^="charterGoods-"]').first(), uuid);

test("a charter reaches down its realm and nowhere else, follows a vassal who changes lords, and every refusal is the Judge's to pass @corpus", NEW, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  const market = (/** @type {string} */ name) => ledger.create("Actor", town(name, 4, { [GOOD]: 0 }));
  const [high, north, south, low] = [await market("High market"), await market("North market"), await market("South market"), await market("Low market")];
  const [marcus, quinta] = [await ledger.create("Actor", traveller("Marcus", [])), await ledger.create("Actor", traveller("Quinta", []))];
  const realm = (/** @type {string} */ name, /** @type {Made | null} */ lord, /** @type {Made | null} */ held, /** @type {object} */ more = {}) => ledger.create("Actor", {
    name, type: DOMAIN, system: { parentUuid: lord?.uuid ?? "", holdings: held ? [{ id: "one", uuid: held.uuid }] : [], ...more },
  });
  const king = await realm("Crown of Reed", null, null);
  await realm("Duchy of Sedge", king, null, { favors: [{ id: "two", label: "Charter", lasts: true, pays: "none", charter: { on: true, goods: [GOOD] } }] });
  const duchy = await realm("Duchy of Fen", king, high);
  const barony = await realm("North barony", duchy, north, { rulerUuid: marcus.uuid });
  const rival = await realm("South barony", duchy, south);
  const holding = await realm("Low holding", barony, low, { rulerUuid: quinta.uuid });
  const [salt, silk, tools, spices, pottery] = [await goodRef(judge, "salt"), await goodRef(judge, "silk"), await goodRef(judge, "tools"), await goodRef(judge, "spices"), await goodRef(judge, GOOD)];

  const lord = await openSheet(judge, duchy.uuid);
  await tab(lord, "monopolies");
  await fillSocket(lord.locator('[data-bucket="grantCharter"]'), barony.uuid);
  await stored(judge, barony.uuid, "system.favors.length").toBe(1);
  // The grant opens the vassal's own window over the lord's.
  const page = await openSheet(judge, barony.uuid);
  await pressTitle(lord);
  await shut(lord);
  await tab(page, "monopolies");
  for (const [at, good] of [salt, silk, tools].entries()) {
    await giveGood(page, good);
    await stored(judge, barony.uuid, "system.favors.0.charter.goods.length").toBe(at + 1);
  }

  const chip = label("ACKS-MARKETS.ventures.charter.chip");
  const honored = async (/** @type {Made} */ place, /** @type {Made} */ trader) => Object.entries(await goodsAt(judge, { market: place.uuid, trader: trader.uuid })).flatMap(([good, text]) => (text.includes(chip) ? [good] : [])).sort((a, b) => a.localeCompare(b));
  const three = ["salt", "silk", "tools"];
  expect(await honored(north, marcus)).toEqual(three);
  expect(await honored(low, marcus)).toEqual(three);
  expect(await honored(high, marcus), "not in the lord's own market").toEqual([]);
  expect(await honored(south, marcus), "nor in a neighbor's").toEqual([]);
  expect(await honored(low, quinta), "nor for who rules below").toEqual([]);

  await play.put(judge, holding.uuid, { "system.parentUuid": rival.uuid });
  expect(await honored(low, marcus)).toEqual([]);
  await play.put(judge, holding.uuid, { "system.parentUuid": barony.uuid });
  expect(await honored(low, marcus)).toEqual(three);

  /** @type {(sheet: Locator, good: string, clashes: string[], answer: "yes" | "no") => Promise<void>} */
  const asked = async (sheet, good, clashes, answer) => {
    await giveGood(sheet, good);
    const box = dialog(judge, D("charter.clash.ask"));
    for (const clash of clashes) await expect(box).toContainText(pagedText(D(`charter.clash.${clash}`, { good: "" }).trim()));
    await box.locator(`[data-action="${answer}"]`).click();
    await expect(box).toHaveCount(0);
  };
  const below = await openSheet(judge, holding.uuid);
  await tab(below, "monopolies");
  await below.locator('[data-action="addCharter"]').click();
  await stored(judge, holding.uuid, "system.favors.length").toBe(1);
  // What the lord holds from above is stopped; another good beside it goes through unasked.
  await asked(below, salt, ["held"], "no");
  await stored(judge, holding.uuid, "system.favors.0.charter.goods.length").toBe(0);
  await giveGood(below, spices);
  await stored(judge, holding.uuid, "system.favors.0.charter.goods.length").toBe(1);
  await asked(below, salt, ["held"], "yes");
  await stored(judge, holding.uuid, "system.favors.0.charter.goods.length").toBe(2);
  await shut(below);

  const beside = await openSheet(judge, rival.uuid);
  await tab(beside, "monopolies");
  await beside.locator('[data-action="addCharter"]').click();
  await stored(judge, rival.uuid, "system.favors.length").toBe(1);
  await asked(beside, salt, ["given"], "yes");
  await asked(beside, pottery, ["above"], "yes");
  await stored(judge, rival.uuid, "system.favors.0.charter.goods.length").toBe(2);
  await play.put(judge, rival.uuid, { "system.land.kind": "clanhold" });
  await asked(beside, spices, ["clanhold"], "yes");
  await stored(judge, rival.uuid, "system.favors.0.charter.goods.length").toBe(3);
  await shut(beside);

  await page.locator('[data-tab="monopolies"] [data-charter] [data-action="revokeCharter"]').click();
  await dialog(judge, D("charter.revokeAsk", { goods: "", name: "" }).slice(0, 18)).locator('[data-action="yes"]').click();
  await stored(judge, barony.uuid, "system.favors.length").toBe(0);
  for (const place of [north, low]) expect(await honored(place, marcus)).toEqual([]);
});
