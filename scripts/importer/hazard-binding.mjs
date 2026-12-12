/**
 * The Hazard Item the import makes for one hazard key: named by the key's
 * label, pictured by its core icon, holding the key and a blank description.
 * Pure, so a suite runs it without Foundry. A hazard is read from no book and
 * carries no figure or sentence of one (`hazard-keys.mjs`), so the stamp names
 * no book (`hazardStamp`).
 */
import { HAZARD_ICONS, hazardLabelKey } from "../formation/hazard-keys.mjs";
import { HAZARD_ITEM_TYPE } from "../formation/constants.mjs";
import { hazardStamp } from "../lib/source-stamp.mjs";
import { MODULE_ID } from "./constants.mjs";

/**
 * The creation data of one hazard Item.
 * @param {string} key a hazard key (`HAZARD_KEYS`)
 * @param {(langKey: string) => string} say turns a lang key into text (`game.i18n.localize`)
 * @returns {object}
 */
export function bindHazard(key, say) {
  return {
    name: say(hazardLabelKey(key)),
    type: HAZARD_ITEM_TYPE,
    img: HAZARD_ICONS[key],
    system: { key, description: "" },
    flags: { [MODULE_ID]: { cookbook: hazardStamp(key) } },
  };
}
