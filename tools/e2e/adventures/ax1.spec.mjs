// @ts-check
/** AX1 played through by its own eight pregenerated characters (AX1 pp. 70-72): every map, way, place, fight, trap, find and reward, then the experience (`adventure.mjs`). */
import { bookGaps, expect, live, playAdventure, sittings, test as base } from "../fixtures.mjs";

/** @typedef {{ judge: import("@playwright/test").Page, ledger: Parameters<typeof playAdventure>[0]["ledger"] }} Seats */
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (base));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
/** A place that houses dozens is met as a crowd of these many bodies, some of every kind in it; the run lists each place it met so (`left` in its played.json). */
const CROWD = 24;
const ADVENTURE = { book: "ax1", party: ["ax1.pc1", "ax1.pc2", "ax1.pc3", "ax1.pc4", "ax1.pc5", "ax1.pc6", "ax1.pc7", "ax1.pc8"], peaceful: ["ax1.fort"], maps: ["jj.region1Map"], crowd: CROWD };
/** Each part stands alone and is played in a sitting. */
const PARTS = 12;
/** The short walk: every map, way and place looked at, with no fight, search or throw. */
const SHORT = 2;

const WHOLE = sittings("ax1.", PARTS);

// Asked for a few steps alone, only they are played.
if (WHOLE.length === PARTS) {
  test("AX1 holds what the book prints @corpus @world-wide", NEW, async ({ judge, ledger }) => {
    test.setTimeout(HOURS);
    expect(await bookGaps({ judge, ledger }, ADVENTURE), "where the world and the book differ").toEqual([]);
  });
}

for (const { part, of } of WHOLE) {
  test(`AX1 plays through, part ${part} of ${of}: its maps, ways, places, fights, traps and finds @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    expect(await playAdventure({ judge, ledger }, ADVENTURE, { part, of }), "what went wrong, a line for each cause").toEqual([]);
  });
}

for (let part = 1; WHOLE.length === PARTS && part <= SHORT; part++) {
  test(`AX1 is looked through, short walk ${part} of ${SHORT}: its maps, ways and places @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    expect(await playAdventure({ judge, ledger }, ADVENTURE, { part, of: SHORT }, { brief: true }), "what went wrong, a line for each cause").toEqual([]);
  });
}
