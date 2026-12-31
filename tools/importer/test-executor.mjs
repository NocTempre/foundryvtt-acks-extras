/**
 * Regression suite for the EXTRACTION ENGINE — `materializeEffects` and
 * `materializeRolls` — and for a roll table's rows end to end: the compiler's
 * grid bands and detail blocks (`gridBandParas`, `rollTableDetails`) on
 * invented page runs, read back through `executeEntry`.
 *
 * This is the piece of the pipeline where a wrong answer is most expensive: it
 * turns a chef's structure plus a locator into the mechanic a Judge reads at
 * the table, and a locator that quietly matches the wrong thing produces a
 * plausible wrong number, which is this project's worst failure mode. Every
 * case below is written against prose of the SHAPE the books use, never their
 * text — the fixtures are paraphrases, so this file carries no book content.
 *
 * Offline and Foundry-free; no reference library needed.
 *
 * Usage: node tools/importer/test-executor.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CLAUSE_FIELDS, effectScan, executeEntry, locateCondition, locateDuration, lookup, materializeEffects, materializeRolls } from "../../scripts/importer/executor.mjs";
import {
  CONDITION_LABELS, CONSEQUENCE_LABELS, RESTRICTION_LABELS, bareLabel, citeLabel, conditionProblem, fieldProblem, isConditionLabel, isLabel, noteProblem,
} from "../../scripts/importer/condition-labels.mjs";
import { axAsideBoxes, compileRollTable, displayHeadByHash, gridBandParas, rollTableDetails } from "./compile-cookbook.mjs";
import { pageItems, spoilsIn } from "../../scripts/importer/extract.mjs";
import { openRange } from "../../scripts/importer/importing/adventure-maps.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { cutProblems, withoutCuts } from "../../scripts/importer/text-cuts.mjs";
import { bookDoc, bookPage, textRun } from "./page-mock.mjs";
import { passed as n, test as t, testAsync as ta } from "../suite.mjs";

const paras = (...lines) => lines.map((text) => ({ text }));

/* ------------------------------------------------------------------ */
/*  effects: the pre-existing contract                                 */
/* ------------------------------------------------------------------ */

t("a flat value materializes as a LevelValue object, not a bare number", () => {
  const [e] = materializeEffects(
    [{ type: "modifier", target: "ac", mode: "add", from: { pattern: "a\\s*\\+(\\d+)\\s*bonus\\s*to\\s*armor" } }],
    paras("The character gains a +2 bonus to armor class while unarmoured."),
  );
  assert.deepEqual(e.value, { kind: "flat", flat: 2 });
  assert.equal(e.target, "ac", "structure ships; only the number is located");
});

t("a locator that misses drops its effect rather than inventing a value", () => {
  const out = materializeEffects(
    [{ type: "modifier", target: "ac", from: { pattern: "a\\s*\\+(\\d+)\\s*bonus\\s*to\\s*armor" } }],
    paras("The character is harder to surprise."),
  );
  assert.deepEqual(out, []);
});

t("all-or-nothing: one missing locator drops the whole effect", () => {
  const out = materializeEffects(
    [
      {
        type: "economic",
        resource: "research",
        from: [
          { into: "amount", pattern: "(\\d+)\\s*%" },
          { into: "value", pattern: "a\\s*\\+(\\d+)\\s*bonus" },
        ],
      },
    ],
    paras("Research proceeds 10% faster."),
  );
  assert.deepEqual(out, [], "half a mechanic reads as complete and is not");
});

t("an `into` naming a field that is not locatable drops the effect", () => {
  const out = materializeEffects(
    [{ type: "modifier", target: "ac", from: { into: "unit", pattern: "(\\d+)" } }],
    paras("A +2 bonus."),
  );
  assert.deepEqual(out, []);
});

t("an effect with no locator at all ships its structure unchanged", () => {
  const [e] = materializeEffects([{ type: "immunity", effects: ["disease"] }], paras("Immune to disease."));
  assert.deepEqual(e, { type: "immunity", effects: ["disease"] });
});

/* ------------------------------------------------------------------ */
/*  effects: per-level, word numerals, rounding                        */
/* ------------------------------------------------------------------ */

t("`as:perLevel` makes the located number both the base and the rate", () => {
  // "restore N hit points per experience level" is N x level: N at 1st, 2N at
  // 2nd. Before this, `per` defaulted to -1 and the effect decayed with level.
  const [e] = materializeEffects(
    [{ type: "modifier", target: "hp", from: { as: "perLevel", pattern: "restore\\s*(\\d+)\\s*hit\\s*points\\s*per" } }],
    paras("He can restore 3 hit points per experience level."),
  );
  assert.deepEqual(e.value, { kind: "perLevel", base: 3, per: 3 });
});

t("`per` overrides the rate for the base-then-increment shape", () => {
  const [e] = materializeEffects(
    [{ type: "throw", target: "save", from: { as: "perLevel", per: -1, pattern: "throw\\s*of\\s*(\\d+)\\+" } }],
    paras("He succeeds on a throw of 18+, improving by one each level."),
  );
  assert.deepEqual(e.value, { kind: "perLevel", base: 18, per: -1 });
});

t("a proportion written as a WORD is located, not shipped", () => {
  // A half-class-level proportion rounded up (RR p60) carries no digit. The alternatives
  // are shipping 0.5 or dropping the mechanic; both are wrong. The sentence is invented.
  const [e] = materializeEffects(
    [
      {
        type: "modifier",
        target: "save",
        forWhat: "Poison",
        from: { as: "perLevel", round: "up", pattern: "throw\\s*of\\s*(one-half|half)\\s*(?:his|her)\\s*class\\s*level" },
      },
    ],
    paras("He can grant a bonus to their Poison throw of one-half his class level (round up)."),
  );
  assert.deepEqual(e.value, { kind: "perLevel", base: 0.5, per: 0.5, round: "up" });
});

t("the armour-training step is read off the page as a word numeral, and a miss drops the row", () => {
  // The shipped spec, from both registers that carry it: the step is located,
  // never shipped. The sentences are invented.
  const specOf = (file, id) => {
    const reg = JSON.parse(fs.readFileSync(new URL(`../../register/${file}`, import.meta.url), "utf8"));
    return reg.find((r) => r.id === id).effects.find((s) => s.type === "modifies" && s.domain === "armor");
  };
  for (const spec of [specOf("rr/p107-p123.json", "def.prof.armorTraining"), specOf("jj/p310-p330.json", "def.power.armorTraining")]) {
    assert.equal(spec.value, undefined, "the register ships no step");
    const [word] = materializeEffects([spec], paras("She may wear armour three weight categories heavier than her calling allows."));
    assert.deepEqual(word.value, { kind: "flat", flat: 3 });
    assert.equal(word.domain, "armor", "structure ships beside the read figure");
    const [digit] = materializeEffects([spec], paras("Armour of 2 weight category heavier is allowed."));
    assert.deepEqual(digit.value, { kind: "flat", flat: 2 });
    assert.deepEqual(materializeEffects([spec], paras("She may wear heavier armour.")), [], "no step on the page, no row");
    assert.deepEqual(materializeEffects([spec], []), [], "a bookless import carries no step");
  }
});

t("a waiver row locates `waived` as a flag: true where its sentence is on the page, the row dropped where it is not", () => {
  // An invented pattern over invented prose: only the shape is pinned. The shipped
  // rows are checked for structure alone, never against a sentence here.
  const spec = (waives, pattern) => ({ type: "modifier", target: "swapWaiver", waives, from: { into: "waived", pattern } });
  const text = paras("He stows the lantern or lifts the buckler at no cost.");
  const [weapon] = materializeEffects([spec("weapon", "stows\\s*the\\s*lantern")], text);
  assert.equal(weapon.waived, true);
  assert.equal(weapon.waives, "weapon", "structure ships beside the read flag");
  assert.equal(weapon.target, "swapWaiver");
  const [shield] = materializeEffects([spec("shield", "lifts\\s*the\\s*buckler")], text);
  assert.equal(shield.waived, true);
  assert.equal(shield.waives, "shield");
  assert.deepEqual(materializeEffects([spec("weapon", "stows\\s*the\\s*sword")], text), [], "a sentence not on the page drops the row");
  assert.deepEqual(materializeEffects([spec("shield", "lifts\\s*the\\s*buckler")], []), [], "a bookless import carries no waiver");
  const [both, none] = materializeEffects([spec("weapon", "stows\\s*the\\s*lantern"), spec("shield", "swings\\s*the\\s*banner")], text);
  assert.ok(both?.waives === "weapon" && none === undefined, "each row stands on its own sentence");
});

t("the shipped waiver rows are two, one per kind, each locating `waived` and shipping no flag of their own", () => {
  const reg = JSON.parse(fs.readFileSync(new URL("../../register/rr/p107-p123.json", import.meta.url), "utf8"));
  const rows = reg.find((r) => r.id === "def.prof.fightingStyleSpecialization").effects.filter((s) => s.target === "swapWaiver");
  assert.deepEqual(rows.map((r) => r.waives).sort(), ["shield", "weapon"]);
  for (const row of rows) {
    assert.equal(row.type, "modifier");
    assert.equal(row.waived, undefined, "the register ships no `waived`; the page's sentence sets it");
    assert.equal(row.from?.into, "waived");
    assert.equal(typeof row.from.pattern, "string");
    assert.doesNotThrow(() => new RegExp(row.from.pattern, "i"));
  }
  assert.notEqual(rows[0].from.pattern, rows[1].from.pattern, "each kind has its own sentence");
});

t("`round` is shape, so it ships; it is absent unless stated", () => {
  const [e] = materializeEffects(
    [{ type: "modifier", target: "hp", from: { as: "perLevel", pattern: "heal\\s*(\\d+)\\s*damage\\s*per" } }],
    paras("He can heal 2 damage per class level."),
  );
  assert.equal("round" in e.value, false);
});

/* ------------------------------------------------------------------ */
/*  effects: breakpoint ladders                                        */
/* ------------------------------------------------------------------ */

t("a PAIRED ladder reads its rungs off the page too", () => {
  // A bonus with a rung at two later levels: shipping steps [1,N,M] would
  // ship the rung levels, which are the page's numbers as much as the bonuses.
  const [e] = materializeEffects(
    [
      {
        type: "modifier",
        target: "ac",
        mode: "add",
        from: {
          on: "level",
          pairs: true,
          pattern:
            "\\+(\\d+)\\s*bonus\\s*to\\s*armor\\s*class[\\s\\S]{0,120}?at\\s*(\\d+)\\w*\\s*level[\\s\\S]{0,40}?to\\s*\\+(\\d+)[\\s\\S]{0,80}?at\\s*(\\d+)\\w*\\s*level[\\s\\S]{0,60}?to\\s*\\+(\\d+)",
        },
      },
    ],
    paras(
      "She gains a +1 bonus to armor class. At 5th level, the bonus increases to +2, and at 9th level the bonus increases to +4.",
    ),
  );
  assert.deepEqual(e.value, {
    kind: "breakpoints",
    breakpoints: [
      { atLevel: 1, value: 1 },
      { atLevel: 5, value: 2 },
      { atLevel: 9, value: 4 },
    ],
  });
});

t("a ladder on a scale other than level is `conditional`, not `breakpoints`", () => {
  const [e] = materializeEffects(
    [
      {
        type: "modifier",
        target: "reaction",
        from: { on: "rank", pattern: "\\+(\\d+)[\\s\\S]{0,60}?\\+(\\d+)[\\s\\S]{0,60}?\\+(\\d+)" },
      },
    ],
    paras("The bonus is +1 at one rank, +2 at two ranks, and +3 at three ranks."),
  );
  assert.equal(e.value.kind, "conditional");
  assert.equal(e.value.on, "rank");
  assert.equal(e.value.breakpoints.length, 3);
});

t("a ladder whose groups are all unreadable drops the effect", () => {
  const out = materializeEffects(
    [{ type: "modifier", target: "ac", from: { on: "level", pattern: "(bonus)" } }],
    paras("The character gains a bonus."),
  );
  assert.deepEqual(out, []);
});

