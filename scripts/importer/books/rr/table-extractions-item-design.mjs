// @ts-check
/** The Revised Rulebook's contribution to the `itemDesign` document: the costs of a magic item's effects and what lowers them (RR 391-392). */
import { BONUS, IMPLEMENTS, SHARES, costGrid, figure, passage } from "../../table-extractions-item-design.mjs";

const PAGE = Object.freeze({ costs: 391, effects: 392 });
/** Where the effects page parts its two columns. */
const COLUMNS_PART = 300;

export const itemDesignExtractions = {
  itemDesign: {
    pages: "RR 391-392",
    tables: {
      costGrid: costGrid({ printedPage: PAGE.costs, locate: "Magic Item Creation Cost Requirements", column: { xMin: 72, xMax: 345, yMin: 470, yMax: 676 }, labelMaxX: 240, x: 243, w: 100 }),
      effectProse: passage({
        printedPage: PAGE.effects,
        locate: "Reducing Cost with Drawbacks",
        colSplit: COLUMNS_PART,
        values: [
          ...SHARES,
          ...IMPLEMENTS,
          ...BONUS,
          figure("drawbackPower", "discount is a max of (half) the costs", "fractionWord"),
          figure("drawbackItem", "any or all drawbacks\\) of (half)", "fractionWord"),
          ...["1", "2", "3"].map((n) => figure(`bonusLevel${n}`, `\\+${n} item bonus is considered a (?:single )?(\\d+)`, "int")),
        ],
      }),
    },
  },
};
