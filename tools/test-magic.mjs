/**
 * Offline tests for the magic vocabulary (`scripts/lib/magic-vocab.mjs`) and
 * the seams that share it: the lang file, the monsters feature's `USAGE`, the
 * importer's frequency scan and the effect-type domains. Foundry-free; every
 * fixture sentence below is invented, so this file carries no book content.
 *
 * Usage: node tools/test-magic.mjs
 */
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import { holding, passed, putBack, tally, test as t, testAsync as ta, until } from "./suite.mjs";
import { plainFields } from "./foundry-mock.mjs";
import { readFileSync } from "node:fs";
import * as V from "../scripts/lib/vocab.mjs";
import { MAGIC_VOCAB, REGISTER_KEY, SPELL_LIKE_FREQ, printedFrequencyText, vocabChoices, vocabLabel } from "../scripts/lib/magic-vocab.mjs";
import { USAGE } from "../scripts/monsters/config.mjs";
import { effectScan, frequencyOf, frequencyTextOf, frequencyFieldsOf, FREQ } from "../scripts/importer/executor.mjs";
import { splitSpellNames, titleIndex, scanMonsterSpells, castsAsClass, castSourceOf, levelUnder } from "../scripts/magic/spell-names.mjs";
import { slotsFromCells, coreSlotsPatch, slotsOfSystem, drawRepertoire } from "../scripts/magic/repertoire.mjs";
import {
  parseRangeLine, parseDurationLine, displayRange, displayDuration, coreFieldsFrom, traditionLabel, spellTraditions, spellDedupeKey,
  splitList, parseStatBlock, spellFromStat, reversedNameFrom, headingCase, retiredWith,
} from "../scripts/magic/spell-logic.mjs";
import { describeSpellEffect, effectRowView } from "../scripts/magic/describe.mjs";
import { BUILD_PARTS, levelOfPoints, priceBuild, roundEven } from "../scripts/magic/spell-cost.mjs";
import { PIECES, WRITTEN, applyBuild, composeSpell, likeNumbers, variantsOf } from "../scripts/magic/spell-pieces.mjs";
import { offLimits } from "../scripts/magic/spell-limits.mjs";
import { TABLE_EXTRACTIONS } from "../scripts/importer/table-extractions.mjs";
import { areaExtent } from "../scripts/magic/cast-area.mjs";
import { corruptionKindOf, corruptionShown, corruptionTip } from "../scripts/magic/spell-corruption.mjs";
import { DISTANCE_UNITS as SCENE_UNITS } from "../scripts/lib/distance-units.mjs";
import { castDuration, NONE } from "../scripts/magic/cast-duration.mjs";
import { spellEffectData, spellEffectOf, newCastId } from "../scripts/magic/spell-effect.mjs";
import { MAGIC_LIGHT_CHANGE_KEYS } from "../scripts/lib/light.mjs";
import { isSummonSpell, summonOptionsOf, libraryTwin, resolveSummonRef, SUMMONING_TYPE } from "../scripts/magic/summon-spell.mjs";
import { ENGLISH, listWord } from "./lang-mock.mjs";
import * as monsterConfig from "../scripts/monsters/config.mjs";
import * as classConstants from "../scripts/classes/constants.mjs";
import * as choiceSpec from "../scripts/lib/choice-spec.mjs";
import * as maneuvers from "../scripts/equipment/overlays/maneuvers.mjs";
import * as timeUnit from "../scripts/lib/time-unit.mjs";
import { TIME_COUNTS, TURN_SECONDS, ROUND_SECONDS } from "./time-unit-fixture.mjs";
import { recognisersOf, sameOrder, sensedOf, signatureOf, tracesOf, withTraces } from "../scripts/magic/signature.mjs";

const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
const ENUM_PART = ".enum.";
/** How deep a list stands under the modules that export it. */
const LIST_DEPTH = 5;
/** Enum words read outside an exported list: a schema's own choices, an award's kind and a conversion's tooltip. */
const READ_ELSEWHERE = /\.(?:resourceAction|awardKind|conversionTip)\./u;

/* ------------------------------------------------------------------ */
/*  The vocabulary and its lang keys                                   */
/* ------------------------------------------------------------------ */

t("every member of a list has a lang string, and every enum lang key names a member", () => {
  // With no client a label reads as its key; a list nested in another (the picks) is walked too.
  /** @type {Set<string>} */
  const asked = new Set();
  const walk = (/** @type {unknown} */ value, /** @type {number} */ depth) => {
    if (!value || typeof value !== "object") return;
    if ("label" in value && typeof value.label === "string" && value.label.includes(ENUM_PART)) asked.add(value.label);
    else if (depth) for (const inner of Object.values(value)) walk(inner, depth - 1);
  };
  walk([V, monsterConfig, classConstants, choiceSpec, maneuvers], LIST_DEPTH);
  assert.deepEqual([...asked].filter((full) => !ENGLISH.get(full)?.trim()), [], "members without a lang string");
  const orphans = [...ENGLISH.keys()]
    .filter((k) => k.includes(ENUM_PART) && !asked.has(k) && !READ_ELSEWHERE.test(k));
  assert.deepEqual(orphans, [], "lang keys without a member");
});

t("every family is frozen, labelled, and reachable through vocab.mjs", () => {
  const exported = new Set(Object.values(V));
  for (const [family, members] of Object.entries(MAGIC_VOCAB)) {
    assert.ok(Object.isFrozen(members), `${family} is frozen`);
    assert.ok(exported.has(members), `${family} is re-exported from vocab.mjs`);
    for (const [key, m] of Object.entries(members)) {
      assert.ok(typeof m.label === "string" && m.label.trim(), `${family}.${key} carries a label`);
    }
  }
  assert.equal(V.vocabLabel, vocabLabel);
  assert.equal(V.SPELL_LIKE_FREQ, SPELL_LIKE_FREQ);
});

t("vocabLabel is the client's string, and the key under Node", () => {
  assert.equal(vocabLabel("spellType", "blast"), "ACKS-LIB.enum.spellType.blast");
  assert.equal(vocabLabel("spellType", ""), "");
  assert.equal(vocabLabel("spellType", null), "");
  assert.equal(vocabLabel("spellType", "unknownKey"), "unknownKey");
  assert.equal(vocabLabel("noSuchFamily", "x"), "x");
  holding(globalThis, { game: {
    i18n: { localize: (k) => `L:${k}` },
  } }, () => {
    assert.equal(vocabLabel("spellType", "blast"), "L:ACKS-LIB.enum.spellType.blast");
    const choices = vocabChoices("saveEffect");
    assert.deepEqual(Object.keys(choices), Object.keys(MAGIC_VOCAB.saveEffect));
    assert.deepEqual(vocabChoices("noSuchFamily"), {});
  });
});

// From here a list reads its English words, as it does in a client.
Object.assign(globalThis, { game: { i18n: { localize: listWord } } });

/* ------------------------------------------------------------------ */
/*  One frequency vocabulary                                           */
/* ------------------------------------------------------------------ */

/**
 * Every phrase one frequency anchor reads, spelled out from the anchor
 * itself: `\b` dropped, each `(?:a|b)` group fanned out, the top-level
 * alternatives split. The printed wordings this file feeds the scan are the
 * anchors' own, so no phrase is written here.
 */
const phrasesOf = (re) => {
  let forms = [re.source.replaceAll("\\b", "")];
  for (;;) {
    const next = forms.flatMap((f) => {
      const g = /\(\?:([^()]*)\)/.exec(f);
      return g ? g[1].split("|").map((alt) => f.slice(0, g.index) + alt + f.slice(g.index + g[0].length)) : [f];
    });
    if (next.length === forms.length && next.every((f, i) => f === forms[i])) break;
    forms = next;
  }
  return forms.flatMap((f) => f.split("|"));
};
const anchorOf = (key) => FREQ.find(([, k]) => k === key)[0];
const PRINTED = Object.keys(SPELL_LIKE_FREQ).filter((k) => SPELL_LIKE_FREQ[k].printed);
const printedPhrase = (key) => phrasesOf(anchorOf(key))[0];

t("the monsters USAGE table is the shared frequency vocabulary and carries every frequency key", () => {
  assert.equal(USAGE, SPELL_LIKE_FREQ);
  for (const k of ["atWill", "perRound", "perTurn", "perHour", "perDay", "perWeek", "perMonth", "perSeason", "perYear", "byLevel"]) {
    assert.ok(k in USAGE, `USAGE carries key ${k}`);
  }
  for (const [k, m] of Object.entries(SPELL_LIKE_FREQ)) assert.equal("factor" in m, false, `${k} carries no printed factor`);
});

t("the three printed frequencies are neutral members whose wording is the book's", () => {
  assert.deepEqual(PRINTED, ["printedFreq1", "printedFreq2", "printedFreq3"]);
  for (const k of PRINTED) {
    assert.match(SPELL_LIKE_FREQ[k].label, /^Printed frequency \d \(from the book\)$/);
    assert.equal(lang[`ACKS-LIB.enum.spellLikeFreq.${k}`], SPELL_LIKE_FREQ[k].label, `${k} lang label matches`);
  }
});

t("the importer's frequency scan emits shared keys, each anchor to the member it names", () => {
  const freqOf = (text) => effectScan([{ text }], {}).find((e) => e.type === "spellLike")?.frequency;
  const cases = {
    "It can cast glimmer (as the spell) once per season.": "perSeason",
    "It can cast glimmer (as the spell) once per day.": "perDay",
    "It can cast glimmer (as the spell) once per turn.": "perTurn",
    "It can cast glimmer (as the spell) at will.": "atWill",
  };
  for (const [text, key] of Object.entries(cases)) {
    assert.equal(freqOf(text), key, text);
    assert.ok(key in SPELL_LIKE_FREQ, `${key} is a member`);
  }
  for (const [re, key] of FREQ) {
    assert.ok(key in SPELL_LIKE_FREQ, `${key} is a member`);
    for (const phrase of phrasesOf(re)) assert.equal(freqOf(`It can cast glimmer (as the spell) ${phrase}.`), key, `${key}: ${phrase}`);
  }
  assert.equal(freqOf("It can cast glimmer (as the spell) whenever it likes."), undefined, "no phrase, no frequency");
});

t("a printed frequency keeps the page's words beside its key; any other keeps none", () => {
  for (const key of PRINTED) {
    for (const phrase of phrasesOf(anchorOf(key))) {
      assert.deepEqual(frequencyFieldsOf(`It can cast glimmer (as the spell) ${phrase.toUpperCase()}.`), { frequency: key, frequencyText: phrase.toUpperCase() }, `${key}: ${phrase}`);
    }
    const spellLike = effectScan([{ text: `It can cast glimmer (as the spell) ${printedPhrase(key)}.` }], {}).find((e) => e.type === "spellLike");
    assert.deepEqual([spellLike.frequency, spellLike.frequencyText], [key, printedPhrase(key)]);
    const capability = effectScan([{ text: `It may be used ${printedPhrase(key)}.` }], {}).find((e) => e.type === "capability");
    assert.deepEqual([capability.frequency, capability.frequencyText], [key, printedPhrase(key)]);
  }
  assert.deepEqual(frequencyFieldsOf("It can cast glimmer at will."), { frequency: "atWill" });
  assert.deepEqual(frequencyFieldsOf("whenever it likes"), {});
  assert.equal(frequencyTextOf("once per week"), "");
  assert.equal(printedFrequencyText("perWeek", "a stray phrase"), "", "a structural member never shows a stored phrase");
  assert.equal(printedFrequencyText("printedFreq1", "  the printed words "), "the printed words");
  assert.equal(printedFrequencyText("printedFreq1", undefined), "");
});

/* ------------------------------------------------------------------ */
/*  Effect-type domains                                                */
/* ------------------------------------------------------------------ */

t("spell-only effect kinds stay out of the ability picker and inside the spell one", () => {
  const ability = Object.keys(V.effectTypesFor("ability"));
  const spell = Object.keys(V.effectTypesFor("spell"));
  const spellOnly = Object.entries(V.EFFECT_TYPES).filter(([, v]) => v.domain === "spell").map(([k]) => k);
  assert.ok(spellOnly.length >= 15, "the spell kinds are declared");
  for (const k of spellOnly) {
    assert.ok(!ability.includes(k), `${k} is hidden from abilities`);
    assert.ok(spell.includes(k), `${k} is offered to spells`);
  }
  for (const k of ["modifier", "conditionGrant", "spellLike", "resource", "immunity"]) {
    assert.ok(ability.includes(k) && spell.includes(k), `${k} is shared`);
  }
  assert.deepEqual(spell, Object.keys(V.EFFECT_TYPES), "a spell may carry every kind");
});

/* ------------------------------------------------------------------ */
/*  The spell primitive's pure logic (scripts/magic/spell-logic.mjs)   */
/*  Every line below is invented; none is a printed stat line.        */
/* ------------------------------------------------------------------ */

t("a range line reads into its shape and writes back as one line", () => {
  const cases = [
    ["self", { shape: "self", value: null, unit: "", note: "" }, "self"],
    ["Touch", { shape: "touch", value: null, unit: "", note: "" }, "touch"],
    ["special", { shape: "special", value: null, unit: "", note: "" }, "special"],
    ["45'", { shape: "distance", value: 45, unit: "feet", note: "" }, "45'"],
    ["1,250 feet", { shape: "distance", value: 1250, unit: "feet", note: "" }, "1250'"],
    ["3 miles", { shape: "distance", value: 3, unit: "miles", note: "" }, "3 miles"],
    ["1 mile", { shape: "distance", value: 1, unit: "miles", note: "" }, "1 mile"],
    ["15’/level", { shape: "distancePerLevel", value: 15, unit: "feet", note: "" }, "15'/level"],
    ["2 miles per caster level", { shape: "distancePerLevel", value: 2, unit: "miles", note: "" }, "2 miles/level"],
    ["touch (75')", { shape: "touchOrDistance", value: 75, unit: "feet", note: "" }, "touch (75')"],
    ["75' (touch)", { shape: "touchOrDistance", value: 75, unit: "feet", note: "" }, "touch (75')"],
    ["Unlimited", { shape: "unlimited", value: null, unit: "", note: "" }, "unlimited"],
  ];
  for (const [line, parsed, display] of cases) {
    assert.deepEqual(parseRangeLine(line), parsed, line);
    assert.equal(displayRange(parsed), display, `display of ${line}`);
  }
  const unread = parseRangeLine("as far as the eye can see");
  assert.equal(unread.shape, "", "an unread line has no shape");
  assert.equal(unread.note, "as far as the eye can see", "and keeps its text");
  assert.equal(displayRange(unread), "as far as the eye can see", "a blank shape shows the note alone");
  assert.equal(displayRange({ shape: "", note: "" }), "", "a blank shape with no note writes nothing");
  assert.deepEqual(parseRangeLine(""), { shape: "", value: null, unit: "", note: "" });
});

t("a duration line reads into its shape and writes back as one line", () => {
  const blank = { shape: "", value: null, unit: "", dice: "", plus: { value: null, unit: "" }, concentration: "", maxPerLevel: false, note: "" };
  const cases = [
    ["Instantaneous", { ...blank, shape: "instantaneous" }, "instantaneous"],
    ["permanent", { ...blank, shape: "permanent" }, "permanent"],
    ["perpetual", { ...blank, shape: "perpetual" }, "perpetual"],
    ["indefinite", { ...blank, shape: "indefinite" }, "indefinite"],
    ["special", { ...blank, shape: "special" }, "special"],
    ["until dispelled", { ...blank, shape: "indefinite", note: "until dispelled" }, "indefinite until dispelled"],
    ["7 rounds", { ...blank, shape: "fixed", value: 7, unit: "rounds" }, "7 rounds"],
    ["1 turn", { ...blank, shape: "fixed", value: 1, unit: "turns" }, "1 turn"],
    ["2 turns (2 hours)", { ...blank, shape: "fixed", value: 2, unit: "turns", note: "(2 hours)" }, "2 turns (2 hours)"],
    ["1 day or permanent", { ...blank, shape: "fixed", value: 1, unit: "days", note: "or permanent" }, "1 day or permanent"],
    ["3 turns/level", { ...blank, shape: "perLevel", value: 3, unit: "turns" }, "3 turns/level"],
    ["1 hour per caster level", { ...blank, shape: "perLevel", value: 1, unit: "hours" }, "1 hour/level"],
    ["6 turns + 1 turn/caster level", { ...blank, shape: "basePlusPerLevel", value: 6, unit: "turns", plus: { value: 1, unit: "turns" } }, "6 turns + 1 turn/level"],
    ["2d4 rounds", { ...blank, shape: "dice", dice: "2d4", unit: "rounds" }, "2d4 rounds"],
    ["concentration", { ...blank, shape: "concentration", concentration: "mobile" }, "concentration"],
    ["stationary concentration", { ...blank, shape: "concentration", concentration: "stationary" }, "stationary concentration"],
    ["concentration + 2 rounds", { ...blank, shape: "concentrationPlus", concentration: "mobile", plus: { value: 2, unit: "rounds" } }, "concentration + 2 rounds"],
    ["concentration (1 round/level)", { ...blank, shape: "concentrationMax", concentration: "mobile", value: 1, unit: "rounds", maxPerLevel: true }, "concentration (1 round/level)"],
    ["stationary concentration (4 turns)", { ...blank, shape: "concentrationMax", concentration: "stationary", value: 4, unit: "turns" }, "stationary concentration (4 turns)"],
  ];
  for (const [line, parsed, display] of cases) {
    assert.deepEqual(parseDurationLine(line), parsed, line);
    assert.equal(displayDuration(parsed), display, `display of ${line}`);
  }
  const unread = parseDurationLine("until it happens");
  assert.equal(unread.shape, "");
  assert.equal(unread.note, "until it happens");
  assert.equal(displayDuration(unread), "until it happens", "a blank shape shows the note alone");
  assert.equal(displayDuration({ ...blank }), "", "a blank shape with no note writes nothing");
});

t("core's strings are derived only where the flag states a shape", () => {
  assert.deepEqual(coreFieldsFrom({}), {}, "an empty flag states nothing");
  assert.deepEqual(coreFieldsFrom({ range: { shape: "" }, duration: { shape: "" }, lists: [] }), {});
  const full = coreFieldsFrom({
    lists: [{ source: "arcane", level: 3, classes: [] }, { source: "divine", level: 4, classes: [] }],
    range: { shape: "distance", value: 90, unit: "feet" },
    duration: { shape: "perLevel", value: 1, unit: "turns" },
    save: { category: "spell" },
  });
  assert.deepEqual(full, { lvl: 3, class: "Arcane", range: "90'", duration: "1 turn/level", save: "spell" });
  assert.deepEqual(coreFieldsFrom({ save: { category: "none" } }), { save: "" }, "no save writes core's blank");
  assert.deepEqual(coreFieldsFrom({ lists: [{ source: "", level: 2.5 }] }), {}, "a fractional level is not a level");
  assert.equal(traditionLabel("eldritch"), "Eldritch");
});

t("a spell's traditions come from its lists, else core's class string", () => {
  assert.deepEqual(spellTraditions({ lists: [{ source: "arcane" }, { source: "Divine" }, { source: "arcane" }] }, "Divine"), ["arcane", "divine"]);
  assert.deepEqual(spellTraditions({ lists: [] }, "Arcane"), ["arcane"]);
  assert.deepEqual(spellTraditions(undefined, ""), [], "no tradition named");
  // An imported copy and a core-pack copy of one spell share the name and
  // nothing else, so the name is the key — an importer id would keep them apart.
  assert.equal(spellDedupeKey("Glimmer"), "name:glimmer");
  assert.equal(spellDedupeKey("Glim-mer "), "name:glimmer", "folded on the name");
  assert.equal(splitList(" a, b ,,c ").join("|"), "a|b|c");
  assert.deepEqual(splitList(["x", " y "]), ["x", "y"]);
});

t("a spell's subjects are relative to the cast; an ability's picker never sees them", () => {
  const ability = Object.keys(V.effectSubjectsFor("ability"));
  const spell = Object.keys(V.effectSubjectsFor("spell"));
  for (const k of ["target", "recipient", "area"]) {
    assert.ok(!ability.includes(k), `${k} hidden from abilities`);
    assert.ok(spell.includes(k), `${k} offered to spells`);
  }
  assert.ok(ability.includes("self") && spell.includes("self"));
});

{
  const { RECORD_KINDS, APPLY_KINDS } = await import("../scripts/magic/cast-kinds.mjs");
  t("every kind of the dispatch is offered to a spell, and each that can be a section of the card has its heading", () => {
    for (const type of Object.keys(APPLY_KINDS)) assert.ok(Object.hasOwn(V.effectTypesFor("spell"), type), `${type} is offered to a spell`);
    for (const type of ["afflictionDelay", "purify", "seal"]) assert.equal(V.EFFECT_TYPES[type]?.domain, "spell", `${type} is a spell kind`);
    for (const type of RECORD_KINDS) assert.ok(lang[`ACKS-MAGIC.cast.row.${type}`], `${type} has a card heading`);
  });
}

t("effect rows read as one line each, spell kinds and shared kinds alike", () => {
  const line = (e) => describeSpellEffect(e).text;
  assert.equal(line({ type: "damage", appliesTo: "area", roll: "1d6", damage: ["fire"] }), "Everything in the area: 1d6 fire");
  assert.equal(line({ type: "heal", appliesTo: "recipient", healKind: "hitPoints", roll: "2d6" }), "The recipient: heals hit points: 2d6");
  assert.equal(line({ type: "summon", summonFormat: "calling", amount: 2, ref: "a beast", value: { kind: "flat", flat: 3 }, control: "obedient" }), "Calling 2× a beast 3 HD Obedient");
  assert.equal(line({ type: "modifier", appliesTo: "target", target: "ac", value: { kind: "flat", flat: -2 }, condition: "while held" }), "The target: Armor Class -2 (while held)");
  assert.equal(line({ type: "modifier", target: "ac", value: { kind: "perLevel", base: 1, per: 1 } }), "Armor Class 1/level");
  assert.equal(line({ type: "conditionRemove", appliesTo: "recipient", conditions: ["paralysis"] }), "The recipient: cures Paralysis");
  assert.equal(line({ type: "spellLike", spellRef: { name: "Glimmer" }, spell: "old", frequency: "perDay" }), "Glimmer — Once per day");
  assert.equal(line({ type: "wall", appliesTo: "area", value: { kind: "flat", flat: 10 }, note: "stone" }), "Wall: Everything in the area: 10 (stone)", "the default arm leads with its kind");
  assert.equal(line({ type: "illusion" }), "Illusion", "a row with nothing else to say is its kind");
  assert.equal(line({ type: "afflictionDelay", appliesTo: "recipient", effects: ["disease", "poison"], lasts: "duration" }), "Affliction Delay: The recipient: Disease, Poison", "the effects a row holds back are named");
  assert.equal(line({ type: "purify", value: { kind: "flat", flat: 4 } }), "Purify: 4", "a located quantity reads as its figure");
  assert.equal(line({ type: "seal", appliesTo: "area", note: "a sample way" }), "Seal: Everything in the area: (a sample way)");
  assert.equal(line({ type: "summon", summonFormat: "calling", ref: "a beast", max: { kind: "perLevel", base: 1, per: 1 }, control: "obedient" }), "Calling up to 1/level a beast Obedient", "a summon row reads its count's ceiling");
  assert.equal(line({ type: "summon", summonFormat: "calling", amount: 2, ref: "a beast", max: { kind: "flat", flat: 6 } }), "Calling 2× up to 6 a beast");
  assert.equal(describeSpellEffect({ type: "curse" }).kind, "Curse");
});

