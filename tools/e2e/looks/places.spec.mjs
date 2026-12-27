// @ts-check
/**
 * Every window about places, factions and domains, opened in light, dark, Foundry default and the largest
 * letters: no page scrolls, nothing is cut off or stands past the screen, one
 * header, and the contrast, names and press sizes axe-core measures. Each is
 * held at its opening size and at the smallest its corner drags it to.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("./windows.mjs").Ledger} Ledger */
const { expect, looks } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: import("@playwright/test").Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));

fixtures.live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

for (const row of looks.PLACES) {
  test(`${row.name} keeps the window rules in every look`, NEW, async ({ judge, ledger }, info) => {
    expect(await looks.broken({ judge, ledger }, row, info), `what ${row.name} breaks`).toEqual([]);
  });
}
