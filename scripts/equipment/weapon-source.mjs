/**
 * The weapon source equipment registers with the weapon seam: the library's
 * weapon rows, placed against the imported lists, in the shape the readers ask
 * for.
 *
 * Nothing here ships a weapon. `weapon-rows.mjs` reads one row per printed
 * weapon off the minted weapon Items, and `lib/weapons.mjs` `resolveRows`
 * places each on a proficiency category, a Weapon Focus group and a damage type
 * from the `weaponLists` document. This file renames that answer to the fields
 * the readers use (`cat`, `type`, `twoHandedForced`) and adds the procedure for
 * each kind of thrown thing. The seam reads this source at every call; the
 * adapted rows are held until a library weapon changes (`rowsGeneration`) or
 * the lists do, so a row keeps its identity in between.
 */
import { libraryHeld } from "../lib/library.mjs";
import { resolveRows, weaponLists } from "../lib/weapons.mjs";
import { IMPROVISED_THROWN } from "./config.mjs";
import { isRowSource, noteRowsRead, rowsChanged, rowsGeneration, weaponRows } from "./weapon-rows.mjs";

/**
 * Other spellings of a row's key: a key is the printed name run together, so
 * the common variants of a name resolve to it. An alias answers only where its
 * target is a row of the imported table.
 */
const SPELLINGS = Object.freeze({
  battleax: "battleaxe",
  greatax: "greataxe",
  handax: "handaxe",
  hammer: "warhammer",
  twohandsword: "twohandedsword",
  greatsword: "twohandedsword",
  bastardsword: "sword",
  slingstaff: "staffsling",
  quarterstaff: "staff",
  compbow: "compositebow",
  holywaterflask: "holywater",
  vialofholywater: "holywater",
});

/**
 * What the module does with each kind of thrown thing the book's throwables
 * section names (RR p. 148, p. 297, p. 298): which attack modes it has, which
 * qualities the attack and ammunition paths read, and that no attribute bonus
 * rides its damage. The die and the types are the section's, read at import.
 */
const THROWABLE = Object.freeze({
  oil: { special: ["thrown", "splash", "noDamageBonus"] },
  holyWater: { special: ["thrown", "splash", "consumable", "noDamageBonus"] },
  torch: { melee: true, special: ["thrown", "noDamageBonus", "light"] },
});

/** The qualities of a row and a kind's shape, each once. */
const joined = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])];

/**
 * One resolved row as the readers read it. A throwables kind with no grid row
 * of its own (holy water, a torch) is thrown by definition, and the shape the
 * module runs for the kind is added to what the row states.
 */
function adapt(row) {
  const shape = row.throwable ? THROWABLE[row.throwable.kind] : null;
  const out = {
    ...row,
    cat: row.category ?? null,
    // What the row itself prints outranks the kind its name and neighbours place it in.
    type: row.types?.[0] ?? row.damageType ?? null,
    twoHandedForced: row.twoHands === true,
  };
  if (row.kind) {
    out.thrown = true;
    out.missile = true;
    if (shape?.melee) out.melee = true;
  }
  if (shape) out.special = joined(row.special, shape.special);
  return out;
}

/**
 * The adapted rows, and the keys of each Weapon Focus group.
 * @typedef {{rows: Record<string, object>, focus: Record<string, string[]>}} Held
 */

/**
 * The last read: the generation of the rows and the lists object it was made from.
 * @type {{generation: number, lists: object | null, held: Held} | null}
 */
let memo = null;

/** The redraw a read that had to load a document hands the library: the rows are read again once it lands. */
function onLanded() {
  rowsChanged();
}

/** The rows now: the held weapon Items, placed, adapted. Empty where none is minted. */
function current() {
  const lists = weaponLists();
  const generation = rowsGeneration();
  if (memo?.generation === generation && memo.lists === lists) return memo.held;
  const docs = libraryHeld("Item", isRowSource, { redraw: onLanded });
  const grid = weaponRows(docs);
  // With no weapon minted there is no grid, and the lists add no kind row of their own.
  const resolved = resolveRows(Object.keys(grid).length ? grid : null, lists);
  /** @type {Record<string, object>} */
  const rows = {};
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const [key, row] of Object.entries(resolved)) {
    rows[key] = adapt(row);
    const group = String(row.focus ?? "");
    if (group) groups.set(group, [...(groups.get(group) ?? []), key]);
  }
  /** @type {Held} */
  const held = { rows, focus: Object.fromEntries(groups) };
  noteRowsRead(!docs.pending && !docs.failed.length);
  memo = { generation, lists, held };
  return held;
}

/** Does every character throw this row proficiently: a throwables kind, or a thrown flask by its printed name? */
const throwsAsAnyone = (_key, row) => Boolean(row.throwable) || (Boolean(row.thrown || row.missile) && IMPROVISED_THROWN.test(row.name ?? ""));

/**
 * The source `registerWeaponSource` takes: its fields read the rows held at
 * every call.
 */
export const librarySource = Object.freeze({
  rows: () => current().rows,
  aliases: SPELLINGS,
  focusGroups: () => current().focus,
  throwsAsAnyone,
});
