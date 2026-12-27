/**
 * A cast card as the seats that own what it names see it: a Judge's cast lands
 * on two targets, and the seat that owns one of them is offered the press that
 * takes its entry back and no press on the other; and a spell whose damage row
 * states no die, cast from a Player's own sheet, asks that seat for a figure
 * once and the card rolls it. A dispelling takes the spell it hits off its
 * target, and the press beside it puts the spell back. Spells, characters and
 * dice are the tests' own and are swept at their ends. The damage rows are made
 * in the spell sheet's own editor, as `cast-dialog.spec.mjs` makes them.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, stored, rig, sidebarTab, viewScene, playerIds, tagOf, OWNER, casts, play, reach } from "../fixtures.mjs";

live(import.meta.url);

/** A spell on a character owned as `ownership` says, its one damage row made in the spell sheet's editor: rolling `roll`, or stating no die where `roll` is blank. */
async function caster(/** @type {import("@playwright/test").Page} */ judge, /** @type {{create: (type: string, data: object, opts?: object) => Promise<{id: string, uuid: string, name: string}>}} */ ledger, /** @type {string} */ tag, /** @type {{roll: string, ownership?: Record<string, number>}} */ { roll, ownership = { default: 0 } }) {
  const hero = await ledger.create("Actor", { name: `Cast card caster ${tag}`, type: "character", system: { spells: { enabled: true } }, ownership });
  const spell = await ledger.create("Item", { name: `Cast card spell ${tag}`, type: "spell", system: { lvl: 1 } }, { parent: hero.uuid });
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]'));
  if (roll) {
    await (await reach(editor, 'input[name="roll"]')).fill(roll);
    await editor.locator('input[name="roll"]').blur();
  }
  // A new row acts on the caster; this one is aimed at what the seat targets, and no save governs it.
  await (await reach(editor, 'select[name="appliesTo"]')).selectOption("target");
  await (await reach(editor, 'select[name="saveEffect"]')).selectOption("none");
  await stored(judge, spell.uuid, "flags.acks-extras.spell.effects").toMatchObject([{ type: "damage", appliesTo: "target", saveEffect: "none", ...(roll ? { roll } : {}) }]);
  await shut(editor);
  await shut(sheet);
  return { hero, spell };
}

/** Right-click Cast on the spell's row on the character's Magic tab; the sheet and the dialog it opens are answered. */
async function openCast(/** @type {import("@playwright/test").Page} */ page, /** @type {{uuid: string}} */ hero, /** @type {{id: string}} */ spell) {
  const open = await openSheet(page, hero.uuid);
  await tab(open, "magic");
  const dialog = await opens(open.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  return { sheet: open, dialog };
}

/** The cast cards of the spell named `name` on a seat's chat: the system's own card for the cast has no table, the module's has one. */
async function castCard(/** @type {import("@playwright/test").Page} */ page, /** @type {string} */ name) {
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

  // The next cast asks for no die: its card posts from the board with no other window.
  const again = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  await again.locator('[data-action="cast"]').click();
  await expect(await castCard(player, spell.name)).toHaveCount(2);
  await expect(dieWindow(player)).toHaveCount(0);
});

/** A spell on a character of its own, its one row a `kind` acting on what the seat targets, made in the spell sheet's editor lasting as `lasts` says and, for a healing row, giving `roll` of the kind `healKind`. */
async function rowCaster(/** @type {import("@playwright/test").Page} */ judge, /** @type {{create: (type: string, data: object, opts?: object) => Promise<{id: string, uuid: string, name: string}>}} */ ledger, /** @type {string} */ name, /** @type {string} */ kind, { lasts = "", roll = "", healKind = "" } = {}) {
  const hero = await ledger.create("Actor", { name: `${name} caster`, type: "character", system: { spells: { enabled: true } } });
  const spell = await ledger.create("Item", { name: `${name} spell`, type: "spell", system: { lvl: 1 } }, { parent: hero.uuid });
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]'));
  await (await reach(editor, 'select[name="type"]')).selectOption(kind);
  await (await reach(editor, 'select[name="appliesTo"]')).selectOption("target");
  await (await reach(editor, 'select[name="saveEffect"]')).selectOption("none");
  if (lasts) await (await reach(editor, 'select[name="lasts"]')).selectOption(lasts);
  if (healKind) await (await reach(editor, 'select[name="healKind"]')).selectOption(healKind);
  if (roll) {
    await (await reach(editor, 'input[name="roll"]')).fill(roll);
    await editor.locator('input[name="roll"]').blur();
  }
  await stored(judge, spell.uuid, "flags.acks-extras.spell.effects").toMatchObject([{ type: kind, appliesTo: "target", saveEffect: "none", ...(lasts ? { lasts } : {}), ...(healKind ? { healKind } : {}), ...(roll ? { roll } : {}) }]);
  await shut(editor);
  await shut(sheet);
  return { hero, spell };
}

