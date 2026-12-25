// @ts-check
/**
 * Pages that hold their creatures, traps and spells in sockets: a room, an army,
 * a foray, a monster's related stat lines and a spell's reverse each take the
 * document from the socket's list, and its name there opens it. Every
 * document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ create: (kind: string, data: object) => Promise<{ uuid: string, name: string }> }} Ledger */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void> }} stored
 */
const { live, tagOf, label, opens, openSheet, stored, tab } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

/**
 * Take one row from a socket's list.
 * @param {Locator} socket
 * @param {string} name
 */
async function take(socket, name) {
  const list = await opens(socket.locator('[data-action="socketList"]'));
  await list.locator("li").filter({ hasText: name }).locator('input[name="choice"]').check();
  await list.locator('[data-action="ok"]').click();
}

test("a place's rooms, armies and forays hold their creatures", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const newt = await ledger.create("Actor", { name: `Newt ${tag}`, type: "monster", system: { ac: { value: 4 } } });
  const place = await ledger.create("Actor", { name: `Reed vault ${tag}`, type: "acks-extras.location" });
  const sheet = await openSheet(judge, place.uuid);

  await tab(sheet, "rooms");
  await sheet.locator('[data-action="roomAdd"]').click();
  await sheet.locator('[data-room-field="kind"]').selectOption("monster");
  await take(sheet.locator('[data-bucket^="room-"]'), newt.name);
  await stored(judge, place.uuid, "system.rooms.0.uuid").toBe(newt.uuid);
  await stored(judge, place.uuid, "system.rooms.0.what").toBe(newt.name);
  await expect(await opens(sheet.locator('[data-bucket^="room-"] [data-action="socketOpen"]'))).toBeVisible();
  await sheet.locator('[data-bucket^="room-"] [data-action="socketClear"]').click();
  await stored(judge, place.uuid, "system.rooms.0.uuid").toBe("");

  await tab(sheet, "forays");
  await sheet.locator('[data-action="forayAddWilds"]').click();
  await take(sheet.locator('[data-bucket^="foray-next-"]'), newt.name);
  await stored(judge, place.uuid, "system.forays.0.units.0.uuid").toBe(newt.uuid);

  await tab(sheet, "battles");
  await sheet.locator('[data-action="battleAdd"]').click();
  const joins = sheet.locator('[data-bucket^="army-"]').first();
  const list = await opens(joins.locator('[data-action="socketList"]'));
  await list.locator("li").filter({ hasText: newt.name }).locator('input[name="choice"]').check();
  const board = await opens(list.locator('[data-action="ok"]'));
  await expect(board.locator('input[name="ac"]')).toHaveValue("4");
  await board.locator('[data-action="ok"]').click();
  await stored(judge, place.uuid, "system.battles.0.units.0.uuid").toBe(newt.uuid);
});

test("a monster's related stat lines and a spell's reverse hold their documents", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [newt, whelp] = [await ledger.create("Actor", { name: `Newt ${tag}`, type: "monster" }), await ledger.create("Actor", { name: `Whelp ${tag}`, type: "monster" })];
  const [glimmer, gloom] = [await ledger.create("Item", { name: `Glimmer ${tag}`, type: "spell" }), await ledger.create("Item", { name: `Gloom ${tag}`, type: "spell" })];

  const beast = await openSheet(judge, newt.uuid);
  await tab(beast, "ecology");
  const lines = beast.locator('[data-bucket="variants"]');
  await take(lines, whelp.name);
  await stored(judge, newt.uuid, "flags.acks-extras.extras.variants.0.uuid").toBe(whelp.uuid);
  await expect(lines.getByText(whelp.name)).toBeVisible();

  const spell = await openSheet(judge, glimmer.uuid);
  const reverse = spell.locator('[data-bucket="reverse-of"]');
  await take(reverse, gloom.name);
  await stored(judge, glimmer.uuid, "flags.acks-extras.spell.reverseOf.uuid").toBe(gloom.uuid);
  await expect(reverse.getByText(gloom.name), label("ACKS-MAGIC.overview.reverseOf")).toBeVisible();
});
