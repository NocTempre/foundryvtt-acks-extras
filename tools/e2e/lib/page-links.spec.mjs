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
import { test, expect, live, openSheet, opens, play, shut, stored, tab, tagOf, tipsNamingPages } from "../fixtures.mjs";

live(import.meta.url);

const { withSettings } = play;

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

  const link = line.first().locator(LINK).first();
  const number = await link.getAttribute("data-page");
  const opened = await opens(link);
  // The book's viewer turns to the page once the PDF is read, and logs an error where its window is gone by then.
  if ((await opened.getAttribute("id") ?? "").includes("JournalEntry")) {
    await expect(opened.frameLocator("iframe").locator(`[role="region"][data-page-number="${number}"] canvas`).first()).toBeVisible({ timeout: 60_000 });
  }
  await shut(opened);
  await shut(win);
});

test("a page named beside an item's picture stands under its description, never over the picture", { annotation: { type: "replaces", description: "hand check: page links of an item's picture" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const bearer = await ledger.create("Actor", { name: `Paged bearer ${tag}`, type: "character" });
  const blade = await ledger.create("Item", { name: `Paged blade ${tag}`, type: "weapon", system: { melee: true } }, { parent: bearer.uuid });
  await withSettings(judge, { overlayManeuvers: true }, async () => {
    const win = await openSheet(judge, blade.uuid);
    await tab(win, "effects");
    await expect(win.locator(LINE).filter({ visible: true })).toHaveCount(0);
    await tab(win, "about");
    await expect(win.locator(LINE).filter({ visible: true }).locator(LINK).first()).toBeVisible();
    await shut(win);
  });
});
