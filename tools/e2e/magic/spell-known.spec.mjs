// @ts-check
/**
 * How a spell is known, read where a user reads it: the mark on the spell's row on a character sheet's Magic tab. The
 * spell is written in the book by the book's own Contents tab, the mark opens that book, says so once the book is gone,
 * and a right click sets it by hand. The row says which forms of a reversible spell a list that chooses its
 * repertoire knows, each a place of its own, and a cast in the other form warns and goes through. The class, the spells and the book are the test's own and are swept at its end.
 */
import { test, expect, live, casts, classes, label, openSheet, opens, tab, shut, stored, removeDoc, sidebarTab, tagOf } from "../fixtures.mjs";

live(import.meta.url);

test("a studied spell's mark opens the book it is written in, says when the book is lost, and is set by hand", { annotation: { type: "replaces", description: "a hand walk of how a spell is known" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  await ledger.create("Item", { name: `Known class ${tag}`, type: "acks-extras.class", system: { casting: [{ key: "ink", label: "Ink", kind: "vancian", repertoire: "studious", slots: [{ atLevel: 1, s1: 2 }] }] } });
  const hero = await ledger.create("Actor", { name: `Known caster ${tag}`, type: "character", system: { spells: { enabled: true }, details: { class: `Known class ${tag}`, level: 1 } } });
  const spell = await ledger.create("Item", { name: `Known spell ${tag}`, type: "spell", system: { lvl: 1, class: "Ink" } }, { parent: hero.uuid });
  const book = await ledger.create("Item", { name: `Spell Book ${tag}`, type: "item" }, { parent: hero.uuid });

  const pages = await openSheet(judge, book.uuid);
  await pages.locator('[data-action="edit"]').click();
  await tab(pages, "contents");
  await pages.locator('[data-action="writeRepertoire"]').click();
  await expect(pages.locator('[data-bucket="spellbook"]')).toContainText(spell.name);
  await expect(pages.locator('[data-action="writeRepertoire"]')).toHaveCount(0);
  await shut(pages);

  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  const mark = sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellKnown"]`);
  await expect(mark).toContainText(book.name);
  await expect(mark).toContainText(label("ACKS-MAGIC.known.pages", { n: "1" }));
  const opened = await opens(mark);
  await expect(opened.locator('[data-bucket="spellbook"]')).toBeVisible();
  await shut(opened);

  await removeDoc(judge, book.uuid);
  await expect(mark).toContainText(label("ACKS-MAGIC.known.at.lost"));

  const ask = await opens(mark, "right");
  await ask.locator('[data-way="born"]').click();
  await ask.locator('[data-action="ok"]').click();
  await stored(judge, spell.uuid, "flags.acks-extras.known.set.way").toBe("born");
  await expect(mark).toContainText(label("ACKS-MAGIC.known.bare.born"));
});

test("a studied spell known in both forms takes two places, a cast in a form not known warns and goes through, and a prayed list knows both", { annotation: { type: "replaces", description: "a hand walk of reversed spells" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const list = (/** @type {string} */ key, /** @type {string} */ repertoire) => ({ key, label: key, kind: "vancian", repertoire, slots: [{ atLevel: 1, s1: 3 }] });
  await ledger.create("Item", { name: `Forms class ${tag}`, type: "acks-extras.class", system: { casting: [list("ink", "studious"), list("dew", "order")] } });
  const hero = await ledger.create("Actor", { name: `Forms caster ${tag}`, type: "character", ownership: { default: 3 }, system: { spells: { enabled: true }, details: { class: `Forms class ${tag}`, level: 1 } } });
  const made = casts.recorded({ name: `Turning spell ${tag}`, type: "spell", system: { lvl: 1 } }, { spell: { reversible: true, lists: [{ source: "ink", level: 1 }, { source: "dew", level: 1 }], effects: [{ key: "on", type: "damage", roll: "1" }, { key: "back", type: "damage", roll: "1", reversed: true }] } });
  const spell = await ledger.create("Item", made, { parent: hero.uuid });
  const sheet = await openSheet(player, hero.uuid);
  await tab(sheet, "magic");
  const row = classes.rowOn(sheet, "ink", spell.name);
  const mark = row.locator('[data-action="spellKnown"]');
  const places = sheet.locator('[data-list="ink"]').filter({ has: player.locator('[data-bucket="spells"]') });
  await expect(places).toContainText(/1 \/ \d/u);

  // The reversed form isn't known: the window opens on the normal one, warns on the other, and still casts it.
  const words = label("ACKS-MAGIC.cast.form.reversed", { name: hero.name, spell: spell.name });
  const dialog = await opens(row.locator('[data-action="spellCast"]'), "right");
  await expect(dialog.locator('input[name="mode"][value="normal"]')).toBeChecked();
  await expect(dialog.getByText(words)).toHaveCount(0);
  await dialog.locator("label").filter({ has: player.locator('input[name="mode"][value="reversed"]') }).click();
  await expect(dialog.locator(casts.PART.warns).filter({ hasText: words })).toHaveCount(1);
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
  await sidebarTab(player, "chat");
  await expect(player.locator("#chat [data-message-id]").filter({ hasText: words })).toHaveCount(1);

  // Known in both forms by hand, it counts twice and warns no more.
  const ask = await opens(mark, "right");
  await expect(ask.locator('[data-form="normal"]')).toHaveAttribute("aria-pressed", "true");
  await ask.locator('[data-form="both"]').click();
  await ask.locator('[data-action="ok"]').click();
  await stored(judge, spell.uuid, "flags.acks-extras.known.forms").toEqual({ ink: "both" });
  await expect(row).toContainText(label("ACKS-MAGIC.known.form.both"));
  await expect(places).toContainText(/2 \/ \d/u);
  const again = await opens(row.locator('[data-action="spellCast"]'), "right");
  await again.locator("label").filter({ has: player.locator('input[name="mode"][value="reversed"]') }).click();
  await expect(again.getByText(words)).toHaveCount(0);
  await shut(again);

  // The prayed list knows both forms of all it holds, and asks for none.
  await tab(sheet, "magic2");
  const prayed = classes.rowOn(sheet, "dew", spell.name);
  const cast = await opens(prayed.locator('[data-action="spellCast"]'), "right");
  await cast.locator("label").filter({ has: player.locator('input[name="mode"][value="reversed"]') }).click();
  await expect(cast.getByText(words)).toHaveCount(0);
  await shut(cast);
  const asked = await opens(prayed.locator('[data-action="spellKnown"]'), "right");
  await expect(asked.locator("[data-form]")).toHaveCount(0);
  await shut(asked);
});
