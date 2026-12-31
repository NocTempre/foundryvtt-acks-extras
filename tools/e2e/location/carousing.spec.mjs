// @ts-check
/**
 * A place's Carousing and Lodging pages on both seats. In edit mode the sockets take a table or an
 * organisation by drop, replace, open and empty, from the world and from a compendium, and a person
 * or an item dropped is an offer. One offer is picked at a time and the bar takes it. A stay is
 * written into the character's journal with the full portrait and no figure; the menu shows the face
 * alone. An ordinary inn only takes the money. A player carouses:
 * the coin leaves, the card shows for all, and the Judges alone read the roll, the bonus,
 * the hidden standing and the total, and a night turns the deeds over once. A luck token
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
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(field: Locator, want: string) => Promise<unknown>} pickFrom
 * @property {(page: Page, uuid: string, onto: Locator) => Promise<void>} bring
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, next: number[][]) => Promise<void>} faces
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toHaveLength: (n: number) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(ledger: Ledger, name: string, how: { gp?: number, owners?: Record<string, number> }) => Promise<{ actor: Made, uuid: string }>} person
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, from: string, to: string) => Promise<void>} reactTo
 * @property {(page: Page, key: string) => Promise<{ uuid: string, name: string } | null>} rulesTable
 * @property {(why: string) => never} blocked
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<{ uuid: string, pages: { name: string, html: string }[] } | null>} characterPages
 * @property {(page: Page, uuid: string, formula: string, words: string) => Promise<void>} sayRoll
 * @property {(page: Page, ledger: Ledger, name: string, people: Made[]) => Promise<Made & { sheet: Locator }>} partyOf
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 */
const { expect, play } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, shut, fillSocket, pickFrom, bring, card, faces, stored, person, playerIds, dialog, coin, reactTo, rulesTable, blocked, wholeOf, characterPages, sayRoll, partyOf, removeDoc } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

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

/** One offer of the page that is open. */
const offerOn = (/** @type {Locator} */ sheet, /** @type {string} */ name) => sheet.locator('li[data-kind="offer"]:visible').filter({ hasText: name });

/** Open a menu's page in edit mode, on its Menu or its After the roll page. */
async function editing(/** @type {Locator} */ sheet, menu = "carousing", page = "offers") {
  await tab(sheet, menu);
  const inner = sheet.locator(`[data-group="${menu}Pages"][data-action="tab"][data-tab="${page}"]`);
  if (!(await inner.count())) await sheet.locator('[data-action="editMode"]').click();
  await inner.click();
}

/** Press Carouse for one character, picked where the seat plays more than one. */
async function carouse(/** @type {Page} */ page, /** @type {Locator} */ sheet, /** @type {Made} */ who, button = /** @type {"left" | "right"} */ ("left")) {
  await offerOn(sheet, EVENT.name).click();
  await sheet.locator('[data-action="carouse"]:visible').click({ button });
  const asked = dialog(page, C("who"));
  const next = button === "right" ? dialog(page, C("board.cost")) : page.locator("#chat [data-message-id]").filter({ hasText: who.name });
  await expect(asked.or(next.last())).toBeVisible();
  if (!(await asked.count())) return;
  await pickFrom(asked.locator('select[name="employerId"]'), who.id);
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
  await editing(sheet);
  await sheet.locator('[data-bucket="carousingMenu"]').getByRole("button", { name: C("add") }).click();
  const typed = dialog(judge, C("offerTitle"));
  await typed.locator('[name="name"]').fill("Moss night");
  await typed.locator('[name="cost"]').fill("12");
  await typed.locator('button[data-action="once"]').click();
  await stored(judge, place.uuid, "system.carousing.events").toHaveLength(1);
  await stored(judge, place.uuid, "system.carousing.events.0.cost").toBe(12);
  const at = (/** @type {string} */ key) => sheet.locator(`[data-bucket="carousing.${key}"]`);
  const link = (/** @type {string} */ key) => stored(judge, place.uuid, `system.carousing.${key}`);

  for (const key of ["outcomeUuid", "benefitUuid"]) {
    await bring(judge, first.uuid, at(key));
    await link(key).toBe(first.uuid);
    await fillSocket(at(key), second.uuid);
    await link(key).toBe(second.uuid);
    await bring(judge, guild.uuid, at(key));
    await expect(play.told(judge, C("dropTable")).last()).toBeVisible();
    await expect(at(key), "an organisation is no table").toContainText(second.name);
    await link(key).toBe(second.uuid);
  }
  const own = await opens(at("outcomeUuid").locator('[data-action="socketOpen"]'));
  await expect(own).toContainText(second.name);
  await shut(own);
  await at("outcomeUuid").locator('[data-action="socketClear"]').click();
  await link("outcomeUuid").toBe("");
  await expect(at("outcomeUuid")).toContainText(C("dropTable"));

  await editing(sheet, "carousing", "after");
  await bring(judge, first.uuid, at("factionUuid"));
  await expect(play.told(judge, C("dropFaction")).last()).toBeVisible();
  await link("factionUuid").toBe("");
  await bring(judge, guild.uuid, at("factionUuid"));
  await link("factionUuid").toBe(guild.uuid);
});

