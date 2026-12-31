// @ts-check
/**
 * What a character sheet does for each kind of caster, pressed as a player or a Judge presses it: the repertoire of two
 * studied lists, a spell dropped on a list and one made there, the levels picked over a page, the resource board's cells,
 * a caster of points beside one of formulas, a prayed list's deity, and what a seat that only watches may press. Every
 * class, spell and faction is the test's own.
 */
import { test, expect, live, classes, openSheet, opens, play, shut, stored, tab } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */

const FLAGS = "flags.acks-extras";
const USED = `${FLAGS}.classes.pools`;
const { caster, list } = classes;
const replaces = { annotation: { type: "replaces", description: "caster sheet by hand" } };

/** @type {(sheet: Locator) => Promise<void>} Turn the sheet's edit mode over. */
const editMode = (sheet) => sheet.locator('[data-action="editMode"]').click();
/** @type {(sheet: Locator, key: string) => Locator} The spells a list's page shows as known, those in the spell book alone apart. */
const known = (sheet, key) => sheet.locator(`[data-list="${key}"] [data-bucket="spells"] [data-item-id]`);

test("a spell on two studied lists leaves one repertoire for the book and stays in the other", replaces, async ({ judge, ledger }) => {
  const { hero, spell } = await caster(ledger, [list("ink", "studious"), list("ash", "arcaneInt")]);
  const both = await spell("Twice told", "ink");
  const sheet = await openSheet(judge, hero.uuid);
  await classes.standOn(judge, both.uuid, ["ink", "ash"]);
  await tab(sheet, "magic");
  await editMode(sheet);
  const row = classes.rowOn(sheet, "ink", both.name);
  await expect(row.locator('[data-action="spellRepertoire"]')).toHaveAttribute("aria-pressed", "true");
  await row.locator('[data-action="spellRepertoire"]').click();
  await stored(judge, both.uuid, `${FLAGS}.bookOnly`).toEqual(["ink"]);
  await expect(known(sheet, "ink")).toHaveCount(0);
  await expect(sheet.locator('[data-list="ink"] [data-bucket="booked"]')).toContainText(both.name);
  await tab(sheet, "magic2");
  await expect(known(sheet, "ash")).toHaveCount(1);
  await tab(sheet, "magic");
  await row.locator('[data-action="spellRepertoire"]').click();
  await expect(known(sheet, "ink")).toHaveCount(1);
  await stored(judge, both.uuid, `${FLAGS}.bookOnly`).toBe(null);
});

test("a spell dropped on one list is held for it alone, then for both once it is dropped on the other", replaces, async ({ judge, ledger }) => {
  const { hero, tag } = await caster(ledger, [list("ink", "studious"), list("dew", "order")]);
  const loose = await ledger.create("Item", { name: `Loose leaf ${tag}`, type: "spell", system: { lvl: 1, class: "ink" } });
  await classes.standOn(judge, loose.uuid, ["ink", "dew"]);
  const sheet = await openSheet(judge, hero.uuid);
  await editMode(sheet);
  await tab(sheet, "magic2");
  await classes.dropOnList(sheet, "dew", loose.uuid);
  await expect(known(sheet, "dew")).toHaveCount(1);
  await tab(sheet, "magic");
  await expect(known(sheet, "ink")).toHaveCount(0);
  await classes.dropOnList(sheet, "ink", loose.uuid);
  await expect(known(sheet, "ink")).toHaveCount(1);
  await tab(sheet, "magic2");
  await expect(known(sheet, "dew")).toHaveCount(1);
  await stored(judge, hero.uuid, "items.length").toBe(1);
});

test("a page shows every level or the one picked, and a spell made there takes that level and list", replaces, async ({ judge, ledger }) => {
  const { hero, spell } = await caster(ledger, [list("ink", "studious"), list("dew", "order")]);
  const [low, high] = [await spell("Low tide", "dew", 1), await spell("High tide", "dew", 2)];
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic2");
  await expect(known(sheet, "dew")).toHaveText([new RegExp(low.name, "u"), new RegExp(high.name, "u")]);
  const pick = (/** @type {number} */ level) => sheet.locator(`[data-action="spellLevel"][data-list-of="dew"][data-index="${level}"]`);
  await pick(2).click();
  await expect(pick(2)).toHaveAttribute("aria-pressed", "true");
  await expect(known(sheet, "dew")).toHaveText([new RegExp(high.name, "u")]);
  await editMode(sheet);
  const made = await opens(sheet.locator('[data-action="itemCreate"][data-list="dew"]'));
  await shut(made);
  await expect(known(sheet, "dew")).toHaveCount(2);
  await stored(judge, hero.uuid, "items.2.system.lvl").toBe(2);
  await stored(judge, hero.uuid, `items.2.${FLAGS}.heldFor`).toEqual(["dew"]);
  await pick(0).click();
  await expect(known(sheet, "dew")).toHaveCount(3);
});

