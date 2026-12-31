/**
 * Weapon-grid extraction → core inventory items.
 *
 * The Revised Rulebook prints weapons as a GRID (RR p. 128 on). There is no
 * per-item prose to stream — the value IS the row — so this reads the seat's
 * own page geometry and materializes each row into a `weapon` item, or an
 * ammunition `item`, in the shape core's `acks-all-equipment` ships (a target
 * shape only; every value comes from the reader's book, never from core).
 *
 * The extraction ships only GEOMETRY — column x-anchors and cell patterns — never a
 * damage die, an encumbrance or a price. A bookless seat gets nothing from this
 * path. The grid is found and read into rows by `grid-press.mjs`, and its rows
 * are named and parsed by `transforms/weapon-grid-records.mjs` `weaponRows`;
 * this module binds them.
 */
import { MODULE_ID } from "./constants.mjs";
import { DEFAULT_IMG } from "../lib/constants.mjs";
import { bookText } from "./prose.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";

/* -------------------------------------------------------------------- */
/*  Extractions — GEOMETRY ONLY (no book values)                            */
/* -------------------------------------------------------------------- */

/**
 * The weapons grid (RR PDF p. 128). Column x-anchors read off the page; a run
 * binds to the nearest column within `tol`, windowed columns (`w`) join every
 * run in [x, x+w] for multi-run cells (the Special list, the split name).
 */
export const WEAPON_TABLE = Object.freeze({
  book: "rr",
  grid: "weapons", // the id its staging records carry (`grid.weapons.<n>`)
  page: 128, // where `grid-press.mjs` centres its search; a row cites the page it was read from
  // The key of the section title (`printKey`): the sub-header rule starts afresh at it.
  titleKey: "hm45h2",
  // A row fits where its damage cell opens with a die, its encumbrance cell is a figure or a dash and its cost cell holds a digit.
  fit: { damage: "die", enc: "fraction", cost: "digit" },
  band: { x0: 30 }, // the rotated chapter side-tab prints left of it
  iconsBefore: "enc", // the damage icons print between the type band and this column
  labelMaxX: 158, // the name band; the type column bleeds a little into it
  rowTol: 3,
  // The Size/Type column is CENTERED, so it is read as a wide window purely to
  // detect melee/missile/ammunition — never as a value. Damage is a tight point
  // column just right of it so the die never lands in the type window.
  // typeBand ends at 210 (not 218): a versatile die pair is wider and starts
  // further left (x~213) than a single die (x~225), so a wider band would take
  // it. 210 keeps the type word in the band while letting every damage cell
  // reach its column.
  typeBand: { x0: 158, x1: 210 },
  columns: [
    { key: "damage", x: 220, tol: 14 }, // single and versatile dice (x213–225)
    { key: "enc", x: 280, tol: 11 },
    { key: "short", x: 316, tol: 13 },
    { key: "med", x: 353, tol: 13 },
    { key: "long", x: 389, tol: 13 },
    { key: "cost", x: 424, tol: 13 },
    // The Special cell is centered too: a three-word cell starts further left
    // (x463) than a two-word one (x496), so the window opens just past the cost
    // band and runs to the page's right edge.
    { key: "special", x: 440, w: 158 },
  ],
});

/* -------------------------------------------------------------------- */
/*  Binding — row → core-shaped `weapon` item                          */
/* -------------------------------------------------------------------- */

/**
 * An encumbrance cell in stone, a fraction or a whole number → core weight6
 * (sixths of a stone); blank, a dash or any non-numeric cell → null. Shared by
 * the weapon, armor and gear readers.
 */
export function encToWeight6(enc) {
  const s = String(enc ?? "").trim();
  if (!s || s === "-") return null;
  const frac = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (frac) return Math.round((Number(frac[1]) / Number(frac[2])) * 6);
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 6) : null;
}

/** A cost cell → its number; blank or a dash → null. */
function costGp(cost) {
  const m = /(\d+(?:\.\d+)?)/.exec(String(cost ?? ""));
  return m ? Number(m[1]) : null;
}

/**
 * How many units a row's printed label says it is sold by: a whole count alone
 * in the label's closing parenthetical, or null. Only the pattern ships; the
 * count is the reader's page.
 */
export function labelCount(label) {
  const m = /\(\s*(\d+)\s*\)\s*$/.exec(String(label ?? ""));
  return m && Number(m[1]) > 1 ? Number(m[1]) : null;
}

/** A price printed for `count` units → one unit's, to four places. */
export const unitCost = (gp, count) => (count > 1 ? Math.round((gp / count) * 1e4) / 1e4 : gp);

/** A weight printed for `count` units → one unit's, unrounded: the quantity multiplies it back exactly. */
export const unitWeight6 = (w6, count) => (count > 1 ? w6 / count : w6);

/**
 * The weapon category a row's sub-header names, where the running system's
 * schema declares it; null where it names none or no schema is reachable.
 */
function systemCategory(key) {
  const choices = globalThis.CONFIG?.Item?.dataModels?.weapon?.schema?.getField?.("category")?.choices;
  if (!key || !choices || typeof choices !== "object") return null;
  return (Array.isArray(choices) ? choices : Object.keys(choices)).includes(key) ? key : null;
}

