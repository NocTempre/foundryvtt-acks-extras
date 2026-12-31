// @ts-check
/**
 * What the walks of markets and trade routes share: a market built on its
 * sheet as a Judge builds one, a route laid in the routes window, and a market
 * read back without the marks that only say which document it is. `marketByHand`
 * and `routeByHand` write nothing themselves. Every figure a walk states is its own.
 */
import { expect } from "@playwright/test";
import { bring, contentsOf, pasteInto, rightsByHand, typeIn } from "./by-hand.mjs";
import * as helpers from "./helpers.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ category: string, modifier: number }} Demand */
/** @typedef {{ demand: Demand[], demandOverrides: Demand[], gateToll: string | null, playersSeeDemand: boolean, masterworkContact: boolean, wearPrices: boolean, resetPrices: boolean, treasureTax: { on: boolean | null, picture: string }, treasureFence: { refusesLawful: boolean | null } }} Goods */
/** @typedef {{ name: string, img: string, ownership: { default?: number }, system: { sceneUuid: string, region: string, parentUuid: string, banner: string, role: string, notes: string, gmNotes: string, market: { urbanFamilies: number | null, marketClassOverride: number | null, goods: Goods } } }} Market the parts of a stored market a Judge fills */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toBeGreaterThan: (than: number) => Promise<void> }} Asked */
/** @typedef {{ label: (key: string, data?: object) => string, openSheet: (page: Page, uuid: string) => Promise<Locator>, tab: (win: Locator, id: string) => Promise<void>, stored: (page: Page, uuid: string, at: string) => Asked, sidebarTab: (page: Page, id: string) => Promise<Locator>, advanceDay: (page: Page) => Promise<void>, coreLabel: (page: Page, key: string) => Promise<string>, shut: (win: Locator) => Promise<void> }} Helpers */

const { label, openSheet, tab, stored, sidebarTab, shut, advanceDay, coreLabel } = /** @type {Helpers} */ (/** @type {unknown} */ (helpers));
const { fillSocket, headerMenu, opens, pickFrom } = helpers;

const GOODS = "system.market.goods";
/** What the month's own dice write at a market whoever made it, and when: no two markets hold the same. The till's date is the last month's turn the market stood through. */
const ROLLED = { market: ["marketRolls", "networkRolls", "candidates", "marketLog", "monthAnchorTime", "tillRefreshTime"], goods: ["merchPrices", "existenceRolls", "totals", "lastProcessedTime"] };
/** The ownership of a place every player may read. */
const OBSERVER = 2;

/** @type {(key: string, data?: object) => string} a line of the routes window */
export const says = (key, data) => label(`ACKS-MARKETS.routes.${key}`, data);

/** @type {(page: Page, name: string) => Locator} a page of the routes window, its tab apart */
export const pane = (page, name) => page.locator(`section[data-tab="${name}"]`);

/** @type {(at: Locator, name: string, key?: string) => Locator} a figure's field on a page of the routes window */
export const figure = (at, name, key) => at.locator(`[data-figure="${name}"]${key === undefined ? "" : `[data-key="${key}"]`}`);

/** @type {(field: Locator, value: number | string) => Promise<void>} Type a figure and leave its field. */
export async function type(field, value) {
  await field.fill(String(value));
  await field.press("Tab");
}

/** @type {(name: string, cls: number | null, demand?: Record<string, number>, more?: { goods?: object, families?: number }) => object} the data of a market every player may read, its demand by good */
export const town = (name, cls, demand = {}, { goods = {}, families = 0 } = {}) => ({
  name, type: "acks-extras.location", ownership: { default: OBSERVER },
  system: { market: { marketClassOverride: cls, urbanFamilies: families, goods: { demand: Object.entries(demand).map(([category, modifier]) => ({ category, modifier })), ...goods } } },
});

/** @type {(name: string, been: string[], more?: object) => object} the data of a character who has been to these markets */
export const traveller = (name, been, more = {}) => ({ name, type: "character", system: { details: { level: 1 } }, flags: { "acks-extras": { markets: { knownMarkets: been } } }, ...more });

/** @type {(name: string, markets: [string, string], goods: [string, string]) => object} the data of a trader's own route */
export const steadyData = (name, markets, goods) => ({ name, type: "acks-extras.tradeRoute", system: { markets, goods } });

/** @type {(page: Page, uuid: string, sales: { actorUuid: string, category: string, stones: number }[]) => Promise<unknown>} Set down goods sold at a market today, as its ledger holds them. */
export const sold = (page, uuid, sales) => page.evaluate(async ([ref, rows]) => {
  const { fromUuid: read, game } = /** @type {{ fromUuid: (uuid: string) => Promise<{ update: (change: object) => Promise<unknown> }>, game: { time: { worldTime: number } } }} */ (/** @type {unknown} */ (globalThis));
  await (await read(ref)).update({ "system.market.marketLog": rows.map((row) => ({ ...row, type: "ventureTrade", time: game.time.worldTime })) });
}, /** @type {[string, typeof sales]} */ ([uuid, sales]));