t("a row's lasting, repeat, size exemption and ignite kind read as card lines, and its option rides beside the reading", () => {
  const line = (e) => describeSpellEffect(e).text;
  assert.equal(line({ type: "damage", roll: "1d4", damage: ["fire"], recur: "laterRounds", recurAt: "bearerStart" }), "1d4 fire (Each later round, At the start of the bearer's turn)");
  assert.equal(line({ type: "damage", roll: "1d4", recur: "eachRound", recurAt: "casterTurn", recurSave: "cast", recurTarget: "pick" }), "1d4 (Each round, On the caster's turn, A pass ends the cast, A target the caster picks)");
  // No lang or system is loaded here, so a condition the system names reads as its id.
  assert.equal(line({ type: "conditionGrant", appliesTo: "area", conditions: ["blinded"], lasts: "nextTurn" }), "Everything in the area: blinded (Until the bearer's next turn ends)");
  assert.equal(line({ type: "conditionGrant", conditions: ["blinded"], lasts: "rounds", rounds: "1d3" }), "blinded (For a number of rounds 1d3)");
  assert.equal(line({ type: "conditionGrant", conditions: ["blinded"], lasts: "rounds" }), "blinded (For a number of rounds)", "a blank formula reads as the lasting alone");
  assert.equal(line({ type: "conditionGrant", conditions: ["prone"], exemptSizeFrom: "huge" }), "prone (exempt from size: huge)");
  assert.equal(line({ type: "ignite", appliesTo: "target", lasts: "rounds", rounds: "1d2" }), "The target: (For a number of rounds 1d2)");
  assert.equal(line({ type: "ignite" }), "—");
  assert.equal(describeSpellEffect({ type: "ignite" }).kind, "Ignite");
  assert.equal(describeSpellEffect({ type: "damage", pick: "mode", pickOption: "left" }).option, "left");
  assert.equal(describeSpellEffect({ type: "damage" }).option, "");
  assert.equal(line({ type: "damage", roll: "1d4", pickOption: "left" }), "1d4", "the option is not part of the reading");
});

t("the Mechanics list marks each row's origin and names its blank fields without saying they were not imported", () => {
  const say = (key, data) => (data ? `${key}:${Object.values(data).join("|")}` : key);
  const fieldLabel = (name) => ({ roll: "Dice", extraordinary: "Mark" })[name] ?? name;
  const imported = effectRowView({ type: "damage", origin: "register", roll: "1d4", unread: ["extraordinary", "roll"] }, 2, { cite: "QQ p.1", fieldLabel, say });
  assert.equal(imported.index, 2);
  assert.equal(imported.origin, "register");
  assert.equal(imported.unread, "mech.unread:Mark, Dice");
  assert.equal(imported.cite, "QQ p.1");
  const hand = effectRowView({ type: "damage", origin: "", roll: "1d4" }, 0, { cite: "QQ p.1", fieldLabel, say });
  assert.equal(hand.origin, "hand");
  assert.equal(hand.unread, "", "a row with nothing blank lists nothing");
  assert.equal(effectRowView({ type: "damage" }, 0).origin, "hand", "a row with no origin is a hand's");
  const wall = effectRowView({ type: "wall", appliesTo: "area", note: "stone" }, 0);
  assert.ok(wall.kind && !wall.text.startsWith(`${wall.kind}:`), "the Mechanics list has its own kind column, so the text never repeats the kind");
  assert.ok(!/import/i.test(imported.unread), "the list names fields and never says a figure was not imported");
});

t("a summon row names its creature through the lookup it is given, and reads its ref as written where none answers", () => {
  const row = { type: "summon", amount: 2, ref: "Actor.inv1" };
  const named = (nameOf) => describeSpellEffect(row, { nameOf }).text;
  assert.equal(named((ref) => (ref === "Actor.inv1" ? "Glimmerkin" : null)), "2× Glimmerkin");
  assert.equal(named(() => null), "2× Actor.inv1", "an unresolved ref reads as written");
  assert.equal(named(() => { throw new Error("invented"); }), "2× Actor.inv1", "a lookup that throws reads as written");
  assert.equal(describeSpellEffect(row).text, "2× Actor.inv1", "no lookup reads as before");
});

t("a printed stat block parses into lists, types, range and duration, and the primitive follows it", () => {
  const stat = parseStatBlock("Arcane 4, Divine 4 Type: blast, elemental (fire) Range: 120’ Duration: 1 round");
  assert.deepEqual(stat.lists, [{ source: "Arcane", level: 4 }, { source: "Divine", level: 4 }]);
  assert.deepEqual(stat.types, ["blast", "elemental (fire)"]);
  assert.equal(stat.range, "120’");
  assert.equal(stat.duration, "1 round");
  const built = spellFromStat(stat);
  assert.deepEqual(built.lists.map((l) => `${l.source}${l.level}`), ["arcane4", "divine4"]);
  assert.equal(built.type, "blast");
  assert.deepEqual(built.schools, ["blast", "elemental"]);
  assert.deepEqual(built.elements, ["fire"]);
  assert.equal(built.ritual, false);
  assert.equal(built.range.shape, "distance");
  assert.equal(built.range.value, 120);
  assert.equal(built.duration.shape, "fixed");
  const rit = spellFromStat(parseStatBlock("Arcane 8 Type: ritual, transmogrification Range: touch Duration: permanent"));
  assert.equal(rit.ritual, true);
  assert.equal(rit.type, "transmogrification");
  assert.ok(!rit.schools.includes("ritual"), "ritual is a flag, not a school");
  const empty = spellFromStat(parseStatBlock(""));
  assert.deepEqual(empty.lists, []);
  assert.equal(empty.type, "");
  assert.equal(empty.ritual, false);
});

t("the reverse's name is read off the prose in each printed phrasing, in heading case", () => {
  assert.equal(reversedNameFrom("The reverse form of this spell, dim the lantern, does the opposite."), "Dim the Lantern");
  assert.equal(reversedNameFrom("The reverse of this spell, muddle, confuses instead."), "Muddle");
  assert.equal(reversedNameFrom("Reversed, this spell becomes tarnish, and the metal dulls."), "Tarnish");
  assert.equal(reversedNameFrom("Reversed, warm hearth becomes cold hearth, which chills the room."), "Cold Hearth");
  assert.equal(reversedNameFrom("The reverse, weakness of will, saps resolve."), "Weakness of Will");
  assert.equal(reversedNameFrom("Only the reverse spell, dull the blade, can undo it. If the edge"), "Dull the Blade");
  assert.equal(reversedNameFrom("The reverse form, thicket shrinkage, transforms a hedge into a path."), "Thicket Shrinkage");
  assert.equal(reversedNameFrom("It stays so until the reverse of this spell (mud’s hardening) restores it."), "Mud’s Hardening");
  assert.equal(reversedNameFrom("See the chapter on water. The reverse of warm hearth is called cold hearth. It fills the room"), "Cold Hearth");
  assert.equal(reversedNameFrom("It must not be old. Blight, the reverse of bounty, causes the field to wither."), "Blight");
  assert.equal(reversedNameFrom("This spell has no reverse at all."), "");
  assert.equal(headingCase("wall of the fallen"), "Wall of the Fallen");
});

// --- printed names (every title below is invented) ---

t("a printed spell list splits on its separators, except an 'and' a title owns", () => {
  const ix = titleIndex([
    ["a", "Mend Pot and Pan"],
    ["b", "Quiet Step"],
    ["c", "Cure Minor Scrape"],
  ]);
  assert.deepEqual(splitSpellNames("mend pot and pan, quiet step and cure minor scrape", ix.has), [
    "mend pot and pan",
    "quiet step",
    "cure minor scrape",
  ]);
  assert.deepEqual(splitSpellNames("quiet step; cure minor scrape & mend pot and pan", ix.has), [
    "quiet step",
    "cure minor scrape",
    "mend pot and pan",
  ]);
  // Without an index every conjunction splits — the reading a list nothing
  // can vouch for still gets.
  assert.deepEqual(splitSpellNames("mend pot and pan, quiet step"), ["mend pot", "pan", "quiet step"]);
  assert.deepEqual(splitSpellNames(""), []);
});

t("a title resolves whole, in the singular, and from a column's abbreviation", () => {
  const ix = titleIndex([
    ["a", "Cure Minor Scrape"],
    ["b", "Repair Cracked Tile and Roof"],
    ["c", "Quiet Step*"],
  ]);
  assert.equal(ix.size, 3);
  assert.equal(ix.resolve("cure minor scrapes"), "a");
  assert.equal(ix.resolve("Repair Cracked Tile & Ro.*"), "b");
  assert.equal(ix.resolve("quiet step"), "c");
  assert.equal(ix.resolve("Quiet Step*"), "c");
  assert.equal(ix.resolve("repair"), null, "a bare stem is not an abbreviation");
  assert.equal(ix.has("loud step"), false);
  assert.equal(ix.resolve(""), null);
});

t("a creature's spells are read off its prose four ways, each with the frequency beside it", () => {
  const known = titleIndex([
    ["a", "Quiet Step"],
    ["b", "Cure Minor Scrape"],
    ["c", "Mend Pot and Pan"],
    ["d", "Loud Bang"],
    ["e", "Dim Lantern"],
  ]).has;
  const P3 = printedPhrase("printedFreq3");
  const reads = { known, freqOf: frequencyOf, phraseOf: frequencyTextOf };
  const prose
    = `It can perform quiet step (as the spell) ${P3}. Once per day it may cause a loud bang (as the spell loud bang). `
      + "It also possesses the following spell-like abilities: cure minor scrape, mend pot and pan (at will); and dim lantern (once per week). "
      + "A chieftain has the following spells in its repertoire: 1st - quiet step, mend pot and pan; 2nd – loud bang.";
  const scan = scanMonsterSpells(prose, reads);
  assert.deepEqual(scan.named, [
    { name: "loud bang", frequency: "perDay" },
    { name: "quiet step", frequency: "printedFreq3", frequencyText: P3 },
    { name: "cure minor scrape", frequency: "atWill" },
    { name: "mend pot and pan", frequency: "atWill" },
    { name: "dim lantern", frequency: "perWeek" },
  ]);
  assert.deepEqual(scan.repertoire, [
    { level: 1, names: ["quiet step", "mend pot and pan"] },
    { level: 2, names: ["loud bang"] },
  ]);
  // Without an index the words after the verb stand, and a name is listed once.
  const bare = scanMonsterSpells("It can cast quiet step (as the spell) at will, and it can cast quiet step (as the spell) again.");
  assert.deepEqual(bare.named, [{ name: "quiet step" }]);
  assert.deepEqual(scanMonsterSpells("It has no magic.").named, []);
  // A list may open on its frequency, and a creature may print several lists.
  const opened = scanMonsterSpells(
    `It has the following spell-like abilities ${P3}: quiet step, loud bang. It has the following spell-like abilities once per week: dim lantern. `
    + `Its kin have several spell-like abilities, each of which can be used ${P3}: cure minor scrape, mend pot and pan. All function at caster level 9.`,
    reads,
  );
  const printed = { frequency: "printedFreq3", frequencyText: P3 };
  assert.deepEqual(opened.named, [
    { name: "quiet step", ...printed },
    { name: "loud bang", ...printed },
    { name: "dim lantern", frequency: "perWeek" },
    { name: "cure minor scrape", ...printed },
    { name: "mend pot and pan", ...printed },
  ]);
  // A scan given no phrase reader keeps the key alone.
  assert.deepEqual(scanMonsterSpells(`It can perform quiet step (as the spell) ${P3}.`, { known, freqOf: frequencyOf }).named, [{ name: "quiet step", frequency: "printedFreq3" }]);
});

t("what a creature casts as: the class and level, or the tradition", () => {
  assert.deepEqual(castsAsClass("It casts spells as a 13thlevel crusader."), { level: 13, className: "crusader" });
  assert.deepEqual(castsAsClass("with the spellcasting abilities of a 9th level mage"), { level: 9, className: "mage" });
  assert.deepEqual(castsAsClass("It casts spells and uses magic items as a 4th-level mage."), { level: 4, className: "mage" });
  assert.equal(castsAsClass("It casts arcane spells."), null);
  assert.equal(castSourceOf("It casts divine spells at the level of its hit dice."), "divine");
  assert.equal(castSourceOf("They cast spells as mages of a level equal to their hit dice."), "mage");
  assert.equal(castSourceOf("It casts spells as if it were a 4th-level mage."), "mage");
  assert.equal(castSourceOf("It has the spellcasting abilities of a 9th level mage."), "mage");
  assert.equal(castSourceOf("It has no magic."), "");
});

t("a spell's level under a tradition comes off its lists, else core's own", () => {
  const extras = { lists: [{ source: "divine", level: 3 }, { source: "arcane", level: 4 }] };
  assert.equal(levelUnder(extras, 2, new Set(["arcane"])), 4);
  assert.equal(levelUnder(extras, 2, new Set(["divine"])), 3);
  assert.equal(levelUnder(extras, 2, new Set(["eldritch"])), 2);
  assert.equal(levelUnder(null, "2", new Set(["arcane"])), 2);
  assert.equal(levelUnder({ lists: [] }, "", new Set(["arcane"])), null);
});

t("a slot count reads off a template's cell or a system block, and writes back", () => {
  assert.deepEqual(slotsFromCells("2 1 - - -"), { 1: 2, 2: 1 });
  assert.deepEqual(slotsFromCells("3"), { 1: 3 });
  assert.equal(slotsFromCells("- - - - -"), null);
  assert.equal(slotsFromCells(""), null);
  const patch = coreSlotsPatch({ 1: 2, 2: 1 });
  assert.equal(patch.spells.enabled, true);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((lvl) => patch.spells[lvl].max), [2, 1, 0, 0, 0, 0]);
  assert.deepEqual(slotsOfSystem(patch.spells), { 1: 2, 2: 1 });
  assert.equal(slotsOfSystem(coreSlotsPatch(null).spells), null);
  assert.equal(coreSlotsPatch(null).spells.enabled, false);
});

t("a repertoire is drawn to its slots, distinct per level, never past what exists", () => {
  const spell = (name, lvl) => ({ name, lvl });
  const pool = [spell("a", 1), spell("b", 1), spell("c", 1), spell("d", 2), spell("e", 3)];
  let seed = 0;
  const random = () => (seed = (seed * 9301 + 49_297) % 233_280) / 233_280;
  const levelOf = (s) => s.lvl;
  const drawn = drawRepertoire(pool, { 1: 2, 2: 1, 3: 4 }, { levelOf, random });
  assert.equal(drawn.filter((s) => s.lvl === 1).length, 2);
  assert.equal(drawn.filter((s) => s.lvl === 2).length, 1);
  assert.equal(drawn.filter((s) => s.lvl === 3).length, 1, "a level with fewer spells than slots yields what there is");
  assert.equal(new Set(drawn.map((s) => s.name)).size, drawn.length, "no spell twice");
  assert.deepEqual(drawRepertoire(pool, { 4: 2 }, { levelOf, random }), []);
  assert.deepEqual(drawRepertoire(pool, null, { levelOf }), []);
  // The draw is the random source's: one seed, one repertoire.
  seed = 0;
  const once = drawRepertoire(pool, { 1: 2 }, { levelOf, random });
  seed = 0;
  assert.deepEqual(drawRepertoire(pool, { 1: 2 }, { levelOf, random }), once);
});

t("a frequency phrase reads to its key", () => {
  for (const key of PRINTED) assert.equal(frequencyOf(`usable ${printedPhrase(key)}`), key);
  assert.equal(frequencyOf("once per week"), "perWeek");
  assert.equal(frequencyOf("at will"), "atWill");
  assert.equal(frequencyOf("whenever it likes"), "");
  assert.equal(frequencyOf(null), "");
});

/* ------------------------------------------------------------------ */
/*  Cast durations                                                     */
/* ------------------------------------------------------------------ */

t("the time unit answers a positive number from its own constants, and a world's settings stand in for them", () => {
  const readers = () => [timeUnit.roundsPerTurn(), timeUnit.turnsPerHour(), timeUnit.turnsPerDay(), timeUnit.turnSeconds(), timeUnit.roundSeconds()];
  const bare = readers();
  assert.ok(bare.every((n) => typeof n === "number" && n > 0), "with no game, every reader answers a positive number");
  assert.deepEqual(bare, [TIME_COUNTS.roundsPerTurn, TIME_COUNTS.turnsPerHour, TIME_COUNTS.turnsPerHour * timeUnit.HOURS_PER_DAY, TURN_SECONDS, ROUND_SECONDS]);
  assert.equal(timeUnit.timeUnitCite(), "RR p.263");
  const HOUR = timeUnit.SECONDS_PER_HOUR;
  const DAY = timeUnit.HOURS_PER_DAY;
  /** @type {unknown} */
  /** @type {(values: Record<string, unknown>) => void} Mocks the world's settings: `values` holds each registered key's value. */
  const world = (values) => {
    globalThis.game = { settings: { settings: new Map(Object.keys(values).map((k) => [`acks-extras.${k}`, {}])), get: (/** @type {string} */ _scope, /** @type {string} */ key) => values[key] } };
  };
  holding(globalThis, { game: globalThis.game }, () => {
    world({ roundsPerTurn: 20, turnsPerHour: 12 });
    assert.deepEqual(readers(), [20, 12, 12 * DAY, HOUR / 12, HOUR / 12 / 20], "both settings move every reader");
    assert.deepEqual(castDuration({ shape: "fixed", value: 2, unit: "turns" }), { value: 2 * (HOUR / 12), units: "seconds" }, "a duration in turns counts the world's turn");
    world({ roundsPerTurn: 20, turnsPerHour: null });
    assert.deepEqual(readers(), [20, TIME_COUNTS.turnsPerHour, TIME_COUNTS.turnsPerHour * DAY, TURN_SECONDS, TURN_SECONDS / 20], "a lone rounds setting leaves the turns at their constant");
    world({ roundsPerTurn: null, turnsPerHour: 12 });
    assert.deepEqual(readers(), [TIME_COUNTS.roundsPerTurn, 12, 12 * DAY, HOUR / 12, HOUR / 12 / TIME_COUNTS.roundsPerTurn], "a lone turns setting leaves the rounds at their constant");
    for (const bad of [undefined, null, "", "abc", 0, -3, 2.5, NaN, Infinity, {}, []]) {
      world({ roundsPerTurn: bad, turnsPerHour: bad });
      assert.deepEqual(readers(), bare, `a setting of ${String(JSON.stringify(bad))} falls back to the constants`);
    }
    world({});
    assert.deepEqual(readers(), bare, "a key the module has not registered answers the constants");
    globalThis.game = {};
    assert.deepEqual(readers(), bare, "a game with no settings answers the constants");
  });
  assert.deepEqual(readers(), bare, "with the world's settings gone the constants answer again");
});

t("every duration shape has a row in the duration table, and an untimed one answers none", () => {
  const shapes = {
    instantaneous: { duration: {}, none: NONE.untimed },
    fixed: { duration: { value: 3, unit: "hours" }, out: { value: 3, units: "hours" } },
    perLevel: { duration: { value: 2, unit: "minutes" }, out: { value: 14, units: "minutes" } },
    basePlusPerLevel: { duration: { value: 5, unit: "days", plus: { value: 1, unit: "days" } }, out: { value: 12, units: "days" } },
    dice: { duration: { dice: "1d6", unit: "hours" }, out: { value: 4, units: "hours" } },
    concentration: { duration: { concentration: "mobile" }, out: { none: NONE.untimed, held: "mobile" } },
    concentrationMax: { duration: { value: 1, unit: "hours", concentration: "mobile" }, out: { none: NONE.untimed, held: "mobile", cap: { value: 1, units: "hours" } } },
    concentrationPlus: { duration: { value: 1, unit: "turns", plus: { value: 1, unit: "turns" } }, out: { none: NONE.untimed, held: "mobile", tail: { value: TURN_SECONDS, units: "seconds" } } },
    perpetual: { duration: {}, none: NONE.untimed },
    indefinite: { duration: {}, none: NONE.untimed },
    permanent: { duration: {}, none: NONE.untimed },
    special: { duration: { note: "see the entry" }, none: NONE.untimed },
  };
  assert.deepEqual(Object.keys(shapes).sort(), Object.keys(MAGIC_VOCAB.durationShape).sort(), "one row per DURATION_SHAPES member");
  for (const [shape, c] of Object.entries(shapes)) {
    const got = castDuration({ shape, ...c.duration }, { casterLevel: 7, roll: () => 4 });
    if (c.none) assert.deepEqual(got, { none: c.none }, shape);
    else assert.deepEqual(got, c.out, shape);
  }
});

t("every time unit maps onto a Foundry duration unit: turns to seconds, weeks to days, the rest alike", () => {
  const expected = {
    rounds: { value: 3, units: "rounds" },
    turns: { value: 3 * TURN_SECONDS, units: "seconds" },
    minutes: { value: 3, units: "minutes" },
    hours: { value: 3, units: "hours" },
    days: { value: 3, units: "days" },
    weeks: { value: 21, units: "days" },
    months: { value: 3, units: "months" },
    years: { value: 3, units: "years" },
  };
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(MAGIC_VOCAB.timeUnit).sort(), "one row per TIME_UNITS member");
  for (const [unit, out] of Object.entries(expected)) {
    assert.deepEqual(castDuration({ shape: "fixed", value: 3, unit }), out, unit);
  }
});

t("a per-level duration needs the caster's level and never defaults it", () => {
  const d = { shape: "perLevel", value: 2, unit: "turns" };
  assert.deepEqual(castDuration(d, { casterLevel: 5 }), { value: 10 * TURN_SECONDS, units: "seconds" });
  for (const casterLevel of [undefined, 0, -1, NaN, "x"]) {
    assert.deepEqual(castDuration(d, { casterLevel }), { none: NONE.noLevel }, String(casterLevel));
  }
  assert.deepEqual(castDuration(d), { none: NONE.noLevel });
  assert.deepEqual(castDuration({ shape: "fixed", value: 2, unit: "turns" }), { value: 2 * TURN_SECONDS, units: "seconds" }, "a fixed time needs no level");
});

t("a base plus a per-level time adds only in one unit", () => {
  const same = { shape: "basePlusPerLevel", value: 4, unit: "turns", plus: { value: 2, unit: "turns" } };
  assert.deepEqual(castDuration(same, { casterLevel: 3 }), { value: 10 * TURN_SECONDS, units: "seconds" });
  const mixed = { shape: "basePlusPerLevel", value: 4, unit: "hours", plus: { value: 2, unit: "turns" } };
  assert.deepEqual(castDuration(mixed, { casterLevel: 3 }), { none: NONE.unitMismatch });
  assert.deepEqual(castDuration({ shape: "basePlusPerLevel", value: 4, unit: "hours" }, { casterLevel: 3 }), { none: NONE.unitMismatch }, "no plus unit");
  assert.deepEqual(castDuration(same, {}), { none: NONE.noLevel });
});

t("a rolled duration goes through the injected roll and refuses a bad result", () => {
  const seen = [];
  const roll = (formula) => (seen.push(formula), 6);
  const d = { shape: "dice", dice: "2d4+1", unit: "weeks" };
  assert.deepEqual(castDuration(d, { roll }), { value: 42, units: "days" });
  assert.deepEqual(seen, ["2d4+1"]);
  assert.deepEqual(castDuration(d, {}), { none: NONE.noRoll });
  assert.deepEqual(castDuration(d, { roll: () => NaN }), { none: NONE.badRoll });
  assert.deepEqual(castDuration(d, { roll: () => { throw new Error("bad formula"); } }), { none: NONE.badRoll });
  assert.deepEqual(castDuration(d, { roll: () => 0 }), { none: NONE.noFigure });
  assert.deepEqual(castDuration({ shape: "dice", unit: "hours" }, { roll }), { none: NONE.noFigure }, "no formula");
});

t("an unreadable duration answers none with a reason, never a figure", () => {
  assert.deepEqual(castDuration(null), { none: NONE.noShape });
  assert.deepEqual(castDuration({}), { none: NONE.noShape });
  assert.deepEqual(castDuration({ shape: "wobbly", value: 1, unit: "hours" }), { none: NONE.noShape });
  assert.deepEqual(castDuration({ shape: "fixed", value: 0, unit: "hours" }), { none: NONE.noFigure });
  assert.deepEqual(castDuration({ shape: "fixed", unit: "hours" }), { none: NONE.noFigure });
  assert.deepEqual(castDuration({ shape: "fixed", value: 2, unit: "fortnights" }), { none: NONE.unknownUnit });
  assert.deepEqual(castDuration({ shape: "fixed", value: 2 }), { none: NONE.unknownUnit });
  assert.deepEqual(castDuration({ shape: "fixed", value: 1.5, unit: "hours" }), { none: NONE.fractional });
  assert.deepEqual(castDuration({ shape: "perLevel", value: 1.5, unit: "hours" }, { casterLevel: 3 }), { none: NONE.fractional }, "4.5 hours has no integer in Foundry's hours");
});

/* ------------------------------------------------------------------ */
/*  The cast record                                                    */
/* ------------------------------------------------------------------ */

