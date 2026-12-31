// @ts-check
/**
 * The sizes a creature may be.
 */
import { worded } from "./words.mjs";

/**
 * Size categories (MM Overview p.11; Creation Mass & Size table p.390), in
 * ascending order. The frontage each occupies on a battle grid is imported
 * (`sizes.mjs`), never held here.
 */
export const SIZES = worded("ACKS-MONSTERS.enum.size.", {
  small: {},
  man: { names: ["man-sized"] },
  large: {},
  huge: {},
  gigantic: {},
  colossal: {},
});
