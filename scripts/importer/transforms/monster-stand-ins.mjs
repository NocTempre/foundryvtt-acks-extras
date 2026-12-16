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
 * The transform names no printed word and matches none: it holds positions.
 * `SENTENCES` holds, by the `printKey` of a notes sentence (its words split on
 * white space), the word ranges `[from, to)` of that sentence that name the
 * labels it speaks of (`subjects`, one range each) and the creature they stand
 * in for or belong to (`base`; `plural` where the page prints it in the
 * plural). `NOTES` holds, for each grid's notes paragraph, the word range each
 * sentence occupies and the `SENTENCES` key of the positions to read there. A
 * sentence that lies outside the paragraph, or any of whose ranges falls
 * outside it, leaves its statement out and is logged once. `DIE_LABELS` holds,
 * by the `printKey` of a label, the word of the label that prints the die its
 * type is rolled on.
 *
 * A label belongs to a statement when its folded name-forms (`qualifierKeys`)
 * meet the folded subject's, so a label written "Head, qualifier" meets a
 * subject that names only the qualifier. A label its own page's notes do not
 * mention takes the base the other pages agree on, and none where they differ.
 */
import { MODULE_ID } from "../constants.mjs";
import * as services from "../../lib/services.mjs";
import { creatureKeys, qualifierKeys, slug } from "../../lib/vocab.mjs";
import { ensure, getLayer, PRIORITY } from "../../lib/tables.mjs";
import { assembledDoc } from "../produces.mjs";
import { ENCOUNTERS_DOC_ID, MONSTER_RAW_KEYS } from "../encounters-binding.mjs";
import { foldLabel, printKey } from "../printed-name.mjs";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [ENCOUNTERS_DOC_ID]: { monsterStandIns: "monsterNotesProse" },
});

/** The notes sentences the transform reads, by the `printKey` of the sentence; each range is relative to the sentence's first word. */
const SENTENCES = {
  "1t0iaga": { subjects: [[1, 4]], base: [9, 11] },
  "1r91ypc": { subjects: [[1, 4]], base: [9, 10] },
  "1ouk1c4": { subjects: [[1, 3]], base: [7, 9] },
  "1fgdd6z": { subjects: [[1, 4]], base: [9, 11] },
  "8jys47": { subjects: [[1, 3]], base: [8, 10] },
  "13fe83t": { subjects: [[1, 3]], base: [8, 10] },
  "5027qj": { subjects: [[1, 3]], base: [7, 9] },
  "iw7kyj": { subjects: [[1, 2]], base: [7, 8] },
  "a7ojuy": { subjects: [[1, 3]], base: [8, 10] },
  "1n3k4cr": { subjects: [[1, 3], [4, 7]], base: [11, 13] },
  "cl1cxp": { subjects: [[1, 4]], base: [9, 11] },
  "1c6tuh5": { subjects: [[1, 3]], base: [8, 10] },
  "1fdvj2t": { subjects: [[1, 2], [2, 3], [4, 6]], base: [10, 12], plural: true },
  "1k0076j": { subjects: [[1, 2]], base: [7, 9] },
  "1l2ji9a": { subjects: [[1, 3]], base: [7, 9] },
  "ifp7ym": { subjects: [[1, 4]], base: [9, 10] },
  "1elh2im": { subjects: [[1, 3], [3, 4], [4, 5], [6, 8]], base: [11, 13] },
  "q4x4tg": { subjects: [[1, 3]], base: [8, 9] },
  "p7j2jy": { subjects: [[1, 2]], base: [7, 9] },
  "1odtjka": { subjects: [[1, 4]], base: [9, 10] },
  "1ik6lqb": { subjects: [[1, 3]], base: [8, 10] },
  "otiuus": { subjects: [[1, 3], [3, 4], [4, 5], [6, 9]], base: [12, 14], plural: true },
  "132e9rl": { subjects: [[1, 3]], base: [8, 10] },
  "1u3080f": { subjects: [[1, 4]], base: [9, 11] },
  "hgz7gw": { subjects: [[1, 3], [5, 7]], base: [13, 15] },
  "1h1qaqb": { subjects: [[1, 2]], base: [7, 8] },
  "hy1vp2": { subjects: [[1, 2], [2, 3], [4, 7]], base: [10, 12], plural: true },
  "wrhu1j": { subjects: [[1, 3]], base: [8, 10] },
  "iaj3s7": { subjects: [[1, 5], [6, 8]], base: [12, 14] },
  "11nq79n": { subjects: [[1, 2]], base: [7, 8] },
  "pkybdf": { subjects: [[1, 2], [2, 3], [4, 6]], base: [10, 12], plural: true },
  "1lm96q6": { subjects: [[1, 3]], base: [8, 10] },
  "1gc1aa8": { subjects: [[1, 3]], base: [8, 10] },
};

