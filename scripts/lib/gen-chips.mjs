/**
 * The chips a chart card and a group row draw for what a generation recorded on
 * a stack: the speakers of the common tongue and the mount (`gen-chips-logic.mjs`
 * decides them). This half reads the world: a mount opens where its recorded
 * creature can be found, by its uuid and else by a library creature of the same
 * name, and is plain text where it cannot. A shelf not yet indexed answers short
 * and re-renders `redraw` once when its read lands.
 */
import { GROUP_LANG_PREFIX } from "./constants.mjs";
import { genChipsOf } from "./gen-chips-logic.mjs";
import { libraryRows } from "./library.mjs";
import { foldName } from "./name-match.mjs";
import { docOf, makeLoc } from "./util.mjs";

/** The creature a recorded mount names: its uuid's document, else a library creature of the same name. */
function findMount(mount, redraw) {
  const doc = docOf(mount?.uuid);
  if (doc) return { uuid: doc.uuid ?? mount.uuid, name: doc.name ?? "" };
  const word = foldName(mount?.label);
  if (!word) return null;
  const hit = libraryRows("Actor", (row) => foldName(row.name) === word, { redraw })[0];
  return hit ? { uuid: hit.uuid, name: hit.name } : null;
}

/**
 * The chips for a set of stacks, drawn for any seat that sees the row.
 * @param {object[]} stacks
 * @param {object} [options]
 * @param {object|null} [options.redraw] what to re-render when a library read lands
 * @returns {object[]} `genChipsOf`'s chips
 */
export function genChipsFor(stacks, { redraw = null } = {}) {
  return genChipsOf(stacks, { say: makeLoc(GROUP_LANG_PREFIX), find: (mount) => findMount(mount, redraw) });
}
