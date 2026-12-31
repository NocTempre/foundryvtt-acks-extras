// @ts-check
/**
 * What a gladiator school's contests come to at the table, each a case somebody
 * who knew only the books and the guide thought would break: every result of the
 * throw, a school nobody keeps, a purse that cannot pay, a bargain, a sponsor's
 * money, the crowd's shame and its silence, one fighter in two schools, a
 * fighter who dies, is deleted or changes keeper with a contest waiting, and
 * the year's count. Every document is the test's own.
 */
// owner-asked: "For clarity the must pass list includes antagonistic tests"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(win: Locator, id: string) => Promise<unknown>} tab
 * @property {(win: Locator) => Locator} shownPage
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page, uuid: string, data: object) => Promise<string>} refusedWrite
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {typeof import("../by-hand-school.mjs")} ring
 * @property {typeof import("../school-kit.mjs")} yard
 */
const { expect, stage } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, opens, card, shownPage, stored, tab, removeDoc, cardsHolding, ring, yard } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "the antagonist's cases on contests, which only a reading of the code answered" } };
const NOBODY = Object.freeze({ id: "", uuid: "", name: "" });
const DAY = 86_400;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.school.${key}`, data);
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const G = (key, data) => label(`ACKS-LOCATION.games.${key}`, data);
const { askCrowd, board, dropBout, pressTitle, gamesOf, holds, keep, nameWinner, pageOf, purseOf, putOn, rentOut, ringOf, schoolOf, sendTo, setTerm } = yard;

/**
 * Two schools of one town with a fighter each, one with a level and one without, and a sponsor for the town's games.
 * @param {Ledger} ledger
 * @param {{ says?: string, gp?: number, own?: number, system?: Record<string, unknown> }} [more] `says` is what the crowd's every throw means, `gp` the coin of the plain fighter's keeper, `own` what players hold of the sponsor
 */
async function townOf(ledger, { says = "shamed", gp = 200, own = 0, system = {} } = {}) {
  const table = await ledger.create("RollTable", { name: "Reed crowd", formula: "1d1", replacement: true, results: [{ type: "text", description: "Boos", range: [1, 1] }] });
  const patron = await purseOf(ledger, "Reed patron", 500, own);
  const place = await ringOf(ledger, { games: { crowd: { tableUuid: table.uuid, map: [{ at: 1, verdict: says }] }, sponsoring: { plan: { who: patron.uuid } } } });
  const seat = { seatUuid: place.uuid };
  const veteran = await schoolOf(ledger, [{ worth: 100 }], { level: 1, terms: { rentVeteran: 80 }, system: seat });
  const plain = await schoolOf(ledger, [{}], { gp, system: { ...seat, ...system } });
  return { patron, place, veteran, plain };
}

test("each result of a rented contest's throw does what the terms say of it", NEW, async ({ judge, ledger }) => {
  // The last of each band and the first past it.
  const throws = /** @type {const} */ ([
    ["the last that slays", 3, false, "slain", 50], ["the first that only beats", 4, false, "lost", 50],
    ["the last that beats", 6, false, "lost", 50], ["the first that wins", 7, false, "won", 40],
    ["to the death, the last that slays", 5, true, "slain", 100], ["to the death, the first that wins", 6, true, "won", 80],
  ]);
  const { house, keeper, fighters } = await schoolOf(ledger, throws.map(() => ({})), { terms: { slain: 3, lost: 6, slainDeath: 5, deathTimes: 2 } });
  const win = await pageOf(judge, house);
  for (const [i, [what, face, death, fate, gp]] of throws.entries()) {
    await stage(what, async () => {
      await tab(win, "terms");
      await setTerm(judge, win, house, "fateRoll", `1d1 + ${face - 1}`);
      await tab(win, "yard");
      const { uuid } = fighters[i] ?? NOBODY;
      await rentOut(win, uuid, { death });
      await holds(judge, keeper, 200 + throws.slice(0, i).map((one) => one[4]).reduce((/** @type {number} */ sum, one) => sum + one, gp));
      await stored(judge, house.uuid, `system.school.fighters.${i}.state`).toBe(fate === "slain" ? "dead" : "ready");
      const panel = await ring.pickFighter(win, uuid);
      await expect(panel).toContainText(L("record", fate === "won" ? { won: 1, lost: 0 } : { won: 0, lost: 1 }));
    });
  }
  await tab(win, "money");
  // Six rents, and a prize for each of the two who won.
  await expect(win.locator("[data-money]")).toHaveCount(throws.length + 2);
});

test("a school nobody keeps counts its contests and leaves the coin to the hand", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{}], { kept: false });
  const win = await pageOf(judge, house);
  await rentOut(win, wren.uuid, { fate: "won" });
  const said = await card(judge, L("fate.won"));
  await expect(said).toContainText(house.name);
  await expect(said).toContainText(L("byHand"));
  await expect(win.locator("[data-fighter]")).toContainText(L("record", { won: 1, lost: 0 }));
  await holds(judge, keeper, 200);
  await tab(win, "money");
  await expect(shownPage(win)).toContainText(L("noKeeper"));
});

test("a prize the purse cannot pay is said and left owed, and a rent comes in before its prize", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{}], { gp: 0 });
  const win = await pageOf(judge, house);
  await rentOut(win, wren.uuid, { rent: 0, prize: 10, fate: "won" });
  const said = await card(judge, L("prizeOut", { gp: 10 }));
  await expect(said).toContainText(house.name);
  await expect(said).toContainText(L("byHand"));
  await holds(judge, keeper, 0);
  await rentOut(win, wren.uuid, { fate: "won" });
  await holds(judge, keeper, 40);
});

test("a rent bargained down for a town's games leaves the prize whole, and the prize can be changed too", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY, heron = NOBODY] } = await schoolOf(ledger, [{}, {}], { terms: { deathTimes: 2 } });
  const place = await ringOf(ledger);
  const win = await pageOf(judge, house);
  await sendTo(win, wren.uuid, place, { death: true, rent: 70 });
  const games = await gamesOf(judge, place);
  await nameWinner(games, "a");
  // A fifth of the whole hundred, not of the seventy.
  await holds(judge, keeper, 250);
  await dropBout(games);
  await stored(judge, place.uuid, "system.games.card").toHaveLength(0);
  await sendTo(win, heron.uuid, place, { prize: 5 });
  await nameWinner(games, "a");
  await holds(judge, keeper, 295);
});

test("each school of a sponsored contest has its own fighter's rent and pays its own winner", NEW, async ({ judge, ledger }) => {
  const { patron, place, veteran, plain } = await townOf(ledger);
  const games = await putOn(judge, place, 400);
  await holds(judge, patron, 370);
  await nameWinner(games, { label: plain.fighters[0]?.name ?? "" });
  await holds(judge, veteran.keeper, 280);
  await holds(judge, plain.keeper, 240);
  // A decided contest is over: nothing decides it again, and taking it off hands nothing back.
  await expect(games.locator('[data-action="decideBout"]')).toHaveCount(0);
  await dropBout(games);
  await stored(judge, place.uuid, "system.games.card").toHaveLength(0);
  await holds(judge, patron, 370);
  for (const { house } of [veteran, plain]) await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
});

test("a beaten fighter slain in shame costs their school the rent, which goes to the sponsor", NEW, async ({ judge, ledger }) => {
  const { patron, place, veteran, plain } = await townOf(ledger);
  const games = await putOn(judge, place, 400);
  await nameWinner(games, { label: veteran.fighters[0]?.name ?? "" });
  // The veteran's eighty less a fifth of it.
  await holds(judge, veteran.keeper, 264);
  await holds(judge, plain.keeper, 250);
  await askCrowd(games);
  await stored(judge, plain.house.uuid, "system.school.fighters.0.state").toBe("dead");
  await holds(judge, plain.keeper, 200);
  await holds(judge, patron, 420);
  await holds(judge, veteran.keeper, 264);
});

test("a rent already spent when the crowd says shame is said to be owed, and no purse goes below nothing", NEW, async ({ judge, ledger }) => {
  const { patron, place, veteran, plain } = await townOf(ledger, { gp: 0, system: { paidTo: 0 } });
  const games = await putOn(judge, place, 400);
  await nameWinner(games, { label: veteran.fighters[0]?.name ?? "" });
  await holds(judge, plain.keeper, 50);
  const win = await pageOf(judge, plain.house, "money");
  await win.locator('[data-action="editPaidTo"]').click();
  await board(judge).locator('[name="ago"]').fill("40");
  await keep(board(judge));
  await tab(win, "terms");
  await setTerm(judge, win, plain.house, "upkeep", 1);
  await tab(win, "money");
  const bill = await opens(win.locator('[data-action="payMonth"]'), "right");
  await bill.locator('[name="upkeep"]').fill("50");
  await keep(bill);
  await holds(judge, plain.keeper, 0);
  await askCrowd(games);
  await stored(judge, plain.house.uuid, "system.school.fighters.0.state").toBe("dead");
  await expect(await card(judge, G("rentBackShort"))).toBeVisible();
  await holds(judge, plain.keeper, 0);
  await holds(judge, patron, 370);
});

test("a crowd undecided twice over spares the beaten, whose new nickname replaces the old", NEW, async ({ judge, ledger }) => {
  const { patron, place, veteran, plain } = await townOf(ledger, { says: "open" });
  const [wren = NOBODY] = plain.fighters;
  const win = await pageOf(judge, plain.house);
  const panel = await ring.pickFighter(win, wren.uuid);
  const own = await opens(panel.locator('[data-action="editFighter"]'));
  await own.locator('[name="nickname"]').fill("the Reed");
  await keep(own);
  await expect(panel).toContainText("the Reed");
  const games = await putOn(judge, place, 400);
  await nameWinner(games, { label: veteran.fighters[0]?.name ?? "" });
  // Nobody may decide in the crowd's place, so it is asked again at once.
  const named = await opens(games.locator('[data-action="askCrowd"]'));
  await stored(judge, place.uuid, "system.games.card.0.losers.0.verdict").toBe("grudged");
  await named.locator('[name="nickname"]').fill("the Rush");
  await keep(named);
  await expect(panel).toContainText("the Rush");
  await expect(panel).not.toContainText("the Reed");
  await stored(judge, plain.house.uuid, "system.school.fighters.0.state").toBe("ready");
  await holds(judge, plain.keeper, 250);
  await holds(judge, patron, 370);
});

test("a sponsor's money that does not go evenly round is never overspent, and an odd fighter stays home", NEW, async ({ judge, ledger }) => {
  const patron = await purseOf(ledger, "Reed patron", 500);
  const place = await ringOf(ledger, { games: { sponsoring: { plan: { who: patron.uuid } } } });
  /** @type {Awaited<ReturnType<typeof schoolOf>>[]} */
  const houses = [];
  for (let i = 0; i < 3; i += 1) houses.push(await schoolOf(ledger, [{}], { system: { seatUuid: place.uuid } }));
  // A third of a hundred and sixty each, which is one rent.
  const games = await putOn(judge, place, 160);
  await holds(judge, patron, 400);
  // The schools are written one after another, once the sponsor has paid.
  const booked = () => Promise.all(houses.map(async ({ house }) => /** @type {{ system: { school: { fighters: { booked: { bout: string } }[] } } }} */ (/** @type {unknown} */ (await ring.sourceOf(judge, house.uuid))).system.school.fighters.filter(({ booked: { bout } }) => bout).length));
  await expect.poll(async () => (await booked()).toSorted((one, other) => one - other)).toEqual([0, 1, 1]);
  await expect(games.locator('[data-action="decideBout"]')).toHaveCount(1);
});

test("a fighter in two schools is gone from both once slain, and has one year in both", NEW, async ({ judge, ledger }) => {
  const first = await schoolOf(ledger, [{}], { terms: { fightsYear: 1 } });
  const [wren = NOBODY] = first.fighters;
  const second = await schoolOf(ledger, [], { school: { fighters: [{ id: "reedfighter00009", uuid: wren.uuid, state: "ready" }] } });
  const win = await pageOf(judge, first.house);
  await rentOut(win, wren.uuid, { fate: "won" });
  for (const { house } of [first, second]) await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
  await rentOut(win, wren.uuid, { fate: "slain" });
  const other = await pageOf(judge, second.house);
  for (const at of [win, other]) await expect(at.locator('[data-zone="gone"]')).toContainText(wren.name);
  await expect(other.locator("[data-fighter]")).toContainText(L("record", { won: 1, lost: 1 }));
  await holds(judge, first.keeper, 290);
  await holds(judge, second.keeper, 200);
});

test("no dice are thrown for a fighter who died with a contest waiting, and it can be taken off", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY, heron = NOBODY] } = await schoolOf(ledger, [{}, {}]);
  const place = await ringOf(ledger);
  const win = await pageOf(judge, house);
  await sendTo(win, wren.uuid, place);
  const games = await gamesOf(judge, place);
  await ledger.create("ActiveEffect", { name: "Dead", statuses: ["dead"] }, { parent: wren.uuid });
  await expect(win.locator('[data-zone="gone"]')).toContainText(wren.name);
  const asked = await opens(games.locator('[data-action="decideBout"]'));
  await expect(asked).toContainText(G("winnerFallen"));
  await expect(asked.locator('select[name="winner"]')).toHaveValue("b");
  await expect(asked.locator('select[name="winner"] option')).toHaveCount(2);
  await asked.locator('[data-action="close"]').first().click();
  await dropBout(games);
  await stored(judge, place.uuid, "system.games.card").toHaveLength(0);
  await holds(judge, keeper, 200);
  await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(0);

  // One whom the contest itself killed has earned the rent, and no crowd is asked about them.
  await sendTo(win, heron.uuid, place);
  await ledger.create("ActiveEffect", { name: "Dead", statuses: ["dead"] }, { parent: heron.uuid });
  await pressTitle(games);
  const ruled = await opens(games.locator('[data-action="decideBout"]'));
  await keep(ruled);
  await stored(judge, house.uuid, "system.school.fighters.1.state").toBe("dead");
  await holds(judge, keeper, 250);
  await expect(games.locator('[data-action="askCrowd"]')).toHaveCount(0);
});

test("a fighter deleted with a contest waiting leaves the bill open and is fed no more, and none is let go before it", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{}, {}], { terms: { upkeep: 4 } });
  const place = await ringOf(ledger);
  const win = await pageOf(judge, house);
  await sendTo(win, wren.uuid, place);
  const panel = await ring.pickFighter(win, wren.uuid);
  const sale = await opens(panel.locator('[data-action="letGo"]'));
  await keep(sale);
  await expect(judge.locator("#notifications")).toContainText(L("refused.booked"));
  await stored(judge, house.uuid, "system.school.fighters").toHaveLength(2);
  await tab(win, "money");
  await expect(shownPage(win)).toContainText(L("eachOf", { n: 2, gp: 4 }));
  await removeDoc(judge, wren.uuid);
  await expect(shownPage(win)).toContainText(L("eachOf", { n: 1, gp: 4 }));
  const games = await gamesOf(judge, place);
  await expect(games).toContainText(wren.name);
  await dropBout(games);
  await stored(judge, place.uuid, "system.games.card").toHaveLength(0);
  await holds(judge, keeper, 200);
});

test("a school deleted with a contest waiting does not keep the sponsor's money", NEW, async ({ judge, ledger }) => {
  const { patron, place, veteran, plain } = await townOf(ledger);
  const games = await putOn(judge, place, 400);
  await holds(judge, patron, 370);
  await removeDoc(judge, plain.house.uuid);
  await dropBout(games);
  await stored(judge, place.uuid, "system.games.card").toHaveLength(0);
  await holds(judge, patron, 500);
  const win = await pageOf(judge, veteran.house);
  await expect(win.locator('[data-zone="ready"]')).toContainText(veteran.fighters[0]?.name ?? "");
});

test("a contest pays whoever keeps the school when it is decided, and the old keeper's player is shut out at once", NEW, async ({ judge, player, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY, heron = NOBODY], tag } = await schoolOf(ledger, [{}, {}]);
  const next = await purseOf(ledger, `Heron ${tag}`, 100, 0);
  const place = await ringOf(ledger);
  const theirs = await pageOf(player, house);
  const win = await pageOf(judge, house);
  await sendTo(win, wren.uuid, place);
  await sendTo(win, heron.uuid, place);
  await tab(win, "overview");
  await ring.bring(judge, next.uuid, win.locator('[data-drop-zone="leader"]'));
  await stored(judge, house.uuid, "system.leaderUuid").toBe(next.uuid);
  await expect(theirs.locator('[data-action="rentOut"], [data-action="sendToGames"], [data-action="payMonth"]')).toHaveCount(0);
  const games = await gamesOf(judge, place);
  await nameWinner(games, "a");
  await holds(judge, next, 140);
  await holds(judge, keeper, 200);
  // With the keeper gone from the world the contest still counts, and the coin is the Judge's to move.
  await removeDoc(judge, next.uuid);
  await nameWinner(games, "a");
  await expect(await card(judge, L("byHand"))).toContainText(house.name);
  for (const at of [0, 1]) await stored(judge, house.uuid, `system.school.fighters.${at}.fights`).toHaveLength(1);
  await holds(judge, keeper, 200);
});

test("a year is the last twelve months, each contest counts once, and one past the limit is marked", NEW, async ({ judge, ledger }) => {
  const now = await ring.nowOf(judge);
  const { house, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{ fights: [now - 420 * DAY, now - 20 * DAY] }], { terms: { fightsYear: 2 } });
  const place = await ringOf(ledger);
  const win = await pageOf(judge, house);
  const panel = await ring.pickFighter(win, wren.uuid);
  const often = panel.getByText(L("warn.often", { n: 3, most: 2 }));
  await expect(panel).toContainText(L("of", { n: 1, of: 2 }));
  await sendTo(win, wren.uuid, place);
  await expect(panel).toContainText(L("of", { n: 1, of: 2 }));
  await nameWinner(await gamesOf(judge, place), "a");
  await expect(panel).toContainText(L("of", { n: 2, of: 2 }));
  await expect(often).toHaveCount(0);
  await rentOut(await pageOf(judge, house), wren.uuid, { fate: "won" });
  await expect(often).toBeVisible();
});

test("two presses on one fighter are one contest", NEW, async ({ judge, ledger }) => {
  const { house, keeper, fighters: [wren = NOBODY] } = await schoolOf(ledger, [{}]);
  const win = await pageOf(judge, house);
  const panel = await ring.pickFighter(win, wren.uuid);
  await panel.locator('[data-action="rentOut"]').dblclick();
  await expect(judge.locator("#notifications")).toContainText(L("refused.fought"));
  await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
  await holds(judge, keeper, 240);
  expect(await cardsHolding(judge, house.name)).toBe(1);
});