/* ------------------------------------------------------------------ */
/*  effects: accumulated counts, articles, sizes, rounds                */
/* ------------------------------------------------------------------ */

// An invented count that grows: one at the start, one more at each later rung.
const GROWTH_PROSE
  = "Each casting of the spell summons a lantern-bolt. Adepts of 4th rank gain one extra bolt, as do adepts of the ranks that follow in steps of three (7th, 10th, 13th), the extra bolt being an additional lantern-bolt each time.";
const GROWTH_SHARED
  = "summons\\s*(a)\\s*lantern.*?of\\s*(\\d+)\\w*\\s*rank.*?\\((\\d+)\\w*,\\s*(\\d+)\\w*,\\s*(\\d+)\\w*\\).*?being\\s*(an)\\s*additional";

t("an accumulating ladder adds the shared increment at each rung the page names, reading articles as one", () => {
  const [e] = materializeEffects(
    [{ type: "damage", onMiss: "blank", from: { into: "value", on: "level", accumulate: true, articles: true, pattern: GROWTH_SHARED } }],
    paras(GROWTH_PROSE),
  );
  assert.deepEqual(e.value, {
    kind: "breakpoints",
    breakpoints: [
      { atLevel: 1, value: 1 },
      { atLevel: 4, value: 2 },
      { atLevel: 7, value: 3 },
      { atLevel: 10, value: 4 },
      { atLevel: 13, value: 5 },
    ],
  });
});

t("a paired accumulating ladder adds each rung's own increment to the count before it", () => {
  const [e] = materializeEffects(
    [
      {
        type: "damage",
        from: {
          into: "value",
          on: "level",
          pairs: true,
          accumulate: true,
          pattern: "starts\\s*with\\s*(two)[\\s\\S]*?at\\s*(\\d+)\\w*\\s*level\\s*it\\s*gains\\s*(one)[\\s\\S]*?at\\s*(\\d+)\\w*\\s*level\\s*it\\s*gains\\s*(three)",
        },
      },
    ],
    paras("The swarm starts with two motes. At 3rd level it gains one more, and at 8th level it gains three more."),
  );
  assert.deepEqual(e.value.breakpoints, [
    { atLevel: 1, value: 2 },
    { atLevel: 3, value: 3 },
    { atLevel: 8, value: 6 },
  ]);
});

t("an article reads as one only inside the locator that asks, and never as a rung", () => {
  const spec = (articles) => ({ type: "damage", onMiss: "blank", from: { into: "value", on: "level", accumulate: true, ...(articles ? { articles } : {}), pattern: GROWTH_SHARED } });
  const [plain] = materializeEffects([spec(false)], paras(GROWTH_PROSE));
  assert.equal(plain.value, undefined, "an article is no number without the option");
  assert.deepEqual(plain.unread, ["value"]);
  const [asked] = materializeEffects([spec(true)], paras(GROWTH_PROSE));
  assert.equal(asked.value.breakpoints.length, 5);
  const [rung] = materializeEffects(
    [{ type: "damage", onMiss: "blank", from: { into: "value", on: "level", accumulate: true, articles: true, pattern: "(a)\\s*start[\\s\\S]*?(an)\\s*level[\\s\\S]*?(an)\\s*extra" } }],
    paras("A start, then an level, then an extra."),
  );
  assert.equal(rung.value, undefined, "an article in a rung's place misses the whole ladder");
  const [count] = materializeEffects([{ type: "damage", onMiss: "blank", from: { into: "max", on: "level", pairs: true, pattern: "(a)" } }], paras("a"));
  assert.equal(count.max, undefined, "articles are off wherever a locator does not ask");
});

t("a plain paired ladder opens on an article when the locator asks, and never reads one as a rung", () => {
  const prose = "The lamp can bind a spark. An adept of 4th rank or higher can bind two sparks, and one of 9th rank or higher can bind three sparks.";
  const pattern = "bind\\s*(an?)\\s*spark.*?(\\d+)\\w*\\s*rank\\s*\\w+\\s*higher\\s*can\\s*bind\\s*(\\w+)\\s*sparks.*?(\\d+)\\w*\\s*rank\\s*\\w+\\s*higher\\s*can\\s*bind\\s*(\\w+)";
  const spec = (articles) => ({ type: "damage", onMiss: "blank", from: { into: "value", on: "level", pairs: true, ...(articles ? { articles } : {}), pattern } });
  const [asked] = materializeEffects([spec(true)], paras(prose));
  assert.deepEqual(asked.value.breakpoints, [
    { atLevel: 1, value: 1 },
    { atLevel: 4, value: 2 },
    { atLevel: 9, value: 3 },
  ]);
  const [plain] = materializeEffects([spec(false)], paras(prose));
  assert.deepEqual(plain.value.breakpoints, [
    { atLevel: 4, value: 2 },
    { atLevel: 9, value: 3 },
  ], "without the option the article rung drops and the rest read");
  const [later] = materializeEffects(
    [{ type: "damage", onMiss: "blank", from: { into: "value", on: "level", pairs: true, articles: true, pattern: "at\\s*(\\d+)\\w*\\s*rank\\s*bind\\s*(an?)\\s*spark" } }],
    paras("At 5th rank bind a spark."),
  );
  assert.deepEqual(later.value.breakpoints, [{ atLevel: 5, value: 1 }], "an article in a later value group reads as one");
  const [rung] = materializeEffects(
    [{ type: "damage", onMiss: "blank", from: { into: "value", on: "level", pairs: true, articles: true, pattern: "(an)\\s*rank[\\s\\S]*?(two)" } }],
    paras("An rank, then two."),
  );
  assert.equal(rung.value, undefined, "an article in a rung's place reads no rung");
});

t("a ladder whose rungs do not climb is a miss, never a wrong sum", () => {
  const [e] = materializeEffects(
    [{ type: "damage", onMiss: "blank", from: { into: "value", on: "level", accumulate: true, articles: true, pattern: "(a)\\s*orb[\\s\\S]*?(9)th[\\s\\S]*?(5)th[\\s\\S]*?(an)\\s*extra" } }],
    paras("An orb at 9th and 5th brings an extra."),
  );
  assert.equal(e.value, undefined);
  assert.deepEqual(e.unread, ["value"]);
});

t("a size word reads onto a size key, and a word no size answers to is a miss", () => {
  const spec = { type: "conditionGrant", onMiss: "blank", from: { into: "exemptSizeFrom", pattern: "any\\s*being\\s*of\\s*([\\w-]+)\\s*build" } };
  assert.equal(materializeEffects([spec], paras("Any being of Huge build is unmoved."))[0].exemptSizeFrom, "huge");
  assert.equal(materializeEffects([spec], paras("Any being of man-sized build is unmoved."))[0].exemptSizeFrom, "man", "a hyphenated label reads onto its key");
  const [miss] = materializeEffects([spec], paras("Any being of vast build is unmoved."));
  assert.equal(miss.exemptSizeFrom, undefined);
  assert.deepEqual(miss.unread, ["exemptSizeFrom"]);
});

t("a size word at or below which a target is exempt reads onto a size key like the floor does", () => {
  const spec = { type: "grants", onMiss: "blank", from: { into: "exemptSizeOver", pattern: "must\\s*be\\s*([\\w-]+)\\s*or\\s*smaller" } };
  assert.equal(materializeEffects([spec], paras("The recipient must be man-sized or smaller."))[0].exemptSizeOver, "man");
  const [miss] = materializeEffects([spec], paras("The recipient must be vast or smaller."));
  assert.equal(miss.exemptSizeOver, undefined);
  assert.deepEqual(miss.unread, ["exemptSizeOver"]);
});

t("a rounds formula is read like a roll, and left unset with its path listed when the page prints none", () => {
  const spec = { type: "conditionGrant", lasts: "rounds", onMiss: "blank", from: { into: "rounds", pattern: "fades\\s*after\\s*(\\d*d\\d+(?:\\s*[+-]\\s*\\d+)?)\\s*rounds" } };
  assert.equal(materializeEffects([spec], paras("The glow fades after 2d4 + 1 rounds."))[0].rounds, "2d4+1");
  const [none] = materializeEffects([spec], paras("The glow fades at dawn."));
  assert.equal(none.rounds, undefined);
  assert.deepEqual(none.unread, ["rounds"]);
  assert.equal(none.lasts, "rounds", "the structure still ships");
});

t("a light row's band reach is located as an integer under its band, and a band the page does not print stays unset and listed", () => {
  const spec = {
    type: "light",
    onMiss: "blank",
    from: [
      { into: "lightBands.bright", pattern: "glows\\s*brightly\\s*out\\s*to\\s*(\\d+)\\S?\\s*from" },
      { into: "lightBands.dim", pattern: "faintly\\s*out\\s*to\\s*(\\d+)\\S?\\s*from" },
    ],
  };
  const [row] = materializeEffects([spec], paras("The orb glows brightly out to 12’ from its centre and faintly out to 20’ from it."));
  assert.deepEqual(row.lightBands, { bright: 12, dim: 20 });
  assert.equal(row.unread, undefined, "nothing missed, nothing listed");
  const [miss] = materializeEffects([spec], paras("The orb glows brightly out to 12’ from its centre."));
  assert.deepEqual(miss.lightBands, { bright: 12 }, "the band the page prints is kept");
  assert.deepEqual(miss.unread, ["lightBands.dim"], "the band it does not is listed by its path");
  const [none] = materializeEffects([spec], paras("The orb glows."));
  assert.equal(none.lightBands, undefined, "a miss writes nothing");
  assert.deepEqual(none.unread, ["lightBands.bright", "lightBands.dim"]);
  const [word] = materializeEffects([spec], paras("The orb glows brightly out to twelve from its centre."));
  assert.equal(word.lightBands, undefined, "a figure the page writes as a word is no integer here, so it is a miss");
  assert.deepEqual(materializeEffects([{ ...spec, onMiss: undefined }], paras("The orb glows.")), [], "without onMiss a miss drops the row");
});

t("a band the page prints as an increment over the one inside it is read by summing every capture group of its locator", () => {
  const spec = (loc) => ({ type: "light", onMiss: "blank", from: [{ into: "lightBands.bright", pattern: "core\\s*out\\s*to\\s*(\\d+)\\S?\\s*and\\s*a\\s*ring\\s*of\\s*([^\\s’']+)\\S?\\s*more", ...loc }] });
  const prose = paras("A core out to 7’ and a ring of 5’ more.");
  assert.equal(materializeEffects([spec({ sumGroups: true })], prose)[0].lightBands.bright, 12, "the two figures are added");
  assert.equal(materializeEffects([spec({})], prose)[0].lightBands.bright, 7, "without the switch only the first group is read");
  const [miss] = materializeEffects([spec({ sumGroups: true })], paras("A core out to 7’ and a ring of an unknown more."));
  assert.equal(miss.lightBands, undefined, "a group that is no number makes the whole read a miss, never a part sum");
  assert.deepEqual(miss.unread, ["lightBands.bright"]);
});

/* ------------------------------------------------------------------ */
/*  rolls: unchanged by the shared ladder builder                      */
/* ------------------------------------------------------------------ */

t("a roll materializes its label and flat target from the page", () => {
  const [r] = materializeRolls(
    [{ key: "cure", label: { pattern: "(Curing)\\s" }, target: { pattern: "proficiency\\s*throw\\s*of\\s*(\\d+)\\+" } }],
    paras("Curing a sick beast requires a proficiency throw of 18+."),
  );
  assert.equal(r.label, "Curing");
  assert.deepEqual(r.target, { kind: "flat", flat: 18 });
  assert.equal(r.formula, "1d20");
  assert.equal(r.rollType, "above");
});

