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
 * path. Built on the table primitives `rowsByY` and `joinRuns`.
 */
import { rowsByY, joinRuns, tidyRowName } from "./table-extract.mjs";
import { glyphTypes } from "./stats-map.mjs";
import { MODULE_ID, DEFAULT_IMG } from "./constants.mjs";
import { bookText } from "./prose.mjs";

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
  page: 128, // the reference edition; a seat's PDF is LOCATED by anchor, not this
  anchors: ["Weapons", "Arbalest"], // the section title AND the first row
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

/**
 * Canonical weapon names — the ROW LIST the extraction ships (names are locators;
 * the VALUES stay in the book). Order is the printed table order. `re` matches
 * the extracted label band even through the small-caps first-letter drop the
 * PDF text layer produces, so a clean name attaches to the right row.
 *
 * `fromLabel` marks a row whose printed name carries a bundle count: its item
 * is named from the seat's own label (tidied like a price row's name), so the
 * count arrives from the reader's book. The canonical `name` is then only the
 * row's locator and never reaches an item.
 */
export const WEAPON_NAMES = [
  { name: "Arbalest", re: /arbalest/i },
  { name: "Crossbow", re: /^c?rossbow/i }, // anchored: never the grid's group header
  { name: "Case", re: /bolts/i, fromLabel: true },
  { name: "Composite Bow", re: /composite/i },
  { name: "Long Bow", re: /long ?bow/i },
  { name: "Short Bow", re: /short ?bow/i },
  { name: "Quiver", re: /arrows/i, fromLabel: true },
  { name: "Silver Arrow", re: /silver arrow/i },
  { name: "Battle Axe", re: /battle ?axe/i },
  { name: "Great Axe", re: /great ?axe/i },
  { name: "Hand Axe", re: /hand ?axe/i },
  { name: "Club", re: /club/i },
  { name: "Flail", re: /flail/i },
  { name: "Mace", re: /mace/i },
  { name: "Morning Star", re: /morning/i },
  { name: "Warhammer", re: /warhammer/i },
  { name: "Knife", re: /knife/i },
  { name: "Dagger", re: /^dagger|[^r]dagger/i },
  { name: "Silver Dagger", re: /silver ?dagger/i },
  { name: "Short Sword", re: /short ?sword/i },
  { name: "Sword", re: /(^|[^-])sword ?(medium|melee)?$|^sword/i },
  { name: "Two-Handed Sword", re: /handed ?sword/i },
  { name: "Dart", re: /dart/i },
  { name: "Javelin", re: /javelin/i },
  { name: "Lance", re: /lance/i },
  { name: "Polearm", re: /polearm/i },
  { name: "Spear", re: /spear/i },
  { name: "Bola", re: /bola/i },
  { name: "Military Oil", re: /military ?oil/i },
  { name: "Cestus", re: /cestus/i },
  { name: "Net", re: /^n?et ?(medium|melee|missile|$)/i }, // small-caps drops the "n"
  { name: "Rock", re: /rock/i },
  { name: "Sap", re: /^sap|[^a-z]sap/i },
  { name: "Sling", re: /^sling|[^a-z]sling(?! ?stone)/i },
  { name: "Staff Sling", re: /staff ?sling/i },
  { name: "Sling Stones", re: /sling stone/i },
  { name: "Staff", re: /^staff ?(medium|melee)?$|^staff[^ ]/i },
  { name: "Whip", re: /whip/i },
];

/* -------------------------------------------------------------------- */
/*  Extraction                                                          */
/* -------------------------------------------------------------------- */

/** The rotated chapter side-tab bleeds single glyphs into the grid. */
const SIDE_TAB = /^(equipment|equ|ipme|nt|ip|m|ent|[eqiupment])$/i;

/** Drop side-tab glyphs and lone footnote marks that y-merge into a row. */
export function stripNoise(items) {
  return items.filter((it) => {
    const s = String(it.str ?? "").trim();
    if (!s) return false;
    if (/^[*†‡]+$/.test(s)) return false;
    if (s.length <= 4 && SIDE_TAB.test(s)) return false;
    return true;
  });
}

