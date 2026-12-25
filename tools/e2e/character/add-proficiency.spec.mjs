/**
 * A proficiency added by hand from a Player seat, on the character sheet's
 * Abilities tab. The Player owns the character: each list's add button is
 * shown with its tooltip (and is absent for one who only observes), the class
 * button offers the bound class's own list and files the pick as a class
 * proficiency even where the definition is general, the general button offers
 * the general list, a second pick of the same proficiency is a second copy,
 * closing the window makes nothing, Blank makes an empty one where a list
 * exists, and a character with no class gets a blank class proficiency with no
 * window. Each write is read stored on the Judge's seat. The definitions and
 * the class are the test's own, in the Items directory the Player observes;
 * the one test that reads the imported library's general list is `@corpus`.
 * Every document is swept at its test's end.
 */
import { test, expect, live, label, indexRows, tab, opens, shut, sidebarTab, stored, playerIds, person, tagOf, blocked, OWNER, pickFrom, editing } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Doc */

const replaces = { annotation: { type: "replaces", description: "character-sheet-add-proficiency" } };
const OBSERVER = 2;
const CLASS = "acks-extras.class";
const COOKBOOK = "flags.acks-extras.cookbook.id";
const GRANTED = "flags.acks-extras.grantedFrom";
const ADD = (key) => label(`ACKS-ABILITIES.add.${key}`);
const BUTTON = '[data-action="proficiencyCreate"]';
/** @type {(sheet: Locator, list: string) => Locator} */
const button = (sheet, list) => sheet.locator(`${BUTTON}[data-list="${list}"]`);
/** @type {(win: Locator) => Locator} */
const select = (win) => win.locator('select[name="ref"]');
/** @type {(win: Locator) => Locator} The button that lists what its socket takes. */
const listOf = (win) => win.locator('[data-action="socketList"]');
/** @type {(win: Locator) => Locator} */
const pick = (win) => win.locator('button[data-action="pick"]');
const blank = (win) => win.locator('button[data-action="blank"]');
const itemAt = (actor, id) => `${actor.uuid}.Item.${id}`;

/** @type {(page: Page, actor: Doc) => Promise<Locator>} A character's sheet on its Abilities tab, opened from the Actors directory of `page`. */
async function abilitiesOf(page, actor) {
  const directory = await sidebarTab(page, "actors");
  const search = directory.getByRole("searchbox");
  await search.fill(actor.name);
  const entry = directory.locator(`[data-entry-id="${actor.id}"]`);
  await expect(entry).toBeVisible();
  const sheet = await opens(entry.locator('[data-action="activateEntry"]'));
  await search.fill("");
  await tab(sheet, "abilities");
  return sheet;
}

/** The ids of the rows the Abilities tab lists. */
async function rowIds(sheet) {
  return Promise.all((await sheet.locator('[data-tab="abilities"] [data-item-id]').all()).map((row) => row.getAttribute("data-item-id")));
}

/**
 * The one row the tab gained since `before`, by id.
 * @returns {Promise<string>}
 */
async function gained(sheet, before) {
  let fresh = [];
  await expect.poll(async () => (fresh = (await rowIds(sheet)).filter((id) => !before.includes(id))).length).toBe(1);
  return fresh[0];
}

/** @type {(win: Locator) => Promise<{ref: string | null, name: string}[]>} What a pick window offers: each option's ref and its text. */
async function offered(win) {
  await expect(listOf(win)).toBeVisible();
  const rows = await Promise.all((await select(win).locator("option").all()).map(async (o) => ({ ref: await o.getAttribute("value"), name: ((await o.textContent()) ?? "").trim() })));
  return rows.filter((o) => o.ref);
}

/** @type {(win: Locator, ref: string) => Promise<void>} Pick `ref` in an open window and press Add: the window closes. */
async function add(win, ref) {
  await pickFrom(select(win), ref);
  await pick(win).click();
  await expect(win).toHaveCount(0);
}

/** A general proficiency definition the Player can read, a class whose own list holds it, and the Player's id. */
async function shelf(judge, ledger) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const def = await ledger.create("Item", { name: `Hand def ${tag}`, type: "ability", system: { proficiencytype: "general" }, ownership: { default: OBSERVER } });
  const ref = `uuid:${def.uuid}`;
  const levels = [{ level: 1, xp: null, title: "", hd: "1d4" }];
  const cls = await ledger.create("Item", {
    name: `Hand class ${tag}`,
    type: CLASS,
    system: { key: `hand${tag}`, source: { book: "", cite: `Cite ${tag}` }, levels, ladders: [], inventory: { classProfs: [ref], powers: [], skills: [] } },
    ownership: { default: OBSERVER },
  });
  return { tag, ids, def, ref, cls };
}