/** The Judge casts a spell from its own row at one target, dropped from the Actors directory, at a caster `level` typed where the caster has none. */
async function castAt(/** @type {import("@playwright/test").Page} */ judge, /** @type {{hero: {uuid: string}, spell: {id: string}}} */ { hero, spell }, /** @type {{id: string}} */ target, level = 0) {
  const { sheet, dialog } = await openCast(judge, hero, spell);
  if (level) await dialog.locator('input[name="casterLevel"]').fill(String(level));
  const actors = await sidebarTab(judge, "actors");
  await actors.locator(`[data-entry-id="${target.id}"]`).dragTo(dialog.getByText(label("ACKS-MAGIC.cast.dialog.drop")));
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
  await shut(sheet);
}

test("a dispelling throws against the spell on its target, and the press on its row puts the spell back", { annotation: { type: "replaces", description: "a hand walk of a dispelling cast" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const ward = await rowCaster(judge, ledger, `Dispel ward ${tag}`, "transform", { lasts: "duration" });
  const breaker = await rowCaster(judge, ledger, `Dispel breaker ${tag}`, "dispel", { lasts: "instant" });
  const bearer = await ledger.create("Actor", { name: `Dispel bearer ${tag}`, type: "character" });
  const scene = await ledger.create("Scene", { name: `Dispel scene ${tag}`, width: 2000, height: 2000 });
  for (const [i, actor] of [ward.hero, breaker.hero, bearer].entries()) await ledger.create("Token", { name: actor.name, actorId: actor.id, x: 300 + 300 * i, y: 300, actorLink: true }, { parent: scene.uuid });
  await viewScene(judge, scene.id);

  await castAt(judge, ward, bearer, 1);
  await stored(judge, bearer.uuid, "effects.0.flags.acks-extras.spellEffect.spellUuid").toBe(ward.spell.uuid);

  // Every die comes up at its top face, which always hits: the spell ends, and the row names it.
  await rig(judge, 0);
  await castAt(judge, breaker, bearer, 1);
  await stored(judge, bearer.uuid, "effects").toEqual([]);
  const row = (await castCard(judge, breaker.spell.name)).locator("tr").filter({ hasText: bearer.name });
  await expect(row).toContainText(ward.spell.name);
  await expect(row).toContainText(label("ACKS-MAGIC.cast.dispel.ended"));

  // The press opens the list of spells met; the one unticked goes back on the bearer.
  const board = await opens(row.locator('[data-action="magicCastEnds"]'));
  await board.getByRole("checkbox", { name: ward.spell.name }).uncheck();
  await board.locator('button[data-action="once"]').click();
  await stored(judge, bearer.uuid, "effects.0.flags.acks-extras.spellEffect.spellUuid").toBe(ward.spell.uuid);
  await expect(row).toContainText(label("ACKS-MAGIC.cast.dispel.stands"));
});

test("temporary hit points take the damage before the real ones, and Undo hands back what each lost", { annotation: { type: "replaces", description: "a hand walk of temporary hit points" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  // Invented figures: the first hit is inside the temporary hit points, and the second goes past what is left of them.
  const [hp, given, hit] = [10, 5, 3];
  const STACKS = "effects.0.flags.acks-extras.conditionStacks";
  // The system writes the healing rate of ten hit points as it prepares an actor, and throws where that one is not stored yet.
  const HEALS = "1d4";
  const giver = await rowCaster(judge, ledger, `Temporary giver ${tag}`, "heal", { lasts: "duration", roll: String(given), healKind: "temporary" });
  const striker = await rowCaster(judge, ledger, `Temporary striker ${tag}`, "damage", { roll: String(hit) });
  const bearer = await ledger.create("Actor", { name: `Temporary bearer ${tag}`, type: "character", system: { hp: { value: hp, max: hp, bhr: HEALS }, fight: { healingrate: HEALS } } });
  const scene = await ledger.create("Scene", { name: `Temporary scene ${tag}`, width: 2000, height: 2000 });
  for (const [i, actor] of [giver.hero, striker.hero, bearer].entries()) await ledger.create("Token", { name: actor.name, actorId: actor.id, x: 300 + 300 * i, y: 300, actorLink: true }, { parent: scene.uuid });
  await viewScene(judge, scene.id);

  await castAt(judge, giver, bearer);
  await stored(judge, bearer.uuid, STACKS).toBe(given);
  await stored(judge, bearer.uuid, "system.hp.value").toBe(hp);

  // The first hit is taken whole by the temporary ones, and the row of its card says what they went from and to.
  await castAt(judge, striker, bearer);
  await stored(judge, bearer.uuid, STACKS).toBe(given - hit);
  await stored(judge, bearer.uuid, "system.hp.value").toBe(hp);
  const cards = await castCard(judge, striker.spell.name);
  await expect(cards.last().locator("tr").filter({ hasText: bearer.name })).toContainText(label("ACKS-MAGIC.cast.detail.temporary", { before: given, after: given - hit }));

  await castAt(judge, striker, bearer);
  await expect(cards).toHaveCount(2);
  await stored(judge, bearer.uuid, STACKS).toBe(0);
  await stored(judge, bearer.uuid, "system.hp.value").toBe(hp + given - 2 * hit);

  await sidebarTab(judge, "chat");
  const second = cards.last().locator("tr").filter({ hasText: bearer.name });
  await second.locator('[data-action="magicCastUndo"]').click();
  await stored(judge, bearer.uuid, "system.hp.value").toBe(hp);
  await stored(judge, bearer.uuid, STACKS).toBe(given - hit);
});

test("a target the spell leaves out is let in by the Judge's right click, in the window and on the card, and never by a Player's", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: a left-out target can't be let in" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const [hurt, allowed, reason] = [4, label("ACKS-MAGIC.cast.dialog.allowed"), label("ACKS-MAGIC.cast.gate.size")];
  const hero = await play.person(ledger, `Letting caster ${tag}`, { spells: { enabled: true } });
  const giant = await play.beast(ledger, `Left out ${tag}`, {}, { size: "huge" });
  const spell = await ledger.create("Item", casts.recorded({ name: `Letting spell ${tag}`, type: "spell", system: { lvl: 1 } }, { spell: { save: { category: "none" }, effects: [{ key: "r1", type: "damage", appliesTo: "target", roll: String(hurt), damage: ["fire"], saveEffect: "none", exemptSizeOver: "man" }] } }), { parent: hero.uuid });
  const { scene, tokens } = await play.field(judge, ledger, `Letting field ${tag}`, [{ actor: hero, column: 5 }, { actor: giant, column: 7 }]);
  await play.visit(player, scene.id);
  const health = (/** @type {number} */ hits) => stored(judge, giant.uuid, "system.hp.value").toBe(30 - hits * hurt);
  const rowIn = (/** @type {import("@playwright/test").Locator} */ dialog) => dialog.getByRole("listitem").filter({ hasText: giant.name });

  // The Player's window says why the giant is left out, and a right click there changes nothing.
  await play.target(player, tokens[1].id);
  const mine = await openCast(player, hero, spell);
  await expect(rowIn(mine.dialog)).toContainText(reason);
  await rowIn(mine.dialog).click({ button: "right", position: { x: 60, y: 10 } });
  await expect(rowIn(mine.dialog)).not.toContainText(allowed);
  await mine.dialog.locator('[data-action="cast"]').click();
  await expect(mine.dialog).toHaveCount(0);

  // On the card the press stands greyed: a Player's right click and a Judge's left click leave the giant out.
  const onPlayer = (await castCard(player, spell.name)).last();
  const onJudge = (await castCard(judge, spell.name)).last();
  for (const [card, button] of /** @type {const} */ ([[onPlayer, "right"], [onJudge, "left"]])) {
    await expect(card).toContainText(reason);
    const press = card.locator('[data-action="magicCastAllow"]');
    await expect(press).toHaveAttribute("aria-disabled", "true");
    // A forced click aims at once, so the hover first waits until the sidebar has slid open.
    await press.hover();
    await press.click({ button, force: true });
  }
  await expect(onJudge).toContainText(label("ACKS-MAGIC.cast.state.exempt"));
  await health(0);

  // The Judge's right click lets it in, and both seats read who did.
  await onJudge.locator('[data-action="magicCastAllow"]').hover();
  await onJudge.locator('[data-action="magicCastAllow"]').click({ button: "right", force: true });
  await health(1);
  for (const card of [onJudge, onPlayer]) await expect(card).toContainText(allowed);

  // In the Judge's own window a right click lets it in, another leaves it out, and the menu key does the same.
  await play.target(judge, tokens[1].id);
  const { dialog } = await openCast(judge, hero, spell);
  const row = rowIn(dialog);
  await expect(row).toContainText(reason);
  await row.click({ button: "right", position: { x: 60, y: 10 } });
  await expect(row).toContainText(allowed);
  await row.click({ button: "right", position: { x: 60, y: 10 } });
  await expect(row).not.toContainText(allowed);
  await row.locator('[data-action="untarget"]').press("ContextMenu");
  await expect(row).toContainText(allowed);
  await dialog.locator('[data-action="cast"]').click();
  await health(2);
  await expect((await castCard(player, spell.name)).last()).toContainText(allowed);
});
