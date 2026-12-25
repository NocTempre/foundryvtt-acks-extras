/**
 * What the importer reads of a creature's stated defenses and of resistance's
 * two printed figures, and how a monster binding stores a band.
 *
 * Every creature and every sentence below is INVENTED, and every figure in a
 * fixture differs from the one a page prints: what this pins is the reading (a
 * word read only where the entry states it, one that is not there left out and
 * named) and that the resistance extraction's anchors find a clause by its
 * words and take the figure after it. The extraction against the real page is
 * `test-extraction-content`.
 */
import assert from "node:assert/strict";
import { mergeDefenses, readDefenses, statedDefenses } from "../../scripts/importer/transforms/defense-bands.mjs";
import { packDefenseBand, statBlockExtras } from "../../scripts/importer/transforms/stat-block.mjs";
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { passed, test as t } from "../suite.mjs";

/* --- a statement's places -------------------------------------------------- */

const TEXT = "The reedling shrugs off ordinary cold but silver bites. Fire hurts it: thrice the harm, and saves at −3 in dry air.";
/** @type {(word: string) => [number, number]} */
const at = (word) => [TEXT.indexOf(word), TEXT.indexOf(word) + word.length];
/** @type {(as: string, word: string) => {as: string, at: number, to: number}} */
const placed = (as, word) => ({ as, at: at(word)[0], to: at(word)[1] });

t("each word and figure is read where the statement places it", () => {
  const { bands, problems } = readDefenses({
    immunities: { damage: [at("cold")], mundane: at("ordinary"), silver: at("silver") },
    susceptibilities: { damage: [at("Fire")], factor: placed("times", "thrice"), save: placed("int", "−3"), note: at("in dry air") },
  }, TEXT);
  assert.deepEqual(problems, []);
  assert.deepEqual(bands.immunities, { damage: ["cold"], effects: [], conditions: [], mundane: true, extraordinary: false, silverFlaw: true });
  assert.deepEqual(bands.susceptibilities.damage, ["fire"]);
  assert.equal(bands.susceptibilities.factor, 3);
  assert.equal(bands.susceptibilities.save, -3);
  assert.equal(bands.susceptibilities.note, "in dry air");
});

t("a place that holds none of the sheet's words is left out and named, never guessed", () => {
  const { bands, problems } = readDefenses({ immunities: { effects: [at("reedling")], extraordinary: at("ordinary") }, susceptibilities: { factor: placed("times", "harm") } }, TEXT);
  assert.deepEqual(bands.immunities.effects, []);
  assert.equal(bands.immunities.extraordinary, false);
  assert.ok(!("factor" in bands.susceptibilities));
  assert.equal(problems.length, 3);
});

t("an entry that states no defenses has none, whatever its text says", () => {
  assert.equal(statedDefenses(undefined, "The reedling is immune to fire damage.", "x.reedling"), undefined);
});

/* --- merging with the type's own defenses ---------------------------------- */

t("a merge keeps the creature's figures over the type's, ORs the flaw and unions the conditions", () => {
  const own = { susceptibilities: { damage: ["fire"], effects: [], mundane: false, extraordinary: false, factor: 3, save: -1 }, immunities: { damage: [], effects: [], mundane: true, extraordinary: false, silverFlaw: true } };
  const type = {
    susceptibilities: { damage: ["cold"], effects: [], mundane: false, extraordinary: false, factor: 2, save: -4, note: "while wet" },
    immunities: { damage: ["poisonous"], effects: ["charm"], conditions: ["stunned"], mundane: false, extraordinary: false },
  };
  const out = mergeDefenses(own, type);
  assert.deepEqual(out.susceptibilities.damage, ["fire", "cold"]);
  assert.equal(out.susceptibilities.factor, 3);
  assert.equal(out.susceptibilities.save, -1);
  assert.equal(out.susceptibilities.note, "while wet");
  assert.equal(out.immunities.silverFlaw, true);
  assert.deepEqual(out.immunities.conditions, ["stunned"]);
  assert.equal(out.immunities.mundane, true);
});

