/**
 * Stage 2 transform: the weapons grid's rows, from the staging records the grid
 * press puts for it (`grid-press.mjs` `pressGrid`). It reads records only and
 * opens no book. Every word it reads is found by the `printKey` of the letters
 * the page prints (`keyedWords`), so a word the text layer welded to the next
 * still reads: a row is named by its label's words in order before the first
 * word of the type column, which bleeds into the name band; the type words say
 * whether it is used in melee, as a missile or as ammunition, and its size; a
 * sub-header's words name the system's weapon category; and the Special cell's
 * words name the system's special properties. The tables hold the words the
 * weapons binder decided on in the reference copy (RR p. 128), as hashes, so a
 * row the page spells otherwise reads blank, and is noted (`noteBlank`). `importWeapons`
 * (`importing/equipment.mjs`) takes `weaponRows(rowsOf(press), WEAPON_TABLE)`
 * and `weapon-tables.mjs` binds each.
 */
import { printKey, keyedWords, printedRowName } from "../printed-name.mjs";
import { glyphTypes } from "../../lib/damage-glyphs.mjs";
import { noteBlank } from "../blank-reads.mjs";

/** The books whose weapons grid this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true });

/** The prefix of a record field that names one cell, `cells.<column>`. */
const CELL = "cells.";

/** Each weapon row, as the keys of its name's words in order. */
export const ROWS = new Set([
  "7r3klj",
  "1bztzv5",
  "171pcj5 u3pgfj",
  "daz1dg w4g5bf",
  "1i31ydv w4g5bf",
  "1fn8tsl w4g5bf",
  "1cg97jb j9yenj",
  "1eb9v6o 10pslty",
  "1anj7lj gqq2hn",
  "1xnx8tq gqq2hn",
  "1il1xy8 gqq2hn",
  "u91t3h",
  "1cn4pwv",
  "1m5vk8n",
  "yh2ur3 1m1y9v5",
  "kbc7t3",
  "vhvhei",
  "zkxgor",
  "1eb9v6o zkxgor",
  "1fn8tsl awt7di",
  "awt7di",
  "1gra621 rl7hnl awt7di",
  "1ufyu4o",
  "1t0f7is",
  "1qcf7r8",
  "lm0k9f",
  "16kyezi",
  "1r5bxat",
  "ycuxi 1i603sr",
  "lwgz4y",
  "afkorc",
  "g4esac",
  "1maqu17",
  "wlsk9i",
  "sogb81 wlsk9i",
  "wlsk9i 11zgdkb",
  "sogb81",
  "14buwrf",
]);

/** A type word → how the row is used. */
const USE = {
  "19rhp4z": "missile",
  "1ttscru": "ammunition",
  "xsj5ob": "melee",
};

/** A size word, printed whole or abbreviated, → the system's size key. */
const SIZE = {
  "ew9h86": "medium",
  "l19yus": "large",
  "195uvm4": "small",
  "qz0bqj": "tiny",
  "1iak9vd": "medium",
};

/** A sub-header's words in order → the system's weapon category. */
const CATEGORY = {
  "1ocj3ns 1uobdom": "bowsCrossbows",
  "s2z3js": "axes",
  "p3j29w": "bludgeons",
  "1kxduv3 1ajlmmw": "swordsDaggers",
  "1imluc7 ysxs4g": "spearsPolearms",
};

/** A Special cell word → the system's special property. */
const QUALITY = {
  "1sfqnyh": "cleave",
  "2suejf": "handy",
  "ueleig": "slow",
  "1eb9v6o": "silver",
  "3i6wk3": "thrown",
  "8g3ixj": "impact",
  "1i31ydv": "long",
  "m5spcb": "mounted",
  "c913ey": "entangling",
  "rdj9ye": "incapacitating",
  "16sc2f2": "flexible",
};

/** The words a cleave limit's rider prints after its plus: the Strength attribute and the word for its modifier. */
const RIDER = {
  "1hwrq8g": "str",
  "1q1o0oz": "mod",
};

const words = (...tables) => new Set(tables.flatMap((table) => [...(table instanceof Set ? table : Object.keys(table))].flatMap((seq) => seq.split(" "))));
const TYPE_WORDS = words(USE, SIZE);
const ROW_WORDS = words(ROWS, USE, SIZE);
const CATEGORY_WORDS = words(CATEGORY);
const QUALITY_WORDS = words(QUALITY, RIDER);

/** The keys of a list of read words in order, or null where one has no key; figures are passed over. */
function keysOf(read) {
  const kept = read.filter((w) => !("figure" in w));
  return kept.length && kept.every((w) => w.key) ? kept.map((w) => w.key).join(" ") : null;
}