/**
 * Bind a y-row's runs to declared columns by nearest-x (windowed columns join).
 * @returns {Record<string,string>} raw cell text per column key
 */
export function bindRowCells(runs, columns) {
  const point = {};
  const windows = {};
  for (const run of runs) {
    let best = null;
    for (const col of columns) {
      if (col.w != null) {
        if (run.x >= col.x - 2 && run.x < col.x + col.w) best = { col, d: 0, win: true };
        continue;
      }
      const d = Math.abs(run.x - col.x);
      if (d <= (col.tol ?? 12) && (!best || d < best.d)) best = { col, d, win: false };
    }
    if (!best) continue;
    if (best.win) (windows[best.col.key] ??= []).push(run);
    else if (!point[best.col.key] || best.d < point[best.col.key].d) point[best.col.key] = { d: best.d, run };
  }
  const cells = {};
  for (const [key, { run }] of Object.entries(point)) cells[key] = String(run.str).trim();
  for (const [key, runs2] of Object.entries(windows)) {
    cells[key] = runs2.sort((a, b) => a.x - b.x).map((r) => r.str).join("").replace(/\s+/g, " ").trim();
  }
  return cells;
}

/**
 * Read every DATA row from the page: its label band (for matching), whether it
 * is melee/missile (from the centered type band), its value cells, the damage
 * types its icons stand for (printed after the die, short of the Enc. column),
 * and the sub-header (`block`) it sits under. Category sub-headers, the section title
 * and the column-header row all fail the "carries a die/cost/type" test and
 * are dropped as rows; a labelled one below the title (the first sub-header
 * shares its line with the column headers) becomes the block of every row
 * after it, and a row before any sub-header carries none. Whatever sits above
 * the title row is page furniture and names no block.
 * @returns {{label:string, melee:boolean, missile:boolean, ammunition:boolean, size:string|null, types:string[], cells:object, block:string|null}[]}
 */
export function extractValueRows(items, extraction = WEAPON_TABLE) {
  const clean = stripNoise(items);
  const rows = rowsByY(clean, extraction.rowTol ?? 3);
  const out = [];
  const title = String(extraction.anchors?.[0] ?? "").toLowerCase();
  const enc = extraction.columns.find((col) => col.key === "enc");
  let seenTitle = !title;
  let block = null;
  for (const r of rows) {
    const label = joinRuns(r.items.filter((it) => it.x < extraction.labelMaxX)).replace(/\s+/g, " ").trim();
    if (!label) continue;
    const typeText = joinRuns(r.items.filter((it) => it.x >= extraction.typeBand.x0 && it.x < extraction.typeBand.x1));
    const cells = bindRowCells(r.items.filter((it) => it.x >= extraction.typeBand.x1), extraction.columns);
    // The Size/Type column is centered, so a short-named weapon's type text
    // straddles into the name band: read the signal from the label AND the type
    // band together.
    const typeSignal = `${label} ${typeText}`;
    const melee = /melee/i.test(typeSignal);
    const missile = /missile/i.test(typeSignal);
    const ammunition = /ammunition/i.test(typeSignal);
    const size = sizeOf(typeSignal);
    const types = glyphTypes(
      r.items.filter((it) => it.x >= extraction.typeBand.x1 && it.x < enc.x - enc.tol).sort((a, b) => a.x - b.x).map((it) => it.str).join("")
    );
    // A real row carries a die, a PRICE, or a melee/missile type. The column
    // HEADER row would otherwise pass on a non-empty cost cell, so the cost must
    // look like a price (a digit or "gp").
    const hasDie = /\dd\d/i.test(cells.damage ?? "");
    const hasPrice = /\d|gp/i.test(cells.cost ?? "");
    if (!hasDie && !hasPrice && !(melee || missile || ammunition)) {
      if (label.toLowerCase() === title) seenTitle = true;
      else if (seenTitle) block = label;
      continue;
    }
    out.push({ label, melee, missile, ammunition, size, types, cells, block });
  }
  return out;
}