/**
 * A character the Player owns, with the typed class where `cls` is given.
 * @returns {Promise<Doc>}
 */
async function owned(ledger, shelved, cls = /** @type {{name: string} | null} */ (null)) {
  const name = `Hand holder ${shelved.tag}`;
  if (!cls) return /** @type {{actor: Doc}} */ (await person(ledger, name, { owners: { [shelved.ids.player]: OWNER } })).actor;
  return /** @type {Doc} */ (await ledger.create("Actor", { name, type: "character", system: { details: { class: cls.name, level: 1 } }, ownership: { default: 0, [shelved.ids.player]: OWNER } }));
}

test("each list's button is shown with its tooltip to the Player who owns the character, and neither to one who only observes it", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const tag = tagOf();
  const mine = /** @type {{actor: Doc}} */ (await person(ledger, `Hand owner ${tag}`, { owners: { [ids.player]: OWNER } })).actor;
  const seen = /** @type {{actor: Doc}} */ (await person(ledger, `Hand observer ${tag}`, { owners: { [ids.player]: OBSERVER } })).actor;

  const sheet = await abilitiesOf(player, mine);
  await editing(sheet);
  for (const [list, tip] of [["class", "addClassTip"], ["general", "addGeneralTip"]]) {
    await expect(button(sheet, list)).toBeVisible();
    await expect(button(sheet, list)).toHaveAttribute("data-tooltip", label(`ACKS-CHARACTER.abilities.${tip}`));
  }
  await shut(sheet);

  const observed = await abilitiesOf(player, seen);
  await expect(observed.locator('section[data-tab="abilities"]')).toBeVisible();
  await expect(observed.locator(BUTTON)).toHaveCount(0);
});

test("Class proficiency offers the bound class's own list to the Player, and the pick is filed as a class proficiency though its definition is general", replaces, async ({ judge, player, ledger }) => {
  const shelved = await shelf(judge, ledger);
  const actor = await owned(ledger, shelved, shelved.cls);
  const sheet = await abilitiesOf(player, actor);
  await editing(sheet);
  const before = await rowIds(sheet);

  const win = await opens(button(sheet, "class"));
  await expect(win).toContainText(ADD("title.class"));
  expect((await offered(win)).map((o) => o.ref)).toEqual([shelved.ref]);
  // Every control takes focus from the keyboard, in order.
  await listOf(win).focus();
  await expect(listOf(win)).toBeFocused();
  await listOf(win).press("Tab");
  await expect(pick(win)).toBeFocused();
  await pick(win).press("Tab");
  await expect(blank(win)).toBeFocused();
  await add(win, shelved.ref);

  const id = await gained(sheet, before);
  await stored(judge, itemAt(actor, id), "system.proficiencytype").toBe("class");
  await stored(judge, itemAt(actor, id), "name").toBe(shelved.def.name);
  await stored(judge, itemAt(actor, id), GRANTED).toBe(shelved.ref);
  await stored(judge, shelved.def.uuid, "system.proficiencytype").toBe("general");
});

test("General proficiency offers the general list to the Player, and the pick is filed as a general proficiency", replaces, async ({ judge, player, ledger }) => {
  const shelved = await shelf(judge, ledger);
  const actor = await owned(ledger, shelved);
  const sheet = await abilitiesOf(player, actor);
  await editing(sheet);
  const before = await rowIds(sheet);

  const win = await opens(button(sheet, "general"));
  await expect(win).toContainText(ADD("title.general"));
  expect((await offered(win)).map((o) => o.ref)).toContain(shelved.ref);
  await add(win, shelved.ref);

  const id = await gained(sheet, before);
  await stored(judge, itemAt(actor, id), "system.proficiencytype").toBe("general");
  await stored(judge, itemAt(actor, id), GRANTED).toBe(shelved.ref);
});

