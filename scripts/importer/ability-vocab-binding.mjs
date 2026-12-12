/**
 * Selection vocabularies: the raw RR ch. 3 example lists → the
 * `acks.selectionVocab` document `lib/vocab.mjs` reads for the four open
 * proficiency families (Art/Craft, Labor, Performance, Profession).
 *
 * The extractions (`books/rr/table-extractions-abilities.mjs`, document
 * `abilityVocab`) cut each passage's list into an array of items, splitting
 * on the page's own commas, "and" and "or". This binding turns an item into a
 * pick: the label is the item with its case set to title case and nothing
 * else changed, and the key is the label's slug. No alias is written, since
 * no passage prints a second form. An item that is not a clean label is
 * dropped and reported, never repaired. Nothing here names a pick: the words
 * arrive from the Judge's own book.
 */
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, PRIORITY } from "../lib/tables.mjs";
import { SELECTION_VOCAB_DOC, slug } from "../lib/vocab.mjs";
import { assembledDoc } from "./produces.mjs";

/** The raw document the extractions read the lists into. */
export const ABILITY_VOCAB_DOC_ID = "abilityVocab";

/**
 * The raw values each family's table holds, in reading order. A family is the
 * ability slug `lib/vocab.mjs` keys its open vocabularies by, and also the
 * raw table's key; Art/Craft's passage prints two lists, so it holds two.
 */
export const FAMILY_LISTS = Object.freeze({
  artcraft: Object.freeze(["fineArt", "guildCraft"]),
  labor: Object.freeze(["list"]),
  performance: Object.freeze(["list"]),
  profession: Object.freeze(["list"]),
});

/** The engine tables this binding assembles, each with the raw table it is read from. */
export const PRODUCES = Object.freeze({
  [SELECTION_VOCAB_DOC]: Object.freeze(Object.fromEntries(Object.keys(FAMILY_LISTS).map((family) => [family, family]))),
});

/** The most words one pick's label may have; a longer item is a clause, not a name. */
export const MAX_LABEL_WORDS = 4;

/**
 * A pick's label out of one list item: its words with the spacing folded and
 * each word's first letter capitalised, or null when the item is not a name.
 * Pure. Nothing is added, removed or respelled.
 */
export function pickLabel(item) {
  if (typeof item !== "string") return null;
  const words = item.trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.length > MAX_LABEL_WORDS) return null;
  if (words.some((w) => /\d/.test(w))) return null;
  const label = words.map((w) => w.replace(/^(\P{L}*)(\p{L})/u, (_, lead, first) => lead + first.toUpperCase())).join(" ");
  return slug(label) ? label : null;
}

/**
 * One family's entries from its raw items: `{key: {label}}`, keyed by the
 * label's slug, with the items dropped and the reason each was.
 *
 * @param {Array<unknown>} items every item the family's lists hold, in order
 * @returns {{entries: Record<string, {label: string}>, dropped: Array<{item: unknown, reason: string}>}}
 */
export function assembleFamily(items = []) {
  const entries = {};
  const dropped = [];
  for (const item of items) {
    const label = pickLabel(item);
    if (!label) {
      dropped.push({ item, reason: "not a label" });
      continue;
    }
    const key = slug(label);
    if (entries[key]) {
      dropped.push({ item, reason: "duplicate" });
      continue;
    }
    entries[key] = { label };
  }
  return { entries, dropped };
}

/**
 * The `acks.selectionVocab` tables from the raw ones: one per family that read
 * at least one entry, so a family whose list did not read stays free text and
 * costs nothing beside it. Pure; the committed tests feed it invented lists.
 *
 * @param {Record<string, Record<string, unknown>>} raw the raw document's tables, by family
 * @returns {{tables: Record<string, Record<string, {label: string}>>, dropped: Array<{family: string, item: unknown, reason: string}>}}
 */
export function assembleSelectionVocab(raw = {}) {
  const tables = {};
  const dropped = [];
  for (const [family, valueKeys] of Object.entries(FAMILY_LISTS)) {
    const items = valueKeys.flatMap((key) => (Array.isArray(raw[family]?.[key]) ? raw[family][key] : []));
    const { entries, dropped: lost } = assembleFamily(items);
    if (Object.keys(entries).length) tables[family] = entries;
    for (const d of lost) dropped.push({ family, ...d });
  }
  return { tables, dropped };
}

/** Assemble and register, or report nothing assembled. */
export async function applyAbilityVocabImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(ABILITY_VOCAB_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [], dropped: [] };
  const { tables, dropped } = assembleSelectionVocab(doc.tables ?? {});
  if (dropped.length) console.debug(`${MODULE_ID} | selection vocabulary: ${dropped.length} item(s) read from the book were not entries and were left out`, dropped);
  const keys = Object.keys(tables);
  if (!keys.length) return { assembled: [], dropped };
  // The raw tables stay in their own document; only the vocabularies' pages are cited here.
  const vocab = assembledDoc({ ...doc, id: SELECTION_VOCAB_DOC, tables: {} }, tables, PRODUCES[SELECTION_VOCAB_DOC]);
  vocab.cites = Object.fromEntries(keys.filter((k) => vocab.cites?.[k]).map((k) => [k, vocab.cites[k]]));
  await svc.importDoc(vocab, { priority: PRIORITY.WORLD, source: MODULE_ID });
  return { assembled: keys, dropped };
}
