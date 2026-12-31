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
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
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
 * @property {(control: Locator, button?: "left" | "right") => Promise<void>} pressIt
 */
const { expect, pickFrom, shownPage, trading } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, coin, advanceDay, advanceMonths, stored, playerIds, person, wholeOf, indexRows, blocked, pressIt } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "the venturer's batches 1 to 4, their checks by hand" } };
const LOCATION = "acks-extras.location";
const GOODS = "system.market.goods";
const ERROR_PREFIX = "ACKS-MARKETS.trade.error";
const CLASS = 4;
const [OBSERVER, OWNER] = [2, 3];
/** Past any demand a book prints, to either side. */
const EXTREME = 9;
/** An impact no cargo earns. */
const HUGE = 1000;

/** @typedef {{ town: Made, trader: Person, tag: string, seat: string }} Market */

/** @type {(seats: Seats, goods?: object, more?: object) => Promise<Market>} A market the player reads, and the player's trader with coin, standing in it on a map. */
async function market({ judge, ledger }, goods, more = {}) {
  const tag = tagOf();
  const { player: seat } = await playerIds(judge);
  const trader = await person(ledger, `Marcus ${tag}`, { gp: 20_000, owners: { [seat]: OWNER } });
  const town = await ledger.create("Actor", { name: `Reed harbor ${tag}`, type: LOCATION, ownership: { default: OBSERVER }, system: { market: { marketClassOverride: CLASS, urbanFamilies: 1000, ...(goods ? { goods } : {}), ...more } } });
  await trading.mapOf(ledger, [town, trader.actor], 0);
  return { town, trader, tag, seat };
}

/** @type {(page: Page, at: Market, view?: string) => Promise<Locator>} A seat's Ventures tab of a market, acting as the trader. */
async function ventures(page, { town, trader, tag }, view = "") {
  const win = await openSheet(page, town.uuid);
  await tab(win, "ventures");
  // A player with one trader to act as is offered no choice.
  const actingAs = win.locator('[data-tab="ventures"] [data-trade-trader]');
  if (await actingAs.count()) await pickFrom(actingAs, trader.uuid);
  await expect(shownPage(win)).toContainText(label("ACKS-MARKETS.ventures.desk.intro", { name: `Marcus ${tag}` }));
  if (view) await win.locator(`[data-venture-view="${view}"]`).click();
  return win;
}

/** @typedef {"left" | "right"} Button */
/** @type {(win: Locator, act: string, fields: Record<string, string | number>, button?: Button) => Promise<{ form: Locator, ok: Locator }>} Open the form that begins a holding and fill it in. */
async function filled(win, act, fields, button = "left") {
  const form = await opens(win.locator(`[data-holdings-desk] [data-holding="${act}"]`), button);
  for (const [name, value] of Object.entries(fields)) await form.locator(`[name="${name}"]`).fill(String(value));
  return { form, ok: form.locator('[data-action="ok"], button[type="submit"]').last() };
}

/** @type {(win: Locator, act: string, fields: Record<string, string | number>) => Promise<void>} Fill in and send the form that begins a holding. */
async function begin(win, act, fields) {
  const { form, ok } = await filled(win, act, fields);
  await ok.click();
  await expect(form).toHaveCount(0);
}

/** @type {(win: Locator, act: string, fields: Record<string, string | number>, why: string) => Promise<void>} A player's form over a limit: its button is grey, says why beside it, and neither press sends it. */
async function refused(win, act, fields, why) {
  const { form, ok } = await filled(win, act, fields);
  await expect(ok).toHaveAttribute("aria-disabled", "true");
  await expect(form.getByRole("status")).toContainText(why);
  await pressIt(ok);
  await pressIt(ok, "right");
  await expect(form, "nothing is sent").toBeVisible();
  await shut(form);
}

/** @type {(win: Locator, act: string, fields: Record<string, string | number>, button?: Button) => Promise<void>} The Judge's form over a limit: grey to a click, sent by a right click. `button` opens it, the right one where its own press is grey as well. */
async function passed(win, act, fields, button = "left") {
  const { form, ok } = await filled(win, act, fields, button);
  await expect(ok).toHaveAttribute("aria-disabled", "true");
  await pressIt(ok);
  await expect(form).toBeVisible();
  await pressIt(ok, "right");
  await expect(form).toHaveCount(0);
}

