/* global game, Hooks, foundry */
/**
 * The weapon rows the library holds, read off the minted weapon Items (`def.weapon.*`).
 * A row is keyed by the folded tail of the mint id; an item without the system's weapon
 * fields yields none. Nothing is published: `weapon-source.mjs` memoizes the rows on this
 * file's generation, an action awaits `rowsSettled`, and a redraw listens for `ROWS_CHANGED_HOOK`.
 */
import { libraryDocsWhere, cookbookId, itemCite } from "../lib/library.mjs";
import { ITEM_TYPE, slug } from "../lib/vocab.mjs";
import { MODULE_ID } from "./constants.mjs";
import { equipmentSets } from "./rules.mjs";
import { isLibraryVariation } from "./printed-layers.mjs";

/** The hook fired, debounced, after the rows changed. */
export const ROWS_CHANGED_HOOK = "acksExtras.weaponRowsChanged";

/** How long the rows settle before `ROWS_CHANGED_HOOK` fires, in milliseconds. */
const ROWS_DEBOUNCE_MS = 50;

/** The cookbook id prefix the importer mints a weapon row under. */
const MINTED_PREFIX = "def.weapon.";

/**
 * Whether a library row is a weapon the importer minted from the weapon lists.
 * @param {{type?: string | undefined, flags?: import("../lib/library.mjs").LibraryDoc["flags"]}} row
 * @returns {boolean}
 */
export const isMintedWeapon = (row) => row.type === ITEM_TYPE.weapon && cookbookId(row).startsWith(MINTED_PREFIX);

/**
 * What the rows need from the library: the minted weapons and every variation (the masterwork figure reads those).
 * @param {import("../lib/library.mjs").LibraryDoc} row
 * @returns {boolean}
 */
export const isRowSource = (row) =>
  isLibraryVariation(row) || isMintedWeapon(row);

/** The sizes the system's weapon schema names; its `na` is no size. */
const SIZES = Object.freeze(["tiny", "small", "medium", "large"]);

/** Does this document carry the system's structured weapon fields the row reads? */
function hasCoreFields(sys) {
  return (
    sys != null
    && typeof sys.melee === "boolean"
    && typeof sys.missile === "boolean"
    && sys.special != null
    && typeof sys.special === "object"
    && typeof sys.damage?.base?.formula === "string"
    && typeof sys.size === "string"
  );
}

/** The page the item's own import stamp names, or the empty string. */
const citeOfItem = (item) => itemCite(item);

/** The grid sub-header the importer filed the item's row under, or null. */
const blockOfItem = (item) => {
  const block = item?.flags?.[MODULE_ID]?.weapon?.block ?? item?.getFlag?.(MODULE_ID, "weapon")?.block;
  return typeof block === "string" && block.trim() ? block.trim() : null;
};

/** The damage types the item's own base damage states, sorted; empty when it states none. */
const typesOfItem = (item) => {
  const types = item?.system?.damage?.base?.types;
  return (types ? Array.from(types) : []).filter((t) => typeof t === "string" && t).sort();
};

/**
 * The row one minted weapon item states, or null when it carries no core
 * fields. A size the system calls `na` is no size, and a cleave limit is read
 * only from a weapon that cleaves.
 */
export function rowOf(item) {
  const sys = item?.system;
  if (!hasCoreFields(sys)) return null;
  const special = Object.keys(sys.special)
    .filter((k) => sys.special[k] === true)
    .sort();
  const cleaves = special.includes("cleave");
  const limit = sys.cleaveLimit;
  return {
    name: String(item.name ?? ""),
    block: blockOfItem(item),
    size: SIZES.includes(sys.size) ? sys.size : null,
    melee: sys.melee,
    missile: sys.missile,
    thrown: special.includes("thrown"),
    handy: special.includes("handy"),
    special,
    cleaveLimit:
      cleaves && limit && typeof limit === "object"
        ? { numeric: Number.isFinite(limit.numeric) ? limit.numeric : null, addStrMod: limit.addStrMod === true }
        : null,
    damage: sys.damage.base.formula,
    damage2h: typeof sys.damage?.alternate?.formula === "string" ? sys.damage.alternate.formula : "",
    types: typesOfItem(item),
    cite: citeOfItem(item),
  };
}

/** The key a minted item's row is read under. */
export const keyOfItem = (item) => slug(cookbookId(item).slice(MINTED_PREFIX.length));

/**
 * Every minted weapon among `docs` as `{ [weaponKey]: row }`; where two carry one mint id, library order decides.
 *
 * @param {object[]} docs a `libraryHeld` or `libraryDocsWhere` answer for `isRowSource`
 */
export function weaponRows(docs) {
  const rows = {};
  for (const item of docs ?? []) {
    if (!isMintedWeapon(item)) continue;
    const key = keyOfItem(item);
    if (!key || key in rows) continue;
    const row = rowOf(item);
    if (row) rows[key] = row;
  }
  return rows;
}

/** How many times the rows may have changed: a memo of them is current while this holds still. */
let generation = 0;

/** The generation of the last read that held every document it needed, or -1. */
let completeAt = -1;

/** The trailing timer behind `announceRowsChanged`, made on first use so importing reads no Foundry global. */
let _announce = null;

/** The current generation. */
export const rowsGeneration = () => generation;

/** Fire `ROWS_CHANGED_HOOK` once, `ROWS_DEBOUNCE_MS` after the last change in a burst. */
function announceRowsChanged() {
  (_announce ??= foundry.utils.debounce(() => Hooks.callAll(ROWS_CHANGED_HOOK), ROWS_DEBOUNCE_MS))();
}

/**
 * The rows may differ from what was read: memos of them are read again, and `announce` redraws the open readers.
 *
 * @param {boolean} [announce]
 */
export function rowsChanged(announce = true) {
  generation += 1;
  if (announce) announceRowsChanged();
}

/**
 * Record whether the read at this generation was `complete` or answered short.
 *
 * @param {boolean} complete
 */
export function noteRowsRead(complete) {
  completeAt = complete ? generation : -1;
}

/** Whether the rows and their lists are held now; starts no load, for a reader that cannot wait. */
export const rowsInHand = () => completeAt === generation && equipmentSets.weapons.inHand();

/**
 * What an action awaits before it classifies a weapon: the minted weapons are read and the lists loaded.
 *
 * @returns {Promise<void>}
 */
export async function rowsSettled() {
  await Promise.all([libraryDocsWhere("Item", isRowSource), equipmentSets.weapons.load()]);
  if (completeAt !== generation) rowsChanged(false);
}

/** Is this a library weapon, the only kind whose change moves the rows? */
const isLibraryWeapon = (item) =>
  Boolean(item) && !item.parent && isMintedWeapon(item);

/** Read the rows again when a library weapon is created, updated or deleted. */
export function watchWeaponItems() {
  for (const hook of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, (item) => {
      if (isLibraryWeapon(item) && game.ready) rowsChanged();
    });
  }
}
