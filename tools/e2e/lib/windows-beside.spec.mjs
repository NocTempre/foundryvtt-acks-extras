// @ts-check
/**
 * Windows opened one after another stand where a hand reaches each by its title bar, step left of the sidebar as it
 * unfolds, and leave the sidebar's list free to drag from. Nothing here moves a window by code.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ judge: Page, ledger: { create: (kind: string, data: object) => Promise<Made> } }} Seats */
/** @typedef {{ live: (url: string) => void, tagOf: () => string, openSheet: (page: Page, uuid: string) => Promise<Locator>, pressTitle: (win: Locator) => Promise<void>, sidebarTab: (page: Page, id: string) => Promise<Locator>, foldSidebar: (page: Page) => Promise<void> }} Helpers */
const { expect, screen } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, openSheet, pressTitle, sidebarTab, foldSidebar } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: the walks moved a window in the way aside by code" } };

test("windows opened one after another are each reached by the title bar, and make way for the sidebar", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const view = judge.viewportSize();
  const places = [await ledger.create("Actor", { name: `Reed hall ${tag}`, type: "acks-extras.location" }), await ledger.create("Actor", { name: `Moss hall ${tag}`, type: "acks-extras.location" })];
  const guild = await ledger.create("Actor", { name: `Reed guild ${tag}`, type: "acks-extras.faction" });
  try {
    for (const size of [{ width: 1600, height: 1000 }, { width: 1366, height: 768 }]) {
      await judge.setViewportSize(size);
      await foldSidebar(judge);
      /** @type {Locator[]} */
      const open = [];
      for (const { uuid } of [...places, guild]) open.push(await openSheet(judge, uuid));
      // A title bar that is wholly covered fails the press.
      for (const win of [...open, ...open]) await pressTitle(win);

      const list = await sidebarTab(judge, "actors");
      for (const win of open) {
        await expect.poll(async () => {
          const box = await win.boundingBox();
          return box !== null && (box.x + box.width <= await screen.sidebarEdge(judge) + 1 || box.x <= 1);
        }, `clear of the open sidebar at ${String(size.width)} px, or as far left as it goes`).toBe(true);
      }
      await list.locator(`[data-entry-id="${guild.id}"]`).click({ trial: true });
      for (const win of open.toReversed()) {
        await pressTitle(win);
        await win.locator('[data-action="close"]').first().click();
        await expect(win).toHaveCount(0);
      }
    }
  } finally {
    if (view) await judge.setViewportSize(view);
  }
});