/** @type {(seats: Seats, at: Market, load?: string) => Promise<Locator>} Bring the player's trader through the gate with a load declared. */
async function enter({ judge, player }, at, load = "400") {
  const win = await ventures(player, at);
  await win.locator('[data-entry="otherSt"]').fill(load);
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
  const goods = await indexRows(judge, "acks-extras.merchandise");
  if (goods.length === 0) blocked("needs import: the merchandise of the Revised Rulebook");
  // The first good the import marks as scarce, and the largest market it is scarce in (RR p. 374).
  let [good, scarceClass] = ["", 0];
  for (const row of goods) {
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, row.uuid));
    const { key, scarceIn } = /** @type {{ system: { key: string, scarceIn: boolean[] } }} */ (whole).system;
    if (!good && scarceIn.includes(true)) [good, scarceClass] = [key, scarceIn.indexOf(true) + 1];
  }
  expect(good, "a good offered only at an extreme of demand").not.toBe("");
  await advanceMonths(judge, 1);
  const at = await market(seats, undefined, { marketClassOverride: scarceClass });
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
  await desk.locator('[data-venture-view="goods"]').click();
  await desk.locator('[data-goods-scope="all"]').click();
  // So small a market opens a sliver of a stone a day: the Judge's board asks it at an impact that opens whole ones.
  const board = await opens(desk.locator(`[data-good-row="${good}"] [data-action="ventureSolicit"]`), "right");
  await board.locator('[name="useImpact"]').fill(String(HUGE));
  await board.locator('[data-action="ok"], button[type="submit"]').last().click();
  await stored(judge, uuid, `${GOODS}.actions.length`).toBe(2);
  await advanceDay(judge);
  await stored(judge, uuid, `${GOODS}.solicitations.0.scarce`).toBe(true);
  await desk.locator('[data-venture-view="demand"]').click();
  await setDemand(0);
  await win.locator('[data-venture-view="goods"]').click();
  await win.locator('[data-goods-scope="all"]').click();

  /** Set a purchase of one stone on a seat, and answer its button, grey at this demand. */
  const purchase = async (/** @type {Locator} */ on) => {
    const [picked, pick] = [on.locator(`[data-good="${good}"]`).first(), on.locator(`[data-good-pick="${good}"]`)];
    if (await pick.count()) await pick.click();
    await picked.locator('[data-offer-way][value="buy"]').click();
    await picked.locator('[data-offer="stones"]').fill("1");
    const button = picked.locator('[data-action="ventureTrade"]');
    await expect(button).toHaveAttribute("aria-disabled", "true");
    return button;
  };
  const purse = await coin(judge, at.trader.uuid);
  const press = await purchase(win);
  await press.hover();
  /** The refusal the grey button shows under the pointer, but for the good's own name. */
  const [before = "", after = ""] = label(`${ERROR_PREFIX}.scarceBuy`, { good: "|" }).split("|", 2);
  for (const words of [before.trim(), after.trim()]) await expect(player.locator("#tooltip")).toContainText(words);
  await pressIt(press);
  await pressIt(press, "right");
  expect(await coin(judge, at.trader.uuid)).toBe(purse);

  await desk.locator('[data-venture-view="goods"]').click();
  const terms = await opens(await purchase(desk), "right");
  await terms.locator('[data-action="ok"], button[type="submit"]').last().click();
  await expect.poll(() => coin(judge, at.trader.uuid), "the Judge trades it").toBeLessThan(purse);
  // The row is written once the coin has moved, and goes from the place to its ledger's journal.
  await expect.poll(async () => (await trading.traded(judge, uuid)).length, "the trade is in the ledger").toBeGreaterThan(0);
  await stored(judge, uuid, "system.market.marketLog.length").toBe(0);
  const trades = await trading.traded(judge, uuid);
  expect(trades, "the Judge's trade alone, none by the player's presses").toHaveLength(1);
  expect(await coin(judge, at.trader.uuid), "paid for once").toBe(purse + Math.round((trades[0] ?? 0) * 100));
});