test("the sockets take a table straight from a compendium @corpus", NEW, async ({ judge, ledger }) => {
  const book = await rulesTable(judge, "delveEncounters.monsterLevels.1");
  if (!book) return blocked("needs import: the dungeon's encounter tables");
  const place = await ledger.create("Actor", { name: `Reed tavern ${tagOf()}`, type: PLACE });
  const sheet = await openSheet(judge, place.uuid);
  await editing(sheet);
  await bring(judge, book.uuid, sheet.locator('[data-bucket="carousing.outcomeUuid"]'));
  await stored(judge, place.uuid, "system.carousing.outcomeUuid").toBe(book.uuid);
  return expect(sheet.locator('[data-bucket="carousing.outcomeUuid"]')).toContainText(book.name);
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
  return { tag, who: who.actor, outcome, token, lady, guild, place };
}

test("a player carouses: coin leaves, all read the outcome, the Judges alone read the figures, and the deeds turn over", NEW, async ({ judge, player, ledger }) => {
  const at = await tavern(judge, ledger);
  const secret = `Sang for them ${at.tag}`;
  const book = await openSheet(player, at.guild.uuid);
  await tab(book, "standing");
  await expect(book).not.toContainText(secret);
  await expect(book.locator('[data-action="tab"][data-tab="tracker"], [data-action="trackDeed"]')).toHaveCount(0);
  const judges = await openSheet(judge, at.guild.uuid);
  await tab(judges, "tracker");
  await judges.locator('[data-action="trackSubject"]').filter({ hasText: at.who.name }).click();
  await tab(judges, "recorded");
  await expect(judges).toContainText(secret);

  const sheet = await openSheet(player, at.place.uuid);
  await tab(sheet, "carousing");
  await expect(sheet.locator("[data-carousing-field]")).toHaveCount(0);
  await expect(sheet.locator('[data-bucket="carousing.factionUuid"], [data-action="editMode"]')).toHaveCount(0);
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
  await expect(told).toContainText(C("turned", { was: "+2", now: "−2" }));
  await expect(player.locator("#chat [data-message-id]").filter({ hasText: C("judgeTitle") }).filter({ hasText: at.who.name })).toHaveCount(0);
  await stored(judge, at.guild.uuid, "system.standing").toHaveLength(3);
  await stored(judge, at.guild.uuid, "system.standing.2.value").toBe(-4);
  await stored(judge, at.guild.uuid, "system.standing.2.hidden").toBe(true);
});

test("a party's night turns the deeds over once: the second to carouse rolls on the first's total", NEW, async ({ judge, ledger }) => {
  const at = await tavern(judge, ledger);
  const { actor: friend } = await person(ledger, `Fern ${at.tag}`, { gp: 100 });
  const crew = await partyOf(judge, ledger, `Reed crew ${at.tag}`, [at.who, friend]);
  const guild = await ledger.create("Actor", { name: `Moss singers ${at.tag}`, type: FACTION, system: { standing: [{ subject: { scope: "party", uuid: crew.uuid, name: crew.name }, value: 2, source: "deed", hidden: true }] } });
  const place = await ledger.create("Actor", { name: `Moss tavern ${at.tag}`, type: PLACE, system: { carousing: { events: [EVENT], outcomeUuid: at.outcome.uuid, factionUuid: guild.uuid, turns: true } } });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "carousing");
  for (const who of [at.who, friend]) {
    await carouse(judge, sheet, who);
    const told = judge.locator("#chat [data-message-id]").filter({ hasText: C("judgeTitle") }).filter({ hasText: who.name });
    await expect(told.locator("tr").filter({ hasText: C("hidden", { name: guild.name }) })).toContainText("+2");
    await stored(judge, guild.uuid, "system.standing").toHaveLength(2);
  }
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

const FACE_SRC = /mystery-man\.svg$/u;
const [FACE, PORTRAIT] = ["icons/svg/mystery-man.svg", "icons/svg/angel.svg"];

test("an offer is a person or an item dropped on the menu, and the menu shows the face, never the portrait", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const token = { texture: { src: FACE } };
  const lady = await ledger.create("Actor", { name: `Moss ${tag}`, type: "character", img: PORTRAIT, prototypeToken: token });
  const plain = await ledger.create("Actor", { name: `Fern ${tag}`, type: "character", img: PORTRAIT, prototypeToken: { texture: { src: PORTRAIT } } });
  const bed = await ledger.create("Item", { name: `Straw bed ${tag}`, type: "item", system: { cost: 3 } });
  const place = await ledger.create("Actor", { name: `Reed inn ${tag}`, type: PLACE });
  const sheet = await openSheet(judge, place.uuid);
  await editing(sheet, "lodging");
  const menu = sheet.locator('[data-bucket="lodgingMenu"]');
  for (const [at, made] of [bed, lady, plain].entries()) {
    // On an offer already there it would become that offer's own.
    await bring(judge, made.uuid, menu.getByText(label("ACKS-LOCATION.carousing.dropOffer")));
    await stored(judge, place.uuid, "system.lodging.events").toHaveLength(at + 1);
  }
  await stored(judge, place.uuid, "system.lodging.events.0.cost").toBe(3);
  await stored(judge, place.uuid, "system.lodging.events.1.uuid").toBe(lady.uuid);
  await expect(menu.locator(`img[src*="${PORTRAIT}"]`), "a portrait stands on no menu").toHaveCount(0);
  await expect(offerOn(sheet, lady.name).locator("img")).toHaveAttribute("src", FACE_SRC);
  await expect(await opens(offerOn(sheet, lady.name).locator('[data-action="socketOpen"]'))).toContainText(lady.name);
  await stored(judge, place.uuid, "system.carousing.events").toHaveLength(0);
});

test("a drop on an offer brings its own name and price, and keeps those the Judge typed", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [straw, feather] = [await ledger.create("Item", { name: `Straw bed ${tag}`, type: "item", system: { cost: 3 } }), await ledger.create("Item", { name: `Feather bed ${tag}`, type: "item", system: { cost: 7 } })];
  const lady = await ledger.create("Actor", { name: `Moss ${tag}`, type: "character" });
  const place = await ledger.create("Actor", { name: `Reed inn ${tag}`, type: PLACE });
  const sheet = await openSheet(judge, place.uuid);
  await editing(sheet, "lodging");
  const offer = () => stored(judge, place.uuid, "system.lodging.events.0");
  await bring(judge, straw.uuid, sheet.locator('[data-bucket="lodgingMenu"]').getByText(C("dropOffer")));
  await offer().toMatchObject({ uuid: straw.uuid, name: straw.name, cost: 3 });
  await bring(judge, feather.uuid, offerOn(sheet, straw.name));
  await offer().toMatchObject({ uuid: feather.uuid, name: feather.name, cost: 7 });

  await offerOn(sheet, feather.name).locator('[data-action="editOffer"]').click();
  const board = dialog(judge, C("offerTitle"));
  await board.locator('[name="name"]').fill("Reed room");
  await board.locator('button[data-action="once"]').click();
  await offer().toMatchObject({ name: "Reed room", cost: 7 });
  await bring(judge, straw.uuid, offerOn(sheet, "Reed room"));
  await offer().toMatchObject({ uuid: straw.uuid, name: "Reed room", cost: 3 });
  await offerOn(sheet, "Reed room").locator('[data-action="editOffer"]').click();
  await board.locator('[name="cost"]').fill("5");
  await board.locator('button[data-action="once"]').click();
  await offer().toMatchObject({ cost: 5 });
  await bring(judge, lady.uuid, offerOn(sheet, "Reed room"));
  await offer().toMatchObject({ uuid: lady.uuid, name: "Reed room", cost: 5 });
  await stored(judge, place.uuid, "system.lodging.events").toHaveLength(1);
});

