/**
 * The selection-vocabulary import: the raw example lists an extraction cuts out of
 * a proficiency's passage, and the `acks.selectionVocab` document
 * `ability-vocab-binding.mjs` registers from them for `lib/vocab.mjs`.
 *
 * Every word and sentence here is INVENTED, shaped like a passage without being
 * any page's; no entry is read off a book. The split runs through the real
 * `nounList` take, on invented sentences with invented anchors, so the rules
 * under test (commas, "and", "or", the cut) are the importer's own.
 */
import assert from "node:assert";
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import * as services from "../../scripts/lib/services.mjs";
import { PRIORITY, getDoc, registerTable, resetTables } from "../../scripts/lib/tables.mjs";
import { SELECTION_VOCAB_DOC, selectionVocabFor, selectionOptions } from "../../scripts/lib/vocab.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { SIMPLE_BINDINGS } from "../../scripts/importer/tables-phases.mjs";
import {
  ABILITY_VOCAB_DOC_ID, FAMILY_LISTS, MAX_LABEL_WORDS, PRODUCES, applyAbilityVocabImport,
  assembleFamily, assembleSelectionVocab, pickLabel,
} from "../../scripts/importer/ability-vocab-binding.mjs";

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};
const eq = (label, got, want) => {
  assert.deepStrictEqual(got, want, label);
  pass++;
};

/** One line per item, stacked down a single column, read through the real extractor. */
const page = (lines) => lines.map((str, i) => ({ x: 100, y: 100 + i * 12, str }));
const read = (lines, values) => extractTable(page(lines), { shape: "proseValues", column: { xMin: 20, xMax: 600 }, values });

/* ------------------------------ the split ------------------------------ */

const split = read(
  [
    "A weaver may follow a trade such as basketry, glassblowing, rope-making, or tanning. Each takes years.",
    "A potter works (e.g., slipware and raku) and a mason (e.g. nails, bells or hinges) besides.",
    "A bard can recite epics, play the lute, or juggle in a crowded hall.",
  ],
  [
    { key: "commaOr", find: "trade such as", take: "nounList", until: "\\.", span: 120 },
    { key: "bracketAnd", findRe: "potter works \\(\\s*e\\.g\\.?,?", take: "nounList", until: "\\)", span: 80 },
    { key: "bracketOr", findRe: "mason \\(\\s*e\\.g\\.?,?", take: "nounList", until: "\\)", span: 80 },
    { key: "actions", find: "a bard can", take: "nounList", until: "\\s+in\\s+a\\s+crowded", span: 120 },
  ],
);
eq("a list splits on its commas and a closing 'or', hyphens kept", split.commaOr, ["basketry", "glassblowing", "rope-making", "tanning"]);
eq("'and' splits a two-item list", split.bracketAnd, ["slipware", "raku"]);
eq("'or' splits the last of three, a '(e.g.' lead-in left out", split.bracketOr, ["nails", "bells", "hinges"]);
eq("a clause-like item stays whole, a leading article dropped", split.actions, ["recite epics", "play the lute", "juggle"]);

/* ------------------------------ one label ------------------------------ */

eq("a label is its words' case set to title case", pickLabel("glassblowing"), "Glassblowing");
eq("each word of a phrase is capitalised", pickLabel("play the lute"), "Play The Lute");
eq("spacing folds, a hyphen stays", pickLabel("  rope-making   "), "Rope-making");
eq("an empty item is no label", pickLabel("   "), null);
eq("a non-text item is no label", pickLabel(7), null);
eq("an item with a figure is no label", pickLabel("2 bells"), null);
eq("an item of punctuation alone is no label", pickLabel("..."), null);
eq("a long item is a clause, not a label", pickLabel(new Array(MAX_LABEL_WORDS + 1).fill("word").join(" ")), null);
eq("the word cap is inclusive", pickLabel(new Array(MAX_LABEL_WORDS).fill("word").join(" ")), new Array(MAX_LABEL_WORDS).fill("Word").join(" "));

/* ------------------------------ one family ------------------------------ */

const family = assembleFamily(["basketry", "glassblowing", "Basketry", "", "fills 3 barrels", "tanning"]);
eq("entries are keyed by the label's slug and carry the label alone", family.entries, {
  basketry: { label: "Basketry" },
  glassblowing: { label: "Glassblowing" },
  tanning: { label: "Tanning" },
});
check("no entry carries an alias", Object.values(family.entries).every((e) => !("aliases" in e)));
eq("a repeat and two non-entries are dropped, each with its reason", family.dropped.map((d) => d.reason), ["duplicate", "not a label", "not a label"]);
eq("the dropped items are reported as read", family.dropped.map((d) => d.item), ["Basketry", "", "fills 3 barrels"]);
eq("nothing in, nothing out", assembleFamily(), { entries: {}, dropped: [] });

/* ------------------------------ the document ------------------------------ */

const raw = {
  artcraft: { fineArt: ["frescoes", "inlay"], guildCraft: ["basketry", "glassblowing"] },
  labor: { list: ["hauling", "ditch digging"] },
  performance: { list: ["juggle", "tell tales"] },
  profession: { list: ["scrivener", "factor"] },
};
const all = assembleSelectionVocab(raw);
eq("every family assembles under its own slug", Object.keys(all.tables), ["artcraft", "labor", "performance", "profession"]);
eq("Art/Craft joins its two lists, the art's first", Object.keys(all.tables.artcraft), ["frescoes", "inlay", "basketry", "glassblowing"]);
eq("a two-word entry's key folds its spacing", all.tables.labor.ditchdigging, { label: "Ditch Digging" });
eq("nothing is dropped from clean lists", all.dropped, []);