/** A range cell, with or without its foot mark → the feet; a dash or blank → null. */
function rangeFt(v) {
  const m = /(\d+)/.exec(String(v ?? ""));
  return m ? Number(m[1]) : null;
}

/**
 * The special-property keys the system's weapon schema declares, read from
 * the running system so the vocabulary is never copied here. Offline, where
 * no system is loaded, every word is accepted and the schema's own clean
 * settles it.
 * @returns {Set<string>|null} null where no schema is reachable
 */
function systemSpecialKeys() {
  const fields = globalThis.CONFIG?.Item?.dataModels?.weapon?.schema?.getField?.("special")?.fields;
  return fields ? new Set(Object.keys(fields)) : null;
}

/**
 * Settle a row's Special cell parts (`weaponRows`' `qualities`) into the
 * system's own fields: a part that names a special property the schema
 * declares lights it; a cleave part carries its limit and whether Strength
 * adds to it; any other part is kept as a custom tag, as printed, so nothing
 * printed is lost.
 * @param {{key: string|null, word: string, cleave?: {numeric?: number, addStrMod: boolean}}[]} parts
 * @returns {{special: object, cleaveLimit?: object, customTags: string[]}}
 */
export function settleQualities(parts) {
  const known = systemSpecialKeys();
  const special = {};
  const customTags = [];
  let cleaveLimit = null;
  for (const part of parts ?? []) {
    if (part.cleave) {
      special.cleave = true;
      cleaveLimit = { ...part.cleave };
    } else if (part.key && (!known || known.has(part.key))) special[part.key] = true;
    else customTags.push(part.word);
  }
  return { special, ...(cleaveLimit ? { cleaveLimit } : {}), customTags };
}

/**
 * Every damage MODE a weapon offers, structured, two axes of which the book
 * packs into one row:
 *   - VERSATILE damage: a pair of dice is one grip die and a two-handed die, one
 *     weapon with two grips.
 *   - MELEE + MISSILE: a thrown weapon rolls to hit in melee OR at range, each
 *     its own attack mode.
 * @returns {{key:string,label:string,damage:string,attack:'melee'|'missile',grip?:string}[]}
 */
export function damageModes(row) {
  const c = row.cells ?? {};
  const dice = String(c.damage ?? "").match(/\d*d\d+/gi) ?? [];
  const modes = [];
  const grips = dice.length > 1 ? ["one-handed", "two-handed"] : [null];
  const attacks = [];
  if (row.melee) attacks.push("melee");
  if (row.missile) attacks.push("missile");
  if (!attacks.length) attacks.push("melee");
  for (const attack of attacks) {
    dice.forEach((die, i) => {
      // The two-handed die is a melee grip only; a thrown weapon is one-handed.
      if (attack === "missile" && grips[i] === "two-handed") return;
      const grip = attack === "missile" ? null : grips[i];
      modes.push({
        key: [attack, grip].filter(Boolean).join("-").replaceAll(/\s/g, ""),
        label: [grip, attack].filter(Boolean).map((s) => s[0].toUpperCase() + s.slice(1)).join(" "),
        damage: die,
        attack,
        ...(grip ? { grip } : {}),
      });
    });
    if (!dice.length) modes.push({ key: attack, label: attack[0].toUpperCase() + attack.slice(1), damage: null, attack });
  }
  return modes;
}

/**
 * The flag that holds the sub-header the grid files a row under; nothing for a row under none.
 * @param {{name: unknown, block?: string | null}} row
 * @returns {{weapon?: {block: string}}}
 */
const headingFlag = ({ block }) => (block ? { weapon: { block } } : {});

/**
 * Build a core `weapon` item from a row `weaponRows` named, linking its
 * citation to the page the row was read from. Missing cells stay at core's
 * defaults, so a sparse row is still a valid item. See
 * docs/importer/DECISIONS.md, "An imported weapon is written in the system's own
 * fields, and a quiver is its arrows".
 * @param {{name,cells}} row
 * @param {string} id  cookbook id (def.weapon.<slug>)
 * @param {string} cite
 */