test("an ordinary inn takes one offer's price and throws nothing", NEW, async ({ judge, player, ledger }) => {
  const at = await tavern(judge, ledger);
  const nights = [{ id: "reed000000000003", name: "Loft", cost: 9 }, { id: "reed000000000002", name: "Straw", cost: 4 }];
  const inn = await ledger.create("Actor", { name: `Reed inn ${at.tag}`, type: PLACE, ownership: { default: OBSERVER }, system: { lodging: { events: nights } } });
  const sheet = await openSheet(player, inn.uuid);
  await tab(sheet, "lodging");
  await expect(sheet.locator('li[data-kind="offer"]:visible').first(), "the cheapest first").toContainText("Straw");
  const pay = sheet.locator('[data-action="payOffer"]:visible');
  await expect(pay).toHaveAttribute("aria-disabled", "true");
  await offerOn(sheet, "Loft").click();
  await offerOn(sheet, "Straw").click();
  await expect(sheet.locator('li[data-kind="offer"]:visible input:checked')).toHaveCount(1);
  await expect(sheet.locator("[data-offer-name]:visible")).toHaveText("Straw");
  const purse = await coin(judge, at.who.uuid);
  await pay.click();
  const title = label("ACKS-LOCATION.lodging.title", { place: inn.name });
  await expect(await card(player, title)).toContainText("Straw");
  await expect.poll(async () => purse - (await coin(judge, at.who.uuid))).toBe(400);
  await expect(judge.locator("#chat [data-message-id]").filter({ hasText: label("ACKS-LOCATION.lodging.judgeTitle") }).filter({ hasText: at.who.name })).toHaveCount(0);
});