for (const [only, expected] of [["artcraft", 4], ["labor", 2], ["performance", 2], ["profession", 2]]) {
  const alone = assembleSelectionVocab({ [only]: raw[only] });
  eq(`${only} assembles alone`, Object.keys(alone.tables), [only]);
  eq(`${only} alone holds every entry of its lists`, Object.keys(alone.tables[only]).length, expected);
}
eq("a family whose list did not read is left out, its neighbours stand", Object.keys(assembleSelectionVocab({ ...raw, labor: {}, performance: { list: [] } }).tables), ["artcraft", "profession"]);
eq("a family whose items were all dropped is left out and reported", assembleSelectionVocab({ labor: { list: ["", "9"] } }), {
  tables: {},
  dropped: [{ family: "labor", item: "", reason: "not a label" }, { family: "labor", item: "9", reason: "not a label" }],
});
eq("an Art/Craft passage that read one list alone still assembles", Object.keys(assembleSelectionVocab({ artcraft: { guildCraft: ["basketry"] } }).tables.artcraft), ["basketry"]);
eq("a value that is not a list reads as none", assembleSelectionVocab({ labor: { list: "hauling" } }).tables, {});
eq("no raw tables, nothing assembled", assembleSelectionVocab(), { tables: {}, dropped: [] });

/* ------------------------------ wiring ------------------------------ */

const extraction = TABLE_EXTRACTIONS[ABILITY_VOCAB_DOC_ID];
check("the extractions read the raw document the binding answers for", Boolean(extraction?.tables));
eq("the document carries one raw table per family", Object.keys(extraction.tables), Object.keys(FAMILY_LISTS));
for (const [family, keys] of Object.entries(FAMILY_LISTS)) {
  const table = extraction.tables[family];
  eq(`${family}: the extraction's values are the lists the binding reads`, table.values.map((v) => v.key), [...keys]);
  check(`${family}: every list is a nounList read`, table.values.every((v) => v.take === "nounList" && Boolean(v.until)));
  check(`${family}: the extraction names its book and page`, table.book === "rr" && Number.isInteger(table.printedPage));
}
eq("the produced document is the one lib/vocab.mjs reads", Object.keys(PRODUCES), [SELECTION_VOCAB_DOC]);
eq("each family is produced from the raw table of its own name", PRODUCES[SELECTION_VOCAB_DOC], { artcraft: "artcraft", labor: "labor", performance: "performance", profession: "profession" });
check("the read of the raw document runs the binding", SIMPLE_BINDINGS.some((b) => b.id === ABILITY_VOCAB_DOC_ID && b.apply === applyAbilityVocabImport));

/* ------------------------------ the apply ------------------------------ */

services.resetServices();
resetTables();
check("no import service, nothing assembled", (await applyAbilityVocabImport()).assembled.length === 0);

const written = [];
services.register("ruledata-import", {
  async importDoc(doc, opts) {
    written.push({ doc, opts });
    registerTable(doc, { priority: opts.priority });
  },
});
check("no raw document, nothing assembled", (await applyAbilityVocabImport()).assembled.length === 0);

registerTable(
  { id: ABILITY_VOCAB_DOC_ID, cites: { artcraft: "RR p.7", labor: "RR p.8" }, tables: { ...raw, labor: { list: ["hauling", "", "ditch digging"] } } },
  { priority: PRIORITY.WORLD },
);
const done = await applyAbilityVocabImport();
eq("every family is reported assembled", done.assembled, ["artcraft", "labor", "performance", "profession"]);
eq("the item that was no entry is reported", done.dropped, [{ family: "labor", item: "", reason: "not a label" }]);
eq("one document is written, at the world layer", [written.length, written[0].doc.id, written[0].opts.priority], [1, SELECTION_VOCAB_DOC, PRIORITY.WORLD]);
eq("the raw tables stay in their own document", Object.keys(written[0].doc.tables), ["artcraft", "labor", "performance", "profession"]);
eq("a family cites the page its raw table cites, and no family cites a page nothing read", written[0].doc.cites, { artcraft: "RR p.7", labor: "RR p.8" });
eq("the registry holds the vocabulary", getDoc(SELECTION_VOCAB_DOC).tables.profession, { scrivener: { label: "Scrivener" }, factor: { label: "Factor" } });

/* ---------------- the open families read what was imported ---------------- */

const trade = (name) => selectionOptions(selectionVocabFor({ name }, "proficiency")).map(([key, def]) => [key, def.label]);
eq("Profession's picks are the imported entries", trade("Profession"), [["scrivener", "Scrivener"], ["factor", "Factor"]]);
eq("a pick written into the name still resolves", trade("Profession (Scrivener)"), [["scrivener", "Scrivener"], ["factor", "Factor"]]);
eq("Art/Craft's picks run art then craft", trade("Art/Craft").map(([key]) => key), ["frescoes", "inlay", "basketry", "glassblowing"]);
eq("an ability outside the four has none", selectionVocabFor({ name: "Uninvented Craft" }, "proficiency"), null);

services.resetServices();
resetTables();
eq("with nothing imported an open family offers no boxes", trade("Profession"), []);

console.log(`test-ability-vocab-binding: ${pass} checks passed`);
