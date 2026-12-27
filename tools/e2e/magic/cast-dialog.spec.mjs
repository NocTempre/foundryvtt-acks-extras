/**
 * The cast dialog, opened where a user opens it: the Cast control on a spell's
 * row on a character sheet's Magic tab. The spell's one effect row is made in
 * the spell sheet's own editor (Mechanics tab, Add effect), so the dice and the
 * figures here are the test's and no book's. Targets are the seat's own: a
 * Judge drops an Actor from the Actors directory on the dialog, with the scene
 * viewed from the Scenes tab. Every document here is the test's own and is
 * swept at its end.
 */
import { test, expect, live, label, frames, openSheet, opens, tab, shut, stored, rig, sidebarTab, viewScene, tagOf, reach } from "../fixtures.mjs";

live(import.meta.url);

/** A spell on a character, its one effect row made in the spell sheet's editor: a damage row rolling `roll`, or a row of `kind`. `owned` makes the character a Player's too. */
async function caster(/** @type {import("@playwright/test").Page} */ judge, /** @type {{create: (type: string, data: object, opts?: object) => Promise<{id: string, uuid: string, name: string}>}} */ ledger, /** @type {string} */ tag, /** @type {{roll?: string, kind?: string, owned?: boolean}} */ { roll, kind = "damage", owned }) {
  const hero = await ledger.create("Actor", { name: `Cast dialog caster ${tag}`, type: "character", system: { spells: { enabled: true } }, ownership: owned ? { default: 3 } : {} });
  const spell = await ledger.create("Item", { name: `Cast dialog spell ${tag}`, type: "spell", system: { lvl: 1 } }, { parent: hero.uuid });
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]'));
  if (roll) {
    await (await reach(editor, 'input[name="roll"]')).fill(roll);
    await editor.locator('input[name="roll"]').blur();
  } else await (await reach(editor, 'select[name="type"]')).selectOption(kind);
  // A new row acts on the caster; this one is aimed at what the seat targets, and no save governs it.
  await (await reach(editor, 'select[name="appliesTo"]')).selectOption("target");
  await (await reach(editor, 'select[name="saveEffect"]')).selectOption("none");
  await stored(judge, spell.uuid, "flags.acks-extras.spell.effects").toMatchObject([{ type: kind, appliesTo: "target", saveEffect: "none", ...(roll ? { roll } : {}) }]);
  await shut(editor);
  await shut(sheet);
  return { hero, spell };
}