t("a rank ladder still becomes conditional steps 1..N in order", () => {
  const [r] = materializeRolls(
    [{ key: "diagnose", target: { on: "rank", pattern: "(\\d+)\\+[\\s\\S]{0,60}?(\\d+)\\+[\\s\\S]{0,60}?(\\d+)\\+" } }],
    paras("The throw is 11+ at one rank. At two ranks it is 7+. At three ranks it is 3+."),
  );
  assert.equal(r.scale, "rank");
  assert.deepEqual(r.target, {
    kind: "conditional",
    on: "rank",
    breakpoints: [
      { atLevel: 1, value: 11 },
      { atLevel: 2, value: 7 },
      { atLevel: 3, value: 3 },
    ],
  });
});

t("`steps` still overrides rungs for a ladder that does not start at 1", () => {
  const [r] = materializeRolls(
    [{ key: "x", target: { on: "level", steps: [1, 5, 9], pattern: "(\\d+)\\+[\\s\\S]{0,40}?(\\d+)\\+[\\s\\S]{0,40}?(\\d+)\\+" } }],
    paras("14+ at first, 11+ at fifth, 8+ at ninth."),
  );
  assert.deepEqual(
    r.target.breakpoints.map((b) => b.atLevel),
    [1, 5, 9],
  );
});

t("a roll whose target locator misses is dropped, never guessed", () => {
  assert.deepEqual(materializeRolls([{ key: "x", target: { pattern: "throw of (\\d+)\\+" } }], paras("No throw here.")), []);
});

t("a roll whose extraction expects a label it cannot find is dropped", () => {
  const out = materializeRolls(
    [{ key: "x", label: { pattern: "(Diagnosis)" }, target: { pattern: "of\\s*(\\d+)\\+" } }],
    paras("A throw of 11+ is needed."),
  );
  assert.deepEqual(out, []);
});

t("a malformed pattern never throws at the table", () => {
  assert.deepEqual(materializeRolls([{ key: "x", target: { pattern: "([" } }], paras("anything")), []);
  assert.deepEqual(materializeEffects([{ type: "modifier", from: { pattern: "([" } }], paras("anything")), []);
});

/* ------------------------------------------------------------------ */
/*  rolls from the entry's own progression ladder                      */
/* ------------------------------------------------------------------ */

const LADDER = {
  kind: "breakpoints",
  breakpoints: [
    { atLevel: 1, value: 18 },
    { atLevel: 2, value: 17 },
  ],
};

t("target.fromProgression binds the entry's ladder as the roll's target", () => {
  const [r] = materializeRolls(
    [{ key: "hasty", label: { pattern: "(hastily)" }, target: { fromProgression: true } }],
    paras("The thief may work hastily or methodically."),
    { progression: LADDER },
  );
  assert.equal(r.label, "hastily");
  assert.equal(r.scale, "level");
  assert.deepEqual(r.target, LADDER);
});

t("a fromProgression roll with no materialized ladder is dropped, never guessed", () => {
  assert.deepEqual(
    materializeRolls([{ key: "hasty", target: { fromProgression: true } }], paras("anything"), {}),
    [],
  );
  assert.deepEqual(materializeRolls([{ key: "hasty", target: { fromProgression: true } }], paras("anything")), []);
});

/* ------------------------------------------------------------------ */
/*  a borrowed throw: the proportion and the rounding come off the page */
/* ------------------------------------------------------------------ */

const borrow = (extra = {}) => ({
  key: "x",
  label: { pattern: "(wade) as a" },
  target: {
    pattern: "wade as a gondolier of",
    progression: { as: "gondolier", table: "wading", fraction: { pattern: "gondolier of (one[- ]third) his", group: 1 }, round: { pattern: "\\(rounded (up|down)\\)" } },
    ...extra,
  },
});

t("a borrowed throw reads its proportion and rounding from the prose", () => {
  const [r] = materializeRolls([borrow()], paras("He can wade as a gondolier of one-third his class level (rounded down)."));
  assert.equal(r.label, "wade");
  assert.equal(r.scale, "level");
  assert.deepEqual(r.target, { kind: "progression", as: "gondolier", table: "wading", atLevelNum: 1, atLevelDen: 3, round: "down" });
});

t("a borrowed throw with no proportion in the extraction reads the whole level, and states no rounding the page does not", () => {
  const spec = { key: "x", target: { pattern: "wade as a gondolier of his level", progression: { as: "gondolier", table: "wading" } } };
  const [r] = materializeRolls([spec], paras("He can wade as a gondolier of his level."));
  assert.deepEqual(r.target, { kind: "progression", as: "gondolier", table: "wading" });
});

t("a borrowed throw whose proportion the page does not yield is dropped, never read at the whole level", () => {
  assert.deepEqual(materializeRolls([borrow()], paras("He can wade as a gondolier of an uncertain portion of his class level.")), []);
  assert.deepEqual(materializeRolls([borrow()], paras("Nothing is borrowed here.")), []);
});

t("a proportion no small fraction states exactly is dropped rather than rounded into one", () => {
  const spec = borrow();
  spec.target.progression.fraction = { pattern: "of (0\\.333) his" };
  assert.deepEqual(materializeRolls([spec], paras("He can wade as a gondolier of 0.333 his class level.")), []);
});

/* ------------------------------------------------------------------ */
/*  outcome locators: band edge and fraction come off the page         */
/* ------------------------------------------------------------------ */

t("a botch band's edge locates into naturalMax", () => {
  const [e] = materializeEffects(
    [{ type: "outcome", trigger: "naturalBand", consequence: "the lock jams", from: { into: "naturalMax", pattern: "unmodified\\s*(?:roll\\s*of\\s*)?1\\s*[-–]\\s*(\\d+)" } }],
    paras("On an unmodified roll of 1-3 the lock jams."),
  );
  assert.equal(e.naturalMax, 3);
  assert.equal(e.trigger, "naturalBand");
});

t("a word fraction locates into belowFraction", () => {
  const [e] = materializeEffects(
    [{ type: "outcome", trigger: "belowFraction", consequence: "the victim notices", from: { into: "belowFraction", pattern: "below\\s*(half)\\s*the\\s*target" } }],
    paras("On a roll below half the target value, the victim notices."),
  );
  assert.equal(e.belowFraction, 0.5);
});

t("an outcome whose band locator misses is dropped whole", () => {
  assert.deepEqual(
    materializeEffects(
      [{ type: "outcome", trigger: "naturalBand", consequence: "x", from: { into: "naturalMax", pattern: "unmodified\\s*1\\s*[-–]\\s*(\\d+)" } }],
      paras("No band stated here."),
    ),
    [],
  );
});

/* ------------------------------------------------------------------ */
/*  roll-table rows: grid bands, empty rows, detail blocks             */
/* ------------------------------------------------------------------ */

// Invented runs; every word is made up. One run per string, 5pt a character.
const run = (str, x, y, w = str.length * 5) => ({ str, x, y, w, h: 9 });
const page = (...items) => ({ items, width: 612, height: 792 });
const GRID = { y0: 90, y1: 200, dieX0: 30, dieX1: 50, cellX0: 60, cellX1: 200 };
const where = { entryId: "qq.table", gpage: 1, page: 1 };
/** Compiled row paragraphs read back the way a seat reads them. */
const readRows = async (pages, paras) => {
  const cookbook = { schema: "acks-cookbook/3", entries: { "qq.table": { kind: "kind.rolltable", fields: { rows: { op: "text", page: 1, paras } } } } };
  const node = await executeEntry(null, cookbook, {}, "qq.table", { pageCache: new Map(Object.entries(pages).map(([p, pd]) => [Number(p), pd])) });
  return node.fields.rows;
};

await ta("a header read under a key names nothing when it is not a title", async () => {
  const words = "QQ throw once for each";
  const pd = page(run(words, 40, 60));
  const read = (extra) => {
    const name = { op: "heading", page: 1, box: { x0: 35, x1: 200, y0: 55, y1: 65 }, hash: printKey(words), ...extra };
    const cookbook = { schema: "acks-cookbook/3", entries: { "qq.table": { kind: "kind.rolltable", fields: { name } } } };
    return executeEntry(null, cookbook, {}, "qq.table", { pageCache: new Map([[1, pd]]) });
  };
  const named = await read({});
  assert.equal(named.ok, true);
  assert.equal(named.fields.name.title, words);
  const proved = await read({ names: false });
  assert.equal(proved.ok, true);
  assert.equal(proved.fields.name.title, null);
});

const rowsPage = (...extra) =>
  page(
    run("2", 32, 100), run("QQ wolves", 62, 100),
    run("3-4", 32, 112), run("QQ bandits", 62, 112),
    run("5", 32, 124), run("QQ quiet", 62, 124),
    run("6", 32, 136), run("QQ ghosts", 62, 136),
    ...extra,
  );
// A details column beside the grid: three keyed blocks and a row with none.
const numberColumn = [
  run("(2)", 305, 100), run("QQ wolves prowl the", 325, 100),
  run("edge of the wood and", 305, 112),
  run("howl at night.", 305, 124),
  run("(3-4):", 305, 148), run("QQ bandits demand a", 340, 148),
  run("toll of QQ coins.", 305, 160),
  run("»", 315, 172), run("a sub-bullet line.", 325, 172),
  run("Their camp lies north.", 305, 196),
  run("(6) QQ ghosts wail", 305, 220),
  run("at the old mill.", 305, 232),
];
const NUMBER_REGION = { page: 1, x0: 300, x1: 560, y0: 90, y1: 300 };

await ta("number-keyed details join their rows, in row order, with the pure key dropped", async () => {
  const pd = rowsPage(...numberColumn);
  const rows = gridBandParas(pd, GRID, where);
  const { paras, unmatched, skipped } = rollTableDetails(new Map([[1, pd]]), { by: "number", regions: [NUMBER_REGION] }, rows, 1, "qq.table");
  assert.deepEqual([unmatched, skipped], [0, 0]);
  assert.deepEqual(paras.map((p) => `${p.section}${p.detail ? "+" : ""}`), ["r2", "r2+", "r3-4", "r3-4+", "r3-4+", "r5", "r6", "r6+"]);
  const out = await readRows({ 1: pd }, paras);
  assert.deepEqual(out.map((p) => [p.section, Boolean(p.detail), p.text]), [
    ["r2", false, "QQ wolves"],
    ["r2", true, "QQ wolves prowl the edge of the wood and howl at night."],
    ["r3-4", false, "QQ bandits"],
    ["r3-4", true, "QQ bandits demand a toll of QQ coins. » a sub-bullet line."],
    ["r3-4", true, "Their camp lies north."],
    ["r5", false, "QQ quiet"],
    ["r6", false, "QQ ghosts"],
    ["r6", true, "QQ ghosts wail at the old mill."],
  ], "a fused key strips by count; a row with no details keeps none");
});

await ta("a die bounded on one side only is its number, and its words open no row", async () => {
  const pd = page(
    run("1 or less", 32, 100), run("QQ calm", 62, 100),
    run("2-11", 32, 112), run("QQ ripples", 62, 112),
    run("12 or more", 32, 124), run("QQ surge", 62, 124),
  );
  const compiled = gridBandParas(pd, GRID, where);
  const out = await readRows({ 1: pd }, compiled);
  assert.deepEqual(out.map((p) => [p.section, p.text]), [["r1", "QQ calm"], ["r2-11", "QQ ripples"], ["r12", "QQ surge"]]);
  assert.deepEqual(compiled.map((p) => p.open), ["below", undefined, "above"], "the open side rides the row's paragraph, and a bounded die carries none");
  assert.ok(!("open" in compiled[1]), "a bounded row has no open key at all");
  assert.deepEqual([openRange([1, 1], "below"), openRange([12, 12], "above"), openRange([2, 11], undefined)], [[-999, 1], [12, 999], [2, 11]], "the import widens the open side only");
  assert.deepEqual(openRange([-5000, 1], "below"), [-5000, 1], "a range already wider is not narrowed");
});

