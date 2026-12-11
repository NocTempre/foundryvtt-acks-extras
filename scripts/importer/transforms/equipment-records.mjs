/**
 * Stage 2 transform: an equipment entry's node, from the staging records the
 * entry press puts for it (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the read of
 * `importEquipment` (`importing/equipment.mjs`), which takes it through
 * `pressedNode` (`importing/entry-import.mjs`), and of `repairEquipment`, which
 * takes it through `repairFromPress`; `buildEquipmentItem` and `bindAnimal` bind
 * the item or the animal actor from the node.
 */
import { MODULE_ID } from "../constants.mjs";
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { readStatedFigures, descriptionText } from "../text-spans.mjs";
import { nodeOfPress } from "./records.mjs";

/** The books whose equipment entries this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true, bta: true, ax1: true, jj: true });

/**
 * One equipment entry's node, as `buildEquipmentItem` reads an executed one;
 * null where the press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => nodeOfPress(press, id);

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;

/**
 * The price, weight, damage die and vessel an equipment entry's own description
 * states, read at the positions its `statedFigures` gives (`readStatedFigures`).
 * A figure whose span does not hold over the executed text is left out, and one
 * console warning names the entry and the figure, so nothing is filled in from
 * the printed word.
 * @param {object} entry the entry's cookbook entry (`statedFigures`)
 * @param {object} node the executed entry (`fields.description`)
 * @param {string} id the entry's cookbook id, which guards it and names it in a warning
 * @returns {{cost?: number, weight6?: number, damage?: string, vessel?: object}} empty for an entry of a book not served or one that states none
 */
export function ownFigures(entry, node, id) {
  if (!serves(id) || !entry?.statedFigures) return {};
  const own = readStatedFigures(entry.statedFigures, descriptionText(node?.fields?.description));
  const stated = entry.statedFigures;
  const blank = [
    ["cost", stated.cost, own.cost], ["weight", stated.weight, own.weight6], ["damage", stated.damage, own.damage], ["vessel", stated.holds, own.vessel],
  ].filter(([, span, read]) => span !== undefined && read === undefined).map(([name]) => name);
  if (blank.length) console.warn(`${MODULE_ID} | ${id}: ${blank.join(", ")} not read at the stated positions, left blank`);
  return own;
}