test("a board cell opens its list at its level, a right click writes what is left, and a rest gives all back", replaces, async ({ judge, player, ledger }) => {
  const { hero, spell } = await caster(ledger, [list("ink", "studious"), list("dew", "order")], { ownership: { default: play.OWNER } });
  const [low, high] = [await spell("Low tide", "dew", 1), await spell("High tide", "dew", 2)];
  const sheet = await openSheet(judge, hero.uuid);
  await classes.cellOf(sheet, "slot-dew-2").click();
  await expect(known(sheet, "dew")).toHaveText([new RegExp(high.name, "u")]);
  await classes.cellOf(sheet, "slot-dew-1").click();
  await expect(known(sheet, "dew")).toHaveText([new RegExp(low.name, "u")]);

  await classes.writeCell(sheet, "slot-dew-1", 1);
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(1);
  await classes.rowOn(sheet, "dew", low.name).locator('[data-action="spellCast"]').click();
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(2);
  // With none left a player can't press Cast, and the Judge still can.
  const played = await openSheet(player, hero.uuid);
  await tab(played, "magic2");
  await expect(classes.rowOn(played, "dew", low.name).locator('[data-action="spellCast"]')).toBeDisabled();
  await expect(classes.rowOn(sheet, "dew", low.name).locator('[data-action="spellCast"]')).toBeEnabled();
  await expect(classes.cellOf(sheet, "slot-ink-1")).toContainText("2");

  await tab(sheet, "casting");
  await sheet.locator('[data-action="rest"]').click({ button: "right" });
  await expect(classes.cellOf(sheet, "slot-dew-1")).toContainText("2");
  await expect(classes.rowOn(played, "dew", low.name).locator('[data-action="spellCast"]')).toBeEnabled();
});

test("a list paid in points spends what its level costs, and a list of formulas has no cell", replaces, async ({ judge, player, ledger }) => {
  const { hero, spell } = await caster(ledger, [
    { key: "salt", label: "salt", kind: "points", repertoire: "inherited", slots: [{ atLevel: 1, s1: 2, s2: 1 }], pool: [{ atLevel: 1, value: 5 }], costs: { s1: 1, s2: 3 } },
    { key: "clay", label: "clay", kind: "formulas", repertoire: "studious" },
  ], { ownership: { default: play.OWNER } });
  const costly = await spell("Dear wish", "salt", 2);
  const sheet = await openSheet(judge, hero.uuid);
  await expect(classes.cellOf(sheet, "points-salt")).toContainText("5");
  await expect(sheet.locator('[data-action="boardCell"][data-cell*="clay"]')).toHaveCount(0);
  await tab(sheet, "magic");
  await classes.rowOn(sheet, "salt", costly.name).locator('[data-action="spellCast"]').click();
  await stored(judge, hero.uuid, `${USED}.salt.points`).toBe(3);
  await expect(classes.cellOf(sheet, "points-salt")).toContainText("2");
  const played = await openSheet(player, hero.uuid);
  await tab(played, "magic");
  await expect(classes.rowOn(played, "salt", costly.name).locator('[data-action="spellCast"]')).toBeDisabled();
  await expect(classes.rowOn(sheet, "salt", costly.name).locator('[data-action="spellCast"]')).toBeEnabled();
});

test("a prayed list holds its deity in a socket, and the name opens the deity in play", replaces, async ({ judge, ledger }) => {
  const { hero, tag } = await caster(ledger, [list("ink", "studious"), list("dew", "order")]);
  const deity = await ledger.create("Actor", { name: `Quiet Rain ${tag}`, type: "acks-extras.faction", system: { kind: "deity" } });
  const sheet = await openSheet(judge, hero.uuid);
  await editMode(sheet);
  await tab(sheet, "magic");
  await expect(sheet.locator('[data-bucket^="deity-"]').filter({ visible: true })).toHaveCount(0);
  await tab(sheet, "magic2");
  const picked = await opens(sheet.locator('[data-bucket="deity-dew"] [data-action="socketList"]'));
  await picked.locator(`input[name="choice"][value="${deity.uuid}"]`).check();
  await picked.locator('[data-action="ok"]').click();
  await expect(sheet.locator('[data-bucket="deity-dew"]')).toContainText(deity.name);
  await editMode(sheet);
  await expect(sheet.locator('[data-bucket="deity-dew"]')).toHaveCount(0);
  const opened = await opens(sheet.locator('[data-list="dew"] [data-action="knownOpen"]'));
  await expect(opened.locator('input[name="name"]')).toHaveValue(deity.name);
  await shut(opened);
});

