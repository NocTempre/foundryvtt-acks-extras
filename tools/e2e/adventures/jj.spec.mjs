// @ts-check
/** The JJ's nine scenarios (JJ pp. 415-423), each an adventure of its own, played through by the JJ's Party 3 (JJ pp. 449-463), since the book prints no party of its own: every map, way, place, fight, trap and find, then the experience (`adventure.mjs`). */
import { bookGaps, expect, live, playAdventure, test as base } from "../fixtures.mjs";

/** @typedef {{ judge: import("@playwright/test").Page, ledger: Parameters<typeof playAdventure>[0]["ledger"] }} Seats */
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (base));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
/** A room that fills with dozens is met as a crowd of these many bodies, some of every kind in it. */
const CROWD = 24;
const ADVENTURE = { book: "jj", party: ["jj.pc10", "jj.pc11", "jj.pc12", "jj.pc13", "jj.pc14", "jj.pc15"], only: "jj.scenario", crowd: CROWD };
const SCENARIOS = 9;

test("The JJ scenarios hold what the book prints @corpus @world-wide", NEW, async ({ judge, ledger }) => {
  test.setTimeout(HOURS);
  expect(await bookGaps({ judge, ledger }, ADVENTURE), "where the world and the book differ").toEqual([]);
});

for (let scenario = 1; scenario <= SCENARIOS; scenario++) {
  test(`JJ scenario ${scenario} plays through: its maps, ways, places, fights, traps and finds @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    const own = { ...ADVENTURE, only: `jj.scenario${String(scenario)}` };
    expect(await playAdventure({ judge, ledger }, own, { part: 1, of: 1 }), "what went wrong, place by place").toEqual([]);
  });
}
