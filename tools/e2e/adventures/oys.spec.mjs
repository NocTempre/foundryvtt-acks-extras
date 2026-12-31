// @ts-check
/** The Oyster played through by the JJ's Party 3 (JJ pp. 449-463), since the book prints no party of its own: every map, way, place, fight, trap and find, then the experience (`adventure.mjs`). */
import { bookGaps, expect, live, playAdventure, sittings, test as base } from "../fixtures.mjs";

/** @typedef {{ judge: import("@playwright/test").Page, ledger: Parameters<typeof playAdventure>[0]["ledger"] }} Seats */
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (base));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
const ADVENTURE = { book: "oys", party: ["jj.pc10", "jj.pc11", "jj.pc12", "jj.pc13", "jj.pc14", "jj.pc15"] };
/** Each part stands alone and is played in a sitting. */
const PARTS = 8;
/** The short walk: every map, way and place looked at, with no fight, search or throw. */
const SHORT = 2;

const WHOLE = sittings("oys.", PARTS);

// Asked for a few steps alone, only they are played.
if (WHOLE.length === PARTS) {
  test("The Oyster holds what the book prints @corpus @world-wide", NEW, async ({ judge, ledger }) => {
    test.setTimeout(HOURS);
    expect(await bookGaps({ judge, ledger }, ADVENTURE), "where the world and the book differ").toEqual([]);
  });
}

for (const { part, of } of WHOLE) {
  test(`The Oyster plays through, part ${part} of ${of}: its maps, ways, places, fights, traps and finds @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    expect(await playAdventure({ judge, ledger }, ADVENTURE, { part, of }), "what went wrong, a line for each cause").toEqual([]);
  });
}

for (let part = 1; WHOLE.length === PARTS && part <= SHORT; part++) {
  test(`The Oyster is looked through, short walk ${part} of ${SHORT}: its maps, ways and places @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    expect(await playAdventure({ judge, ledger }, ADVENTURE, { part, of: SHORT }, { brief: true }), "what went wrong, a line for each cause").toEqual([]);
  });
}