t("the cast record carries the spell, the cast, the caster and the side, and reads back", () => {
  const spell = { uuid: "Actor.aaa.Item.bbb", name: "Moth Lantern", img: "icons/lantern.svg" };
  const caster = { uuid: "Actor.aaa" };
  const data = spellEffectData({ spell, caster, castId: "cast1", role: "recipient", duration: { value: 12, units: "hours" } });
  assert.equal(data.origin, spell.uuid);
  assert.equal(data.name, "Moth Lantern");
  assert.equal(data.img, "icons/lantern.svg");
  assert.equal(data.transfer, false);
  assert.deepEqual(data.changes, []);
  assert.deepEqual(data.duration, { value: 12, units: "hours" });
  assert.deepEqual(data.flags["acks-extras"].spellEffect, {
    spellUuid: spell.uuid,
    castId: "cast1",
    casterUuid: "Actor.aaa",
    role: "recipient",
  });
  assert.deepEqual(spellEffectOf(data), data.flags["acks-extras"].spellEffect);
  // A document answers through getFlag; plain data answers through flags.
  const doc = { getFlag: (scope, key) => data.flags[scope]?.[key] };
  assert.equal(spellEffectOf(doc).castId, "cast1");
  const named = spellEffectData({ spell, caster, castId: "c2", role: "caster", name: "Lantern glow", changes: [{ key: "k", value: "1" }], transfer: true });
  assert.equal(named.name, "Lantern glow");
  assert.equal(named.transfer, true);
  assert.deepEqual(named.changes, [{ key: "k", value: "1" }]);
});

t("the cast record leaves the duration alone when the cast has none, and rejects an unknown side", () => {
  const spell = { uuid: "Actor.a.Item.b", name: "X", img: "" };
  const caster = { uuid: "Actor.a" };
  assert.equal("duration" in spellEffectData({ spell, caster, castId: "c", role: "caster", duration: { none: NONE.untimed } }), false);
  assert.equal("duration" in spellEffectData({ spell, caster, castId: "c", role: "caster" }), false);
  assert.throws(() => spellEffectData({ spell, caster, castId: "c", role: "bystander" }), /unknown role/);
});

t("a record given a light carries its three band changes and its page flag, holds no status, and is flag-timed when started", () => {
  const spell = { uuid: "Actor.a.Item.b", name: "X", img: "" };
  const caster = { uuid: "Actor.a" };
  const light = { bands: { daylight: null, bright: 30, dim: 60 }, cite: "RR 99" };
  const data = spellEffectData({ spell, caster, castId: "c", role: "caster", light, startTime: 5, duration: { value: 6, units: "turns" } });
  assert.deepEqual(data.changes.map((c) => [c.key, c.type, c.value]), [
    [MAGIC_LIGHT_CHANGE_KEYS.daylight, "upgrade", ""],
    [MAGIC_LIGHT_CHANGE_KEYS.bright, "upgrade", "30"],
    [MAGIC_LIGHT_CHANGE_KEYS.dim, "upgrade", "60"],
  ]);
  assert.equal(data.flags["acks-extras"].magicLightCite, "RR 99");
  assert.equal(spellEffectOf(data).castId, "c", "the cast mark stands beside the light's flag");
  assert.equal(data.statuses, undefined, "a light record carries no status");
  assert.deepEqual(spellEffectOf(data).duration, { value: 6, units: "turns" }, "a record with changes keeps its clock in the flag");
  assert.equal("duration" in data, false);
  const bare = spellEffectData({ spell, caster, castId: "c", role: "caster", light });
  assert.equal(spellEffectOf(bare).startTime, undefined, "a bare light record has no clock");
  assert.equal(bare.changes.length, 3);
  assert.deepEqual(spellEffectData({ spell, caster, castId: "c", role: "caster", light: { bands: {} } }).flags["acks-extras"].magicLightCite, undefined, "no page, no flag");
  assert.throws(() => spellEffectData({ spell, caster, castId: "c", role: "caster", light, statuses: ["x"] }), /holds a status/, "a light record holds no status");
  assert.throws(() => spellEffectData({ spell, caster, castId: "c", role: "caster", light, rollMods: { parts: [] } }), /buff record/, "a light record is no buff");
  assert.throws(() => spellEffectData({ spell, caster, castId: "c", role: "caster", light, pending: { spellUuid: "s" } }), /pending/, "a light record is no declaration");
});

t("an effect no cast made reads as null", () => {
  assert.equal(spellEffectOf(null), null);
  assert.equal(spellEffectOf({}), null);
  assert.equal(spellEffectOf({ flags: { "acks-extras": { spellEffect: { castId: "c", role: "other" } } } }), null);
  assert.equal(spellEffectOf({ flags: { "acks-extras": { spellEffect: { role: "caster" } } } }), null);
  assert.equal(spellEffectOf({ flags: { "acks-extras": { fromClass: "x" } } }), null);
});

t("a cast id comes from foundry's randomID when present and from an injected or local source otherwise", () => {
  assert.equal(newCastId({ randomID: (len) => "z".repeat(len) }), "z".repeat(16));
  holding(globalThis, { foundry: { utils: { randomID: () => "from-foundry" } } }, () => {
    assert.equal(newCastId(), "from-foundry");
    globalThis.foundry = undefined;
    const a = newCastId();
    assert.match(a, /^[a-z0-9]{16}$/);
    assert.notEqual(a, newCastId());
  });
});

/* ------------------------------------------------------------------ */
/*  Summon spells                                                      */
/* ------------------------------------------------------------------ */

const flagged = (spell, parentType = "character", extra = {}) => ({
  type: "spell",
  name: "Test Spell",
  parent: parentType ? { type: parentType } : null,
  flags: { "acks-extras": { spell } },
  ...extra,
});
const summonRow = (over = {}) => ({
  type: "summon",
  ref: "",
  amount: 2,
  value: { kind: "flat", flat: 3 },
  summonFormat: "conjuration",
  control: "obedient",
  ...over,
});

t("the summoning type word is a spell type the vocabulary knows", () => {
  assert.ok(SUMMONING_TYPE in MAGIC_VOCAB.spellType);
});

t("a character's spell is summonable by a summon row or by the summoning type word, and by nothing else", () => {
  assert.equal(isSummonSpell(flagged({ schools: ["summoning"] })), true, "the type word alone");
  assert.equal(isSummonSpell(flagged({ schools: ["Enchantment", " Summoning "] })), true, "the word among others, any case");
  assert.equal(isSummonSpell(flagged({ type: "summoning", schools: [] })), true, "the primary type");
  assert.equal(isSummonSpell(flagged({ effects: [summonRow()] })), true, "a row alone");
  assert.equal(isSummonSpell(flagged({ effects: { 0: summonRow() } })), true, "rows arriving as a numeric-keyed object");
  assert.equal(isSummonSpell(flagged({ schools: ["enchantment"], effects: [{ type: "damage" }] })), false);
  assert.equal(isSummonSpell(flagged({})), false);
  assert.equal(isSummonSpell({ type: "spell", parent: { type: "character" }, flags: {} }), false, "no flag at all");
  assert.equal(isSummonSpell(flagged({ effects: [summonRow()] }, "character", { type: "weapon" })), false, "not a spell item");
  assert.equal(isSummonSpell(null), false);
});

t("a spell on a monster, or on no actor, is never summonable", () => {
  assert.equal(isSummonSpell(flagged({ effects: [summonRow()], schools: ["summoning"] }, "monster")), false);
  assert.equal(isSummonSpell(flagged({ effects: [summonRow()], schools: ["summoning"] }, null)), false);
  assert.equal(isSummonSpell(flagged({ effects: [summonRow()] }, "party")), false);
});

t("a summon spell's options are its rows: none for a type word alone, one per row otherwise", () => {
  assert.deepEqual(summonOptionsOf(flagged({ schools: ["summoning"] })), [], "a type word names no creature");
  const named = summonOptionsOf(flagged({ effects: [summonRow({ ref: "Actor.zzz" })] }));
  assert.deepEqual(named, [
    { ref: "Actor.zzz", name: "", amount: 2, value: { kind: "flat", flat: 3 }, max: null, summonFormat: "conjuration", control: "obedient", controlEnd: "" },
  ]);
  assert.equal(summonOptionsOf(flagged({ effects: [summonRow({ ref: "Actor.zzz", name: " Imported Name " })] }))[0].name, "Imported Name", "a row's own name is carried, trimmed");
  const open = summonOptionsOf(flagged({ effects: [summonRow({ ref: "  " })] }));
  assert.equal(open.length, 1);
  assert.equal(open[0].ref, "", "an empty ref is an open pick, not a missing row");
  const several = summonOptionsOf(
    flagged({
      effects: [
        summonRow({ ref: "def.invented.ashwren", amount: 1, control: "hostile" }),
        { type: "damage", roll: "1d6" },
        summonRow({ ref: "Actor.qqq", amount: 4, summonFormat: "calling" }),
      ],
    }),
  );
  assert.deepEqual(
    several.map((o) => [o.ref, o.amount, o.summonFormat, o.control]),
    [
      ["def.invented.ashwren", 1, "conjuration", "hostile"],
      ["Actor.qqq", 4, "calling", "obedient"],
    ],
    "rows in order, non-summon rows skipped",
  );
});

t("a spell with no rows of its own reads its library twin's, and its own rows win", () => {
  const bare = flagged({ schools: ["summoning"] });
  const twin = flagged({ effects: [summonRow({ ref: "def.invented.glimmerkin", amount: 3 })] }, null);
  assert.deepEqual(summonOptionsOf(bare, { twin }).map((o) => [o.ref, o.amount]), [["def.invented.glimmerkin", 3]]);
  assert.deepEqual(summonOptionsOf(bare, { twin: null }), []);
  assert.deepEqual(summonOptionsOf(bare, { twin: flagged({}, null) }), []);
  const own = flagged({ effects: [summonRow({ ref: "Actor.own" })] });
  assert.deepEqual(summonOptionsOf(own, { twin }).map((o) => o.ref), ["Actor.own"]);
});

t("the library twin is found by cookbook stamp, else by compendium source, never itself", () => {
  const shelf = { id: "def.spell.invented" };
  const twinDoc = { name: "twin" };
  const calls = [];
  const byCookbookId = (type, id) => (calls.push([type, id]), id === shelf.id ? twinDoc : null);
  const fromUuidSync = (uuid) => {
    if (uuid === "boom") throw new Error("not a uuid");
    return uuid === "Compendium.x.Item.src" ? { name: "source" } : null;
  };
  const stamped = { flags: { "acks-extras": { cookbook: { id: shelf.id } } }, _stats: { compendiumSource: "Compendium.x.Item.src" } };
  assert.equal(libraryTwin(stamped, { byCookbookId, fromUuidSync }), twinDoc);
  assert.deepEqual(calls, [["Item", shelf.id]]);
  const sourced = { flags: {}, _stats: { compendiumSource: "Compendium.x.Item.src" } };
  assert.equal(libraryTwin(sourced, { byCookbookId, fromUuidSync }).name, "source");
  const staleStamp = { flags: { "acks-extras": { cookbook: { id: "def.spell.gone" } } }, _stats: { compendiumSource: "Compendium.x.Item.src" } };
  assert.equal(libraryTwin(staleStamp, { byCookbookId, fromUuidSync }).name, "source", "a stamp the shelf lacks falls to the source");
  assert.equal(libraryTwin({ flags: {}, _stats: { compendiumSource: "boom" } }, { byCookbookId, fromUuidSync }), null, "a throwing lookup is a miss");
  assert.equal(libraryTwin({ flags: {} }, { byCookbookId, fromUuidSync }), null);
  const self = { flags: { "acks-extras": { cookbook: { id: "def.spell.me" } } } };
  assert.equal(libraryTwin(self, { byCookbookId: () => self, fromUuidSync }), null, "never the spell itself");
});

{
  const actors = { "Actor.abc": { name: "by uuid", documentName: "Actor" }, "Item.def": { name: "an item", documentName: "Item" } };
  const shelf = { "def.invented.glimmerkin": { name: "by cookbook" } };
  const fromUuid = async (uuid) => {
    if (uuid === "throws") throw new Error("bad uuid");
    return actors[uuid] ?? null;
  };
  const byCookbookId = (type, id) => (type === "Actor" ? (shelf[id] ?? null) : null);
  const lookups = { fromUuid, byCookbookId };

  assert.equal((await resolveSummonRef("Actor.abc", lookups)).name, "by uuid");
  tally("a summon ref resolves by uuid first");
  assert.equal((await resolveSummonRef("uuid:Actor.abc", lookups)).name, "by uuid", "the uuid: prefix");
  assert.equal((await resolveSummonRef("def.invented.glimmerkin", lookups)).name, "by cookbook");
  tally("a summon ref resolves by cookbook id on the Actor shelf");
  assert.equal(await resolveSummonRef("def.invented.nobody", lookups), null);
  assert.equal(await resolveSummonRef("", lookups), null);
  assert.equal(await resolveSummonRef(undefined, lookups), null);
  assert.equal(await resolveSummonRef("Item.def", lookups), null, "a uuid naming a non-Actor does not answer");
  assert.equal((await resolveSummonRef("throws", { fromUuid, byCookbookId: (t2, id) => (id === "throws" ? { name: "fell through" } : null) })).name, "fell through", "a throwing fromUuid falls to the shelf");
  tally("an unresolved or unparseable ref is null, never a throw");
}

/* ------------------------------------------------------------------ */
/*  Casting a summoning spell (cast-summon.mjs)                        */
/* ------------------------------------------------------------------ */

const {
  registerCastSummon,
  summonRefusal,
  summonRowsOf,
} = await import("../scripts/magic/cast-summon.mjs");
const { registerSummonPolicy, checkPlaceRequest } = await import("../scripts/lib/summons-logic.mjs");

/** A user as Foundry shows one: `can` answers a permission for a GM and for a seat the world grants it, as `User#can` does. */
const seatOf = (id, isGM, grants = []) => ({ id, isGM, can: (permission) => isGM || grants.includes(permission) });
const GM_SEAT = seatOf("gm", true);
const PLAYER_SEAT = seatOf("p1", false);
const NO_LOOKUPS = { byCookbookId: () => null, fromUuidSync: () => null };

/** A summoning spell item on a character, with its rows and an optional duration. */
const castSpell = ({ rows = [summonRow({ ref: "def.invented.glimmerkin", amount: 2 })], duration, owner = true, parentType = "character", extra = {} } = {}) => {
  const created = [];
  const caster = {
    type: parentType,
    uuid: "Actor.caster1",
    isOwner: owner,
    created,
    createEmbeddedDocuments: async (type, data) => {
      created.push([type, data]);
      return data;
    },
  };
  const spell = {
    id: "sp1",
    type: "spell",
    uuid: "Actor.caster1.Item.sp1",
    name: "Invented Calling",
    img: "icons/invented.webp",
    parent: caster,
    flags: { "acks-extras": { spell: { schools: ["summoning"], effects: rows, ...(duration ? { duration } : {}) } } },
    ...extra,
  };
  return { spell, caster };
};

/** A creature the request names, as the placement check sees one: a document every user may observe unless a test says otherwise. */
const creature = (over = {}) => ({ uuid: "Compendium.invented.Actor.abc", name: "Glimmerkin", type: "monster", flags: { "acks-extras": { cookbook: { id: "def.invented.glimmerkin" } } }, testUserPermission: () => true, ...over });

await ta("the policy refuses a creature no row names, and a count over the row's amount", () => {
  const { spell } = castSpell({ rows: [summonRow({ ref: "def.invented.glimmerkin", amount: 2 }), summonRow({ ref: "Compendium.invented.Actor.zzz", amount: 5 })] });
  const ask = (source, count, extra = {}) => summonRefusal({ user: PLAYER_SEAT, spell, source, count, ...extra }, NO_LOOKUPS);
  assert.equal(ask(creature(), 2), null, "a named creature at its amount");
  assert.equal(ask(creature(), 3), "badCount", "over the row's amount");
  assert.equal(ask(creature({ uuid: "Compendium.invented.Actor.zzz", flags: {} }), 5), null, "named by uuid, with its own row's amount");
  assert.equal(ask(creature({ uuid: "Compendium.invented.Actor.other", flags: {}, name: "Other" }), 1), "notNamed", "a creature no row names");
  const byName = castSpell({ rows: [summonRow({ ref: "glimmerkin", amount: 2 })] }).spell;
  assert.equal(summonRefusal({ user: PLAYER_SEAT, spell: byName, source: creature({ flags: {}, uuid: "u", name: "Glimmerkin" }), count: 2 }, NO_LOOKUPS), null, "a row may name a creature by its own name, in any case");
  assert.equal(summonRefusal({ user: PLAYER_SEAT, spell: byName, source: creature({ flags: {}, uuid: "u", name: "Other" }), count: 1 }, NO_LOOKUPS), "notNamed");
});

await ta("a row with no ref is an open pick, and a row stating no amount sets no limit", () => {
  const open = castSpell({ rows: [summonRow({ ref: "", amount: 3 })] }).spell;
  const strong = (/** @type {number} */ hd, /** @type {string[]} */ types) => ({ ...creature({ uuid: "s", name: "Strong" }), type: "monster", system: { hp: { hd: `${hd}d8` } }, getFlag: (/** @type {string} */ _scope, /** @type {string} */ key) => (key === "extras" ? { types } : undefined) });
  const most = (/** @type {object} */ row) => (/** @type {object} */ source, /** @type {number} */ count, user = PLAYER_SEAT) => summonRefusal({ user, spell: castSpell({ rows: [{ type: "summon", ...row }] }).spell, source, count, cast: { casterLevel: 5 } }, NO_LOOKUPS);
  const inAll = most({ max: { kind: "perLevel", base: 2, per: 2 }, maxHd: true });
  assert.deepEqual([inAll(strong(3, []), 3), inAll(strong(3, []), 4), inAll(strong(11, []), 1), inAll(strong(11, []), 1, GM_SEAT)], [null, "badCount", "badCount", null], "a ceiling in Hit Dice is as many as fit in it whole");
  const some = most({ hdCap: { kind: "flat", flat: 4 }, vsKinds: ["plant"] });
  assert.deepEqual([some(strong(4, ["plant"]), 1), some(strong(5, ["plant"]), 1), some(strong(4, ["ooze"]), 1), some(strong(4, []), 1)], [null, "notNamed", "notNamed", null], "one too strong or of another type is not called, and one with no type is no bar");
  const ask = (spell, count, source = creature()) => summonRefusal({ user: PLAYER_SEAT, spell, source, count }, NO_LOOKUPS);
  assert.equal(ask(open, 3), null, "any creature fits an open row");
  assert.equal(ask(open, 4), "badCount", "but its amount still bounds the count");
  const mixed = castSpell({ rows: [summonRow({ ref: "def.invented.other", amount: 1 }), summonRow({ ref: "", amount: 4 })] }).spell;
  assert.equal(ask(mixed, 4), null, "an open row beside a named one lets another creature through, up to its own amount");
  assert.equal(ask(mixed, 5), "badCount");
  const noAmount = castSpell({ rows: [summonRow({ ref: "def.invented.glimmerkin", amount: 0 })] }).spell;
  assert.equal(ask(noAmount, 30), null, "no stated amount, no limit");
  const oneStated = castSpell({ rows: [summonRow({ ref: "def.invented.glimmerkin", amount: 0 }), summonRow({ ref: "Compendium.invented.Actor.abc", amount: 1 })] }).spell;
  assert.equal(ask(oneStated, 9), null, "a fitting row with no amount lifts the limit");
  assert.equal(ask(castSpell({ rows: [] }).spell, 9), null, "a spell with no rows asks nothing");
});

await ta("a Player seat is refused a spell that is no summoning spell; a GM seat is not", () => {
  const { spell } = castSpell({ rows: [] });
  spell.flags["acks-extras"].spell.schools = ["blast"];
  const req = (user) => ({ user, spell, source: creature(), count: 1 });
  assert.equal(summonRefusal(req(PLAYER_SEAT), NO_LOOKUPS), "badSpell");
  assert.equal(summonRefusal(req(GM_SEAT), NO_LOOKUPS), null);
  assert.equal(summonRefusal({ user: PLAYER_SEAT, spell: null, source: creature(), count: 1 }, NO_LOOKUPS), null, "no spell is lib's own spellRequired to refuse");
});

await ta("a spell with no rows of its own reads its library twin's, in the policy", () => {
  const twin = { flags: { "acks-extras": { spell: { effects: [summonRow({ ref: "def.invented.glimmerkin", amount: 1 })], duration: { shape: "fixed", value: 3, unit: "hours" } } } } };
  const { spell } = castSpell({ rows: [] });
  spell.flags["acks-extras"].cookbook = { id: "def.spell.invented" };
  const lookups = { byCookbookId: (type, id) => (type === "Item" && id === "def.spell.invented" ? twin : null), fromUuidSync: () => null };
  assert.deepEqual(summonRowsOf(spell, lookups).map((r) => r.ref), ["def.invented.glimmerkin"]);
  assert.equal(summonRefusal({ user: PLAYER_SEAT, spell, source: creature(), count: 2 }, lookups), "badCount");
  assert.equal(summonRefusal({ user: PLAYER_SEAT, spell, source: creature({ flags: {}, uuid: "x", name: "Other" }), count: 1 }, lookups), "notNamed");
});

await ta("registerCastSummon registers the policy only, once, replaces rather than doubles, and takes it back", async () => {
  let off = registerCastSummon();
  const policies = [];
  until(registerSummonPolicy((req) => (policies.push(req), null)), () => {
    const { spell } = castSpell({ rows: [summonRow({ ref: "def.invented.glimmerkin", amount: 1 })] });
    const summoner = { type: "character", items: new Map([["sp1", spell]]), testUserPermission: () => true, uuid: "Actor.caster1" };
    spell.parent = summoner;
    const verdict = (source, count, user = PLAYER_SEAT) => checkPlaceRequest({ user, summoner, source, count, spellId: "sp1" });
    assert.equal(verdict(creature({ flags: {}, uuid: "x", name: "Other" }), 1, GM_SEAT).reason, "notNamed", "the registered policy refuses through lib's own check, a Judge too");
    assert.equal(verdict(creature(), 2).reason, "badCount");
    assert.equal(verdict(creature(), 2, GM_SEAT).ok, true, "a Judge's count is warned by the cast's verdict and never refused here");
    assert.equal(verdict(creature(), 1).ok, true);
    const stale = off;
    off = registerCastSummon();
    stale();
    assert.equal(verdict(creature(), 2).reason, "badCount", "a stale handle after a second registration takes nothing down");
    off();
    off();
    assert.equal(verdict(creature({ flags: {}, uuid: "x", name: "Other" }), 1, GM_SEAT).ok, true, "removed, the policy no longer refuses");
  });
  registerCastSummon()();
});

await ta("a row naming a creature grants nothing: a named creature the asking seat cannot observe is unreadable, by uuid and by name, and a Judge is never refused", async () => {
  const logicModule = await import("../scripts/lib/summons-logic.mjs");
  assert.equal("registerSummonNaming" in logicModule, false, "no naming registry is left to grant an exemption");
  until(registerCastSummon(), () => {
    const rows = [summonRow({ ref: "Compendium.invented.Actor.abc", amount: 2 }), summonRow({ ref: "glimmerkin", amount: 2 })];
    const { spell } = castSpell({ rows });
    const summoner = { type: "character", items: new Map([["sp1", spell]]), testUserPermission: () => true, uuid: "Actor.caster1" };
    spell.parent = summoner;
    const shelf = (observes, over) => ({ ...creature(over), compendium: { testUserPermission: (user, lvl) => observes && lvl === "OBSERVER" } });
    const ask = (source, user = PLAYER_SEAT) => checkPlaceRequest({ user, summoner, source, count: 1, spellId: "sp1" });
    assert.equal(ask(shelf(false)).reason, "unreadable", "named by its uuid");
    assert.equal(ask(shelf(false, { uuid: "Compendium.invented.Actor.other", flags: {} })).reason, "unreadable", "named by its own name");
    assert.equal(ask(shelf(true)).ok, true, "the same creature on a shelf the seat can open");
    assert.equal(ask(shelf(false), GM_SEAT).ok, true, "a Judge is never refused");
    assert.equal(ask(shelf(false, { uuid: "x", name: "Other", flags: {} }), GM_SEAT).reason, "notNamed", "the rows' own policy still holds a Judge to the names");
    assert.equal(ask(null).reason, "badSource", "an unresolved creature is no creature");
  });
});