test("a good opened by less than a stone a day gathers past the month's end until a stone can be bought @corpus", NEW, async ({ judge, player, ledger }) => {
  test.slow();
  const seats = { judge, player, ledger };
  const SMALLEST = 6;
  // The good that needs the fewest days, more than one, to open a stone here.
  let [good, daily] = ["", 0];
  for (const { uuid } of await indexRows(judge, "acks-extras.merchandise")) {
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, uuid));
    const { key, scarceIn, dailyStones, requiresPower } = /** @type {{ system: { requiresPower: string, key: string, scarceIn: boolean[], dailyStones: (number | null)[] } }} */ (whole).system;
    const here = Number(dailyStones[SMALLEST - 1]);
    if (!requiresPower && !scarceIn[SMALLEST - 1] && here < 1 && here > daily) [good, daily] = [key, here];
  }
  if (!good) blocked("needs import: the merchandise of the Revised Rulebook");
  await advanceMonths(judge, 1);
  const at = await market(seats, undefined, { marketClassOverride: SMALLEST });
  const win = await enter(seats, at, "1");
  await win.locator('[data-venture-view="goods"]').click();
  await win.locator('[data-goods-scope="all"]').click();
  const row = win.locator(`[data-good-row="${good}"]`);
  const pick = win.locator(`[data-good-pick="${good}"]`);
  const solicit = async (/** @type {number} */ days) => {
    await row.locator('[data-action="ventureSolicit"]').click();
    await advanceDay(judge);
    await expect(row).toContainText(label("ACKS-MARKETS.ventures.desk.stone", { n: Math.round(daily * days * 100) / 100 }));
  };
  await solicit(1);
  await expect(row).toContainText(label("ACKS-MARKETS.goods.gathering"));
  await expect(pick).toHaveCount(0);

  await advanceMonths(judge, 1);
  await stored(judge, at.town.uuid, `${GOODS}.ventures.length`).toBe(2);
  await expect(row).toContainText(label("ACKS-MARKETS.goods.gathering"));
  const needed = Math.ceil(1 / daily);
  for (let days = 2; days <= needed; days += 1) await solicit(days);

  // The one good open to trade is picked with no press.
  await expect(row).toContainText(label("ACKS-MARKETS.goods.picked"));
  const picked = win.locator(`[data-good="${good}"]`).first();
  await picked.locator('[data-offer-way][value="buy"]').click();
  await expect(picked.locator('[data-offer="stones"]')).toHaveAttribute("max", "1");
  await picked.locator('[data-action="ventureTrade"]').click();
  await stored(judge, at.trader.uuid, "items.length").toBeGreaterThan(0);
  await expect(pick).toHaveCount(0);
  await expect(row).toContainText(label("ACKS-MARKETS.ventures.desk.stone", { n: Math.round((daily * needed - 1) * 100) / 100 }));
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
  const withdraw = player.locator(`[data-action="ventureCancel"][data-action-id="${first.id}"]`);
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
  await refused(win, "rent", { stones: MUCH }, label(`${ERROR_PREFIX}.noWarehouseSpace`, { remaining: "|" }).split("|", 2)[0]?.trim() ?? "");
  await stored(judge, uuid, `${GOODS}.warehouses.length`).toBe(0);
  await begin(win, "rent", { stones: 1 });
  await stored(judge, uuid, `${GOODS}.warehouses.length`).toBe(1);

  // Nobody without the power is offered a loan at all.
  await expect(win.locator('[data-holding="borrow"]')).toHaveCount(0);
  const desk = await ventures(judge, at, "holdings");
  await passed(desk, "rent", { stones: MUCH, rent: 1 });
  await stored(judge, uuid, `${GOODS}.warehouses.1.stones`).toBe(MUCH);
  const purse = await coin(judge, at.trader.uuid);
  const lends = desk.locator('[data-holding="borrow"]');
  await expect(lends).toHaveAttribute("aria-disabled", "true");
  await expect(lends).toHaveAttribute("data-tooltip-text", new RegExp(label(`${ERROR_PREFIX}.noCapitalPower`, { name: "|" }).split("|", 2)[1]?.trim().replaceAll(".", "\\.") ?? "", "u"));
  await passed(desk, "borrow", { loan: MUCH, loanRate: 2 }, "right");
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
  await refused(win, "borrow", { loan: 9_000_000 }, label(`${ERROR_PREFIX}.noCapital`, { remaining: "|" }).split("|", 2)[0]?.trim() ?? "");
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
  const press = (/** @type {string} */ id, /** @type {number} */ yes) => desk.locator(`[data-carriage="answer"][data-offer="${id}"][data-yes="${yes}"]`);
  const answer = (/** @type {string} */ id, /** @type {number} */ yes) => press(id, yes).click();
  const at = (/** @type {number} */ n) => `${GOODS}.trips.0.offers.${n}`;

  await answer("reedoffer0000001", 1);
  await stored(judge, town.uuid, `${at(0)}.state`).toBe("agreed");
  await stored(judge, town.uuid, `${at(0)}.amount`).toBe(ASKED);
  await answer("reedoffer0000002", 0);
  await stored(judge, town.uuid, `${at(1)}.state`).toBe("agreed");
  await stored(judge, town.uuid, `${at(1)}.amount`).toBe(LESS);
  // Whether proof nobody's own record gives is good is the Judge's to say: grey for the player, a plain press for the Judge.
  const theirs = await ventures(player, { ...draft, town }, "carriage");
  const shown = theirs.locator('[data-carriage="answer"][data-offer="reedoffer0000003"][data-yes="1"]');
  await expect(shown).toHaveAttribute("aria-disabled", "true");
  await pressIt(shown);
  await pressIt(shown, "right");
  await stored(judge, town.uuid, `${at(2)}.state`).toBe("proof");
  const proven = press("reedoffer0000003", 1);
  await expect(proven).not.toHaveAttribute("aria-disabled", "true");
  await proven.click();
  await stored(judge, town.uuid, `${at(2)}.state`).toBe("agreed");
  // With no proof to give they ask for assurances instead.
  await answer("reedoffer0000004", 0);
  await stored(judge, town.uuid, `${at(3)}.state`).toBe("asked");
  await stored(judge, town.uuid, `${at(3)}.amount`).toBe(ASKED);
});