await ta("a roll table's description turns into the next column and ends at the stop given for it", async () => {
  const draw = (str, x, y, h = 9) => textRun(str, x, y, str.length * 5, h);
  const items = [
    draw("QQ TABLE", 30, 300, 14),
    draw("QQ intro opens in the first column and", 30, 320), draw("turns at the foot of it, roll below.", 30, 332),
    draw("QQ the turn resumes at the next column top.", 310, 70), draw("QQ it ends here.", 310, 82),
    draw("QQ DETAIL for the first row.", 310, 200),
    draw("1", 32, 650), draw("QQ first row", 60, 650), draw("2", 32, 662), draw("QQ second row", 60, 662),
    draw("QQ stat column", 320, 650),
  ];
  const doc = bookDoc(1, () => bookPage(items));
  const grid = { page: 1, y0: 640, y1: 700, dieX0: 30, dieX1: 50, cellX0: 56, cellX1: 150, claimDie: true };
  const entry = (descStopY) => ({
    id: "qq.table", kind: "kind.rolltable", book: "qq", name: "QQ TABLE", anchor: { display: "QQ TABLE" }, pages: [1],
    assists: { columns: [30, 310], grid, descStopY },
  });
  const textOf = async (out) => {
    const pd = await pageItems(doc, 1);
    const node = await executeEntry(null, { schema: "acks-cookbook/3", entries: { "qq.table": out } }, {}, "qq.table", { pageCache: new Map([[1, pd]]) });
    return (node.fields.description ?? []).map((p) => p.text);
  };
  const single = await compileRollTable(doc, entry(620), {});
  assert.equal((await textOf(single)).join(" ").includes("resumes"), false, "one stop ends the flow in the anchor's column, as before");
  const both = await compileRollTable(doc, entry([620, 100]), {});
  const read = await textOf(both);
  assert.ok(read.join(" ").includes("opens in the first column") && read.join(" ").includes("resumes") && read.join(" ").includes("ends here"), "the turned column's lines are read");
  assert.ok(!read.join(" ").includes("DETAIL"), "the second stop ends the flow above the next block");
  assert.ok(!read.join(" ").includes("stat column"), "nothing below the second stop is read");
  assert.deepEqual(both.fields.rows.paras.map((p) => p.section), ["r1", "r2"]);
  await assert.rejects(compileRollTable(doc, entry([620, 100, 60]), {}), /descStopY names column 3 after the anchor's/);
});

await ta("a paragraph beside a sidebar reads around the sidebar's head as well as its type", async () => {
  const body = (str, x, y) => ({ ...run(str, x, y), h: 10 });
  const lines = [body("QQ one", 30, 100), body("QQ two", 30, 112), body("QQ three", 30, 124), body("QQ four", 30, 136)].map((it) => ({ y: it.y, x0: it.x, items: [it] }));
  const pd = { ...page(...lines.flatMap((l) => l.items), { ...run("QQ HEAD", 240, 112), h: 12 }, run("QQ aside", 240, 124), run("QQ aside", 240, 136)), axBands: { asideH: [8.5, 9.5] } };
  const boxes = axAsideBoxes(pd, lines, { x0: 26, x1: 306, y0: 97, y1: 139 });
  const [out] = await readRows({ 1: pd }, [{ boxes }]);
  assert.deepEqual(["one", "two", "three", "four", "HEAD", "aside"].filter((w) => out.text.includes(w)), ["one", "two", "three", "four"]);
});

await ta("heading-keyed details keep their heading and continue into a second region overleaf", async () => {
  const pd1 = page(
    run("1-2", 32, 100), run("QQ first", 62, 100),
    run("3", 32, 112), run("QQ second", 62, 112),
    run("4", 32, 124), run("QQ third", 62, 124),
    run("QQ ENCOUNTERS", 305, 100), run("1-2.", 380, 100),
    run("The party meets QQ.", 305, 112),
    run("They are friendly.", 305, 124),
    run("They number 2.", 305, 148),
    run("QQ ENCOUNTER 3. QQ", 305, 172),
    run("A lone QQ waits by the", 305, 184),
  );
  const pd2 = page(
    run("old well, silent.", 40, 80),
    run("It flees if hurt.", 40, 92),
    run("QQ ENCOUNTER 4.", 40, 116),
    run("Nothing happens.", 40, 128),
  );
  const details = { by: "number", regions: [{ page: 1, x0: 300, x1: 560, y0: 90, y1: 200 }, { page: 2, x0: 36, x1: 300, y0: 60, y1: 200 }] };
  const { paras, unmatched } = rollTableDetails(new Map([[1, pd1], [2, pd2]]), details, gridBandParas(pd1, GRID, where), 1, "qq.table");
  assert.equal(unmatched, 0, "a body line ending on a number is no key at all");
  assert.deepEqual(paras.map((p) => `${p.section}${p.detail ? "+" : ""}${p.page ? `@${p.page}` : ""}`),
    ["r1-2", "r1-2+", "r1-2+", "r3", "r3+", "r3+@2", "r4", "r4+@2"],
    "a body line ending on a number opens nothing; the overleaf region's head continues the open block");
  const out = await readRows({ 1: pd1, 2: pd2 }, paras);
  assert.deepEqual(out.filter((p) => p.detail).map((p) => p.text), [
    "QQ ENCOUNTERS 1-2. The party meets QQ. They are friendly.",
    "They number 2.",
    "QQ ENCOUNTER 3. QQ A lone QQ waits by the old well, silent. It flees if hurt.",
    "QQ ENCOUNTER 4. Nothing happens.",
  ], "a block turning the page mid-sentence reads as one paragraph");
});

await ta("name-keyed details find their row by its folded cell text", async () => {
  const pd = page(
    run("1", 32, 100), run("QQ Raiders", 62, 100),
    run("2", 32, 112), run("QQ Pilgrims", 62, 112),
    run("3", 32, 124), run("QQ Fog", 62, 124),
    run("QQ pilgrims:", 305, 100), run("They sing QQ hymns.", 370, 100),
    run("They pray at dusk.", 305, 112),
    run("QQ RAIDERS:", 305, 136), run("They strike at dawn.", 370, 136),
    run("Nobody is spared.", 305, 148),
  );
  const { paras } = rollTableDetails(new Map([[1, pd]]), { by: "name", regions: [{ page: 1, x0: 300, x1: 560, y0: 90, y1: 200 }] }, gridBandParas(pd, GRID, where), 1, "qq.table");
  const out = await readRows({ 1: pd }, paras);
  assert.deepEqual(out.map((p) => [p.section, p.text]), [
    ["r1", "QQ Raiders"],
    ["r1", "QQ RAIDERS: They strike at dawn. Nobody is spared."],
    ["r2", "QQ Pilgrims"],
    ["r2", "QQ pilgrims: They sing QQ hymns. They pray at dusk."],
    ["r3", "QQ Fog"],
  ], "rows keep row order whatever order the details print in; the label stays");
});

t("a name label that begins with a row's cell text is that row's; the longest cell wins; never the reverse", () => {
  const rows = [run("1", 32, 100), run("QQ Ambush", 62, 100), run("2", 32, 112), run("QQ Ambush Camp", 62, 112), run("3", 32, 124), run("QQ Fog", 62, 124)];
  const REGION = { page: 1, x0: 300, x1: 560, y0: 90, y1: 200 };
  const pd = page(
    ...rows,
    run("QQ Ambush Site:", 305, 100), run("QQ text one.", 390, 100),
    run("QQ more text.", 305, 112),
    run("QQ Ambush Camp Fire:", 305, 136), run("QQ text two.", 410, 136),
    run("QQ more text.", 305, 148),
  );
  const { paras } = rollTableDetails(new Map([[1, pd]]), { by: "name", regions: [REGION] }, gridBandParas(pd, GRID, where), 1, "qq.table");
  assert.deepEqual(paras.filter((p) => p.detail).map((p) => p.section), ["r1", "r2"]);
  const short = page(...rows, run("QQ Fo:", 305, 100), run("QQ text.", 340, 100));
  const read = rollTableDetails(new Map([[1, short]]), { by: "name", regions: [REGION] }, gridBandParas(short, GRID, where), 1, "qq.table");
  assert.deepEqual([read.unmatched, read.skipped, read.paras.filter((p) => p.detail).length], [1, 1, 0], "a label shorter than the cell opens nothing");
});

await ta("a key or label that opens nothing stays in the open block as text and is counted", async () => {
  // Row 3-4's block holds a sub-table numbered from 1 and a key no row has;
  // neither opens a block, and row 6 still opens after them.
  const pd = rowsPage(
    run("(3-4)", 305, 100), run("QQ bandits wait.", 340, 100),
    run("QQ more of them.", 305, 112),
    run("(2)", 305, 136), run("QQ sub-table line.", 325, 136),
    run("QQ its second line.", 305, 148),
    run("(9)", 305, 172), run("QQ another sub line.", 325, 172),
    run("QQ its second line.", 305, 184),
    run("(6)", 305, 208), run("QQ ghosts.", 325, 208),
    run("QQ more ghosts.", 305, 220),
  );
  const read = rollTableDetails(new Map([[1, pd]]), { by: "number", regions: [NUMBER_REGION] }, gridBandParas(pd, GRID, where), 1, "qq.table");
  assert.deepEqual([read.unmatched, read.skipped], [2, 0]);
  const out = await readRows({ 1: pd }, read.paras);
  assert.deepEqual(out.filter((p) => p.detail).map((p) => [p.section, p.text]), [
    ["r3-4", "QQ bandits wait. QQ more of them."],
    ["r3-4", "(2) QQ sub-table line. QQ its second line."],
    ["r3-4", "(9) QQ another sub line. QQ its second line."],
    ["r6", "QQ ghosts. QQ more ghosts."],
  ], "a key that opens nothing keeps its own text");
  const named = rowsPage(
    run("QQ wolves:", 305, 100), run("QQ a pack.", 360, 100),
    run("QQ more wolves.", 305, 112),
    run("QQ sentry:", 305, 136), run("QQ invented figures.", 360, 136),
    run("QQ more figures.", 305, 148),
  );
  const byName = rollTableDetails(new Map([[1, named]]), { by: "name", regions: [NUMBER_REGION] }, gridBandParas(named, GRID, where), 1, "qq.table");
  assert.equal(byName.unmatched, 1);
  assert.deepEqual(byName.paras.filter((p) => p.detail).map((p) => p.section), ["r2", "r2"], "a run-in label matching no row stays in the open block");
});

t("paragraphs before the first opener are skipped; a region overlapping the rows is a compile error", () => {
  const pd = rowsPage(run("QQ loose text.", 305, 100), run("QQ loose more.", 305, 112), run("(2)", 305, 136), run("QQ text.", 325, 136), run("QQ more.", 305, 148));
  const read = rollTableDetails(new Map([[1, pd]]), { by: "number", regions: [NUMBER_REGION] }, gridBandParas(pd, GRID, where), 1, "qq.table");
  assert.deepEqual([read.skipped, read.unmatched, read.paras.filter((p) => p.detail).map((p) => p.section)], [1, 0, ["r2"]]);
  const clean = rowsPage(...numberColumn);
  assert.throws(
    () => rollTableDetails(new Map([[1, clean]]), { by: "number", regions: [{ page: 1, x0: 20, x1: 560, y0: 90, y1: 300 }] }, gridBandParas(clean, GRID, where), 1, "qq.table"),
    /overlaps the table's rows/,
  );
});

await ta("number openers inside one gap-less paragraph each start a paragraph of their own", async () => {
  // Every line 12pt apart: the paragraph builder sees one paragraph.
  const pd = rowsPage(
    run("(2)", 305, 100), run("QQ wolves prowl.", 325, 100),
    run("QQ more wolves.", 305, 112),
    run("(3-4)", 305, 124), run("QQ bandits wait.", 340, 124),
    run("QQ more bandits.", 305, 136),
    run("(6)", 305, 148), run("QQ ghosts wail.", 325, 148),
    run("QQ more ghosts.", 305, 160),
  );
  const read = rollTableDetails(new Map([[1, pd]]), { by: "number", regions: [NUMBER_REGION] }, gridBandParas(pd, GRID, where), 1, "qq.table");
  assert.deepEqual([read.unmatched, read.skipped], [0, 0]);
  const out = await readRows({ 1: pd }, read.paras);
  assert.deepEqual(out.filter((p) => p.detail).map((p) => [p.section, p.text]), [
    ["r2", "QQ wolves prowl. QQ more wolves."],
    ["r3-4", "QQ bandits wait. QQ more bandits."],
    ["r6", "QQ ghosts wail. QQ more ghosts."],
  ]);
});

await ta("name labels inside one gap-less paragraph each start a paragraph of their own", async () => {
  const pd = rowsPage(
    run("QQ wolves:", 305, 100), run("QQ a pack.", 360, 100),
    run("QQ more of them.", 305, 112),
    run("QQ bandits:", 305, 124), run("QQ a gang.", 365, 124),
    run("QQ more of them.", 305, 136),
    run("QQ ghosts:", 305, 148), run("QQ a haunt.", 360, 148),
    run("QQ more of them.", 305, 160),
  );
  const read = rollTableDetails(new Map([[1, pd]]), { by: "name", regions: [NUMBER_REGION] }, gridBandParas(pd, GRID, where), 1, "qq.table");
  const out = await readRows({ 1: pd }, read.paras);
  assert.deepEqual(out.filter((p) => p.detail).map((p) => [p.section, p.text]), [
    ["r2", "QQ wolves: QQ a pack. QQ more of them."],
    ["r3-4", "QQ bandits: QQ a gang. QQ more of them."],
    ["r6", "QQ ghosts: QQ a haunt. QQ more of them."],
  ]);
});

await ta("a number key printed before the open row inside a paragraph does not split it", async () => {
  const pd = rowsPage(
    run("(5)", 305, 100), run("QQ quiet times.", 325, 100),
    run("QQ more quiet.", 305, 112),
    run("(2)", 305, 124), run("QQ sub line.", 325, 124),
    run("QQ the end.", 305, 136),
  );
  const read = rollTableDetails(new Map([[1, pd]]), { by: "number", regions: [NUMBER_REGION] }, gridBandParas(pd, GRID, where), 1, "qq.table");
  assert.deepEqual([read.unmatched, read.skipped], [0, 0], "a key inside a paragraph that opens nothing is not counted");
  const out = await readRows({ 1: pd }, read.paras);
  assert.deepEqual(out.filter((p) => p.detail).map((p) => [p.section, p.text]), [
    ["r5", "QQ quiet times. QQ more quiet. (2) QQ sub line. QQ the end."],
  ]);
});

await ta("a die with no cell text is an error naming the die, unless the band keeps it empty", async () => {
  const pd = rowsPage(run("7", 32, 148));
  assert.throws(() => gridBandParas(pd, GRID, where), /grid row "7" on p\.1 has no cell text/);
  const rows = gridBandParas(pd, { ...GRID, keepEmpty: true }, where);
  const last = rows.at(-1);
  assert.equal(last.section, "r7");
  assert.equal(last.empty, true);
  assert.ok(rows.slice(0, -1).every((p) => !p.empty), "only the empty row is marked");
  const out = await readRows({ 1: pd }, rows);
  assert.deepEqual(out.at(-1), { type: "paragraph", section: "r7", empty: true, text: "" });
  const claimed = gridBandParas(pd, { ...GRID, keepEmpty: true, claimDie: true }, where);
  assert.equal(claimed.at(-1).empty, true, "a claimed die is not the row's text");
});

t("a centred die mirrors its cell's top line onto its bottom, whatever the cells' heights", () => {
  // Row 1's cell runs four lines with its die centred between the second and
  // third; row 2 is one line. A midpoint cut between the two dies would hand
  // row 1's last line to row 2; the mirror of row 1's top line about its die
  // is its fourth line. Authored bands say the same by hand.
  const pd = page(
    run("QQ one", 62, 100), run("QQ two", 62, 112), run("1", 32, 118), run("QQ three", 62, 124), run("QQ four", 62, 136),
    run("2", 32, 150), run("QQ five", 62, 150),
  );
  const text = (paras) => paras.map((p) => pd.items.filter((it) => it.x >= p.box.x0 && it.x <= p.box.x1 && it.y >= p.box.y0 && it.y <= p.box.y1 && it.x >= 60).map((it) => it.str).join(" "));
  const mirrored = gridBandParas(pd, { ...GRID, centerDies: true }, where);
  assert.deepEqual(mirrored.map((p) => p.section), ["r1", "r2"]);
  assert.deepEqual(text(mirrored), ["QQ one QQ two QQ three QQ four", "QQ five"]);
  const banded = gridBandParas(pd, { ...GRID, bands: [[95, 140], [145, 155]] }, where);
  assert.deepEqual(banded.map((p) => p.section), ["r1", "r2"]);
  assert.deepEqual(text(banded), ["QQ one QQ two QQ three QQ four", "QQ five"]);
  assert.throws(() => gridBandParas(pd, { ...GRID, bands: [[95, 155]] }, where), /band 1 \[95, 155\] on p\.1 holds 2 dice/);
  assert.throws(() => gridBandParas(pd, { ...GRID, bands: [[95, 140], [160, 170]] }, where), /band 2 .* holds 0 dice/);
});

await ta("centred dies cut an uneven column in order, read a fused die off its run, and err on a line left over", async () => {
  // Row 1-2 is three lines with its die on the middle one; row 3 is one line
  // whose die the printer fused with its text; row 4 is two lines with its
  // die between them.
  const column = [
    run("QQ a1", 62, 100), run("1-2", 32, 111), run("QQ a2", 62, 111), run("QQ a3", 62, 122),
    run("3 QQ b1", 32, 138),
    run("QQ c1", 62, 154), run("4", 32, 159.5), run("QQ c2", 62, 165),
  ];
  const pd = page(...column);
  const rows = gridBandParas(pd, { ...GRID, centerDies: true }, where);
  const out = await readRows({ 1: pd }, rows);
  assert.deepEqual(out.map((p) => [p.section, p.text]), [["r1-2", "QQ a1 QQ a2 QQ a3"], ["r3", "QQ b1"], ["r4", "QQ c1 QQ c2"]]);
  const lineMode = await readRows({ 1: pd }, gridBandParas(pd, GRID, where));
  assert.equal(lineMode[0].text, "QQ a2 QQ a3", "the die-line mode loses the line above the die");
  assert.equal(lineMode[1].text, "QQ b1 QQ c1", "and a fused die is a die in every mode");
  const stray = page(...column, run("QQ stray", 62, 190));
  assert.throws(() => gridBandParas(stray, { ...GRID, centerDies: true }, where), /a line at y190 on p\.1 follows the last row of the band ending at y200/);
  const unmirrored = page(run("QQ a1", 62, 100), run("1", 32, 111), run("QQ a2", 62, 111));
  assert.throws(() => gridBandParas(unmirrored, { ...GRID, centerDies: true }, where), /die "1" at y111 on p\.1 mirrors its top line y100 onto y122, where no line prints/);
});

await ta("the throw pattern reads the first <n>+, never a die's faces or a modifier", async () => {
  const pd = page(
    run("1d6+2 QQ, throw 11+ to QQ", 20, 100),
    run("QQ +2 bonus, 14+ QQ", 20, 200),
    run("QQ no target here", 20, 300),
  );
  const box = (y) => ({ x0: 0, x1: 400, y0: y - 3, y1: y + 3 });
  const cookbook = {
    schema: "acks-cookbook/3",
    entries: { "qq.throws": { kind: "kind.rolltable", fields: {
      a: { op: "value", page: 1, box: box(100), pattern: "throw" },
      b: { op: "value", page: 1, box: box(200), pattern: "throw" },
      c: { op: "value", page: 1, box: box(300), pattern: "throw" },
      d: { op: "value", page: 1, box: box(100), pattern: "int" },
    } } },
  };
  const node = await executeEntry(null, cookbook, {}, "qq.throws", { pageCache: new Map([[1, pd]]) });
  assert.deepEqual([node.fields.a, node.fields.b, node.fields.c], [11, 14, null]);
  assert.equal(node.fields.d, 1, "int reads the die count, which is why throw exists");
});

await ta("the rollTarget pattern reads the first number no die or modifier owns, with or without a +", async () => {
  const pd = page(
    run("QQ on a roll of a 4 on a d6, QQ", 20, 100),
    run("QQ on a 3 or 4 on a 1d6 QQ", 20, 200),
    run("QQ +2 QQ, 5+ on 1d6 QQ", 20, 300),
    run("QQ a d6 and nothing to reach", 20, 400),
  );
  const box = (y) => ({ x0: 0, x1: 400, y0: y - 3, y1: y + 3 });
  const cookbook = {
    schema: "acks-cookbook/3",
    entries: { "qq.chances": { kind: "kind.rolltable", fields: {
      a: { op: "value", page: 1, box: box(100), pattern: "rollTarget" },
      b: { op: "value", page: 1, box: box(200), pattern: "rollTarget" },
      c: { op: "value", page: 1, box: box(300), pattern: "rollTarget" },
      d: { op: "value", page: 1, box: box(400), pattern: "rollTarget" },
      e: { op: "value", page: 1, box: box(100), pattern: "throw" },
    } } },
  };
  const node = await executeEntry(null, cookbook, {}, "qq.chances", { pageCache: new Map([[1, pd]]) });
  assert.deepEqual([node.fields.a, node.fields.b, node.fields.c, node.fields.d], [4, 3, 5, null]);
  assert.equal(node.fields.e, null, "throw wants a +, which is why rollTarget exists");
});

await ta("a sideways grid keys its cells by the authored band key, and reads its header by column", async () => {
  const pd = page(
    run("Qa", 110, 88), run("Qb", 210, 88),
    run("Qq or qq", 10, 110), run("+", 110, 110), run("1", 116, 110), run("-2", 210, 110),
    run("Qx", 10, 130), run("0", 110, 130), run("3", 210, 130),
  );
  const cookbook = {
    schema: "acks-cookbook/3",
    entries: { "qq.grid": { kind: "kind.marketGrid", fields: {
      "grids.markets": {
        op: "grid", page: 1, transpose: true, box: { x0: 0, x1: 300, y0: 100, y1: 140 }, label: { x0: 0, x1: 90 },
        headerBand: { y0: 82, y1: 95 }, rowBands: [{ key: "qqKey", y0: 105, y1: 115 }, { y0: 125, y1: 135 }],
        cols: [{ key: "mkt1", x0: 100, x1: 190 }, { key: "mkt2", x0: 200, x1: 290 }],
      },
    } } },
  };
  const node = await executeEntry(null, cookbook, {}, "qq.grid", { pageCache: new Map([[1, pd]]) });
  const grid = node.fields["grids.markets"] ?? node.fields.grids?.markets;
  assert.deepEqual(grid.rows.map((r) => [r.key, r.cells]), [["mkt1", { qqKey: "+1", qx: "0" }], ["mkt2", { qqKey: "-2", qx: "3" }]],
    "a band's key names its property where it has one, the slugged label where it has none");
  assert.deepEqual(grid.header, { mkt1: "Qa", mkt2: "Qb" });
});

/* ------------------------------------------------------------------ */
/*  typed modifiers: gate arguments, rates, conjunctions, no numbers   */
/* ------------------------------------------------------------------ */

t("a gate's load and armour rung are read off the page into the gate, beside the kind the extraction ships", () => {
  const spec = {
    type: "modifier",
    target: "initiative",
    mode: "add",
    gate: { kind: "lightlyEquipped" },
    from: [
      { pattern: "\\+(\\d+)\\s*bonus\\s*to\\s*initiative" },
      { into: "gate.loadMax", pattern: "carrying\\s*(\\d+)\\s*stones?\\s*or\\s*less" },
      { into: "gate.armourMax", pattern: "wearing\\s*([^.]{0,80}?)\\s*,?\\s*and\\s*carrying" },
    ],
  };
  const [e] = materializeEffects(
    [spec],
    paras("While wearing medium armour, very light armour, or no armour, and carrying 7 stones or less, the character gains a +3 bonus to initiative."),
  );
  assert.deepEqual(e.gate, { kind: "lightlyEquipped", loadMax: 7, armourMax: "medium" });
  assert.deepEqual(e.value, { kind: "flat", flat: 3 });
  const [bare] = materializeEffects([spec], paras("While wearing no armour and carrying 2 stones or less, the character gains a +1 bonus to initiative."));
  assert.equal(bare.gate.armourMax, "unarmored", "'no armour' alone is the lowest rung");
  const [terse] = materializeEffects([spec], paras("If wearing heavy, very light or no armour and carrying 4 stones or less, the character gains a +1 bonus to initiative."));
  assert.equal(terse.gate.armourMax, "heavy", "the heaviest word of a clause that names the suit once");
  assert.deepEqual(
    materializeEffects([spec], paras("While wearing any armour and carrying 7 stones or less, the character gains a +3 bonus to initiative.")),
    [],
    "a clause that names no ladder word reads no rung, so no row",
  );
  assert.deepEqual(materializeEffects([spec], paras("While carrying 7 stones or less, the character gains a +3 bonus to initiative.")), [], "no clause on the page, no row");
  assert.deepEqual(materializeEffects([spec], []), [], "a bookless import carries no rung");
});
/** @typedef {{type?: string, mode?: string, gate?: Record<string, string>, from?: {into?: string}[], value?: {kind?: string, flat?: number}}} Spec */
/** Every effect the register's rows author, with the row it is on. */
function registerEffects() {
  const root = fileURLToPath(new URL("../../register/", import.meta.url));
  const files = fs.readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".json"));
  const rows = files.flatMap((f) => /** @type {{id: string, effects?: Spec[]}[]} */ (JSON.parse(fs.readFileSync(path.join(root, f), "utf8"))));
  return rows.flatMap((row) => (row.effects ?? []).map((spec) => ({ id: row.id, spec })));
}