/* ------------------------------------------------------------------ */
/*  A cast's end                                                       */
/* ------------------------------------------------------------------ */

const { castRecordEnd, castEnded, announceEndedCast, sweepEndedCasts, postEnded, endedContent, bindCard: bindEndedCard } = await import("../scripts/magic/cast-expiry.mjs");
const { castSummons } = await import("../scripts/lib/summons.mjs");

/** An invented calendar: a minute of 50 seconds, an hour of 40 minutes; any other unit is unknown. */
const SECS = { seconds: 1, minutes: 50, hours: 2000 };
const secondsOf = (value, units) => (units in SECS ? value * SECS[units] : null);

/** A caster's record as a document gives it: source start and duration, the cast mark. */
const castRecordDoc = ({ start = 1000, value = 3, units = "minutes", role = "caster", ended, castId = "cast7", uuid = "Actor.c1.ActiveEffect.e1" } = {}) => {
  const mark = { spellUuid: "Actor.c1.Item.sp1", castId, casterUuid: "Actor.c1", role };
  if (ended != null) mark.ended = ended;
  return { uuid, _source: { start: { time: start }, duration: { value, units } }, flags: { "acks-extras": { spellEffect: mark } } };
};

t("a record ends at its start plus its duration on the world clock, by the calendar it is given", () => {
  assert.equal(castRecordEnd(castRecordDoc(), secondsOf), 1150);
  assert.equal(castRecordEnd(castRecordDoc({ units: "hours", value: 1 }), secondsOf), 3000);
});
t("a rounds record counts its rounds at the unit's round, a turn's seconds over its rounds", () => {
  assert.equal(ROUND_SECONDS, TURN_SECONDS / TIME_COUNTS.roundsPerTurn);
  assert.equal(castRecordEnd(castRecordDoc({ units: "rounds", value: 4 }), () => null), 1000 + 4 * ROUND_SECONDS);
});
t("a record with no duration, no start, a combat turn or a unit the calendar does not answer never ends on the clock", () => {
  assert.equal(castRecordEnd(castRecordDoc({ value: null }), secondsOf), null);
  assert.equal(castRecordEnd({ ...castRecordDoc(), _source: { duration: { value: 3, units: "minutes" } } }, secondsOf), null);
  assert.equal(castRecordEnd({ ...castRecordDoc(), _source: { start: { time: null }, duration: { value: 3, units: "minutes" } } }, secondsOf), null);
  assert.equal(castRecordEnd(castRecordDoc({ units: "turns" }), secondsOf), null);
  assert.equal(castRecordEnd(castRecordDoc({ units: "weeks" }), secondsOf), null);
});
t("only an open caster record whose end the clock has reached has ended", () => {
  const at = (worldTime, over) => castEnded(castRecordDoc(over), { worldTime, secondsOf });
  assert.equal(at(1149), false, "a second short");
  assert.equal(at(1150), true, "at its end");
  assert.equal(at(5000, { role: "recipient" }), false, "a recipient's record carries the same cast and is not announced");
  assert.equal(at(5000, { ended: 1200 }), false, "a stamped record is closed");
  assert.equal(castEnded({ _source: { start: { time: 0 }, duration: { value: 1, units: "seconds" } } }, { worldTime: 9, secondsOf }), false, "an effect no cast made");
});
t("a cast's tokens are found on every scene, by the caster and the cast id, and no other", () => {
  const tok = (summoner, castId) => ({ actor: { getFlag: (_s, key) => (key === "summonedBy" ? summoner : castId ? { castId } : null) } });
  const scenes = [{ tokens: [tok("Actor.c1", "cast7"), tok("Actor.c1", "cast8"), tok("Actor.c2", "cast7")] }, { tokens: [tok("Actor.c1", "cast7"), tok("Actor.c1", null)] }];
  assert.equal(castSummons({ uuid: "Actor.c1" }, "cast7", { scenes }).tokens.length, 2);
});
await ta("an ended cast is stamped before its card, and a second call finds it closed", async () => {
  const doc = castRecordDoc();
  const order = [];
  const deps = {
    worldTime: 1200,
    secondsOf,
    stamp: async (effect, time) => {
      order.push(["stamp", time]);
      effect.flags["acks-extras"].spellEffect.ended = time;
    },
    standing: () => [{ id: "t1" }, { id: "t2" }],
    post: async ({ tokens, record }) => order.push(["post", tokens.length, record.castId]),
  };
  assert.deepEqual(await announceEndedCast(doc, deps), { posted: true, n: 2 });
  assert.deepEqual(order, [["stamp", 1200], ["post", 2, "cast7"]]);
  assert.deepEqual(await announceEndedCast(doc, deps), { posted: false, reason: "closed" });
  assert.equal(order.length, 2, "nothing is stamped or posted twice");
});
await ta("an ended cast with nothing left standing is stamped and posts no card", async () => {
  const posts = [];
  const doc = castRecordDoc();
  const r = await announceEndedCast(doc, { worldTime: 1200, stamp: async (e, time) => { e.flags["acks-extras"].spellEffect.ended = time; }, standing: () => [], post: async () => posts.push(1) });
  assert.deepEqual(r, { posted: false, reason: "noneStanding" });
  assert.equal(posts.length, 0);
  assert.equal(spellEffectOf(doc).ended, 1200);
});
await ta("two steps of the clock before the stamp lands announce once", async () => {
  const doc = castRecordDoc();
  let release;
  const gate = new Promise((r) => { release = r; });
  const posts = [];
  const deps = { worldTime: 1200, secondsOf, stamp: async (e, time) => { await gate; e.flags["acks-extras"].spellEffect.ended = time; }, standing: () => [{}], post: async () => posts.push(1) };
  const first = announceEndedCast(doc, deps);
  const second = await announceEndedCast(doc, deps);
  release();
  await first;
  assert.deepEqual(second, { posted: false, reason: "closed" });
  assert.equal(posts.length, 1);
});
await ta("a sweep announces only the ended, open caster records, and one that throws leaves the rest", async () => {
  const actors = [
    { effects: [castRecordDoc({ uuid: "a" }), castRecordDoc({ uuid: "b", start: 1190 }), castRecordDoc({ uuid: "c", ended: 1100 })] },
    { effects: [castRecordDoc({ uuid: "d", castId: "boom" }), castRecordDoc({ uuid: "e", castId: "cast9" })] },
  ];
  const posted = [];
  const errors = [];
  await holding(console, { error: (...args) => errors.push(args) }, async () => {
    const out = await sweepEndedCasts(actors, {
      worldTime: 1200,
      secondsOf,
      stamp: async (e, time) => { e.flags["acks-extras"].spellEffect.ended = time; },
      standing: (record) => {
        if (record.castId === "boom") throw new Error("invented failure");
        return [{}];
      },
      post: async ({ record }) => posted.push(record.castId),
    });
    assert.equal(out.length, 2, "a and e; b has time left, c was stamped, d threw");
  });
  assert.deepEqual(posted, ["cast7", "cast9"]);
  assert.equal(errors.length, 1, "the throw is logged");
});
/** The globals the ended card reads, for `putBack`, and every message posted from here on. */
function chatKept() {
  const prior = { game: globalThis.game, ChatMessage: globalThis.ChatMessage, fromUuidSync: globalThis.fromUuidSync };
  const made = [];
  globalThis.ChatMessage = { getSpeaker: () => ({}), create: async (data) => (made.push(data), data) };
  return { made, prior };
}
await ta("the ended card's flag carries the outcome the control ended in, and a card with no outcome carries none", async () => {
  const { made, prior } = chatKept();
  globalThis.game = { i18n: { format: (key) => key, localize: (key) => key }, users: [{ id: "gm1", isGM: true }, { id: "p1", isGM: false }] };
  globalThis.game.users.get = (id) => globalThis.game.users.find((u) => u.id === id);
  globalThis.fromUuidSync = () => null;
  try {
    const effect = { name: "Invented", parent: { uuid: "Actor.c1", name: "Invented Caster", ownership: { default: 0, p1: 3 }, testUserPermission: (user) => user.id === "p1" } };
    const record = { spellUuid: "Actor.c1.Item.sp1", castId: "cast7", casterUuid: "Actor.c1" };
    await postEnded({ effect, record, tokens: [{}], outcome: "hostile" });
    await postEnded({ effect, record, tokens: [{}], outcome: "stays" });
    await postEnded({ effect, record, tokens: [{}] });
    assert.deepEqual(made.map((m) => [m.flags["acks-extras"].castEnded.casterUuid, m.flags["acks-extras"].castEnded.castId, m.flags["acks-extras"].castEnded.outcome]), [
      ["Actor.c1", "cast7", "hostile"],
      ["Actor.c1", "cast7", "stays"],
      ["Actor.c1", "cast7", undefined],
    ]);
    assert.equal("outcome" in made[2].flags["acks-extras"].castEnded, false, "a card with no outcome carries none");
    assert.deepEqual([...made[0].whisper].sort(), ["gm1", "p1"], "the card still goes to the GMs and the caster's owners");
  } finally {
    putBack(prior);
  }
});
await ta("the ended card names who left the party and who stays on the roster, each on a line of its own, from what the control answered", async () => {
  const { made, prior } = chatKept();
  globalThis.game = { i18n: { format: (key, data) => `${key}|${data?.names ?? ""}`, localize: (key) => key }, users: [{ id: "gm1", isGM: true }] };
  globalThis.game.users.get = (id) => globalThis.game.users.find((u) => u.id === id);
  globalThis.fromUuidSync = () => null;
  try {
    const effect = { name: "Invented", parent: { uuid: "Actor.c1", name: "Invented Caster", ownership: {} } };
    const record = { spellUuid: "Actor.c1.Item.sp1", castId: "cast7", casterUuid: "Actor.c1" };
    await postEnded({ effect, record, tokens: [{}], outcome: "hostile", left: [{ name: "Invented Wolf" }, { name: "Invented Bat" }], kept: [{ name: "Invented Owl" }] });
    await postEnded({ effect, record, tokens: [{}], outcome: "hostile" });
    assert.ok(made[0].content.includes("leftParty|Invented Wolf, Invented Bat") && made[0].content.includes("keptInParty|Invented Owl"));
    assert.equal(made[1].content.includes("leftParty") || made[1].content.includes("keptInParty"), false, "no departure, no line");
    const posts = [];
    const doc = { uuid: "Actor.c1.ActiveEffect.e1", flags: { "acks-extras": { spellEffect: { role: "caster", castId: "cast9", casterUuid: "Actor.c1" } } } };
    await announceEndedCast(doc, { worldTime: 5, stamp: async () => {}, standing: () => ({ tokens: [{}], held: [{}] }), post: async (o) => posts.push(o), control: async () => ({ ok: true, outcome: "hostile", left: [{ name: "Invented Wolf" }], kept: [] }) });
    assert.deepEqual([posts[0].left, posts[0].kept], [[{ name: "Invented Wolf" }], []], "what the control answered is handed to the card");
  } finally {
    putBack(prior);
  }
});
await ta("the ended card's flag keeps what a redraw reads (the names, the count, who left), its content is a function of that flag, and the select is drawn for a seat that owns every creature the cast has standing now", async () => {
  const { made, prior } = chatKept();
  const stamped = (name, uuid, isOwner) => ({ name, uuid, texture: { src: "" }, actor: { isOwner, getFlag: (scope, key) => (scope !== "acks-extras" ? undefined : key === "summonedBy" ? "Actor.c1" : key === "summon" ? { castId: "cast7" } : undefined) } });
  let standing = [stamped("Invented Wolf", "Scene.s1.Token.t1", true)];
  globalThis.game = { i18n: { format: (key, data) => `${key}|${JSON.stringify(data ?? {})}`, localize: (key) => key }, users: [{ id: "gm1", isGM: true }], user: { id: "p1", isGM: false }, scenes: { * [Symbol.iterator]() { yield { tokens: standing }; } } };
  globalThis.game.users.get = (id) => globalThis.game.users.find((u) => u.id === id);
  globalThis.fromUuidSync = (uuid) => (uuid === "Actor.c1" ? { uuid: "Actor.c1", isOwner: true } : (standing.find((t) => t.uuid === uuid) ?? null));
  try {
    const effect = { name: "Invented", parent: { uuid: "Actor.c1", name: "Invented Caster", ownership: {} } };
    const record = { spellUuid: "Actor.c1.Item.sp1", castId: "cast7", casterUuid: "Actor.c1" };
    const tokens = [{ name: "Invented Wolf", uuid: "Scene.s1.Token.t1" }];
    const held = [{ name: "Invented Owl", img: "", partyId: "pty", actorId: "m2" }];
    await postEnded({ effect, record, tokens, held, outcome: "hostile", left: [{ name: "Invented Owl", partyId: "pty", actorId: "m2", tokenUuid: "Scene.s9.Token.n" }] });
    const flag = made[0].flags["acks-extras"].castEnded;
    assert.deepEqual([flag.spellName, flag.casterName, flag.n, flag.left], ["Invented", "Invented Caster", 2, [{ name: "Invented Owl" }]]);
    assert.equal("summons" in flag, false, "the card lists no creatures: the select reads them live");
    assert.equal(made[0].content, endedContent(flag), "the stored content is the flag drawn");
    assert.ok(endedContent({ ...flag, outcome: "control" }).includes("castEnded.underControl") && !endedContent({ ...flag, outcome: "control" }).includes("castEnded.hostile|"), "set back under control the hostile line goes");
    assert.ok(endedContent({ ...flag, outcome: "gone" }).includes("castEnded.gone"));
    assert.ok(endedContent({ ...flag, outcome: "hostile" }).includes("castEnded.hostile|") && endedContent(flag).includes("data-acks-extras-cast-dismiss"));
    assert.equal(endedContent({ ...flag, outcome: "gone" }).includes("data-acks-extras-cast-dismiss"), false, "nothing is left to dismiss once the creatures went");

    // The select, drawn by the render hook for a seat that owns every creature the cast has standing.
    const root = { children: [], append(...n) { this.children.push(...n); } };
    const el = (tag) => ({ tag, attrs: {}, children: [], listeners: {}, setAttribute(k, v) { this.attrs[k] = String(v); }, append(...n) { this.children.push(...n); }, addEventListener(type, fn) { this.listeners[type] = fn; } });
    const html = { ownerDocument: { createElement: el }, querySelector: (sel) => (sel === ".acks-extras-cast-ended" ? root : null), querySelectorAll: () => [] };
    const message = { id: "m9", flags: { "acks-extras": { castEnded: { ...flag } } }, getFlag: (scope, key) => (scope === "acks-extras" && key === "castEnded" ? flag : undefined) };
    bindEndedCard(message, html);
    assert.equal(root.children.filter((c) => c.tag === "div").length, 1, "drawn into the ended card");
    root.children.length = 0;
    standing = [stamped("Invented Wolf", "Scene.s1.Token.t1", true), stamped("Invented Bat", "Scene.s1.Token.t2", false)];
    bindEndedCard(message, html);
    assert.equal(root.children.length, 0, "a seat that owns not every creature is drawn none");
    standing = [stamped("Invented Wolf", "Scene.s1.Token.t1", true)];
    root.children.length = 0;
    const goneFlag = { ...flag, outcome: "gone" };
    bindEndedCard({ id: "m8", flags: { "acks-extras": { castEnded: goneFlag } }, getFlag: () => goneFlag }, html);
    assert.equal(root.children.length, 0, "a card whose creatures went is drawn no select");
    standing = [];
    bindEndedCard(message, html);
    assert.equal(root.children.length, 0, "a cast with nothing standing lists no creature and draws none");
    standing = [stamped("Invented Wolf", "Scene.s1.Token.t1", true)];
    const oldFlag = { casterUuid: "Actor.c1", castId: "cast7", outcome: "stays" };
    bindEndedCard({ id: "m7", flags: { "acks-extras": { castEnded: oldFlag } }, getFlag: () => oldFlag }, html);
    assert.equal(root.children.length, 0, "a card posted before the flag kept its names cannot be redrawn, so it draws none");
  } finally {
    putBack(prior);
  }
});
t("the ended card's Dismiss is drawn for an owner of the caster, for a GM seat alone once the creatures turned hostile, and for nobody else", () => {
  const seat = ({ isGM = false, owner = false, outcome } = {}) => {
    globalThis.game = { user: { isGM } };
    globalThis.fromUuidSync = (uuid) => (uuid === "Actor.c1" ? { isOwner: owner } : null);
    const button = { removed: false, listeners: 0, remove() { this.removed = true; }, addEventListener() { this.listeners += 1; } };
    const flag = { casterUuid: "Actor.c1", castId: "cast7", ...(outcome ? { outcome } : {}) };
    bindEndedCard({ getFlag: (scope, key) => (scope === "acks-extras" && key === "castEnded" ? flag : undefined) }, { querySelectorAll: (sel) => (sel === "[data-acks-extras-cast-dismiss]" ? [button] : []) });
    return !button.removed && button.listeners === 1;
  };
  holding(globalThis, { game: globalThis.game, fromUuidSync: globalThis.fromUuidSync }, () => {
    assert.equal(seat({ owner: true, outcome: "stays" }), true, "an owner of the caster keeps it with no GM seat");
    assert.equal(seat({ owner: true }), true, "a card made with no outcome draws it for an owner");
    assert.equal(seat({ owner: true, outcome: "hostile" }), false, "an owner loses it where the creatures turned hostile");
    assert.equal(seat({ isGM: true, owner: true, outcome: "hostile" }), true, "a GM seat keeps it there");
    assert.equal(seat({ owner: false, outcome: "stays" }), false, "a seat that owns nothing is shown none");
    assert.equal(seat({ isGM: false, owner: false }), false);
  });
});
t("the cast-end card's strings exist, and the record's stamp is read back", () => {
  for (const key of ["ACKS-MAGIC.castEnded.text", "ACKS-MAGIC.castEnded.dismiss"]) assert.equal(typeof lang[key], "string", key);
  assert.equal(spellEffectOf(castRecordDoc({ ended: 77 })).ended, 77);
  assert.equal("ended" in spellEffectOf(castRecordDoc()), false, "an open record carries no stamp");
});

/* ------------------------------------------------------------------ */
/*  Area measure and extent, and the scope a row carries               */
/* ------------------------------------------------------------------ */

t("areaExtent normalizes a radius, a diameter and a length to feet, and says nothing for a size with no known measure", () => {
  assert.deepEqual(areaExtent({ measure: "radius", size: 4 }), { measure: "radius", radius: 4, diameter: 8, length: null, width: null, height: null });
  assert.deepEqual(areaExtent({ measure: "diameter", size: 6, height: 3 }), { measure: "diameter", radius: 3, diameter: 6, length: null, width: null, height: 3 });
  assert.deepEqual(areaExtent({ measure: "length", size: 30, width: 5 }), { measure: "length", radius: null, diameter: null, length: 30, width: 5, height: null });
  assert.equal(areaExtent({ measure: "length", size: 30 }).width, null, "a length with no width has none");
  const bare = areaExtent({ size: 12, height: 2 });
  assert.deepEqual([bare.measure, bare.radius, bare.diameter, bare.length, bare.height], ["", null, null, null, 2], "a size alone is not an extent; a height needs no measure");
  assert.equal(areaExtent({ measure: "breadth", size: 12 }).radius, null, "an unknown measure is none");
  for (const size of [null, undefined, NaN, "x", -1]) assert.equal(areaExtent({ measure: "radius", size }).radius, null, `size ${size}`);
  assert.equal(areaExtent({ measure: "radius", size: 0 }).diameter, 0, "zero is a figure");
  assert.deepEqual(areaExtent(), { measure: "", radius: null, diameter: null, length: null, width: null, height: null });
});

t("areaExtent converts the spell's unit to feet through the shared unit table", () => {
  assert.equal(areaExtent({ measure: "radius", size: 2, unit: "feet" }).radius, 2);
  assert.equal(areaExtent({ measure: "radius", size: 2, unit: "" }).radius, 2, "no unit is feet");
  assert.equal(areaExtent({ measure: "diameter", size: 1, unit: "miles" }).diameter, SCENE_UNITS.mi.feet);
  assert.equal(areaExtent({ measure: "length", size: 1, width: 2, height: 3, unit: "miles" }).width, 2 * SCENE_UNITS.mi.feet, "every length is converted");
  assert.equal(areaExtent({ measure: "radius", size: 3, unit: "unheard-of" }).radius, 3, "an unknown unit counts as feet");
});

// The spell primitive's schema needs the data-field classes at import; these record what each was built from.
const schemaProbe = await (async () => {
  return holding(globalThis, { foundry: {
    abstract: { DataModel: class {} },
    data: { fields: plainFields },
  } }, async () => {
    const { default: SpellExtras } = await import("../scripts/magic/spell-extras.mjs");
    return SpellExtras.defineSchema();
  });
})();

t("the area measures are a closed set, and the spell schema carries the new area fields", () => {
  assert.deepEqual(Object.keys(MAGIC_VOCAB.areaMeasure), ["radius", "diameter", "length"]);
  assert.deepEqual(Object.keys(schemaProbe.target.fields.area.fields), ["shape", "measure", "size", "width", "unit", "height"], "an Overview submit normalizes through these keys");
});

t("the spell schema carries a corruption kind from the closed set, and its lang keys exist", () => {
  const choices = schemaProbe.corruption.a.choices;
  assert.deepEqual(Array.isArray(choices) ? choices : Object.keys(choices), ["none", "creates", "souls"]);
  assert.equal(schemaProbe.corruption.a.initial, "", "blank, which reads as none");
  assert.deepEqual(Object.keys(vocabChoices("corruptionKind")), ["none", "creates", "souls"]);
  for (const key of ["corruption", "corruptionHint", "corruptionTip.multiplier", "corruptionTip.byHand", "corruptionTip.cite", "corruptionCite"]) {
    assert.equal(typeof lang[`ACKS-MAGIC.overview.${key}`], "string", key);
  }
});

t("the Corruption control draws on a gnostic list or a stored kind, and its tooltip names the multiplier and the page", () => {
  const say = (key, data = {}) => `${key}${Object.keys(data).length ? JSON.stringify(data) : ""}`;
  assert.equal(corruptionKindOf(""), "none");
  assert.equal(corruptionKindOf(undefined), "none");
  assert.equal(corruptionKindOf("zorbed"), "none");
  assert.equal(corruptionKindOf("souls"), "souls");
  assert.equal(corruptionShown({ lists: [{ source: " Gnostic " }] }), true, "folded and trimmed");
  assert.equal(corruptionShown({ lists: [{ source: "GNOSIS" }] }), true);
  assert.equal(corruptionShown({ lists: [{ source: "arcane" }, { source: "" }] }), false);
  assert.equal(corruptionShown({ lists: [{ source: "arcane" }], corruption: "creates" }), true, "a stored kind stays reachable");
  assert.equal(corruptionShown({ lists: [{ source: "arcane" }], corruption: "none" }), false);
  assert.equal(corruptionShown({}), false);
  const page = say("overview.corruptionTip.cite", { cite: say("overview.corruptionCite") });
  assert.equal(corruptionTip("souls", null, say), page, "no table read: the page reference alone");
  assert.equal(corruptionTip("souls", { corruption: { creates: 4, souls: null }, cites: {} }, say), page, "a null figure is not shown");
  const prose = { corruption: { creates: 4, souls: 9 }, cites: { souls: "X p.1" }, byHand: { creates: false, souls: false } };
  assert.equal(corruptionTip("souls", prose, say), `${say("overview.corruptionTip.multiplier", { value: "9" })} · ${say("overview.corruptionTip.cite", { cite: "X p.1" })}`);
  assert.equal(corruptionTip("creates", prose, say), `${say("overview.corruptionTip.multiplier", { value: "4" })} · ${page}`, "the shipped reference stands in for a missing cite");
  assert.equal(corruptionTip("none", prose, say), page, "none has no multiplier part");
  const byHand = corruptionTip("souls", { ...prose, byHand: { creates: false, souls: true }, cites: { souls: null } }, say);
  assert.ok(byHand.includes("overview.corruptionTip.byHand") && byHand.endsWith(page), byHand);
});