test("a stay is written into the character's journal, with the portrait and the result and no figure of the roll", NEW, async ({ judge, player, ledger }) => {
  const at = await tavern(judge, ledger);
  const lady = await ledger.create("Actor", { name: `Willow ${at.tag}`, type: "character", img: PORTRAIT, prototypeToken: { texture: { src: FACE } } });
  const told = await ledger.create("RollTable", tableOf(`Reed stays ${at.tag}`, `Slept well ${at.tag}<section class="secret">Robbed ${at.tag}</section>`));
  const house = await ledger.create("Actor", { name: `Reed house ${at.tag}`, type: PLACE, ownership: { default: OBSERVER }, system: { lodging: { events: [{ ...EVENT, name: "Willow room", uuid: lady.uuid }], outcomeUuid: told.uuid, factionUuid: at.guild.uuid } } });
  const sheet = await openSheet(player, house.uuid);
  await tab(sheet, "lodging");
  await faces(judge, [[4, 6]]);
  await offerOn(sheet, "Willow room").click();
  await sheet.locator('[data-action="carouse"]:visible').click();
  await card(judge, label("ACKS-LOCATION.lodging.judgeTitle"));
  const read = () => characterPages(player, at.who.uuid);
  await expect.poll(async () => (await read())?.pages.length).toBe(1);
  const book = await read();
  await ledger.track(book?.uuid ?? "", "JournalEntry");
  const [page = { name: "", html: "" }] = book?.pages ?? [];
  expect(page.name).toContain("Willow room");
  for (const words of [PORTRAIT, house.name, `Slept well ${at.tag}`]) expect(page.html).toContain(words);
  for (const hidden of [`Robbed ${at.tag}`, "+2", at.guild.name, "1d6"]) expect(page.html).not.toContain(hidden);
});