t("every register gate ships its kind alone and reads its armour rung off the page", () => {
  const gated = registerEffects().filter(({ spec }) => spec.gate);
  const lightly = gated.filter((g) => g.spec.gate.kind === "lightlyEquipped");
  assert.equal(lightly.length, 9, "the nine rows that gate on the armour worn and the load carried");
  assert.deepEqual(gated.filter((g) => g.spec.gate.armourMax !== undefined).map((g) => g.id), [], "no register gate states a rung");
  const clauses = [
    "She is wearing medium armour, very light armour, or no armour, and carrying 5 stones or less encumbrance.",
    "If wearing medium, very light, or no armour, and carrying 5 stones or less encumbrance.",
    "While wearing medium armour or no armour and carrying 5 stones or less encumbrance.",
  ];
  for (const { id, spec } of lightly) {
    const loc = spec.from.find((l) => l.into === "gate.armourMax");
    assert.ok(loc, `${id}: a locator reads the rung`);
    for (const clause of clauses) {
      const [row] = materializeEffects([{ type: "modifier", gate: { kind: "lightlyEquipped" }, from: [loc] }], paras(clause));
      assert.equal(row?.gate.armourMax, "medium", `${id}: ${clause}`);
    }
  }
});
t("a gate locator that misses drops the whole effect, never a gate without its load", () => {
  const out = materializeEffects(
    [{ type: "modifier", target: "ac", gate: { kind: "lightlyEquipped" }, from: [{ pattern: "\\+(\\d+)\\s*bonus" }, { into: "gate.loadMax", pattern: "carrying\\s*(\\d+)\\s*stones" }] }],
    paras("A +2 bonus in any armour."),
  );
  assert.deepEqual(out, []);
});
t("a shared extraction object is never written through by a nested locator", () => {
  const gate = { kind: "lightlyEquipped" };
  const spec = { type: "modifier", target: "ac", gate, from: [{ pattern: "\\+(\\d+)" }, { into: "gate.loadMax", pattern: "(\\d+)\\s*stones" }] };
  materializeEffects([spec], paras("+1 up to 4 stones"));
  assert.deepEqual(gate, { kind: "lightlyEquipped" });
});
t("a per-level rate printed apart from its base is read from its own group, signed by the verb", () => {
  const [e] = materializeEffects(
    [{ type: "throw", roll: "1d20", rollType: "above", from: { as: "perLevel", perGroup: 2, perSign: -1, pattern: "throw\\s*of\\s*(\\d+)\\+[\\s\\S]*?reduces\\s*by\\s*(\\d+)\\s*per\\s*level" } }],
    paras("A throw of 16+ succeeds. The throw required reduces by 3 per level of experience."),
  );
  assert.deepEqual(e.value, { kind: "perLevel", base: 16, per: -3 });
});
t("no register extraction ships a number outside its locators", () => {
  const offenders = [];
  for (const { id, spec } of registerEffects()) {
    const { from: _f, note: _n, condition: _c, ...shape } = spec;
    // A zero a `set` writes cancels a figure; it reads nothing off the page.
    if (shape.mode === "set" && shape.value?.kind === "flat" && shape.value.flat === 0) delete shape.value;
    if (spec.type === "modifier" && /\d/.test(JSON.stringify(shape))) offenders.push(`${id}: ${JSON.stringify(shape)}`);
  }
  assert.deepEqual(offenders.filter((o) => /"(gate|value)"/.test(o)), [], "a modifier's gate and value come from the page");
});
t("one phrase naming two fields is two modifiers, one per conjunct", () => {
  const registers = JSON.parse(fs.readFileSync(new URL("../../cookbook/registers.json", import.meta.url), "utf8"));
  const out = effectScan(paras("The character gains a +3 bonus to surprise rolls and initiative rolls."), registers);
  const targets = out.filter((e) => e.type === "modifier").map((e) => e.target).sort();
  assert.deepEqual(targets, ["initiative", "surprise"]);
});