t("a normalized effect row keeps a nested scope: the schema holds exactly the branch keys, one level deep, with no sign", () => {
  const row = schemaProbe.effects.element.fields;
  const branch = row.anyOf.element.fields;
  assert.deepEqual(Object.keys(branch).sort(), [...V.SCOPE_BRANCH_FIELDS].sort());
  assert.ok(!("anyOf" in branch) && !("sign" in branch));
  for (const key of V.SCOPE_BRANCH_FIELDS) assert.ok(key in row, `the row itself holds ${key}`);
});

{
  // The row editor declares a window class at load, so it needs the two application bases.
  const priorFoundry = globalThis.foundry;
  const priorGame = globalThis.game;
  globalThis.foundry = { applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class { render() {} async _prepareContext() { return {}; } close() {} static* instances() { for (const app of globalThis.foundry.applications.instances?.values() ?? []) if (app instanceof this) yield app; } } } }, utils: {} };
  globalThis.game = { i18n: { format: (key) => key, localize: (key) => key } };
  const { mergeRowEdit, anyOfText, fieldsForType, effectRowActions, EffectRowEditor } = await import("../scripts/lib/apps/effect-row-editor.mjs");
  globalThis.foundry = priorFoundry;
  globalThis.game = priorGame;

  const stored = {
    type: "modifier",
    target: "ac",
    origin: "register",
    vsKinds: ["alpha"],
    anyOf: [{ vsEnemy: true, vsAlignmentOf: "source", vsAlignmentMode: "except" }, { vsKinds: ["beta"], vsAlignment: "chaotic" }],
  };

  t("a row-editor submit keeps a nested anyOf as stored, edits the flat scope beside it, and hands the row to the Judge", () => {
    const next = mergeRowEdit(stored, { vsKinds: ["gamma"], vsEnemy: true, note: "x" });
    assert.deepEqual(next.anyOf, stored.anyOf, "the branches are carried over untouched");
    assert.deepEqual(next.vsKinds, ["gamma"], "the flat scope takes the edit");
    assert.equal(next.origin, "", "any edit clears the importer's stamp");
    assert.equal(stored.origin, "register", "the stored row is not written through");
    assert.deepEqual(mergeRowEdit(stored, { anyOf: { 1: { vsKinds: ["gamma"] } } }).anyOf, [stored.anyOf[0], { vsKinds: ["gamma"], vsAlignment: "chaotic" }], "a branch's own controls edit that branch alone");
    assert.equal(mergeRowEdit({ type: "modifier" }, { note: "x" }).anyOf, undefined, "a row with none gains none");
    assert.deepEqual(mergeRowEdit({ value: { kind: "flat", flat: 1 } }, { value: { flat: 2 } }).value, { kind: "flat", flat: 2 }, "a value fragment merges into the stored value");
  });

  t("a light level chosen on a modifier row sets its light gate, a change replaces it, and blank clears it", () => {
    const plain = { type: "modifier", target: "attackThrow" };
    const set = mergeRowEdit(plain, { gate: { light: "daylight" } });
    assert.deepEqual(set.gate, { kind: "light", light: "daylight" }, "a level makes the gate");
    assert.equal(plain.gate, undefined, "the stored row is not written through");
    const changed = mergeRowEdit(set, { gate: { light: "dim" } });
    assert.deepEqual(changed.gate, { kind: "light", light: "dim" }, "another level replaces the first");
    assert.equal(mergeRowEdit(changed, { gate: { light: "" } }).gate, undefined, "blank removes the gate");
    assert.equal("gate" in mergeRowEdit(plain, { gate: { light: "" } }), false, "blank on a row with no gate gives it none");
    assert.deepEqual(mergeRowEdit({ ...set, gate: { ...set.gate, armourMax: "light" } }, { gate: { light: "" } }).gate, { armourMax: "light" }, "clearing keeps what else the gate holds, minus the kind");
    assert.deepEqual(mergeRowEdit(set, { note: "x" }).gate, set.gate, "an edit that does not name the level leaves the gate");
  });

  await ta("a spell row's cast fields are edited per kind, each with a label and a tooltip in the lang file", async () => {
    const { readFileSync } = await import("node:fs");
    const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
    const kinds = {
      damage: ["saveEffect", "delivery", "extraordinary", "recur", "recurAt", "recurSave", "recurTarget", "exemptSizeFrom", "max", "pick", "pickOption", "reversed"],
      heal: ["saveEffect", "max", "pick", "pickOption", "reversed"],
      conditionGrant: ["saveEffect", "lasts", "rounds", "recur", "recurAt", "recurSave", "recurTarget", "exemptSizeFrom", "pick", "pickOption", "reversed"],
      conditionRemove: ["pick", "pickOption"],
      modifier: ["stacksWith", "notStacksWith", "pick", "pickOption"],
      ignite: ["lasts", "rounds", "reversed", "pick", "pickOption"],
      summon: ["pick", "pickOption"],
    };
    for (const [kind, names] of Object.entries(kinds)) {
      for (const name of names) {
        assert.ok(fieldsForType(kind).includes(name), `${kind} edits ${name}`);
        assert.ok(lang[`ACKS-LIB.effectEditor.field.${name}`], `a label for ${name}`);
        assert.ok(lang[`ACKS-LIB.effectEditor.tip.${name}`], `a tooltip for ${name}`);
      }
    }
    for (const word of ["Yes", "No"]) assert.ok(Object.values(lang).includes(word));
    assert.ok(lang["ACKS-LIB.effectEditor.field.key"] && lang["ACKS-LIB.effectEditor.tip.key"], "the read-only key has its words");
    assert.ok(!fieldsForType("damage").includes("key"), "the key is shown from the row, not offered as a kind's field");
    assert.ok(fieldsForType("ignite").includes("appliesTo") && !fieldsForType("ignite").includes("value"), "an ignite row names whom it lights and carries no figure");
  });

  t("the extraordinary select is three-state: unset stores null, yes and no store the booleans, and a form without it leaves it", () => {
    const row = { type: "damage", key: "scorch", extraordinary: null };
    assert.equal(mergeRowEdit(row, { extraordinary: "true" }).extraordinary, true);
    assert.equal(mergeRowEdit(row, { extraordinary: "false" }).extraordinary, false, "a no is a value, not an unset");
    assert.equal(mergeRowEdit({ ...row, extraordinary: true }, { extraordinary: "" }).extraordinary, null, "unset returns to null");
    assert.equal(mergeRowEdit({ ...row, extraordinary: false }, { note: "x" }).extraordinary, false, "a form that does not carry it leaves it");
    assert.equal(mergeRowEdit(row, { extraordinary: true }).extraordinary, true, "a real boolean passes");
  });

  t("a form sent back as the row stands is no edit: the row keeps its mark, its list's order and its gate", () => {
    const row = { type: "damage", key: "scorch", origin: "register", amount: 2, damage: ["fire", "cold"], extraordinary: null, gate: { kind: "", noShield: null, loadMax: null } };
    const asItStands = { type: "damage", key: "scorch", amount: "2", damage: ["cold", "fire"], extraordinary: "", note: "", gate: { armourMax: "", noShield: false } };
    assert.deepEqual(mergeRowEdit(row, asItStands), row);
    const { origin, damage, gate, note } = mergeRowEdit(row, { ...asItStands, note: "mine" });
    assert.deepEqual({ origin, damage, gate, note }, { origin: "", damage: row.damage, gate: row.gate, note: "mine" }, "an edit changes what it names and the mark");
    assert.equal(mergeRowEdit(row, { ...asItStands, extraordinary: "false" }).origin, "", "a no is an edit");
    // As a world stores a modifier's gate: every field of it, each mark that is off written down.
    const stored = { type: "modifier", key: "steady", origin: "register", gate: { kind: "", light: "", noShield: null, status: "", ambush: false, occasion: false } };
    const untouched = { type: "modifier", key: "steady", gate: { light: "", status: "", occasion: false, ambush: false } };
    assert.deepEqual(mergeRowEdit(stored, untouched), stored, "a mark that is off, sent back off, is no edit");
    assert.equal(mergeRowEdit(stored, { ...untouched, gate: { ...untouched.gate, ambush: true } }).origin, "", "a mark set is an edit");
    const poisoned = { ...stored, gate: { ...stored.gate, kind: "status", status: "poisoned" } };
    assert.deepEqual(mergeRowEdit(poisoned, { ...untouched, gate: { ...untouched.gate, status: "poisoned" } }), poisoned, "nor on a gate that names a status");
  });

  t("a row's key is typed and never emptied, and an edit still hands a register row to the Judge", () => {
    const row = { type: "damage", key: "scorch", origin: "register", pick: "a" };
    const next = mergeRowEdit(row, { key: "other", pick: "b", reversed: true, saveEffect: "half" });
    assert.equal(next.key, "other", "a typed key is stored");
    assert.equal(mergeRowEdit(row, { key: "" }).key, "scorch", "an emptied box keeps the key");
    assert.equal("key" in mergeRowEdit({ type: "damage" }, { key: "" }), false, "an empty box adds none");
    assert.deepEqual([next.pick, next.reversed, next.saveEffect, next.origin], ["b", true, "half", ""]);
    assert.equal("key" in mergeRowEdit({ type: "damage" }, { pick: "a" }), false, "a row with no key gains none");
  });

  t("a light level never replaces a gate of another kind, and the armour limit fields are unchanged", () => {
    const status = { type: "modifier", gate: { kind: "status", status: "poisoned" } };
    assert.deepEqual(mergeRowEdit(status, { gate: { light: "daylight" } }).gate, status.gate, "a status gate stays as stored");
    assert.deepEqual(mergeRowEdit(status, { gate: { light: "" } }).gate, status.gate, "blank leaves it too");
    const limit = { type: "limitation", gate: { kind: "armourCeiling", armourMax: "light", noShield: false } };
    assert.deepEqual(mergeRowEdit(limit, { gate: { armourMax: "medium", noShield: true } }).gate, { kind: "armourCeiling", armourMax: "medium", noShield: true }, "an armour edit merges as before");
    assert.deepEqual(mergeRowEdit({ type: "limitation" }, { gate: { armourMax: "light" } }).gate, { armourMax: "light", kind: "armourCeiling" }, "a first armour field takes the armour kind");
    assert.deepEqual(mergeRowEdit(limit, { gate: { light: "dim" } }).gate, limit.gate, "a stray light value cannot touch an armour gate");
  });

  await ta("the fields a spell's rows gained are edited per kind, each with a label and a tooltip in the lang file", async () => {
    const { readFileSync } = await import("node:fs");
    const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
    const said = (part) => lang[`ACKS-LIB.effectEditor.${part}`];
    const kinds = {
      modifier: ["ownSave", "ifHas", "pickKind", "attackKinds", "gate.status", "gate.occasion", "endsOn"],
      ward: ["saveEffect", "endsOn"],
      grants: ["appliesTo", "mode", "value", "atLevelNum", "atLevelDen"],
      modifies: ["appliesTo", "appliesToRoll", "ifHas"],
      conditionGrant: ["untimed", "endsOn", "exemptSizeOver"],
      ignite: ["endsOn"],
      damage: ["exemptSizeOver"],
      slay: ["appliesTo", "saveEffect", "reversed"],
      destroyItem: ["appliesTo", "saveEffect", "reversed"],
      spellcastingMod: ["target", "value", "schools", "elements", "bySelection", "saveCategories", "perDie", "stacksWith", "notStacksWith", "ifHas"],
    };
    const mine = ["ownSave", "pickKind", "attackKinds", "endsOn", "untimed", "exemptSizeOver", "ifHas", "appliesToRoll", "schools", "elements", "bySelection", "saveCategories", "perDie", "gate.status", "gate.occasion"];
    for (const [kind, names] of Object.entries(kinds)) {
      for (const name of names) {
        assert.ok(fieldsForType(kind).includes(name), `${kind} edits ${name}`);
        assert.ok(said(`field.${name}`), `a label for ${name}`);
      }
    }
    for (const name of mine.filter((n) => n !== "gate.status")) assert.ok(said(`tip.${name}`), `a tooltip for ${name}`);
    for (const key of ["statusTip", "statusLocked", "tip.cite", "attackKind.melee", "attackKind.missile", "attackKind.thrown", "endsOn.damage", "endsOn.attack", "bucket.casterLevel", "bucket.save", "bucket.damage"]) assert.ok(said(key), key);
    assert.ok(!fieldsForType("slay").includes("value") && !fieldsForType("destroyItem").includes("range"), "neither kind offers a figure it never reads");
  });

  t("a cast's own fields are left off an ability's row; the narrowing ones stay, and a spellcasting row still stacks", () => {
    for (const name of ["ownSave", "pickKind", "endsOn", "untimed", "exemptSizeOver"]) {
      assert.ok(!fieldsForType("modifier", "ability").includes(name), `a modifier offers ${name} to an ability`);
      assert.ok(!fieldsForType("conditionGrant", "ability").includes(name), `a condition row offers ${name} to an ability`);
    }
    for (const name of ["attackKinds", "ifHas", "gate.status", "gate.occasion"]) assert.ok(fieldsForType("modifier", "ability").includes(name), `an ability's modifier edits ${name}`);
    const cast = fieldsForType("spellcastingMod", "ability");
    for (const name of ["schools", "elements", "bySelection", "saveCategories", "perDie", "stacksWith", "notStacksWith", "ifHas"]) assert.ok(cast.includes(name), `a spellcasting row edits ${name}`);
    assert.ok(!fieldsForType("modifier", "ability").includes("stacksWith"), "the exemption is the spellcasting row's alone");
  });

  t("a status named on a modifier makes its gate, a blank one clears it, and it never replaces another kind", () => {
    const plain = { type: "modifier", target: "save" };
    const set = mergeRowEdit(plain, { gate: { light: "", status: "alpha", occasion: false } });
    assert.deepEqual(set.gate, { kind: "status", status: "alpha" }, "a status on a gateless row makes a status gate, with no occasion mark");
    const marked = mergeRowEdit(set, { gate: { status: "alpha", occasion: true } });
    assert.deepEqual(marked.gate, { kind: "status", status: "alpha", occasion: true });
    assert.deepEqual(mergeRowEdit(marked, { gate: { status: "beta", occasion: false } }).gate, { kind: "status", status: "beta" }, "the mark goes when it is cleared");
    assert.equal(mergeRowEdit(marked, { gate: { status: "", occasion: true } }).gate, undefined, "a blank status removes the gate");
    assert.equal("gate" in mergeRowEdit(plain, { gate: { status: "", occasion: false } }), false, "blank on a gateless row gives it none");
    const light = { type: "modifier", gate: { kind: "light", light: "dim" } };
    assert.deepEqual(mergeRowEdit(light, { gate: { status: "alpha", occasion: true } }).gate, light.gate, "a light gate stays as stored");
    assert.deepEqual(mergeRowEdit(marked, { note: "x" }).gate, marked.gate, "an edit that does not name the status leaves the gate");
    assert.deepEqual(mergeRowEdit({ ...marked, gate: { ...marked.gate, loadMax: 3 } }, { gate: { status: "" } }).gate, { loadMax: 3 }, "clearing keeps what else the gate holds, minus the kind");
    assert.ok(!("status" in mergeRowEdit(light, { gate: { light: "dim", status: "alpha" } }).gate), "a status never rides into a light gate");
  });

  t("the set and list fields a row gained are replaced as the window holds them", () => {
    const row = { type: "conditionGrant", conditions: ["alpha"], untimed: ["alpha"], endsOn: ["damage"], attackKinds: ["melee"], ifHas: ["x"], schools: ["one"] };
    const next = mergeRowEdit(row, { endsOn: ["damage", "attack"], untimed: [], attackKinds: ["missile"], ifHas: ["y", "z"], schools: [] });
    assert.deepEqual([next.endsOn, next.untimed, next.attackKinds, next.ifHas, next.schools], [["damage", "attack"], [], ["missile"], ["y", "z"], []]);
  });

  // A window's context is read after an await, so the test is awaited and the globals it set are still its own.
  await ta("the window offers an untimed pick from the row's own conditions, locks a status under another gate, and names the page on a blank located figure", async () => {
    await holding(globalThis, { foundry: { applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class {} } }, utils: { randomID: () => "x", getProperty: (o, path) => path.split(".").reduce((v, k) => v?.[k], o) } }, game: { i18n: { format: (key, data) => key + (data?.cite ? ` ${data.cite}` : ""), localize: (key) => key } } }, async () => {
      const open = async (row, store = {}) => {
        const editor = new EffectRowEditor({ store: { key: "k", label: "L", domain: "spell", read: () => [row], write: async () => {}, ...store }, index: 0 });
        return (await editor._prepareContext({})).fields;
      };
      const none = await open({ type: "conditionGrant" });
      assert.ok(none.every((f) => !(f.name === "untimed")), "a row that lists no condition offers no clock pick");
      const some = (await open({ type: "conditionGrant", conditions: ["alpha"], untimed: ["beta"] })).find((f) => f.name === "untimed");
      assert.deepEqual(some.options.map((o) => [o.key, o.checked]), [["alpha", false], ["beta", true]], "the row's conditions and what it already stores");
      const kinds = (await open({ type: "modifier", attackKinds: ["melee"] })).find((f) => f.name === "attackKinds");
      assert.deepEqual(kinds.options.filter((o) => o.checked).map((o) => o.key), ["melee"]);
      const locked = await open({ type: "modifier", gate: { kind: "light", light: "dim" } });
      assert.ok(locked.find((f) => f.name === "gate.status").disabled && locked.find((f) => f.name === "gate.occasion").disabled, "a light gate locks the status fields");
      assert.ok(!locked.find((f) => f.name === "gate.light").disabled, "and not its own");
      const free = await open({ type: "modifier", gate: { kind: "status", status: "alpha" } });
      assert.ok(!free.find((f) => f.name === "gate.status").disabled && free.find((f) => f.name === "gate.light").disabled, "a status gate locks the light level instead");
      const named = await open({ type: "conditionGrant", exemptSizeFrom: "alpha" }, { cite: "p. 9" });
      assert.ok(!named.find((f) => f.name === "exemptSizeFrom").tip.includes("p. 9"), "a figure that is set carries no reference");
      assert.ok(named.find((f) => f.name === "exemptSizeOver").tip.includes("p. 9"), "a blank located figure carries the page");
      const bare = await open({ type: "conditionGrant" });
      assert.ok(!bare.find((f) => f.name === "exemptSizeOver").tip.includes("tip.cite"), "a store that names no page adds none");
      const own = (await open({ type: "spellcastingMod" })).find((f) => f.name === "target");
      assert.deepEqual(own.list.map((o) => o.key), ["casterLevel", "save", "damage", "ceremony"], "a spellcasting row's target offers its figures");
    });
  });

  await ta("a light row's radius carries the hint, and the store's page alone while it is blank", async () => {
    await holding(globalThis, { foundry: { applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class {} } }, utils: { randomID: () => "x", getProperty: (o, path) => path.split(".").reduce((v, k) => v?.[k], o) } }, game: { i18n: { format: (key, data) => key + (data?.cite ? ` ${data.cite}` : ""), localize: (key) => key } } }, async () => {
      const open = async (row, store = {}) => {
        const editor = new EffectRowEditor({ store: { key: "k", label: "L", domain: "spell", read: () => [row], write: async () => {}, ...store }, index: 0 });
        return (await editor._prepareContext({})).fields;
      };
      const radius = (fields, band) => fields.find((f) => f.name === `lightBands.${band}`);
      const hint = "ACKS-LIB.effectEditor.tip.lightBand";
      const cited = await open({ type: "light", lightBands: { daylight: 7, dim: 0 } }, { cite: "p. 9" });
      assert.equal(radius(cited, "daylight").tip, hint, "a typed radius carries the hint");
      assert.equal(radius(cited, "dim").tip, hint, "a typed zero is a figure, not a blank");
      assert.equal(radius(cited, "bright").tip, "ACKS-LIB.effectEditor.tip.cite p. 9", "a blank radius under a cited store carries the page alone");
      const bare = await open({ type: "light" });
      assert.equal(radius(bare, "bright").tip, hint, "a blank radius with no page carries the hint");
      assert.equal(radius(bare, "dim").value, "", "a blank radius shows no figure");
      assert.deepEqual(["daylight", "bright", "dim"].map((band) => radius(cited, band).min), ["0", "0", "0"], "the box refuses a negative");
    });
  });

  t("an ability's row is offered none of a cast's fields", () => {
    for (const type of ["modifier", "conditionGrant", "conditionRemove", "damage"]) {
      const fields = fieldsForType(type, "ability");
      for (const name of [
        "saveEffect", "delivery", "extraordinary", "lasts", "recur", "pick", "reversed",
        "max", "pickOption", "recurAt", "recurSave", "recurTarget", "rounds", "exemptSizeFrom", "stacksWith",
      ]) assert.ok(!fields.includes(name), `${type} offers ${name} to an ability`);
    }
    assert.ok(fieldsForType("conditionGrant", "spell").includes("saveEffect"));
  });

  t("an edit keeps every field the window does not carry, a ladder in a count ceiling and the new cast fields included", () => {
    const row = {
      type: "damage", key: "arc", origin: "register", roll: "1d4",
      value: { kind: "breakpoints", breakpoints: [{ atLevel: 1, value: 1 }, { atLevel: 3, value: 2 }] },
      max: { kind: "breakpoints", breakpoints: [{ atLevel: 1, value: 2 }] },
      pick: "mode", pickOption: "left", recur: "laterRounds", recurAt: "bearerEnd", recurSave: "cast", recurTarget: "pick",
      rounds: "1d3", exemptSizeFrom: "large", stacksWith: ["kw:a"], unread: ["max"],
    };
    const next = mergeRowEdit(row, { note: "x", max: { kind: "breakpoints" }, value: { kind: "breakpoints" } });
    for (const [name, value] of Object.entries(row)) {
      if (name === "origin") assert.equal(next.origin, "", "an edit hands the row to the Judge");
      else assert.deepEqual(next[name], value, `${name} survives an edit that does not touch it`);
    }
    assert.deepEqual(mergeRowEdit(row, { max: { kind: "flat", flat: 3 } }).max, { kind: "flat", flat: 3, breakpoints: row.max.breakpoints }, "a count ceiling fragment merges into the stored one as a value does");
    const edited = mergeRowEdit(row, { pickOption: "right", recurAt: "casterTurn", recurSave: "", recurTarget: "", rounds: "2d3", exemptSizeFrom: "huge" });
    assert.deepEqual([edited.pickOption, edited.recurAt, edited.recurSave, edited.recurTarget, edited.rounds, edited.exemptSizeFrom], ["right", "casterTurn", "", "", "2d3", "huge"]);
  });

  await ta("the new recurrence and lasting members, and the ignite kind, have their words and are spell-only", async () => {
    const { readFileSync } = await import("node:fs");
    const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
    for (const family of ["effectRecurMoment", "effectRecurSave", "effectRecurTarget"]) assert.ok(MAGIC_VOCAB[family], `${family} is registered`);
    for (const key of ["nextTurn", "rounds"]) assert.ok(V.EFFECT_LASTS[key] && lang[`ACKS-LIB.enum.effectLasts.${key}`], `lasts ${key}`);
    assert.ok(V.EFFECT_RECURRENCES.laterRounds && lang["ACKS-LIB.enum.effectRecur.laterRounds"]);
    assert.equal(V.EFFECT_TYPES.ignite.domain, "spell");
    assert.ok(!Object.hasOwn(V.effectTypesFor("ability"), "ignite"), "an ability's picker does not offer a spell kind");
    assert.ok(Object.hasOwn(V.effectTypesFor("spell"), "ignite"));
  });

  await ta("the save, lasting and kind vocabulary of the saves-and-conditions entries has its words, and the row and target carry the new fields", async () => {
    const { readFileSync } = await import("node:fs");
    const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
    assert.ok(V.SAVE_EFFECTS.none && lang["ACKS-LIB.enum.saveEffect.none"], "a row no save governs");
    assert.ok(V.EFFECT_LASTS.followingTurn && lang["ACKS-LIB.enum.effectLasts.followingTurn"], "the bearer's following turn");
    for (const kind of ["slay", "destroyItem"]) {
      assert.equal(V.EFFECT_TYPES[kind].domain, "spell", `${kind} is a spell kind`);
      assert.ok(Object.hasOwn(V.effectTypesFor("spell"), kind) && !Object.hasOwn(V.effectTypesFor("ability"), kind), `${kind} is offered to a spell and not to an ability`);
    }
    const row = schemaProbe.effects.element.fields;
    assert.ok("endsOn" in row && "untimed" in row, "a row names what ends its record and what it writes untimed");
    assert.ok("hdBelow" in schemaProbe.target.fields && "hdCap" in schemaProbe.target.fields, "a strict bound beside the inclusive cap");
    assert.deepEqual(Object.keys(schemaProbe.reversedDuration.fields), Object.keys(schemaProbe.duration.fields), "the reverse form's duration has the plain duration's shape");
  });

  t("a light row edits its three radii before its lasting, and no other tracked kind does", () => {
    const bands = ["lightBands.daylight", "lightBands.bright", "lightBands.dim"];
    const fields = fieldsForType("light");
    assert.deepEqual(fields.slice(fields.indexOf(bands[0]), fields.indexOf(bands[0]) + 3), bands, "the radii sit together");
    assert.ok(fields.indexOf(bands[2]) < fields.indexOf("lasts"), "the radii come before lasts");
    for (const name of ["appliesTo", "value", "range", "lasts"]) assert.ok(fields.includes(name), `a light row keeps ${name}`);
    for (const type of ["detect", "wall", "modifier", "damage"]) assert.ok(fieldsForType(type).every((name) => !name.startsWith("lightBands")), type);
  });

  t("an edit of one radius keeps the other two, and a cleared box stores null", () => {
    const row = { type: "light", lightBands: { daylight: 4, bright: 3, dim: 2 } };
    const next = mergeRowEdit(row, { lightBands: { bright: 9 } });
    assert.deepEqual(next.lightBands, { daylight: 4, bright: 9, dim: 2 }, "a fragment merges member by member");
    assert.deepEqual(row.lightBands, { daylight: 4, bright: 3, dim: 2 }, "the stored row is not written through");
    assert.deepEqual(mergeRowEdit(row, { lightBands: { daylight: null, bright: 3, dim: 2 } }).lightBands, { daylight: null, bright: 3, dim: 2 }, "a cleared box (FormDataExtended reads a blank number box as null) stays null");
    assert.deepEqual(mergeRowEdit({ type: "light" }, { lightBands: { dim: 0 } }).lightBands, { dim: 0 }, "a row with none gains the one typed, and a typed zero is kept");
    assert.equal(mergeRowEdit(row, { note: "x" }).lightBands, row.lightBands, "an edit that carries no radii leaves them");
  });

  t("a light row's Mechanics line reads the radii it has typed and nothing for a blank one", () => {
    const text = (row) => describeSpellEffect({ type: "light", ...row }).text;
    assert.match(text({ lightBands: { daylight: 7, bright: null, dim: 3 } }), /daylight 7'.*dim 3'/);
    assert.doesNotMatch(text({ lightBands: { daylight: 7, bright: null, dim: 3 } }), /bright/);
    assert.doesNotMatch(text({ lightBands: { daylight: null, bright: null, dim: null } }), /daylight|bright|dim/);
    assert.doesNotMatch(text({}), /daylight|bright|dim/);
  });

  t("only a modifier row edits a light level", () => {
    assert.ok(fieldsForType("modifier").includes("gate.light"));
    for (const type of ["ward", "limitation", "damage"]) assert.ok(!fieldsForType(type).includes("gate.light"), type);
  });

  t("a modifier and a ward row edit their scope, and no other kind does", () => {
    for (const type of ["modifier", "ward"]) {
      const fields = fieldsForType(type);
      for (const name of ["vsKinds", "vsAlignment", "vsAlignmentOf", "vsAlignmentMode", "vsEnemy", "anyOf"]) assert.ok(fields.includes(name), `${type} edits ${name}`);
    }
    assert.ok(!fieldsForType("damage").includes("vsKinds"));
  });

  t("anyOfText names each branch's clauses through the lang and joins the branches with or", () => {
    const say = (key, data = {}) => `${key}${Object.keys(data).length ? JSON.stringify(data) : ""}`;
    assert.equal(
      anyOfText(stored.anyOf, say),
      'scope.enemy · scope.sourceExcept scope.or scope.kinds{"kinds":"beta"} · scope.alignment{"alignment":"Chaotic"}',
    );
    assert.equal(anyOfText([{ vsAlignment: "lawful", vsAlignmentMode: "except" }], say), 'scope.alignmentExcept{"alignment":"Lawful"}');
    assert.equal(anyOfText(undefined, say), "");
  });

  // The sheet actions run against a fake store, with the globals they read held for the call.
  const fakeStore = (rows, domain = "spell") => {
    const writes = [];
    return { key: "fake", label: "Fake", domain, read: () => structuredClone(rows), write: async (next, options) => (writes.push({ next, options }), next), writes };
  };
  const drive = (fn, { confirm = true } = {}) => holding(globalThis, { foundry: { utils: { randomID: (length) => "r".repeat(length), escapeHTML: (text) => text }, applications: { instances: new Map(), api: { DialogV2: { confirm: async () => confirm } } } }, game: { i18n: { format: (key) => key, localize: (key) => key } } }, () => fn());
  const at = (index) => ({ dataset: { index: String(index) } });

  await ta("a row a Judge adds to a spell is keyed with an underscore and a random id, which no register key matches", async () => {
    const store = fakeStore([{ key: "heal", type: "heal" }]);
    await drive(() => effectRowActions(() => store).effectAdd.call({ document: {} }));
    assert.equal(store.writes.length, 1);
    assert.deepEqual(store.writes[0].next, [{ key: "heal", type: "heal" }, { key: "_rrrrrrrr", type: "damage" }]);
    assert.equal(store.writes[0].options, undefined, "an add retires nothing");
    assert.ok(!REGISTER_KEY.test(store.writes[0].next[1].key));
  });

  await ta("a row added to another kind of list carries no key", async () => {
    const store = fakeStore([], "ability");
    await drive(() => effectRowActions(() => store).effectAdd.call({ document: {} }));
    assert.deepEqual(store.writes[0].next, [{ type: "modifier", appliesTo: "self", vsAlignmentMode: "gate" }]);
  });

  await ta("a delete tells the store which row it took out, once it is confirmed", async () => {
    const rows = [{ key: "heal", type: "heal" }, { key: "wound", type: "damage" }];
    const store = fakeStore(rows);
    await drive(() => effectRowActions(() => store).effectDelete.call({ document: {} }, null, at(0)));
    assert.deepEqual(store.writes, [{ next: [rows[1]], options: { removed: rows[0] } }]);
    const declined = fakeStore(rows);
    await drive(() => effectRowActions(() => declined).effectDelete.call({ document: {} }, null, at(0)), { confirm: false });
    assert.deepEqual(declined.writes, [], "a cancelled delete writes nothing");
  });

  await ta("a move writes the rows and names no removed row", async () => {
    const store = fakeStore([{ key: "a" }, { key: "b" }]);
    await drive(() => effectRowActions(() => store).effectMoveDown.call({ document: {} }, null, at(0)));
    assert.deepEqual(store.writes, [{ next: [{ key: "b" }, { key: "a" }], options: undefined }]);
  });
}

