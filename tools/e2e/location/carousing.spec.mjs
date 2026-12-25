// @ts-check
/**
 * A place's Carousing tab on both seats. Its sockets take a table or an organisation by
 * drop, replace, open and empty, from the world and from a compendium. A player carouses:
 * the coin leaves, the card shows for all, and the Judges alone read the roll, the bonus,
 * the hidden standing and the total, after which the deeds are turned over. A luck token
 * the benefit gave throws once again, falls by one, and is no use on a natural 1. Every
 * document is the test's own.
 */
// owner-asked: "About 550 older checks by hand that never ran. Why are there any of these left?"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, next: number[][]) => Promise<void>} faces
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(ledger: Ledger, name: string, how: { gp?: number, owners?: Record<string, number> }) => Promise<{ actor: Made, uuid: string }>} person
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, from: string, to: string) => Promise<void>} reactTo
 * @property {(page: Page, key: string) => Promise<{ uuid: string, name: string } | null>} rulesTable
 * @property {(why: string) => never} blocked
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string, formula: string, words: string) => Promise<void>} sayRoll
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, fillSocket, card, faces, stored, person, playerIds, dialog, coin, reactTo, rulesTable, blocked, wholeOf, sayRoll } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [OBSERVER, OWNER] = [2, 3];
const PLACE = "acks-extras.location";
const FACTION = "acks-extras.faction";
const SPACE = "acks-extras";
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const C = (key, data) => label(`ACKS-LOCATION.carousing.${key}`, data);
/** A table of one row over its whole die. */
const tableOf = (/** @type {string} */ name, /** @type {string} */ text, more = {}) => ({ name, formula: "1d6", results: [{ type: "text", description: text, range: [1, 6], ...more }] });
const EVENT = { id: "reed000000000001", name: "Reed night", cost: 10, bonus: 2 };

/** Press Carouse for one character, picked where the seat plays more than one. */
async function carouse(/** @type {Page} */ page, /** @type {Locator} */ sheet, /** @type {Made} */ who, button = /** @type {"left" | "right"} */ ("left")) {
  await sheet.locator('[data-action="carouse"]').first().click({ button });
  const asked = dialog(page, C("who"));
  const next = button === "right" ? dialog(page, C("board.cost")) : page.locator("#chat [data-message-id]").filter({ hasText: who.name });
  await expect(asked.or(next.last())).toBeVisible();
  if (!(await asked.count())) return;
  await asked.locator('select[name="employerId"]').selectOption(who.id);
  await asked.locator('button[data-action="ok"]').click();
}

test("the three sockets take their own by drop, replace it, open it and empty, and refuse the rest", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [first, second] = [await ledger.create("RollTable", tableOf(`Reed table ${tag}`, "Reed")), await ledger.create("RollTable", tableOf(`Moss table ${tag}`, "Moss"))];
  const guild = await ledger.create("Actor", { name: `Reed guild ${tag}`, type: FACTION });
  const place = await ledger.create("Actor", { name: `Reed tavern ${tag}`, type: PLACE });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "carousing");
  await expect(sheet).toContainText(C("empty"));
  await sheet.locator('[data-action="addCarousing"]').click();
  await stored(judge, place.uuid, "system.carousing.events").toHaveLength(1);
  const at = (/** @type {string} */ key) => sheet.locator(`[data-bucket="${key}"]`);
  const link = (/** @type {string} */ key) => stored(judge, place.uuid, `system.carousing.${key}`);

  for (const key of ["outcomeUuid", "benefitUuid"]) {
    await fillSocket(at(key), first.uuid);
    await link(key).toBe(first.uuid);
    await fillSocket(at(key), second.uuid);
    await link(key).toBe(second.uuid);
    await fillSocket(at(key), guild.uuid);
    await expect(at(key), "an organisation is no table").toContainText(second.name);
    await link(key).toBe(second.uuid);
  }
  const own = await opens(at("outcomeUuid").locator('[data-action="socketOpen"]'));
  await expect(own).toContainText(second.name);
  await at("outcomeUuid").locator('[data-action="socketClear"]').click();
  await link("outcomeUuid").toBe("");
  await expect(at("outcomeUuid")).toContainText(C("dropTable"));

  await fillSocket(at("factionUuid"), first.uuid);
  await link("factionUuid").toBe("");
  await fillSocket(at("factionUuid"), guild.uuid);
  await link("factionUuid").toBe(guild.uuid);
});

