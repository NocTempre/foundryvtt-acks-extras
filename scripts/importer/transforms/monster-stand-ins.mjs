/**
 * Monster-grid stand-ins: what a label on an encounter grid is, where it names
 * no monster row of its own. A transform over staging records only (the notes
 * paragraph each grid's page prints, the grids the encounters binding
 * assembled): it reads no source. It registers the engine table
 * `monsterStandIns` of the `encounters` document, per terrain table the
 * creature a label stands in for (`as`, the printed noun phrase) and the die a
 * label rolls for its type (`die`), keyed by the label's folded letters, so
 * the draw resolves the label through the notes the page itself prints and a
 * Judge's rename of a result drops the stand-in with it.
 *
 * The notes' sentences have two shapes, each naming labels and one base: "the
 * X has the characteristics of the Y", and "the X swarms are types of Y". A
 * label belongs to a sentence when its folded name-forms (`qualifierKeys`)
 * meet the folded subject's, so a label written "Head, qualifier" meets a
 * subject that names only the qualifier. A label its own page's notes do not
 * mention takes the base the other pages agree on, and none where they differ.
 */
import { MODULE_ID } from "../constants.mjs";
import * as services from "../../lib/services.mjs";
import { creatureKeys, qualifierKeys, slug } from "../../lib/vocab.mjs";
import { getLayer, PRIORITY } from "../../lib/tables.mjs";
import { assembledDoc } from "../produces.mjs";
import { ENCOUNTERS_DOC_ID, MONSTER_RAW_KEYS } from "../encounters-binding.mjs";

/** The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`). */
export const PRODUCES = Object.freeze({
  [ENCOUNTERS_DOC_ID]: { monsterStandIns: "monsterNotesProse" },
});

// ratchet-ok: reads a staged record's sentence shape, never a source
const SENTENCE = /^the (.+?) (?:both |all )?(?:has|have|is|are) (?:both |all )?(?:the characteristics of|an? types? of|types of) (?:the |an? )?([a-z' -]+?)(?:,| but\b|\.|$)/;

// ratchet-ok: reads a staged record's sentence shape, never a source
const TYPE_ROLL = /\broll\s+(?:an?\s+|1)?d(\d+)\s+for\s+type\b/i;

// ratchet-ok: splits a staged record's subject list on its separators
const SUBJECT_SEPARATOR = /\s*,\s*(?:and\s+)?|\s+and\s+/;

// ratchet-ok: strips the article of a staged record's noun phrase
const ARTICLE = /^(?:the|an?)\s+/;

// ratchet-ok: makes a staged record's plural base singular
const PLURAL_SWARM = /swarms$/;

/**
 * The statements in one grid's notes paragraph, as `[{subjects, base}]`:
 * `subjects` the labels one sentence names (each a noun phrase) and `base` the
 * noun phrase they stand in for or belong to. A sentence of another shape, and
 * a parenthetical, are skipped.
 *
 * @param {string} notes the paragraph as the page prints it, bullets included
 * @returns {Array<{subjects: string[], base: string}>}
 */
export function parseStandInNotes(notes) {
  const out = [];
  const text = String(notes ?? "").toLowerCase().replace(/\([^)]*\)/g, " ");
  for (const bullet of text.split("•")) {
    for (const sentence of bullet.split(/(?<=\.)\s+/)) {
      const m = SENTENCE.exec(sentence.trim());
      if (!m) continue;
      const base = m[2].replace(/\s+/g, " ").trim().replace(PLURAL_SWARM, "swarm");
      const subjects = m[1]
        .split(SUBJECT_SEPARATOR)
        .map((s) => s.replace(ARTICLE, "").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      if (base && subjects.length) out.push({ subjects, base });
    }
  }
  return out;
}

/** The die a label's own words say its type is rolled on, or null. */
export const typeDieOf = (label) => {
  const die = Number(TYPE_ROLL.exec(String(label ?? ""))?.[1]);
  return Number.isInteger(die) && die >= 2 ? die : null;
};

/** The labels a terrain's grid prints, each once. */
const labelsOf = (grid) => new Set(Object.values(grid ?? {}).flat().map((b) => b?.name).filter(Boolean));

/**
 * The stand-ins of every terrain table the grids hold:
 * `{ monsterStandIns: { [tableKey]: { [slug(label)]: { as?, die?, elsewhere? } } } }`,
 * or `{}` where none. Pure.
 *
 * @param {object} raw the document's tables: the raw notes by grid key (`monsterNotesProse`, each `{notes}`) and the assembled `monsters.<key>` grids
 */
export function assembleStandIns(raw = {}) {
  const out = {};
  for (const [rawKey, tableKey] of Object.entries(MONSTER_RAW_KEYS)) {
    const grid = raw[`monsters.${tableKey}`];
    if (!grid) continue;
    const statements = parseStandInNotes(raw.monsterNotesProse?.[rawKey]?.notes).map((s) => ({
      base: s.base,
      keys: new Set(s.subjects.flatMap((x) => [...creatureKeys(x)])),
    }));
    const stands = {};
    for (const label of labelsOf(grid)) {
      const mine = qualifierKeys(label);
      const hit = statements.find((s) => [...mine].some((k) => s.keys.has(k)));
      const die = typeDieOf(label);
      if (hit || die) stands[slug(label)] = { ...(hit ? { as: hit.base } : {}), ...(die ? { die } : {}) };
    }
    if (Object.keys(stands).length) out[tableKey] = stands;
  }
  for (const tableKey of Object.values(MONSTER_RAW_KEYS)) {
    for (const label of labelsOf(raw[`monsters.${tableKey}`])) {
      const id = slug(label);
      if (out[tableKey]?.[id]?.as || typeDieOf(label)) continue;
      const bases = new Set(Object.values(out).map((t) => t[id]).filter((e) => e?.as && !e.elsewhere).map((e) => e.as));
      if (bases.size === 1) (out[tableKey] ??= {})[id] = { as: [...bases][0], elsewhere: true };
    }
  }
  return Object.keys(out).length ? { monsterStandIns: out } : {};
}

/** Assemble and register, or report nothing assembled. */
export async function applyMonsterStandInsImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(ENCOUNTERS_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const engine = assembleStandIns(doc.tables ?? {});
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(
    assembledDoc(doc, engine, PRODUCES[ENCOUNTERS_DOC_ID]),
    { priority: PRIORITY.WORLD, source: MODULE_ID },
  );
  return { assembled: Object.keys(engine) };
}
