// @ts-check
/**
 * Every window of play, the map, the Judge's screen, the importer and the
 * settings, opened in light, dark, Foundry default and the largest letters: no
 * page scrolls, nothing is cut off or stands past the screen, one header, and
 * the contrast, names and press sizes axe-core measures. The first test holds
 * the lists to the source: a window class no list opens fails it by name.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("./windows.mjs").Ledger} Ledger */
const { expect, looks } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: import("@playwright/test").Page, player: import("@playwright/test").Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));

fixtures.live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

test("every window of the module is on one of the lists", NEW, () => {
  expect(looks.unlisted(), "windows no walk opens").toEqual([]);
});

for (const row of looks.PLAY) {
  test(`${row.name} keeps the window rules in every look`, NEW, async ({ judge, ledger }, info) => {
    expect(await looks.broken({ judge, ledger }, row, info), `what ${row.name} breaks`).toEqual([]);
  });
}

for (const row of looks.TABLE) {
  test(`${row.name} keeps the window rules in every look`, NEW, async ({ judge, player, ledger }, info) => {
    expect(await looks.broken({ judge, player, ledger }, row, info), `what ${row.name} breaks`).toEqual([]);
  });
}