test("the sockets take a table straight from a compendium @corpus", NEW, async ({ judge, ledger }) => {
  const book = await rulesTable(judge, "delveEncounters.monsterLevels.1");
  if (!book) return blocked("needs import: the dungeon's encounter tables");
  const place = await ledger.create("Actor", { name: `Reed tavern ${tagOf()}`, type: PLACE });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "carousing");
  await fillSocket(sheet.locator('[data-bucket="outcomeUuid"]'), book.uuid);
  await stored(judge, place.uuid, "system.carousing.outcomeUuid").toBe(book.uuid);
  return expect(sheet.locator('[data-bucket="outcomeUuid"]')).toContainText(book.name);
});

/** A tavern with one event, its tables, the organisation whose hidden deeds join the roll, and a player's character with coin. */
async function tavern(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, { turns = true } = {}) {
  const tag = tagOf();
  const { player } = await playerIds(judge);
  const who = await person(ledger, `Sedge ${tag}`, { gp: 100, owners: { [player]: OWNER } });
  const token = await ledger.create("Item", { name: `Reed charm ${tag}`, type: "item", system: { quantity: 2 }, flags: { [SPACE]: { luckToken: true } } });
  const outcome = await ledger.create("RollTable", tableOf(`Reed outcomes ${tag}`, `A song about reeds ${tag}`));
  const benefit = await ledger.create("RollTable", { name: `Reed benefits ${tag}`, formula: "1d6", results: [{ type: "document", name: token.name, documentUuid: token.uuid, range: [1, 6] }] });
  const about = { scope: "character", uuid: who.uuid, name: who.actor.name };
  const deeds = [{ subject: about, value: 3, reason: `Sang for them ${tag}`, source: "deed", hidden: true }, { subject: about, value: -1, reason: `Spilled the wine ${tag}`, source: "deed", hidden: true }];
  const lady = await ledger.create("Actor", { name: `Moss ${tag}`, type: "character", ownership: { default: OBSERVER } });
  const guild = await ledger.create("Actor", { name: `Reed singers ${tag}`, type: FACTION, ownership: { default: OBSERVER }, system: { members: [{ uuid: lady.uuid, name: lady.name, kind: "actor", quantity: 1 }], standing: deeds, deeds: [{ value: 3, text: "Sings for them" }] } });
  const place = await ledger.create("Actor", {
    name: `Reed tavern ${tag}`, type: PLACE, ownership: { default: OBSERVER },
    system: { carousing: { events: [EVENT], awards: [{ id: "reedaward0000001", total: 1, xp: 4 }], outcomeUuid: outcome.uuid, benefitUuid: benefit.uuid, factionUuid: guild.uuid, turns } },
  });
  return { tag, who: who.actor, token, lady, guild, place };
}

test("a player carouses: coin leaves, all read the outcome, the Judges alone read the figures, and the deeds turn over", NEW, async ({ judge, player, ledger }) => {
  const at = await tavern(judge, ledger);
  const secret = `Sang for them ${at.tag}`;
  const book = await openSheet(player, at.guild.uuid);
  await tab(book, "standing");
  await expect(book).not.toContainText(secret);
  await expect(book).not.toContainText(label("ACKS-FACTIONS.deeds.title"));
  await expect(book.locator('[data-action="recordDeed"]')).toHaveCount(0);
  const judges = await openSheet(judge, at.guild.uuid);
  await tab(judges, "standing");
  await expect(judges).toContainText(secret);

  const sheet = await openSheet(player, at.place.uuid);
  await tab(sheet, "carousing");
  await expect(sheet.locator("[data-carousing-field]")).toHaveCount(0);
  await expect(sheet.locator('[data-bucket="factionUuid"]')).toHaveCount(0);
  const purse = await coin(judge, at.who.uuid);
  // The roll is made on the Judge's seat: 4 on the die, 2 for the event, 2 of hidden standing.
  await faces(judge, [[4, 6]]);
  await carouse(player, sheet, at.who);
  const title = C("title", { place: at.place.name });
  for (const seat of [judge, player]) await expect(await card(seat, title)).toContainText(`A song about reeds ${at.tag}`);
  expect(purse - (await coin(judge, at.who.uuid)), "copper paid").toBe(EVENT.cost * 100);
  await expect(await card(player, title)).toContainText(C("gained"));

  const told = await card(judge, C("judgeTitle"));
  await expect(told).toContainText(at.who.name);
  for (const [name, value] of [[C("roll", { formula: "1d6" }), "4"], [C("bonus"), "+2"], [C("hidden", { name: at.guild.name }), "+2"], [C("total"), "8"]]) {
    await expect(told.locator("tr").filter({ hasText: name ?? "" }).last()).toContainText(value ?? "");
  }
  await expect(told).toContainText(C("turned", { was: "+2", now: "-2" }));
  await expect(player.locator("#chat [data-message-id]").filter({ hasText: C("judgeTitle") }).filter({ hasText: at.who.name })).toHaveCount(0);
  await stored(judge, at.guild.uuid, "system.standing").toHaveLength(3);
  await stored(judge, at.guild.uuid, "system.standing.2.value").toBe(-4);
  await stored(judge, at.guild.uuid, "system.standing.2.hidden").toBe(true);
});

