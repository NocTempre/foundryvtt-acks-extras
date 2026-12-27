/**
 * What a press does to a window that redraws itself. Two behaviours, each on
 * the surface that is cheapest to reach from a seat:
 *
 * - Keyboard focus (`scripts/lib/press-focus.mjs`): a character sheet's Effects
 *   tab lists the effects an item transfers, one toggle per row, all with one
 *   `data-action`. A real Enter, a real Space and a real pointer press on one
 *   toggle write the effect, the sheet redraws, and focus is on the same row's
 *   toggle afterwards, on the Judge's seat and on the owner's. Core restores
 *   focus only for a control with an id or a name; these have neither.
 * - A change under a press (`scripts/lib/press-safe-change.mjs`): the spell
 *   sheet's effect editor lists a summon row's creatures, each with a Number
 *   box that writes on change. A figure typed into a box and then Remove pressed
 *   while the box still has focus must land the figure and the removal both; a
 *   Tab away lands the figure at once.
 *
 * Every document here is the test's own and is swept at its end.
 */
import { test, expect, live, label, openSheet, opens, tab, stored, playerIds, tagOf, OWNER, reach } from "../fixtures.mjs";

live(import.meta.url);

test("a keyboard or pointer press on an effect's toggle leaves focus on that toggle after the sheet redraws", { annotation: { type: "replaces", description: "test-press-focus" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const hero = await ledger.create("Actor", { name: `Press focus hero ${tag}`, type: "character", ownership: { default: 0, [ids.player]: OWNER } });
  const gear = await ledger.create("Item", { name: `Press focus gear ${tag}`, type: "item" }, { parent: hero.uuid });
  const first = await ledger.create("ActiveEffect", { name: `Press focus first ${tag}`, transfer: true, disabled: false }, { parent: gear.uuid });
  const second = await ledger.create("ActiveEffect", { name: `Press focus second ${tag}`, transfer: true, disabled: false }, { parent: gear.uuid });

  for (const page of [judge, player]) {
    const sheet = await openSheet(page, hero.uuid);
    await tab(sheet, "effects");
    // The second of two rows that share one control identity: focus must come back to it, not to the first.
    const row = sheet.locator(`[data-effect-id="${second.id}"]`);
    const off = row.getByRole("button", { name: label("ACKS-CHARACTER.effects.itemOff") });
    const on = row.getByRole("button", { name: label("ACKS-CHARACTER.effects.itemOn") });

    await off.focus();
    await expect(off).toBeFocused();
    await page.keyboard.press("Enter");
    // The toggle's name changes only in the redrawn sheet, so the new control is the successor.
    await expect(on).toBeVisible();
    await expect(on).toBeFocused();
    await stored(judge, second.uuid, "disabled").toBe(true);

    await page.keyboard.press("Space");
    await expect(off).toBeVisible();
    await expect(off).toBeFocused();
    await stored(judge, second.uuid, "disabled").toBe(false);

    await off.click();
    await expect(on).toBeVisible();
    await expect(on).toBeFocused();
    await stored(judge, second.uuid, "disabled").toBe(true);

    await on.click();
    await expect(off).toBeVisible();
    await expect(off).toBeFocused();
    await stored(judge, second.uuid, "disabled").toBe(false);
    await stored(judge, first.uuid, "disabled").toBe(false);
  }
});

test("a figure typed into a summon list and then Remove pressed lands both, and a Tab away lands the figure at once", { annotation: { type: "replaces", description: "test-press-safe-change" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [one, two] = [
    await ledger.create("Actor", { name: `Press change beast one ${tag}`, type: "monster" }),
    await ledger.create("Actor", { name: `Press change beast two ${tag}`, type: "monster" }),
  ];
  const spell = await ledger.create("Item", { name: `Press change spell ${tag}`, type: "spell", system: { lvl: 1 } });
  const effects = "flags.acks-extras.spell.effects";

  // The row is made in the spell sheet's own editor: a summon row, then its two creatures by their uuid.
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "mechanics");
  await opens(sheet.locator('[data-action="effectAdd"]'));
  // Adding a creature closes the editor and opens the row again in a new window, so the editor is found by what it holds.
  const editor = judge.locator('[id^="acks-extras-effect-"]');
  await (await reach(editor, 'select[name="type"]')).selectOption("summon");
  const boxes = editor.locator("[data-summon-amount]");
  const named = [];
  for (const beast of [one, two]) {
    await (await reach(editor, "[data-summon-add]")).fill(beast.uuid);
    await (await reach(editor, '[data-action="summonAdd"]')).click();
    // The write lands before the editor is rewritten, so the next fill finds the new window.
    named.push({ type: "summon", ref: beast.uuid });
    await stored(judge, spell.uuid, effects).toMatchObject(named);
    await expect(boxes).toHaveCount(named.length);
  }

  // No press under way: leaving the box writes its figure at once.
  const firstBox = editor.locator('[data-summon-amount][data-index="0"]');
  await firstBox.fill("5");
  await firstBox.press("Tab");
  await stored(judge, spell.uuid, effects).toMatchObject([{ ref: one.uuid, amount: 5 }, { ref: two.uuid }]);

  // A press on Remove while the box still holds focus: the click is not lost to the box's own write, and the figure is not lost to the click.
  await (await reach(editor, '[data-summon-amount][data-index="0"]')).fill("3");
  await (await reach(editor, '[data-action="summonRemove"][data-index="1"]')).click({ delay: 400 });
  await stored(judge, spell.uuid, effects).toMatchObject([{ type: "summon", ref: one.uuid, amount: 3 }]);
  await expect(boxes).toHaveCount(1);
  await expect(boxes).toHaveValue("3");
});
