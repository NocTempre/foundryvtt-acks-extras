// @ts-check
/**
 * A form keeps its place while it is typed in: on every page of a character's
 * and a place's sheet, drawn as small as its corner goes, the last field is
 * typed in and left, and the page stands where it stood with the cursor in the
 * next field. A group of tabs is never empty for a player who may only look,
 * and a group that can hold more keeps its row over a lone tab.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 */
const { expect, looks } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, openSheet, tab } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

const OBSERVER = 2;
/** The pages of a window, apart from the tabs that open them. */
const PAGES = '[data-group="primary"][data-tab]:not(nav *)';
/** @type {Record<string, string>} What a page's last field is asked to hold, by its type. */
const TYPED = { number: "3", text: "Reed 3" };

/**
 * Type in the last field of every page and leave it, and answer the pages that moved or lost the cursor.
 * @param {Locator} win
 * @param {string} uuid whose sheet it is
 * @returns {Promise<string[]>}
 */
async function moved(win, uuid) {
  // A page this document has no use for is drawn empty and has no tab.
  const ids = await looks.pagesOf(win);
  /** @type {string[]} */
  const found = [];
  let typed = 0;
  for (const id of ids) {
    await tab(win, id);
    const field = win.locator(`[data-tab="${id}"]:not(nav *) input[name]:is([type="number"], [type="text"]):not([readonly], [disabled])`).filter({ visible: true }).last();
    if (await field.count() === 0) continue;
    typed += 1;
    await field.scrollIntoViewIfNeeded();
    const had = await looks.writtenAt(win.page(), uuid);
    await field.fill(TYPED[(await field.getAttribute("type")) ?? "text"] ?? "3");
    await field.press("Tab");
    const was = await looks.placeOf(win);
    await looks.drawnAgain(win, uuid, had);
    const now = await looks.placeOf(win);
    if (JSON.stringify(now) !== JSON.stringify(was)) found.push(`${id}: ${JSON.stringify(was)} became ${JSON.stringify(now)}`);
  }
  expect(typed, "pages with a field to type in").toBeGreaterThan(0);
  return found;
}

for (const [name, type, system] of /** @type {const} */ ([["character", "character", { spells: { enabled: true } }], ["place", "acks-extras.location", { market: { marketClassOverride: 4 } }]])) {
  test(`typing low on a ${name}'s pages keeps the page and the cursor where they are`, NEW, async ({ judge, ledger }) => {
    const { uuid } = await ledger.create("Actor", { name: `Reed ${name} ${tagOf()}`, type, system });
    const win = await openSheet(judge, uuid);
    await looks.lowest(win);
    expect(await moved(win, uuid), "pages that jumped").toEqual([]);
  });
}

test("a player who may look at a place finds a page behind every group of its tabs", NEW, async ({ player, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: `Reed ford ${tagOf()}`, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { market: { marketClassOverride: 4 } } });
  const win = await openSheet(player, uuid);
  const groups = win.locator('[data-action="openTabGroup"]');
  await expect(groups.first()).toBeVisible();
  for (const group of await groups.all()) {
    await group.click();
    await expect(group).toHaveAttribute("aria-pressed", "true");
    const page = win.locator(PAGES).filter({ visible: true });
    await expect(page).toBeVisible();
    await expect(page.locator(":scope > *").filter({ visible: true }), `what stands under ${await group.innerText()}`).not.toHaveCount(0);
  }
});

test("a group that can hold more keeps its row of tabs over a lone page", NEW, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: `Wren ${tagOf()}`, type: "character" });
  const win = await openSheet(judge, uuid);
  for (const [group, page] of [["gear", "equipment"], ["people", "followers"]]) {
    await win.locator(`[data-action="openTabGroup"][data-tab-group="${group ?? ""}"]`).click();
    await expect(win.locator(`nav [data-action="tab"][data-tab="${page ?? ""}"]`).first()).toBeVisible();
  }
});