t("a delete retires a register row's key and nothing else", () => {
  assert.deepEqual(retiredWith([], { key: "heal" }), ["heal"]);
  assert.deepEqual(retiredWith(["wound"], { key: "heal" }), ["wound", "heal"]);
  assert.deepEqual(retiredWith(["heal"], { key: "heal" }), ["heal"], "a key already listed is listed once");
  assert.deepEqual(retiredWith(["wound"], { key: "_abcd1234" }), ["wound"], "a Judge's own row leaves no trace");
  assert.deepEqual(retiredWith(["wound"], { type: "damage" }), ["wound"], "a keyless row leaves none either");
  assert.deepEqual(retiredWith(undefined, undefined), []);
});

/* ------------------------------------------------------------------ */
/*  The spell sheet's Overview: the target and reversal figures        */
/* ------------------------------------------------------------------ */

{
  // The sheet module reads Foundry globals at import and at its context; this fake supplies what they touch.
  const { default: SpellExtras } = await import("../scripts/magic/spell-extras.mjs");
  const fromSource = Object.getOwnPropertyDescriptor(SpellExtras, "fromSource");
  const getProperty = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);
  SpellExtras.fromSource = (data) => ({ toObject: () => data });
  const sheet = await import("../scripts/magic/spell-sheet.mjs");
  const spell = (flag) => ({ uuid: "Item.invented", name: "Invented Spell", flags: { "acks-extras": { spell: flag } } });
  const contextOf = async (flag) => {
    const Sheet = sheet.createSpellSheet(class { static PARTS = {}; async _prepareContext() { return {}; } });
    const view = new Sheet();
    view.item = spell(flag);
    return view._prepareContext({});
  };
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const overview = ["overview", "kind", "range", "duration", "target", "filters", "save"].map((page) => read(`templates/magic/spell-${page}.hbs`)).join("");
  const durationPartial = read("templates/magic/duration-fields.hbs");
  await holding(globalThis, {
    foundry: { applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class {} } }, utils: { deepClone: (o) => structuredClone(o), getProperty, randomID: () => "x" } },
    game: { i18n: { format: (key, data) => key + (data?.cite ? ` ${data.cite}` : ""), localize: (key) => key } },
  }, () => until(() => {
    if (fromSource) Object.defineProperty(SpellExtras, "fromSource", fromSource);
    else delete SpellExtras.fromSource;
  }, async () => {
    t("the editor's words are the library's own: no key of the old magic editor root remains, and the editor reads one root", () => {
      assert.deepEqual(Object.keys(lang).filter((key) => key.startsWith(["ACKS-MAGIC", "editor", ""].join("."))), []);
      assert.ok(!read("scripts/lib/apps/effect-row-editor.mjs").includes("ACKS-MAGIC"), "the library names no feature's lang root");
      for (const key of ["field.ownSave", "field.gate.status", "attackKind.melee", "endsOn.damage", "bucket.save", "tip.ownSave", "tip.cite", "statusTip", "statusLocked"]) {
        assert.ok(lang[`ACKS-LIB.effectEditor.${key}`], `ACKS-LIB.effectEditor.${key}`);
      }
    });

    await ta("a built spell is behind its build by what it holds, never by the order its fields were stored in", async () => {
      const { behindOf } = await import("../scripts/magic/spell-build.mjs");
      const { WRITTEN, applyBuild, composeSpell } = await import("../scripts/magic/spell-pieces.mjs");
      const row = (/** @type {string} */ key, /** @type {string} */ part, /** @type {string} */ piece, more = {}) => ({ key, part, piece, label: key, figure: 1, times: part !== "effect", to: "", numbers: "", kind: "", ...more });
      const build = { school: "blast", bonus: null, rows: [row("hurt", "effect", "damageLevel", { numbers: "1d6", kind: "fire" }), row("two", "target", "creatures", { numbers: "2" }), row("span", "duration", "rounds", { numbers: "2" }), row("far", "range", "feet", { numbers: "60" }), row("half", "save", "saveHalf")] };
      const bare = { type: "blast", build };
      const { change } = applyBuild(bare, composeSpell(build), { parts: WRITTEN, school: "blast", ownSave: true });
      const held = { ...bare, ...change };
      const turned = Object.fromEntries(["range", "duration"].map((part) => [part, Object.fromEntries(Object.entries(new Map(Object.entries(change)).get(part) ?? {}).toReversed())]));
      const lines = (/** @type {Parameters<typeof behindOf>[1]} */ of) => behindOf(/** @type {Item.Stored} */ (/** @type {unknown} */ ({ ...spell(of), system: {} })), of, /** @type {Parameters<typeof behindOf>[2]} */ ({ level: null }));
      foundry.utils.equals = isDeepStrictEqual;
      assert.deepEqual(lines({ ...held, ...turned }), []);
      assert.deepEqual(lines({ ...held, range: { ...held.range, value: 30 } }), ["ACKS-MAGIC.build.notWritten"]);
    });

    t("the spell store names the spell's page, read when asked, so a blank located figure carries it", () => {
      assert.equal(sheet.spellEffectStore(spell({ cite: "p. 12" })).cite(), "p. 12");
      assert.equal(sheet.spellEffectStore(spell({})).cite(), undefined, "a spell that names no page gives none");
    });

    await ta("the page a spell's store names reaches the tooltip of a blank located figure in the row window", async () => {
      const { EffectRowEditor } = await import("../scripts/lib/apps/effect-row-editor.mjs");
      const row = { type: "conditionGrant", lasts: "rounds", exemptSizeFrom: "alpha" };
      const fields = async (flag) => {
        const base = sheet.spellEffectStore(spell({ ...flag, effects: [row] }));
        const editor = new EffectRowEditor({ store: { ...base, read: () => [row] }, index: 0 });
        return (await editor._prepareContext({})).fields;
      };
      const cited = await fields({ cite: "p. 12" });
      for (const name of ["rounds", "exemptSizeOver"]) assert.ok(cited.find((f) => f.name === name).tip.includes("p. 12"), `${name} carries the page`);
      assert.ok(!cited.find((f) => f.name === "exemptSizeFrom").tip.includes("p. 12"), "a figure that is set carries none");
      const bare = await fields({});
      assert.ok(!bare.find((f) => f.name === "rounds").tip.includes("tip.cite"), "a spell that names no page adds none");
    });

    await ta("the Mechanics line of a summon row names its creature as the seat reads it: the name where the seat can open it, the neutral label where it cannot, and never the ref", async () => {
      const creature = { uuid: "Actor.invented", documentName: "Actor", name: "Creature one", testUserPermission: (user) => user.sees === true };
      globalThis.fromUuidSync = (uuid) => (uuid === "Actor.invented" ? creature : null);
      const effects = [{ type: "summon", ref: "Actor.invented", amount: 2 }, { type: "summon", ref: "cook.gone", amount: 1 }];
      const linesAs = async (user) => {
        globalThis.game.user = user;
        return (await contextOf({ effects })).effectRows.map((r) => r.text);
      };
      try {
        const judge = await linesAs({ isGM: true });
        assert.ok(judge[0].includes("Creature one") && judge[1].includes("cook.gone"), "a Judge reads the name, and the ref where nothing resolves");
        const shut = await linesAs({ isGM: false });
        assert.ok(shut.every((text) => text.includes("ACKS-LIB.summons.neutral") && !text.includes("Creature one") && !text.includes("Actor.invented") && !text.includes("cook.gone")), "a seat that cannot open it reads the neutral label");
        const open = await linesAs({ isGM: false, sees: true });
        assert.ok(open[0].includes("Creature one") && open[1].includes("ACKS-LIB.summons.neutral"));
      } finally {
        delete globalThis.fromUuidSync;
        delete globalThis.game.user;
      }
    });

    await ta("the Hit Dice below which a target is exempt is edited on the Overview like the cap, and a blank one carries the page alone", async () => {
      const set = await contextOf({ cite: "p. 5", target: { hdBelow: { kind: "flat", flat: 7 } } });
      assert.equal(set.levelValues.hdBelow.name, "flags.acks-extras.spell.target.hdBelow");
      assert.equal(set.levelValues.hdBelow.value.flat, 7);
      assert.ok(set.figureTips.hdBelow.includes("ACKS-MAGIC.overview.figureTip.value") && set.figureTips.hdBelow.includes("p. 5"), "a set figure and its page");
      const blank = await contextOf({ cite: "p. 5" });
      assert.equal(blank.figureTips.hdBelow, "ACKS-MAGIC.overview.figureTip.cite p. 5", "blank: the reference alone, no figure and no words");
      assert.equal((await contextOf({})).figureTips.hdBelow, "", "no page, no tooltip");
      assert.match(overview, /levelValues\.hdBelow/);
      assert.match(overview, /figureTips\.hdBelow/);
      for (const key of ["hdBelow", "hdBelowHint"]) assert.ok(lang[`ACKS-MAGIC.overview.${key}`], key);
    });

    t("the Overview's Unaudited mark follows the sheet's own edit right, and no control on the Overview reads the role", () => {
      assert.match(overview, /\{\{#if editable\}\}\s*<div class="form-group">\s*<label>\{\{localize "ACKS-MAGIC\.overview\.unauditedField"\}\}<\/label>[\s\S]*?name="\{\{x\}\}\.unaudited"/);
      assert.ok(!/\bisGM\b/.test(overview), "the overview tab tests no role");
    });

    await ta("a reversed duration has the duration's own controls, submitted under its own path, and shows only on a reversible spell", async () => {
      const ctx = await contextOf({ reversible: true, duration: { shape: "fixed", value: 3, unit: "turns" }, reversedDuration: { shape: "dice", dice: "1d4", unit: "rounds" } });
      assert.equal(ctx.durations.main.name, "flags.acks-extras.spell.duration");
      assert.equal(ctx.durations.reversed.name, "flags.acks-extras.spell.reversedDuration");
      assert.equal(ctx.durations.main.show.time, true);
      assert.equal(ctx.durations.reversed.show.dice, true, "the reversed form's shape picks its own controls");
      assert.equal(ctx.durations.reversed.show.time, false);
      assert.equal(ctx.durations.reversed.text, displayDuration({ shape: "dice", dice: "1d4", unit: "rounds" }));
      assert.equal((await contextOf({})).durations.reversed.show.dice, false, "a spell with no reversed duration shows none of its controls");
      const uses = [...overview.matchAll(/duration-fields\.hbs" durations\.(\w+)/g)].map((m) => m[1]);
      assert.deepEqual(uses, ["main", "reversed"], "one partial serves both");
      assert.match(overview, /\{\{#if extras\.reversible\}\}\s*<fieldset>\s*<legend>\{\{localize "ACKS-MAGIC\.overview\.reversedDuration"\}\}<\/legend>\s*<div class="acks-extras-fields">\s*\{\{> "[^"]*duration-fields\.hbs" durations\.reversed\}\}/, "the reversed block sits inside the reversible gate");
      assert.ok(lang["ACKS-MAGIC.overview.reversedDuration"]);
      for (const name of ["shape", "concentration", "value", "unit", "maxPerLevel", "dice", "plus.value", "plus.unit", "note"]) assert.ok(durationPartial.includes(`name="{{name}}.${name}"`), `the partial submits ${name}`);
      assert.ok(!/\bid=/.test(durationPartial) && !/\bid="(?!\{\{@root\.partId\}\})/.test(overview), "no literal id");
      assert.ok(!overview.includes("{{x}}.duration"), "the main duration's inputs moved into the partial whole");
    });
  }));
}

/* ------------------------------------------------------------------ */
/*  Spell signatures (RR 183)                                          */
/* ------------------------------------------------------------------ */

t("a spell's own look stands in place of its caster's, and the order is the caster's", () => {
  const signed = (/** @type {object} */ signature) => ({ flags: { "acks-extras": { signature } } });
  const caster = signed({ look: " green sparks ", order: "The Quillers" });
  assert.deepEqual(signatureOf(caster, signed({ look: "a cold hum" }), "arcane"), { look: "a cold hum", order: "The Quillers", kind: "arcane" });
  assert.deepEqual(signatureOf(caster, null, null), { look: "green sparks", order: "The Quillers", kind: "" });
  assert.deepEqual([sameOrder("the quillers", "The Quillers"), sameOrder("", "")], [true, false]);
});

t("each kind of magic has its own proficiency to recognise it, and magic of no kind either", () => {
  assert.deepEqual(["arcane", "divine", ""].map((kind) => recognisersOf(kind).map(({ token }) => token)), [["kw:collegiatewizardry"], ["kw:theology"], ["kw:collegiatewizardry", "kw:theology"]]);
});

t("a cast is sensed as far back as the hours given, newest first, unless hidden or yet to come", () => {
  const cast = (/** @type {string} */ id, /** @type {number} */ at, more = {}) => ({ id, look: "", order: "", kind: "arcane", caster: "", spell: "", at, ...more });
  const now = 50 * timeUnit.SECONDS_PER_HOUR;
  const hoursAgo = (/** @type {number} */ hours) => now - hours * timeUnit.SECONDS_PER_HOUR;
  const traces = withTraces([cast("edge", hoursAgo(5)), cast("old", hoursAgo(5) - 1)], [cast("late", now + 1), cast("new", hoursAgo(1)), cast("veiled", hoursAgo(2), { hidden: true })]);
  assert.deepEqual(sensedOf(traces, { now, hours: 5 }).map(({ id }) => id), ["new", "edge"]);
  assert.deepEqual(tracesOf({ flags: { "acks-extras": { spellTraces: [cast("kept", 3), { look: "no id" }, null] } } }).map(({ id }) => id), ["kept"]);
});

/* ------------------------------------------------------------------ */
/*  A custom spell's price (invented figures)                          */
/* ------------------------------------------------------------------ */

{
  /** @type {(part: string, figure: number | null, more?: Partial<import("../scripts/magic/spell-cost.mjs").BuildRow>) => import("../scripts/magic/spell-cost.mjs").BuildRow} */
  const row = (part, figure, more = {}) => ({ key: `${part}${figure}`, part, label: `${part} ${figure}`, figure, times: part !== "effect", to: "", piece: "", numbers: "", kind: "", ...more });
  /** @type {(rows: import("../scripts/magic/spell-cost.mjs").BuildRow[]) => import("../scripts/magic/spell-cost.mjs").SpellPrice} */
  const price = (rows) => priceBuild({ school: "blast", rows, bonus: null }, 7);

  t("effects add, a modifier works on the effect it names or on all, and every factor multiplies (JJ 341)", () => {
    const two = [row("effect", 8), row("effect", 6), row("effect", 0.5, { times: true, to: "effect8" })];
    assert.equal(price(two).effectCost, 10);
    assert.equal(price([...two, row("effect", 3, { times: true })]).effectCost, 30);
    const whole = price([...two, row("target", 2), row("target", 1.5), row("duration", 1), row("range", 0.5), row("save", 1), row("source", 1)]);
    assert.deepEqual([whole.points, whole.level, whole.missing], [15, 3, []]);
  });

  t("a factor may work on one effect of two, and a modifier whose effect is gone on none", () => {
    assert.equal(price([row("effect", 8), row("effect", 6), row("range", 0.5, { to: "effect8" })]).points, 10);
    assert.equal(price([row("effect", 8), row("effect", 6), row("range", 0.5, { to: "gone" })]).points, 14);
  });

  t("half goes to the even whole, and a float's own error is no half", () => {
    assert.deepEqual([roundEven(4.5), roundEven(5.5), roundEven(4.51), roundEven(1.1 * 1.1 * 100)], [4, 6, 5, 121]);
  });

  t("a level spans its points, a breakthrough's are taken off, and none is under the first", () => {
    assert.deepEqual([levelOfPoints(7, null, 7), levelOfPoints(8, null, 7), levelOfPoints(16, 2, 7), levelOfPoints(3, 9, 7), levelOfPoints(7, null, null)], [1, 2, 2, 1, null]);
  });

  t("a blank figure or no effect prices nothing and says which", () => {
    const [blank, none] = [price([row("effect", null), row("range", 2)]), price([row("range", 2)])];
    assert.deepEqual([blank.points, blank.level, blank.blank, none.points, none.missing.includes("effect")], [null, null, ["effect null"], null, true]);
  });

  /** @type {(part: string, piece: string, numbers?: string, more?: Partial<import("../scripts/magic/spell-cost.mjs").BuildRow>) => import("../scripts/magic/spell-cost.mjs").BuildRow} */
  const does = (part, piece, numbers = "", more = {}) => row(part, null, { key: piece, label: piece, piece, numbers, ...more });
  const compose = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => composeSpell({ school: "blast", rows, bonus: null });
  const bolt = does("effect", "damageLevel", "1d3", { kind: "cold" });
  t("a build's rows become the spell's effects, target, range, duration and save (JJ 339)", () => {
    const made = compose(bolt, does("effect", "damageMost", "4", { times: true }), does("target", "cone", "70, 15"), does("range", "feet", "55"), does("duration", "rounds", "2"), does("save", "saveHalf", "0.5"));
    const [damage] = made.effects;
    assert.deepEqual([damage?.["type"], damage?.["roll"], damage?.["damage"], damage?.["max"], damage?.["saveEffect"], damage?.["appliesTo"]], ["damage", "1d3", ["cold"], { kind: "flat", flat: 4 }, "half", "area"]);
    assert.deepEqual([made.target?.["area"], made.range?.["value"], made.duration, made.save?.category], [{ shape: "cone", measure: "length", size: { kind: "flat", flat: 70 }, width: { kind: "flat", flat: 15 } }, 55, { shape: "fixed", value: 2, unit: "rounds" }, "blast"]);
    assert.deepEqual([made.byHand, made.blank], [[], []]);
  });
  t("an attack throw is one for each target, and each hit rolls every level's dice", () => {
    const [hit] = compose(bolt, does("effect", "damageMost", "4", { times: true }), does("target", "creaturesStep", "1, 2, 3"), does("target", "attack"), does("range", "near", "0")).effects;
    assert.deepEqual([hit?.["delivery"], hit?.["max"], hit?.["throwDiceMax"]], ["melee", undefined, { kind: "flat", flat: 4 }]);
    const breakpoints = /** @type {{breakpoints: {atLevel: number, value: number}[]} | undefined} */ (hit?.["value"])?.breakpoints ?? [];
    assert.deepEqual(breakpoints.slice(0, 3), [{ atLevel: 1, value: 1 }, { atLevel: 4, value: 3 }, { atLevel: 7, value: 5 }]);
  });
  t("damage under a duration that runs comes again, and a condition ends on the save its duration names", () => {
    const runs = compose(bolt, does("target", "creatures", "1"), does("duration", "concentration"));
    const held = compose(does("effect", "conditionHeld", "", { kind: "prone" }), does("duration", "untilSave"));
    assert.deepEqual([runs.effects[0]?.["recur"], runs.effects[0]?.["recurTarget"], held.effects[0]?.["conditions"], held.effects[0]?.["recurSave"]], ["eachRound", "pick", ["prone"], "row"]);
  });
  t("a row with no piece, or one the cast cannot do, is told on the card once and never dropped", () => {
    const made = compose(bolt, row("target", null, { label: "By starlight" }), row("target", null, { key: "again", label: "By starlight" }), does("effect", "structure", "", { label: "Breaks a gate" }));
    assert.deepEqual([made.byHand, made.effects.map((effect) => effect["note"]), compose(does("effect", "damageLevel")).blank], [["By starlight", "Breaks a gate"], [undefined, "Breaks a gate", "By starlight"], ["damageLevel"]]);
  });
  t("what an area or a rare throw would give to every target is told on the card instead", () => {
    const at = (/** @type {string} */ key) => ({ to: key });
    const mixed = compose(bolt, does("effect", "ignites"), does("target", "sphere", "12", at("damageLevel")), does("target", "creatures", "1", at("ignites")), does("target", "objects", "", at("ignites")));
    const ring = compose(bolt, does("target", "attack"), does("target", "creatures", "1"), does("target", "around", "6"));
    assert.deepEqual([mixed.effects.map((effect) => effect["type"]), mixed.byHand, ring.effects[0]?.["delivery"], ring.target?.["model"], ring.byHand], [["damage", "limitation", "limitation"], ["ignites", "objects"], undefined, "area", ["attack"]]);
    const rare = compose(bolt, does("effect", "conditionHeld", "", { kind: "prone" }), does("target", "attack"), does("target", "attackRare", "", at("conditionHeld")));
    assert.deepEqual(rare.effects.map((effect) => effect["type"]), ["damage", "limitation", "limitation"]);
    assert.deepEqual(compose(bolt, does("effect", "damageMost", "", { times: true })).effects[0]?.["unread"], ["max"], "a blank cap deals nothing rather than every die");
  });
  t("the dead an effect animates are its ceiling, an aura stands about its caster, and an effect held to a kind holds the spell to it", () => {
    const raised = compose(does("effect", "animates", "", { kind: "some.creature" }), does("target", "hdLevel", "3"), does("duration", "days", "2"));
    assert.deepEqual([raised.effects[0]?.["ref"], raised.effects[0]?.["max"], raised.target?.["model"], raised.duration, raised.effects[0]?.["maxHd"], raised.byHand], ["some.creature", { kind: "perLevel", base: 3, per: 3 }, "object", { shape: "fixed", value: 2, unit: "days" }, true, []], "so many Hit Dice of them, not so many creatures");
    const aura = compose(does("effect", "slaysUndead"), does("target", "creaturesNear", "1, 24"), does("range", "near", "0"));
    assert.deepEqual([aura.target?.["model"], aura.target?.["filters"], aura.range?.["shape"]], ["area", ["undead"], "self"]);
    assert.deepEqual(compose(does("effect", "slaysUndead"), does("effect", "slays")).effects.map((effect) => effect["type"]), ["limitation", "slay"], "one of two effects held to a kind is told, for the cast would land it on all");
    assert.deepEqual(compose(does("effect", "animates", "", { kind: "some.creature" }), does("save", "saveNegates")).byHand, ["saveNegates"], "a creature is brought whatever the save, so the save is told");
    const limits = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => offLimits({ school: "death", rows: [does("effect", "slays"), ...rows], bonus: null });
    assert.deepEqual([limits(does("save", "saveNone")), limits(does("save", "saveNone"), does("target", "hdUnder", "3")), limits(does("target", "sphere", "8"), does("target", "hdUnder", "3"))], [["slays"], [], ["hdUnder"]]);
    const held = compose(bolt, does("effect", "conditionHeld", "", { kind: "prone" }), does("target", "creatures", "1"), does("duration", "untilSave"));
    assert.deepEqual(held.effects.map((effect) => effect["recurSave"]), ["", "row"], "one throw ends the condition and its damage");
  });
  t("a detecting spell keeps its time and tells what it finds, and one of its own time or with a save says so", () => {
    const sought = compose(does("effect", "locates"), does("effect", "castTurns", "7", { times: true }), does("target", "inRangeAsked"), does("range", "milesLevel", "30"), does("duration", "turnsLevel", "2"), does("save", "saveNegates"));
    const two = compose(does("effect", "locates"), does("effect", "discerns"), does("duration", "concentration", "", { to: "locates" }), does("duration", "days", "2", { to: "discerns" }));
    assert.deepEqual([sought.effects.map(({ type, note }) => [type, note]), sought.target?.["model"], sought.castingTime, sought.range, sought.duration, two.byHand, two.effects.at(-1)?.["note"]], [[["detect", "locates"], ["limitation", "inRangeAsked"], ["limitation", "saveNegates"]], "special", { shape: "timed", value: 7, unit: "turns" }, { shape: "distancePerLevel", value: 30, unit: "miles" }, { shape: "perLevel", value: 2, unit: "turns" }, ["locates", "discerns", "days"], "discerns: days"], "words that hold one of two effects name it");
  });
  t("an enchantment asks its condition's save, spares the weak of it, and tells what the table keeps", () => {
    const enchant = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "enchantment", rows, bonus: null });
    const held = (/** @type {string} */ kind) => does("effect", "conditionHeld", "", { kind });
    const made = composeSpell(enchant(held("paralyzed"), does("target", "creaturesRolled", "1d9"), does("duration", "untilSaveAsked"), does("save", "saveNegatesFrom", "7"), does("save", "saveWorse", "3")));
    assert.deepEqual([made.save?.category, made.save?.exemptBelowHd, made.save?.modifier, made.duration, made.effects[0]?.["recurSave"], made.effects.slice(1).map(({ note }) => note), made.byHand], ["paralysis", { kind: "flat", flat: 7 }, { kind: "flat", flat: -3 }, { shape: "indefinite" }, undefined, ["creaturesRolled", "untilSaveAsked", "saveWorse"], []]);
    const mind = composeSpell(enchant(does("effect", "altersMind"), does("target", "hdTotal", "7"), does("duration", "turnsRolled", "3d3"), does("save", "saveNegates")));
    assert.deepEqual([mind.effects[0]?.["type"], mind.save?.category, mind.target?.["hdPool"], mind.duration], ["transform", "spell", { kind: "flat", flat: 7 }, { shape: "dice", dice: "3d3", unit: "turns" }]);
    const two = composeSpell(enchant(held("mad"), { ...held("prone"), key: "other" }, does("duration", "perpetual", "", { to: "other" }), does("duration", "concentration", "", { to: "conditionHeld" }), does("save", "saveNegatesFrom", "7", { to: "other" })));
    assert.deepEqual([two.save?.exemptBelowHd, two.byHand], [{ kind: "flat", flat: null }, ["perpetual", "saveNegatesFrom"]], "what holds for one of two effects is told");
    const at = (/** @type {string} */ to) => ({ to });
    const apart = composeSpell(enchant(held("mad"), { ...held("prone"), key: "other" }, does("target", "sphere", "8", at("conditionHeld")), does("target", "sphere", "40", { key: "wide", label: "wide", ...at("other") }), does("duration", "rounds", "5", at("conditionHeld")), does("duration", "concentration", "", at("other"))));
    assert.deepEqual([apart.byHand, apart.duration?.["shape"], apart.effects[0]?.["lastsFor"]], [["wide"], "concentration", { value: 5, unit: "rounds", perLevel: false }], "a second ground is told, and a time of its own is the row's");
    const kinds = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => composeSpell(enchant(held("mad"), does("target", "creatures", "2"), ...rows)).target?.["filters"];
    assert.deepEqual([kinds(), kinds(does("target", "onlyKind", "", { kind: "plant" })), kinds(does("target", "alsoUndead"))], [["living"], ["plant", "living"], []]);
    const limits = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => offLimits(enchant(held("mad"), ...rows));
    const under = does("target", "hdUnder", "7");
    assert.deepEqual([limits(does("save", "saveNone"), under), limits(does("save", "saveNone"), does("target", "hdTotal", "7")), limits(under, does("target", "sphere", "8")), limits(under, does("target", "sphere", "8"), does("target", "onlyTypeAsked"), does("target", "alsoUndead"), does("target", "fewestFirst"), does("save", "saveWorseAlone", "3")), limits(does("target", "alsoUndead"), does("target", "onlyMoral")), limits(under, does("save", "saveNegatesFrom", "7"))], [["conditionHeld"], [], [], ["hdUnder", "alsoUndead", "fewestFirst", "saveWorseAlone"], [], ["saveNegatesFrom"]]);
  });
  t("a cure mends the living by touch or gives way to ending paralysis, and its reverse is thrown for and saved against", () => {
    const heal = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "healing", rows, bonus: null });
    const cure = does("effect", "healsLevel", "3d3, 0.5");
    const made = composeSpell(heal(cure, does("target", "creatures", "1"), does("range", "near", "0"), does("duration", "instant"), does("save", "saveNone")));
    assert.deepEqual([made.effects.map(({ type, roll, rollBonus, pick }) => [type, roll, rollBonus, pick]), made.target?.["filters"], made.range?.["shape"], made.save?.category, made.byHand], [[["heal", "3d3", { kind: "perLevel", base: 0.5, per: 0.5, round: "down" }, "_healsLevel"], ["conditionRemove", undefined, undefined, "_healsLevel"]], ["living"], "touch", "none", []]);
    const [again, ...rest] = composeSpell(heal(cure, does("duration", "roundsLevel", "1"))).effects;
    assert.deepEqual([again?.["recur"], again?.["recurTarget"], again?.["pick"], rest], ["eachRound", "pick", undefined, []], "a cure that comes again each round is no choice of two");
    const mixed = composeSpell(heal(cure, does("effect", "restoresLife")));
    assert.deepEqual([mixed.target?.["filters"], mixed.effects.map(({ type }) => type)], [undefined, ["heal", "conditionRemove", "heal"]], "the dead can be raised beside a cure for the living");
    const harm = composeSpell(heal(does("effect", "harms", "3d3", { kind: "acidic" }), does("target", "creatures", "2"), does("target", "attack"), does("range", "near", "0"), does("save", "saveHalf")));
    assert.deepEqual([harm.effects.map(({ roll, value, delivery }) => [roll, value, delivery]), Object.hasOwn(harm.effects[0] ?? {}, "throwDice"), harm.save?.category], [[["3d3", { kind: "flat", flat: 2 }, "melee"]], false, "death"]);
    const saved = (/** @type {string} */ piece, /** @type {string} */ kind) => composeSpell(heal(does("effect", piece, "", { kind }), does("save", "saveNegates"))).save?.category;
    assert.deepEqual([saved("afflicts", ""), saved("conditionNow", "diseased"), saved("conditionNow", "blinded"), saved("slays", "")], ["spell", "spell", "death", "death"]);
    const reverse = [does("target", "attack"), does("save", "saveNegates")];
    assert.deepEqual([offLimits(heal(cure, ...reverse)), offLimits(heal(does("effect", "slays"), ...reverse))], [["attack", "saveNegates"], []]);
  });
  t("an illusion is told and doubted later, and what hides a creature ends as its rows say", () => {
    const cast = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "illusion", rows, bonus: null });
    const hide = does("effect", "conceals", "", { kind: "hidden" });
    const hush = does("effect", "silences", "", { kind: "sneaking" });
    const seen = composeSpell(cast(does("effect", "feigns"), does("target", "cube", "7, 7, 7"), does("range", "feetLevel", "35"), does("duration", "concentrationRounds", "6"), does("duration", "endsStruck"), does("save", "saveNegates")));
    assert.deepEqual([seen.effects.map(({ type, note, saveEffect }) => [type, note, saveEffect]), seen.range, seen.duration, seen.save?.effect, seen.save?.category], [[["illusion", "feigns", undefined], ["limitation", "endsStruck", "none"], ["limitation", "saveNegates", "none"]], { shape: "distancePerLevel", value: 35, unit: "feet" }, { shape: "concentrationPlus", concentration: "mobile", plus: { value: 6, unit: "rounds" } }, "special", "spell"], "what the cast cannot watch is told");
    const veiled = composeSpell(cast(hide, does("target", "creatures", "1"), does("range", "near", "0"), does("duration", "days", "2"), does("duration", "endsAttacking"), does("duration", "endsCasting"), does("save", "saveBoon")));
    assert.deepEqual([veiled.effects.map(({ conditions, endsOn }) => [conditions, endsOn]), veiled.range?.["shape"], veiled.save?.effect, veiled.byHand], [[[["hidden"], ["attack", "cast"]]], "touch", "none", []]);
    const heard = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => [composeSpell(cast(hush, ...rows))].flatMap(({ effects, target, range }) => [effects[0]?.["conditions"], target?.["model"], target?.["count"], range?.["shape"]]);
    assert.deepEqual([heard(does("target", "cube", "7, 7, 7"), does("range", "self")), heard(does("target", "anyWithin", "1, 8"), does("range", "near", "0")), heard(does("target", "creaturesWithin", "70, 8"), does("range", "feet", "35"))], [[["sneaking", "deafened"], "area", { kind: "flat", flat: null }, "self"], [["sneaking"], "area", { kind: "flat", flat: null }, "self"], [["sneaking"], "creature", { kind: "flat", flat: 70 }, "distance"]], "only a ground with no sound deafens");
    const at = (/** @type {string} */ to) => ({ to });
    const both = composeSpell(cast(hide, does("effect", "haunts"), does("save", "saveBoon", "", at("conceals")), does("save", "saveNegates", "", at("haunts")), does("range", "self", "", at("conceals")), does("range", "feet", "35", at("haunts"))));
    assert.deepEqual([both.save?.effect, both.byHand], ["special", ["haunts", "saveNegates", "feet"]], "the reach of a second effect is told");
    const apart = composeSpell(cast(does("effect", "feigns"), hide, does("target", "cube", "7, 7, 7", at("feigns")), does("target", "creatures", "1", at("conceals")), does("duration", "turns", "3", at("feigns")), does("duration", "days", "2", at("conceals"))));
    assert.ok(apart.byHand.includes("days"), "the time of an effect that is told is told with it");
    assert.deepEqual([offLimits(cast(hide, does("save", "saveBoon"), does("source", "sourceSome"))), offLimits(cast(does("effect", "haunts"), does("save", "saveBoon"), does("source", "sourceSome")))], [[], ["saveBoon", "sourceSome"]]);
    const harm = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => offLimits({ school: "healing", rows: [does("effect", "harms", "3d3", { kind: "acidic" }), does("range", "feet", "35"), ...rows], bonus: null });
    assert.deepEqual([harm(), harm(does("target", "attack")), harm(does("target", "attack"), does("target", "attackNone"))], [["harms"], [], ["attack", "attackNone"]]);
    assert.deepEqual(composeSpell({ school: "healing", rows: [does("effect", "slays"), does("target", "creatures", "1")], bonus: null }).target?.["filters"], ["living"]);
  });
  t("writing a build keeps the rows it did not write, and one of its own edited by hand", () => {
    const composed = compose(bolt, does("effect", "ignites"), does("save", "saveNone"));
    const spell = { type: "", elements: ["water"], target: { model: "self" }, save: { category: "wands" }, effects: [{ key: "own", type: "heal", origin: "" }, { key: "_damageLevel", type: "damage", roll: "9d9", origin: "" }, { key: "_gone", type: "damage", origin: "build" }] };
    const { change, wrote } = applyBuild(spell, composed, { parts: WRITTEN, school: "blast" });
    assert.deepEqual([change.effects?.map(({ key }) => key), change.effects?.[1]?.["roll"], wrote.length, change.type, "target" in change, change.elements, change.save?.category], [["own", "_damageLevel", "_ignites"], "9d9", 1, "blast", false, ["water"], "none"]);
    assert.deepEqual(applyBuild(spell, composed, { parts: ["effects"], clear: true }).change.effects?.map(({ key, origin }) => [key, origin]), [["_damageLevel", "build"], ["_ignites", "build"]]);
    assert.deepEqual(Object.keys(applyBuild(spell, composed, { parts: ["save"] }).change), ["save"]);
  });
  t("what moves a willing creature asks no save, and an unwilling one saves or is said to be willing at the cast (JJ 354-355)", () => {
    const cast = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "movement", rows, bonus: null });
    const said = (/** @type {ReturnType<typeof cast>} */ build) => [composeSpell(build)].flatMap(({ effects, target, range, save }) => [effects.map(({ type, appliesTo, saveEffect, lasts }) => [type, appliesTo, saveEffect, lasts].join(":")), target?.["model"], range?.["shape"], save?.effect]);
    const aloft = does("effect", "flies", "77");
    const push = does("effect", "moves", "35");
    const one = does("target", "willing", "1");
    const unwilling = does("target", "unwilling");
    const resisted = does("save", "saveUnwilling");
    const weighs = does("target", "weightMost");
    const told = "limitation:target:none:";
    assert.deepEqual(said(cast(aloft, one, does("range", "near", "0"), does("duration", "turnsLevel", "3"), does("save", "saveBoon"))), [["movement:recipient:none:duration"], "recipient", "touch", "none"]);
    assert.deepEqual(said(cast(does("effect", "strikesAgain"), one, does("range", "self"), does("duration", "rounds", "8"))), [["capability:self:none:duration"], "self", "self", undefined]);
    assert.deepEqual(said(cast(push, one, unwilling, weighs, does("range", "feet", "55"), does("duration", "instant"), resisted)), [["movement:target:negates:instant", "movement:recipient:none:instant", told], "creature", "distance", "negates"]);
    assert.deepEqual(said(cast(does("effect", "teleports", "55"), one, does("range", "feet", "55"), does("duration", "instant"), resisted)), [["teleport:recipient:none:instant"], "recipient", "distance", "none"], "a save for the unwilling is none where all are willing");
    assert.deepEqual(said(cast(does("effect", "climbs"), one, does("duration", "turns", "8")))[0], ["movement:recipient:none:duration", "grants:recipient:none:duration", "modifies:recipient:none:duration"]);
    const asked = composeSpell(cast(does("effect", "climbs"), aloft, one, unwilling, does("duration", "turns", "8"), resisted)).effects;
    assert.deepEqual(asked.map(({ key, type, pick, pickOption }) => [String(key), type, pick, pickOption].join(":")), ["_climbs:movement:will:unwilling", "_climbsOr:movement:will:willing", "_climbsAnd1:grants:will:willing", "_climbsAnd2:modifies:will:willing", "_flies:movement:will:unwilling", "_fliesOr:movement:will:willing"], "one choice stands for every effect");
    const at = (/** @type {string} */ to) => ({ to });
    const two = composeSpell(cast(aloft, push, weighs, does("target", "willing", "1", at("flies")), does("target", "willing", "2", at("moves")), does("target", "unwilling", "", at("moves")), does("duration", "turns", "8", at("flies")), does("duration", "rounds", "4", at("moves")), does("duration", "sustained", "", at("moves")), does("save", "saveNoneUnwilling", "", at("moves"))));
    assert.deepEqual([two.target?.["model"], two.byHand.includes("sustained"), two.effects.some(({ note }) => note === "moves: saveNoneUnwilling")], ["creature", true, true], "what holds for the second effect alone is told");
    const laden = composeSpell(cast(does("effect", "fliesLaden"), aloft, one, unwilling, resisted, does("target", "objects", "", at("fliesLaden"))));
    assert.deepEqual(laden.effects.filter(({ type, pick }) => type === "limitation" && pick), [], "words ask nothing of the caster");
    assert.deepEqual([offLimits(cast(aloft, one, does("range", "self"), unwilling, does("target", "objects"), resisted)), offLimits(cast(aloft, one, unwilling, does("target", "objects"), does("target", "creaturesAlone")))], [["unwilling", "objects", "saveUnwilling"], ["creaturesAlone", "unwilling"]]);
    const held = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow} */ time) => [composeSpell(cast(push, one, weighs, time, does("duration", "sustained")))].flatMap(({ duration, byHand }) => [duration, byHand.includes("sustained")]);
    assert.deepEqual(held(does("duration", "turnsLevel", "3")), [{ shape: "concentrationMax", concentration: "mobile", value: 3, unit: "turns", maxPerLevel: true }, false]);
    assert.deepEqual(held(does("duration", "turnsPlusLevel", "8, 3")), [{ shape: "basePlusPerLevel", value: 8, unit: "turns", plus: { value: 3, unit: "turns" } }, true]);
    assert.deepEqual([offLimits(cast(push, one)), offLimits(cast(aloft, one, weighs, does("effect", "teleportErrs", "", { times: true }), does("target", "attackUnwilling"), resisted, does("duration", "instant"), does("source", "sourceMoves"))), offLimits(cast(push, one, unwilling, weighs, resisted, does("source", "sourceMoves"))), offLimits(cast(does("effect", "rests"), one, does("target", "creaturesAlone")))], [["moves"], ["attackUnwilling", "saveUnwilling", "weightMost", "teleportErrs", "instant", "sourceMoves"], [], ["creaturesAlone"]]);
  });
  t("what protects a creature is laid on it with no save, and what takes away or keeps off may be saved against (JJ 356-357)", () => {
    const cast = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "protection", rows, bonus: null });
    const one = does("target", "willing", "1");
    const lasts = does("duration", "turns", "9");
    const resisted = does("save", "saveNegates");
    const some = (/** @type {string} */ piece, /** @type {string} */ numbers, /** @type {string} */ kind) => ({ ...does("effect", piece, numbers), kind });
    const rowsOf = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => composeSpell(cast(...rows)).effects.map(({ key, type, appliesTo, saveEffect, value, attackKinds, forWhat, damage, refs, conditions, vsKinds, anyOf }) => /** @type {(string | number | undefined)[]} */ ([key, type, appliesTo, saveEffect, /** @type {{flat?: number} | undefined} */ (value)?.flat, attackKinds, forWhat, damage, refs, conditions, vsKinds, anyOf && "scoped"]).filter((part) => part !== undefined).join(":"));
    assert.deepEqual(rowsOf(does("effect", "armorMissile", "17, 13"), one, does("range", "self"), lasts), ["_armorMissile:modifier:self:none:17:missile,thrown", "_armorMissileAnd1:modifier:self:none:13:melee"]);
    const held = (/** @type {string} */ kind) => ({ ...does("effect", "savesOnly", "2, 5", { times: true }), kind });
    assert.deepEqual([rowsOf(does("effect", "bonusSave", "9"), held("death, blast"), one, lasts), rowsOf(does("effect", "bonusSave", "9"), held(""), one, lasts)], [["_bonusSave:modifier:recipient:none:9:death", "_bonusSaveSave2:modifier:recipient:none:9:blast"], ["_bonusSave:modifier:recipient:none:"]], "with no saves chosen the bonus has no figure");
    assert.deepEqual(rowsOf(does("effect", "bonusAc", "9"), does("effect", "onlyEvil", "", { times: true }), one, lasts), ["_bonusAc:modifier:recipient:none:9:scoped"]);
    assert.deepEqual(rowsOf(does("effect", "immuneLevels", "1, 3"), some("immuneType", "", "blast"), some("immuneSpell", "7", "def.spell.x"), some("immuneSpell", "7", "Item.x"), some("immuneEffect", "", "prone"), one, lasts).map((line) => line.split(":").slice(1).join(":")), ["immunity:recipient:none:kw:spell-level-1,kw:spell-level-2,kw:spell-level-3", "immunity:recipient:none:kw:spell-blast", "immunity:recipient:none:def.spell.x", "capability:recipient:none", "immunity:recipient:none:prone"]);
    const offered = composeSpell(cast(some("resistsEnergy", "", "cold, fire"), one, lasts)).effects;
    assert.deepEqual(offered.map(({ damage, pick, pickOption }) => [damage, pick, pickOption]), [[["cold"], "_resistsEnergy", "cold"], [["fire"], "_resistsEnergy", "fire"]]);
    assert.deepEqual([rowsOf(some("wardsKind", "", "undead"), one, lasts, resisted), rowsOf(some("wardsKind", "", ""), one, lasts)], [["_wardsKind:ward:recipient:negates:undead"], ["_wardsKind:limitation:target:none"]], "a ward against no kind is words, not a ward against all");
    const ending = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => [composeSpell(cast(does("effect", "dispels"), one, ...rows))].flatMap(({ effects, target, save, byHand }) => [[effects[0]?.["type"], effects[0]?.["appliesTo"]].join(":"), target?.["model"], save?.category, byHand]);
    assert.deepEqual([ending(does("duration", "instant"), resisted), ending(does("duration", "instant")), ending(does("duration", "instant"), does("save", "saveNone")), ending(lasts)], [["dispel:target", "creature", "spell", []], ["dispel:recipient", "recipient", undefined, []], ["dispel:target", "creature", "none", []], ["capability:recipient", "recipient", undefined, ["dispels"]]], "a dispelling that waits is the table's");
    const ring = composeSpell(cast(does("effect", "spellward"), one, does("target", "around", "35"), does("range", "near", "0"), does("duration", "concentration"), does("duration", "still")));
    assert.deepEqual([ring.effects[0]?.["appliesTo"], ring.target?.["model"], ring.range?.["shape"], ring.duration], ["area", "area", "touch", { shape: "concentration", concentration: "stationary" }]);
    assert.deepEqual(composeSpell(cast(does("effect", "armor", "17"), one, lasts, does("duration", "still"))).byHand, ["still"]);
    assert.deepEqual([offLimits(cast(does("effect", "armor", "17"), one, resisted, does("duration", "instant"), does("duration", "endsDropped"), held("death"))), offLimits(cast(does("effect", "dispels"), does("target", "willingStep", "1, 2, 7"), does("duration", "instant"), resisted, does("save", "saveWorseAlone", "3")))], [["saveNegates", "savesOnly", "instant", "endsDropped"], []]);
  });
  t("a summoning's rows say how many come, of what, and how they are held, and its page's formats set the source it is priced by (JJ 358-359)", () => {
    const cast = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "summoning", rows, bonus: null });
    const mod = (/** @type {string} */ piece, numbers = "", kind = "") => ({ ...does("effect", piece, numbers, { times: true }), kind });
    const strong = mod("hdMost", "7");
    const held = [mod("controlsHeld"), mod("attacks")];
    const said = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => composeSpell(cast(...rows)).effects.filter(({ type }) => type === "summon").map(({ key, amount, roll, max, maxHd, hdCap, vsKinds, ref, summonFormat, control, controlEnd }) => [key, amount, roll, /** @type {{per?: number} | undefined} */ (max)?.per, maxHd, /** @type {{flat?: number} | undefined} */ (hdCap)?.flat, vsKinds, ref, summonFormat, control, controlEnd].join(":"));
    assert.deepEqual([said(does("effect", "callsSome", "9"), strong, ...held), said(does("effect", "callsRolled", "3d5"), mod("onlyType", "", "plant"), mod("cooperates")), said(does("effect", "callsHdTimes", "3.5"), mod("onlyMonster", "", "Actor.a, Actor.b"), mod("resents"), does("target", "arrives"))], [
      ["_callsSome:9::::7:::conjuration:obedient:hostile"],
      ["_callsRolled::3d5::::plant::summoning:cooperative:gone"],
      ["_callsHdTimes:::3.5:true:::Actor.a:calling:obedient:gone", "_callsHdTimesAnd2:::3.5:true:::Actor.b:calling:obedient:gone"],
    ]);
    const loose = composeSpell(cast(does("effect", "calls"), mod("onlyMonster"), mod("controlsHeld"), does("duration", "perpetual"), does("save", "saveNegates")));
    assert.deepEqual([loose.byHand, loose.target?.["model"], loose.save?.effect], [["onlyMonster", "controlsHeld", "saveNegates"], "special", "special"], "a creature with no name, a hold with no end and the creature's own save are the table's");
    assert.deepEqual(composeSpell(cast(does("effect", "calls"), strong, { ...mod("hdMost", "9"), key: "b", label: "again" })).byHand, ["again"], "the first of two caps holds, and the other is told");
    const lasting = (/** @type {string} */ piece, /** @type {string} */ figure) => composeSpell(cast(does("effect", "calls"), does("duration", piece, figure))).duration;
    assert.deepEqual([lasting("weeks", "5"), lasting("untilTask", "7")], [{ shape: "fixed", value: 5, unit: "weeks" }, { shape: "fixed", value: 7, unit: "months" }]);
    const called = [does("effect", "calls"), strong, mod("onlyMonster", "", "Actor.a"), mod("castTurns", "1"), mod("commandsSpeech"), mod("cooperates"), does("target", "arrives"), does("duration", "days", "1")];
    const conjured = [does("effect", "calls"), strong, ...held, does("target", "appears"), does("duration", "turns", "9")];
    const sent = [does("effect", "calls"), strong, mod("resents"), mod("commandsMind"), does("target", "appears"), does("duration", "weeks", "5")];
    const from = (/** @type {string[]} */ ...pieces) => pieces.map((piece) => does("source", piece));
    assert.deepEqual([
      offLimits(cast(...called, ...from("sourceDivine", "divineCall"))), offLimits(cast(...called, mod("limitDay"), ...from("sourceEldritch", "sourceFlyers"))), offLimits(cast(...called, does("save", "saveNegates"), ...from("sourceArcane", "unformedArcane"))),
      offLimits(cast(...conjured, ...from("sourceDivine", "divineCall"))), offLimits(cast(...conjured, mod("abilitiesMost"), { ...mod("hdMost", "9"), label: "again" }, ...from("sourceArcane", "sourceFlyers"))),
      offLimits(cast(...sent, mod("limitDay"), ...from("sourceArcane"))), offLimits(cast(...sent, mod("limitLonger"), ...from("sourceDivine", "divineSummons"))), offLimits(cast(does("effect", "calls"), mod("attacks"))), offLimits(cast(...called, mod("limitElement"), ...from("sourceArcane"))),
    ], [[], ["limitDay"], [], ["sourceDivine", "divineCall"], ["again", "sourceFlyers"], ["sourceArcane"], [], ["calls", "attacks"], ["limitElement"]]);
  });
  t("a transmogrification holds its targets to a size, lets in the unwilling by its save, and betters a weapon against one kind of foe (JJ 360-361)", () => {
    const cast = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "transmogrification", rows, bonus: null });
    const said = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => composeSpell(cast(...rows)).effects.filter(({ type }) => type !== "limitation").map(({ type, appliesTo, saveEffect, exemptSizeOver, pick }) => [type, appliesTo, saveEffect, exemptSizeOver, pick].join(":"));
    const one = does("target", "willing", "1");
    const form = does("effect", "takesForm");
    const touch = does("range", "touch", "0");
    const resisted = does("save", "saveResists");
    const kind = (/** @type {string} */ of) => does("target", "onlyAgainst", "", { kind: of });
    assert.deepEqual([said(form, one, touch, resisted), said(form, one, touch, does("save", "saveBoon"), does("target", "sizeHuge")), said(form, one, does("range", "self"), does("target", "sizeAny")), said(form, one, does("save", "saveNoneAny"))], [["transform:target:negates:man:will", "transform:recipient:none:man:will"], ["transform:recipient:none:huge:"], ["transform:self:none::"], ["transform:target:none:man:"]]);
    const other = composeSpell(cast(form, one, touch, resisted));
    assert.deepEqual([other.target?.["model"], other.target?.["filters"], other.range?.["shape"], other.save?.category], ["creature", ["living"], "touch", "spell"]);
    assert.deepEqual(composeSpell(cast(form, one, does("target", "undeadToo"))).target?.["filters"], []);
    const edge = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => composeSpell(cast(does("effect", "betters", "7"), does("target", "weapons", "3"), touch, ...rows));
    assert.deepEqual([edge(kind("undead")).effects.map(({ target, value, vsKinds, pickKind, exemptSizeOver, gate }) => [target, value, vsKinds, pickKind, exemptSizeOver, gate && Reflect.get(gate, "kind")]), edge(kind("undead, giant")).effects[0]?.["pickKind"], edge(kind("")).effects[0]?.["value"], edge(kind("")).blank], [["attackThrow", "damage"].flatMap((to) => ["weaponMundane", "weaponMagical"].map((of) => [to, { kind: "flat", flat: 7 }, ["undead"], false, undefined, of])), true, { kind: "flat", flat: null }, ["onlyAgainst"]]);
    assert.deepEqual([edge().target?.["model"], edge().target?.["filters"], edge(does("target", "sizeLarge")).byHand], ["object", [], ["sizeLarge"]], "a weapon's bearer is held to no kind and no size");
    const several = composeSpell(cast(does("effect", "betters", "7"), does("target", "weaponsStep", "1, 2, 7"))).effects;
    assert.deepEqual([new Set(edge().effects.map(({ key }) => key)).size, several.map(({ gate }) => gate)], [4, [undefined, undefined]]);
    const ground = composeSpell(cast(does("effect", "turnsToThing"), does("target", "groundAsked", "900")));
    assert.deepEqual([ground.effects.map(({ type }) => type), ground.target?.["model"], ground.target?.["filters"]], [["limitation", "limitation"], "special", []]);
    assert.deepEqual(said(does("effect", "shrinks", "-7, 5, 13"), one).length, 6);
    assert.deepEqual([offLimits(cast(form, one, touch, resisted)), offLimits(cast(form, one, touch, resisted, does("target", "attackUnwilling"))), offLimits(cast(does("effect", "leaps", "7"), does("effect", "formAsked", "", { times: true }), one, does("target", "attackUnwilling"), does("target", "sizeLarge"), does("target", "sizeHuge"), kind("undead"), does("source", "sourceSees")))], [["touch"], [], ["formAsked", "attackUnwilling", "sizeHuge", "onlyAgainst", "sourceSees"]]);
    const gains = does("effect", "formGains");
    const bounded = does("effect", "formAsked", "", { times: true });
    const wings = does("effect", "fliesWinged", "77, 210");
    const dear = [does("source", "sourceFlies"), does("source", "sourceSees")];
    assert.deepEqual([offLimits(cast(form, gains, bounded, one)), offLimits(cast(gains, one)), offLimits(cast(wings, does("effect", "seesUnlit", "35"), one, does("source", "sourceEldritch"), ...dear)), offLimits(cast(wings, one, does("source", "source"), ...dear.slice(0, 1)))], [[], ["formGains"], [], ["sourceFlies"]]);
    assert.equal(composeSpell(cast(does("effect", "conditionHeld", "", { kind: "petrified" }), one, resisted)).save?.category, "paralysis");
    const read = [{ key: "a", value: { flat: 7 } }, { key: "b", roll: "3d3", rollBonus: { per: 2 }, damage: ["cold"] }, { key: "c", range: 35 }];
    assert.deepEqual([likeNumbers({ id: "", key: ["a", "c"] }, read), likeNumbers({ id: "", key: "b" }, read), likeNumbers({ id: "" }, read), likeNumbers({ id: "", key: ["a", "gone"] }, read).numbers], [{ numbers: "7, 35", kind: "" }, { numbers: "3d3, 2", kind: "cold" }, { numbers: "", kind: "cold" }, ""]);
  });
  t("a wall is met by those who pass, or at once by those it is raised over, and a save lessens its harm alone (JJ 362-363)", () => {
    const cast = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => ({ school: "wall", rows, bonus: null });
    const burns = does("effect", "wallDamages", "3d3", { kind: "cold" });
    const trips = does("effect", "wallTrips", "", { kind: "prone" });
    const stops = does("effect", "wallStops");
    const ground = does("target", "wallArea", "900");
    const over = does("target", "wallOver");
    const resisted = does("save", "saveNegates");
    const made = (/** @type {import("../scripts/magic/spell-cost.mjs").BuildRow[]} */ ...rows) => [composeSpell(cast(...rows, ground))].flatMap(({ effects, save, byHand }) => [effects.filter(({ type }) => type !== "limitation").map(({ type, appliesTo, saveEffect }) => [type, appliesTo, saveEffect].join(":")), save?.effect, save?.category, byHand.includes("saveNegates")]);
    assert.deepEqual(made(burns, stops, resisted), [["wall:area:", "wall:area:"], "special", "blast", true]);
    assert.deepEqual(made(does("effect", "wallKills"), resisted).slice(1), ["special", "death", true]);
    assert.deepEqual(made(burns, trips, stops, over, resisted), [["wall:area:", "damage:area:negates", "wall:area:", "conditionGrant:area:negates", "wall:area:"], "negates", "blast", false]);
    assert.deepEqual(made(does("effect", "wallAppals", "", { kind: "faltering" }), stops, resisted), [["conditionGrant:area:negates", "wall:area:"], "negates", "paralysis", false]);
    assert.deepEqual([composeSpell(cast(burns, ground)).target?.["area"], composeSpell(cast(does("effect", "wallAppals", "", { kind: "faltering" }), ground)).target?.["beholding"]], [{ shape: "wall" }, true]);
    assert.deepEqual([offLimits(cast(burns, stops, ground, resisted)), offLimits(cast(stops, ground, does("target", "wallClear"), over, resisted))], [[], ["wallOver", "saveNegates"]]);
  });
  t("every piece writes rows the editor knows, a row of several choices splits, and the shipped charts name pieces of their own part", () => {
    for (const [name, piece] of Object.entries(PIECES)) {
      for (const extra of piece.beside?.(piece.numbers.map(() => 1), ["prone", "dazed"]) ?? []) assert.ok(Object.hasOwn(V.EFFECT_TYPES, String(extra["type"])), name);
      const made = piece.row?.(piece.numbers.map(() => 1), ["prone"]);
      if (made) assert.ok(Object.hasOwn(V.EFFECT_TYPES, String(made["type"])), name);
      for (const key of [`piece.${name}`, ...piece.numbers.map((part) => `number.${part}`)]) assert.ok(lang[`ACKS-MAGIC.build.${key}`], key);
    }
    const split = (/** @type {{piece: string, numbers?: string, kind?: string}} */ chosen) => variantsOf(chosen).map(({ piece, numbers, kind, of }) => [piece, numbers, kind, of].join(":"));
    assert.deepEqual([split({ piece: "damageLevel", numbers: "1d3, 1d5" }), split({ piece: "conditionHeld", kind: "prone, dazed" }), split({ piece: "sphere", numbers: "9" }), split({ piece: "conditionNow, conditionEnds", kind: "prone" }), split({ piece: "miles, milesLevel", numbers: "70, 30" }), split({ piece: "turnsRolled", numbers: "3d3, 5d5" }), split({ piece: "hdRolled", numbers: "3d3, 40" }), split({ piece: "heals, harmsFlat", numbers: "3d3+2, 8" })], [["damageLevel:1d3::1d3", "damageLevel:1d5::1d5"], ["conditionHeld::prone:prone", "conditionHeld::dazed:dazed"], ["sphere:9::"], ["conditionNow::prone:conditionNow", "conditionEnds::prone:conditionEnds"], ["miles:70::miles", "milesLevel:30::milesLevel"], ["turnsRolled:3d3::3d3", "turnsRolled:5d5::5d5"], ["hdRolled:3d3, 40::"], ["heals:3d3+2::heals", "harmsFlat:8::harmsFlat"]]);
    for (const [part, id] of Object.entries(BUILD_PARTS)) {
      const rows = ["blast", "death", "detection", "enchantment", "healing", "illusion", "movement", "protection", "summoning", "transmogrification", "wall"].flatMap((type) => /** @type {{rows: {set: {piece: string, kind: string}}[]}} */ (/** @type {unknown} */ (TABLE_EXTRACTIONS.customSpells.tables[`${type}${id}`])).rows);
      for (const [name, kinds] of rows.flatMap(({ set }) => splitList(set.piece).map((/** @type {string} */ piece) => /** @type {const} */ ([piece, splitList(set.kind)])))) {
        assert.equal(PIECES[name]?.part, part, `${id}: ${name}`);
        const known = /** @type {Record<string, object>} */ ({ condition: V.CONDITION_KEYS, filter: vocabChoices("targetFilter") })[PIECES[name].kind ?? ""];
        for (const kind of kinds) assert.ok(!known || Object.hasOwn(known, kind), kind);
      }
    }
  });
}

