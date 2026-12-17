/**
 * Armour/shield/helmet/barding TABLE → core `armor` items (RR PDF p. 130). The
 * grid is found and read into rows by `grid-press.mjs`, and its rows are named
 * and parsed by `transforms/armor-grid-records.mjs` `armorRows`; this module
 * binds them. The extraction ships column GEOMETRY; the names, AC, encumbrance
 * and cost materialize per-seat from the reader's own book.
 */
import { encToWeight6 } from "./weapon-tables.mjs";
import { MODULE_ID, DEFAULT_IMG } from "./constants.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { bookText } from "./prose.mjs";

/** The armour table's extraction: its page, the columns a fitting row has and its column geometry. */
export const ARMOR_TABLE = Object.freeze({
  book: "rr",
  grid: "armor", // the id its staging records carry (`grid.armor.<n>`)
  page: 130, // where `grid-press.mjs` centres its search; a row cites the page it was read from
  // A row fits where its AC cell is a figure or a dash, its encumbrance cell a figure or a dash, its cost cell holds a digit and its category band holds letters.
  fit: { ac: "int-or-dash", enc: "fraction", cost: "digit", type: "letters" },
  band: { x0: 30 }, // the rotated chapter side-tab prints left of it
  labelMaxX: 175,
  rowTol: 3,
  // The category column is centered, so it is read as a band, not a point value.
  typeBand: { x0: 176, x1: 250 },
  columns: [
    { key: "ac", x: 262, tol: 12 },
    { key: "enc", x: 309, tol: 14 },
    { key: "cost", x: 356, tol: 20 },
    { key: "special", x: 500, w: 90 },
  ],
});

/** AC cell → ac.value: its number, or 0 for a dash or a blank. */
function acValue(ac) {
  const m = /[+-]?\d+/.exec(String(ac ?? ""));
  const n = m ? Number(m[0]) : 0;
  return n < 0 ? 0 : n; // a dash grants no AC
}

/**
 * Cost cell → gp; a cell with no figure (a word) or a percentage → null. A cell
 * that prints a second price in parentheses prints first what the piece costs as
 * part of a suit and then what it costs bought by itself (RR p. 141), and the
 * item is the piece by itself.
 */
function costGp(cost) {
  const s = String(cost ?? "");
  if (s.includes("%")) return null;
  const m = (/\(\s*(\d+(?:\.\d+)?)[^)]*\)/.exec(s)) ?? (/(\d+(?:\.\d+)?)/.exec(s));
  return m ? Number(m[1]) : null;
}

/**
 * Build a core `armor` item from a row `armorRows` named, linking its citation
 * to the page the row was read from.
 *
 * A barding row's encumbrance and cost depend on the mount's size, so the item
 * carries its AC and a `sizeScales` flag (with its material) that a consumer
 * resolves once a mount is known. Spiked barding is a cost multiplier and an
 * attack rider, not a base suit: it carries no AC and is flagged `modifier`.
 */
export function bindArmorRow(row, id, cite) {
  const c = row.cells ?? {};
  const piece = row.piece ?? {};
  const system = {
    description: bookText([], cite, { id, book: ARMOR_TABLE.book, page: row.page }),
    ac: { value: acValue(c.ac) },
    ...(row.type ? { type: row.type } : {}),
    equipped: false,
  };
  const weight6 = encToWeight6(c.enc);
  const cost = costGp(c.cost);
  if (weight6 != null) system.weight6 = weight6;
  if (cost != null) system.cost = cost;

  const armorFlag = { helmet: Boolean(piece.helmet), barding: Boolean(piece.barding), category: row.category };
  if (piece.barding) {
    // Cost and encumbrance come from the mount, so the flag says so and no figure is stored.
    armorFlag.sizeScales = Boolean(piece.sizeScales);
    armorFlag.material = piece.material ?? null;
    if (piece.modifier) armorFlag.modifier = true; // a rider on other barding, not a base suit
  }

  return {
    name: row.name,
    type: "armor",
    img: row.type === "shield" ? DEFAULT_IMG.SHIELD : DEFAULT_IMG.ARMOR,
    system,
    flags: {
      [MODULE_ID]: { cookbook: sourceStamp({ id, cite }, { run: false, require: ["id", "cite"] }), minted: true, armor: armorFlag },
    },
  };
}