/** @type {(page: Page, uuid: string) => Promise<number[]>} The coin each venture traded at a market moved, oldest first, by its whole ledger: the rows in its journal and those still on the place. */
export const traded = (page, uuid) => page.evaluate(async (ref) => {
  const { marketLedger } = /** @type {typeof import("../../scripts/location/data/market-log.mjs")} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/location/data/market-log.mjs")));
  const place = /** @type {{ fromUuidSync: (uuid: string) => unknown }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref);
  return marketLedger(place).filter((row) => row["type"] === "ventureTrade").map((row) => Number(row["gp"]));
}, uuid);

/** @type {(page: Page, report: { marketUuid: string, marketName: string, assessorUuid: string, ownerUuid: string, partyId?: string, picks?: number, beliefs: { category: string, dm: number, own: number | null, label: string }[] }) => Promise<string>} Give a trader a market report, as the Judge's side writes one; its uuid. */
export const reported = (page, report) => page.evaluate(async (data) => {
  const { writeReport } = /** @type {{ writeReport: (data: object) => Promise<{ item?: { uuid: string }, error?: string }> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/markets/engine/trade-objects.mjs")));
  const { game } = /** @type {{ game: { time: { worldTime: number } } }} */ (/** @type {unknown} */ (globalThis));
  const answer = await writeReport({ time: game.time.worldTime, outcome: "success", ...data });
  if (!answer.item) throw new Error(answer.error);
  return answer.item.uuid;
}, report);

/** @type {(page: Page, uuid: string) => Promise<string>} Copy an actor as the sidebar's own Duplicate does; the copy's uuid. */
export async function duplicate(page, uuid) {
  const actors = await sidebarTab(page, "actors");
  const before = await entriesOf(actors);
  await helpers.pressMenu(page, actors.locator(`[data-entry-id="${uuid.replace(/^Actor\./u, "")}"]`), await coreLabel(page, "SIDEBAR.Duplicate"));
  return newEntry(actors, before);
}

/** @type {(actors: Locator) => Promise<string[]>} */
const entriesOf = (actors) => actors.locator("[data-entry-id]").evaluateAll((all) => all.map((one) => one.getAttribute("data-entry-id") ?? ""));

/** @type {(actors: Locator, before: string[]) => Promise<string>} the uuid of the one actor the sidebar gained */
async function newEntry(actors, before) {
  /** @type {string[]} */
  let fresh = [];
  await expect.poll(async () => {
    fresh = (await entriesOf(actors)).filter((id) => !before.includes(id));
    return fresh.length;
  }).toBe(1);
  return `Actor.${fresh[0]}`;
}

/** @type {(page: Page, sheet: Locator, uuid: string, demand: Demand[], pins: Demand[]) => Promise<void>} Type each good's demand on the market's own page, and pin those that are pinned. */
async function demandByHand(page, sheet, uuid, demand, pins) {
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="demand"]').click();
  const field = (/** @type {string} */ good) => sheet.locator(`[data-demand="${good}"]`);
  for (const [at, { category, modifier }] of demand.entries()) {
    await type(field(category), modifier);
    await stored(page, uuid, `${GOODS}.demand.${at}.modifier`).toBe(modifier);
  }
  for (const [at, { category, modifier }] of pins.entries()) {
    await sheet.locator(`[data-action="pinDemand"][data-category="${category}"]`).click();
    await stored(page, uuid, `${GOODS}.demandOverrides.${at}.category`).toBe(category);
    await expect(sheet.locator(`[data-action="pinDemand"][data-category="${category}"]`)).toHaveAttribute("aria-pressed", "true");
    if (await field(category).inputValue() === String(modifier)) continue;
    await type(field(category), modifier);
    await stored(page, uuid, `${GOODS}.demandOverrides.${at}.modifier`).toBe(modifier);
  }
}

/** @type {(page: Page, sheet: Locator, uuid: string, goods: Goods) => Promise<void>} Press the market's switches that stand on, and fill the treasure tax's own form. */
async function switchesByHand(page, sheet, uuid, goods) {
  await tab(sheet, "gmSettings");
  /** @type {[boolean, string, string, unknown][]} */
  const presses = [
    [goods.masterworkContact, '[data-action="toggleMasterworkContact"]', "masterworkContact", true], [goods.playersSeeDemand, '[data-action="togglePlayersSeeDemand"]', "playersSeeDemand", true],
    [goods.wearPrices, '[data-rule="wearPrices"]', "wearPrices", true], [goods.resetPrices, '[data-rule="resetPrices"]', "resetPrices", true],
    [goods.gateToll === "city", '[data-action="toggleGateToll"]', "gateToll", "city"], [goods.treasureTax.on === true, '[data-action="toggleTreasureTax"]', "treasureTax.on", true],
  ];
  for (const [on, press, at, want] of presses) {
    if (!on) continue;
    await sheet.locator(press).click();
    await stored(page, uuid, `${GOODS}.${at}`).toBe(want);
  }
  if (!goods.treasureTax.picture && !goods.treasureFence.refusesLawful) return;
  const terms = await opens(sheet.locator('[data-action="treasureTerms"]'));
  await typeIn(terms.locator('file-picker[name="picture"] input[type="text"]'), goods.treasureTax.picture);
  if (goods.treasureFence.refusesLawful) await terms.locator('[name="refusesLawful"]').check();
  await terms.locator('button[data-action="once"]').click();
  await expect(terms).toHaveCount(0);
}

/** @type {(page: Page, sheet: Locator, uuid: string, want: Market) => Promise<void>} Name the place, and give it its picture and the scene across its header. */
async function headByHand(page, sheet, uuid, { name, img, system }) {
  await type(sheet.locator('input[name="name"]'), name);
  await stored(page, uuid, "name").toBe(name);
  const picture = sheet.locator('[data-action="editImage"]');
  if (await picture.getAttribute("src") !== img) {
    const picker = await opens(picture);
    await picker.locator('input[name="file"]').fill(img);
    await picker.locator('button[type="submit"]').click();
    await stored(page, uuid, "img").toBe(img);
  }
  if (!system.banner) return;
  await headerMenu(sheet, label("ACKS-LIB.windowHead.scene"));
  const asked = page.locator("dialog[open], .application.dialog").last();
  await typeIn(asked.locator('file-picker[name="value"] input[type="text"]'), system.banner);
  await asked.locator('button[data-action="ok"]').click();
  await stored(page, uuid, "system.banner").toBe(system.banner);
}

/** @type {(page: Page, want: Market) => Promise<string>} Build a market through visible controls until it holds what `want` holds; its uuid. */
export async function marketByHand(page, want) {
  const actors = await sidebarTab(page, "actors");
  const before = await entriesOf(actors);
  await actors.locator(".acks-extras-markets-new").click();
  const uuid = await newEntry(actors, before);
  const sheet = await openSheet(page, uuid);
  const { market, region, role, notes, gmNotes } = want.system;
  await headByHand(page, sheet, uuid, want);
  await tab(sheet, "gmMarket");
  await typeIn(sheet.locator('input[name="system.market.urbanFamilies"]'), market.urbanFamilies);
  await stored(page, uuid, "system.market.urbanFamilies").toBe(market.urbanFamilies);
  await sheet.locator('select[name="system.market.marketClassOverride"]').selectOption(String(market.marketClassOverride ?? ""));
  await stored(page, uuid, "system.market.marketClassOverride").toBe(market.marketClassOverride);
  await tab(sheet, "contents");
  if (region) await type(sheet.locator('input[name="system.region"]'), region);
  await stored(page, uuid, "system.region").toBe(region);
  if (role) await sheet.locator('select[name="system.role"]').selectOption(role);
  await stored(page, uuid, "system.role").toBe(role);
  await demandByHand(page, sheet, uuid, market.goods.demand, market.goods.demandOverrides);
  await switchesByHand(page, sheet, uuid, market.goods);
  await tab(sheet, "notes");
  if (notes) await pasteInto(sheet, "system.notes", notes);
  if (gmNotes) await pasteInto(sheet, "system.gmNotes", gmNotes);
  await shut(sheet);
  if (want.system.parentUuid) {
    const above = await openSheet(page, want.system.parentUuid);
    await tab(above, "contents");
    await actors.locator(`[data-entry-id="${uuid.replace(/^Actor\./u, "")}"]`).dragTo(above.locator('section[data-tab="contents"]'));
    await stored(page, uuid, "system.parentUuid").toBe(want.system.parentUuid);
    await shut(above);
  }
  const { default: level = 0 } = want.ownership;
  await rightsByHand(page, uuid, level);
  return uuid;
}

/** @type {(page: Page, ledger: { create: (kind: string, data: object) => Promise<{ uuid: string }> }, name: string, uuid: string) => Promise<void>} Give a place a map of this name, as a Judge does: the scene dragged from the sidebar onto the place's sheet. A scene is the map of one place alone. */
export async function mapByHand(page, ledger, name, uuid) {
  const { uuid: scene } = await ledger.create("Scene", { name });
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "contents");
  await bring(page, scene, sheet.locator('section[data-tab="contents"]'));
  await stored(page, uuid, "system.sceneUuid").toBe(scene);
  await shut(sheet);
}

