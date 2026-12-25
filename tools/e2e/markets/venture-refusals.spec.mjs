// @ts-check
/**
 * What a market refuses a trader and lets the Judge do: goods offered only at
 * an extreme of demand, more warehouse than it has to let, a loan to somebody
 * with no power to raise one or past what it has left. Beside them the days a
 * trader queues, one after the other, and what shippers ask before they agree.
 * Every figure is the test's own. owner-asked: "Why are there any of these
 * left?" (the checks by hand, 2026-12-25).
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ actor: Made, row: Made | null, uuid: string }} Person */
/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 * @property {(ledger: Ledger, name: string, said?: { gp?: number | null, owners?: Record<string, number> }) => Promise<Person>} person
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, type: string) => Promise<Row[]>} indexRows
 * @property {(why: string) => never} blocked
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, coin, advanceDay, advanceMonths, stored, playerIds, person, wholeOf, indexRows, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "the venturer's batches 1 to 4, their checks by hand" } };
const LOCATION = "acks-extras.location";
const GOODS = "system.market.goods";
const ERROR_PREFIX = "ACKS-MARKETS.trade.error";
const CLASS = 4;
const [OBSERVER, OWNER] = [2, 3];
/** Past any demand a book prints, to either side. */
const EXTREME = 9;

/** @typedef {{ town: Made, trader: Person, tag: string, seat: string }} Market */

/** @type {(seats: Seats, goods?: object, more?: object) => Promise<Market>} A market the player reads, and the player's trader with coin. */
async function market({ judge, ledger }, goods = {}, more = {}) {
  const tag = tagOf();
  const { player: seat } = await playerIds(judge);
  const trader = await person(ledger, `Marcus ${tag}`, { gp: 20_000, owners: { [seat]: OWNER } });
  const town = await ledger.create("Actor", { name: `Reed harbor ${tag}`, type: LOCATION, ownership: { default: OBSERVER }, system: { market: { marketClassOverride: CLASS, urbanFamilies: 1000, goods, ...more } } });
  return { town, trader, tag, seat };
}

/** @type {(page: Page, at: Market, view?: string) => Promise<Locator>} A seat's Ventures tab of a market, acting as the trader. */
async function ventures(page, { town, trader }, view = "") {
  const win = await openSheet(page, town.uuid);
  await tab(win, "ventures");
  await pickFrom(win.locator('[data-tab="ventures"] [data-trade-trader]'), trader.uuid);
  if (view) await win.locator(`[data-venture-view="${view}"]`).click();
  return win;
}

/** @type {(page: Page, words: string) => Promise<void>} */
const told = (page, words) => expect(page.locator("#notifications").getByText(words).last()).toBeVisible();

/** @type {(win: Locator, act: string, fields: Record<string, string | number>) => Promise<void>} Fill in and send the form that begins a holding. */
async function begin(win, act, fields) {
  const form = await opens(win.locator(`[data-holdings-desk] [data-holding="${act}"]`));
  for (const [name, value] of Object.entries(fields)) await form.locator(`[name="${name}"]`).fill(String(value));
  await form.locator('[data-action="ok"], button[type="submit"]').last().click();
  await expect(form).toHaveCount(0);
}

/** @type {(seats: Seats, at: Market) => Promise<Locator>} Bring the player's trader through the gate with a load declared. */
async function enter({ judge, player }, at) {
  const win = await ventures(player, at);
  await win.locator('[data-entry="otherSt"]').fill("400");
  await win.locator('[data-entry="otherSt"]').press("Tab");
  const press = win.locator('[data-action="ventureEnter"]');
  if (await press.isDisabled()) blocked("needs import: the Mercantile rules of the Revised Rulebook");
  await press.click();
  await stored(judge, at.town.uuid, `${GOODS}.actions.length`).toBe(1);
  await advanceDay(judge);
  await stored(judge, at.town.uuid, `${GOODS}.ventures.0.entered`).toBe(true);
  return win;
}

