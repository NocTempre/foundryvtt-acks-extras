// @ts-check
/** What a place of power (`lib/power-place.mjs`) adds to a research project's throw. */
import { powerResearch } from "../lib/power-place.mjs";
import { docOf } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { spellFacts } from "./cast-abilities.mjs";
import { PROJECT_KIND } from "./research-project.mjs";

/**
 * What the ground a project's researcher stands on adds to its throw. The subject counts by its schools and elements: a spell's
 * own, and those of raising the dead for a project of that kind.
 * @param {{kind: string, researcher: string, subject?: {uuid?: string}}} project
 * @returns {number}
 */
export function groundOf({ kind, researcher, subject }) {
  const spell = /** @type {{type?: string} | null} */ (docOf(subject?.uuid));
  const { type, schools, elements } = /** @type {{type: string, schools: string[], elements: string[]}} */ (spell?.type === ITEM_TYPE.spell ? spellFacts(spell) : { type: "", schools: [], elements: [] });
  return powerResearch(docOf(researcher), { schools: [type, ...schools, kind === PROJECT_KIND.necromancy ? "necromancy" : ""], elements });
}