test("a thing is put on the board by its empty socket and taken off by a press, in edit mode alone", replaces, async ({ judge, ledger }) => {
  const { hero, tag } = await caster(ledger, [list("ink", "studious"), list("dew", "order")]);
  const chalk = await ledger.create("Item", { name: `Chalk ${tag}`, type: "item", system: { quantity: 4 } }, { parent: hero.uuid });
  const sheet = await openSheet(judge, hero.uuid);
  const cell = classes.cellOf(sheet, `item-${chalk.id}`);
  await expect(classes.cellOf(sheet, "socket")).toHaveCount(0);
  await editMode(sheet);
  await classes.socketOnBoard(sheet, chalk.name);
  await expect(cell).toContainText("4");
  await editMode(sheet);
  await expect(cell).toBeVisible();
  await editMode(sheet);
  await cell.click();
  await expect(cell).toHaveCount(0);
  await stored(judge, hero.uuid, "items.length").toBe(1);
});

test("a player who owns the caster casts from either list, and one who only watches can press nothing that writes", replaces, async ({ judge, player, ledger }) => {
  const { hero, spell } = await caster(ledger, [list("ink", "studious"), list("dew", "order")], { ownership: { default: play.OWNER } });
  const [ink, dew] = [await spell("Ink blot", "ink"), await spell("Dew fall", "dew")];
  let sheet = await openSheet(player, hero.uuid);
  for (const [id, key, held] of /** @type {[string, string, Doc][]} */ ([["magic", "ink", ink], ["magic2", "dew", dew]])) {
    await tab(sheet, id);
    await classes.rowOn(sheet, key, held.name).locator('[data-action="spellCast"]').click();
    await stored(judge, hero.uuid, `${USED}.${key}.s1`).toBe(1);
  }
  await shut(sheet);

  await play.put(judge, hero.uuid, { "ownership.default": play.OBSERVER });
  sheet = await openSheet(player, hero.uuid);
  await tab(sheet, "magic2");
  await expect(classes.rowOn(sheet, "dew", dew.name)).toBeVisible();
  await expect(sheet.locator('[data-action="editMode"]')).toHaveCount(0);
  await expect(sheet.locator('[data-study="dew"] [data-mark="done"]')).toBeDisabled();
  // A right click on a cell opens its page, as a press does, and no board to write on.
  await classes.cellOf(sheet, "slot-ink-1").click({ button: "right" });
  await expect(player.locator('input[name="left"]')).toHaveCount(0);
  await tab(sheet, "magic");
  await expect(classes.rowOn(sheet, "ink", ink.name).locator('[data-action="spellCast"]')).toBeDisabled();
  await tab(sheet, "casting");
  await expect(sheet.locator('[data-action="rest"]')).toHaveCount(0);
});

test("a list its caster was born with asks for no day's study, and the studied one beside it does", replaces, async ({ judge, ledger }) => {
  const { hero } = await caster(ledger, [list("ink", "studious"), list("sap", "inherited")]);
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  await expect(sheet.locator('[data-study="ink"]')).toBeVisible();
  await tab(sheet, "magic2");
  await expect(sheet.locator('[data-list="sap"]').first()).toBeVisible();
  await expect(sheet.locator('[data-study="sap"]')).toHaveCount(0);
});

test("a level lost closes its slots and shuts their spells, and gained again gives back no slot spent", replaces, async ({ judge, ledger }) => {
  const grid = { slots: [{ atLevel: 1, s1: 1 }, { atLevel: 2, s1: 2, s2: 1 }] };
  const { hero, spell } = await caster(ledger, [list("ink", "studious", grid), list("dew", "order", grid)], { level: 2 });
  const deep = await spell("Deep water", "dew", 2);
  const sheet = await openSheet(judge, hero.uuid);
  await classes.writeCell(sheet, "slot-dew-1", 0);
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(2);
  await play.put(judge, hero.uuid, { "system.details.level": 1 });
  await expect(classes.cellOf(sheet, "slot-dew-2")).toHaveCount(0);
  await tab(sheet, "magic2");
  await expect(classes.rowOn(sheet, "dew", deep.name)).toBeVisible();
  await play.put(judge, hero.uuid, { "system.details.level": 2 });
  await expect(classes.cellOf(sheet, "slot-dew-2")).toHaveCount(1);
  await stored(judge, hero.uuid, `${USED}.dew.s1`).toBe(2);
  await expect(classes.cellOf(sheet, "slot-ink-2")).toHaveCount(1);
});