export function bindWeaponRow(row, id, cite) {
  const c = row.cells ?? {};
  const melee = Boolean(row.melee);
  const missile = Boolean(row.missile);
  // A row sold by the count is a stack of that many, each with its share of the printed weight and price.
  const count = labelCount(row.label) ?? 1;
  const printed6 = encToWeight6(c.enc);
  const weight6 = printed6 != null ? unitWeight6(printed6, count) : null;
  const printedCost = costGp(c.cost);
  const cost = printedCost != null ? unitCost(printedCost, count) : null;
  const types = row.types ?? [];
  const category = systemCategory(row.category);
  const modes = damageModes(row);
  const primary = modes.find((m) => m.damage) ?? null;
  const twoHanded = modes.find((m) => m.grip === "two-handed" && m.damage) ?? null;
  // The system's tag migration lights a special property only where the key
  // already stands in the source, so the qualities are written as its own fields.
  const { special, cleaveLimit, customTags } = settleQualities(row.qualities);
  const system = {
    description: bookText([], cite, { id, book: WEAPON_TABLE.book, page: row.page }),
    melee,
    missile,
    special,
    ...(cleaveLimit ? { cleaveLimit } : {}),
    ...(customTags.length ? { customTags } : {}),
    bonus: { attack: 0, damage: 0 },
    equipped: false,
  };
  // The printed size is the system's own: its dialog offers the two-handed grip
  // by it.
  if (row.size) system.size = row.size;
  if (category) system.category = category;
  if (count > 1) system.quantity = count;
  // The PRIMARY die is the base damage and a versatile row's second die the
  // system's ALTERNATE, so both grips roll in the base system. A row that prints no die writes both
  // blank, since the system's default formula is a die.
  // Core reads the damage types off the base damage alone; they hold for both grips.
  system.damage = primary?.damage
    ? { base: { formula: primary.damage, types }, alternate: { formula: twoHanded?.damage ?? "" } }
    : { base: { formula: "", types }, alternate: { formula: "" } };
  if (weight6 != null) system.weight6 = weight6;
  if (cost != null) system.cost = cost;
  const range = { short: rangeFt(c.short), medium: rangeFt(c.med), long: rangeFt(c.long) };
  if (range.short || range.medium || range.long) {
    system.range = { short: range.short ?? 0, medium: range.medium ?? 0, long: range.long ?? 0 };
  }
  // The figures the page gave, as written: the baseline a Judge's later edit is told from.
  const read = {
    size: system.size ?? null,
    melee,
    missile,
    damage: system.damage.base.formula,
    alternate: system.damage.alternate.formula,
    types: [...types],
    special: Object.keys(special).sort(),
    cleaveLimit: cleaveLimit ? { numeric: cleaveLimit.numeric ?? null, addStrMod: cleaveLimit.addStrMod === true } : null,
    weight6: weight6 ?? null,
    cost: cost ?? null,
    range: range.short || range.medium || range.long ? { ...range } : null,
  };
  return {
    name: row.name,
    type: "weapon",
    img: DEFAULT_IMG.WEAPON,
    system,
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, cite, read }, { run: false, require: ["id", "cite"] }), minted: true, ...headingFlag(row) } },
  };
}

/* -------------------------------------------------------------------- */
/*  Ammunition — the grid's own third type                              */
/* -------------------------------------------------------------------- */

/**
 * What a printed ammunition row holds, read off the seat's own label: the count
 * and the thing counted are both printed in the row's name. The canonical
 * locator stands in only for a label the page did not yield.
 *
 * @returns {{count:number, of:string}|null} null when the label names no count.
 */
export function ammoLoad(row) {
  for (const text of [row?.label, row?.name]) {
    // Seams are `\s*`, never `\s+`: real extraction welds words together.
    const m = /(\d+)\s*([A-Z][\w'’-]*(?:\s*[A-Z][\w'’-]*)?)\s*$/i.exec(String(text ?? "").trim());
    if (m) return { count: Number(m[1]), of: m[2].replaceAll(/\s+/g, " ").trim() };
  }
  return null;
}

/**
 * Build a core `item` from a row the grid types **Ammunition**: inventory, not
 * a `weapon`, whose quantity is the printed count the ammunition tracker
 * spends one of per shot. The printed price is the whole row's, so each unit
 * carries its share of it. See docs/importer/DECISIONS.md, "The weapons grid
 * prints three types, and ammunition is not a weapon". The two shapes differ in
 * what the printed encumbrance covers:
 *
 *  - A **loaded device** (a case, a quiver) is sold packed: the printed
 *    encumbrance is the bundle's, carried WHOLE. The equipment root stamps the
 *    bundle size (`gear.per`) that makes the weight count once.
 *  - A **bare stack** has no device to carry that weight, so the printed
 *    encumbrance is divided across the units it was printed for and quantity
 *    multiplies it back.
 *
 * @param {{name,label,cells}} row
 * @param {string} id cookbook id (def.weapon.<slug>)
 * @param {string} cite
 * @param {{device?:boolean}} opts `device` when the printed name names a
 *   carrying device — the equipment root's question, asked by the caller.
 */
export function bindAmmoRow(row, id, cite, { device = false } = {}) {
  const c = row.cells ?? {};
  const load = ammoLoad(row);
  const count = load?.count ?? 1;
  const printed6 = encToWeight6(c.enc);
  const cost = costGp(c.cost);
  const system = {
    description: bookText([], cite, { id, book: WEAPON_TABLE.book, page: row.page }),
    subtype: "item",
    quantity: count,
  };
  if (printed6 != null) system.weight6 = device ? printed6 : unitWeight6(printed6, count);
  if (cost != null) system.cost = unitCost(cost, count);
  return {
    name: row.name,
    type: "item",
    img: "icons/weapons/ammunition/arrows-fletching.webp",
    system,
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id, cite }, { run: false, require: ["id", "cite"] }),
        minted: true,
      },
    },
  };
}