test("the same proficiency picked again is a second copy, and nothing is dropped", replaces, async ({ judge, player, ledger }) => {
  const shelved = await shelf(judge, ledger);
  const actor = await owned(ledger, shelved);
  const sheet = await abilitiesOf(player, actor);
  await editing(sheet);

  const first = await rowIds(sheet);
  await add(await opens(button(sheet, "general")), shelved.ref);
  const one = await gained(sheet, first);
  const second = await rowIds(sheet);
  await add(await opens(button(sheet, "general")), shelved.ref);
  const two = await gained(sheet, second);

  expect(two).not.toBe(one);
  await expect(sheet.locator('[data-tab="abilities"] [data-item-id]').filter({ hasText: shelved.def.name })).toHaveCount(2);
  for (const id of [one, two]) {
    await stored(judge, itemAt(actor, id), GRANTED).toBe(shelved.ref);
    await stored(judge, itemAt(actor, id), "system.proficiencytype").toBe("general");
  }
});

test("closing the pick window with no pick makes nothing", replaces, async ({ judge, player, ledger }) => {
  const shelved = await shelf(judge, ledger);
  const actor = await owned(ledger, shelved);
  const sheet = await abilitiesOf(player, actor);
  await editing(sheet);
  const before = await rowIds(sheet);

  const win = await opens(button(sheet, "general"));
  expect((await offered(win)).length).toBeGreaterThan(0);
  await shut(win);

  expect(await rowIds(sheet)).toEqual(before);
  await stored(judge, actor.uuid, "items").toEqual([]);
});

test("Blank where the class has a list makes an empty class proficiency and opens its sheet", replaces, async ({ judge, player, ledger }) => {
  const shelved = await shelf(judge, ledger);
  const actor = await owned(ledger, shelved, shelved.cls);
  const sheet = await abilitiesOf(player, actor);
  await editing(sheet);
  const before = await rowIds(sheet);

  const win = await opens(button(sheet, "class"));
  expect((await offered(win)).length).toBe(1);
  await blank(win).click();
  await expect(win).toHaveCount(0);

  const id = await gained(sheet, before);
  await stored(judge, itemAt(actor, id), "system.proficiencytype").toBe("class");
  await stored(judge, itemAt(actor, id), "name").toBe(ADD("new.class"));
  await stored(judge, itemAt(actor, id), GRANTED).toBe(null);
  const made = player.locator(`[id$="-Item-${id}"]`);
  await expect(made).toBeVisible();
  await shut(made);
});

test("a character with no class gets a blank class proficiency and its sheet at once, with no window offered", replaces, async ({ judge, player, ledger }) => {
  const shelved = await shelf(judge, ledger);
  const actor = await owned(ledger, shelved);
  const sheet = await abilitiesOf(player, actor);
  await editing(sheet);
  const before = await rowIds(sheet);

  const made = await opens(button(sheet, "class"));
  const id = await gained(sheet, before);
  await expect(made).toHaveAttribute("id", new RegExp(id));
  await expect(player.locator('select[name="ref"]')).toHaveCount(0);
  await stored(judge, itemAt(actor, id), "type").toBe("ability");
  await stored(judge, itemAt(actor, id), "system.proficiencytype").toBe("class");
  await stored(judge, itemAt(actor, id), "name").toBe(ADD("new.class"));
  await shut(made);
});

test("the general list a Player is offered holds the library's general proficiencies and files the pick as general @corpus", replaces, async ({ judge, player, ledger }) => {
  const rows = await indexRows(judge, "ability", ["system.proficiencytype", COOKBOOK]);
  const library = new Set(rows.filter((r) => r.pack && r.at["system.proficiencytype"] === "general" && r.at[COOKBOOK]).map((r) => r.at[COOKBOOK]));
  if (!library.size) blocked("needs import: a general proficiency in the world's library");
  const shelved = await shelf(judge, ledger);
  const actor = await owned(ledger, shelved);
  const sheet = await abilitiesOf(player, actor);
  await editing(sheet);
  const before = await rowIds(sheet);

  const win = await opens(button(sheet, "general"));
  const refs = (await offered(win)).map((o) => o.ref);
  const imported = refs.filter((ref) => !ref.startsWith("uuid:"));
  expect(imported.length).toBeGreaterThan(0);
  expect(imported.every((ref) => library.has(ref))).toBe(true);
  await add(win, imported[0]);

  const id = await gained(sheet, before);
  await stored(judge, itemAt(actor, id), "system.proficiencytype").toBe("general");
  await stored(judge, itemAt(actor, id), GRANTED).toBe(imported[0]);
});
