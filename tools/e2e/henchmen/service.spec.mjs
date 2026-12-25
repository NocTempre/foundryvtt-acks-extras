/**
 * Two tooltips that say where a figure came from, on the Judge's seat. The
 * Service panel's Share row carries one tooltip, on its figure, naming where
 * the treasure share and the experience share each came from: a character's
 * experience share is the sheet's own field, a monster's is the import's, and
 * an imported share names the page its import recorded, read here off the
 * tooltip and never typed. The Roster's hire-limit note carries the tooltip of
 * the figure it shows. Every document here is the test's own and is swept at
 * its end.
 */
import { test, expect, live, label, openSheet, tab, dialog, opens, shut, sidebarTab, blocked, tagOf, tipPages, tipWords, pickFrom } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ id: string, uuid: string, name: string }} Doc a document as the ledger answers it */
/** @typedef {{ create: (kind: string, data: object, options?: { parent?: string }) => Promise<Doc>, track: (uuid: string, kind: string) => void }} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const H = (key, data) => label(`ACKS-HENCHMEN.${key}`, data);
/** @type {(text: string) => string} */
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** What an imported share's tooltip says; the page it names is a link under the line, read by itself. */
const IMPORTED = escape(tipWords(H("service.tip.shareImported", { page: "RR p. 1" })));

/** @type {(treasure: string, xp: string) => RegExp} The Share row's tooltip as a pattern: the treasure part and the experience part, each a pattern of its own. */
const split = (treasure, xp) => new RegExp(`^${escape(H("service.tip.shareSplit", { treasure: "@T@", xp: "@X@" })).replace("@T@", () => treasure).replace("@X@", () => xp)}$`, "u");

/** @type {(sheet: import("@playwright/test").Locator) => import("@playwright/test").Locator} The Share row of a Service panel in `sheet`, found by its second line. */
const shareRow = (sheet) => sheet.getByText(H("service.shareLine"), { exact: true }).locator("xpath=../..");

/** The row's tooltip carriers: a share that is shown carries it on its figure alone. Blocks where the world has no imported share to read. */
async function carrierOf(row) {
  const carriers = row.locator("[data-tooltip-text]");
  if ((await carriers.count()) !== 1) blocked("needs import: the henchman shares");
  if (!new RegExp(IMPORTED, "u").test(await carriers.getAttribute("data-tooltip-text"))) blocked("needs import: the henchman shares");
  return carriers;
}

/**
 * An employer, and the Roster open from its Followers tab.
 * @param {import("@playwright/test").Page} judge
 * @param {Ledger} ledger
 * @param {string} tag
 */
async function roster(judge, ledger, tag) {
  const employer = await ledger.create("Actor", { name: `Service employer ${tag}`, type: "character" });
  const sheet = await openSheet(judge, employer.uuid);
  await tab(sheet, "followers");
  return { employer, sheet, roster: await opens(sheet.locator('[data-action="roster"]')) };
}

test("a character's Share row names the imported treasure share and the sheet's experience share @corpus", { annotation: { type: "replaces", description: "test-service-share-tip" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { sheet, roster: win } = await roster(judge, ledger, tag);
  const hand = await ledger.create("Actor", { name: `Service hand ${tag}`, type: "character" });

  // Enrolled by dropping it on the Roster, as a Judge does.
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${hand.id}"]`).dragTo(win.locator("[data-roster-drop]"));
  await expect(win.locator(`[data-actor-id="${hand.id}"]`)).toBeVisible();

  const handSheet = await openSheet(judge, hand.uuid);
  await tab(handSheet, "service");
  const row = shareRow(handSheet);
  await expect(row).toBeVisible();
  const figure = await carrierOf(row);
  await expect(figure).toHaveAttribute("data-tooltip-text", split(IMPORTED, escape(H("service.tip.shareSheet"))));
  await expect(figure, "the page the share was read off").toHaveAttribute("data-pages", /\d/u);
  await shut(handSheet);
  await shut(win);
  await shut(sheet);
});

test("a monster's Share row names the imported treasure share and the imported experience share @corpus", { annotation: { type: "replaces", description: "test-service-share-tip" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const employer = await ledger.create("Actor", { name: `Service employer ${tag}`, type: "character" });
  const beast = await ledger.create("Actor", { name: `Service beast ${tag}`, type: "monster" });

  // Attached from the monster's own Henchman tab.
  const card = await openSheet(judge, beast.uuid);
  await card.locator('[data-action="fcOpenFull"]').last().click();
  const sheet = judge.locator(`[id*="${beast.id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="henchman"]') });
  await tab(sheet, "henchman");
  await sheet.locator('[data-action="serveAsHenchman"]').click();
  const prompt = dialog(judge, label("ACKS-MONSTERS.henchman.servePrompt"));
  await pickFrom(prompt.locator('select[name="managerId"]'), employer.id);
  await prompt.getByRole("button", { name: label("ACKS-MONSTERS.henchman.serve") }).click();

  const row = shareRow(sheet);
  await expect(row).toBeVisible();
  const figure = await carrierOf(row);
  await expect(figure).toHaveAttribute("data-tooltip-text", split(IMPORTED, IMPORTED));
  await expect(figure, "the page the share was read off").toHaveAttribute("data-pages", /\d/u);
  await shut(sheet);
  await shut(card);
});

test("the Roster's limit note carries the tooltip of the figure it shows", { annotation: { type: "replaces", description: "test-service-share-tip" } }, async ({ judge, ledger }) => {
  const { sheet, roster: win } = await roster(judge, ledger, tagOf());
  const counted = win.locator(`[data-tooltip=${JSON.stringify(tipWords(H("roster.limitHint")))}]`);
  const gap = win.locator(`[data-pages=${JSON.stringify(tipPages(H("roster.limitPage")))}]:not([data-tooltip])`);
  await expect(counted.or(gap)).toBeVisible();

  // A counted limit reads its figures and says what they are; where the world has imported no base the note says none is counted, under the page's own reference.
  if (await counted.count()) {
    const slots = ["max", "cha", "powers"];
    const data = { count: "0", ...Object.fromEntries(slots.map((slot) => [slot, `@${slot}@`])) };
    const pattern = slots.reduce((text, slot) => text.replace(`@${slot}@`, () => ".+?"), escape(H("roster.limitNote", data)));
    await expect(counted).toHaveText(new RegExp(`^${pattern}$`, "u"));
  } else {
    await expect(gap).toHaveText(H("roster.limitNoteUnknown", { count: "0" }));
  }
  await shut(win);
  await shut(sheet);
});
