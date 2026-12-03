/**
 * The shield variants table (JJ p. 408): the per-form profiles
 * `scripts/equipment/overlays/shield-variants.mjs` reads.
 *
 * A transform over the staging record the `equipment` extraction keeps
 * (`shieldVariantsRaw`: per form key, the text of each carry position's cell
 * and of the Defend column). It reads no source and names no printed word.
 * `CELLS` holds, for each form and cell, the `hash36` of the cell text as
 * stored and the word positions (words split on white space) of the parts it
 * prints: an armour class figure, an encumbrance figure with its unit words,
 * whether Fighting Style Specialization applies, a barred position and a yes
 * or no. A figure is read from its word with a pattern that holds no letters;
 * the other parts are read by the `printKey` of the words at their range
 * through `TERMS`. A cell whose text no longer matches its hash leaves its
 * fields out and its form is warned once; a part that does not read leaves its
 * field out. Nothing is defaulted, and a form whose row was not read is left
 * out whole.
 *
 * The profile fields and where each comes from:
 *   handAC, enc, encItem, spec   the dismounted cell's AC, stone or item
 *                                encumbrance, and Specialization line
 *   specOnly                     the dismounted cell prints Specialization
 *                                and no AC of its own: the form's AC is the
 *                                one Specialization grants
 *   mountEnc                     the mounted cell's stone encumbrance
 *   noMount, noBack              the mounted or back cell bars the position
 *                                (a cell that only has no effect does not)
 *   frontAC, frontEnc            the front cell's AC and stone encumbrance
 *   defend                       the Defend column's answer, for the hand and
 *                                the front positions
 * The mount-sharing words and the barred front position have no reader and
 * stay in the raw table.
 */
import { MODULE_ID } from "../constants.mjs";
import * as services from "../../lib/services.mjs";
import { getLayer, PRIORITY } from "../../lib/tables.mjs";
import { assembledDoc } from "../produces.mjs";
import { hash36, printKey } from "../printed-name.mjs";

/** The document the table joins; the one the `weaponSwitch` extraction fills. */
export const SHIELD_VARIANTS_DOC_ID = "equipment";

/** The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`). */
export const PRODUCES = Object.freeze({
  [SHIELD_VARIANTS_DOC_ID]: { shieldVariants: "shieldVariantsRaw" },
});

/**
 * What a phrase of a cell is, by the `printKey` of its words: a unit of
 * encumbrance (`unit`: "stone" or "item"), a barred position (`barred`), whether
 * Specialization applies (`spec`) or a Defend answer (`answer`). Each key is a
 * hash and each comment the module's own neutral word for the phrase.
 */
export const TERMS = Object.freeze({
  "a0os6u": { unit: "stone" }, // stone encumbrance
  "2ckjdu": { unit: "item" }, // item encumbrance
  "4ygsql": { spec: true }, // Specialization applies
  "fy5jvk": { spec: false }, // Specialization does not apply
  "12r4c0e": { barred: true }, // position barred
  "ltbyq8": { answer: true }, // yes
  "r90oai": { answer: false }, // no
});

/**
 * The positions of what each stored cell prints, by form key then cell
 * (`dismounted`, `mounted`, `back`, `front`, `defend`). A cell is `{hash}`, the
 * `hash36` of its text as stored, with the word positions it holds: `ac`, the
 * word of the armour class figure; `enc`, `[figure word, from, to)` of an
 * encumbrance, the range being its unit phrase; `spec` and `barred`, `[from,
 * to)` of the phrase; `answer`, `[from, to)` of a Defend answer. A part the cell
 * does not print has no position.
 */
const CELLS = Object.freeze({
  auxiliary: {
    dismounted: { hash: "1cr6tvu", ac: 0, enc: [4, 5, 7], spec: [9, 12] },
    mounted: { hash: "d8j3nm", ac: 0, enc: [6, 7, 9], spec: [11, 14] },
    back: { hash: "1g2cndf", ac: 0, enc: [5, 6, 8], spec: [10, 13] },
    front: { hash: "s1i696", barred: [0, 2] },
    defend: { hash: "r90oai", answer: [0, 1] },
  },
  buckler: {
    dismounted: { hash: "q2h1hx", enc: [0, 1, 3], spec: [5, 8] },
    mounted: { hash: "q2h1hx", enc: [0, 1, 3], spec: [5, 8] },
    back: { hash: "170qsoz" },
    front: { hash: "170qsoz" },
    defend: { hash: "r90oai", answer: [0, 1] },
  },
  crescent: {
    dismounted: { hash: "1cr6tvu", ac: 0, enc: [4, 5, 7], spec: [9, 12] },
    mounted: { hash: "1cr6tvu", ac: 0, enc: [4, 5, 7], spec: [9, 12] },
    back: { hash: "1g2cndf", ac: 0, enc: [5, 6, 8], spec: [10, 13] },
    front: { hash: "t42b40", ac: 0, enc: [4, 5, 7], spec: [9, 12] },
    defend: { hash: "r90oai", answer: [0, 1] },
  },
  heater: {
    dismounted: { hash: "1cr6tvu", ac: 0, enc: [4, 5, 7], spec: [9, 12] },
    mounted: { hash: "d8j3nm", ac: 0, enc: [6, 7, 9], spec: [11, 14] },
    back: { hash: "1g2cndf", ac: 0, enc: [5, 6, 8], spec: [10, 13] },
    front: { hash: "s1i696", barred: [0, 2] },
    defend: { hash: "r90oai", answer: [0, 1] },
  },
  kite: {
    dismounted: { hash: "16mtnrt", ac: 0, enc: [4, 5, 7], spec: [9, 12] },
    mounted: { hash: "101piaa", ac: 0, enc: [6, 7, 9], spec: [13, 16] },
    back: { hash: "s1i696", barred: [0, 2] },
    front: { hash: "s1i696", barred: [0, 2] },
    defend: { hash: "r90oai", answer: [0, 1] },
  },
  phalanx: {
    dismounted: { hash: "1cr6tvu", ac: 0, enc: [4, 5, 7], spec: [9, 12] },
    mounted: { hash: "s1i696", barred: [0, 2] },
    back: { hash: "s1i696", barred: [0, 2] },
    front: { hash: "s1i696", barred: [0, 2] },
    defend: { hash: "1dudzcg", answer: [0, 1] },
  },
});

