// @ts-check
/**
 * A place's games on both seats: a contest a Judge adds by hand stands on the
 * bill, a player bets on it from their character's purse, the Judge's press
 * decides it once and pays the bet, and a right click names the winner. The
 * day's card is rolled from the lists' tables. The crowd judges a beaten fighter,
 * and a character's win teaches it. Every document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<unknown>} tab
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect, pickFrom, coin } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, card, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const OBSERVER = 2;
const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.games.${key}`, data);
const bout = (/** @type {object} */ figures) => ({ id: "reedbout00000001", kind: "To a fall", a: { name: "Reed" }, b: { name: "Sedge" }, oddsA: 3, oddsB: 1, value: 60, prize: null, fix: 0, winner: "", ...figures });

/**
 * A place that holds games, on this seat's screen.
 * @param {Page} page
 * @param {Made} place
 */
async function games(page, place) {
  const sheet = await openSheet(page, place.uuid);
  await tab(sheet, "games");
  return opens(sheet.locator('[data-action="openGames"]'));
}

test("a Judge adds a contest by hand and its odds follow its fighters' figures", NEW, async ({ judge, ledger }) => {
  const place = await ledger.create("Actor", { name: `Reed green ${tagOf()}`, type: "acks-extras.location", system: { games: { heading: "Wrestling" } } });
  const win = await games(judge, place);
  await expect(win.locator("h2")).toHaveText("Wrestling");
  await expect(win.locator('[data-action="decideBout"]')).toHaveCount(0);
  const board = await opens(win.locator('[data-action="addBout"]'));
  await board.locator('input[name="a"]').fill("Reed");
  await board.locator('input[name="b"]').fill("Sedge");
  await expect(board.locator("[data-use-odds]")).toBeDisabled();
  for (const [side, hp] of [["a", "40"], ["b", "20"]]) for (const [key, value] of [["hp", hp], ["ac", "4"], ["hit", "10"], ["damage", "5"], ["init", "0"]]) await board.locator(`input[name="${side}.${key}"]`).fill(String(value));
  await expect(board.locator("[data-worked]")).toHaveText(L("worked", { a: 4, b: 1 }));
  await board.locator("[data-use-odds]").click();
  await board.getByRole("button", { name: L("keep") }).click();
  await expect(win.getByText(L("odds", { a: 4, b: 1 }), { exact: true })).toBeVisible();
  await stored(judge, place.uuid, "system.games.card.0.oddsA").toBe(4);
});

test("a player's bet leaves the purse, and the Judge's word pays it once", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const place = await ledger.create("Actor", { name: `Reed pit ${tag}`, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { games: { heading: "The pit", card: [bout({})] } } });
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: 3 } });
  const purse = await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 100 } }, { parent: hero.uuid });
  const theirs = await games(player, place);
  await expect(theirs.locator('[data-action="decideBout"], [data-action="editBout"]')).toHaveCount(0);
  await theirs.locator('[data-action="betOn"]').click();
  const board = player.getByRole("dialog").last();
  await expect(board).toBeVisible();
  if (await board.locator('input[name="stake"]').count() === 0) {
    await pickFrom(board.locator("select"), { label: hero.name });
    await board.locator("footer button").first().click();
  }
  const stake = player.locator('input[name="stake"]');
  await stake.fill("30");
  await expect(player.locator("[data-back]")).toHaveText(L("backLine", { back: "40", stake: "30" }));
  await player.getByRole("button", { name: L("bet"), exact: true }).last().click();
  await stored(judge, purse.uuid, "system.quantity").toBe(70);
  await stored(judge, place.uuid, "system.games.bets").toHaveLength(1);

  const win = await games(judge, place);
  const ruling = await opens(win.locator('[data-action="decideBout"]'), "right");
  await ruling.locator('select[name="winner"]').selectOption("a");
  await ruling.getByRole("button", { name: label("ACKS-LIB.throwDialog.once") }).click();
  await stored(judge, place.uuid, "system.games.card.0.winner").toBe("a");
  // The house pays in whatever coin it likes: the purse is counted by its worth.
  await expect.poll(() => coin(judge, hero.uuid)).toBe(110 * 100);
  await expect(await card(player, L("wins", { name: "Reed", other: "Sedge" }))).toBeVisible();
  await expect(win.locator('[data-action="decideBout"]')).toHaveCount(0);
  await expect(theirs.getByText(L("wonBy", { name: "Reed" }))).toBeVisible();
});

