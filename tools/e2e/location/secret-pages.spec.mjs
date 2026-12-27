// @ts-check
/**
 * The Judge's own pages of a place, on both seats: who wakes again at the dawn after a death, the hidden ways out,
 * the encounter tables, and a seated faction's tracker. A Judge fills them by hand in edit mode. A player's seat has no
 * tab, word or card of them, and reads a way only once its party is marked to have found it. Every document is the test's own.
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
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void> }} stored
 * @property {(ledger: Ledger, name: string, how: { gp?: number, owners?: Record<string, number> }) => Promise<{ actor: Made, uuid: string }>} person
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {{ party: (judge: Page, ledger: Ledger, name: string, people: Made[]) => Promise<Made>, statuses: (page: Page, uuid: string) => Promise<string[]> }} play
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, fillSocket, card, dialog, stored, person, playerIds, play } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [NONE, OBSERVER, OWNER] = [0, 2, 3];
const PLACE = "acks-extras.location";
const R = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ data = {}) => label(`ACKS-LOCATION.returns.${key}`, data);
const press = (/** @type {Locator} */ sheet, /** @type {string} */ name) => sheet.getByRole("button", { name, exact: true }).click();
const secretTabs = (/** @type {Locator} */ sheet) => sheet.locator('[data-action="tab"]:is([data-tab="tracker"], [data-tab="cause"], [data-tab="encounters"], [data-tab="returns"], [data-tab="ways"])');
const isDead = async (/** @type {Page} */ page, /** @type {string} */ uuid) => (await play.statuses(page, uuid)).includes("dead");

test("the dead of a place wake at dawn, a way opens to the party that found it, and a player learns of neither the pages nor the figures", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { player: seat } = await playerIds(judge);
  const who = await person(ledger, `Sedge ${tag}`, { owners: { [seat]: OWNER } });
  const crew = await play.party(judge, ledger, `Reed walkers ${tag}`, [who.actor]);
  const place = await ledger.create("Actor", { name: `Reed hall ${tag}`, type: PLACE, ownership: { default: OBSERVER } });
  const ruin = await ledger.create("Actor", { name: `Reed ruin ${tag}`, type: PLACE, ownership: { default: NONE } });
  const moss = await ledger.create("Actor", { name: `Moss ${tag}`, type: "character", ownership: { default: OBSERVER } });
  const guild = await ledger.create("Actor", { name: `Reed folk ${tag}`, type: "acks-extras.faction", ownership: { default: OBSERVER }, system: { seatUuid: place.uuid } });

  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "carousing");
  await sheet.locator('[data-action="editMode"]').click();
  await tab(sheet, "returns");
  await fillSocket(sheet.locator('[data-bucket="returns.rows"]'), moss.uuid);
  await stored(judge, place.uuid, "system.returns.rows").toHaveLength(1);
  await fillSocket(sheet.locator('[data-bucket="returns.wakeUuid"]'), ruin.uuid);
  await stored(judge, place.uuid, "system.returns.wakeUuid").toBe(ruin.uuid);
  await tab(sheet, "ways");
  await press(sheet, R("way"));
  await stored(judge, place.uuid, "system.ways").toHaveLength(1);
  const end = sheet.locator('[data-fire-field="way.to"]:visible');
  await end.fill(`The office ${tag}`);
  await end.press("Tab");
  await stored(judge, place.uuid, "system.ways.0.to").toBe(`The office ${tag}`);
  await fillSocket(sheet.locator('[data-bucket$=".fromUuid"]'), ruin.uuid);
  await stored(judge, place.uuid, "system.ways.0.fromUuid").toBe(ruin.uuid);
  await sheet.locator('[data-action="editMode"]').click();

  const theirs = await openSheet(player, guild.uuid);
  await expect(secretTabs(theirs)).toHaveCount(0);
  await expect(theirs.locator('[data-action="tab"][data-tab="found"]')).toHaveCount(0);

  await tab(sheet, "ways");
  await sheet.locator('[data-action="wayFound"]').click({ button: "right" });
  const board = dialog(judge, R("foundBy"));
  await board.getByLabel(crew.name).check();
  await board.locator('button[data-action="once"]').click();
  await stored(judge, place.uuid, "system.ways.0.foundBy.0.uuid").toBe(crew.uuid);
  await tab(theirs, "found");
  await expect(theirs).toContainText(`The office ${tag}`);
  await expect(theirs).toContainText(ruin.name);
  await expect(theirs.locator('[data-action="wayOpen"]'), "a place the seat may not see is no link").toHaveCount(0);
  await expect(secretTabs(theirs)).toHaveCount(0);

  await tab(sheet, "returns");
  await sheet.locator('[data-action="pickTile"]').filter({ hasText: moss.name }).click();
  await press(sheet, R("dies"));
  await expect.poll(() => isDead(judge, moss.uuid)).toBe(true);
  await press(sheet, R("wakes"));
  await expect.poll(() => isDead(judge, moss.uuid)).toBe(false);
  await expect((await card(judge, R("cardTitle"))).filter({ hasText: moss.name })).toContainText(ruin.name);
  await expect(player.locator("#chat")).not.toContainText(R("cardTitle"));
});

test("the tracker is the Judge's: a deed is recorded and taken back, the total is set by hand, and the open ledger says nothing of it", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { player: seat } = await playerIds(judge);
  const who = await person(ledger, `Sedge ${tag}`, { owners: { [seat]: OWNER } });
  const crew = await play.party(judge, ledger, `Reed walkers ${tag}`, [who.actor]);
  const deed = `Mended the roof ${tag}`;
  const guild = await ledger.create("Actor", { name: `Reed folk ${tag}`, type: "acks-extras.faction", ownership: { default: OBSERVER }, system: { trackerLabel: `Reed ledger ${tag}`, deeds: [{ value: 3, text: deed, act: "", offer: "week" }] } });
  const sheet = await openSheet(judge, guild.uuid);
  await tab(sheet, "tracker");
  await expect(sheet).toContainText(`Reed ledger ${tag}`);
  const party = sheet.locator('[data-action="trackSubject"]').filter({ hasText: crew.name });
  await party.click();
  await tab(sheet, "week");
  const record = sheet.locator('[data-action="trackDeed"][data-page="week"]');
  await record.click();
  await expect(record).toHaveAttribute("aria-pressed", "true");
  await expect(party).toContainText("+3");
  await stored(judge, guild.uuid, "system.standing.0.hidden").toBe(true);

  const theirs = await openSheet(player, guild.uuid);
  await expect(secretTabs(theirs)).toHaveCount(0);
  await tab(theirs, "standing");
  for (const secret of [deed, `Reed ledger ${tag}`, "+3"]) await expect(theirs).not.toContainText(secret);

  await record.click();
  await stored(judge, guild.uuid, "system.standing").toHaveLength(0);
  await party.click({ button: "right" });
  const board = dialog(judge, label("ACKS-FACTIONS.tracker.setTitle", { name: crew.name }));
  await board.locator('[name="total"]').fill("-4");
  await board.locator('button[data-action="once"]').click();
  await stored(judge, guild.uuid, "system.standing.0.value").toBe(-4);
  await expect(party).toContainText("−4");
});