/** Where each sentence stands in a grid's notes paragraph, by the grid's raw key: `[from, to, key]`, word positions `[from, to)` and the `SENTENCES` key. */
const NOTES = {
  monstersBarrensRockyRaw: [[7, 18, "1t0iaga"], [19, 29, "1r91ypc"], [30, 39, "1ouk1c4"]],
  monstersBarrensTundraRaw: [[7, 18, "1fgdd6z"], [19, 42, "8jys47"], [42, 63, "13fe83t"], [79, 88, "5027qj"], [89, 97, "iw7kyj"]],
  monstersDesertRaw: [[7, 18, "1t0iaga"], [19, 29, "1r91ypc"], [30, 39, "1ouk1c4"]],
  monstersForestDeciduousRaw: [[7, 17, "a7ojuy"], [18, 31, "1n3k4cr"]],
  monstersForestTaigaRaw: [[7, 17, "a7ojuy"], [18, 29, "cl1cxp"], [30, 40, "1c6tuh5"], [41, 53, "1fdvj2t"]],
  monstersGrasslandFarmRaw: [[7, 16, "1k0076j"], [17, 26, "1l2ji9a"], [27, 37, "ifp7ym"]],
  monstersGrasslandSavannaRaw: [[7, 20, "1elh2im"], [21, 30, "q4x4tg"], [31, 53, "p7j2jy"]],
  monstersGrasslandSteppeRaw: [[7, 17, "1odtjka"]],
  monstersHillsRaw: [[7, 16, "1l2ji9a"], [17, 27, "1ik6lqb"]],
  monstersJungleRaw: [[7, 21, "otiuus"], [22, 32, "132e9rl"]],
  monstersMountainsForestedRaw: [[7, 25, "1u3080f"], [39, 54, "hgz7gw"]],
  monstersMountainsSnowyRaw: [[7, 25, "1u3080f"], [39, 54, "hgz7gw"]],
  monstersRiverLandRaw: [[7, 15, "1h1qaqb"], [16, 25, "5027qj"]],
  monstersRiverDesertJungleRaw: [[7, 19, "hy1vp2"], [20, 30, "wrhu1j"], [41, 63, "p7j2jy"]],
  monstersScrublandSparseRaw: [[7, 21, "iaj3s7"]],
  monstersScrublandDenseRaw: [[7, 21, "iaj3s7"]],
  monstersSwampRaw: [[7, 15, "11nq79n"], [16, 28, "pkybdf"], [29, 39, "1lm96q6"], [40, 50, "1gc1aa8"]],
};

/** The labels that print a die to roll for their type, by the `printKey` of the label: the position of the word holding the die. */
const DIE_LABELS = { uqt7tf: 2, uresle: 2 };

/** The marks a printed phrase is read without at its end. */
const TRAILING = ",;:. ";

/** The notes sentences already logged, so a paragraph read under every import is logged once. */
const warned = new Set();

/** The words of `words` at `[from, to)` joined by a space, lower case and cleared of trailing marks, "" where the range falls outside. */
function span(words, [from, to]) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > words.length) return "";
  let out = words.slice(from, to).join(" ").toLowerCase();
  while (out && TRAILING.includes(out.at(-1))) out = out.slice(0, -1);
  return out;
}

/**
 * The statements in one grid's notes paragraph, as `[{subjects, base}]`:
 * `subjects` the labels one sentence names (each a noun phrase) and `base` the
 * noun phrase they stand in for or belong to. A sentence `NOTES` does not hold
 * is not read, and one whose `base` or any subject range falls outside it is
 * logged once and left out.
 *
 * @param {string} notes the paragraph as the page prints it, bullets included
 * @param {string} rawKey the grid's raw key, the key `NOTES` is held under
 * @returns {Array<{subjects: string[], base: string}>}
 */
export function standInStatements(notes, rawKey) {
  const out = [];
  if (!String(notes ?? "").trim()) return out;
  const words = String(notes).split(/\s+/);
  for (const [i, [from, to, key]] of (NOTES[rawKey] ?? []).entries()) {
    const sentence = to <= words.length ? words.slice(from, to) : [];
    const at = SENTENCES[key];
    let base = at ? span(sentence, at.base) : "";
    if (at?.plural && base.endsWith("s")) base = base.slice(0, -1);
    const subjects = at ? at.subjects.map((range) => span(sentence, range)) : [];
    if (!base || !subjects.every(Boolean)) {
      if (!warned.has(`${rawKey}:${i}`)) {
        warned.add(`${rawKey}:${i}`);
        console.debug(`${MODULE_ID} | monster notes ${rawKey}, sentence ${i + 1}, does not read at the stand-in transform's positions: no stand-in from it.`);
      }
      continue;
    }
    out.push({ subjects, base });
  }
  return out;
}

/** The die a label's own printed word says its type is rolled on, or null. */
export const typeDieOf = (label) => {
  const at = DIE_LABELS[printKey(label)];
  if (at === undefined) return null;
  const die = Number(/^1?d(\d+)$/.exec(foldLabel(String(label).split(/\s+/)[at] ?? ""))?.[1]);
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
    const statements = standInStatements(raw.monsterNotesProse?.[rawKey]?.notes, rawKey).map((s) => ({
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
  await ensure(ENCOUNTERS_DOC_ID);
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
