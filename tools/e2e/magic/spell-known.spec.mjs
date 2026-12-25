// @ts-check
/**
 * How a spell is known, read where a user reads it: the mark on the spell's row on a character sheet's Magic tab. The
 * spell is written in the book by the book's own Contents tab, the mark opens that book, says so once the book is gone,
 * and a right click sets it by hand. The class, the spell and the book are the test's own and are swept at its end.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, stored, removeDoc, tagOf } from "../fixtures.mjs";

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
