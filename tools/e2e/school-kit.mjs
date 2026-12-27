// @ts-check
/**
 * What the walks of a gladiator school share: a school with its keeper and its
 * fighters as fixtures, and the presses that rent one out, send one to a place's
 * games, put sponsored games on and decide a contest.
 */
import { expect } from "@playwright/test";
import { tagOf } from "./clients.mjs";
import { coin, openSheet, opens, pickFrom, pressTitle, stored, tab } from "./helpers.mjs";
import { pickFighter } from "./by-hand-school.mjs";

export { pressTitle };

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ system?: Record<string, unknown>, school?: Record<string, unknown>, terms?: Record<string, unknown>, level?: number, gp?: number, kept?: boolean, own?: number }} More `terms` are laid over `TERMS`, `level` is each fighter's, `gp` the keeper's coin, `own` what every player holds of the keeper and the fighters */
/** @typedef {{ death?: boolean, rent?: number, prize?: number, fate?: string, foe?: string }} Said what is typed over a contest's board */

const OWNER = 3;
const OBSERVER = 2;
/** A rent of fifty and a prize of ten; every throw's top result wins. */
export const TERMS = Object.freeze({ worth: 100, rent: 50, prize: 20, gradRoll: "1d1", gradFail: 0, fateRoll: "1d1", slain: 0, lost: 0, slainDeath: 0 });

/** The board in front. */
export const board = (/** @type {Page} */ page) => page.locator(".application.dialog").last();

/** @type {(asked: Locator) => Promise<void>} Keep what a board holds. */
export async function keep(asked) {
  await asked.locator('button[data-action="once"]').click();
  await expect(asked).toHaveCount(0);
}

/** @type {(page: Page, who: Made, gp: number) => Promise<void>} What the coin on somebody comes to, once it has moved. */
export const holds = (page, { uuid }, gp) => expect.poll(() => coin(page, uuid)).toBe(Math.round(gp * 100));

/**
 * Somebody with coin.
 * @param {Ledger} ledger
 * @param {string} name
 * @param {number} gp
 * @param {number} [own]
 */
export async function purseOf(ledger, name, gp, own = OWNER) {
  const made = await ledger.create("Actor", { name, type: "character", ownership: { default: own } });
  if (gp > 0) await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: gp } }, { parent: made.uuid });
  return made;
}

/**
 * A keeper with two hundred gold pieces, the school they keep, and its fighters: one for each row given. A row with a name stands for one nobody has made an actor of.
 * @param {Ledger} ledger
 * @param {({ name?: string } & Record<string, unknown>)[]} rows what each fighter's row holds beside its body
 * @param {More} [more]
 */
export async function schoolOf(ledger, rows, { system = {}, school = {}, terms = {}, level = 0, gp = 200, kept = true, own = OWNER } = {}) {
  const tag = tagOf();
  const keeper = await purseOf(ledger, `Reed ${tag}`, gp, own);
  /** @type {(Made & { row: object })[]} */
  const fighters = [];
  for (const [i, row] of rows.entries()) {
    const body = row.name ? { id: "", uuid: "", name: row.name } : await ledger.create("Actor", { name: `Wren ${i + 1} ${tag}`, type: "character", ownership: { default: own }, system: { details: { level } } });
    fighters.push({ ...body, row: { id: `reedfighter${String(i + 1).padStart(5, "0")}`, uuid: body.uuid, state: "ready", ...row } });
  }
  const house = await ledger.create("Actor", { name: `Reed school ${tag}`, type: "acks-extras.faction", ownership: { default: OBSERVER }, system: { kind: "school", leaderUuid: kept ? keeper.uuid : "", ...system, school: { terms: { ...TERMS, ...terms }, fighters: fighters.map(({ row }) => row), ...school } } });
  return { house, keeper, fighters, tag };
}

/**
 * A town that holds games.
 * @param {Ledger} ledger
 * @param {{ games?: object, families?: number }} [more]
 */
export const ringOf = (ledger, { games = {}, families = 100 } = {}) => ledger.create("Actor", { name: `Reed ring ${tagOf()}`, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { market: { urbanFamilies: families }, games: { heading: "The ring", ...games } } });