test("a short purse and a deleted table are refused before anything is paid, thrown or turned over", NEW, async ({ judge, ledger }) => {
  const at = await tavern(judge, ledger);
  const sheet = await openSheet(judge, at.place.uuid);
  await tab(sheet, "carousing");
  const purse = await coin(judge, at.who.uuid);
  /** Press for the character and read why nothing happened. */
  const refused = async (/** @type {string} */ why) => {
    await offerOn(sheet, EVENT.name).click();
    await sheet.locator('[data-action="carouse"]:visible').click();
    const asked = dialog(judge, C("who"));
    await pickFrom(asked.locator('select[name="employerId"]'), at.who.id);
    await asked.locator('button[data-action="ok"]').click();
    await expect(judge.locator("#notifications li").filter({ hasText: C(why) })).toBeVisible();
  };
  /** Type the offer's own price on its board in edit mode, and leave edit mode again. */
  const price = async (/** @type {string} */ typed) => {
    await editing(sheet);
    await offerOn(sheet, EVENT.name).locator('[data-action="editOffer"]').click();
    const board = dialog(judge, C("offerTitle"));
    await board.locator('[name="cost"]').fill(typed);
    await board.locator('button[data-action="once"]').click();
    await expect(board).toHaveCount(0);
    await sheet.locator('[data-action="editMode"]').click();
    await expect(sheet.locator('[data-action="editOffer"]')).toHaveCount(0);
  };
  await price("5000");
  await stored(judge, at.place.uuid, "system.carousing.events.0.cost").toBe(5000);
  await refused("refused.purse");
  // A price left blank or below nothing costs nothing: no coin is ever made.
  for (const typed of ["-100", ""]) {
    await price("30");
    await stored(judge, at.place.uuid, "system.carousing.events.0.cost").toBe(30);
    await price(typed);
    await stored(judge, at.place.uuid, "system.carousing.events.0.cost").toBe(0);
  }
  /** @type {unknown} */
  const whole = JSON.parse(await wholeOf(judge, at.place.uuid));
  const { system } = /** @type {{ system: { carousing: { outcomeUuid: string } } }} */ (whole);
  await removeDoc(judge, system.carousing.outcomeUuid);
  await refused("refused.noTable");
  expect(await coin(judge, at.who.uuid)).toBe(purse);
  await stored(judge, at.guild.uuid, "system.standing").toHaveLength(2);
  await expect(judge.locator("#chat [data-message-id]").filter({ hasText: C("title", { place: at.place.name }) })).toHaveCount(0);
});

test("a total past either end reads the nearest row, and one party's night leaves the other party's deeds alone", NEW, async ({ judge, ledger }) => {
  const at = await tavern(judge, ledger);
  const tag = at.tag;
  const other = await person(ledger, `Moss walker ${tag}`, { gp: 100 });
  const [first, second] = [await partyOf(judge, ledger, `Reed band ${tag}`, [at.who]), await partyOf(judge, ledger, `Moss band ${tag}`, [other.actor])];
  const deed = (/** @type {Made} */ band, /** @type {number} */ value) => ({ subject: { scope: "party", uuid: band.uuid, name: band.name }, value, reason: `Deed ${tag}`, source: "deed", hidden: true });
  const guild = await ledger.create("Actor", { name: `Far singers ${tag}`, type: FACTION, system: { standing: [deed(first, 40), deed(second, -40)] } });
  const [lowest, middle, highest] = [`Lowest ${tag}`, `Middle ${tag}`, `Highest ${tag}`];
  const ends = await ledger.create("RollTable", { name: `Ends ${tag}`, formula: "1d6", results: [[1, lowest], [2, middle], [3, highest]].map(([n, description]) => ({ type: "text", description, range: [n, n] })) });
  const place = await ledger.create("Actor", { name: `Far tavern ${tag}`, type: PLACE, system: { carousing: { events: [EVENT], awards: [{ id: "reedaward0000001", total: 1, xp: 2 }, { id: "reedaward0000002", total: 3, xp: 6 }], outcomeUuid: ends.uuid, factionUuid: guild.uuid, turns: true } } });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "carousing");
  const cards = judge.locator("#chat [data-message-id]").filter({ hasText: C("title", { place: place.name }) });

  await carouse(judge, sheet, at.who);
  await expect(cards.filter({ hasText: highest })).toHaveCount(1);
  await stored(judge, guild.uuid, "system.standing").toHaveLength(3);
  await stored(judge, guild.uuid, "system.standing.2.value").toBe(-80);
  await stored(judge, guild.uuid, "system.standing.2.subject.uuid").toBe(first.uuid);
  await carouse(judge, sheet, other.actor);
  await expect(cards.filter({ hasText: lowest })).toHaveCount(1);
  await stored(judge, guild.uuid, "system.standing").toHaveLength(4);
  await stored(judge, guild.uuid, "system.standing.3.value").toBe(80);
  await stored(judge, guild.uuid, "system.standing.3.subject.uuid").toBe(second.uuid);
});
