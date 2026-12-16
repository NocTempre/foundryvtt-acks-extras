// @ts-check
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

/** @typedef {import("./gen-chips-logic.mjs").Mount} Mount */
/** @typedef {import("./gen-chips-logic.mjs").GenStack} GenStack */
/** @typedef {import("./gen-chips-logic.mjs").GenChip} GenChip */
/** @typedef {import("./library.mjs").LibraryRow} LibraryRow */
/** @typedef {import("./library.mjs").RedrawTarget} RedrawTarget */
/** @typedef {{uuid: string, name: string}} MountActor */

/**
 * The creature a recorded mount's uuid names, or null.
 * @param {Mount | null | undefined} mount
 * @returns {MountActor | null}
 */
function mountByUuid(mount) {
  const uuid = typeof mount?.uuid === "string" ? mount.uuid : null;
  if (uuid === null) return null;
  const doc = docOf(uuid);
  return doc ? { uuid: typeof doc.uuid === "string" ? doc.uuid : uuid, name: typeof doc.name === "string" ? doc.name : "" } : null;
}

/**
 * A library row as the creature a mount chip opens; null for a row with no uuid.
 * @param {LibraryRow | undefined} row
 * @returns {MountActor | null}
 */
function mountOfRow(row) {
  return row?.uuid ? { uuid: row.uuid, name: row.name ?? "" } : null;
}

/**
 * The creature a recorded mount names: its uuid's document, else a library creature of the same name.
 * @param {Mount | null | undefined} mount
 * @param {RedrawTarget | null} redraw
 * @returns {MountActor | null}
 */
function findMount(mount, redraw) {
  const byUuid = mountByUuid(mount);
  if (byUuid) return byUuid;
  const word = foldName(mount?.label);
  if (!word) return null;
  return mountOfRow(libraryRows("Actor", (row) => foldName(row.name) === word, { redraw })[0]);
}

/**
 * `findMount` for a caller that can wait: a shelf not yet indexed is read first,
 * so the answer is the one the chip gives once it has redrawn.
 *
 * @param {Mount | null | undefined} mount a stack's recorded `gen.mount`
 * @returns {Promise<MountActor | null>}
 */
export async function findMountAwaited(mount) {
  const byUuid = mountByUuid(mount);
  if (byUuid) return byUuid;
  const word = foldName(mount?.label);
  if (!word) return null;
  /** @type {import("./library.mjs").RowTest} */
  const match = (row) => foldName(row.name) === word;
  let rows = libraryRows("Actor", match);
  if (rows.pending) {
    await rows.pending;
    rows = libraryRows("Actor", match);
  }
  return mountOfRow(rows[0]);
}

/**
 * The chips for a set of stacks, drawn for any seat that sees the row.
 * @param {ReadonlyArray<GenStack | null | undefined>} stacks
 * @param {{redraw?: RedrawTarget | null}} [options] `redraw`: what to re-render when a library read lands
 * @returns {GenChip[]} `genChipsOf`'s chips
 */
export function genChipsFor(stacks, { redraw = null } = {}) {
  return genChipsOf(stacks, { say: makeLoc(GROUP_LANG_PREFIX), find: (mount) => findMount(mount, redraw) });
}