/** @type {(asked: Locator, said: Said) => Promise<void>} Type over what a contest's board holds. */
async function say(asked, { death, rent, prize, fate, foe }) {
  // The sums follow whether it is to the death, so that comes first.
  if (death) await asked.locator('[name="death"]').check();
  for (const [key, value] of Object.entries({ rent, prize, foe })) if (value !== undefined) await asked.locator(`[name="${key}"]`).fill(String(value));
  if (fate !== undefined) await asked.locator('[name="fate"]').selectOption(fate);
}

/** @type {(page: Page, win: Locator, house: Made, key: string, value: string | number | null) => Promise<void>} Type one of a school's terms on its open Terms page. */
export async function setTerm(page, win, { uuid }, key, value) {
  const field = win.locator(`input[name="system.school.terms.${key}"]`);
  await field.fill(String(value ?? ""));
  await field.blur();
  await stored(page, uuid, `system.school.terms.${key}`).toBe(value);
}

/** @type {(win: Locator, uuid: string, said?: Said) => Promise<void>} Rent a fighter out from the yard, on the board a right click opens; a fate left out is thrown for. */
export async function rentOut(win, uuid, said = {}) {
  await pressTitle(win);
  const panel = await pickFighter(win, uuid);
  const asked = await opens(panel.locator('[data-action="rentOut"]'), "right");
  await say(asked, said);
  await keep(asked);
}

/** @type {(win: Locator, uuid: string, place: Made, said?: Said) => Promise<void>} Send a fighter to a place's games from the yard. */
export async function sendTo(win, uuid, place, said = {}) {
  await pressTitle(win);
  const panel = await pickFighter(win, uuid);
  const asked = await opens(panel.locator('[data-action="sendToGames"]'));
  await pickFrom(asked.locator('select[name="ring"]'), { label: place.name });
  await say(asked, { foe: "Bramble", ...said });
  await keep(asked);
  await expect(win.locator('[data-zone="games"]').locator(`[data-uuid="${uuid}"]`)).toBeVisible();
}

/** @type {(page: Page, place: Made) => Promise<Locator>} The window of a place's games, opened from its sheet. */
export async function gamesOf(page, place) {
  const sheet = await openSheet(page, place.uuid);
  await tab(sheet, "games");
  return opens(sheet.locator('[data-action="openGames"]'));
}

/** @type {(games: Locator, winner: string | { label: string }) => Promise<void>} Name the winner of the contest at the top of the bill. */
export async function nameWinner(games, winner) {
  await pressTitle(games);
  const ruling = await opens(games.locator('[data-action="decideBout"]').first(), "right");
  await ruling.locator('select[name="winner"]').selectOption(winner);
  await keep(ruling);
}

/** @type {(games: Locator) => Promise<void>} Take the contest at the top of the bill off the card. */
export async function dropBout(games) {
  await pressTitle(games);
  await games.locator('[data-action="dropBout"]').first().click();
  await board(games.page()).locator('button[data-action="yes"], button[data-action="ok"]').first().click();
}

/**
 * Put one contest on for a sponsor's money, between those the town's schools send.
 * @param {Page} page
 * @param {Made} place whose plan names its sponsor
 * @param {number} budget
 * @returns {Promise<Locator>} the window of its games
 */
export async function putOn(page, place, budget) {
  const games = await gamesOf(page, place);
  const plan = await opens(games.locator('[data-action="sponsorGames"]'));
  await plan.locator('input[name="budget"]').fill(String(budget));
  await plan.locator('input[name="budget"]').blur();
  await stored(page, place.uuid, "system.games.sponsoring.plan.budget").toBe(budget);
  await plan.locator('[data-action="schoolsChoose"]').click();
  await stored(page, place.uuid, "system.games.sponsoring.plan.matches").toHaveLength(1);
  await plan.locator('[data-action="holdGames"]').click();
  await stored(page, place.uuid, "system.games.card").toHaveLength(1);
  return games;
}

/** @type {(games: Locator) => Promise<void>} Ask the crowd about the one beaten fighter who waits. */
export async function askCrowd(games) {
  await pressTitle(games);
  await games.locator('[data-action="askCrowd"]').click();
}

/** @type {(page: Page, house: Made, id?: string) => Promise<Locator>} A school's window at one of its pages, in front. */
export async function pageOf(page, { uuid }, id = "yard") {
  const win = await openSheet(page, uuid);
  await tab(win, id);
  return win;
}

/** @type {(win: Locator, words: string) => Locator} One of the town's figures on a school's Money page, by its words. */
export const townFigure = (win, words) => win.locator('[data-tab="money"] dl div').filter({ hasText: words }).locator("dd");