test("goods offered only at an extreme of demand are refused a trader at an ordinary one, and the Judge may trade them @corpus", NEW, async ({ judge, player, ledger }) => {
  test.slow();
  const seats = { judge, player, ledger };
  // The first good the import marks as scarce in this class.
  let good = "";
  for (const { uuid } of await indexRows(judge, "acks-extras.merchandise")) {
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, uuid));
    const { key, scarceIn } = /** @type {{ system: { key: string, scarceIn: boolean[] } }} */ (whole).system;
    if (scarceIn[CLASS - 1]) good ||= key;
  }
  if (!good) blocked("needs import: the merchandise of the Revised Rulebook");
  await advanceMonths(judge, 1);
  const at = await market(seats);
  const { uuid } = at.town;
  const win = await enter(seats, at);

  const desk = await ventures(judge, at, "demand");
  const demand = desk.locator(`[data-demand="${good}"]`);
  const setDemand = async (/** @type {number} */ to) => {
    await demand.fill(String(to));
    await demand.press("Tab");
    await expect(demand).toHaveValue(String(to));
  };
  await setDemand(-EXTREME);
  await win.locator('[data-venture-view="goods"]').click();
  await win.locator('[data-goods-scope="all"]').click();
  await win.locator(`[data-good-row="${good}"] [data-action="ventureSolicit"]`).click();
  await stored(judge, uuid, `${GOODS}.actions.length`).toBe(2);
  await advanceDay(judge);
  await stored(judge, uuid, `${GOODS}.solicitations.0.scarce`).toBe(true);
  await setDemand(0);

  /** Trade the good one way on a seat. */
  const trade = async (/** @type {Locator} */ on, /** @type {string} */ way) => {
    const [picked, pick] = [on.locator(`[data-good="${good}"]`).first(), on.locator(`[data-good-pick="${good}"]`)];
    if (await pick.count()) await pick.click();
    await picked.locator(`[data-offer-way][value="${way}"]`).click();
    await picked.locator('[data-offer="stones"]').fill("1");
    await picked.locator('[data-action="ventureTrade"]').click();
  };
  const purse = await coin(judge, at.trader.uuid);
  await trade(win, "buy");
  /** The refusal, but for the good's own name. */
  const [before = "", after = ""] = label(`${ERROR_PREFIX}.scarceBuy`, { good: "|" }).split("|", 2);
  await told(seats.player, before.trim());
  await told(seats.player, after.trim());
  expect(await coin(judge, at.trader.uuid)).toBe(purse);

  await desk.locator('[data-venture-view="goods"]').click();
  await trade(desk, "buy");
  await expect.poll(() => coin(judge, at.trader.uuid), "the Judge trades it").toBeLessThan(purse);
});

test("two days posted for one trader follow one another, and the second moves up as the first is withdrawn @corpus", NEW, async ({ judge, player, ledger }) => {
  test.slow();
  const seats = { judge, player, ledger };
  await advanceMonths(judge, 1);
  const at = await market(seats);
  const { uuid } = at.town;
  const win = await enter(seats, at);
  await win.locator('[data-venture-view="goods"]').click();
  await win.locator('[data-goods-scope="all"]').click();
  for (const n of [2, 3]) {
    await win.locator('[data-good-row] [data-action="ventureSolicit"]').first().click();
    await stored(judge, uuid, `${GOODS}.actions.length`).toBe(n);
  }
  const queue = async () => {
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, uuid));
    return /** @type {{ system: { market: { goods: { actions: { id: string, resolveTime: number, status: string }[] } } } }} */ (whole).system.market.goods.actions.slice(1);
  };
  const [first, second] = await queue();
  if (!first || !second) throw new Error("two days were posted");
  expect(second.resolveTime, "one day after the other").toBe(first.resolveTime + 86_400);

  // Withdrawn from "Needs you now", past its own question.
  const withdraw = win.locator(`[data-action="ventureCancel"][data-action-id="${first.id}"]`);
  await win.locator("tr").filter({ has: withdraw }).locator("[data-ask]").click();
  await withdraw.click();
  await expect.poll(async () => (await queue()).map(({ status }) => status)).toEqual(["cancelled", "pending"]);
  expect((await queue())[1]?.resolveTime, "the second day begins now").toBe(first.resolveTime);
});

test("a market lets a trader no more space than it has, and lends to nobody without the power: the Judge goes past both @corpus", NEW, async ({ judge, player, ledger }) => {
  const seats = { judge, player, ledger };
  const at = await market(seats);
  const { uuid } = at.town;
  const MUCH = 900_000;
  const win = await ventures(player, at, "holdings");
  if (await win.locator('[data-holding="rent"]').count() === 0) blocked("needs import: the warehouses of the Revised Rulebook");
  await begin(win, "rent", { stones: MUCH });
  await told(player, label(`${ERROR_PREFIX}.noWarehouseSpace`, { remaining: "|" }).split("|", 2)[0]?.trim() ?? "");
  await stored(judge, uuid, `${GOODS}.warehouses.length`).toBe(0);
  await begin(win, "rent", { stones: 1 });
  await stored(judge, uuid, `${GOODS}.warehouses.length`).toBe(1);

  // Nobody without the power is offered a loan at all.
  await expect(win.locator('[data-holding="borrow"]')).toHaveCount(0);
  const desk = await ventures(judge, at, "holdings");
  await begin(desk, "rent", { stones: MUCH, rent: 1 });
  await stored(judge, uuid, `${GOODS}.warehouses.1.stones`).toBe(MUCH);
  const purse = await coin(judge, at.trader.uuid);
  await begin(desk, "borrow", { loan: MUCH, loanRate: 2 });
  await stored(judge, uuid, `${GOODS}.loans.0.monthlyCp`).toBe(MUCH * 2);
  await expect.poll(() => coin(judge, at.trader.uuid)).toBe(purse + MUCH * 100);
});

