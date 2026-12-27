// @ts-check
/**
 * A place that burns, on both seats: its two menus give way to The fire, then to Blame and Rebuilding, and come
 * back when it opens. A Judge sets it up by hand in edit mode. A party chooses once; the deed it is worth is the
 * Judges' own. Workers bring the day nearer, and a player reads neither the day nor the cost nor the cause.
 * A faction seated there shows the same pages, and its leader's picture stands beside the name while a scene lies
 * across the bar. Every document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(field: Locator, value: string) => Promise<unknown>} pickFrom
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void> }} stored
 * @property {(ledger: Ledger, name: string, how: { gp?: number, owners?: Record<string, number> }) => Promise<{ actor: Made, uuid: string }>} person
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {{ party: (judge: Page, ledger: Ledger, name: string, people: Made[]) => Promise<Made> }} play
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, fillSocket, pickFrom, card, stored, person, playerIds, dialog, coin, play } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [OBSERVER, OWNER] = [2, 3];
const PORTRAIT = "icons/svg/angel.svg";
const F = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ data = {}) => label(`ACKS-LOCATION.fire.${key}`, data);
const tableOf = (/** @type {string} */ name, /** @type {string} */ text) => ({ name, formula: "1d6", results: [{ type: "text", description: text, range: [1, 6] }] });
/** The tabs of the House group that a window shows now. */
const house = (/** @type {Locator} */ sheet) => sheet.locator(':is([data-tab="carousing"], [data-tab="lodging"], [data-tab="fire"], [data-tab="blame"], [data-tab="rebuilding"])[data-action="tab"]:visible');
const press = (/** @type {Locator} */ sheet, /** @type {string} */ name) => sheet.getByRole("button", { name, exact: true }).click();

/** Type a figure of the page that is open. */
async function type(/** @type {Locator} */ sheet, /** @type {string} */ field, /** @type {string} */ value) {
  const box = sheet.locator(`[data-fire-field="${field}"]:visible`);
  await box.fill(value);
  await box.press("Tab");
}

test("a place burns, is rebuilt sooner for gold, and opens again; players read no cause, cost, day or deed", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { player: seat } = await playerIds(judge);
  const who = await person(ledger, `Sedge ${tag}`, { gp: 500, owners: { [seat]: OWNER } });
  const crew = await play.party(judge, ledger, `Reed walkers ${tag}`, [who.actor]);
  const [cause, blame] = [await ledger.create("RollTable", tableOf(`Reed causes ${tag}`, `A lamp ${tag}`)), await ledger.create("RollTable", tableOf(`Reed blame ${tag}`, `The miller ${tag}`))];
  // A menu with nothing on it is not shown to a player.
  const place = await ledger.create("Actor", { name: `Reed hall ${tag}`, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { carousing: { events: [{ id: "reednight0000001", name: "Reed night", cost: 5 }] }, lodging: { events: [{ id: "reedbed000000001", name: "Reed bed", cost: 1 }] } } });
  const lead = await ledger.create("Actor", { name: `Moss ${tag}`, type: "character", img: PORTRAIT, ownership: { default: OBSERVER } });
  const guild = await ledger.create("Actor", { name: `Reed folk ${tag}`, type: "acks-extras.faction", ownership: { default: OBSERVER }, system: { seatUuid: place.uuid, leaderUuid: lead.uuid, banner: "icons/svg/village.svg", deeds: [{ value: 2, text: `Carried water ${tag}`, act: "fire.help" }] } });

  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "carousing");
  await sheet.locator('[data-action="editMode"]').click();
  await tab(sheet, "cause");
  await fillSocket(sheet.locator('[data-bucket="fire.cause"]'), cause.uuid);
  await stored(judge, place.uuid, "system.fire.causeUuid").toBe(cause.uuid);
  await fillSocket(sheet.locator('[data-bucket="fire.blame"]'), blame.uuid);
  await stored(judge, place.uuid, "system.fire.blameUuid").toBe(blame.uuid);
  await type(sheet, "weeks", "3");
  await stored(judge, place.uuid, "system.fire.weeks").toBe(3);
  await type(sheet, "cost", "210");
  await stored(judge, place.uuid, "system.fire.cost").toBe(210);
  await press(sheet, F("set"));
  await stored(judge, place.uuid, "system.fire.state").toBe("burning");
  await expect(await card(judge, F("judgeTitle"))).toContainText(`A lamp ${tag}`);

  // The faction's window shows the place's pages, and its leader beside the name.
  const theirs = await openSheet(player, guild.uuid);
  await expect(theirs.getByRole("img", { name: guild.name })).toHaveAttribute("src", PORTRAIT);
  await tab(theirs, "fire");
  await expect(house(theirs)).toHaveCount(1);
  await expect(theirs.locator('[data-tab="cause"]')).toHaveCount(0);
  await press(theirs, F("act.help"));
  await stored(judge, guild.uuid, "system.standing.0.value").toBe(2);
  await stored(judge, guild.uuid, "system.standing.0.hidden").toBe(true);
  await expect(await card(player, F("did.help", { party: crew.name }))).toBeVisible();
  await expect(theirs.getByRole("button", { name: F("act.burn"), exact: true })).toHaveAttribute("aria-disabled", "true");

  await tab(sheet, "fire");
  await press(sheet, F("out"));
  await stored(judge, place.uuid, "system.works").toHaveLength(1);
  await expect(house(theirs)).toHaveCount(2);
  await tab(theirs, "blame");
  await expect(theirs).toContainText(`The miller ${tag}`);
  await tab(sheet, "rebuilding");
  const left = sheet.locator('[data-fire-field="days"]:visible');
  await expect(left).toHaveValue("21");

  // A Judge may type what the page of wages says, so no import is needed.
  const purse = await coin(judge, who.uuid);
  await press(sheet, F("hire"));
  const asked = dialog(judge, F("hireWho"));
  const board = dialog(judge, F("hireTitle"));
  await expect(asked.or(board)).toBeVisible();
  if (await asked.count()) {
    await pickFrom(asked.locator('select[name="employerId"]'), who.actor.id);
    await asked.locator('button[data-action="ok"]').click();
  }
  for (const [name, value] of [["count", "10"], ["days", "7"], ["rate", "1"], ["wage", "2"]]) await board.locator(`[name="${name}"]`).fill(value ?? "");
  await expect(board.locator("[data-hire-price]")).toContainText("140");
  await board.locator('button[data-action="once"]').click();
  await expect(left).toHaveValue("14");
  expect(purse - (await coin(judge, who.uuid)), "copper paid").toBe(14_000);

  await tab(theirs, "rebuilding");
  await expect(theirs).toContainText(F("perDay", { gp: 10 }));
  await expect(theirs.locator("[data-fire-field]")).toHaveCount(0);
  await expect(player.locator("#chat")).not.toContainText(`A lamp ${tag}`);
  await expect(player.locator("#chat")).not.toContainText(`Carried water ${tag}`);
  await press(sheet, F("open"));
  await stored(judge, place.uuid, "system.fire.state").toBe("");
  await expect(house(theirs)).toHaveCount(2);
  await expect(theirs.locator('[data-action="tab"][data-tab="lodging"]').filter({ visible: true })).toHaveCount(1);
  await stored(judge, place.uuid, "system.works").toHaveLength(0);
});
