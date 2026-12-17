/* global game, Hooks, foundry */
/**
 * The weapon rows the library holds, read off the minted weapon Items.
 *
 * The importer mints one core `weapon` item per printed row of the seat's own
 * weapons grid (`def.weapon.*`), writing the row's figures into the system's
 * own fields. `weaponRows` reads those fields back, one row per weapon, and
 * `weapon-source.mjs` projects them for every reader of a weapon. Nothing is
 * published: a reader asks the weapon seam (`lib/weapons.mjs`), whose source
 * reads the rows held at that moment and memoizes them on this file's
 * generation. A world with no minted weapons has no rows, and every reader's
 * answer is null.
 *
 * A row is keyed by the tail of the item's mint id (`def.weapon.<tail>`) folded
 * to lowercase letters and digits, and carries the library item's name, grid
 * sub-header (`block`), the system's figures, its own damage types and its
 * stored citation. An item without the system's structured weapon fields
 * yields no row.
 *
 * An action a user starts awaits `rowsSettled()`, which reads the minted
 * weapons and the variation documents from the shelves' indexes and loads the
 * lists they are placed against (the attack throw's masterwork figure reads the
 * variations from the library synchronously, so they are held once the rows
 * are in). A reader that redraws on a change listens for `ROWS_CHANGED_HOOK`.
 */
import { libraryDocsWhere, cookbookId, itemCite } from "../lib/library.mjs";
import { ITEM_TYPE, slug } from "../lib/vocab.mjs";
import { MODULE_ID, VARIATION_ITEM_TYPE } from "./constants.mjs";
import { equipmentSets } from "./rules.mjs";

/** The hook fired, debounced, after the rows changed. */
export const ROWS_CHANGED_HOOK = "acksExtras.weaponRowsChanged";

/** How long the rows settle before `ROWS_CHANGED_HOOK` fires, in milliseconds. */
const ROWS_DEBOUNCE_MS = 50;

/** The cookbook id prefix the importer mints a weapon row under. */
const MINTED_PREFIX = "def.weapon.";

/**
 * What the rows need from the library, tested on an index row (`type`, the
 * stamp): the minted weapons, and every variation document, since the attack
 * throw's masterwork figure is read from the held variations synchronously and
 * a row of the index cannot name a variation's `key`.
 */
export const isRowSource = (row) =>
  row.type === VARIATION_ITEM_TYPE || (row.type === ITEM_TYPE.weapon && cookbookId(row).startsWith(MINTED_PREFIX));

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

/** The key a minted item's row is read under: its mint id's tail, folded. */
export const keyOfItem = (item) => slug(cookbookId(item).slice(MINTED_PREFIX.length));

/**
 * Every minted weapon among `docs` as `{ [weaponKey]: row }`; the rest of the
 * list (the variations the read also answers with) is skipped. Where two items
 * carry one mint id, list order decides, which is library order (the sidebar's
 * before a shelf's).
 *
 * @param {object[]} docs the library documents the rows are read from (a `libraryHeld` or `libraryDocsWhere` answer for `isRowSource`)
 */
export function weaponRows(docs) {
  const rows = {};
  for (const item of docs ?? []) {
    if (item.type !== ITEM_TYPE.weapon || !cookbookId(item).startsWith(MINTED_PREFIX)) continue;
    const key = keyOfItem(item);
    if (!key || key in rows) continue;
    const row = rowOf(item);
    if (row) rows[key] = row;
  }
  return rows;
}

/** How many times the rows may have changed: a memo of them is current while this holds still. */
let generation = 0;

/** The generation at which the last read held every document its answer needed, or -1. */
let completeAt = -1;

/** The trailing timer behind `announceRowsChanged`, made on its first call so importing this file reads no Foundry global. */
let _announce = null;

/** The current generation. */
export const rowsGeneration = () => generation;

/** Fire `ROWS_CHANGED_HOOK` once, `ROWS_DEBOUNCE_MS` after the last change in a burst. */
function announceRowsChanged() {
  (_announce ??= foundry.utils.debounce(() => Hooks.callAll(ROWS_CHANGED_HOOK), ROWS_DEBOUNCE_MS))();
}

/**
 * The rows may differ from what was read: a library weapon changed, or a
 * document a read was waiting on landed. Memos of them are read again, and
 * `announce` has the open windows that read them redraw once.
 *
 * @param {boolean} [announce]
 */
export function rowsChanged(announce = true) {
  generation += 1;
  if (announce) announceRowsChanged();
}

/**
 * Record whether the read of the rows at this generation held every document
 * it needed (`complete`) or answered short.
 *
 * @param {boolean} complete
 */
export function noteRowsRead(complete) {
  completeAt = complete ? generation : -1;
}

/**
 * Whether the weapon rows are in hand this instant: the last read of them held
 * every document and no change has come since, and the lists they are placed
 * against are loaded. Starts no load: a reader that cannot wait and answers
 * nothing from a partial read (the loadout's hold, `enforce.mjs`) leaves the
 * write to the action that awaits `rowsSettled`.
 */
export const rowsInHand = () => completeAt === generation && equipmentSets.weapons.inHand();

/**
 * What an ACTION a user starts (a draw, a readied torch, a loadout rebuild, an
 * attack throw) awaits before it classifies a weapon: the minted weapons and
 * the variations are read from the shelves, and the lists that place them are
 * loaded. A world with no weapon rows settles too.
 *
 * @returns {Promise<void>}
 */
export async function rowsSettled() {
  await Promise.all([libraryDocsWhere("Item", isRowSource), equipmentSets.weapons.load()]);
  if (completeAt !== generation) rowsChanged(false);
}

/** Is this a library weapon, the only kind whose change moves the rows? */
const isLibraryWeapon = (item) =>
  item?.type === ITEM_TYPE.weapon && !item.parent && cookbookId(item).startsWith(MINTED_PREFIX);

/** Read the rows again, once per burst, whenever a library weapon is created, updated or deleted. */
export function watchWeaponItems() {
  for (const hook of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, (item) => {
      if (isLibraryWeapon(item) && game.ready) rowsChanged();
    });
  }
}