test("a right click changes the figures first, and a place that does not turn deeds over leaves them", NEW, async ({ judge, ledger }) => {
  const at = await tavern(judge, ledger, { turns: false });
  const sheet = await openSheet(judge, at.place.uuid);
  await tab(sheet, "carousing");
  const purse = await coin(judge, at.who.uuid);
  await faces(judge, [[1, 6]]);
  await carouse(judge, sheet, at.who, "right");
  const board = dialog(judge, C("board.cost"));
  await expect(board.locator('[name="hidden"]')).toHaveValue("2");
  await board.locator('[name="cost"]').fill("25");
  await board.locator('[name="hidden"]').fill("5");
  await board.locator('[name="xp"]').fill("9");
  await board.locator('button[data-action="once"]').click();
  await expect((await card(judge, C("title", { place: at.place.name }))).locator("tr").filter({ hasText: C("gained") })).toContainText("9");
  await expect((await card(judge, C("judgeTitle"))).locator("tr").filter({ hasText: C("total") }).last()).toContainText("8");
  expect(purse - (await coin(judge, at.who.uuid))).toBe(2500);
  await stored(judge, at.place.uuid, "system.carousing.events.0.cost").toBe(EVENT.cost);
  await stored(judge, at.guild.uuid, "system.standing").toHaveLength(2);
});

test("a luck token taken off the card throws once again with fate off, a stack of two falls by one, and a natural 1 is refused", NEW, async ({ judge, player, ledger }) => {
  const at = await tavern(judge, ledger);
  const sheet = await openSheet(player, at.place.uuid);
  await tab(sheet, "carousing");
  await carouse(player, sheet, at.who);
  const take = (await card(player, C("title", { place: at.place.name }))).getByRole("button", { name: C("take", { name: at.token.name }) });
  await take.click();
  await expect(take).toBeDisabled();
  /** The character's stack of tokens, or none. */
  const held = async () => {
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, at.who.uuid));
    const own = /** @type {{ items: { name: string, system: { quantity: number } }[] }} */ (whole);
    return own.items.filter(({ name }) => name === at.token.name).map(({ system }) => system.quantity);
  };
  await expect.poll(held).toEqual([2]);

  const luck = label("ACKS-CHARACTER.fate.menu.luck");
  const menu = player.locator("#context-menu");
  /** Throw a d20 as the character, showing one face, and open its card's menu. */
  const thrown = async (/** @type {number} */ face) => {
    await faces(player, [[face, 20]]);
    const said = `${at.tag} shows ${face}`;
    await sayRoll(player, at.who.uuid, "1d20", said);
    await (await card(player, said)).click({ button: "right" });
    await expect(menu).toBeVisible();
  };
  await thrown(1);
  await expect(menu).not.toContainText(luck);
  await player.keyboard.press("Escape");
  await thrown(7);
  await menu.getByText(luck).click();
  await expect(await card(player, label("ACKS-CHARACTER.fate.spent.luck", { name: at.who.name, was: 7, left: 1 }))).toBeVisible();
  await expect.poll(held).toEqual([1]);
});

test("a player's reaction roll names no hidden standing, and the Judges are whispered the total with it @corpus", NEW, async ({ judge, player, ledger }) => {
  const at = await tavern(judge, ledger);
  if (!(await rulesTable(judge, "influence.diplomacyReaction"))) return blocked("needs import: the reaction tables");
  await reactTo(player, at.who.uuid, at.lady.uuid);
  const H = (/** @type {string} */ key, data = {}) => label(`ACKS-FACTIONS.hiddenRoll.${key}`, data);
  const told = await card(judge, H("title"));
  await expect(told).toContainText(at.lady.name);
  await expect(told.locator("tr").filter({ hasText: H("row", { name: at.guild.name }) })).toContainText("+2");
  await expect(player.locator("#chat")).not.toContainText(at.guild.name);
  return expect(player.locator("#chat [data-message-id]").filter({ hasText: H("title") }).filter({ hasText: at.lady.name })).toHaveCount(0);
});
