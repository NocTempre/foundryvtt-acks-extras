// @ts-check
/**
 * A caster of two spell lists on the character sheet: each list has a tab that shows its own spells, each with its
 * level; a spell on both is cast from the list whose tab it is pressed on, or the one the cast window is told; the
 * edit switch brings out what sets the tabs up, and its round arrows send a spell to the other list; and a day's
 * study is marked on the list it was missed for. The class, its lists and its spells are the test's own.
 */
import { test, expect, live, label, openSheet, opens, shut, tab, stored, tagOf } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{create: (type: string, data: object, opts?: object) => Promise<{id: string, uuid: string}>}} Ledger */

const FLAGS = "flags.acks-extras";
const USED = `${FLAGS}.classes.pools`;

/** @type {(key: string, repertoire: string) => object} A list with one slot at the first level and one at the second. */
const list = (key, repertoire) => ({ key, label: key, kind: "vancian", repertoire, slots: [{ atLevel: 1, s1: 1, s2: 1 }] });

/** @type {(judge: Page, spell: {uuid: string}) => Promise<void>} The spell put on both lists, on its own sheet: the second level of the one and the first of the other. */
async function onBoth(judge, spell) {
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "overview");
  for (const [i, { source, level }] of [{ source: "arcane", level: "2" }, { source: "divine", level: "1" }].entries()) {
    await sheet.locator('[data-action="listAdd"]').click();
    const field = (/** @type {string} */ name) => sheet.locator(`input[name="${FLAGS}.spell.lists.${i}.${name}"]`);
    await field("source").fill(source);
    await field("source").blur();
    await stored(judge, spell.uuid, `${FLAGS}.spell.lists.${i}.source`).toBe(source);
    await field("level").fill(level);
    await field("level").blur();
    await stored(judge, spell.uuid, `${FLAGS}.spell.lists.${i}.level`).toBe(Number(level));
  }
  await shut(sheet);
}

/** @type {(judge: Page, ledger: Ledger) => Promise<{hero: {uuid: string}, both: {id: string, uuid: string}, moon: {id: string, uuid: string}}>} A caster who studies one list and prays for the other, with a spell on both and one the first alone has. */
async function caster(judge, ledger) {
  const tag = tagOf();
  const called = `Two list class ${tag}`;
  await ledger.create("Item", { name: called, type: "acks-extras.class", system: { key: `twoList${tag}`, hitDie: "1d4", levels: [{ level: 1, xp: 0, title: "", hd: "1d4" }], casting: [list("arcane", "studious"), list("divine", "order")] } });
  const hero = await ledger.create("Actor", { name: `Two list caster ${tag}`, type: "character", system: { details: { level: 1, class: called }, spells: { enabled: true } } });
  /** @type {(name: string, on: string) => Promise<{id: string, uuid: string}>} */
  const spell = (name, on) => ledger.create("Item", { name: `${name} ${tag}`, type: "spell", system: { lvl: 1, class: on } }, { parent: hero.uuid });
  const both = await spell("Pale lantern", "");
  await onBoth(judge, both);
  return { hero, both, moon: await spell("Moon thorn", "arcane") };
}

/** @type {(sheet: Locator, key: string, id: string) => Locator} A spell's row on a list's page. */
const row = (sheet, key, id) => sheet.locator(`[data-list="${key}"] [data-item-id="${id}"]`);

/** @type {(spellRow: Locator, level: number) => Locator} The box on a spell's picture that says its level. */
const levelBox = (spellRow, level) => spellRow.getByRole("img", { name: new RegExp(`\\b${level}$`, "u") });

const replaces = { annotation: { type: "replaces", description: "two-list-caster" } };

test("each list's tab shows its own spells at that list's level, and a cast pays from the list it is pressed on or told", replaces, async ({ judge, ledger }) => {
  const { hero, both, moon } = await caster(judge, ledger);
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  await expect(row(sheet, "arcane", moon.id)).toBeVisible();
  await expect(levelBox(row(sheet, "arcane", both.id), 2)).toBeVisible();
  await tab(sheet, "magic2");
  await expect(row(sheet, "divine", moon.id)).toHaveCount(0);
  await expect(levelBox(row(sheet, "divine", both.id), 1)).toBeVisible();

  await row(sheet, "divine", both.id).locator('[data-action="spellCast"]').click();
  await stored(judge, hero.uuid, USED).toMatchObject({ divine: { s1: 1 } });

  // The slot of that list is spent; told the other in the window, the cast takes that one's.
  await tab(sheet, "magic");
  const dialog = await opens(row(sheet, "arcane", both.id).locator('[data-action="spellCast"]'), "right");
  await dialog.locator('input[name="payList"][value="arcane"]').check({ force: true });
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
  await stored(judge, hero.uuid, USED).toMatchObject({ arcane: { s2: 1 }, divine: { s1: 1 } });
});

test("the edit switch brings out the cross and the arrows, and the arrows send a spell to the other list and open its tab", replaces, async ({ judge, ledger }) => {
  const { hero, both } = await caster(judge, ledger);
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic2");
  const onArcane = row(sheet, "arcane", both.id);
  const onDivine = row(sheet, "divine", both.id);
  await expect(onDivine).toBeVisible();
  await expect(onDivine.locator('[data-action="spellForget"]')).toHaveCount(0);
  await expect(sheet.getByLabel(label("ACKS-MAGIC.study.waived"))).toHaveCount(0);

  // Taken off the one list, it stays on the other alone.
  await sheet.locator('[data-action="editMode"]').click();
  await onDivine.locator('[data-action="spellForget"]').click();
  await stored(judge, both.uuid, `${FLAGS}.heldFor`).toEqual(["arcane"]);
  await expect(onDivine).toHaveCount(0);
  await tab(sheet, "magic");
  await onArcane.locator('[data-action="spellCycle"]').click();
  await stored(judge, both.uuid, `${FLAGS}.heldFor`).toEqual(["divine"]);
  await expect(onDivine).toBeVisible();
  await expect(onArcane).toHaveCount(0);
});

test("a day's study missed is marked on its own list, and the same press takes it off", replaces, async ({ judge, ledger }) => {
  const { hero } = await caster(judge, ledger);
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  const missed = sheet.locator('[data-study="arcane"] [data-mark="missed"]');
  await missed.click();
  await expect(missed).toHaveAttribute("aria-pressed", "true");
  await stored(judge, hero.uuid, `${FLAGS}.dailyStudy.arcane.missed.length`).toBe(1);
  await stored(judge, hero.uuid, `${FLAGS}.dailyStudy.divine`).toBe(null);
  await missed.click();
  await expect(missed).toHaveAttribute("aria-pressed", "false");
  await stored(judge, hero.uuid, `${FLAGS}.dailyStudy.arcane.missed.length`).toBe(0);
});
