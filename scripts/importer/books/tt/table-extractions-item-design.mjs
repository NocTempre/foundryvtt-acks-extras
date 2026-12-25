// @ts-check
/** The Treasure Tome's contribution to the `itemDesign` document: the costs of a magic item's effects, its rarity and its formula (TT 18, 288-296). */
import { BONUS, IMPLEMENTS, SHARES, costGrid, figure, passage } from "../../table-extractions-item-design.mjs";

const PAGE = Object.freeze({ rarity: 18, costs: 288, effects: 289, consumed: 291, cursed: 292, formula: 293, recharge: 296 });
/** Where a verso and a recto page part their two columns. */
const VERSO_PART = 300;
const RECTO_PART = 327;

/** The rarities, in the order the page rises by, each with the words it opens on. */
const RARITIES = Object.freeze({ common: "common item formulas are", uncommon: "uncommon,", rare: "rare,", veryRare: "very rare,", legendary: "legendary," });

export const itemDesignExtractions = {
  itemDesign: {
    pages: "TT 18, 288-296",
    tables: {
      tomeCostGrid: { ...costGrid({ printedPage: PAGE.costs, locate: "Increase bonus from", column: { xMin: 44, xMax: 440, yMin: 92, yMax: 362 }, labelMaxX: 290, x: 293, w: 140 }), optional: true },
      tomeEffectProse: { ...passage({ printedPage: PAGE.effects, locate: "Charged Effects", colSplit: RECTO_PART, values: [...SHARES, ...IMPLEMENTS, ...BONUS] }), optional: true },
      tomeConsumedProse: { ...passage({ printedPage: PAGE.consumed, locate: "Alternate Consumptive Effects", colSplit: RECTO_PART, values: [figure("potionChoice", "choice of at most (\\w+) effects", "wordInt"), figure("consumed", "cost reduced by (half)", "fractionWord")] }), optional: true },
      tomeCursedProse: { ...passage({ printedPage: PAGE.cursed, locate: "Cursed Items", colSplit: VERSO_PART, values: [figure("cursedBonus", "weapons or armor (\\+\\d+) for no additional", "signed")] }), optional: true },
      tomeRarityProse: {
        ...passage({
          printedPage: PAGE.rarity,
          locate: "Item Rarity",
          colSplit: VERSO_PART,
          values: [
            figure("commonGp", "a common item has a maximum base cost of (\\d[\\d,]*gp)", "gp"),
            figure("uncommonGp", "an uncommon item a maximum of (\\d[\\d,]*gp)", "gp"),
            figure("rareGp", "a rare item a maximum of (\\d[\\d,]*gp)", "gp"),
            figure("veryRareGp", "a very rare item a maximum of (\\d[\\d,]*gp)", "gp"),
          ],
        }),
        optional: true,
      },
      tomeFormulaProse: {
        ...passage({
          printedPage: PAGE.formula,
          locate: "Formula Length and Value",
          colSplit: RECTO_PART,
          values: [
            ...Object.entries(RARITIES).flatMap(([id, opens]) => [
              figure(`${id}Pages`, `${opens} (\\d+) pages?`, "int"),
              figure(`${id}Worth`, `${opens} \\d+ pages? (?:long )?and (?:worth )?(\\d+%)`, "pct"),
            ]),
            figure("drawbackPower", "one-(half) the cost of the power", "fractionWord"),
            figure("drawbackItem", "any or all drawbacks\\) of (half)", "fractionWord"),
          ],
        }),
        optional: true,
      },
      tomeRechargeProse: {
        ...passage({
          printedPage: PAGE.recharge,
          locate: "Rechargeable Items",
          colSplit: VERSO_PART,
          values: [figure("moderateQuarters", "counts as a spell (three)-quarters", "wordInt"), figure("challenging", "counts as a spell equal to (half)", "fractionWord")],
        }),
        optional: true,
      },
    },
  },
};