t("a merge of bands with no figure or note adds neither key", () => {
  const out = mergeDefenses(
    { resistances: { damage: ["fire"], effects: [], mundane: false, extraordinary: false } },
    { resistances: { damage: ["cold"], effects: [], mundane: false, extraordinary: false } },
  );
  assert.deepEqual(out.resistances, { damage: ["fire", "cold"], effects: [], conditions: [], mundane: false, extraordinary: false, silverFlaw: false });
});

/* --- the stored band ------------------------------------------------------- */

t("a band is stored with its effects as a set, never a joined string", () => {
  const band = packDefenseBand({ damage: ["fire"], effects: ["charm", "sleep"], mundane: true }, false);
  assert.deepEqual(band.effects, ["charm", "sleep"]);
  assert.deepEqual(band.conditions, []);
  assert.equal(band.silverFlaw, false);
  assert.ok(!("note" in band) && !("factor" in band) && !("save" in band));
});

t("a band keeps its flaw, conditions and note, and only a susceptibility carries figures, only when read", () => {
  const raw = { damage: [], effects: [], conditions: ["stunned"], extraordinary: true, silverFlaw: true, note: "except by its own kind", factor: 2, save: -2 };
  const immune = packDefenseBand(raw, false);
  assert.equal(immune.silverFlaw, true);
  assert.deepEqual(immune.conditions, ["stunned"]);
  assert.equal(immune.note, "except by its own kind");
  assert.ok(!("factor" in immune), "an immunity has no figures");
  const weak = packDefenseBand(raw, true);
  assert.equal(weak.factor, 2);
  assert.equal(weak.save, -2);
  assert.ok(!("factor" in packDefenseBand({ damage: ["fire"] }, true)), "an unread figure stays absent");
  assert.equal(packDefenseBand(undefined, true), undefined);
});

t("the monster binding writes each band through it", () => {
  const extras = statBlockExtras({
    fields: {
      defenses: {
        immunities: { damage: ["cold"], effects: ["sleep"], mundane: false, extraordinary: false },
        susceptibilities: { damage: ["fire"], effects: [], mundane: false, extraordinary: false, factor: 2 },
      },
    },
  });
  assert.deepEqual(extras.defenses.immunities.effects, ["sleep"]);
  assert.equal(extras.defenses.susceptibilities.factor, 2);
  assert.ok(!("resistances" in extras.defenses));
});

/* --- resistance's extraction, against invented prose ---------------------------- */

const extraction = TABLE_EXTRACTIONS.defenses.tables.resistanceProse;
const page = (lines) => lines.map((str, i) => ({ x: 100, y: 100 + i * 12, str }));
const read = (lines) => extractTable(page(lines), { ...extraction, column: { xMin: 20, xMax: 600 } });

t("the extraction locates each figure by the words before it and takes the figure after them", () => {
  const out = read([
    "Some folk are proof against a kind of blow. When a warden is resistant to a damage",
    "type, it suffers only one third damage from that type. It also gains a +4 bonus on",
    "saving throws against that kind of blow.",
  ]);
  assert.ok(Math.abs(out.fraction - 1 / 3) < 1e-9, "the share is read from its word");
  assert.equal(out.saveBonus, 4);
});

t("a share written as a different word and a penalty are read as the page writes them", () => {
  const out = read(["A warden resistant to a damage type, it suffers only a quarter of that type. It also gains a -1 modifier to saves."]);
  assert.equal(out.fraction, 0.25);
  assert.equal(out.saveBonus, -1);
});

t("a page whose clauses differ reads neither figure, and a missing one is absent", () => {
  assert.deepEqual(read(["Wardens guard the pass in all weather. Nothing here names a share or a bonus."]), {});
  const fifth = read(["A warden is resistant to a damage type, it suffers only one fifth of that type."]);
  assert.equal(fifth.fraction, 0.2);
  assert.ok(!("saveBonus" in fifth), "no sentence after the first, no modifier");
});

t("the extraction's anchors name no figure", () => {
  for (const v of extraction.values) assert.ok(!/\d|half|third|quarter|twice|double/i.test(v.findRe ?? v.find), `${v.key}: the anchor holds a figure`);
});

console.log(`test-defense-scan: ${passed} checks passed.`);
