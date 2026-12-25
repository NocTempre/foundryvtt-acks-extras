// @ts-check
/** AX2 played through by the JJ's Party 4 (JJ pp. 449-463), since the book prints no party of its own: every map, way, place, fight, trap and find, then the experience (`adventure.mjs`). */
import { bookGaps, expect, live, playAdventure, test as base } from "../fixtures.mjs";

/** @typedef {{ judge: import("@playwright/test").Page, ledger: Parameters<typeof playAdventure>[0]["ledger"] }} Seats */
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (base));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
const ADVENTURE = { book: "ax2", party: ["jj.pc16", "jj.pc17", "jj.pc18", "jj.pc19", "jj.pc20", "jj.pc21"] };

test("AX2 holds what the book prints @corpus @world-wide", NEW, async ({ judge, ledger }) => {
  test.setTimeout(HOURS);
  expect(await bookGaps({ judge, ledger }, ADVENTURE), "where the world and the book differ").toEqual([]);
});

test("AX2 plays through, every map, way, place, fight, trap and find @corpus @world-wide", NEW, async ({ judge, ledger }) => {
  test.setTimeout(12 * HOURS);
  expect(await playAdventure({ judge, ledger }, ADVENTURE), "what went wrong, place by place").toEqual([]);
});
