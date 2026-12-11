/**
 * A cast card as the seats that own what it names see it: a Judge's cast lands
 * on two targets, and the seat that owns one of them is offered the press that
 * takes its entry back and no press on the other; and a spell whose damage row
 * states no die, cast from a Player's own sheet, asks that seat for a figure
 * once and the card rolls it. Spells, characters and dice are the tests' own
 * and are swept at their ends. The row of each spell is made in the spell
 * sheet's own editor, as `cast-dialog.spec.mjs` makes it.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, stored, rig, sidebarTab, viewScene, playerIds, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

/** A spell on a character owned as `ownership` says, its one damage row made in the spell sheet's editor: rolling `roll`, or stating no die where `roll` is blank. */
async function caster(judge, ledger, tag, { roll, ownership = { default: 0 } }) {
  const hero = await ledger.create("Actor", { name: `Cast card caster ${tag}`, type: "character", system: { spells: { enabled: true } }, ownership });
  const spell = await ledger.create("Item", { name: `Cast card spell ${tag}`, type: "spell", system: { lvl: 1 } }, { parent: hero.uuid });
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]'));
  if (roll) {
    await editor.locator('input[name="roll"]').fill(roll);
    await editor.locator('input[name="roll"]').blur();
  }
  // A new row acts on the caster; this one is aimed at what the seat targets, and no save governs it.
  await editor.locator('select[name="appliesTo"]').selectOption("target");
  await editor.locator('select[name="saveEffect"]').selectOption("none");
  await stored(judge, spell.uuid, "flags.acks-extras.spell.effects").toMatchObject([{ type: "damage", appliesTo: "target", saveEffect: "none", ...(roll ? { roll } : {}) }]);
  await shut(editor);
  await shut(sheet);
  return { hero, spell };
}

