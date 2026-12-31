// @ts-check
/** The ability item for a printed name no definition answers. */
import { DEFAULT_IMG, MODULE_ID } from "./constants.mjs";

/**
 * The ability item for a stat-block proficiency nothing resolved: the printed
 * name and no more. Its category is written blank, which every reader answers
 * as unknown, so it is never taken for a proficiency, a class power or a skill
 * it was not read as. `statBlockProf` (transforms/stat-block-profs.mjs) mints it
 * when the line names no definition.
 * @param {string} name the name as the stat block prints it
 */
export function namesakeAbility(name) {
  return {
    name,
    type: "ability",
    img: DEFAULT_IMG.ABILITY,
    system: {
      description: "",
      proficiencytype: "general",
      favorite: false,
      pattern: "white",
      requirements: "",
      roll: "",
      rollType: "above",
      rollTarget: 0,
      blindroll: false,
      save: "",
    },
    flags: { [MODULE_ID]: { extras: { category: "" } } },
  };
}
