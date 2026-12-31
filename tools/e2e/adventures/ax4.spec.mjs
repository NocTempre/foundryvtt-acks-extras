// @ts-check
/** AX4 played through by the JJ's Party 3 (JJ pp. 449-463), since the book prints no party of its own: every map, way, place, fight, trap and find, then the experience (`adventure.mjs`). */
import { bookGaps, expect, live, onlyWhenOn, playAdventure, sittings, test as base } from "../fixtures.mjs";

/** @typedef {{ judge: import("@playwright/test").Page, ledger: Parameters<typeof playAdventure>[0]["ledger"] }} Seats */
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (base));

live(import.meta.url);
onlyWhenOn("ax4");

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
const ADVENTURE = { book: "ax4", party: ["jj.pc10", "jj.pc11", "jj.pc12", "jj.pc13", "jj.pc14", "jj.pc15"], maps: ["jj.region1Map"] };
/** Each part stands alone and is played in a sitting. */
const PARTS = 3;

const WHOLE = sittings("ax4.", PARTS);

// Asked for a few steps alone, only they are played.
if (WHOLE.length === PARTS) {
  test("AX4 holds what the book prints @corpus @world-wide", NEW, async ({ judge, ledger }) => {
    test.setTimeout(HOURS);
    expect(await bookGaps({ judge, ledger }, ADVENTURE), "where the world and the book differ").toEqual([]);
  });
}

for (const { part, of } of WHOLE) {
  test(`AX4 plays through, part ${part} of ${of}: its maps, ways, places, fights, traps and finds @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    expect(await playAdventure({ judge, ledger }, ADVENTURE, { part, of }), "what went wrong, place by place").toEqual([]);
  });
}