test("the day's card is rolled from the list's table", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const table = await ledger.create("RollTable", { name: `Reed bouts ${tag}`, formula: "1d1", replacement: true, results: [{ type: "text", description: "Bulls", range: [1, 1] }] });
  const list = { id: "reedlist00000001", name: "To the death", share: 1, prize: 20, tableUuid: table.uuid };
  const row = { id: "reedrow000000001", list: list.id, at: 1, a: [{ count: 2, name: "bulls" }], b: [{ count: 1, name: "Reed" }], oddsA: 1, oddsB: 2, value: 200 };
  const place = await ledger.create("Actor", { name: `Reed ring ${tag}`, type: "acks-extras.location", system: { games: { heading: "The ring", lists: [list], rows: [row], count: "3" } } });
  const win = await games(judge, place);
  await win.locator('[data-action="rollGames"]').click();
  await stored(judge, place.uuid, "system.games.card").toHaveLength(3);
  await expect(win.locator("h3").first()).toHaveText("2 bulls");
  await expect(win.getByText(L("odds", { a: 1, b: 2 }), { exact: true })).toBeVisible();
});

test("a fighter's level comes off the level table, and a contest wears its own pair of pictures", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const rows = (/** @type {string} */ name, /** @type {string} */ text) => ledger.create("RollTable", { name: `${name} ${tag}`, formula: "1d1", replacement: true, results: [{ type: "text", description: text, range: [1, 1] }] });
  const fighters = await rows("Reed fighters", "Reed");
  const levels = await rows("Reed levels", "7");
  const list = { id: "reedlist00000002", name: "To a fall", share: 1, prize: 20, tableUuid: fighters.uuid, fighters: true };
  const pair = { id: "reedpair00000001", list: list.id, left: "icons/svg/sword.svg", leftAt: 20, right: "icons/svg/shield.svg", rightAt: 80 };
  const place = await ledger.create("Actor", { name: `Reed yard ${tag}`, type: "acks-extras.location", system: { games: { heading: "The yard", lists: [list], pairs: [pair], levelUuid: levels.uuid, levelAt: 1, count: "1" } } });
  const win = await games(judge, place);
  await win.locator('[data-action="rollGames"]').click();
  await stored(judge, place.uuid, "system.games.card").toHaveLength(1);
  await expect(win.locator("h3").first()).toContainText("7");
  await expect(win.locator(`img[src="${pair.left}"]`)).toBeVisible();
  await expect(win.locator(`img[src="${pair.right}"]`)).toBeVisible();
});

test("the crowd judges the beaten, and the winner learns from the fight", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const table = await ledger.create("RollTable", { name: `Reed crowd ${tag}`, formula: "1d1", replacement: true, results: [{ type: "text", description: "Boos", range: [1, 1] }, { type: "text", description: "Cheers", range: [2, 9] }] });
  const [hero, beaten] = [await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: 3 }, system: { details: { level: 1 } } }), await ledger.create("Actor", { name: `Sedge ${tag}`, type: "character", system: { details: { level: 0 } } })];
  const first = bout({ ends: "crowd", a: { name: hero.name, uuid: hero.uuid }, b: { name: beaten.name, uuid: beaten.uuid, worth: 40 } });
  const place = await ledger.create("Actor", { name: `Reed stand ${tag}`, type: "acks-extras.location", system: { games: { heading: "The stand", xpBy: "worth", card: [first], crowd: { tableUuid: table.uuid, map: [{ at: 1, verdict: "slain" }, { at: 2, verdict: "spared" }], ordinary: 3 } } } });
  const win = await games(judge, place);
  const ruling = await opens(win.locator('[data-action="decideBout"]'), "right");
  await expect(ruling.locator('input[name="xp.a"]')).toHaveValue("40");
  await ruling.locator('select[name="winner"]').selectOption("a");
  await ruling.getByRole("button", { name: label("ACKS-LIB.throwDialog.once") }).click();
  await stored(judge, hero.uuid, "system.details.xp.value").toBe(40);
  // The figure for one without a level carries the throw past the table's first result.
  await win.locator('[data-action="askCrowd"]').click();
  await stored(judge, place.uuid, "system.games.card.0.losers.0.verdict").toBe("spared");
  await expect(await card(judge, L("fate.spared", { name: beaten.name }))).toBeVisible();
  await expect(win.locator('[data-action="askCrowd"]')).toHaveCount(0);
});