/** @type {(page: Page, uuid: string) => Promise<string>} A document's name, "" for a link to nothing. */
export const nameOf = (page, uuid) => page.evaluate((ref) => (ref && /** @type {{ fromUuidSync: (at: string) => { name: string } | null }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref)?.name) ?? "", uuid);

/** @type {(page: Page, uuid: string) => Promise<void>} See a market's castings for the month on its Trade page, rolled at the class it has now, a class typed since its first sight included. */
export async function castingsRolled(page, uuid) {
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "trade");
  await stored(page, uuid, `${GOODS}.spells.stock.length`).toBeGreaterThan(0);
  const marketClass = await page.evaluate(async (ref) => {
    const { fromUuid: read } = /** @type {{ fromUuid: (at: string) => Promise<{ system: { marketClass: number } }> }} */ (/** @type {unknown} */ (globalThis));
    return (await read(ref)).system.marketClass;
  }, uuid);
  await stored(page, uuid, `${GOODS}.spells.marketClass`).toBe(marketClass);
  await helpers.quiet(page);
  await shut(sheet);
}

/** @type {(page: Page, from: string, to: string) => Promise<Locator>} Open New route from a market's Demand page, with the other end named. */
export async function newRoute(page, from, to) {
  const sheet = await openSheet(page, from);
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="demand"]').click();
  await sheet.locator('[data-route="add"]').click();
  const fresh = pane(page, "new");
  await fillSocket(fresh.locator('[data-bucket="to"]'), to);
  await expect(figure(fresh, "draftMiles")).toBeVisible();
  return fresh;
}

/** @type {(page: Page, route: { from: string, to: string, miles?: number, water?: boolean }) => Promise<void>} Lay a route between two markets, its miles typed where they are given, and leave it open on its Demand page. */
export async function routeByHand(page, { from, to, miles, water = false }) {
  const fresh = await newRoute(page, from, to);
  if (water) {
    // Where the map draws ways between the two, each is offered with its miles in place of the choice of road or water.
    const byWater = fresh.locator('[data-action="setWater"][data-water="1"], [data-action="pickWay"][data-key="water"]');
    await byWater.click();
    await expect(byWater).toHaveAttribute("aria-pressed", "true");
  }
  if (miles !== undefined) {
    await type(figure(fresh, "draftMiles"), miles);
    await expect(figure(fresh, "draftMiles")).toHaveValue(String(miles));
  }
  await fresh.locator('[data-action="ok"]').click();
  await expect(pane(page, "demand")).toBeVisible();
}

/** @type {(page: Page, ends: [string, string], goods: [string, string]) => Promise<void>} Fill the Steady route page's four sockets: its two markets, and the good dealt in at each. */
export async function steadyEnds(page, [one, two], goods) {
  const socket = (/** @type {string} */ key) => pane(page, "steady").locator(`[data-bucket="${key}"]`);
  await fillSocket(socket("from"), one);
  await fillSocket(socket("to"), two);
  for (const [at, good] of goods.entries()) await fillSocket(socket(`good-${at}`), good);
}