{
  const { repertoireMods, spellStanding } = await import("../scripts/magic/cast-capacity.mjs");
  t("an inherited repertoire takes its bonus places from Charisma, a studied one from Intellect", () => {
    const places = (repertoire) => {
      const { groups } = spellStanding({ casting: [{ key: "own", label: "Own", kind: "vancian", repertoire }], pools: [{ key: "own", slots: [{ n: 1, max: 2, used: 0 }] }], ...repertoireMods({ int: { mod: 1 }, cha: { mod: 3 } }) });
      return groups[0].levels[0].repertoire?.max;
    };
    assert.deepEqual([places("inherited"), places("studious"), places("order")], [5, 3, undefined]);
  });
}

{
  const { sourceOf } = await import("../scripts/lib/magic-sources.mjs");
  const { bookOnlyToggled, castCapacity, cycledList, failKindOf, listsHeldUnder, spendsFromPool, spentBy, spellRead, spellStanding, traditionFor } = await import("../scripts/magic/cast-capacity.mjs");
  const { studyMarked, studyUnmet } = await import("../scripts/magic/daily-study.mjs");
  /** @type {(key: string, repertoire: string) => {key: string, label: string, kind: string, repertoire: string}} */
  const list = (key, repertoire) => ({ key, label: key, kind: "vancian", repertoire });
  const casting = [list("arcane", "studious"), list("divine", "studious")];
  const item = (flags = {}) => ({ name: "Pale Lantern", system: { lvl: 1 }, flags: { "acks-extras": { spell: { lists: [{ source: "arcane", level: 1 }, { source: "divine", level: 2 }] }, ...flags } } });
  /** @type {(flags?: object) => string[]} */
  const keys = (flags) => listsHeldUnder(casting, spellRead(item(flags))).map((held) => held.key);
  t("a spell on two lists stands on both until it is held for one", () => {
    assert.deepEqual([keys(), keys({ heldFor: ["divine"] }), keys({ heldFor: ["gone"] })], [["arcane", "divine"], ["divine"], ["arcane", "divine"]]);
  });
  t("a spell kept in the book for one list still takes a repertoire place on the other", () => {
    const pools = ["arcane", "divine"].map((key) => ({ key, slots: [{ n: 1, max: 1, used: 0 }, { n: 2, max: 1, used: 0 }] }));
    const { groups } = spellStanding({ casting, pools, spells: [{ ...spellRead(item({ bookOnly: ["arcane"] })), name: "Pale Lantern", ref: {} }] });
    assert.deepEqual(groups.map((group) => group.levels.map((level) => level.repertoire.used)), [[0, 0], [0, 1]]);
  });
  t("a spell known in both forms takes two places of a list that chooses, and one known in either form takes one (RR p. 183)", () => {
    const pools = casting.map(({ key }) => ({ key, slots: [{ n: 1, max: 1, used: 0 }, { n: 2, max: 1, used: 0 }] }));
    const used = (/** @type {Record<string, string>} */ forms, reversible = true) => {
      const spell = item({ known: { forms } });
      Object.assign(spell.flags["acks-extras"].spell, { reversible });
      return spellStanding({ casting, pools, spells: [{ ...spellRead(spell), name: "Pale Lantern", ref: {} }] }).groups.map(({ levels }) => levels.map(({ repertoire }) => repertoire.used));
    };
    assert.deepEqual([used({}), used({ arcane: "reversed" }), used({ arcane: "both" }), used({ arcane: "both" }, false)], [[[1, 0], [0, 1]], [[1, 0], [0, 1]], [[2, 0], [0, 1]], [[1, 0], [0, 1]]]);
  });
  t("a list paid for in points takes its level's cost, warns when it is too much, and counts its repertoire by its slot rows", () => {
    const pools = [{ key: "arcane", kind: "points", pool: { max: 5, used: 3 }, grid: [{ n: 1, max: 2 }], costs: { 1: 2, 2: 3 } }];
    const of = (/** @type {number} */ spellLevel) => castCapacity({ pools, tradition: "arcane", spellLevel });
    assert.deepEqual([1, 2, 3].map((level) => [of(level).verdict, spendsFromPool(of(level)), spentBy(of(level))]), [["ok", true, 2], ["none", true, 3], ["unknown", false, null]]);
    const { groups } = spellStanding({ casting: [list("arcane", "studious")], pools, spells: [] });
    assert.deepEqual([groups[0].levels[0].repertoire.max, groups[0].levels[0].cost], [2, 2]);
  });
  t("a list of formulas alone counts its repertoire and casts nothing", () => {
    const pools = [{ key: "arcane", kind: "formulas", grid: [{ n: 1, max: 3 }] }];
    const { groups } = spellStanding({ casting: [list("arcane", "studious")], pools, spells: [] });
    const capacity = castCapacity({ pools, tradition: "arcane", spellLevel: 1 });
    assert.deepEqual([groups[0].levels[0].repertoire.max, capacity.verdict, spendsFromPool(capacity)], [3, "none", false]);
  });
  t("a list wears the source picked for it under its own name", () => {
    assert.deepEqual([sourceOf({ key: "arcane", label: "Moonlore", look: "fae" }).key, sourceOf({ key: "arcane", label: "Moonlore", look: "fae" }).label, sourceOf({ key: "arcane", look: "" }).key], ["fae", "Moonlore", "arcane"]);
  });
  t("a prayed list asks for no repertoire mark", () => {
    assert.equal(bookOnlyToggled(item({ bookOnly: true }), [list("arcane", "studious"), list("divine", "order")], "arcane"), null);
  });
  t("the arrows move a spell held for one list with its mark, and keep both copies of one held for both", () => {
    assert.deepEqual(cycledList(casting, spellRead(item({ heldFor: ["arcane"], bookOnly: ["arcane"] })), "arcane"), { key: "divine", heldFor: ["divine"], bookOnly: ["divine"] });
    const heldFor = cycledList(casting, spellRead(item()), "arcane")?.heldFor;
    assert.deepEqual([heldFor, traditionFor(casting, spellRead(item({ heldFor }))).tradition.key], [["divine", "arcane"], "divine"]);
  });
  t("a studied list throws as the forgetful do and a prayed one as the disfavored, whichever magic it is (RR p. 181)", () => {
    const by = (/** @type {string} */ key, /** @type {string} */ repertoire, kind = "vancian") => failKindOf({ ...list(key, repertoire), kind }, key);
    assert.deepEqual([by("divine", "studious"), by("divine", "order"), by("arcane", "studious"), by("divine", ""), by("gnosis", "studious", "gnosis"), by("arcane", "inherited")], ["arcane", "divine", "arcane", "divine", "gnosis", null]);
  });
  t("more missed days than the imported figures allow leave the study unmet until it is done, and with none imported nothing does (RR p. 181)", () => {
    const once = studyMarked({ allowed: 2, within: 5 }, "missed", 9);
    const twice = studyMarked(studyMarked(once, "missed", 10), "missed", 12);
    assert.deepEqual([studyUnmet(studyMarked(once, "missed", 10), 10), studyUnmet(twice, 12), studyUnmet(studyMarked(twice, "done", 13), 13), studyUnmet({ ...twice, waived: true }, 12), studyUnmet({ ...twice, allowed: null, within: null }, 12), studyUnmet(twice, 14)], [false, true, false, false, false, false]);
  });
}

console.log(`\n${passed} magic tests passed`);