// Invented prose; the class and the proportion words are the scan's own vocabulary.
const borrowed = (sentence) => effectScan(paras(sentence), {}).filter((e) => e.type === "progressionAs");
t("a borrowed skill's fraction is read from its words into the pair, never the shorthand", () => {
  const [q] = borrowed("The skill is used as a thief of three-quarters his class level.");
  assert.deepEqual(q, { type: "progressionAs", as: "thief", atLevelNum: 3, atLevelDen: 4 });
  assert.ok(!("atLevel" in q), "a new row never carries the shorthand");
  const [h] = borrowed("The skill is used as a fighter of one half his level.");
  assert.deepEqual([h.as, h.atLevelNum, h.atLevelDen], ["fighter", 1, 2]);
});
t("a borrowed skill with no proportion is a whole level and stores no fraction", () => {
  const [w] = borrowed("The skill is used as thieves of their class level.");
  assert.deepEqual(w, { type: "progressionAs", as: "thief" });
});
t("a proportion the word table does not read drops the borrowed row", () => {
  assert.deepEqual(borrowed("The skill is used as a mage of seven-ninths his class level."), []);
});

/* ------------------------------------------------------------------ */
/*  conditions: read off the page, or a neutral label                  */
/* ------------------------------------------------------------------ */

// Invented prose; the label and its reference are the module's own words.
const LABEL = citeLabel("by speed", "QQ p.7");
t("a page-read condition arrives from the page and replaces the label", () => {
  const [e] = materializeEffects(
    [{ type: "modifier", target: "ac", mode: "add", condition: LABEL, conditionFrom: { pattern: "(while\\s*riding\\s*[^.]*)" }, from: { pattern: "\\+(\\d+)\\s*bonus" } }],
    paras("Riders gain a +2 bonus to armor class while riding a giant newt."),
  );
  assert.equal(e.condition, "while riding a giant newt");
  assert.equal(e.conditionFrom, undefined, "the locator does not ride into the world");
  assert.equal(e.value.flat, 2);
});
t("a condition locator that misses leaves the label and keeps the row", () => {
  const [e] = materializeEffects(
    [{ type: "modifier", target: "ac", mode: "add", condition: LABEL, conditionFrom: { pattern: "(while\\s*swimming[^.]*)" }, from: { pattern: "\\+(\\d+)\\s*bonus" } }],
    paras("Riders gain a +2 bonus to armor class while riding a giant newt."),
  );
  assert.equal(e.condition, LABEL);
  assert.equal(e.value.flat, 2);
});
t("a condition's groups join in order, and a clause keeps no leading capital", () => {
  assert.equal(
    locateCondition({ pattern: "(Any\\s*kin\\s*[^,]*),[\\s\\S]*?(while\\s*he\\s*[^.]*)", groups: [1, 2] }, "Any kin of the hero, all told, gain a bonus while he stands with them."),
    "any kin of the hero, while he stands with them",
  );
  assert.equal(locateCondition({ pattern: "(STR\\s*checks\\s*[^.]*)" }, "It aids STR checks made at dusk."), "STR checks made at dusk", "an acronym keeps its case");
});
t("a malformed, empty or overlong condition locator reads nothing and never throws", () => {
  assert.equal(locateCondition({ pattern: "([" }, "anything"), null);
  assert.equal(locateCondition({ pattern: "(nothing)?x" }, "x"), null);
  assert.equal(locateCondition({ pattern: "(a[\\s\\S]*)" }, `a${" word".repeat(80)}`), null);
  const [e] = materializeEffects([{ type: "capability", condition: LABEL, conditionFrom: { pattern: "([" } }], paras("anything"));
  assert.equal(e.condition, LABEL);
});
t("a roll's condition reads off the page beside its target", () => {
  const [r] = materializeRolls(
    [{ key: "dig", label: { pattern: "(dig a tunnel)" }, target: { pattern: "throw\\s*of\\s*(\\d+)\\+" }, condition: citeLabel("by method", "QQ p.7"), conditionFrom: { pattern: "(each\\s*attempt\\s*takes[^.]*?)\\s*and" } }],
    paras("To dig a tunnel, each attempt takes a full day and a throw of 9+."),
  );
  assert.deepEqual(r.target, { kind: "flat", flat: 9 });
  assert.equal(r.condition, "each attempt takes a full day");
});
const DIG = { key: "dig", label: { pattern: "(dig a tunnel)" }, target: { pattern: "throw\\s*of\\s*(\\d+)\\+" } };
const DIG_TIME = "(?:each\\s*attempt|a\\s*dig)\\s*takes\\s*(\\w+)\\s*(\\w+)";
t("a roll's duration reads off the page: the amount, the unit word and a TIME_UNITS key", () => {
  const [r] = materializeRolls(
    [{ ...DIG, durationFrom: { pattern: DIG_TIME, amount: 1, unit: 2 } }],
    paras("To dig a tunnel, each attempt takes three hours and a throw of 9+."),
  );
  assert.deepEqual(r.duration, { amount: 3, unit: "hours" });
  assert.deepEqual(r.target, { kind: "flat", flat: 9 });
});
t("a duration counts by an indefinite article and a singular unit word, and its flags are the spec's", () => {
  const read = (text, extra = {}) =>
    materializeRolls([{ ...DIG, durationFrom: { pattern: DIG_TIME, amount: 1, unit: 2, ...extra } }], paras(text))[0].duration;
  assert.deepEqual(read("To dig a tunnel, each attempt takes an hour and a throw of 9+."), { amount: 1, unit: "hours" });
  assert.deepEqual(read("To dig a tunnel, each attempt takes two rounds and a throw of 9+."), { amount: 2, unit: "rounds" });
  assert.deepEqual(read("To dig a tunnel, each attempt takes one turn and a throw of 9+.", { flags: "" }), { amount: 1, unit: "turns" });
  assert.equal(read("To dig a tunnel, Each attempt takes one turn and a throw of 9+.", { flags: "" }), undefined, "no `i` flag, no match");
});
t("a duration locator that misses, reads no amount or names an unknown unit leaves the roll standing without one", () => {
  const run = (text, durationFrom) => materializeRolls([{ ...DIG, durationFrom }], paras(text));
  const text = "To dig a tunnel, each attempt takes some days and a throw of 9+.";
  for (const durationFrom of [
    { pattern: "(\\d+)\\s*(\\w+)\\s*per\\s*attempt", amount: 1, unit: 2 }, // misses
    { pattern: DIG_TIME, amount: 1, unit: 2 }, // "some" is no amount
    { pattern: "takes\\s*(\\w+)\\s*(\\w+)", amount: 2, unit: 1 }, // swapped groups
    { pattern: "([", amount: 1, unit: 2 }, // malformed
    { pattern: DIG_TIME }, // no group numbers
  ]) {
    const [r, ...more] = run(text, durationFrom);
    assert.equal(more.length, 0);
    assert.equal(r.target.flat, 9, "the roll stands");
    assert.equal("duration" in r, false);
  }
  const [r] = run("To dig a tunnel, each attempt takes two fortnights and a throw of 9+.", { pattern: DIG_TIME, amount: 1, unit: 2 });
  assert.equal("duration" in r, false, "an unknown unit word states no time");
  assert.equal(r.target.flat, 9, "and the roll stands");
  assert.equal(locateDuration({ pattern: DIG_TIME, amount: 1, unit: 2 }, "a dig takes zero hours"), null, "a zero amount states no time");
  assert.equal(locateDuration({ pattern: DIG_TIME, amount: 1, unit: 2 }, ""), null);
});
t("a spec's secrecy passes to the roll as written, and a spec that states none leaves the roll without one", () => {
  const [secret, plain] = materializeRolls(
    [{ ...DIG, secrecy: "secret" }, { ...DIG, key: "dig2" }],
    paras("To dig a tunnel, each attempt takes an hour and a throw of 9+."),
  );
  assert.equal(secret.secrecy, "secret");
  assert.equal("secrecy" in plain, false);
});
t("a time phrase refused in a field points at durationFrom", () => {
  assert.match(fieldProblem("condition", "takes three hours"), /durationFrom/);
});
await ta("an effects frame is read by the extraction's locators and is not the entry's prose", async () => {
  const pd = page(run("The stance grants the listed bonus.", 40, 50), run("Stance of the Heron +3 to initiative", 40, 120));
  const cookbook = {
    schema: "acks-cookbook/3",
    entries: {
      "qq.stance": {
        kind: "kind.proficiency",
        fields: {
          description: { op: "text", page: 1, paras: [{ box: { x0: 30, x1: 400, y0: 40, y1: 60 } }] },
          effectsText: { op: "text", page: 1, paras: [{ box: { x0: 30, x1: 400, y0: 110, y1: 130 } }] },
          effects: { op: "effects", specs: [{ type: "modifier", target: "initiative", mode: "add", gate: { kind: "specializedStyle", style: "single" }, from: { pattern: "heron\\s*([+-]?\\d+)\\s*to\\s*initiative" } }] },
        },
      },
    },
  };
  const node = await executeEntry(null, cookbook, {}, "qq.stance", { pageCache: new Map([[1, pd]]) });
  assert.equal(node.fields.effects?.[0]?.value?.flat, 3);
  assert.equal(node.fields.effectsText, undefined, "the frame leaves the result");
  assert.ok(node.fields.description.every((p) => !/heron/i.test(p.text)), "the frame is not description");
});
t("every shipped condition is a scope's own word or two, or a neutral label with its page", () => {
  const offenders = [];
  for (const file of ["powers", "proficiencies", "skills"]) {
    const cb = JSON.parse(fs.readFileSync(new URL(`../../cookbook/${file}.json`, import.meta.url), "utf8"));
    for (const [id, entry] of Object.entries(cb.entries ?? {})) {
      for (const spec of [...(entry.fields?.effects?.specs ?? []), ...(entry.fields?.rolls?.specs ?? [])]) {
        if (conditionProblem(spec.condition)) offenders.push(`${id}: ${spec.condition}`);
        if (spec.conditionFrom && !spec.condition) offenders.push(`${id}: a locator with no label to fall back on`);
        if (isConditionLabel(spec.condition) && bareLabel(spec.condition) === spec.condition) offenders.push(`${id}: label "${spec.condition}" ships without its page`);
      }
    }
  }
  assert.deepEqual(offenders, []);
  assert.ok(CONDITION_LABELS.every((l) => l.split(" ").length <= 4), "a label names a kind and states nothing");
});
t("a restriction, a consequence and a face note read off the page; a miss keeps the label and the row", () => {
  const prose = paras("A wader may try once per tide while the moon is up. On a natural 1, the waders lose their boots. The wader hums softly as he goes.");
  const specs = [
    { type: "limitation", restriction: citeLabel("a use limit", "QQ p.7", "restriction"), restrictionFrom: { pattern: "(once\\s*per\\s*tide[^.]*)" } },
    { type: "outcome", trigger: "naturalBand", consequence: citeLabel("a mishap", "QQ p.7", "consequence"), consequenceFrom: { pattern: "1\\s*,\\s*(the\\s*waders[^.]*)" }, from: { into: "naturalMax", pattern: "natural\\s*(\\d+)" } },
    { type: "capability", noteFrom: { pattern: "(hums\\s*softly[^.]*)" } },
    { type: "limitation", restriction: citeLabel("a retry limit", "QQ p.7", "restriction"), restrictionFrom: { pattern: "(twice\\s*per\\s*tide)" } },
  ];
  const [use, mishap, face, missed] = materializeEffects(specs, prose);
  assert.equal(use.restriction, "once per tide while the moon is up");
  assert.equal(mishap.consequence, "the waders lose their boots");
  assert.equal(mishap.naturalMax, 1);
  assert.equal(face.note, "hums softly as he goes");
  assert.equal(missed.restriction, "a retry limit (QQ p.7)", "a miss keeps the cited label");
  for (const e of [use, mishap, face, missed]) for (const f of CLAUSE_FIELDS) assert.equal(e[`${f}From`], undefined, `${f}From does not ride into the world`);
});
t("only a field's own labels are cited, and the lint refuses a long phrase in a labelled field", () => {
  assert.equal(citeLabel("a mishap", "QQ p.7", "consequence"), "a mishap (QQ p.7)");
  assert.equal(citeLabel("a mishap", "QQ p.7"), "a mishap", "a consequence label is not a condition label");
  assert.equal(fieldProblem("restriction", "a sense limit (QQ p.7)"), null);
  assert.equal(fieldProblem("consequence", "a fall"), null, "two words ship as is");
  assert.ok(fieldProblem("consequence", "the waders lose their boots"));
  assert.ok(fieldProblem("restriction", "once per tide while the moon is up"));
});
t("a note carries no figure outside a page reference, and no TODO", () => {
  assert.equal(noteProblem("Read by the limit check (QQ p.7); the Campaigns chapter holds the rest."), null);
  assert.equal(noteProblem("A second printing reprints it (its p.57)."), null);
  assert.ok(noteProblem("Replaces the 9+ throw."));
  assert.ok(noteProblem("TODO: a primitive for this."));
  assert.equal(noteProblem("II, the path deepens"), null, "a tier numeral is not a figure");
});
t("an amount plus a unit of time is refused in a labelled field and in a note, at any length", () => {
  assert.ok(fieldProblem("condition", "three rounds"), "two words that state a duration are not a scope name");
  assert.ok(fieldProblem("condition", "a turn"));
  assert.ok(fieldProblem("restriction", "10-minute"));
  assert.ok(noteProblem("Lasts two turns on the module's side."), "a number word and a unit is an invented figure");
  assert.ok(noteProblem("Lasts half an hour (QQ p.7)."));
  assert.equal(noteProblem("Tracks uses per day."), null, "a frequency has no amount");
  assert.equal(fieldProblem("restriction", "per day"), null, "two words with no amount pass as a scope name");
  assert.equal(fieldProblem("condition", "around"), null, "a word holding a unit is not a unit");
  assert.equal(noteProblem("The module tracks uses per day, around the table (QQ p.7)."), null);
  assert.equal(fieldProblem("condition", citeLabel("by speed", "QQ p.7")), null, "a cited label passes");
});
t("every shipped restriction and consequence is a word or two or a cited label, and no note carries a figure or a TODO", () => {
  const offenders = [];
  for (const file of ["powers", "proficiencies", "skills"]) {
    const cb = JSON.parse(fs.readFileSync(new URL(`../../cookbook/${file}.json`, import.meta.url), "utf8"));
    for (const [id, entry] of Object.entries(cb.entries ?? {})) {
      for (const spec of [...(entry.fields?.effects?.specs ?? []), ...(entry.fields?.rolls?.specs ?? [])]) {
        for (const field of ["restriction", "consequence"]) {
          if (fieldProblem(field, spec[field])) offenders.push(`${id}: ${spec[field]}`);
          if (isLabel(spec[field], field) && bareLabel(spec[field]) === spec[field]) offenders.push(`${id}: label "${spec[field]}" ships without its page`);
        }
        if (noteProblem(spec.note)) offenders.push(`${id}: ${spec.note}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
  assert.ok([...RESTRICTION_LABELS, ...CONSEQUENCE_LABELS].every((l) => l.split(" ").length <= 4), "a label names a kind and states nothing");
});

await ta("a display heading is located by the key of its letters and ships as a heading op", async () => {
  const head = (str, x, y, w) => ({ ...run(str, x, y, w), h: 14 });
  // Two heads in one column, set in capitals, with prose under the first.
  const pd = page(head("QQ ZORBLE", 40, 100, 120), run("QQ prose under it.", 40, 120), head("QQ BRAMBLE", 40, 300, 120));
  const heads = [{ text: "QQ ZORBLE", y: 100, col: 0 }, { text: "QQ BRAMBLE", y: 300, col: 0 }];
  const boxesOf = (a) => [{ x0: 35, x1: 300, y0: a.y - 16, y1: a.y + 6 }];
  const hit = displayHeadByHash(pd, heads, boxesOf, printKey("qq bramble"), 1);
  assert.equal(hit.head, heads[1], "the head whose box reads back to the key");
  assert.equal(hit.name.op, "heading");
  assert.equal(hit.name.hash, printKey("QQ BRAMBLE"));
  assert.equal(hit.name.caps, true, "a line set in capitals says its case carries nothing");
  assert.ok(!JSON.stringify(hit.name).includes("BRAMBLE"), "the instruction ships no word of the heading");
  assert.equal(displayHeadByHash(pd, heads, boxesOf, printKey("qq absent"), 1), null, "no head answers, no anchor");
  // The shipped instruction reads the same words back under the executor.
  const cookbook = { schema: "acks-cookbook/3", entries: { "qq.def": { kind: "kind.proficiency", fields: { name: hit.name } } } };
  const node = await executeEntry(null, cookbook, {}, "qq.def", { pageCache: new Map([[1, pd]]) });
  assert.equal(node.fields.name.ok, true);
  assert.equal(node.fields.name.title, "QQ BRAMBLE");
  assert.equal(node.fields.name.caps, true);
  // A heading that wraps is found by the box over both lines.
  const wrapped = page(head("QQ GRIM", 40, 100, 80), head("QQ HOLLOW", 40, 114, 90));
  const wrapHeads = [{ text: "QQ GRIM", y: 100, col: 0 }, { text: "QQ HOLLOW", y: 114, col: 0 }];
  const twoLines = (a) => [{ x0: 35, x1: 300, y0: a.y - 4, y1: 120 }, { x0: 35, x1: 300, y0: a.y - 4, y1: a.y + 4 }];
  assert.equal(displayHeadByHash(wrapped, wrapHeads, twoLines, printKey("qq grim qq hollow"), 1)?.head, wrapHeads[0]);
});

await ta("a monster's encounter, lair and notes sections are never scanned for its mechanics", async () => {
  const registers = JSON.parse(fs.readFileSync(new URL("../../cookbook/registers.json", import.meta.url), "utf8"));
  // Three invented paragraphs on one page: the creature's own modifier phrase,
  // a line with no mechanic, and a different modifier phrase in the last one.
  const pd = page(
    run("The creature gains a +1 bonus to surprise rolls.", 40, 100, 300),
    run("Nothing mechanical is printed here at all.", 40, 140, 300),
    run("The creature gains a +1 bonus to initiative rolls.", 40, 200, 300),
  );
  const box = (y) => ({ x0: 35, x1: 400, y0: y - 6, y1: y + 10 });
  const read = async (kind, lastSection) => {
    const description = {
      op: "text",
      page: 1,
      paras: [{ box: box(100), section: "combat" }, { box: box(140), section: "combat" }, { box: box(200), section: lastSection }],
    };
    const cookbook = { schema: "acks-cookbook/3", entries: { "qq.thing": { kind, name: "QQ", fields: { description } } } };
    return executeEntry(null, cookbook, registers, "qq.thing", { pageCache: new Map([[1, pd]]) });
  };
  const targets = (node) => (node.fields.effects ?? []).map((e) => e.target).sort();
  assert.deepEqual(targets(await read("kind.monster", "combat")), ["initiative", "surprise"], "a monster's own sections are scanned");
  for (const section of ["encounter", "lair", "notes"]) {
    const node = await read("kind.monster", section);
    assert.deepEqual(targets(node), ["surprise"], `the ${section} paragraph's phrase is not read; the ordinary paragraph's is`);
    assert.equal(node.fields.description.length, 3, "the section's text is still in the description");
  }
  assert.deepEqual(targets(await read("kind.proficiency", "encounter")), ["initiative", "surprise"], "a kind that is not a monster scans every section");
});

/* ------------------------------------------------------------------ */
/*  a monster's register extraction: the gated light modifier              */
/* ------------------------------------------------------------------ */

const LIGHT_PROSE = "Quuxlings flinch from open sun. Their blows land poorly while it shines: -3 on attack throws.";
/** The extraction row a light-sensitive creature's register entry ships: structure and a locator, no figure. */
const LIGHT_SPEC = {
  type: "modifier", target: "attackThrow", mode: "add",
  gate: { kind: "light", light: "daylight" },
  condition: "in some light (QQ p.1)",
  onMiss: "blank",
  from: { pattern: "flinch\\s*from\\s*open\\s*sun[\\s\\S]{0,120}?(-\\s*\\d+)\\s*on\\s*attack\\s*throws" },
};
/** One invented monster entry read through the executor, with the given effects extraction (none when omitted). */
const readMonster = async (prose, specs, registers = {}) => {
  const pd = page(run(prose, 40, 100, 400));
  const description = { op: "text", page: 1, paras: [{ box: { x0: 35, x1: 500, y0: 94, y1: 110 }, section: "combat" }] };
  const fields = { description, ...(specs ? { effects: { op: "effects", specs } } : {}) };
  const cookbook = { schema: "acks-cookbook/3", entries: { "qq.quuxling": { kind: "kind.monster", name: "Quuxling", cite: "QQ p.1", fields } } };
  return executeEntry(null, cookbook, registers, "qq.quuxling", { pageCache: new Map([[1, pd]]) });
};

await ta("a monster's extraction reads the printed figure into a light-gated modifier row", async () => {
  const node = await readMonster(LIGHT_PROSE, [LIGHT_SPEC]);
  assert.equal(node.effectsFrom, "recipe");
  assert.equal(node.fields.effects.length, 1);
  const [row] = node.fields.effects;
  assert.deepEqual(row.value, { kind: "flat", flat: -3 }, "the figure is the page's, read at import");
  assert.equal(row.target, "attackThrow");
  assert.deepEqual(row.gate, { kind: "light", light: "daylight" });
  assert.equal(row.condition, "in some light (QQ p.1)");
  assert.ok(!("onMiss" in row), "onMiss never reaches the result");
  assert.ok(!("unread" in row));
});

await ta("a locator that misses leaves the row's value blank and keeps its gate", async () => {
  const node = await readMonster("Quuxlings are fond of dusk.", [LIGHT_SPEC]);
  const [row] = node.fields.effects;
  assert.ok(row, "onMiss blank keeps the row");
  assert.equal(row.value, undefined, "no figure stands in for the unread one");
  assert.deepEqual(row.unread, ["value"]);
  assert.deepEqual(row.gate, { kind: "light", light: "daylight" });
});

const { bindMonster } = await import("../../scripts/importer/importing.mjs");
globalThis.game = { i18n: { localize: (key) => key } };

await ta("bindMonster carries an extraction's rows on one ability item that holds the page reference", async () => {
  const node = await readMonster(LIGHT_PROSE, [LIGHT_SPEC]);
  const abilities = bindMonster(node).items.filter((i) => i.type === "ability");
  assert.equal(abilities.length, 1, "one embedded ability, however many rows");
  const [item] = abilities;
  assert.equal(item.name, "ACKS-IMPORTER.monster.extractionAbility", "named from a lang key");
  assert.equal(item.flags["acks-extras"].cookbook.cite, "QQ p.1");
  assert.equal(item.flags["acks-extras"].extras.effectsFrom, "recipe");
  assert.deepEqual(item.flags["acks-extras"].extras.effects, node.fields.effects);
});

await ta("a scan's guessed effects stay unbound on a creature", async () => {
  const registers = JSON.parse(fs.readFileSync(new URL("../../cookbook/registers.json", import.meta.url), "utf8"));
  const node = await readMonster("The creature gains a +1 bonus to surprise rolls.", null, registers);
  assert.equal(node.effectsFrom, "scan");
  assert.ok(node.fields.effects?.length, "the scan read a row");
  assert.deepEqual(bindMonster(node).items.filter((i) => i.type === "ability"), [], "and none of it is bound");
});

/* ---------------- the magic-item kind's two header locators ---------------- */

const MAGIC_KIND = JSON.parse(fs.readFileSync(new URL("../../register/_kinds/magicItem.json", import.meta.url), "utf8"));
/** The figures the kind's locators find in one paragraph: `{field: amount}`. */
const magicFigures = (text) => Object.fromEntries(materializeEffects(MAGIC_KIND.values, [text]).map((v) => [v.field, v.amount]));

t("the magic-item locators read a thousands figure and a decimal one", () => {
  assert.deepEqual(magicFigures("Base Cost: 1,250gp. A cord of knots. Apparent Value 40gp."), { baseCostGp: 1250, apparentValueGp: 40 });
  assert.deepEqual(magicFigures("Base Cost 0.5 gp: a pinch. Apparent Value 2.25gp."), { baseCostGp: 0.5, apparentValueGp: 2.25 });
});

t("a figure with no unit is absent, and so is one in another unit", () => {
  assert.deepEqual(magicFigures("Base Cost 300. Apparent Value 40gp."), { apparentValueGp: 40 });
  assert.deepEqual(magicFigures("Base Cost 300 sp. Apparent Value 40 gp."), { apparentValueGp: 40 });
  assert.deepEqual(magicFigures("Base Cost: 90gp. Apparent Value as the thing imitated."), { baseCostGp: 90 });
});

t("the first label wins over a later one", () => {
  assert.deepEqual(magicFigures("Base Cost 100gp: first. Base Cost 900gp: a variant. Apparent Value 5gp. Apparent Value 7gp."), { baseCostGp: 100, apparentValueGp: 5 });
});

t("the labels are told with the whitespace extraction welds away", () => {
  assert.deepEqual(magicFigures("BaseCost 70gp: x. ApparentValue 3gp."), { baseCostGp: 70, apparentValueGp: 3 });
});

/* A conversion rename to two alternatives, looked up in a table (invented names). */
const renaming = (rows) => ({
  tables: {
    conversion: { "Old Glimmer": { category: "monster", status: "renamed", to: "Glimmer or Hush Ward" }, "Old Lantern": { category: "monster", status: "renamed", to: "Lantern Ward" } },
    creature: rows,
  },
});

t("a two-alternative rename takes the one alternative the table holds, completed with the shared words", () => {
  const row = lookup(renaming({ "Glimmer Ward": { ref: "mm.glimmerWard" } }), "creature", "Old Glimmer", []);
  assert.deepEqual(row, { text: "Old Glimmer", ref: "mm.glimmerWard", convertedFrom: "Old Glimmer", convertedTo: "Glimmer Ward" });
  const last = lookup(renaming({ "Hush Ward": { ref: "mm.hushWard" } }), "creature", "Old Glimmer", []);
  assert.equal(last.ref, "mm.hushWard");
  assert.equal(last.convertedTo, "Hush Ward");
});

t("with both alternatives held the rename is left unresolved and names them", () => {
  const row = lookup(renaming({ "Glimmer Ward": { ref: "mm.glimmerWard" }, "Hush Ward": { ref: "mm.hushWard" } }), "creature", "Old Glimmer", []);
  assert.deepEqual(row, { text: "Old Glimmer", conversion: "renamed", convertedTo: "Glimmer or Hush Ward", alternatives: ["Glimmer Ward", "Hush Ward"] });
});

t("with neither alternative held the rename resolves to its status, and a whole target still wins", () => {
  assert.deepEqual(lookup(renaming({}), "creature", "Old Glimmer", []), { text: "Old Glimmer", conversion: "renamed", convertedTo: "Glimmer or Hush Ward" });
  const whole = lookup(renaming({ "Glimmer or Hush Ward": { ref: "mm.both" }, "Hush Ward": { ref: "mm.hushWard" } }), "creature", "Old Glimmer", []);
  assert.equal(whole.ref, "mm.both");
  assert.equal(lookup(renaming({ "Lantern Ward": { ref: "mm.lantern" } }), "creature", "Old Lantern", []).ref, "mm.lantern");
});

t("a passage reads without its cuts, and a cut that drifted off its words is named", () => {
  const printed = [{ text: "The well is deep (old 12). Mind the rope." }, { text: "Old block" }, { text: "Gold lies here." }];
  assert.deepEqual(withoutCuts(printed, [[0, 16, 25], [0, 26, 41], [1]]).map((p) => p.text), ["The well is deep.", "Gold lies here."]);
  assert.deepEqual(cutProblems([[0, 16, 25], [0, 26, 41], [1]], printed), []);
  assert.equal(cutProblems([[0, 5, 16], [0, 10, 20], [2, 0, 99], [7]], printed).length, 4);
});

t("a component is read whichever way its bracket is printed, and one told in no figure is left", () => {
  const read = (/** @type {string} */ text) => spoilsIn(text).map(({ name, weight6, cost, effects }) => [name, weight6, cost, effects]);
  assert.deepEqual(read("yields: • tail (1 2/6 st, 1,200gp, dim lamp, ward (cold)) • paw (2 stone, 9gp, hush) • crest (7gp, 3 st, hum)"),
    [["tail", 8, 1200, "dim lamp, ward (cold)"], ["paw", 12, 9, "hush"], ["crest", 18, 7, "hum"]]);
  assert.deepEqual(read("• eye (1 st, 5gp, hush, dim lamp • ear (4 2/6, 6gp, hum) • shin (3/26 st, 7gp, hum If not sold, a shin keeps (a day)."),
    [["eye", 6, 5, "hush, dim lamp"], ["ear", 26, 6, "hum"], ["shin", 20, 7, "hum"]]);
  assert.deepEqual(read("• rib (1 1/3 st, 8gp, hum) Lamp elders can also be harvested for a glow sac (4gp, all lamps). • seed (hum, hush, 3gp)"),
    [["rib", 8, 8, "hum"], ["glow sac (Lamp elders)", 0, 4, "all lamps"], ["seed", 0, 3, "hum, hush"]]);
  assert.deepEqual(read("• ash (1 to 2 st, 5 to 9gp, hum) • gill (10 per 1 st, 6gp, hum) Its venom can be drawn (250gp, onset 1 turn, 2d6 damage) with doses (5gp, 1/6 st each)"), []);
});

t("a locator's straight apostrophe reads the curly one a page prints", () => {
  const specs = [{ field: "strike", from: { into: "save.category", pattern: "a lamp's sting.{0,20}?(Death) sav" } }];
  assert.deepEqual(materializeEffects(specs, ["Hurt by a lamp’s sting, make a Death save."]).map((row) => /** @type {{save: unknown}} */ (row).save), [{ category: "death" }]);
});

console.log(`\n${n} tests passed`);
