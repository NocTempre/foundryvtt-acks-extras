// @ts-check
/**
 * Stage 2 transform: who a block of rooms draws from without putting back. The block's row states each kind of
 * soldier by the stat line that prints it, and by position how many there are, what stands in the trunk of each and
 * how many a room draws. It matches no word.
 */
import { amountOf, descriptionText } from "../text-spans.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { nodeOfPress } from "./records.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {{in: string, at: Span}} Place a span of the text the entry `in` prints */
/** @typedef {{of: string, index: number, count: Place, trunk: Place}} PoolLine */
/** @typedef {{lines: PoolLine[], draws: Place, night?: boolean, rooms: string[]}} PoolStated a block's `pool`; `night` where its rooms draw after dark alone */
/** @typedef {import("./place-rooms.mjs").EntryFields} EntryFields */
/** @typedef {Map<string, EntryFields>} Read the entries a pool reads, by cookbook id */
/** @typedef {{of: string, index: number, count: number, trunk: string}} LineRead */

/** The entries read for a pool. */
const READ = new Set(["ax1.fort", "ax1.fort9", "ax1.fort9b", "ax1.fort14", "ax1.fort14a", "ax1.fort22"]);

/** One entry's node, as the press read it; null where it read nothing. */
export const nodeOf = nodeOfPress;

/** @type {(id: string) => boolean} Whether a pool reads this entry. */
export const serves = (id) => READ.has(id);

/** @type {(pool: PoolStated) => string[]} The entries a pool reads, each once. */
export const entriesOf = ({ lines, draws }) => [...new Set([draws.in, ...lines.flatMap(({ of, count, trunk }) => [of, count.in, trunk.in])])];

/** @type {(read: Read, place: Place) => string} */
const textAt = (read, { in: id }) => descriptionText(read.get(id)?.description ?? []);

/** @type {(read: Read, place: Place) => number|null} */
const amountAt = (read, place) => amountOf(textAt(read, place), place.at);

/**
 * A pool read over its entries, with what does not prove named by its row and left out.
 * @param {PoolStated} pool
 * @param {Read} read
 * @returns {{lines: LineRead[], draws: number, problems: string[]}}
 */
function poolRead(pool, read) {
  /** @type {string[]} */
  const problems = entriesOf(pool).filter((id) => !READ.has(id)).map((id) => `${id} is not listed in place-pools.mjs`);
  const lines = pool.lines.flatMap(({ of, index, count: counted, trunk: held }, i) => {
    const count = amountAt(read, counted);
    const trunk = textAt(read, held).slice(...held.at).trim();
    const known = Boolean(read.get(of)?.occupants?.[`${index}.name`]);
    if (count === null) problems.push(`line ${i}: its count holds no amount`);
    if (!trunk) problems.push(`line ${i}: its trunk holds no text`);
    if (!known) problems.push(`line ${i}: no stat line ${index} of ${of}`);
    return count === null || !known ? [] : [{ of, index, count, trunk }];
  });
  const draws = amountAt(read, pool.draws);
  if (draws === null) problems.push("its draws hold no amount");
  return { lines, draws: draws ?? 0, problems };
}

/** @type {(pool: PoolStated, read: Read) => string[]} What is wrong with a pool's spans; empty for a sound one. */
export const poolProblems = (pool, read) => poolRead(pool, read).problems;

/**
 * The pool a block's row states, what does not prove left out and noted.
 * @param {string} id the block
 * @param {PoolStated} pool
 * @param {Read} read
 * @returns {{lines: LineRead[], draws: number}}
 */
export function statedPool(id, pool, read) {
  const { lines, draws, problems } = poolRead(pool, read);
  for (const problem of problems) noteBlank(id, `pool ${problem}, left out`);
  return { lines, draws };
}
