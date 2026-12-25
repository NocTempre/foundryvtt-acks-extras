// @ts-check
/**
 * The page references of a module window, on both seats. A trap's sheet names
 * its pages in tooltips; once drawn, no tooltip holds one, each stands on the
 * line of pages under its group, and the Judge's press opens the book at the
 * page, or the import manager where the world has no PDF of it. A page its
 * description names is not the module's own, and stays words, or the one link it
 * already was. The trap is the
 * test's own and is swept at its end.
 */
import { test, expect, live, openSheet, opens, shut, stored, tab, tagOf, tipsNamingPages } from "../fixtures.mjs";

live(import.meta.url);

const OBSERVER = 2;
const LINK = "a[data-book][data-page]";
const LINE = "[data-page-links]";
const TOLD = "As told in RR 162.";
const LINKED = '<a class="acks-extras-importer-cite-link" data-book="rr" data-page="164">RR 162</a>';

test("a window's page references are links under what they explain, and survive a redraw", { annotation: { type: "replaces", description: "the live walk of page links" } }, async ({ judge, player, ledger }) => {
  const trap = await ledger.create("Item", { name: `Paged trap ${tagOf()}`, type: "acks-extras.trap", ownership: { default: OBSERVER }, system: { description: `<p>${TOLD}</p><p>${LINKED}</p>` } });
  const win = await openSheet(judge, trap.uuid);
  await tab(win, "effect");
  const line = win.locator(LINE).filter({ visible: true });
  await expect(line.locator(LINK).first()).toBeVisible();
  expect(await tipsNamingPages(win)).toEqual([]);

  // A write draws the sheet again: the same pages, each once on its line.
  const pages = await line.first().locator(LINK).allTextContents();
  expect(new Set(pages).size).toBe(pages.length);
  await tab(win, "trigger");
  await win.locator('input[name="system.triggerOn"]').fill("3");
  await win.locator('input[name="system.triggerOn"]').blur();
  await stored(judge, trap.uuid, "system.triggerOn").toBe(3);
  await tab(win, "effect");
  await expect(line.first().locator(LINK)).toHaveText(pages);
  expect(await tipsNamingPages(win)).toEqual([]);

  // A player with no PDF to open reads the page in plain words.
  const theirs = await openSheet(player, trap.uuid);
  await tab(theirs, "effect");
  await expect(theirs.locator(LINE).first()).toContainText(pages[0] ?? "");
  await tab(theirs, "description");
  const told = theirs.getByText(TOLD, { exact: true });
  await expect(told).toBeVisible();
  await expect(told.locator("a, span")).toHaveCount(0);
  // A link the text already holds is not linked again.
  const linked = theirs.locator('[data-prose] a[data-page="164"]');
  await expect(linked).toHaveCount(1);
  await expect(linked.locator("a, span")).toHaveCount(0);
  await shut(theirs);

  await shut(await opens(line.first().locator(LINK).first()));
  await shut(win);
});
