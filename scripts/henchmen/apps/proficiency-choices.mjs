// @ts-check
/** The proficiencies a posting's search may ask for, which its form offers in a socket. */
import { libraryRows } from "../../lib/library.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { MODULE_ID } from "../constants.mjs";

const PROFICIENCY = "proficiency";

/**
 * What a row is classed as: the world's own ability nobody classed counts as a proficiency.
 * @param {{flags?: unknown, pack?: string | null}} row
 */
function categoryOf({ flags, pack }) {
  const own = /** @type {Record<string, {extras?: {category?: string}} | undefined> | undefined} */ (flags)?.[MODULE_ID]?.extras?.category ?? "";
  return own === "" && !pack ? PROFICIENCY : own;
}

/**
 * The imported proficiencies and the world's own, one to a name and by name.
 * @param {import("../../lib/library.mjs").RedrawTarget} redraw the window to draw again when a shelf's index lands
 */
export function searchedProficiencies(redraw) {
  const rows = libraryRows("Item", (row) => row.type === ITEM_TYPE.ability && categoryOf(row) === PROFICIENCY, { redraw });
  const byName = new Map(rows.toReversed().map(({ uuid, name = "" }) => [name.toLowerCase(), { uuid: uuid ?? "", name }]));
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}