/** Press Cast on the spell's row on the character's Magic tab; the sheet and the dialog it opens are answered. */
async function openCast(page, hero, spell) {
  const open = await openSheet(page, hero.uuid);
  await tab(open, "magic");
  const dialog = await opens(open.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`));
  return { sheet: open, dialog };
}

/** The cast cards of the spell named `name` on a seat's chat: the system's own card for the cast has no table, the module's has one. */
async function castCard(page, name) {
  await sidebarTab(page, "chat");
  return page.locator("#chat [data-message-id]").filter({ hasText: name }).filter({ has: page.locator("table") });
}

/** The damage window a cast opens for a row that states no die: found by its error line. */
const dieWindow = (page) => page.getByRole("dialog").filter({ has: page.locator("[data-spell-die-error]") });

test("the seat that owns one target is offered the press that takes its entry back, and the one it does not own has none", { annotation: { type: "replaces", description: "close-magic" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const sides = 4 + Math.floor(Math.random() * 5);
  const hp = 1 + Math.floor(Math.random() * 3);
  const { hero, spell } = await caster(judge, ledger, tag, { roll: `1d${sides}` });
  const ids = await playerIds(judge);
  const mine = await ledger.create("Actor", { name: `Cast card owned ${tag}`, type: "character", system: { hp: { value: hp } }, ownership: { default: 0, [ids.player]: OWNER } });
  const other = await ledger.create("Actor", { name: `Cast card other ${tag}`, type: "character", system: { hp: { value: hp } }, ownership: { default: 0 } });
  const scene = await ledger.create("Scene", { name: `Cast card scene ${tag}`, width: 2000, height: 2000 });
  for (const [i, actor] of [hero, mine, other].entries()) await ledger.create("Token", { name: actor.name, actorId: actor.id, x: 300 + 300 * i, y: 300, actorLink: true }, { parent: scene.uuid });
  await viewScene(judge, scene.id);

  // The Judge casts the one damage row at both targets, dropped from the Actors directory.
  const { dialog } = await openCast(judge, hero, spell);
  const actors = await sidebarTab(judge, "actors");
  for (const actor of [mine, other]) await actors.locator(`[data-entry-id="${actor.id}"]`).dragTo(dialog.getByText(label("ACKS-MAGIC.cast.dialog.drop")));
  await expect(dialog.locator('[data-action="untarget"]')).toHaveCount(2);
  await rig(judge, 0);
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
  await stored(judge, mine.uuid, "system.hp.value").toBe(hp - sides);
  await stored(judge, other.uuid, "system.hp.value").toBe(hp - sides);

  // The Judge's seat is drawn the press on both rows: an entry that stands applied is undoable on the other row too.
  const onJudge = await castCard(judge, spell.name);
  await expect(onJudge.locator("tr").filter({ hasText: other.name }).locator('[data-action="magicCastUndo"]')).toHaveCount(1);

  // The Player owns neither the caster nor the card: the row of the target it owns offers the one press, and nothing is offered on the other row or beside the figures.
  const seen = await castCard(player, spell.name);
  await expect(seen).toHaveCount(1);
  const ownRow = seen.locator("tr").filter({ hasText: mine.name });
  const otherRow = seen.locator("tr").filter({ hasText: other.name });
  await expect(ownRow.locator('[data-action="magicCastUndo"]')).toHaveCount(1);
  await expect(otherRow).toHaveCount(1);
  await expect(otherRow.locator('[data-action^="magicCast"]')).toHaveCount(0);
  await expect(seen.locator('[data-action="magicCastApply"]')).toHaveCount(0);

  // The press writes the owned target alone, and its row stops offering it.
  await ownRow.locator('[data-action="magicCastUndo"]').click();
  await stored(judge, mine.uuid, "system.hp.value").toBe(hp);
  await expect(ownRow.locator('[data-action="magicCastUndo"]')).toHaveCount(0);
  await expect(otherRow.locator('[data-action^="magicCast"]')).toHaveCount(0);
  await stored(judge, other.uuid, "system.hp.value").toBe(hp - sides);
});

test("a damage row that states no die asks its caster's owner for a figure once, and the card rolls it", { annotation: { type: "replaces", description: "magic-spell-die" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  // A flat figure of the test's own: the field takes whatever the row's own roll field takes.
  const figure = String(3 + Math.floor(Math.random() * 6));
  const ids = await playerIds(judge);
  const { hero, spell } = await caster(judge, ledger, tag, { roll: "", ownership: { default: 0, [ids.player]: OWNER } });
  await stored(judge, spell.uuid, "flags.acks-extras.spellDie").toBeNull();

  const { sheet, dialog } = await openCast(player, hero, spell);
  await dialog.locator('[data-action="cast"]').click();
  const win = dieWindow(player);
  await expect(win).toHaveCount(1);
  await expect(win.getByText(label("ACKS-MAGIC.spellDie.copyLabel"))).toBeVisible();
  await expect(win.locator("[data-spell-die-error]")).toBeHidden();

  // A word is refused on the window, which stays open and marks the field; the ticked box turns the button to Save.
  await win.locator('input[name="keep"]').check();
  await win.locator('input[name="formula"]').fill("a lot");
  await expect(win.locator('button[data-action="attack"]')).toContainText(label("ACKS-MAGIC.spellDie.save"));
  await win.locator('button[data-action="attack"]').click();
  await expect(win.locator("[data-spell-die-error]")).toBeVisible();
  await expect(win.locator('input[name="formula"]')).toHaveAttribute("aria-invalid", "true");
  await expect(win).toHaveCount(1);

  // The figure is taken, the window closes, and the card rolls it.
  await win.locator('input[name="formula"]').fill(figure);
  await win.locator('button[data-action="attack"]').click();
  await expect(win).toHaveCount(0);
  const card = await castCard(player, spell.name);
  await expect(card).toHaveCount(1);
  await expect(card.locator(`[data-tooltip-text="${label("ACKS-MAGIC.cast.tip.roll", { formula: figure, detail: figure, total: figure })}"]`).first()).toBeAttached();
  await stored(judge, spell.uuid, "flags.acks-extras.spellDie").not.toBeNull();

  // The Judge's seat is whispered the offer to keep the figure for every copy, with its one press; the seat that sent it is shown the card and no press.
  await sidebarTab(judge, "chat");
  await expect(judge.locator("#chat [data-spell-die-offer]").filter({ hasText: spell.name })).toHaveCount(1);
  await sidebarTab(player, "chat");
  await expect(player.locator("#chat [data-spell-die-offer]").filter({ hasText: spell.name })).toHaveCount(1);
  await expect(player.locator("#chat [data-spell-die-offer]").filter({ hasText: spell.name }).locator("[data-spell-die-offer-save]:visible")).toHaveCount(0);

  // The next cast asks nothing: its card posts with no window.
  const again = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`));
  await again.locator('[data-action="cast"]').click();
  await expect(await castCard(player, spell.name)).toHaveCount(2);
  await expect(dieWindow(player)).toHaveCount(0);
});