/**
 * The weapon size the type cell prints before its use, as the system's own size
 * key, or null where the cell prints none (a missile weapon, ammunition). The
 * page abbreviates two of the four, the text layer drops a small-caps first
 * letter and welds the word onto the name before it, so each word is matched by
 * its tail and by the use word that follows it, never by a boundary before it.
 * @returns {"tiny"|"small"|"medium"|"large"|null}
 */
export function sizeOf(typeSignal) {
  const s = String(typeSignal ?? "");
  if (/t?iny\s*melee/i.test(s)) return "tiny";
  if (/(s?mall|sm\.?)\s*melee/i.test(s)) return "small";
  if (/(m?edium|med\.?)\s*melee/i.test(s)) return "medium";
  if (/l?arge\s*melee/i.test(s)) return "large";
  return null;
}

/**
 * Attach each canonical weapon name to the value row whose label band matches
 * its pattern; a `fromLabel` spec takes its item name from the row's own label
 * instead. The seat's `label` rides along either way: it is the only place the
 * reader's spelling of the row survives, and `ammoLoad` reads the printed count
 * out of it.
 * @returns {{name:string, label:string, melee:boolean, missile:boolean, ammunition:boolean, size:string|null, types:string[], cells:object, block:string|null}[]}
 */
export function extractWeapons(items, extraction = WEAPON_TABLE, names = WEAPON_NAMES) {
  const valueRows = extractValueRows(items, extraction);
  const used = new Set();
  const out = [];
  for (const spec of names) {
    const i = valueRows.findIndex((r, idx) => !used.has(idx) && spec.re.test(r.label));
    if (i < 0) continue; // this weapon's row was not found on the seat's page
    used.add(i);
    const r = valueRows[i];
    const name = spec.fromLabel ? tidyRowName(r.label) : spec.name;
    out.push({ name, label: r.label, melee: r.melee, missile: r.missile, ammunition: r.ammunition, size: r.size ?? null, types: r.types ?? [], cells: r.cells, block: r.block ?? null });
  }
  return out;
}

/** True when a page's items are the weapons-table page (both anchors present). */
export function isWeaponPage(items, extraction = WEAPON_TABLE) {
  const joined = items.map((i) => i.str).join(" ");
  return (extraction.anchors ?? []).every((a) => joined.includes(a));
}

/**
 * Locate the weapons page in a seat's PDF (by anchor, edition-independent) and
 * extract its rows. `readPage(n) → {items}` is injected (the runtime's
 * pageItems; a test's PDF reader) so this module carries no PDF dependency.
 * @returns {Promise<{name,label,melee,missile,ammunition,cells}[]>}
 */
export async function extractWeaponsFromDoc(doc, readPage, extraction = WEAPON_TABLE) {
  const guess = extraction.page ?? 1;
  const order = [];
  for (let d = 0; d <= 14; d++) {
    if (guess + d <= doc.numPages) order.push(guess + d);
    if (d && guess - d >= 1) order.push(guess - d);
  }
  const seen = new Set(order);
  for (let p = 1; p <= doc.numPages; p++) if (!seen.has(p)) order.push(p);
  for (const p of order) {
    const { items } = await readPage(doc, p);
    if (isWeaponPage(items, extraction)) return extractWeapons(items, extraction);
  }
  return [];
}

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
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return Math.round((Number(frac[1]) / Number(frac[2])) * 6);
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 6) : null;
}

