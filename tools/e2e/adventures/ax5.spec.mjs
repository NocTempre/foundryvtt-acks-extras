// @ts-check
/** AX5 played through by the JJ's Party 3 (JJ pp. 449-463), since the book prints no party of its own: every map, way, place, fight, trap and find, then the experience (`adventure.mjs`). */
import { bookGaps, expect, live, playAdventure, test as base } from "../fixtures.mjs";

/** @typedef {{ judge: import("@playwright/test").Page, ledger: Parameters<typeof playAdventure>[0]["ledger"] }} Seats */
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (base));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
const ADVENTURE = { book: "ax5", party: ["jj.pc10", "jj.pc11", "jj.pc12", "jj.pc13", "jj.pc14", "jj.pc15"], maps: ["ax3.regionMap"] };
/** Each part stands alone and is played in a sitting. */
const PARTS = 3;

test("AX5 holds what the book prints @corpus @world-wide", NEW, async ({ judge, ledger }) => {
  test.setTimeout(HOURS);
  expect(await bookGaps({ judge, ledger }, ADVENTURE), "where the world and the book differ").toEqual([]);
});

for (let part = 1; part <= PARTS; part++) {
  test(`AX5 plays through, part ${part} of ${PARTS}: its maps, ways, places, fights, traps and finds @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    expect(await playAdventure({ judge, ledger }, ADVENTURE, { part, of: PARTS }), "what went wrong, place by place").toEqual([]);
  });
}
