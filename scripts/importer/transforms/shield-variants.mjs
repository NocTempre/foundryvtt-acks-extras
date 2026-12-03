/**
 * The shield variants table (JJ p. 408): the per-form profiles
 * `scripts/equipment/overlays/shield-variants.mjs` reads.
 *
 * A transform over the staging record the `equipment` extraction keeps
 * (`shieldVariantsRaw`: per form key, the text of each carry position's cell
 * and of the Defend column). It reads no source. Each cell is typed against
 * the closed set of phrases the grid is made of: an armour class figure, an
 * encumbrance in stone or in items, whether Fighting Style Specialization
 * applies, a barred position and a yes or no. A cell or a part that does not
 * read leaves its field out; nothing is defaulted, and a form whose row was
 * not read is left out whole.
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

/** The document the table joins; the one the `weaponSwitch` extraction fills. */
export const SHIELD_VARIANTS_DOC_ID = "equipment";

/** The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`). */
export const PRODUCES = Object.freeze({
  [SHIELD_VARIANTS_DOC_ID]: { shieldVariants: "shieldVariantsRaw" },
});

// Each pattern types one phrase of a cell over text the registry already
// holds. Small-capital welds leave no spaces, so every gap is \s*.
const CELL = Object.freeze({
  // ratchet-ok: types the stored cell text of the shield grid; reads no page and holds no figure
  ac: /([+-]\s*\d+)\s*ac\b/i,
  // ratchet-ok: types the stored cell text of the shield grid; reads no page and holds no figure
  enc: /(\d+)\s*(st|item)\s*enc/i,
  // ratchet-ok: types the stored cell text of the shield grid; reads no page and holds no figure
  barred: /not\s*permitted/i,
  // ratchet-ok: types the stored cell text of the shield grid; reads no page and holds no figure
  noSpec: /cannot\s*use/i,
  // ratchet-ok: types the stored cell text of the shield grid; reads no page and holds no figure
  spec: /can\s*use/i,
  // ratchet-ok: types the stored cell text of the shield grid; reads no page and holds no figure
  yes: /^\s*yes\b/i,
  // ratchet-ok: types the stored cell text of the shield grid; reads no page and holds no figure
  no: /^\s*no\b/i,
});

/**
 * One carry position's cell text as typed parts: `ac` (integer or null), `enc`
 * (a count or null), `unit` ("stone", "item" or null), `spec` (true, false or
 * null) and `barred`. A cell that is not text reads as nothing.
 */
export function readCell(text) {
  const s = typeof text === "string" ? text.replace(/[−–—]/g, "-") : "";
  const ac = CELL.ac.exec(s);
  const enc = CELL.enc.exec(s);
  return {
    ac: ac ? parseInt(ac[1].replace(/\s+/g, ""), 10) : null,
    enc: enc ? Number(enc[1]) : null,
    unit: enc ? (enc[2].toLowerCase() === "item" ? "item" : "stone") : null,
    spec: CELL.noSpec.test(s) ? false : CELL.spec.test(s) ? true : null,
    barred: CELL.barred.test(s),
  };
}

/** The Defend column's answer: true, false, or null where it says neither. */
export function readDefend(text) {
  const s = typeof text === "string" ? text : "";
  return CELL.yes.test(s) ? true : CELL.no.test(s) ? false : null;
}

/** One form's profile from its row of cell text; only the parts that read are present. Pure. */
export function readProfile(row = {}) {
  const hand = readCell(row.dismounted);
  const mounted = readCell(row.mounted);
  const back = readCell(row.back);
  const front = readCell(row.front);
  const defend = readDefend(row.defend);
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
    const profile = readProfile(row);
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