/** The forms already warned about, so a row read under every assemble warns once. */
const warned = new Set();

/** The term of the words of `w` at `[from, to)`, or null where the range falls outside the cell or the phrase is unknown. */
function termAt(w, range) {
  if (!Array.isArray(range)) return null;
  const [from, to] = range;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > w.length) return null;
  return TERMS[printKey(w.slice(from, to).join(" "))] ?? null;
}

/** The words of a stored cell whose text is the one `at` holds the positions of, or null. */
function wordsOf(text, at) {
  if (typeof text !== "string" || !at || hash36(text) !== at.hash) return null;
  return text.replace(/[−–—]/g, "-").split(/\s+/);
}

/**
 * One carry position's cell text as typed parts, read at `at` (a `CELLS` cell):
 * `ac` (integer or null), `enc` (a count or null), `unit` ("stone", "item" or
 * null), `spec` (true, false or null) and `barred`. A cell that is not text or
 * is not the one `at` describes reads as nothing.
 */
export function readCell(text, at) {
  const w = wordsOf(text, at);
  const empty = { ac: null, enc: null, unit: null, spec: null, barred: false };
  if (!w) return empty;
  const [encAt, from, to] = at.enc ?? [];
  const unit = at.enc ? termAt(w, [from, to])?.unit ?? null : null;
  const count = at.enc ? /^[+-]?(\d+)$/.exec(w[encAt] ?? "") : null;
  const figure = typeof at.ac === "number" ? /^[+-]\d+$/.test(w[at.ac] ?? "") : false;
  return {
    ac: figure ? parseInt(w[at.ac], 10) : null,
    enc: unit && count ? Number(count[1]) : null,
    unit: unit && count ? unit : null,
    spec: at.spec ? termAt(w, at.spec)?.spec ?? null : null,
    barred: at.barred ? termAt(w, at.barred)?.barred === true : false,
  };
}

/** The Defend column's answer, read at `at`: true, false, or null where it says neither or is not the cell `at` describes. */
export function readDefend(text, at) {
  const w = wordsOf(text, at);
  return w && at.answer ? termAt(w, at.answer)?.answer ?? null : null;
}

/**
 * One form's profile from its row of cell text and the positions of its cells
 * (`CELLS[key]`); only the parts that read are present. A cell that no longer
 * matches its hash warns once for the form. Pure apart from that warning.
 */
export function readProfile(row = {}, key = "") {
  const at = CELLS[key] ?? {};
  const cell = (name) => readCell(row[name], at[name]);
  const hand = cell("dismounted");
  const mounted = cell("mounted");
  const back = cell("back");
  const front = cell("front");
  const defend = readDefend(row.defend, at.defend ?? null);
  const stale = ["dismounted", "mounted", "back", "front", "defend"].some((name) => !wordsOf(row[name], at[name]));
  if (stale && !warned.has(key)) {
    warned.add(key);
    console.warn(`${MODULE_ID} | shield form ${key} is not the stored row the shield transform reads: its cells are left out.`);
  }
  const profile = {};
  if (hand.ac != null) profile.handAC = hand.ac;
  if (hand.unit === "stone") profile.enc = hand.enc;
  if (hand.unit === "item") profile.encItem = true;
  if (hand.spec != null) profile.spec = hand.spec;
  if (hand.spec === true && hand.ac == null) profile.specOnly = true;
  if (mounted.unit === "stone") profile.mountEnc = mounted.enc;
  if (mounted.barred) profile.noMount = true;
  if (back.barred) profile.noBack = true;
  if (front.ac != null) profile.frontAC = front.ac;
  if (front.unit === "stone") profile.frontEnc = front.enc;
  if (defend != null) profile.defend = { hand: defend, front: defend };
  return profile;
}

/**
 * The engine table from the raw one: `{shieldVariants: {formKey: profile}}`,
 * empty when no row read. A row the read marked missing, or that read no part,
 * is left out.
 */
export function assembleShieldVariants(raw = {}) {
  const forms = {};
  for (const [key, row] of Object.entries(raw.shieldVariantsRaw ?? {})) {
    if (!row || row.__missing) continue;
    const profile = readProfile(row, key);
    if (Object.keys(profile).length) forms[key] = profile;
  }
  return Object.keys(forms).length ? { shieldVariants: forms } : {};
}

/** Assemble and register, or report nothing assembled. */
export async function applyShieldVariantsImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(SHIELD_VARIANTS_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const engine = assembleShieldVariants(doc.tables ?? {});
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(
    assembledDoc(doc, engine, PRODUCES[SHIELD_VARIANTS_DOC_ID]),
    { priority: PRIORITY.WORLD, source: MODULE_ID },
  );
  return { assembled: Object.keys(engine) };
}
