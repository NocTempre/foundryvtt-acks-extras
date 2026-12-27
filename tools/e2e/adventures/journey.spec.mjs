// @ts-check
/**
 * AX1, AX3 and AX2 as one journey of one party: three of AX1's pregenerated characters hire three henchmen in the first town, play AX1, walk the
 * region's road to the city, and play AX3 and then AX2 out of it (`journey.mjs`).
 *
 * The tests go on from each other in one world, which none of them clears: save it after any of them, and put it back to go on from there. Each
 * adventure's first part also begins in a world that holds the imports alone, with a party of its own.
 */
import { expect, live, playLeg, test as base, walkRoad } from "../fixtures.mjs";

/** @typedef {{ judge: import("@playwright/test").Page, ledger: Parameters<typeof playLeg>[0]["ledger"] }} Seats */
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (base));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
const PARTY = ["ax1.pc1", "ax1.pc2", "ax1.pc3"];
const MAP = "jj.region1Map";
const [TOWN, CITY] = [["ax1.fort", "ax3.mkt20", "ax3.site28", "jj.settlement28"], ["ax3.mkt5", "ax3.site10", "jj.settlement10"]];
const LEGS = [
  { name: "AX1", home: TOWN, parts: 12, adventure: { book: "ax1", party: PARTY, peaceful: ["ax1.fort"], maps: [MAP] } },
  { name: "AX3", home: CITY, parts: 16, adventure: { book: "ax3", party: PARTY, maps: [MAP] } },
  { name: "AX2", home: CITY, parts: 10, adventure: { book: "ax2", party: PARTY } },
];

for (const { name, home, parts, adventure } of LEGS) {
  if (name === "AX3") {
    test("The journey, the road from the first town to the city, and every place of the region's map @corpus @world-wide", NEW, async ({ judge, ledger }) => {
      test.setTimeout(3 * HOURS);
      expect(await walkRoad({ judge, ledger }, { map: MAP, from: TOWN, to: CITY }), "what went wrong on the road").toEqual([]);
    });
  }
  for (let part = 1; part <= parts; part++) {
    test(`The journey, ${name}, part ${part} of ${parts}: its places, fights, finds and people, then the shares, the market and the rest @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
      test.setTimeout(3 * HOURS);
      expect(await playLeg({ judge, ledger }, adventure, { part, of: parts }, { home }), "what went wrong, place by place").toEqual([]);
    });
  }
}
