// @ts-check
/**
 * A power that casts a spell, set by hand and pressed as a player presses it: the spell goes in the socket of the
 * ability's own effect row, the press on the Abilities tab posts the cast's card, spends the use and then refuses, and
 * the card says the caster wears armor past their training. The caster, power, spell and armor are the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<{ id: string, uuid: string, name: string }> }} Ledger */

const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));
const { openSheet, opens, label } = /** @type {{ openSheet: (page: Page, uuid: string) => Promise<Locator>, opens: (control: Locator) => Promise<Locator>, label: (key: string, data?: Record<string, unknown>) => string }} */ (/** @type {unknown} */ (fixtures));
const { expect, live, tab, shut, stored, fillSocket, chooseClass, sidebarTab, tagOf, reach } = fixtures;
const { recorded } = fixtures.casts;

live(import.meta.url);

test("a power with a spell in its socket casts it, spends its use, and warns of armor its holder isn't trained in", { annotation: { type: "replaces", description: "a hand walk of a power that casts a spell" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const spell = await ledger.create("Item", { name: `Power spell ${tag}`, type: "spell", system: { lvl: 1 } });
  const klass = await ledger.create("Item", { name: `Power class ${tag}`, type: "acks-extras.class", system: { hitDie: "1d4", levels: [{ level: 1, xp: 0, title: "", hd: "1d4" }] } });
  const hero = await ledger.create("Actor", { name: `Power caster ${tag}`, type: "character", system: { details: { level: 1 } } });
  // Armor stands in the way of a class's own powers, not of an ability of any other kind.
  const power = await ledger.create("Item", recorded({ name: `Power ${tag}`, type: "ability" }, { extras: { category: "classPower" } }), { parent: hero.uuid });
  const suit = await ledger.create("Item", { name: `Power armor ${tag}`, type: "armor", system: { type: "heavy", equipped: true } }, { parent: hero.uuid });

  // The class window keeps the training on an effect of the class.
  const trade = await openSheet(judge, klass.uuid);
  await tab(trade, "combat");
  await trade.locator('select[name="training.armour"]').selectOption("light");
  await stored(judge, klass.uuid, "effects.length").toBe(1);
  await expect(trade.locator('select[name="training.armour"]')).toHaveValue("light");
  await shut(trade);

  // The spell's one row, so its cast has a card.
  const words = await openSheet(judge, spell.uuid);
  await tab(words, "mechanics");
  const effect = await opens(words.locator('[data-action="effectAdd"]'));
  await (await reach(effect, 'input[name="roll"]')).fill("1");
  await effect.locator('input[name="roll"]').blur();
  await stored(judge, spell.uuid, "flags.acks-extras.spell.effects").toMatchObject([{ type: "damage", roll: "1" }]);
  await shut(effect);
  await shut(words);

  const sheet = await openSheet(judge, power.uuid);
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]'));
  await (await reach(editor, 'select[name="type"]')).selectOption("spellLike");
  await fillSocket(await reach(editor, '[data-bucket="spell"]'), spell.uuid);
  await (await reach(editor, 'select[name="frequency"]')).selectOption("perDay");
  await stored(judge, power.uuid, "flags.acks-extras.extras.effects").toMatchObject([{ type: "spellLike", spell: spell.name, spellRef: { uuid: spell.uuid }, frequency: "perDay" }]);
  await shut(editor);
  await shut(sheet);

  const open = await openSheet(judge, hero.uuid);
  await chooseClass(open, klass.uuid);
  await tab(open, "abilities");
  const press = open.locator(`[data-item-id="${power.id}"] [data-action="abilityUse"]`);
  await press.click();
  await sidebarTab(judge, "chat");
  const card = judge.locator("#chat [data-message-id]").filter({ hasText: spell.name }).filter({ has: judge.locator("table") });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(label("ACKS-MAGIC.cast.gear.worn", { name: hero.name, gear: suit.name }));
  await press.click();
  await expect(judge.locator("#notifications")).toContainText(power.name);
  await expect(card).toHaveCount(1);
});