/** @type {(page: Page, uuid: string) => Promise<Market>} A market as it is stored, to build another from. */
export const storedMarket = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid: read } = /** @type {{ fromUuid: (uuid: string) => Promise<{ toObject: () => Market }> }} */ (/** @type {unknown} */ (globalThis));
  return (await read(ref)).toObject();
}, uuid);

/**
 * A market whole, without its metadata and without what the month's dice rolled there (`ROLLED`); its routes told by the name of the market they lead to, and its map by the scene's name.
 * @param {Page} page
 * @param {string} uuid
 * @returns {Promise<Record<string, unknown>>}
 */
export async function recordOf(page, uuid) {
  /** @typedef {{ category: string, routeId?: string }} Row */
  /** @typedef {{ id?: string, marketUuid?: string }} Route */
  /** @typedef {{ system: { sceneUuid: string, market: Record<string, unknown> & { goods: Record<string, unknown> & { demand: Row[], demandOverrides: Row[], demandShifts: Row[], tradeRoutes: Route[], dmProfile?: { source?: unknown } } } } }} Whole */
  const rest = /** @type {Whole} */ (/** @type {unknown} */ (await contentsOf(page, uuid)));
  const { goods } = rest.system.market;
  for (const key of /** @type {const} */ (["demand", "demandOverrides", "demandShifts"])) goods[key] = goods[key].map(({ routeId, ...row }) => row).sort((a, b) => a.category.localeCompare(b.category));
  const names = await page.evaluate((refs) => refs.map((ref) => /** @type {{ fromUuidSync: (uuid: string) => { name: string } | null }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref)?.name ?? ""), goods.tradeRoutes.map(({ marketUuid = "" }) => marketUuid));
  const named = goods.tradeRoutes.map(({ id, marketUuid, ...route }, i) => ({ ...route, to: names[i] }));
  const { source, ...dmProfile } = goods.dmProfile ?? {};
  const without = (/** @type {Record<string, unknown>} */ held, /** @type {string[]} */ keys) => Object.fromEntries(Object.entries(held).filter(([key]) => !keys.includes(key)));
  const kept = without(goods, ["demandDerivedTime", "demandInputsKey", ...ROLLED.goods]);
  // A link to no scene stays as it is written.
  const sceneUuid = await nameOf(page, rest.system.sceneUuid) || rest.system.sceneUuid;
  return { ...rest, system: { ...rest.system, sceneUuid, market: { ...without(rest.system.market, ROLLED.market), goods: { ...kept, dmProfile, tradeRoutes: named } } } };
}

/** @type {(page: Page) => Promise<string[][]>} every row of the open route's demand, on all its pages: the goods, the other market's figure, its own, the shift and where it stands */
export async function demandShown(page) {
  const at = pane(page, "demand");
  /** @type {string[][]} */
  const rows = [];
  const back = at.locator('[data-action="turnGoods"]').first();
  while (await back.count() && !(await back.isDisabled())) {
    const first = await at.locator("tbody th").first().textContent();
    await back.click();
    await expect(at.locator("tbody th").first()).not.toHaveText(first ?? "");
  }
  for (;;) {
    rows.push(...await at.locator("tbody tr").evaluateAll((all) => all.map((row) => [...row.children].map((cell) => cell.querySelector("input")?.value ?? cell.textContent.trim()))));
    const onward = at.locator('[data-action="turnGoods"]').last();
    if (!(await onward.count()) || await onward.isDisabled()) return rows;
    const first = await at.locator("tbody th").first().textContent();
    await onward.click();
    await expect(at.locator("tbody th").first()).not.toHaveText(first ?? "");
  }
}

/** @type {(page: Page, good: string) => Promise<void>} Turn the open route's Demand page to where a good's row stands, on the Judge's seat. */
export async function turnToGood(page, good) {
  const at = pane(page, "demand");
  const [head, back, onward] = [at.locator("tbody th").first(), at.locator('[data-action="turnGoods"]').first(), at.locator('[data-action="turnGoods"]').last()];
  await expect(head).toBeVisible();
  const shown = () => figure(at, "own", good).count();
  if (await shown()) return;
  const turn = async (/** @type {Locator} */ button) => {
    const was = await head.textContent() ?? "";
    await button.click();
    await expect(head).not.toHaveText(was);
  };
  while (await back.count() && await back.isEnabled()) await turn(back);
  while (!(await shown())) await turn(onward);
}

/** @type {(at: Locator) => Promise<number[]>} the range of each market of the way picked, in miles, as the New route page says it */
export const rangesShown = (at) => at.locator(".acks-extras-routes__ranges").first().locator("b").allTextContents().then((all) => all.map(Number));

/** @type {(page: Page) => Locator} the routes window, which is no dialog */
export const routesWindow = (page) => page.locator(".application.acks-extras-routes");

/** @type {(page: Page, id: string) => Promise<void>} Turn the routes window to a page by its tab. */
export const turnTo = (page, id) => tab(routesWindow(page), id);

/** @type {(page: Page, party: string, at: string) => Asked} A part of the trip a party is on, as its record holds it. */
export const tripAt = (page, party, at) => stored(page, party, `flags.acks-extras.caravanTrip.${at}`);

/** @type {(page: Page) => Promise<number>} the world's clock */
export const clock = (page) => page.evaluate(() => /** @type {{ game: { time: { worldTime: number } } }} */ (/** @type {unknown} */ (globalThis)).game.time.worldTime);

/** @type {(page: Page, time: number) => Promise<unknown>} Set the world's clock back to a time it stood at, so that two things done one after the other start on one day. */
export const clockBack = (page, time) => page.evaluate((to) => {
  const { game } = /** @type {{ game: { time: { worldTime: number, advance: (by: number) => Promise<number> } } }} */ (/** @type {unknown} */ (globalThis));
  return game.time.advance(to - game.time.worldTime);
}, time);

/** @type {(page: Page, scene: string, actorId: string) => Promise<number[]>} how far right each token of an actor stands on a map */
export const standsAt = (page, scene, actorId) => page.evaluate(([ref, id]) => {
  const { fromUuidSync: read } = /** @type {{ fromUuidSync: (uuid: string) => { tokens: { contents: { x: number, actorId: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return read(ref).tokens.contents.filter((token) => token.actorId === id).map(({ x }) => x);
}, /** @type {const} */ ([scene, actorId]));

/** @type {(page: Page, scene: string) => Promise<string[]>} the lines drawn on a map */
export const linesOf = (page, scene) => page.evaluate((ref) => /** @type {{ fromUuidSync: (at: string) => { walls: { contents: { uuid: string }[] } } }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref).walls.contents.map(({ uuid }) => uuid), scene);

/** @type {(at: Locator) => Locator} what the Way page says cannot pass */
export const barred = (at) => at.locator(".acks-extras-frame__chip.is-neg");

/** @type {(page: Page, party: string, key: string) => Promise<unknown>} One part of a party's trip, read once. */
export const partOf = (page, party, key) => page.evaluate(([ref, at]) => {
  const { fromUuidSync: read } = /** @type {{ fromUuidSync: (uuid: string) => { flags: Record<string, { caravanTrip?: Record<string, unknown> } | undefined> } }} */ (/** @type {unknown} */ (globalThis));
  return read(ref).flags["acks-extras"]?.caravanTrip?.[at];
}, /** @type {const} */ ([party, key]));

/** @type {(page: Page, party: string) => Promise<void>} Put a party on the route open in the routes window, on its Caravan page. */
export async function planTrip(page, party) {
  await turnTo(page, "caravan");
  await fillSocket(pane(page, "caravan").locator('[data-bucket="caravan"]'), party);
  await tripAt(page, party, "stage").toBe("planning");
}

/** @type {(page: Page, party: string) => Promise<Locator>} Set a planned caravan out; its Journey page. */
export async function setOut(page, party) {
  await turnTo(page, "caravan");
  await pane(page, "caravan").locator('[data-action="ok"]').click();
  await tripAt(page, party, "stage").toBe("underway");
  await expect(pane(page, "journey")).toBeVisible();
  return pane(page, "journey");
}

/** @type {(journey: Locator, miles?: number) => Promise<void>} Walk a caravan's next day from its board with no encounter thrown, at the worked pace or for the miles typed. */
export async function walkQuietly(journey, miles) {
  const open = await opens(journey.locator('[data-action="caravanDay"]'), "right");
  if (miles !== undefined) await open.locator('[name="miles"]').fill(String(miles));
  await open.locator('[name="throws"]').uncheck();
  await open.locator('[data-action="once"]').click();
  await expect(open).toHaveCount(0);
}

/** @type {(page: Page, trader: string) => Promise<Locator>} Open the routes window from a character's Trade tab. */
export async function routesOf(page, trader) {
  const sheet = await openSheet(page, trader);
  await tab(sheet, "trade");
  await sheet.locator('[data-action="traderView"][data-view="holdings"]').click();
  await sheet.locator('[data-action="traderRoutes"]').click();
  // The Judge has one such window for every trader, so it may stand open already.
  const win = routesWindow(page);
  await expect(win).toBeVisible();
  return win;
}

/** @type {(judge: Page, player: Page, trader: string) => Promise<Locator>} Open the routes window of a player's own trader, their Trade tab turned on by the Judge first. */
export async function traderWindow(judge, player, trader) {
  const mine = await openSheet(judge, trader);
  await headerMenu(mine, label("ACKS-MARKETS.trader.menuOff"));
  await shut(mine);
  return routesOf(player, trader);
}

/** @type {(page: Page) => Promise<string[]>} the traders whose picture stands on the routes window's map, one for each picture */
export const facesDrawn = (page) => page.locator(".acks-extras-routes .tab.active .acks-extras-route__faces").evaluateAll((all) => all.flatMap((one) => [...one.querySelectorAll("image")].map(() => one.querySelector("title")?.textContent ?? "")));

/** @type {(ledger: { create: (kind: string, data: object, options?: object) => Promise<{ id: string, uuid: string }> }, markets: { id: string }[], apart?: number) => Promise<{ id: string, uuid: string }>} A map every player may see, these markets on it in a row, `apart` pixels between two. */
export async function mapOf(ledger, markets, apart = 400) {
  const scene = await ledger.create("Scene", { name: "Old road", width: 1600, height: 800, padding: 0, ownership: { default: OBSERVER }, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  for (const [at, { id }] of markets.entries()) await ledger.create("Token", { actorId: id, actorLink: true, x: 300 + at * apart, y: 300 }, { parent: scene.uuid });
  return scene;
}

/** @type {(page: Page, party: string) => Promise<number[]>} the miles of each day in a caravan's log */
export const milesLogged = async (page, party) => /** @type {{ miles: number }[]} */ (await partOf(page, party, "days") ?? []).map(({ miles }) => miles);

/** @type {(page: Page, party: string) => Promise<number>} how many days of its journey a caravan has closed */
const daysClosed = async (page, party) => /** @type {{ day: number } | null} */ (await partOf(page, party, "clock"))?.day ?? 0;

/** @type {(page: Page, party: string, miles?: number) => Promise<void>} Walk a caravan's whole next day with nothing thrown, and wait until it is closed or the caravan is there. */
export async function walkDay(page, party, miles) {
  const before = await daysClosed(page, party);
  await walkQuietly(pane(page, "journey"), miles);
  await expect.poll(async () => await daysClosed(page, party) > before || await partOf(page, party, "stage") === "arrived", { timeout: 30_000 }).toBe(true);
}

/** @type {(page: Page, party: string, miles: number) => Promise<void>} Say on the Move by hand board how far along its way a caravan stands. */
export async function moveByHand(page, party, miles) {
  const open = await opens(pane(page, "journey").locator('[data-action="moveCaravan"]'));
  await open.locator('[name="miles"]').fill(String(miles));
  const was = JSON.stringify(await partOf(page, party, "days"));
  await open.locator('[data-action="once"]').click();
  await expect(open).toHaveCount(0);
  await expect.poll(async () => JSON.stringify(await partOf(page, party, "days"))).not.toBe(was);
}

/** How far apart the markets of a patched way stand, one square for each piece of it. */
const PATCH = Object.freeze({ square: 100, x: 300, y: 300 });

/**
 * Two markets on a map with a straight road between them, a square for each piece, each of its own surface; "none" is a gap in the road.
 * @param {import("./play.mjs").Ledger} ledger
 * @param {string[]} surfaces
 * @returns {Promise<{ ford: string, harbor: string }>}
 */
export async function patchedWay(ledger, surfaces) {
  const { square, x: left, y } = PATCH;
  const ends = [await ledger.create("Actor", town("Old ford", 3)), await ledger.create("Actor", town("Old harbor", 5))];
  const scene = await ledger.create("Scene", { name: "Old patchwork", width: left * 2 + square * surfaces.length, height: 800, padding: 0, ownership: { default: OBSERVER }, grid: { type: 1, size: square, distance: 6, units: "mi" }, tokenVision: false });
  const parent = { parent: scene.uuid };
  for (const [at, { id }] of ends.entries()) await ledger.create("Token", { actorId: id, actorLink: true, x: left + at * square * surfaces.length, y }, parent);
  const mid = y + square / 2;
  for (const [at, surface] of surfaces.entries()) {
    const from = left + square / 2 + at * square;
    if (surface !== "none") await ledger.create("Wall", { c: [from, mid, from + square, mid], move: 0, sight: 0, light: 0, sound: 0, flags: { "acks-extras": { road: { surface } } } }, parent);
  }
  const [ford, harbor] = ends;
  return { ford: ford?.uuid ?? "", harbor: harbor?.uuid ?? "" };
}

/** @type {(journey: Locator, row: number) => Locator} The ground a row of the Journey page names, the rows in the order the way crosses them. */
export const groundIn = (journey, row) => figure(journey, "kindGround").nth(row);

/** @type {(page: Page, rows: [ground: string, road: string, miles: number, pace?: number][]) => Promise<void>} Type the ground, the road, the miles and, where it is given, the miles a day of each kind of ground on the Journey page, in the order the way crosses them. */
export async function typeWay(page, rows) {
  const journey = pane(page, "journey");
  for (const [at, [ground, road, miles, pace]] of rows.entries()) {
    for (const [name, value] of /** @type {const} */ ([["kindGround", ground], ["kindRoad", road]])) {
      const list = figure(journey, name).nth(at);
      if (await list.inputValue() !== value) await list.selectOption(value);
      await expect(list).toHaveValue(value);
    }
    const field = figure(journey, "kindMiles").nth(at);
    if (await field.inputValue() !== String(miles)) await type(field, miles);
    await expect(field).toHaveValue(String(miles));
    if (pace === undefined) continue;
    await type(figure(journey, "kindPace").nth(at), pace);
    await expect(figure(journey, "kindPace").nth(at)).toHaveValue(String(pace));
  }
}

/** @type {(name: string, load: { stone?: number, tiers: [team: number, stone: number, feet: number][], team: Record<string, number>, room: number }) => object} the data of a wagon with goods of some weight aboard, its team told by kind */
export const wagonOf = (name, { stone = 0, tiers, team, room }) => ({
  name, type: "acks-extras.vehicle", ownership: { default: OBSERVER },
  system: {
    kind: "land", cargo: { capacityStone: room }, team: { animals: Object.entries(team).map(([kind, count]) => ({ kind, count })) },
    speeds: { tiers: tiers.map(([needs, maxLoadStone, feetPerTurn]) => ({ team: needs, maxLoadStone, feetPerTurn })) },
  },
  items: stone ? [heavy("Old goods", stone)] : [],
});

/** @type {(name: string, stone: number) => object} a thing of some stone */
export const heavy = (name, stone) => ({ name, type: "item", system: { quantity: 1, weight6: stone * 6 } });

/** @type {(name: string) => object} the data of an ability by its name alone */
export const trained = (name) => ({ name, type: "ability" });

/** @type {(page: Page, party: string, on: { from: string, to: string }, miles: number, water?: boolean) => Promise<void>} Lay a route of some miles, put a party on it, and turn to its Journey page. */
export async function planOn(page, party, { from, to }, miles, water = false) {
  await routeByHand(page, { from, to, miles, water });
  await planTrip(page, party);
  await turnTo(page, "journey");
}

/** @type {(page: Page, uuid: string) => Promise<number>} how many times over a body is fatigued */
export const wearyOf = (page, uuid) => page.evaluate(async (ref) => {
  const { conditionStacksOf } = /** @type {{ conditionStacksOf: (actor: unknown, id: string) => number }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/status-effects.mjs")));
  return conditionStacksOf(/** @type {{ fromUuidSync: (uuid: string) => unknown }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref), "fatigued");
}, uuid);

/** @type {(page: Page, party: string, text: string) => Promise<unknown>} Set down in a party's record an encounter only the Judge knows of. */
export const metInSecret = (page, party, text) => page.evaluate(async ([ref, said]) => {
  const [{ addSighting }, { getFormations, getPartyActor }] = /** @type {[{ addSighting: (party: unknown, entry: object) => Promise<unknown> }, { getFormations: () => Record<string, unknown>, getPartyActor: (party: unknown) => { uuid: string } | null }]} */ (/** @type {unknown} */ (await Promise.all([import("/modules/acks-extras/scripts/formation/sightings.mjs"), import("/modules/acks-extras/scripts/formation/formation-model.mjs")])));
  const held = Object.values(getFormations()).find((one) => getPartyActor(one)?.uuid === ref);
  await addSighting(held, { kind: "encounter", summary: "encounterSeen", data: { text: said }, secret: true });
}, /** @type {const} */ ([party, text]));

/** @type {(page: Page) => Promise<() => Promise<number>>} Count the encounter throws the march calls for from now on. */
export async function countThrows(page) {
  await page.evaluate(() => {
    const on = /** @type {{ __throwsOwed?: number, Hooks: { on: (name: string, run: (hex: { throwOwed: boolean }) => void) => number } }} */ (/** @type {unknown} */ (globalThis));
    if (on.__throwsOwed === undefined) {
      on.Hooks.on("acksExtras.hexEntered", ({ throwOwed }) => {
        if (throwOwed) on.__throwsOwed = (on.__throwsOwed ?? 0) + 1;
      });
    }
    on.__throwsOwed = 0;
  });
  return () => page.evaluate(() => /** @type {{ __throwsOwed?: number }} */ (/** @type {unknown} */ (globalThis)).__throwsOwed ?? 0);
}

/** @type {(offers: { kind: "shippers" | "travellers", amount: number }[], on: { trader: string, party: string, to: string, name: string, miles: { road?: number, river?: number, sea?: number }, time: number }) => object} the change that announces a carriage at a market, its shippers and travellers all agreed without an agent */
export const agreedCarriage = (offers, { trader, party, to, name, miles, time }) => ({
  "system.market.goods.trips": [{
    id: "oldcarriage00001", partyId: party, actorUuid: trader, destination: name, destinationUuid: to, destClass: null, miles: { road: 0, river: 0, sea: 0, ...miles }, departTime: time, flags: [], hardHexes: 0, adjust: 0, charterSt: 0, charterBack: false, status: "open", deliveredTime: 0,
    offers: offers.map(({ kind, amount }, at) => ({ id: `oldoffer0000000${at}`, kind, actorUuid: trader, time, detail: "", amount, less: 0, state: "agreed", cutPct: 0, agent: false, taken: 0, feeCp: 0, paidCp: 0, holdUuid: "" })),
  }],
});

/** @type {(judge: Page, market: string, trader: string, wagons?: string[]) => Promise<Locator>} Bring a trader and their wagons through a market's gate on the Judge's seat, which takes a day; the market's window. */
export async function throughTheGate(judge, market, trader, wagons = []) {
  const win = await openSheet(judge, market);
  await tab(win, "ventures");
  await pickFrom(win.locator('[data-tab="ventures"] [data-trade-trader]'), trader);
  for (const wagon of wagons) await win.locator(`[data-entry="vehicle"][value="${wagon}"]`).check();
  await win.locator('[data-action="ventureEnter"]').click();
  await dayWorked(judge, win);
  await stored(judge, market, `${GOODS}.ventures.0.entered`).toBe(true);
  return win;
}

/** @type {(win: Locator, offer: number, hold: string, days?: number) => Promise<void>} Take what an agreed carriage brings aboard a wagon, with food for some days bought where they are given. */
export async function takeAboard(win, offer, hold, days) {
  const take = await opens(win.locator(`[data-carriage="take"][data-offer="oldoffer0000000${offer}"]`));
  await pickFrom(take.locator('[name="holdUuid"]'), hold);
  if (days !== undefined) await take.locator('[name="foodDays"]').fill(String(days));
  await take.locator('button[data-action="ok"]').click();
  await expect(take).toHaveCount(0);
}

/** @type {(judge: Page, win: Locator) => Promise<void>} Let the day posted at a market pass. */
async function dayWorked(judge, win) {
  const waiting = win.locator('[data-action="ventureCancel"]');
  await expect(waiting).toHaveCount(1);
  await advanceDay(judge);
  await expect(waiting).toHaveCount(0, { timeout: 60_000 });
}

/** @type {(judge: Page, market: string, trader: string) => Promise<Locator>} Open a market's Ventures tab for one trader, on the Judge's seat. */
async function deskFor(judge, market, trader) {
  const win = await openSheet(judge, market);
  await tab(win, "ventures");
  await pickFrom(win.locator('[data-tab="ventures"] [data-trade-trader]'), trader);
  return win;
}

/** @type {(judge: Page, win: Locator, cargo?: number) => Promise<string>} Pass the market's gate with room for so many stone, a day's work; what the entry form said of it first. */
async function enter(judge, win, cargo = 0) {
  const room = win.locator('[data-entry="otherSt"]');
  if (cargo) {
    await room.fill(String(cargo));
    await expect(win.locator('[data-entry-live="quote"]')).toContainText(label("ACKS-MARKETS.ventures.desk.stone", { n: cargo }));
  }
  await win.locator('[data-entry-fold="counts"] > summary').click();
  const said = await win.locator('[data-entry-live="quote"]').innerText();
  await win.locator('[data-action="ventureEnter"]').click();
  await dayWorked(judge, win);
  await expect(win.locator('[data-action="ventureAssess"]')).toBeVisible();
  return said.replaceAll(/\s+/gu, " ").trim();
}

/** @type {(win: Locator) => Promise<void>} Out by the gate again, so the trader may go on to the next market. */
async function leave(win) {
  await win.locator("[data-ask]").filter({ hasText: label("ACKS-MARKETS.ventures.leave") }).click();
  await win.locator('[data-action="ventureLeave"]').click();
  await expect(win.locator('[data-action="ventureAssess"]')).toHaveCount(0);
  await shut(win);
}

/** @type {(judge: Page, visit: { market: string, trader: string }) => Promise<void>} Have a trader enter a market and assess it, every die at its highest, a day each. */
export async function assessAt(judge, { market, trader }) {
  const win = await deskFor(judge, market, trader);
  await enter(judge, win);
  await helpers.rig(judge, 0);
  await win.locator('[data-action="ventureAssess"]').click();
  await dayWorked(judge, win);
  await leave(win);
}

/** @type {(judge: Page, visit: { market: string, trader: string }) => Promise<Record<string, string>>} What each good's row says on a market's Goods page for a trader who has not entered, by the good. */
export async function goodsAt(judge, { market, trader }) {
  const win = await deskFor(judge, market, trader);
  await win.locator('[data-venture-view="goods"]').click();
  await win.locator('[data-goods-scope="all"]').click();
  const rows = await win.locator("[data-good-row]").evaluateAll((all) => all.map((row) => /** @type {[string, string]} */ ([row.getAttribute("data-good-row") ?? "", row.firstElementChild?.textContent.replaceAll(/\s+/gu, " ").trim() ?? ""])));
  await shut(win);
  return Object.fromEntries(rows);
}

/** @type {(page: Page, uuid: string, category: string) => Promise<string>} What a good's demand comes to at a market, as its own Demand page says it; empty where it has none. */
export async function demandAt(page, uuid, category) {
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="demand"]').click();
  const value = await sheet.locator(`[data-demand="${category}"]`).inputValue();
  await shut(sheet);
  return value;
}

/** @type {(page: Page, name: string) => Promise<void>} Pick a route between markets by its name on the open window's list, and turn to its Demand page. */
export async function pickRoute(page, name) {
  await turnTo(page, "all");
  await pane(page, "all").getByRole("button", { name, exact: true }).first().click();
  await turnTo(page, "demand");
}

/**
 * Take a trader through a market's gate and ask after one good, a day each, on the Judge's seat, and read what the Goods page then says:
 * each good's demand, price and standing with what its figures are made of, and the offer on the one asked for.
 * @param {Page} judge
 * @param {{ market: string, trader: string, good: string, cargo?: number }} visit `cargo` the stone the trader has room for
 * @returns {Promise<{ rows: string[][], offer: string, entry: string }>}
 */
export async function tradeAt(judge, { market, trader, good, cargo }) {
  const win = await deskFor(judge, market, trader);
  const entry = await enter(judge, win, cargo);
  // A big market's page may still be drawing after the day's work.
  await helpers.pressIt(win.locator('[data-venture-view="goods"]'));
  await helpers.pressIt(win.locator('[data-goods-scope="all"]'));
  await helpers.pressIt(win.locator(`[data-good-row="${good}"] [data-action="ventureSolicit"]`));
  await dayWorked(judge, win);
  const [desk, pick] = [win.locator(`[data-good="${good}"]`), win.locator(`[data-good-pick="${good}"]`)];
  await expect(desk.or(pick).first()).toBeVisible();
  if (await pick.count()) await pick.click();
  await expect(desk).toBeVisible();
  const rows = await win.locator("[data-good-row]").evaluateAll((all) => all.map((row) => [...row.children].slice(0, 6).map((cell) => `${cell.textContent.replaceAll(/\s+/gu, " ").trim()} ${cell.getAttribute("data-tooltip-text") ?? ""}`)));
  const offer = await desk.evaluate((el) => `${el.textContent.replaceAll(/\s+/gu, " ").trim()} ${el.getAttribute("data-buy-cp")} ${el.getAttribute("data-sell-cp")}`);
  await leave(win);
  return { rows, offer, entry };
}

/** @type {(page: Page, market: string, route?: string) => Promise<void>} Open a market's route from its Demand page, by its id or else the first it lists, on the routes window's Demand page. */
export async function openRoute(page, market, route) {
  const sheet = await openSheet(page, market);
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="demand"]').click();
  await sheet.locator(`[data-route="open"]${route ? `[data-id="${route}"]` : ""}`).first().click();
  await expect(pane(page, "demand")).toBeVisible();
}

/** @type {(judge: Page, player: Page, trader: string) => Promise<void>} Open the routes window on a player's seat from the Trade tab of their own trader, on the first route it lists. */
export async function openAsTrader(judge, player, trader) {
  const mine = await openSheet(judge, trader);
  await headerMenu(mine, label("ACKS-MARKETS.trader.menuOff"));
  await shut(mine);
  const sheet = await openSheet(player, trader);
  await tab(sheet, "trade");
  await sheet.locator('[data-action="traderView"][data-view="holdings"]').click();
  await opens(sheet.locator('[data-action="traderRoutes"]'));
  await turnTo(player, "all");
  await pane(player, "all").locator('button[data-action="pickRoute"]').first().click();
}

/** @type {(name: string, tokens: { actorId: string, x: number, y: number }[], lines?: { points: number[][], flags: object }[]) => object} the data of a map of six-mile squares with markets on it and roads or rivers drawn through it, whole from its first moment, as a book's map comes into a world */
export const mapWith = (name, tokens, lines = []) => ({
  name, width: 1200, height: 800, padding: 0, ownership: { default: OBSERVER }, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false,
  tokens: tokens.map((token) => ({ actorLink: true, ...token })),
  walls: lines.flatMap(({ points, flags }) => points.slice(1).map((point, at) => ({ c: [...(points[at] ?? point), ...point], move: 0, sight: 0, light: 0, sound: 0, flags: { "acks-extras": flags } }))),
});