/** A scene holding a token of each actor, viewed on the Judge's seat. */
async function stage(/** @type {import("@playwright/test").Page} */ judge, /** @type {{create: (type: string, data: object, opts?: object) => Promise<{id: string, uuid: string, name: string}>}} */ ledger, /** @type {string} */ tag, /** @type {{id: string, name: string}[]} */ actors) {
  const scene = await ledger.create("Scene", { name: `Cast dialog scene ${tag}`, width: 2000, height: 2000 });
  for (const [i, actor] of actors.entries()) await ledger.create("Token", { name: actor.name, actorId: actor.id, x: 300 + 300 * i, y: 300, actorLink: true }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
}

/** Right-click Cast on the spell's row on the character's Magic tab, and answer the dialog it opens and the sheet beneath it. */
async function openCast(/** @type {import("@playwright/test").Page} */ page, /** @type {{uuid: string}} */ hero, /** @type {{id: string}} */ spell) {
  const sheet = await openSheet(page, hero.uuid);
  await tab(sheet, "magic");
  const dialog = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  return { sheet, dialog };
}

/** The cast cards of the spell named `name` on a seat's chat: the system's own card for the cast has no table, the module's has one. */
async function castCard(/** @type {import("@playwright/test").Page} */ page, /** @type {string} */ name) {
  await sidebarTab(page, "chat");
  return page.locator("#chat [data-message-id]").filter({ hasText: name }).filter({ has: page.locator("table") });
}

/** Drop the Actors directory's entry for `actor` on the dialog's targets. */
async function dropOn(/** @type {import("@playwright/test").Locator} */ dialog, /** @type {{id: string}} */ actor) {
  const actors = await sidebarTab(dialog.page(), "actors");
  await actors.locator(`[data-entry-id="${actor.id}"]`).dragTo(dialog.getByText(label("ACKS-MAGIC.cast.dialog.drop")));
}

test("Cancel on the cast dialog spends nothing and Cast posts one card to both seats", { annotation: { type: "replaces", description: "test-cast-dialog" } }, async ({ judge, player, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 8);
  const { hero, spell } = await caster(judge, ledger, tag, { roll: "1d6", owned: true });

  // The Player's right click opens the board first: the spell and its caster are named, and Cancel leaves no card and no spend.
  const { sheet, dialog } = await openCast(player, hero, spell);
  await expect(dialog.getByRole("heading", { name: spell.name })).toBeVisible();
  await expect(dialog.getByText(hero.name)).toBeVisible();
  await dialog.locator('[data-action="cancel"]').click();
  await expect(dialog).toHaveCount(0);
  await stored(judge, spell.uuid, "system.cast").toBe(0);
  await expect(await castCard(player, spell.name)).toHaveCount(0);

  // Closing the window by its header is a cancel too.
  const closed = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  await shut(closed);
  await stored(judge, spell.uuid, "system.cast").toBe(0);
  await expect(await castCard(player, spell.name)).toHaveCount(0);

  // Cast closes it, spends once, and the card is on both seats with its message holding the spell.
  const again = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  await again.locator('[data-action="cast"]').click();
  await expect(again).toHaveCount(0);
  const posted = await castCard(player, spell.name);
  await expect(posted).toHaveCount(1);
  await expect(await castCard(judge, spell.name)).toHaveCount(1);
  await stored(judge, spell.uuid, "system.cast").toBe(1);
  const messageId = await posted.getAttribute("data-message-id");
  await stored(judge, `ChatMessage.${messageId}`, "flags.acks-extras.castCard.spellUuid").toBe(spell.uuid);
});

test("targets are the seat's own: a drop adds one, X releases it, Add my token adds the caster, and the card carries them as they stood at Cast", { annotation: { type: "replaces", description: "test-cast-dialog" } }, async ({ judge, player, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 8);
  // The die every roll reads is its top face, so the figure is the sides of a die of the test's own.
  const sides = 4 + Math.floor(Math.random() * 5);
  // Hit points of the test's own, kept under the maximum a new character starts with (a value above it is brought down to it by the damage).
  const hp = 1 + Math.floor(Math.random() * 3);
  const { hero, spell } = await caster(judge, ledger, tag, { roll: `1d${sides}`, owned: false });
  const foe = /** @type {{id: string, uuid: string, name: string}} */ (await ledger.create("Actor", { name: `Cast dialog foe ${tag}`, type: "character", system: { hp: { value: hp } } }));
  await stage(judge, ledger, tag, [hero, foe]);

  const { sheet, dialog } = await openCast(judge, hero, spell);
  const rows = dialog.locator('[data-action="untarget"]');
  await expect(rows).toHaveCount(0);
  await dropOn(dialog, foe);
  await expect(rows).toHaveCount(1);
  await expect(dialog.getByText(foe.name)).toBeVisible();
  await rows.click();
  await expect(rows).toHaveCount(0);

  await dropOn(dialog, foe);
  await expect(rows).toHaveCount(1);
  await dialog.locator('[data-action="addMine"]').click();
  await expect(rows).toHaveCount(2);
  await rig(judge, 0);
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);

  // Both targets are on the card, a Judge's cast is applied at once, and the rolled figure is off the foe's hit points; Undo on its row puts them back.
  const posted = await castCard(judge, spell.name);
  const foeRow = posted.locator("tr").filter({ hasText: foe.name });
  await expect(foeRow).toHaveCount(1);
  await expect(posted.locator("tr").filter({ hasText: hero.name })).toHaveCount(1);
  await stored(judge, foe.uuid, "system.hp.value").toBe(hp - sides);

  // A seat that owns neither the caster nor a target sees the card and is offered no press.
  const seen = await castCard(player, spell.name);
  await expect(seen).toHaveCount(1);
  await expect(seen.locator('[data-action^="magicCast"]')).toHaveCount(0);

  await foeRow.locator('[data-action="magicCastUndo"]').click();
  await stored(judge, foe.uuid, "system.hp.value").toBe(hp);

  // A click casts at the targets the seat holds, with no window.
  const windows = /** @type {number} */ (await frames(judge).count());
  await sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`).click();
  await expect(posted).toHaveCount(2);
  await expect(frames(judge)).toHaveCount(windows);
  await stored(judge, foe.uuid, "system.hp.value").toBe(hp - sides);

  // The amount typed over stands in place of the one rolled, and the card says what it was.
  const typed = await opens(posted.last().locator("tr").filter({ hasText: foe.name }).locator('[data-action="magicCastAmount"]'));
  await typed.locator('input[name="amount"]').fill("1");
  await typed.locator('[data-action="once"]').click();
  await stored(judge, foe.uuid, "system.hp.value").toBe(hp - 1);
  await expect(posted.last().getByText(label("ACKS-MAGIC.cast.changed.typed", { from: sides, to: 1 }))).toBeVisible();
});

test("a weapon is picked for each holder in the dialog, the pick survives the bucket changing, and the card destroys the one picked", { annotation: { type: "replaces", description: "test-cast-dialog" } }, async ({ judge, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 8);
  const { hero, spell } = await caster(judge, ledger, tag, { kind: "destroyItem", owned: false });
  const foe = await ledger.create("Actor", { name: `Cast dialog foe ${tag}`, type: "character" });
  const edge = await ledger.create("Item", { name: `Cast dialog edge ${tag}`, type: "weapon", system: { equipped: true } }, { parent: foe.uuid });
  const haft = await ledger.create("Item", { name: `Cast dialog haft ${tag}`, type: "weapon" }, { parent: foe.uuid });
  // The caster holds two weapons too, so it is a holder of its own once Add my token puts it in the bucket.
  const guard = await ledger.create("Item", { name: `Cast dialog guard ${tag}`, type: "weapon", system: { equipped: true } }, { parent: hero.uuid });
  const spare = await ledger.create("Item", { name: `Cast dialog spare ${tag}`, type: "weapon" }, { parent: hero.uuid });
  await stage(judge, ledger, tag, [hero, foe]);

  const { dialog } = await openCast(judge, hero, spell);
  await dropOn(dialog, foe);
  const pill = (item) => dialog.locator(`[data-action="pickWeapon"][data-weapon="${item.id}"]`);
  await expect(pill(edge)).toHaveAttribute("aria-pressed", "true");
  await pill(haft).click();
  await expect(pill(haft)).toHaveAttribute("aria-pressed", "true");
  await expect(pill(edge)).toHaveAttribute("aria-pressed", "false");

  // Another target joining re-reads the bucket; the pick is the dialog's, so it stays.
  await dialog.locator('[data-action="addMine"]').click();
  await expect(dialog.locator('[data-action="untarget"]')).toHaveCount(2);
  await expect(pill(haft)).toHaveAttribute("aria-pressed", "true");

  // The newcomer's pick is its own: it opens on its equipped weapon, changing it leaves the first holder's alone.
  await expect(pill(guard)).toHaveAttribute("aria-pressed", "true");
  await pill(spare).click();
  await expect(pill(spare)).toHaveAttribute("aria-pressed", "true");
  await expect(pill(guard)).toHaveAttribute("aria-pressed", "false");
  await expect(pill(haft)).toHaveAttribute("aria-pressed", "true");
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);

  const posted = await castCard(judge, spell.name);
  const foeRow = posted.locator("tr").filter({ hasText: foe.name });
  const heroRow = posted.locator("tr").filter({ hasText: hero.name });
  // A Judge's cast is applied at once: each row names the weapon picked for its holder as destroyed, and only that one is marked.
  await expect(foeRow.getByText(label("ACKS-MAGIC.cast.detail.destroyed", { name: haft.name }))).toBeVisible();
  await stored(judge, haft.uuid, "flags.acks-extras.destroyed").toBe(true);
  await stored(judge, edge.uuid, "flags.acks-extras.destroyed").toBe(null);
  await expect(heroRow.getByText(label("ACKS-MAGIC.cast.detail.destroyed", { name: spare.name }))).toBeVisible();
  await stored(judge, spare.uuid, "flags.acks-extras.destroyed").toBe(true);
  await stored(judge, guard.uuid, "flags.acks-extras.destroyed").toBe(null);
});

test("targets holding more Hit Dice than the spell's pool are warned of on the Judge's board, and the warning goes with the extra target", { annotation: { type: "replaces", description: "a hand walk of a Hit Dice pool" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { hero, spell } = await caster(judge, ledger, tag, { roll: "1d6" });
  const [first, second] = [await ledger.create("Actor", { name: `Pool first ${tag}`, type: "character", system: { details: { level: 2 } } }), await ledger.create("Actor", { name: `Pool second ${tag}`, type: "character", system: { details: { level: 2 } } })];
  await stage(judge, ledger, tag, [hero, first, second]);

  // The spell affects a pool of three Hit Dice, set on its own sheet.
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "target");
  await sheet.locator('select[name="flags.acks-extras.spell.target.model"]').selectOption("hdPool");
  const pool = sheet.locator('[data-figure="target.hdPool"]');
  await pool.locator('[data-kind="flat"]').click();
  await pool.locator('input[type="number"]').fill("3");
  await pool.locator('input[type="number"]').blur();
  await stored(judge, spell.uuid, "flags.acks-extras.spell.target.hdPool.flat").toBe(3);
  await shut(sheet);

  const { dialog } = await openCast(judge, hero, spell);
  const warned = dialog.getByText(label("ACKS-MAGIC.cast.notice.verdict.overPool", { over: 1, max: 3 }));
  await dropOn(dialog, first);
  await expect(dialog.locator('[data-action="untarget"]')).toHaveCount(1);
  await expect(warned).toHaveCount(0);
  await dropOn(dialog, second);
  await expect(warned).toBeVisible();
  await dialog.locator('[data-action="untarget"]').first().click();
  await expect(warned).toHaveCount(0);
});