/**
 * The rows the press found, in page order, each `{entry, label, tidy, type,
 * icons, cells, page}` as `gridRows` reads them (`page` is the record's `in.page`,
 * the page the row was read from), and `seam: true` on a lone label the press
 * took at a seam between two pages; none where the press found no grid.
 * @param {{records: {entry: string, field: string, value: *, in?: {page: number|null}}[], reason: string|null}} press `pressGrid`'s result
 * @returns {{entry: string, label: string, tidy: string, type: string, icons: string, cells: Record<string,string>, page: number|null, seam?: true}[]}
 */
export function rowsOf(press) {
  if (press?.reason) return [];
  const rows = new Map();
  for (const { entry, field, value, in: from } of press?.records ?? []) {
    if (!rows.has(entry)) rows.set(entry, { entry, label: "", tidy: "", type: "", icons: "", cells: {}, page: from?.page ?? null });
    const row = rows.get(entry);
    if (field.startsWith(CELL)) row.cells[field.slice(CELL.length)] = value;
    else row[field] = value;
  }
  return [...rows.values()];
}

/**
 * The Special cell's parts, each `{key, word}`: the system's special property
 * a part names, or null for a part that is not one word of `QUALITY`, and the
 * part as printed. A cleave part may go on with its limit, a figure, and a
 * rider after a plus whose words open with the Strength attribute; it then
 * carries `cleave: {numeric?, addStrMod}`. A dash is no part.
 */
export function qualitiesOf(special) {
  return String(special ?? "")
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter((part) => part && part !== "-" && part !== "—")
    .map((part) => {
      const read = keyedWords(part, QUALITY_WORDS);
      const key = read[0]?.key ? QUALITY[read[0].key] ?? null : null;
      if (key !== "cleave") return { key: read.length === 1 ? key : null, word: part };
      const plus = part.indexOf("+");
      const before = read.slice(1).filter((w) => plus === -1 || w.to <= plus);
      const after = plus === -1 ? [] : read.filter((w) => w.from > plus);
      const limit = before.length === 1 && "figure" in before[0] ? before[0].figure : null;
      const rider = after.length > 0 && RIDER[after[0].key] === "str" && after.every((w) => RIDER[w.key]);
      if (before.length > (limit === null ? 0 : 1) || (plus !== -1 && !rider)) return { key: null, word: part };
      return { key, word: part, cleave: { ...(limit !== null ? { numeric: limit } : {}), addStrMod: rider } };
    });
}

/**
 * The weapon rows of the folded rows, in page order. A DATA row carries a die,
 * a digit in its cost cell, or a use word in its label or type band (the
 * centered type column straddles into the name band of a short-named weapon);
 * any other labelled row is a sub-header and becomes the `block` of every data
 * row after it, except the section title (`recipe.titleKey`), which clears it.
 * A data row is named by its label's words before its first type word; one whose
 * words name no row of `ROWS` is left out and noted, and a row is read once. Its size
 * is a size word standing straight before the melee word, its `category` what
 * its sub-header's words name, and its `qualities` its Special cell's parts.
 * @param {object} recipe carries `titleKey`, the `printKey` of the section title
 * @returns {{name: string, label: string, page: number|null, melee: boolean, missile: boolean, ammunition: boolean, size: string|null, types: string[], cells: object, block: string|null, category: string|null, qualities: object[]}[]}
 */
export function weaponRows(raw, recipe) {
  const out = [];
  const given = new Set();
  let block = null;
  for (const r of raw ?? []) {
    const cells = r.cells ?? {};
    const label = keyedWords(r.tidy, ROW_WORDS);
    const all = [...label, ...keyedWords(r.type, ROW_WORDS)].filter((w) => !("figure" in w));
    const uses = new Set(all.map((w) => USE[w.key]).filter(Boolean));
    const hasDie = /\dd\d/i.test(String(cells.damage ?? ""));
    const hasPrice = /\d/.test(cells.cost ?? "");
    if (!hasDie && !hasPrice && !uses.size) {
      block = printKey(r.label) === recipe.titleKey ? null : r.label;
      continue;
    }
    const end = label.findIndex((w) => TYPE_WORDS.has(w.key));
    const name = label.slice(0, end === -1 ? label.length : end).filter((w) => !("figure" in w));
    const key = keysOf(name);
    if (!ROWS.has(key)) {
      noteBlank(r.entry, `p.${r.page}: its label names no weapon row, so it is left out`);
      continue;
    }
    if (given.has(key)) continue;
    given.add(key);
    const at = all.findIndex((w, i) => SIZE[w.key] && USE[all[i + 1]?.key] === "melee");
    const category = block ? CATEGORY[keysOf(keyedWords(block, CATEGORY_WORDS))] ?? null : null;
    out.push({
      name: printedRowName(r.tidy, name),
      label: r.label,
      page: r.page ?? null,
      melee: uses.has("melee"),
      missile: uses.has("missile"),
      ammunition: uses.has("ammunition"),
      size: at === -1 ? null : SIZE[all[at].key],
      types: glyphTypes(r.icons),
      cells,
      block,
      category,
      qualities: qualitiesOf(cells.special),
    });
  }
  return out;
}