/** A cost cell → its number; blank or a dash → null. */
function costGp(cost) {
  const m = String(cost ?? "").match(/(\d+(?:\.\d+)?)/);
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
 * The system's weapon category the grid's sub-header names, read from the
 * running system's own choices so the vocabulary is never copied here; null
 * where the sub-header names none, or no schema is reachable.
 */
function systemCategory(block) {
  const choices = globalThis.CONFIG?.Item?.dataModels?.weapon?.schema?.getField?.("category")?.choices;
  const letters = (s) => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const want = letters(block);
  if (!want || !choices || typeof choices !== "object") return null;
  return (Array.isArray(choices) ? choices : Object.keys(choices)).find((key) => letters(key) === want) ?? null;
}

/** A range cell, with or without its foot mark → the feet; a dash or blank → null. */
function rangeFt(v) {
  const m = String(v ?? "").match(/(\d+)/);
  return m ? Number(m[1]) : null;
}

/** The words of the Special cell, one per printed quality; a dash is no word. */
function qualityWords(special) {
  return String(special ?? "")
    .split(/,|;/)
    .map((s) => s.trim())
    .filter((s) => s && s !== "-" && s !== "—");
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
 * Settle the "Special" cell into the system's own fields: each word that
 * names a special property lights it; a cleave word carries its limit and
 * whether Strength adds to it; a word the schema has no property for is kept
 * as a custom tag, so nothing printed is lost.
 * @returns {{special: object, cleaveLimit?: object, customTags: string[]}}
 */
export function settleQualities(specialCell) {
  const known = systemSpecialKeys();
  const special = {};
  const customTags = [];
  let cleaveLimit = null;
  for (const word of qualityWords(specialCell)) {
    const cleave = word.match(/^cleave\s*(\d+)?\s*(\+\s*str(?:ength)?\s*(?:mod(?:ifier)?)?)?$/i);
    if (cleave) {
      special.cleave = true;
      cleaveLimit = { ...(cleave[1] ? { numeric: Number(cleave[1]) } : {}), addStrMod: !!cleave[2] };
      continue;
    }
    const key = word.toLowerCase().replace(/[^a-z]/g, "");
    if (key && (known ? known.has(key) : /^[a-z]+$/i.test(word))) special[key] = true;
    else customTags.push(word);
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
        key: [attack, grip].filter(Boolean).join("-").replace(/\s/g, ""),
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
 * Build a core `weapon` item from a materialized row. Missing cells stay at
 * core's defaults, so a sparse row is still a valid item. See
 * docs/importer/DECISIONS.md, "An imported weapon is written in the system's own
 * fields, and a quiver is its arrows".
 * @param {{name,cells}} row
 * @param {string} id  cookbook id (def.weapon.<slug>)
 * @param {string} cite
 */
export function bindWeaponRow(row, id, cite) {
  const c = row.cells ?? {};
  const melee = !!row.melee;
  const missile = !!row.missile;
  // A row sold by the count is a stack of that many, each with its share of the printed weight and price.
  const count = labelCount(row.label) ?? 1;
  const printed6 = encToWeight6(c.enc);
  const weight6 = printed6 != null ? unitWeight6(printed6, count) : null;
  const printedCost = costGp(c.cost);
  const cost = printedCost != null ? unitCost(printedCost, count) : null;
  const types = row.types ?? [];
  const category = systemCategory(row.block);
  const modes = damageModes(row);
  const primary = modes.find((m) => m.damage) ?? null;
  const twoHanded = modes.find((m) => m.grip === "two-handed" && m.damage) ?? null;
  // The system's tag migration lights a special property only where the key
  // already stands in the source, so the qualities are written as its own fields.
  const { special, cleaveLimit, customTags } = settleQualities(c.special);
  const system = {
    description: bookText([], cite, { id, book: WEAPON_TABLE.book, page: WEAPON_TABLE.page }),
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
  // system's ALTERNATE, so both grips roll in the base system; the full set of
  // modes lives in the module flag below. A row that prints no die writes both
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
    // All attack/damage modes on ONE item, and the sub-header the grid files the row under.
    flags: { [MODULE_ID]: { cookbook: { id, cite, read }, minted: true, weapon: { modes, block: row.block ?? null } } },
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
    const m = /(\d+)\s*([A-Za-z][\w'’-]*(?:\s*[A-Za-z][\w'’-]*)?)\s*$/.exec(String(text ?? "").trim());
    if (m) return { count: Number(m[1]), of: m[2].replace(/\s+/g, " ").trim() };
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
    description: bookText([], cite, { id, book: WEAPON_TABLE.book, page: WEAPON_TABLE.page }),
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
        cookbook: { id, cite },
        minted: true,
        ammunition: true,
      },
    },
  };
}