test("a character with the power to raise capital borrows what the market has left and no more @corpus", NEW, async ({ judge, player, ledger }) => {
  const seats = { judge, player, ledger };
  const power = (await indexRows(judge, "ability")).find(({ name }) => name === "Access to Capital");
  if (!power) blocked("needs import: the Venturer's powers");
  const at = await market(seats);
  /** @type {unknown} */
  const held = JSON.parse(await wholeOf(judge, power?.uuid ?? ""));
  await ledger.create("Item", /** @type {object} */ (held), { parent: at.trader.uuid });
  const win = await ventures(player, at, "holdings");
  if (await win.locator('[data-holding="borrow"]').count() === 0) blocked("needs import: the capital rules of the Revised Rulebook");
  await begin(win, "borrow", { loan: 9_000_000 });
  await told(player, label(`${ERROR_PREFIX}.noCapital`, { remaining: "|" }).split("|", 2)[0]?.trim() ?? "");
  await stored(judge, at.town.uuid, `${GOODS}.loans.length`).toBe(0);
  await begin(win, "borrow", { loan: 10, pledge: "Reed kiln" });
  await stored(judge, at.town.uuid, `${GOODS}.loans.0.pledge`).toBe("Reed kiln");
  await begin(win, "borrow", { loan: 10 });
  /** @type {unknown} */
  const whole = JSON.parse(await wholeOf(judge, at.town.uuid));
  const [pledged, open] = /** @type {{ system: { market: { goods: { loans: { monthlyCp: number }[] } } } }} */ (whole).system.market.goods.loans;
  expect(pledged?.monthlyCp, "a pledge lowers the interest").toBeLessThan(open?.monthlyCp ?? 0);
});

test("shippers who want assurances or proof agree in full to one, and for less without it @corpus", NEW, async ({ judge, player, ledger }) => {
  const seats = { judge, player, ledger };
  const [ASKED, LESS] = [40, 20];
  const draft = await market(seats);
  const harbor = await seats.ledger.create("Actor", { name: `Sedge harbor ${draft.tag}`, type: LOCATION, system: { market: { marketClassOverride: CLASS } } });
  const offer = (/** @type {string} */ id, /** @type {string} */ state) => ({ id, kind: "shippers", actorUuid: draft.trader.uuid, amount: ASKED, less: LESS, state });
  const offers = [offer("reedoffer0000001", "asked"), offer("reedoffer0000002", "asked"), offer("reedoffer0000003", "proof"), offer("reedoffer0000004", "proof")];
  const trip = { id: "reedtrip00000001", actorUuid: draft.trader.uuid, destination: "Sedge harbor", destinationUuid: harbor.uuid, destClass: CLASS, miles: { road: 24 }, departTime: 9e12, offers };
  const town = await seats.ledger.create("Actor", { name: `Reed quay ${draft.tag}`, type: LOCATION, system: { market: { marketClassOverride: CLASS, goods: { trips: [trip] } } } });
  const desk = await ventures(judge, { ...draft, town }, "carriage");
  if (await desk.locator("[data-trip-row]").count() === 0) blocked("needs import: the carriage rules of the Revised Rulebook");
  await expect(desk.getByText(label("ACKS-MARKETS.carriage.wantsAssurances", { amount: "" }).trim()).first()).toBeVisible();
  const answer = (/** @type {string} */ id, /** @type {number} */ yes) => desk.locator(`[data-carriage="answer"][data-offer="${id}"][data-yes="${yes}"]`).click();
  const at = (/** @type {number} */ n) => `${GOODS}.trips.0.offers.${n}`;

  await answer("reedoffer0000001", 1);
  await stored(judge, town.uuid, `${at(0)}.state`).toBe("agreed");
  await stored(judge, town.uuid, `${at(0)}.amount`).toBe(ASKED);
  await answer("reedoffer0000002", 0);
  await stored(judge, town.uuid, `${at(1)}.state`).toBe("agreed");
  await stored(judge, town.uuid, `${at(1)}.amount`).toBe(LESS);
  await answer("reedoffer0000003", 1);
  await stored(judge, town.uuid, `${at(2)}.state`).toBe("agreed");
  // With no proof to give they ask for assurances instead.
  await answer("reedoffer0000004", 0);
  await stored(judge, town.uuid, `${at(3)}.state`).toBe("asked");
  await stored(judge, town.uuid, `${at(3)}.amount`).toBe(ASKED);
});
