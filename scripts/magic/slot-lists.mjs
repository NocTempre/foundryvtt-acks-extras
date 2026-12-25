// @ts-check
/**
 * The slots a class grants at a level, list by list and together. `repertoire.mjs` hands `slotsOfClass` out to its callers.
 */
import { slotRowAt } from "../classes/casting.mjs";
import { gridOfRow } from "../classes/pool-entry.mjs";

/** The highest spell level the system's slot block carries. */
const TOP_LEVEL = 6;

/** The spell levels the system's slot block carries. */
export const SLOT_LEVELS = Object.freeze(Array.from({ length: TOP_LEVEL }, (_, i) => i + 1));

/**
 * @typedef {{key?: string, label?: string, kind?: string}} ListRow a class's casting row
 * @typedef {Record<string, number>} SlotMap slots by spell level
 * @typedef {{tradition: ListRow, slots: SlotMap}} SlotList
 */

/**
 * @param {ListRow} tradition
 * @param {number | null} level
 * @returns {SlotList[]} the list with its slot map, or nothing where it has no slot at `level`
 */
function slotList(tradition, level) {
  const held = gridOfRow(slotRowAt(tradition, level));
  return held.length ? [{ tradition, slots: Object.fromEntries(held.map(({ n, max }) => [String(n), max])) }] : [];
}

/**
 * Each list the class casts from by slots at `level`, with its slot map; a list with no slot there is left out.
 * @param {unknown} classItem
 * @param {number | null} level
 * @returns {SlotList[]}
 */
export function slotLists(classItem, level) {
  const casting = /** @type {{system?: {casting?: ListRow[]}} | null | undefined} */ (classItem)?.system?.casting ?? [];
  return casting.filter((t) => !t.kind || t.kind === "vancian").flatMap((tradition) => slotList(tradition, level));
}

/**
 * @param {SlotList[]} lists
 * @param {number} level  a spell level
 * @returns {number} the slots the lists have there together
 */
const together = (lists, level) => lists.reduce((sum, { slots }) => sum + (slots[String(level)] ?? 0), 0);

/**
 * The slots a class grants at `level`, its lists' together: the system's one
 * block holds every slot a creature has. Null where its grids say nothing there.
 * @param {unknown} classItem
 * @param {number | null} level
 * @returns {SlotMap | null}
 */
export function slotsOfClass(classItem, level) {
  const lists = slotLists(classItem, level);
  const held = SLOT_LEVELS.map((n) => /** @type {const} */ ([String(n), together(lists, n)])).filter(([, max]) => max > 0);
  return held.length ? Object.fromEntries(held) : null;
}

/**
 * Whether a creature's repertoire is drawn list by list: it has several lists, and these slots are theirs together.
 * @param {SlotList[]} lists
 * @param {unknown} slots  the creature's slot map
 * @returns {boolean}
 */
export function drawsByList(lists, slots) {
  const own = /** @type {Record<string, number | undefined>} */ (slots);
  return lists.length >= 2 && SLOT_LEVELS.every((n) => together(lists, n) === (own[String(n)] ?? 0));
}

/**
 * Draw each list's spells to its own slots, handing each draw what the ones before it took.
 * @param {SlotList[]} lists
 * @param {(casting: ListRow[], slots: SlotMap, drawn: unknown[]) => unknown[]} draw
 * @returns {unknown[]}
 */
export function drawEach(lists, draw) {
  /** @type {unknown[]} */
  const drawn = [];
  for (const list of lists) drawn.push(...draw([list.tradition], list.slots, drawn));
  return drawn;
}
