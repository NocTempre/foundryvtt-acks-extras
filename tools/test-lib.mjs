/**
 * Pure-logic tests (Foundry-free) for the shared lib, run via `npm test`. Covers the
 * vocab enums + the LevelValue resolver. The Foundry field-builders (fields.mjs)
 * need a Foundry runtime and are exercised by consuming modules, not here.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as vocab from "../scripts/lib/vocab.mjs";
import {
  BELOW_EVERY_RUNG, bodyCount, cleanDelta, commandStatus, groupAncestors, groupDescendants, groupNodes, groupTree, isDerivedEffect, liveRows, matchingStack, memberName, treeTotals,
  keptTokenSize, nextOrdinal, platoonCapacity, sizeFromEcology, wouldCycleGroup,
} from "../scripts/lib/group-logic.mjs";
import {
  ROLL_PIN, axisIsBanded, axisOffersChoice, chooseAxes, mergePatch, optionAvailable, optionStands, pinOptionRows, resolveActor, templateCite, rollDie, rollMenu, rollOption, seededRng,
} from "../scripts/lib/template-logic.mjs";
import { registerTemplateCarry, registryBands, registryCarry } from "../scripts/lib/template-bands.mjs";
import { bindPinLabels } from "../scripts/lib/template-pins.mjs";
import { CHANGE, changePriority, orderedChanges, applyNumericChange, activeNumericChanges, netNumericChange, csvFlagSet, csvFlagValue, abilityModifiers } from "../scripts/lib/effect-scan.mjs";
import { UI_PRESET, chooseDefault, declaredDefaults, presetLook, rungOrder, withoutLadderPins } from "../scripts/lib/ui-preset-logic.mjs";
import {
  buildTransferPayload,
  coinTotalGC,
  emptyMoneyDeletes,
  expandContainerClosure,
  groupByOwner,
  planCoinFold,
  isInUse,
  isStackable,
  offersCount,
  planStackMerge,
  quantityOf,
  splitSpec,
  stackSignature,
} from "../scripts/lib/storage-logic.mjs";
import { coreWeight6Of, hasStock, stackCountOf, weight6Of } from "../scripts/lib/item-model.mjs";
import { arrivalOf, bundleRows, goodsForDrop, goodsForRow, planEmbeddedUnpack } from "../scripts/lib/bundles-logic.mjs";
import { clampScore, loyaltyBounds, moraleBounds, schemaBounds } from "../scripts/lib/score-bounds.mjs";
import {
  ancestorUuids,
  childrenOf,
  depthOf,
  descendantUuids,
  emptyOfPlaces,
  headcount,
  indexPlaces,
  isStacked,
  mergeOccupants,
  placePath,
  planReparent,
  planSplit,
  rollup,
  stackMemberName,
  visibleOccupants,
  wouldCycle,
} from "../scripts/lib/place-logic.mjs";
import {
  DETECTION_MODES,
  LIGHTLESS_DEFAULT_TABLE,
  NIGHT_VISION_TABLE,
  SENSES_DOC,
  SHADOWY_SENSES_TABLE,
  VISION_MODES,
  canSeeInDark,
  senseProfile,
} from "../scripts/lib/senses.mjs";
import {
  LIGHT_DOC, LIGHT_LEVELS, LIGHT_SHUTTER_FLAG, LIGHT_STATE, LIGHT_TABLE, MAGIC_LIGHT_CHANGE_KEYS, MAGIC_LIGHT_CITE_FLAG, brightestLightAt, brightestLightReaching, effectLight, emittedLight,
  isLightShuttered, lightAtLeast, lightCite, lightControl, lightFigures, lightLevelAt, lightLevelOf, lightStateDetail, lightStateOf, magicLightChanges, magicLightCite,
  magicLightRecord, magicLights, mergeLight, setLightShutter,
  shedLight, writesMagicLight,
} from "../scripts/lib/light.mjs";
import * as lightLib from "../scripts/lib/light.mjs";
import { MAGIC_LIGHT_LOOK, applyTokenLight, applyTokenVision, isManagedLight, sceneIsDrawing, syncTokenFromActor, tokensOf } from "../scripts/lib/token-sync.mjs";
import { installTokenLightPaddingPatch, unpaddedRadius } from "../scripts/lib/patches/token-light-padding.mjs";
import { addSpellUseClaimant, installSpellUsePatch, removeSpellUseClaimant } from "../scripts/lib/patches/spell-use.mjs";
import { abilityMod, actorAlignment, areEnemies, attributeModifier, enteredScore, creatureKinds, hdFormula, inService, monsterHd, monsterHitDice } from "../scripts/lib/actor-read.mjs";
import { auditLine, auditOf, situationalTerm, skipDialogFor } from "../scripts/lib/roll-dialog.mjs";
import { drawForJudges, drawQuietly, postNotice, postSecretThrow, postToJudges } from "../scripts/lib/roll-audience.mjs";
import { elementOf, gmIds, judgesAndOwners, seededId } from "../scripts/lib/util.mjs";
import { clientPages, keepDetachedMarks, pinFontScale, pinLook, pinTheme } from "../scripts/lib/client-pins.mjs";
import { keepUnrenderedFields, rowListUpdate } from "../scripts/lib/sheet-rows.mjs";
import { PICK_SELECTOR, PicksMixin, isPick, pickChanged, readPicks, restorePicks, spendPicks } from "../scripts/lib/picks.mjs";
import { leashBreach, oneRoundFeet } from "../scripts/formation/deployment.mjs";
import { clockReading, darkBounds, isDarkAt, secondsToNextDawn, untilNextDawn } from "../scripts/lib/world-time.mjs";
import { isExpeditionScale, sceneMilesPerCell } from "../scripts/lib/distance-units.mjs";
import {
  EXPEDITION_TABLE, TRAVEL_DOC, TRAVEL_PACE, expeditionCite, expeditionFigures, expeditionFrom,
  expeditionTip, explorationFromExpedition, inWilderness, paceFigures,
} from "../scripts/lib/movement-scales.mjs";
import {
  capacityOf,
  declaresSlots,
  holdsGear,
  isGoods,
  isLocked,
  isShutAway,
  isStowable,
  isWearable,
  isWorn,
  itemsInSlot,
  slotOverfilled,
  slotUse,
  isMagical,
  reliefOf,
  slotsOf,
  wornSlotOf,
  wearableSlotsOf,
  canWear,
  wearAt,
  registerWearInference,
} from "../scripts/lib/item-model.mjs";

const { resolveLevelValue: R, choicesOf } = vocab;
let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log(`ok - ${name}`);
};

t("looseCreatureName: a family head, a number, an abbreviation or a truncation names one row", () => {
  const rows = ["Moor Grazer", "Fen Drone, Medium Wasp", "Fen Drone, Large Wasp", "Ember Cairns", "Lantern Moth, Giant Pale", "Lantern Moth, Giant Dusky", "Hollow Imp"];
  const at = (label) => {
    const i = vocab.looseCreatureName(label, rows);
    return i === null ? null : rows[i];
  };
  assert.equal(at("Moor Grazer, Large (dunbuck)"), "Moor Grazer", "Head, qualifier (member)");
  assert.equal(at("Moor Grazer (dunbuck)"), "Moor Grazer", "Head (member)");
  assert.equal(at("Moor grazer, V. Large (tuskhorn or dunbuck)"), "Moor Grazer", "the head folds like any name");
  assert.equal(at("Ember Cairn"), "Ember Cairns", "a singular label meets a plural row");
  assert.equal(at("Fen Drone, Med. Wasp"), "Fen Drone, Medium Wasp", "an abbreviated word stands for the one word it begins");
  assert.equal(at("Fen Drone, Lar. Wasp"), "Fen Drone, Large Wasp");
  assert.equal(at("Fen Drone, L. Wasp"), null, "a one-letter stem is no abbreviation");
  assert.equal(at("Fen Drone, Giant Wasp"), null, "a word no row holds is no abbreviation");
  assert.equal(at("Hollow. Imp"), "Hollow Imp", "a stray period folds away");
  assert.equal(at("Lantern Moth, Giant Pale"), "Lantern Moth, Giant Pale", "a whole name is itself");
  assert.equal(at("Lantern Moth, Giant"), null, "a truncation that fits two rows names neither");
  assert.equal(at("Fen. Drone"), null, "two rows begin with a cut-short form: none is named");
  assert.equal(vocab.looseCreatureName("Fen", ["Fen Drone, Medium Wasp"]), null, "a truncation of one word is not read");
  assert.equal(vocab.looseCreatureName("Fen Drone, Medium", ["Fen Drone, Medium Wasp"]), 0, "a truncation at a word edge is read");
  assert.equal(at("Marsh Strider, Giant"), null, "a head no row holds finds nothing");
  assert.equal(at("Marsh Strider"), null);
  assert.equal(at(""), null);
  assert.equal(vocab.looseCreatureName("Moor Grazer, Large", ["Moor Grazer", "Moor Grazer"]), 0, "a repeated name answers with the first");
});

t("leadingNameHit: a label's words that begin exactly one name answer with it", () => {
  const rows = ["Zork Blade", "Tarn Hauberk Armor", "Tarn Buckler", "Tarn Bulwark", "Fen Drone, Medium Wasp"];
  const at = (label, names = rows) => vocab.leadingNameHit(label, names);
  assert.equal(at("Tarn Hauberk"), 1, "the label's words are the name's first words");
  assert.equal(at("zork blade"), 0, "the whole name, in any case, fits");
  assert.equal(at("Tarn Haub. Armor"), 1, "a period marks a cut-short word the name's word begins");
  assert.equal(at("Tarn Haub Armor"), null, "a cut-short word with no period is a different word");
  assert.equal(at("Tarn Bu."), null, "a label that begins two names names neither");
  assert.equal(at("Tarn Bul."), 3, "and one that begins one is that name");
  assert.equal(at("Tarn"), null, "one word that opens a longer name is not read");
  assert.equal(at("Zork"), null, "even when only one name begins with it");
  assert.equal(at("Fen Drone, Medium"), 4, "a comma is no word, as for a creature");
  assert.equal(at("Zork Blade Armor"), null, "a label longer than the name fits nothing");
  assert.equal(at("Zork B"), null, "a bare cut-short word is not a period abbreviation");
  assert.equal(at("Tarn Buckler", ["Tarn Buckler", "Tarn Buckler"]), 0, "a repeated name answers with the first");
  assert.deepEqual([at(""), at(null), at("Zork Blade", [])], [null, null, null]);
});

t("choicesOf maps {key:{label}} -> {key:label}", () => {
  assert.deepEqual(choicesOf(vocab.ROLL_TYPES), { result: "=", above: "≥", below: "≤" });
});

t("enums are non-empty and label-shaped", () => {
  for (const key of ["DAMAGE_TYPES", "MOVEMENT_TYPES", "VISION_TYPES", "SENSE_TYPES", "EFFECT_TYPES", "MODIFIER_TARGETS"]) {
    const e = vocab[key];
    assert.ok(e && Object.keys(e).length > 0, `${key} present`);
    for (const v of Object.values(e)) assert.equal(typeof v.label, "string", `${key} entries have labels`);
  }
});

t("DAMAGE_TYPES is the monsters feature's value set", () => {
  assert.deepEqual(Object.keys(vocab.DAMAGE_TYPES), [
    "acidic", "arcane", "bludgeoning", "cold", "electrical", "fire", "luminous",
    "necrotic", "piercing", "poisonous", "seismic", "slashing", "varies",
  ]);
});

t("relational effect vocabulary is present", () => {
  for (const k of ["requires", "grants", "modifies", "limitation", "proficiencyGrant"]) {
    assert.ok(vocab.EFFECT_TYPES[k], `EFFECT_TYPES.${k}`);
  }
  assert.deepEqual(Object.keys(vocab.EFFECT_MODES), ["add", "replace", "set", "auto"]);
  assert.deepEqual(Object.keys(vocab.PROFICIENCY_BREADTH), ["unrestricted", "broad", "narrow", "restricted"]);
});

t("resolveLevelValue: flat", () => {
  assert.equal(R(5, 9), 5);
  assert.equal(R({ kind: "flat", flat: 3 }, 20), 3);
});

t("resolveLevelValue: perLevel (18+, -1/level)", () => {
  const lv = { kind: "perLevel", base: 18, per: -1 };
  assert.equal(R(lv, 1), 18);
  assert.equal(R(lv, 5), 14);
  assert.equal(R(lv, 1), R(lv, 0)); // level floored at 1
});

t("resolveLevelValue: breakpoints (an invented ladder, +1/+2/+4 @1/5/9)", () => {
  const lv = { breakpoints: [{ atLevel: 1, value: 1 }, { atLevel: 5, value: 2 }, { atLevel: 9, value: 4 }] };
  assert.equal(R(lv, 1), 1);
  assert.equal(R(lv, 4), 1);
  assert.equal(R(lv, 5), 2);
  assert.equal(R(lv, 9), 4);
});

t("resolveLevelValue: round up — half class level, as the page prints it", () => {
  // A bonus of one-half the class level, rounded up. Unrounded this reads 2.5
  // at 5th level, a number the rule never produces.
  const lv = { kind: "perLevel", base: 0.5, per: 0.5, round: "up" };
  assert.equal(R(lv, 1), 1);
  assert.equal(R(lv, 4), 2);
  assert.equal(R(lv, 5), 3);
  assert.equal(R(lv, 14), 7);
  assert.equal(R({ ...lv, round: "down" }, 5), 2);
  assert.equal(R({ ...lv, round: "" }, 5), 2.5, "no rounding leaves the fraction alone");
});

t("resolveLevelValue: rounding also applies to a ladder", () => {
  const lv = { breakpoints: [{ atLevel: 1, value: 1.5 }], round: "up" };
  assert.equal(R(lv, 3), 2);
});

t("ATTRIBUTES key on the core system's own score paths", () => {
  // A consumer must be able to read system.scores[key].mod straight from the
  // key; ACKS II's WIL is the system's `wis`, and the label says so.
  assert.deepEqual(Object.keys(vocab.ATTRIBUTES), ["str", "int", "wis", "dex", "con", "cha"]);
  assert.equal(vocab.ATTRIBUTES.wis.label, "WIL");
  assert.ok(vocab.EFFECT_TYPES.attributeSubstitution, "the substitution primitive is a real effect type");
});

t("resolveLevelValue: progression defers to external table", () => {
  assert.equal(R({ kind: "progression", as: "thief" }, 5), null);
});

t("resolveLevelValue: nullish is null", () => {
  assert.equal(R(null, 3), null);
  assert.equal(R(undefined, 3), null);
});

t("resolveLevelValue: conditional keys on a scale, not level", () => {
  // a count that steps up with a named scale rather than the level
  const lv = { on: "arcaneValue", breakpoints: [{ atLevel: 1, value: 1 }, { atLevel: 3, value: 2 }] };
  assert.equal(R(lv, 14, { arcaneValue: 1 }), 1);
  assert.equal(R(lv, 1, { arcaneValue: 4 }), 2);
  assert.equal(R(lv, 9), null); // scale not supplied — caller's to provide
  assert.equal(R(lv, 9, { arcaneValue: 0 }), null); // below the first rung
});

/* --- Rung outcomes: a printed rung that is not a target number --- */

const O = vocab.resolveLevelOutcome;

t("resolveLevelOutcome: a plain shape is a throw against its number", () => {
  assert.deepEqual(O({ kind: "flat", flat: 11 }, 5), { outcome: "throw", target: 11, text: "" });
  assert.deepEqual(O({ kind: "perLevel", base: 18, per: -1 }, 4), { outcome: "throw", target: 15, text: "" });
  // The number half never disagrees with resolveLevelValue — same rung, same rule.
  const ladder = { kind: "breakpoints", breakpoints: [{ atLevel: 1, value: 19 }, { atLevel: 4, value: 10 }] };
  for (const at of [1, 3, 4, 9]) assert.equal(O(ladder, at).target, R(ladder, at));
});

t("resolveLevelOutcome: a rung may say no throw is made, and quote its cell", () => {
  // The shape of a rebuking column: unavailable, then targets, then automatic.
  const ladder = {
    kind: "breakpoints",
    breakpoints: [
      { atLevel: 1, outcome: "none", text: "—" },
      { atLevel: 3, value: 10 },
      { atLevel: 6, outcome: "auto", text: "R" },
      { atLevel: 8, outcome: "auto", text: "D" },
    ],
  };
  assert.deepEqual(O(ladder, 2), { outcome: "none", target: null, text: "—" });
  assert.deepEqual(O(ladder, 4), { outcome: "throw", target: 10, text: "" });
  assert.deepEqual(O(ladder, 7), { outcome: "auto", target: null, text: "R" });
  assert.deepEqual(O(ladder, 14), { outcome: "auto", target: null, text: "D" });
  // Below the FIRST rung is not a rung saying "not available" — nothing to quote.
  assert.deepEqual(O(ladder, 0), { outcome: "throw", target: null, text: "" });
});

t("resolveLevelOutcome: an outcome is declared, never read off the cell", () => {
  // A ladder's non-numeric cells are values the page prints in words ("+2d"
  // backstab dice), not automatic successes. Inferring would read one as the other.
  const ladder = { kind: "breakpoints", breakpoints: [{ atLevel: 1, value: null, text: "+2d" }] };
  assert.equal(O(ladder, 3).outcome, "throw");
  assert.equal(O(ladder, 3).text, "+2d");
  // A junk outcome is not an outcome.
  assert.equal(O({ kind: "breakpoints", breakpoints: [{ atLevel: 1, outcome: "nonesuch", value: 7 }] }, 2).outcome, "throw");
});

t("resolveLevelOutcome: a conditional ladder carries outcomes on its own scale", () => {
  const lv = { on: "rank", breakpoints: [{ atLevel: 1, value: 18 }, { atLevel: 3, outcome: "auto", text: "R" }] };
  assert.equal(O(lv, 14, { rank: 1 }).target, 18);
  assert.equal(O(lv, 1, { rank: 3 }).outcome, "auto");
  assert.equal(O(lv, 9).target, null); // scale not supplied — caller's to provide
});

t("levelFactor: the fraction is DATA, so any printed one resolves", () => {
  const f = vocab.levelFactor;
  // Whatever a page states, without a member being added here for it.
  assert.equal(f({ atLevelNum: 2, atLevelDen: 3 }), 2 / 3);
  assert.equal(f({ atLevelNum: 3, atLevelDen: 4 }), 0.75);
  assert.equal(f({ atLevelNum: 1, atLevelDen: 1 }), 1);
  // Nothing, or nonsense, is the whole level — the only answer that invents
  // nothing. A zero denominator must never reach a division, and a stray
  // shorthand or bare string is no fraction.
  for (const bad of [{}, null, "half", { atLevel: "half" }, { atLevelNum: 1, atLevelDen: 0 }, { atLevelNum: 0, atLevelDen: 4 }]) {
    assert.equal(f(bad), 1);
  }
});

t("levelFactorLabel writes the fraction, and says nothing at a whole level", () => {
  assert.equal(vocab.levelFactorLabel({ atLevelNum: 2, atLevelDen: 3 }), "2/3");
  assert.equal(vocab.levelFactorLabel({ atLevelNum: 1, atLevelDen: 1 }), "");
  assert.equal(vocab.levelFactorLabel({}), "");
  assert.equal(vocab.levelFactorLabel({ atLevel: "half" }), "", "a stray shorthand is no fraction");
  assert.equal(vocab.levelFactorLabel("half"), "");
});

// The effect-row editor declares a window class at load, so it needs the two application bases.
const priorFoundry = globalThis.foundry;
const priorGame = globalThis.game;
globalThis.foundry = { applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class {} } }, utils: {} };
globalThis.game = { i18n: { format: (key) => key, localize: (key) => key } };
const { fieldsForType } = await import("../scripts/lib/apps/effect-row-editor.mjs");
globalThis.foundry = priorFoundry;
globalThis.game = priorGame;

t("a progressionAs row is edited as a numerator over a denominator, never a shorthand pick", () => {
  const fields = fieldsForType("progressionAs");
  assert.deepEqual(fields.slice(0, 3), ["as", "atLevelNum", "atLevelDen"]);
  assert.ok(!fields.includes("atLevel"), "the shorthand is not offered");
  assert.equal(vocab.levelFactor({ type: "progressionAs", as: "thief", atLevelNum: 3, atLevelDen: 5 }), 3 / 5);
  assert.equal(vocab.levelFactor({ type: "progressionAs", as: "thief" }), 1, "no fraction is the whole level");
});

t("conversionTip fills {name}; renamed is marked, not silent", () => {
  assert.equal(vocab.conversionTip("renamed", "Detect Traps"), "Detect Traps has been renamed for ACKS II.");
  assert.equal(vocab.conversionTip("renamed"), "This content has been renamed for ACKS II.");
  assert.ok(vocab.CONVERSION_STATUS.renamed.icon, "renamed carries an icon");
  for (const s of Object.values(vocab.CONVERSION_STATUS)) {
    assert.ok(s.icon && s.severity && s.tip, "every status has icon+severity+tip");
  }
  assert.equal(vocab.conversionTip("nonesuch", "X"), "");
});

t("resolveReroll: better/worse follow the throw's direction", () => {
  const RR = vocab.resolveReroll;
  // roll-high (attack / proficiency throw): better is the maximum
  assert.equal(RR([7, 15], "better", "above"), 15);
  assert.equal(RR([7, 15], "worse", "above"), 7);
  // roll-low (measured against a ceiling): better is the minimum
  assert.equal(RR([7, 15], "better", "below"), 7);
  assert.equal(RR([7, 15], "worse", "below"), 15);
  assert.equal(RR([7, 15, 3], "latest"), 3); // no choice — the reroll stands
  assert.equal(RR([], "better"), null);
  assert.equal(RR([4, NaN, 12], "better", "above"), 12); // junk ignored
});

t("rerollTotal: times counts EXTRA rolls and defaults to one", () => {
  assert.equal(vocab.rerollTotal({}), 2); // "roll twice" needs no field
  assert.equal(vocab.rerollTotal({ times: 2 }), 3);
  assert.equal(vocab.rerollTotal({ times: 0 }), 1);
  assert.equal(vocab.rerollTotal({ times: -5 }), 1);
});

t("capabilities: a kw: gate catches every ability providing it", () => {
  const { satisfies, satisfiesAll, capabilityForId } = vocab;
  assert.equal(capabilityForId("def.prof.sensingEvil"), "kw:sensingevil");
  // The thief SKILL, not the proficiency — a gate naming the proficiency id
  // would miss it, a capability gate does not.
  const held = [{ id: "def.skill.searching", provides: [] }, { id: "def.power.alertness", provides: [] }];
  assert.equal(satisfies(held, "kw:searching"), true, "own id implies its capability");
  assert.equal(satisfies(held, "def.prof.searching"), false, "exact id is still exact");
  assert.equal(satisfies(held, "def.skill.searching"), true);
  // An alias declares the capability it shares with its target.
  const viaAlias = [{ id: "def.power.discernevil", provides: ["kw:sensingevil"] }];
  assert.equal(satisfies(viaAlias, "kw:sensingevil"), true);
  assert.equal(satisfiesAll(held, ["kw:searching", "kw:alertness"]), true);
  assert.equal(satisfiesAll(held, ["kw:searching", "kw:nosuch"]), false);
  assert.equal(satisfies(held, ""), true, "no gate is satisfied trivially");
});

t("capabilities: same capability twice does not stack", () => {
  const groups = vocab.nonStackingGroups([
    { id: "def.power.ageless", provides: ["kw:longeval"] },
    { id: "def.power.longeval", provides: [] },
    { id: "def.prof.alertness", provides: [] },
  ]);
  assert.deepEqual(groups, { "kw:longeval": ["def.power.ageless", "def.power.longeval"] });
  assert.deepEqual(vocab.nonStackingGroups([{ id: "def.prof.alertness", provides: [] }]), {}, "one of a kind stacks fine");
});

t("a rank ladder resolves like a level ladder, on its own scale", () => {
  // Animal Husbandry: diagnose on 11+ at one rank, 7+ at two, 3+ at three.
  const target = { kind: "conditional", on: "rank", breakpoints: [
    { atLevel: 1, value: 11 }, { atLevel: 2, value: 7 }, { atLevel: 3, value: 3 },
  ] };
  assert.equal(R(target, 1, { rank: 1 }), 11);
  assert.equal(R(target, 20, { rank: 2 }), 7, "class level is irrelevant to a rank ladder");
  assert.equal(R(target, 1, { rank: 3 }), 3);
  assert.equal(R(target, 1, {}), null, "no rank supplied — the caller must say");
  assert.ok(vocab.VALUE_SCALES.rank, "rank is a scale");
});

t("reroll + companion primitives are in the effect vocabulary", () => {
  for (const k of ["reroll", "companion"]) assert.ok(vocab.EFFECT_TYPES[k], `EFFECT_TYPES.${k}`);
  assert.deepEqual(Object.keys(vocab.REROLL_KEEP), ["better", "worse", "latest"]);
  assert.ok(vocab.VALUE_SCALES.arcaneValue, "VALUE_SCALES.arcaneValue (magic TODO)");
});

// --- tables registry (layered) + services --------------------------------
const T = await import("../scripts/lib/tables.mjs");
const S = await import("../scripts/lib/services.mjs");

t("tables: priority layering — highest wins, unregister falls back", () => {
  T.resetTables();
  T.registerTable({ id: "wages", tables: { ladder: { v: "sample" } } });
  T.registerTable({ id: "wages", tables: { ladder: { v: "world" } } }, { priority: T.PRIORITY.WORLD, source: "import" });
  assert.equal(T.getTable("wages", "ladder").v, "world");
  assert.deepEqual(T.docInfo(), [
    { id: "wages", priority: 0, source: null },
    { id: "wages", priority: 20, source: "import" },
  ]);
  T.unregisterTable("wages", { priority: T.PRIORITY.WORLD });
  assert.equal(T.getTable("wages", "ladder").v, "sample");
  T.unregisterTable("wages");
  assert.equal(T.hasDoc("wages"), false);
  assert.throws(() => T.getDoc("wages"), /not registered/);
});

t("tables: same-layer re-registration replaces (idempotent re-import)", () => {
  T.resetTables();
  T.registerTable({ id: "people", tables: { a: 1 } }, { priority: 20 });
  T.registerTable({ id: "people", tables: { a: 2 } }, { priority: 20 });
  assert.equal(T.getDoc("people").tables.a, 2);
  assert.equal(T.docInfo().length, 1);
});

t("tables: partial OVERRIDE layers per table, never hides the world doc", () => {
  T.resetTables();
  T.registerTable({ id: "people", source: { book: "JJ" }, tables: { ages: { a: 1 }, castes: { h: 5 } } }, { priority: T.PRIORITY.WORLD });
  T.registerTable({ id: "people", tables: { castes: { h: 10 } } }, { priority: T.PRIORITY.OVERRIDE });
  assert.equal(T.getTable("people", "castes").h, 10); // override wins its table
  assert.equal(T.getTable("people", "ages").a, 1); // world tables show through
  assert.equal(T.getDoc("people").source.book, "JJ"); // scalars from the layer that has them
  T.unregisterTable("people", { priority: T.PRIORITY.OVERRIDE });
  assert.equal(T.getTable("people", "castes").h, 5); // revert falls back
});

t("tables: initTables alias + getThrowDef + bracketRow open bound", () => {
  T.resetTables();
  T.initTables({ id: "throws", throws: { loyalty: { target: 9 } } });
  assert.equal(T.getThrowDef("throws", "loyalty").target, 9);
  assert.throws(() => T.getTable("throws", "nope"), /no table/);
  const rows = [{ min: 0, max: 4, r: "low" }, { min: 5, max: null, r: "open" }];
  assert.equal(T.bracketRow(rows, 99).r, "open");
  assert.equal(T.bracketRow(rows, 4).r, "low");
  T.resetTables();
});

t("tables: bandDie reads a one-die table's die off its own bands", () => {
  assert.equal(T.bandDie([{ max: 3, v: 1 }, { min: 4, max: 7, v: 2 }, { min: 8, max: 9, v: 3 }]), "1d9", "the highest edge is the die's faces, a band open below included");
  assert.equal(T.bandDie([{ min: 1, max: 5 }, { __missing: true }, { min: 6, max: 11 }]), "1d11", "a placeholder row is passed over");
  assert.equal(T.bandDie([{ lo: 1, hi: 6 }], "lo", "hi"), "1d6", "the keys can be named");
  assert.equal(T.bandDie([{ min: 2, max: null }]), "1d2", "an open top leaves the last edge read");
  assert.equal(T.bandDie([]), null, "no rows, no die");
  assert.equal(T.bandDie([{ level: 1 }]), null, "rows with no edge, no die");
});

t("tables: coverage is per TABLE — an id a module claims for itself is not an import", () => {
  T.resetTables();
  T.expectTables("rarity", ["classRarityTables", "randomHenchmanLevel"]);
  T.expectTables("wages", ["ladder"]);

  // A module's own automation doc claims the id while supplying none of the
  // tables consumers declared — the shape that makes `hasDoc` the wrong question.
  T.registerTable({ id: "rarity", tables: { alignmentRecruitment: { shifts: {} } } });
  assert.equal(T.hasDoc("rarity"), true, "the id is registered");
  assert.deepEqual(T.missingCoverage(["rarity"]), [
    { docId: "rarity", expected: ["classRarityTables", "randomHenchmanLevel"], present: [], missing: ["classRarityTables", "randomHenchmanLevel"], incomplete: [] },
  ]);

  // A part-arrived import reports what arrived; a complete one reports nothing.
  T.registerTable({ id: "rarity", tables: { classRarityTables: { variants: {} } } }, { priority: T.PRIORITY.WORLD });
  assert.deepEqual(T.missingCoverage(["rarity"])[0].present, ["classRarityTables"]);
  assert.deepEqual(T.missingCoverage(["rarity"])[0].missing, ["randomHenchmanLevel"]);
  T.registerTable({ id: "rarity", tables: { classRarityTables: {}, randomHenchmanLevel: {} } }, { priority: T.PRIORITY.WORLD });
  assert.deepEqual(T.missingCoverage(["rarity"]), []);

  // An unregistered doc is missing every declared table. A doc nothing
  // declared can only be judged on its id.
  assert.deepEqual(T.missingCoverage(["wages"])[0].missing, ["ladder"]);
  assert.deepEqual(T.missingCoverage(["followers"]), [{ docId: "followers", expected: [], present: [], missing: [], incomplete: [] }]);
  T.registerTable({ id: "followers", tables: {} }, { priority: T.PRIORITY.WORLD });
  assert.deepEqual(T.missingCoverage(["followers"]), []);
  T.resetTables();
});

t("tables: a table cites its page from the layer a read takes it from", () => {
  T.resetTables();
  T.registerTable(
    { id: "yards", source: { pages: "ZZ 10-12" }, cites: { ropes: "ZZ p. 10" }, tables: { ropes: { a: 1 }, nets: { b: 2 }, pens: { c: 3 } } },
    { priority: T.PRIORITY.WORLD },
  );
  T.registerTable({ id: "yards", tables: { nets: { b: 9 } } }, { priority: T.PRIORITY.OVERRIDE });
  T.registerTable({ id: "yards", tables: { sheds: { d: 4 } } });
  assert.equal(T.citeOf("yards", "ropes"), "ZZ p. 10", "the table's own page");
  assert.equal(T.citeOf("yards", "pens"), "ZZ 10-12", "no page of its own: the document's pages");
  assert.equal(T.citeOf("yards", "nets"), null, "an overridden table holds the Judge's rows, not a page's");
  assert.equal(T.citeOf("yards", "sheds"), null, "a module's sample has no page");
  assert.equal(T.citeOf("yards", "absent"), null);
  assert.equal(T.citeOf("nowhere", "ropes"), null);
  T.unregisterTable("yards", { priority: T.PRIORITY.OVERRIDE });
  assert.equal(T.citeOf("yards", "nets"), "ZZ 10-12", "reverted, the import's page answers again");
  T.resetTables();
});

t("tables: a printed quantity reads in one shape, and refuses what holds no number", () => {
  assert.deepEqual(T.quantity(3), { value: 3, atLeast: false, per: null });
  assert.deepEqual(T.quantity({ value: 4, atLeast: true }), { value: 4, atLeast: true, per: null });
  assert.deepEqual(T.quantity({ value: "-2", per: " banner " }), { value: -2, atLeast: false, per: "banner" });
  assert.equal(T.quantity({ value: 1, atLeast: "yes" }).atLeast, false, "only true is a floor");
  for (const bad of [null, undefined, "3", NaN, {}, { value: null }, { value: "" }, { value: "x" }, [3]]) {
    assert.equal(T.quantity(bad), null, `refused: ${JSON.stringify(bad)}`);
  }
  assert.equal(T.meetsQuantity({ value: 4, atLeast: true }, 6), true);
  assert.equal(T.meetsQuantity({ value: 4, atLeast: true }, 3), false);
  assert.equal(T.meetsQuantity(4, 4), true);
  assert.equal(T.meetsQuantity(4, 5), false, "no floor: exactly the value");
  assert.equal(T.meetsQuantity(4, "4"), false, "an amount that is not a number meets nothing");
  assert.equal(T.meetsQuantity(null, 4), false);
  assert.equal(T.scaleQuantity({ value: 2, per: "favour" }, 3), 6);
  assert.equal(T.scaleQuantity({ value: 2, per: "favour" }, "3"), null, "a rate with no count is not counted once");
  assert.equal(T.scaleQuantity(5, 3), 5, "no unit: the value alone");
  assert.equal(T.scaleQuantity({ value: "x" }), null);
});

t("tables: a missing-row placeholder is never a row a lookup can match", () => {
  const gap = { __missing: true };
  // Band rows carry bounds; the placeholder carries none, and a row with no
  // bounds would match every value.
  const bands = [gap, { minCost: 0, maxCost: 10, r: "low" }, { minCost: 11, maxCost: null, r: "open" }];
  assert.equal(T.bracketRow(bands, 5, "minCost", "maxCost").r, "low");
  assert.equal(T.bracketRow(bands, 500, "minCost", "maxCost").r, "open");
  assert.equal(T.bracketRow([gap], 5), undefined, "a table of only placeholders answers nothing");
  assert.equal(T.bracketRow([{ ...gap, min: 0 }], 5), undefined, "bounds alongside the flag do not revive it");
  assert.equal(T.isMissingRow(gap), true);
  assert.equal(T.isMissingRow({ key: 1 }), false);
  assert.equal(T.isMissingRow(null), false);
  // A keyed lookup skips it too, so the next real row with the key wins.
  const rows = [{ type: "a", __missing: true }, { type: "a", price: 3 }];
  assert.equal(T.findRow(rows, (r) => r.type === "a").price, 3);
  assert.equal(T.findRow(undefined, () => true), undefined);
});

t("tables: incompleteRows names the rows an import could not read, and no content", () => {
  T.resetTables();
  T.registerTable(
    {
      id: "invented",
      tables: {
        keyed: { alpha: { v: 1 }, beta: { __missing: true } },
        listed: { rows: [{ cls: 1, v: 2 }, { cls: 2, __missing: true }, { cls: 3, __missing: true }] },
        nested: { group: { inner: { __missing: true } } },
        whole: { rows: [{ cls: 1, v: 2 }] },
      },
    },
    { priority: T.PRIORITY.WORLD },
  );
  assert.deepEqual(T.incompleteRows("invented", "keyed"), ["beta"]);
  assert.deepEqual(T.incompleteRows("invented", "listed"), ["rows.2", "rows.3"], "an array row reports its key field");
  assert.deepEqual(T.incompleteRows("invented", "nested"), ["group.inner"]);
  assert.deepEqual(T.incompleteRows("invented", "whole"), []);
  assert.deepEqual(T.incompleteRows("invented", "absent"), []);
  assert.deepEqual(T.incompleteRows("nope", "keyed"), [], "an unregistered document is not an error");
  assert.deepEqual(T.missingRowKeys({ rows: [{ cls: 7, __missing: true }] }), ["rows.7"]);
  assert.deepEqual(T.missingRowKeys(undefined), []);
  T.resetTables();
});

t("tables: coverage reports a table that arrived with rows unread", () => {
  T.resetTables();
  T.expectTables("invented", ["grid", "other"]);
  T.registerTable(
    { id: "invented", tables: { grid: { rows: [{ cls: 1 }, { cls: 2, __missing: true }] }, other: { rows: [{ cls: 1 }] } } },
    { priority: T.PRIORITY.WORLD },
  );
  // Every declared table is present, yet the document is not complete.
  assert.deepEqual(T.missingCoverage(["invented"]), [
    { docId: "invented", expected: ["grid", "other"], present: ["grid", "other"], missing: [], incomplete: [{ tableId: "grid", rows: ["rows.2"] }] },
  ]);
  // A later import that reads the row clears it.
  T.registerTable(
    { id: "invented", tables: { grid: { rows: [{ cls: 1 }, { cls: 2 }] }, other: { rows: [{ cls: 1 }] } } },
    { priority: T.PRIORITY.WORLD },
  );
  assert.deepEqual(T.missingCoverage(["invented"]), []);
  // A document nothing declared has every table it holds checked.
  T.registerTable({ id: "loose", tables: { t: { x: { __missing: true } } } }, { priority: T.PRIORITY.WORLD });
  assert.deepEqual(T.missingCoverage(["loose"]), [
    { docId: "loose", expected: [], present: [], missing: [], incomplete: [{ tableId: "t", rows: ["x"] }] },
  ]);
  T.resetTables();
});

const { missingTablesList } = await import("../scripts/lib/ruledata.mjs");
t("ruledata: the notice list names a partly-read table apart from a missing one", () => {
  const prevGame = globalThis.game;
  globalThis.game = {
    i18n: {
      format: (key, d) => `${key}|${Object.entries(d).map(([k, v]) => `${k}=${v}`).join(",")}`,
    },
  };
  try {
    T.resetTables();
    T.expectTables("invented", ["grid", "gone"]);
    T.expectTables("whole", ["grid"]);
    T.registerTable({ id: "invented", tables: { grid: { rows: [{ cls: 1, __missing: true }] } } }, { priority: T.PRIORITY.WORLD });
    T.registerTable({ id: "whole", tables: { grid: { rows: [{ cls: 1, __missing: true }] } } }, { priority: T.PRIORITY.WORLD });
    assert.deepEqual(missingTablesList(["invented", "whole"]), [
      "ACKS-LIB.tables.partialDoc|doc=invented,have=1,total=2,missing=gone",
      "ACKS-LIB.tables.partialRows|doc=invented,tables=grid,count=1",
      "ACKS-LIB.tables.partialRows|doc=whole,tables=grid,count=1",
    ]);
  } finally {
    T.resetTables();
    if (prevGame === undefined) delete globalThis.game;
    else globalThis.game = prevGame;
  }
});

t("tables: every ruledata id a feature announces declares the tables it expects", () => {
  // The ready-time notice reports missing TABLES. An announced id with nothing
  // declared for it falls back to id presence — which, for an id the module
  // itself registers, reads as imported forever.
  const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  for (const [constants, entry] of [
    ["../scripts/henchmen/constants.mjs", "../scripts/henchmen/module.mjs"],
    ["../scripts/markets/constants.mjs", "../scripts/markets/module.mjs"],
  ]) {
    const list = /RULEDATA = Object\.freeze\(\[([^\]]*)\]/.exec(src(constants))?.[1] ?? "";
    const ids = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(ids.length, `${constants}: RULEDATA read`);
    const declared = new Set([...src(entry).matchAll(/expectTables\??\.?\(\s*"([^"]+)"/g)].map((m) => m[1]));
    for (const id of ids) assert.ok(declared.has(id), `${entry}: expectTables("${id}") declared`);
  }
});

t("services: register/get/names; absent contract is null, never a throw", () => {
  S.resetServices();
  assert.equal(S.get("ruledata-import"), null);
  const impl = { importDoc: async () => {} };
  S.register("ruledata-import", impl);
  assert.equal(S.get("ruledata-import"), impl);
  assert.deepEqual(S.names(), ["ruledata-import"]);
  S.resetServices();
});

/* -------------------------------------------- */
/*  group.mjs — the Foundry-free lifecycle logic */
/* -------------------------------------------- */

t("nextOrdinal: one past the highest, never reused", () => {
  assert.equal(nextOrdinal({ roster: [] }), 1);
  assert.equal(nextOrdinal({ roster: [{ ordinal: 1 }, { ordinal: 2 }] }), 3);
  // #2 died and its record was pruned; the next body is still #3, not #2.
  assert.equal(nextOrdinal({ roster: [{ ordinal: 1 }, { ordinal: 3 }] }), 4);
});

t("memberName: own name wins, else stack template label + ordinal", () => {
  const stack = { template: { label: "Kobold" } };
  assert.equal(memberName(stack, { name: "Meepo", ordinal: 4 }), "Meepo");
  assert.equal(memberName(stack, { name: "", ordinal: 7 }), "Kobold #7");
  assert.equal(memberName({ template: {} }, { ordinal: 2 }), "Member #2");
});

t("nextOrdinal + memberName address ONE stack's roster (per-stack numbering)", () => {
  const swords = { template: { label: "Swordsman" }, roster: [{ ordinal: 1 }, { ordinal: 2 }] };
  const spears = { template: { label: "Spearman" }, roster: [{ ordinal: 1 }] };
  assert.equal(nextOrdinal(swords), 3);
  assert.equal(nextOrdinal(spears), 2, "each stack numbers its own bodies");
  assert.equal(memberName(swords, { ordinal: 3 }), "Swordsman #3");
  assert.equal(memberName(spears, { ordinal: 2 }), "Spearman #2");
});

// Invented rungs: the module holds no ladder, so every level and count here is made up.
const INVENTED_RUNGS = [
  { level: 6, infantry: 40, cavalry: 12 },
  { level: 2, infantry: 5, cavalry: 3 },
  { level: 4, infantry: 20, cavalry: 7 },
];

t("platoonCapacity: the highest rung the officer's level meets, from imported rungs", () => {
  assert.deepEqual(platoonCapacity(6, INVENTED_RUNGS), { level: 6, infantry: 40, cavalry: 12 }, "a level on a rung's minimum stands on it");
  assert.deepEqual(platoonCapacity(9, INVENTED_RUNGS), { level: 6, infantry: 40, cavalry: 12 }, "a level past the top stands on the top");
  assert.deepEqual(platoonCapacity(5, INVENTED_RUNGS), { level: 4, infantry: 20, cavalry: 7 }, "between rungs, the one below, whatever the order given");
  assert.deepEqual(platoonCapacity(2, INVENTED_RUNGS), { level: 2, infantry: 5, cavalry: 3 });
  assert.equal(platoonCapacity(1, INVENTED_RUNGS), BELOW_EVERY_RUNG, "under the lowest minimum is its own state");
  assert.equal(platoonCapacity(0, INVENTED_RUNGS), BELOW_EVERY_RUNG);
  assert.deepEqual(platoonCapacity(0, [{ level: 0, infantry: 4, cavalry: 2 }]), { level: 0, infantry: 4, cavalry: 2 }, "a rung printed at level zero is met by level zero");
});

t("platoonCapacity: nothing imported is null, never a limit of zero", () => {
  assert.equal(platoonCapacity(5, undefined), null);
  assert.equal(platoonCapacity(5, []), null);
  assert.equal(platoonCapacity(5, [{ level: 2, infantry: null, cavalry: 3 }, { level: "4", infantry: 9, cavalry: 3 }, { level: 1, infantry: 0, cavalry: 0 }]), null, "a rung with a blank, text or zero figure is not a rung");
  assert.deepEqual(platoonCapacity(5, [{ level: 2, infantry: null, cavalry: 3 }, { level: 3, infantry: 9, cavalry: 4 }]), { level: 3, infantry: 9, cavalry: 4 }, "an unusable rung leaves the others in force");
});

t("commandStatus: each arm against its own count of the rung in force", () => {
  const at = (level, infantry, cavalry) => commandStatus({ infantry, cavalry }, level, INVENTED_RUNGS);
  assert.deepEqual(at(4, 20, 0), { over: false, rung: INVENTED_RUNGS[2] }, "a pure infantry unit at its count is within it");
  assert.equal(at(4, 21, 0).over, true, "one past it is over");
  assert.equal(at(4, 0, 7).over, false, "a pure cavalry unit at its own count is within it");
  assert.equal(at(4, 0, 8).over, true, "one past it is over; cavalry is not counted against the infantry count");
  assert.equal(at(4, 10, 3).over, false, "a mixed unit whose two shares sum under one is within");
  assert.equal(at(4, 10, 3).rung.level, 4);
  assert.equal(at(4, 10, 4).over, true, "a mixed unit whose shares sum past one is over, though each arm is under its own count");
  assert.equal(at(4, 0, 0).over, false, "an empty unit is never over");
});

t("commandStatus: three states stay apart", () => {
  assert.equal(commandStatus({ infantry: 9, cavalry: 9 }, 9, []), null, "nothing imported: no status, so no warning");
  assert.equal(commandStatus({ infantry: 1, cavalry: 0 }, 9, undefined), null);
  assert.deepEqual(commandStatus({ infantry: 1, cavalry: 0 }, 1, INVENTED_RUNGS), { over: true, rung: null }, "below every rung, any body is over");
  assert.deepEqual(commandStatus({ infantry: 0, cavalry: 0 }, 1, INVENTED_RUNGS), { over: false, rung: null }, "below every rung with no troops is not over");
  assert.equal(commandStatus({ infantry: 1, cavalry: 0 }, 6, INVENTED_RUNGS).over, false, "a rung in force compares");
  assert.equal(commandStatus(undefined, 6, INVENTED_RUNGS).over, false, "no counts read is an empty unit");
});

t("isDerivedEffect: a module-managed effect is derived, an authored one is not", () => {
  assert.equal(isDerivedEffect({ flags: { "acks-extras": { managed: true } } }), true);
  assert.equal(isDerivedEffect({ name: "Curse", flags: {} }), false);
  assert.equal(isDerivedEffect({ flags: { "acks-extras": { loadout: true } } }), false, "only the 'managed' marker counts");
  assert.equal(isDerivedEffect({}), false);
});

t("cleanDelta: strips derived effects, keeps authored, leaves the rest intact", () => {
  // cleanDelta uses foundry.utils.deepClone — provide the one call it needs.
  globalThis.foundry = { utils: { deepClone: (o) => structuredClone(o) } };
  const delta = {
    system: { hp: { value: 3 } },
    effects: [
      { name: "Loadout", flags: { "acks-extras": { managed: true } } },
      { name: "Judge's Curse", flags: {} },
    ],
  };
  const out = cleanDelta(delta);
  assert.equal(out.effects.length, 1);
  assert.equal(out.effects[0].name, "Judge's Curse");
  assert.deepEqual(out.system, { hp: { value: 3 } }, "non-effect delta is untouched");
  // An all-derived effects array is dropped entirely, not left empty.
  const allDerived = cleanDelta({ effects: [{ flags: { x: { managed: true } } }] });
  assert.equal("effects" in allDerived, false);
  delete globalThis.foundry;
});

t("keptTokenSize: a size is kept where a hand set it, told from the prototype's and from the module's own stamp", () => {
  const proto = { width: 1, height: 1, texture: { scaleX: 1, scaleY: 1 } };
  const at = (width, height, scaleX = 1, scaleY = 1) => ({ width, height, texture: { scaleX, scaleY } });
  const none = { width: null, height: null, scaleX: null, scaleY: null };
  const size = (width, height) => ({ ...none, width, height });
  const two = { width: 2, height: 2 };
  // Auto-sized at its first deploy and never touched: the stamp equals the stored size, so nothing is kept.
  assert.deepEqual(keptTokenSize(at(2, 2), proto, { stamp: two }), none, "an auto size is the module's");
  // Hand-resized from a stamped 2x2 to 3x3.
  assert.deepEqual(keptTokenSize(at(3, 3), proto, { stamp: two }), size(3, 3), "a size beside the stamp and the prototype is a hand's");
  // A remembered body comes back unchanged: locked, off the prototype, and kept.
  assert.deepEqual(keptTokenSize(at(3, 3), proto, { locked: true }), size(3, 3), "a locked body keeps what it carries");
  assert.deepEqual(keptTokenSize(at(3, 3), proto, { locked: true, stamp: two }), size(3, 3), "locked, it is kept whatever the stamp");
  // A locked token at the prototype's own size has nothing to remember.
  assert.deepEqual(keptTokenSize(at(1, 1), proto, { locked: true }), none);
  // Reset while out: the stamp is the size it ends at and the lock is gone.
  assert.deepEqual(keptTokenSize(at(2, 2), proto, { stamp: two }), none, "a reset stamps the stored size");
  // No stamp, no lock: a body placed before this shipped keeps nothing.
  assert.deepEqual(keptTokenSize(at(3, 3), proto), none, "no stamp and no lock keeps nothing");
  // The pair is kept whole, though only one axis differs.
  assert.deepEqual(keptTokenSize(at(1, 2), proto, { stamp: { width: 1, height: 1 } }), size(1, 2), "one axis off keeps both");
  // Scale alone: kept without width or height, mirrored or not.
  assert.deepEqual(keptTokenSize(at(1, 1, 1.5, 1.5), proto), { ...none, scaleX: 1.5, scaleY: 1.5 });
  assert.deepEqual(keptTokenSize(at(1, 1, -1, 1), proto), { ...none, scaleX: -1, scaleY: 1 }, "a mirrored image is a negative scale");
  assert.deepEqual(keptTokenSize(at(1, 1, 1 + 1e-9, 1), proto), none, "a float's dust is no difference");
  // Both at once.
  assert.deepEqual(keptTokenSize(at(3, 3, 2, 2), proto, { stamp: two }), { width: 3, height: 3, scaleX: 2, scaleY: 2 });
  // Nothing readable keeps nothing and throws nothing.
  for (const [stored, prototype] of [[undefined, proto], [at(3, 3), null], [{}, proto], [at(3, 3), {}]]) {
    assert.deepEqual(keptTokenSize(stored, prototype, { locked: true }), none);
  }
});

// Foundry 14 types a change by a string; the numeric `mode` is a shim that
// logs a deprecation on every read, so every fixture change THROWS on it and
// core's enum stands in with the real default priorities.
const CORE_CHANGE_TYPES = { custom: 0, multiply: 10, add: 20, subtract: 20, downgrade: 30, upgrade: 40, override: 50 };
const change = (key, type, value, extra = {}) =>
  Object.defineProperty({ key, ...(type ? { type } : {}), value, ...extra }, "mode", {
    get() {
      throw new Error("accessed deprecated change.mode");
    },
  });
const effect = (changes, disabled = false) => ({ disabled, changes });

t("effect-scan: a change applies at its own priority, else its type's default, else zero", () => {
  globalThis.CONST = { ACTIVE_EFFECT_CHANGE_TYPES: CORE_CHANGE_TYPES };
  assert.equal(changePriority(change("k", "override", "1")), 50);
  assert.equal(changePriority(change("k", null, "1")), 20, "an untyped change is an add");
  assert.equal(changePriority(change("k", "add", "1", { priority: 5 })), 5);
  assert.equal(changePriority(change("k", "add", "1", { priority: null })), 20, "null is unset, not zero");
  assert.equal(changePriority(change("k", "acks-extras.special", "1")), 0, "a type nobody registered");
  globalThis.CONFIG = { ActiveEffect: { changeTypes: { "acks-extras.special": { defaultPriority: 35 } } } };
  assert.equal(changePriority(change("k", "acks-extras.special", "1")), 35, "a registered type carries its own default");
  delete globalThis.CONFIG;
  delete globalThis.CONST;
  assert.equal(changePriority(change("k", "override", "1")), 0, "no enum at all: everything at zero, in document order");
});

t("token-sync: a scene the canvas is still drawing is left to the canvas-ready sweep", () => {
  const scene = { id: "s1" };
  const prevCanvas = globalThis.canvas;
  const prevGame = globalThis.game;
  try {
    delete globalThis.canvas;
    assert.equal(sceneIsDrawing(scene), false, "no canvas at all");
    globalThis.canvas = { ready: true, scene };
    assert.equal(sceneIsDrawing(scene), false, "drawn and ready");
    globalThis.canvas = { ready: false, scene: { id: "s2" } };
    assert.equal(sceneIsDrawing(scene), false, "another scene is the one drawing");
    globalThis.canvas = { ready: false, scene: null };
    assert.equal(sceneIsDrawing(scene), false, "nothing in view");
    globalThis.canvas = { ready: false, scene };
    assert.equal(sceneIsDrawing(scene), true, "this scene, mid-draw");
    globalThis.game = { settings: { get: () => true } };
    let derived = false;
    let writes = 0;
    const token = { parent: scene, update: async () => { writes++; }, get actor() { derived = true; return null; } };
    syncTokenFromActor(token); // the guard runs before the first await
    assert.equal(derived, false, "nothing is derived for a scene mid-draw");
    assert.equal(writes, 0);
    globalThis.canvas = { ready: true, scene };
    syncTokenFromActor(token);
    assert.equal(derived, true, "once drawn, the token is read again");
  } finally {
    if (prevCanvas === undefined) delete globalThis.canvas; else globalThis.canvas = prevCanvas;
    if (prevGame === undefined) delete globalThis.game; else globalThis.game = prevGame;
  }
});

t("token-sync: an actor's tokens are found by stored actor id, never by reading `actor`", () => {
  const prevGame = globalThis.game;
  try {
    let derived = 0;
    const token = (id, actorId) => ({ id, actorId, get actor() { derived++; return { id: actorId }; } });
    const scene = (id, tokens) => ({ id, tokens });
    const mine = token("a", "hero");
    const copy = token("b", "hero");
    const other = token("c", "stranger");
    const withBoth = scene("s1", [mine, other]);
    const withNone = scene("s2", [other]);
    const withCopy = scene("s3", [copy]);
    globalThis.game = { scenes: [withBoth, withNone, withCopy] };
    const found = tokensOf({ id: "hero" });
    assert.deepEqual([...found.keys()].map((s) => s.id), ["s1", "s3"], "only the scenes that hold a token of the actor");
    assert.deepEqual(found.get(withBoth), [mine], "the other actor's token is left out");
    assert.deepEqual(found.get(withCopy), [copy]);
    assert.equal(derived, 0, "no token's actor is derived to find the tokens");
    globalThis.game = { scenes: undefined };
    assert.equal(tokensOf({ id: "hero" }).size, 0, "no scenes, no tokens");
  } finally {
    if (prevGame === undefined) delete globalThis.game; else globalThis.game = prevGame;
  }
});

t("effect-scan: each type does to a number what Foundry does, and anything else leaves it alone", () => {
  assert.equal(applyNumericChange(4, change("k", CHANGE.ADD, "2")), 6);
  assert.equal(applyNumericChange(4, change("k", null, "2")), 6, "untyped is add");
  assert.equal(applyNumericChange(4, change("k", CHANGE.SUBTRACT, "3")), 1);
  assert.equal(applyNumericChange(4, change("k", CHANGE.MULTIPLY, "2")), 8);
  assert.equal(applyNumericChange(4, change("k", CHANGE.OVERRIDE, "10")), 10);
  assert.equal(applyNumericChange(4, change("k", CHANGE.UPGRADE, "10")), 10);
  assert.equal(applyNumericChange(4, change("k", CHANGE.UPGRADE, "1")), 4);
  assert.equal(applyNumericChange(4, change("k", CHANGE.DOWNGRADE, "1")), 1);
  assert.equal(applyNumericChange(4, change("k", CHANGE.DOWNGRADE, "10")), 4);
  assert.equal(applyNumericChange(4, change("k", CHANGE.CUSTOM, "7")), 4, "custom is the package's to apply");
  assert.equal(applyNumericChange(4, change("k", CHANGE.ADD, "1d4")), 4, "not a number");
  assert.equal(applyNumericChange(4, change("k", CHANGE.OVERRIDE, "")), 4, "an empty value sets nothing");
  assert.equal(applyNumericChange(4, change("k", CHANGE.OVERRIDE, null)), 4);
});

t("effect-scan: the changes on a key replay in priority order from the base, each step attributed to its effect", () => {
  globalThis.CONST = { ACTIVE_EFFECT_CHANGE_TYPES: CORE_CHANGE_TYPES };
  const actor = {
    appliedEffects: [
      effect([change("k", "override", "10")]),
      effect([change("k", null, "2")]),
      effect([change("k", "subtract", "3")]),
      effect([change("k", "multiply", "2")]),
      effect([change("other", "add", "99")]),
      effect([change("k", "add", "100")], true),
      effect([change("k", "custom", "7")]),
      effect([change("k", "add", "1d4")]),
    ],
  };
  assert.deepEqual(orderedChanges(actor, "k").map(({ change: c }) => c.type ?? "untyped"), ["custom", "multiply", "untyped", "subtract", "add", "override"]);
  // base 4: ×2 → 8, +2 → 10, −3 → 7, override → 10; custom and the die move nothing and are left out.
  const steps = activeNumericChanges(actor, "k", { base: 4 });
  assert.deepEqual(steps.map((s) => [s.type, s.value]), [["multiply", 4], ["add", 2], ["subtract", -3], ["override", 3]]);
  assert.ok(steps.every((s) => s.effect && s.change), "every step names its effect and its change");
  assert.equal(netNumericChange(actor, "k", 4), 6);
  assert.equal(netNumericChange(actor, "k"), 10, "from zero the doubling is nothing, +2 −3 is −1, then the override sets 10");
  assert.deepEqual(activeNumericChanges(actor, "nothing"), []);
  delete globalThis.CONST;
});

t("effect-scan: upgrade and downgrade bound the field, a stated priority outranks the type's default, and ties keep document order", () => {
  globalThis.CONST = { ACTIVE_EFFECT_CHANGE_TYPES: CORE_CHANGE_TYPES };
  const actor = {
    appliedEffects: [
      effect([change("k", "upgrade", "5")]),
      effect([change("k", "downgrade", "3")]),
      effect([change("k", "add", "1", { priority: 100 })]),
    ],
  };
  // base 4: downgrade (30) → 3, upgrade (40) → 5, then the +1 at 100 → 6.
  assert.deepEqual(activeNumericChanges(actor, "k", { base: 4 }).map((s) => s.value), [-1, 2, 1]);
  const ties = { appliedEffects: [effect([change("k", "add", "1")]), effect([change("k", "override", "0", { priority: 20 })]), effect([change("k", "add", "5")])] };
  assert.deepEqual(activeNumericChanges(ties, "k").map((s) => s.value), [1, -1, 5], "the override at the adds' priority applies between them");
  delete globalThis.CONST;
});

t("effect-scan: a CSV grant is a union — add, override and custom put tokens in, subtract takes them out", () => {
  globalThis.CONST = { ACTIVE_EFFECT_CHANGE_TYPES: CORE_CHANGE_TYPES };
  const actor = {
    appliedEffects: [
      effect([change("g", "add", "Sword, dagger")]),
      effect([change("g", "subtract", "dagger")]),
      effect([change("g", null, "bow, ")]),
      effect([change("g", "multiply", "2")]),
      effect([change("g", "add", "axe")], true),
    ],
  };
  assert.deepEqual([...csvFlagSet(actor, "g")].sort(), ["bow", "sword"]);
  // Two grants written as overrides at the same priority both grant, and
  // neither wipes a class grant written as an add below them.
  const twoOverrides = { appliedEffects: [effect([change("g", "add", "all")]), effect([change("g", "override", "Axe")]), effect([change("g", "override", "swordDagger, spearPolearm")])] };
  assert.deepEqual([...csvFlagSet(twoOverrides, "g")].sort(), ["all", "axe", "sworddagger", "spearpolearm"].sort());
  assert.deepEqual([...csvFlagSet({ appliedEffects: [effect([change("g", "custom", "animal")])] }, "g")], ["animal"], "a custom change grants");
  // A subtract reaches only what is granted at or below its price.
  const over = effect([change("g", "override", "axe")]);
  assert.deepEqual([...csvFlagSet({ appliedEffects: [over, effect([change("g", "subtract", "axe")])] }, "g")], ["axe"], "a subtract at 20 cannot strip an override at 50");
  assert.deepEqual([...csvFlagSet({ appliedEffects: [over, effect([change("g", "subtract", "axe", { priority: 60 })])] }, "g")], [], "a subtract priced above it can");
  delete globalThis.CONST;
});

t("effect-scan: a single-valued flag takes the highest-priced grant, and a subtract naming it clears it", () => {
  globalThis.CONST = { ACTIVE_EFFECT_CHANGE_TYPES: CORE_CHANGE_TYPES };
  const read = (...effects) => csvFlagValue({ appliedEffects: effects }, "v");
  assert.equal(read(), null);
  assert.equal(read(effect([change("v", "override", "Wis")]), effect([change("v", "add", "dex")])), "wis", "the override at 50 lands after the add at 20");
  assert.equal(read(effect([change("v", "add", "int, cha")])), "int", "a list gives its first token");
  assert.equal(read(effect([change("v", "add", "wis")]), effect([change("v", "subtract", "wis", { priority: 30 })])), null);
  assert.equal(read(effect([change("v", "add", "wis")]), effect([change("v", "subtract", "dex", { priority: 30 })])), "wis", "a subtract naming another leaves it");
  assert.equal(read(effect([change("v", "multiply", "2")])), null, "a type that grants nothing");
  delete globalThis.CONST;
});

t("effect-scan: an ability's typed modifiers read the page's value for one target, level ladders resolved", () => {
  const ability = (id, effects) => ({ id, name: `Power ${id}`, flags: { "acks-extras": { extras: { effects } } } });
  const actor = {
    system: { details: { level: 5 } },
    items: [
      ability("a", [
        { type: "modifier", target: "marketClass", value: { kind: "flat", flat: 2 }, condition: "somewhere" },
        { type: "modifier", target: "marketImpact", value: 3 },
        { type: "throw", target: "marketClass", value: 9 },
      ]),
      ability("b", [{ type: "modifier", target: "marketClass", value: { kind: "breakpoints", breakpoints: [{ atLevel: 1, value: 1 }, { atLevel: 4, value: 4 }] } }]),
      ability("c", [{ type: "modifier", target: "marketClass", value: { kind: "flat", flat: 0 } }]),
      { id: "d", name: "Plain", flags: {} },
    ],
  };
  assert.deepEqual(
    abilityModifiers(actor, "marketClass").map(({ itemId, value, situational }) => [itemId, value, situational]),
    [
      ["a", 2, true],
      ["b", 4, false],
    ],
    "a condition makes it situational; a ladder resolves at the actor's level; zero and other types are no modifier"
  );
  assert.deepEqual(abilityModifiers(actor, "marketClass", { skipItemIds: new Set(["a"]) }).map((m) => m.itemId), ["b"], "an item set aside is not read");
  assert.deepEqual(abilityModifiers(actor, "marketImpact").map((m) => m.value), [3]);
  assert.deepEqual(abilityModifiers(null, "marketClass"), []);
  const scoped = {
    items: [
      ability("t", [{ type: "modifier", target: "reaction", value: 2, tones: ["intimidation"] }]),
      ability("k", [{ type: "modifier", target: "reaction", value: 3, vsKinds: ["Animal"] }]),
      { ...ability("u", [{ type: "modifier", target: "reaction", value: 4 }]), flags: { "acks-extras": { extras: { unaudited: true, effects: [{ type: "modifier", target: "reaction", value: 4 }] } } } },
    ],
  };
  assert.deepEqual(
    abilityModifiers(scoped, "reaction").map(({ itemId, tones, vsKinds, situational, unaudited }) => [itemId, tones, vsKinds, situational, unaudited]),
    [
      ["t", ["intimidation"], [], true, false],
      ["k", [], ["animal"], true, false],
      ["u", [], [], false, true],
    ],
    "a scope the reader cannot settle offers the modifier and says what it waits on; a draft entry is marked, not judged"
  );
  assert.deepEqual(
    abilityModifiers(scoped, "reaction", { scope: { tone: "diplomacy", kinds: ["animal"] } }).map(({ itemId, situational }) => [itemId, situational]),
    [
      ["k", false],
      ["u", false],
    ],
    "a settled scope applies the modifier or drops it"
  );
  assert.deepEqual(abilityModifiers(actor, "marketImpact")[0].tones, []);
  const subjects = {
    items: [
      ability("o", [{ type: "modifier", target: "reaction", value: -2, appliesTo: "opponent" }]),
      ability("s", [{ type: "modifier", target: "reaction", value: 1, appliesTo: "self" }]),
    ],
  };
  assert.deepEqual(abilityModifiers(subjects, "reaction").map((m) => m.itemId), ["s"], "a penalty imposed on opponents is not the holder's");
  assert.deepEqual(abilityModifiers(subjects, "reaction", { appliesTo: "opponent" }).map((m) => m.value), [-2], "and is read when asked for");
  const byRank = { kind: "conditional", on: "rank", breakpoints: [{ atLevel: 1, value: 1 }, { atLevel: 2, value: 5 }] };
  const ranked = { type: "character", items: [ability("r", [{ type: "modifier", target: "reaction", value: byRank }]), { ...ability("r2", []), name: "Power r" }] };
  assert.deepEqual(abilityModifiers(ranked, "reaction").map((m) => m.value), [5], "a rank ladder reads the copies held");
});

t("sizeFromEcology: reads the rich block, falls back to core, else null", () => {
  const rich = {
    getFlag: (m, k) => (m === "acks-extras" && k === "extras"
      ? { encounter: { wilderness: { wandering: { number: "4d6" } }, dungeon: { lair: { number: "2d4" } } } }
      : undefined),
    system: {},
  };
  assert.equal(sizeFromEcology(rich, "wilderness"), "4d6");
  assert.equal(sizeFromEcology(rich, "dungeon"), "2d4", "lair number when no wandering");
  // A count of units sizes nothing, and no body count stands behind it.
  const units = {
    getFlag: () => ({ encounter: { wilderness: { wandering: { number: "4d6", unit: "knots" } } } }),
    system: { details: { appearing: { w: "" } } },
  };
  assert.equal(sizeFromEcology(units, "wilderness"), null);
  // No extras: fall back to the core details.appearing mirror.
  const core = { getFlag: () => undefined, system: { details: { appearing: { w: "1d8", d: "1" } } } };
  assert.equal(sizeFromEcology(core, "wilderness"), "1d8");
  assert.equal(sizeFromEcology(core, "dungeon"), "1");
  // Nothing stated at all → null, so the Judge types the size.
  assert.equal(sizeFromEcology({ getFlag: () => undefined, system: {} }), null);
  assert.equal(sizeFromEcology(null), null);
});

/* --- template-logic (the acks-lib.template generator) --- */

// A miniature elemental-shaped template: two axes, one 2-axis cell, a menu.
const TEMPLATE_SYS = {
  output: { actorType: "monster", nameFormat: "{tier} {element} Elemental" },
  axes: [
    {
      key: "tier", label: "Tier", roll: "1d4",
      derive: { from: "", max: null },
      options: [
        { key: "petty", label: "Petty", rollMin: 1, rollMax: 2, menuBudget: 1, merge: { aac: { value: 5 }, "details.xp": 135 }, items: [], html: "<p>petty</p>" },
        { key: "major", label: "Major", rollMin: 3, rollMax: 4, menuBudget: 2, merge: { aac: { value: 9 } }, items: [{ name: "Slam", type: "weapon" }], html: "" },
      ],
    },
    {
      key: "element", label: "Element", roll: "",
      derive: { from: "", max: null },
      options: [
        { key: "fire", label: "Fire", merge: { details: { alignment: "Neutral" } }, items: [], art: "fire.webp", html: "" },
        { key: "water", label: "Water", merge: {}, items: [], art: "water.webp", html: "" },
      ],
    },
  ],
  cells: [
    { by: ["tier", "element"], key: "major|fire", merge: { attacks: "special" }, items: [] },
  ],
  menu: {
    die: "1d100", budgetAxis: "tier",
    rows: [
      { min: 1, max: 50, label: "Poison", cost: null, html: "<p>poison</p>" },
      { min: 51, max: 100, label: "Regeneration", cost: 1, html: "" },
    ],
  },
};

t("rollDie parses NdM and stays in range; garbage is null", () => {
  const rng = seededRng(7);
  for (let i = 0; i < 50; i++) {
    const v = rollDie("1d100", rng);
    assert.ok(v >= 1 && v <= 100, "1d100 in range");
  }
  assert.equal(rollDie("2d6", () => 0), 2, "two dice floor");
  assert.equal(rollDie("varies", rng), null);
});

t("rollOption honors printed bands; uniform when the axis has no die", () => {
  const axis = TEMPLATE_SYS.axes[0];
  assert.equal(rollOption(axis, () => 0.1).option.key, "petty", "low roll lands the low band");
  assert.equal(rollOption(axis, () => 0.9).option.key, "major", "high roll lands the high band");
  const uniform = rollOption(TEMPLATE_SYS.axes[1], () => 0.99);
  assert.equal(uniform.option.key, "water");
  assert.equal(uniform.roll, null, "uniform picks report no roll");
});

t("chooseAxes precedence: pinned > derived > rolled", () => {
  const rng = seededRng(3);
  const pinnedRun = chooseAxes(TEMPLATE_SYS, { pinned: { tier: "major", element: "fire" }, rng });
  assert.deepEqual(pinnedRun.choices, { tier: "major", element: "fire" });
  assert.ok(pinnedRun.log.every((l) => l.source === "pinned"));
  // A derive axis reads the base value, clamped by its cap, matching numeric keys.
  const thrall = {
    axes: [{
      key: "hd", label: "HD", roll: "", derive: { from: "hd", max: 8 },
      options: [1, 2, 3, 8].map((num) => ({ key: String(num), label: `${num} HD`, merge: {}, items: [] })),
    }],
  };
  assert.equal(chooseAxes(thrall, { baseValues: { hd: 11 }, rng }).choices.hd, "8", "capped at 8");
  assert.equal(chooseAxes(thrall, { baseValues: { hd: 5 }, rng }).choices.hd, "3", "closest row not exceeding");
  // A stale pin falls through to a roll rather than failing.
  const stale = chooseAxes(TEMPLATE_SYS, { pinned: { tier: "gone" }, rng });
  assert.ok(["petty", "major"].includes(stale.choices.tier));
});

/* Banded axes (`bandsFrom`): invented keys and bands throughout. */
const GIZMO_DOC = "gizmos";
const BAND_TABLE = {
  widget: { printer: { min: 1, max: 3 }, snark: { min: 1, max: 10 } },
  gadget: { printer: { min: 4, max: 10 }, snark: null },
  doohickey: { printer: { min: 11, max: 12 }, snark: "" },
  thingamajig: { printer: { min: 12, max: 11 } },
};
const gizmoOpt = (key) => ({ key, label: key, merge: {}, items: [] });
const bandedSystem = ({ roll = "", def = "", multi = false } = {}) => ({
  axes: [
    { key: "variant", label: "Variant", roll: "", default: "", options: ["printer", "snark"].map(gizmoOpt) },
    {
      key: "troop", label: "Troop", roll, default: def, multi,
      bandsFrom: { doc: GIZMO_DOC, table: "bands", by: "variant" },
      options: ["widget", "gadget", "doohickey", "thingamajig"].map(gizmoOpt),
    },
  ],
  cells: [],
});
const withGizmos = (fn, table = BAND_TABLE) => {
  T.resetTables();
  T.registerTable({ id: GIZMO_DOC, tables: { bands: table } }, { priority: T.PRIORITY.WORLD });
  try {
    fn(registryBands());
  } finally {
    T.resetTables();
  }
};

t("banded axis: an all-blank bandsFrom is no bands, and an axis without one rolls as before", () => {
  assert.equal(axisIsBanded({ bandsFrom: { doc: "", table: "", by: "" } }), false);
  assert.equal(axisIsBanded({}), false);
  assert.equal(axisIsBanded({ bandsFrom: { doc: "", table: "", by: "variant" } }), true, "half a spec fails closed, not open");
  const sys = { axes: [{ ...TEMPLATE_SYS.axes[1], bandsFrom: { doc: "", table: "", by: "" } }] };
  const withResolver = chooseAxes(sys, { rng: () => 0.99, bandOf: () => null });
  assert.deepEqual(withResolver.choices, { element: "water" });
  assert.equal(withResolver.log[0].source, "uniform", "the uniform fallback stands where nothing is banded");
  assert.equal(chooseAxes(TEMPLATE_SYS, { rng: () => 0.1 }).log[0].source, "rolled", "bands on options still roll");
});

t("banded axis: no band for the chosen variant is unavailable (marked, never rolled); the default always stands", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem({ def: "widget" });
    const troop = sys.axes[1];
    const opt = (k) => troop.options.find((o) => o.key === k);
    assert.equal(optionAvailable(sys, troop, opt("gadget"), { variant: "printer" }, bandOf), true);
    assert.equal(optionAvailable(sys, troop, opt("gadget"), { variant: "snark" }, bandOf), false, "a null band");
    assert.equal(optionAvailable(sys, troop, opt("doohickey"), { variant: "snark" }, bandOf), false, "a blank band");
    assert.equal(optionAvailable(sys, troop, opt("thingamajig"), { variant: "printer" }, bandOf), false, "min above max reads as no band");
    assert.equal(optionAvailable(sys, troop, opt("widget"), { variant: "snark" }, bandOf), true);
    assert.equal(optionAvailable(sys, troop, opt("gadget"), {}, bandOf), false, "no variant chosen yet");
    const noBandDefault = bandedSystem({ def: "thingamajig" });
    assert.equal(optionAvailable(noBandDefault, noBandDefault.axes[1], opt("thingamajig"), { variant: "printer" }, bandOf), true, "the default needs no band");
    // The builder's view: with only the default left, there is no choice to show.
    const snarkOnly = bandedSystem({ def: "doohickey" });
    assert.equal(axisOffersChoice(snarkOnly, snarkOnly.axes[1], { variant: "snark" }, bandOf), true, "widget and the default");
    assert.equal(axisOffersChoice(snarkOnly, snarkOnly.axes[1], { variant: "printer" }, bandOf), true);
    const lone = bandedSystem({ def: "doohickey" });
    lone.axes[1].options = lone.axes[1].options.filter((o) => ["gadget", "doohickey"].includes(o.key));
    assert.equal(axisOffersChoice(lone, lone.axes[1], { variant: "snark" }, bandOf), false, "only the default stands");
  });
});

t("banded axis: no resolver, no table or no variant leaves the default alone and throws nothing", () => {
  const sys = bandedSystem({ def: "widget" });
  const troop = sys.axes[1];
  assert.equal(optionAvailable(sys, troop, troop.options[1], { variant: "printer" }), false, "no resolver");
  assert.equal(axisOffersChoice(sys, troop, { variant: "printer" }), false);
  const bare = chooseAxes(sys, { pinned: { variant: "printer" }, rng: seededRng(1) });
  assert.deepEqual(bare.choices, { variant: "printer", troop: "widget" });
  assert.equal(bare.log.at(-1).source, "default");
  const noDefault = chooseAxes(bandedSystem(), { pinned: { variant: "printer" }, rng: seededRng(1) });
  assert.deepEqual(noDefault.choices, { variant: "printer" }, "nothing is invented");
  T.resetTables();
  const absent = registryBands();
  assert.doesNotThrow(() => absent(troop, troop.options[0], { variant: "printer" }));
  assert.equal(absent(troop, troop.options[0], { variant: "printer" }), null, "no document in the world");
  withGizmos((bandOf) => {
    assert.equal(bandOf(troop, troop.options[0], {}), null, "no choice on the by axis");
    assert.equal(bandOf({ ...troop, bandsFrom: { doc: GIZMO_DOC, table: "nope", by: "variant" } }, troop.options[0], { variant: "printer" }), null);
    assert.equal(bandOf({ ...troop, bandsFrom: { doc: GIZMO_DOC, table: "bands", by: "" } }, troop.options[0], { variant: "printer" }), null);
    assert.equal(bandOf(troop, { key: "__proto__" }, { variant: "printer" }), null, "a key off the prototype is no row");
    assert.equal(bandOf(troop, troop.options[0], { variant: "toString" }), null);
    assert.equal(bandOf(troop, { key: "flux" }, { variant: "printer" }), null, "a band must be whole numbers, not text");
    assert.equal(bandOf(troop, troop.options[1], { variant: "printer" }), null, "a missing-row cell is no band");
    assert.equal(bandOf(troop, troop.options[0], { variant: "printer" }), null, "a missing row is no row");
  },{ widget: { __missing: true }, gadget: { printer: { __missing: true } }, flux: { printer: { min: "1", max: "2" } } });
});

t("banded axis: the band is read per chosen variant, and the die follows the column", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem();
    const run = (variant) => chooseAxes(sys, { pinned: { variant }, rng: () => 0.5, bandOf });
    const printer = run("printer");
    assert.equal(printer.choices.troop, "gadget", "1d12 at a half roll is 7, in the gadget band");
    assert.deepEqual(printer.log.at(-1), { axis: "troop", option: "gadget", source: "rolled", roll: 7, die: "1d12" });
    const snark = run("snark");
    assert.equal(snark.choices.troop, "widget", "1d10 at a half roll is 6, in the widget band");
    assert.equal(snark.log.at(-1).die, "1d10", "the die is the highest band edge of that variant's column");
    // Every seeded roll lands in a band of its own column.
    for (let seed = 1; seed <= 40; seed++) {
      const { choices, log } = chooseAxes(sys, { pinned: { variant: "printer" }, rng: seededRng(seed), bandOf });
      const band = BAND_TABLE[choices.troop].printer;
      const roll = log.at(-1).roll;
      assert.ok(roll >= band.min && roll <= band.max, `seed ${seed}: roll ${roll} within ${choices.troop}'s band`);
    }
    // A die the axis names wins over the derived one.
    const named = chooseAxes(bandedSystem({ roll: "1d20" }), { pinned: { variant: "printer" }, rng: () => 0.5, bandOf });
    assert.deepEqual(named.log.at(-1), { axis: "troop", option: "doohickey", source: "rolled", roll: 11, die: "1d20" });
  });
});

t("banded axis: a gap takes the default and logs it; with no default the axis stays unchosen", () => {
  withGizmos((bandOf) => {
    const pinned = { variant: "printer" };
    const rng = () => 0.99; // 1d20 → 20, past every band
    const withDefault = chooseAxes(bandedSystem({ roll: "1d20", def: "widget" }), { pinned: { ...pinned, troop: ROLL_PIN }, rng, bandOf });
    assert.equal(withDefault.choices.troop, "widget");
    assert.deepEqual(withDefault.log.at(-1), { axis: "troop", option: "widget", source: "gap", roll: 20, die: "1d20" });
    const bare = chooseAxes(bandedSystem({ roll: "1d20" }), { pinned, rng, bandOf });
    assert.equal("troop" in bare.choices, false, "unchosen");
    assert.deepEqual(bare.log.at(-1), { axis: "troop", source: "gap", roll: 20, die: "1d20" });
    // No die anywhere (the column holds no band at all) is a gap too, never a uniform pick.
    const dead = chooseAxes(bandedSystem(), { pinned: { variant: "snark" }, rng, bandOf: () => null });
    assert.equal("troop" in dead.choices, false);
    assert.equal(dead.log.some((l) => l.axis === "troop"), false, "no option stands, so the axis is skipped");
    const noDie = chooseAxes(bandedSystem({ def: "widget" }), { pinned: { variant: "snark", troop: ROLL_PIN }, rng, bandOf: () => null });
    assert.deepEqual(noDie.log.at(-1), { axis: "troop", option: "widget", source: "gap" }, "a rolled axis with no die and no band is a gap");
  });
});

t("ROLL_PIN makes an axis that names a default roll; a plain axis rolls by its own rules", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem({ def: "widget" });
    const unpinned = chooseAxes(sys, { pinned: { variant: "printer" }, rng: () => 0.5, bandOf });
    assert.equal(unpinned.choices.troop, "widget");
    assert.equal(unpinned.log.at(-1).source, "default");
    const rolled = chooseAxes(sys, { pinned: { variant: "printer", troop: ROLL_PIN }, rng: () => 0.5, bandOf });
    assert.equal(rolled.choices.troop, "gadget");
    assert.equal(rolled.log.at(-1).source, "rolled");
    const element = { axes: [{ ...TEMPLATE_SYS.axes[1], default: "fire" }] };
    assert.equal(chooseAxes(element, { rng: () => 0.99 }).choices.element, "fire");
    const plain = chooseAxes(element, { pinned: { element: ROLL_PIN }, rng: () => 0.99 });
    assert.deepEqual(plain.choices, { element: "water" });
    assert.equal(plain.log[0].source, "uniform", "no bands on the options: uniform, as today");
    const tier = { axes: [{ ...TEMPLATE_SYS.axes[0], default: "petty" }] };
    assert.equal(chooseAxes(tier, { pinned: { tier: ROLL_PIN }, rng: () => 0.9 }).choices.tier, "major", "printed bands on options");
  });
});

t("noRoll: a named axis stays unchosen where no pin, derive or default settles it; a pin, a default and ROLL_PIN still act", () => {
  const sys = { axes: [{ ...TEMPLATE_SYS.axes[1] }] };
  const rolled = chooseAxes(sys, { rng: () => 0.99 });
  assert.equal(rolled.choices.element, "water", "left to roll, the axis rolls");
  const none = chooseAxes(sys, { rng: () => 0.99, noRoll: ["element"] });
  assert.deepEqual(none.choices, {}, "named in noRoll, it takes no option");
  assert.deepEqual(none.log, [{ axis: "element", source: "none" }]);
  assert.equal(chooseAxes(sys, { pinned: { element: "fire" }, rng: () => 0.99, noRoll: ["element"] }).choices.element, "fire", "a pin lands");
  assert.deepEqual(chooseAxes(sys, { pinned: { element: "nothing" }, rng: () => 0.99, noRoll: ["element"] }).choices, {}, "a pin the axis does not list falls through to none, not to a roll");
  assert.equal(chooseAxes({ axes: [{ ...sys.axes[0], default: "fire" }] }, { rng: () => 0.99, noRoll: ["element"] }).choices.element, "fire", "a default stands");
  assert.equal(chooseAxes(sys, { pinned: { element: ROLL_PIN }, rng: () => 0.99, noRoll: ["element"] }).choices.element, "water", "ROLL_PIN still rolls");
  assert.equal(chooseAxes(sys, { rng: () => 0.99, noRoll: ["other"] }).choices.element, "water", "another axis's key changes nothing");
});

t("banded multi axis: bands gate availability only, and nothing is rolled", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem({ multi: true });
    const rng = () => 0.5;
    const off = chooseAxes(sys, { pinned: { variant: "snark" }, rng, bandOf });
    assert.equal("troop" in off.choices, false, "never rolled");
    const picked = chooseAxes(sys, { pinned: { variant: "snark", troop: ["widget", "gadget", "doohickey", "ghost"] }, rng, bandOf });
    assert.deepEqual(picked.choices.troop, ["widget", "gadget", "doohickey"], "a tick the bands do not give is kept; an unknown key is not");
    assert.deepEqual(picked.log.at(-1), { axis: "troop", option: "widget+gadget+doohickey", source: "pinned", unavailable: ["gadget", "doohickey"] });
    const plain = chooseAxes(sys, { pinned: { variant: "printer", troop: ["widget", "gadget"] }, rng, bandOf });
    assert.equal("unavailable" in plain.log.at(-1), false, "nothing is marked where every tick has a band");
  });
});

t("a pin on an option with no band for the variant is kept as given by hand, and no roll lands on one", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem({ def: "widget" });
    const pinned = chooseAxes(sys, { pinned: { variant: "snark", troop: "gadget" }, rng: () => 0.5, bandOf });
    assert.equal(pinned.choices.troop, "gadget", "the Judge's pick stands");
    assert.deepEqual(pinned.log.at(-1), { axis: "troop", option: "gadget", source: "pinned", unavailable: true });
    const standing = chooseAxes(sys, { pinned: { variant: "snark", troop: "widget" }, rng: () => 0.5, bandOf });
    assert.deepEqual(standing.log.at(-1), { axis: "troop", option: "widget", source: "pinned" }, "an option with a band is logged as before");
    for (let seed = 1; seed <= 40; seed++) {
      const rolled = chooseAxes(bandedSystem({ roll: "1d10" }), { pinned: { variant: "snark", troop: ROLL_PIN }, rng: seededRng(seed), bandOf });
      assert.equal(rolled.choices.troop, "widget", `seed ${seed}: a roll lands only where the variant has a band`);
    }
    // Nothing stands on the axis, and the pick still stands.
    const none = chooseAxes(bandedSystem(), { pinned: { variant: "snark", troop: "gadget" }, rng: () => 0.5, bandOf: (_axis, _option, choices) => (choices.variant ? null : undefined) });
    assert.equal(none.choices.troop, "gadget", "no option stands, so the pin is the only choice");
  });
});

t("pinOptionRows lists every option, marks the ones the bands do not give, and a pin control may still pick them", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem({ def: "widget" });
    const troop = sys.axes[1];
    const mark = (label) => `${label} (not printed)`;
    const rows = pinOptionRows(sys, troop, { variant: "snark" }, { bandOf, mark });
    assert.deepEqual(rows.map((r) => r.key), ["widget", "gadget", "doohickey", "thingamajig"], "none is left out");
    assert.deepEqual(rows.map((r) => r.unavailable), [false, true, true, true]);
    assert.deepEqual(rows.map((r) => r.label), ["widget", "gadget (not printed)", "doohickey (not printed)", "thingamajig (not printed)"]);
    const printer = pinOptionRows(sys, troop, { variant: "printer" }, { bandOf, mark });
    assert.deepEqual(printer.map((r) => r.unavailable), [false, false, false, true], "the variant's own bands decide");
    assert.equal(pinOptionRows(sys, troop, {}, { bandOf }).find((r) => r.key === "gadget").label, "gadget", "no mark given, the label stands");
  });
});

t("an unavailable option's tip is the template's recorded page reference, an available one's is empty, and no reference means no tip", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem({ def: "widget" });
    const troop = sys.axes[1];
    const cite = templateCite({ id: "x", cite: "  ZZ 123  " });
    assert.equal(cite, "ZZ 123", "the recorded reference is trimmed");
    const rows = pinOptionRows(sys, troop, { variant: "snark" }, { bandOf, cite });
    assert.deepEqual(rows.map((r) => r.unavailable), [false, true, true, true]);
    assert.deepEqual(rows.map((r) => r.tip), ["", "ZZ 123", "ZZ 123", "ZZ 123"], "only an unavailable option carries it");
    const handBuilt = pinOptionRows(sys, troop, { variant: "snark" }, { bandOf, cite: templateCite(undefined) });
    assert.deepEqual(handBuilt.map((r) => r.tip), ["", "", "", ""], "a template with no recorded page shows no tip");
    assert.deepEqual(pinOptionRows(sys, troop, { variant: "snark" }, { bandOf }).map((r) => r.tip), ["", "", "", ""], "no cite given, no tip");
  });
  assert.equal(templateCite({ cite: "   " }), "", "a blank reference is none");
  assert.equal(templateCite({ cite: 12 }), "", "a non-text reference is none");
  assert.equal(templateCite(null), "");
  // The sheet hosts the tip as core-written text on the axis label of both axis shapes and on a multi option's label.
  const hbs = readFileSync(new URL("../templates/lib/template-sheet.hbs", import.meta.url), "utf8");
  assert.equal((hbs.match(/<span class="axis-label"\{\{#if tip\}\} data-tooltip-text="\{\{tip\}\}"\{\{\/if\}\}>/g) ?? []).length, 2, "single and multi axis labels");
  assert.equal((hbs.match(/<label\{\{#if tip\}\} data-tooltip-text="\{\{tip\}\}"\{\{\/if\}\}><input/g) ?? []).length, 1, "a multi option's label");
  assert.equal(/\btitle=["']\{\{tip/.test(hbs), false, "never a title attribute");
});

t("a carry resolver marks an option of a multi axis the tables say the choices cannot carry, and removes none", () => {
  const sys = {
    axes: [
      { key: "role", label: "Role", roll: "", default: "", options: ["leader", "member"].map(gizmoOpt) },
      { key: "gear", label: "Gear", roll: "", default: "", multi: true, options: ["axe", "bow"].map(gizmoOpt) },
    ],
    cells: [],
  };
  const gear = sys.axes[1];
  // Only a leader carries the axe; the bow says nothing.
  const carryOf = (axis, option, choices) => (axis.key === "gear" && option.key === "axe" && choices.role ? choices.role === "leader" : null);
  assert.equal(optionStands(sys, gear, gear.options[0], { role: "member" }, { carryOf }), false);
  assert.equal(optionStands(sys, gear, gear.options[0], { role: "leader" }, { carryOf }), true);
  assert.equal(optionStands(sys, gear, gear.options[0], {}, { carryOf }), true, "no role chosen yet, so nothing is said");
  assert.equal(optionStands(sys, gear, gear.options[1], { role: "member" }, { carryOf }), true);
  assert.equal(optionStands(sys, gear, gear.options[0], { role: "member" }), true, "no resolver, nothing is marked");
  const mark = (label) => `${label}!`;
  assert.deepEqual(pinOptionRows(sys, gear, { role: "member" }, { carryOf, mark }).map((r) => r.label), ["axe!", "bow"]);
  const given = chooseAxes(sys, { pinned: { role: "member", gear: ["axe", "bow"] }, carryOf });
  assert.deepEqual(given.choices.gear, ["axe", "bow"], "a ticked piece is given, the table's rank or not");
  assert.deepEqual(given.log.at(-1), { axis: "gear", option: "axe+bow", source: "pinned", unavailable: ["axe"] });
  const allowed = chooseAxes(sys, { pinned: { role: "leader", gear: ["axe"] }, carryOf });
  assert.equal("unavailable" in allowed.log.at(-1), false);
});

t("registryCarry answers null with no provider, and never throws", () => {
  registerTemplateCarry(null);
  const axis = { key: "gear" };
  assert.equal(registryCarry()(axis, { key: "axe" }, { role: "member" }), null);
  registerTemplateCarry(() => (a, o) => o.key === "axe");
  assert.equal(registryCarry()(axis, { key: "axe" }), true);
  assert.equal(registryCarry()(axis, { key: "bow" }), false);
  registerTemplateCarry(() => () => "maybe");
  assert.equal(registryCarry()(axis, { key: "axe" }), null, "only a boolean is an answer");
  registerTemplateCarry(() => () => {
    throw new Error("boom");
  });
  assert.equal(registryCarry()(axis, { key: "axe" }), null);
  registerTemplateCarry(() => {
    throw new Error("boom");
  });
  assert.equal(registryCarry()(axis, { key: "axe" }), null);
  registerTemplateCarry(null);
});

t("the variant prompt relabels its selects as the other picks change, and leaves the values and the selection alone", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem({ def: "widget" });
    const [variant, troop] = sys.axes;
    const fakeSelect = (keys, value = "") => {
      const options = [{ value: "", textContent: "blank" }, ...keys.map((k) => ({ value: k, textContent: k }))];
      return { value, options };
    };
    const selects = { variant: fakeSelect(["printer", "snark"]), troop: fakeSelect(["widget", "gadget", "doohickey", "thingamajig"]) };
    let onChange = null;
    const form = { elements: { namedItem: (key) => selects[key] }, addEventListener: (type, fn) => (type === "change" ? (onChange = fn) : null) };
    bindPinLabels({ querySelector: (sel) => (sel === "form" ? form : null) }, sys, [variant, troop], { bandOf, mark: (label) => `${label}!` });
    assert.equal(typeof onChange, "function", "a change listener is bound on the form");
    selects.variant.value = "snark";
    onChange();
    const text = (key) => selects[key].options.map((o) => o.textContent);
    assert.deepEqual(text("troop"), ["blank", "widget", "gadget!", "doohickey!", "thingamajig!"], "snark has a band for the widget only");
    assert.deepEqual(selects.troop.options.map((o) => o.value), ["", "widget", "gadget", "doohickey", "thingamajig"], "no value changes");
    selects.variant.value = "printer";
    onChange();
    assert.deepEqual(text("troop"), ["blank", "widget", "gadget", "doohickey", "thingamajig!"]);
    assert.doesNotThrow(() => bindPinLabels(null, sys, [variant], {}), "no form, nothing bound");
  });
});

t("banded axis: a Judge's override layer wins over the imported table", () => {
  withGizmos((bandOf) => {
    const sys = bandedSystem();
    const troop = sys.axes[1];
    assert.equal(bandOf(troop, troop.options[1], { variant: "snark" }), null);
    T.registerTable({ id: GIZMO_DOC, tables: { bands: { gadget: { snark: { min: 2, max: 2 } } } } }, { priority: T.PRIORITY.OVERRIDE });
    const after = registryBands();
    assert.deepEqual(after(troop, troop.options[1], { variant: "snark" }), { min: 2, max: 2 }, "a single value is min = max");
    assert.equal(after(troop, troop.options[0], { variant: "snark" }), null, "the override replaces the whole table");
  });
});

t("sub-rolls resolve on pick: die, outcomes, twice; graceful without", () => {
  const menu = {
    die: "1d100", budgetAxis: "x",
    rows: [{
      min: 1, max: 100, label: "Aura", cost: 1, html: "<p>aura</p>",
      sub: { die: "1d8", outcomes: [
        { min: 1, max: 4, text: "arcane" },
        { min: 5, max: 8, text: "fire" },
      ]},
    }],
  };
  const low = rollMenu(menu, 1, () => 0.1);
  assert.equal(low.picks[0].subResult.texts[0], "arcane", "low roll → low band");
  const high = rollMenu(menu, 1, () => 0.9);
  assert.equal(high.picks[0].subResult.texts[0], "fire");
  const twice = { ...menu, rows: [{ ...menu.rows[0], sub: { ...menu.rows[0].sub, twice: true } }] };
  const t2 = rollMenu(twice, 1, seededRng(9));
  assert.equal(t2.picks[0].subResult.rolls.length, 2, "twice rolls twice");
  const bare = rollMenu({ ...menu, rows: [{ ...menu.rows[0], sub: {} }] }, 1, seededRng(9));
  assert.equal(bare.picks[0].subResult, undefined, "no sub data → no subResult");
});

t("rollMenu spends the budget over printed bands, no duplicates", () => {
  const rng = seededRng(11);
  const one = rollMenu(TEMPLATE_SYS.menu, 1, rng);
  assert.equal(one.picks.length, 1);
  const two = rollMenu(TEMPLATE_SYS.menu, 2, rng);
  assert.equal(two.picks.length, 2, "budget 2 buys both rows");
  assert.notEqual(two.picks[0].label, two.picks[1].label, "distinct rows");
  assert.deepEqual(rollMenu(TEMPLATE_SYS.menu, 0, rng).picks, [], "no budget, no picks");
});

t("mergePatch: dotted keys expand, objects merge deep, scalars replace", () => {
  const out = mergePatch({ aac: { value: 1, mod: 2 } }, { "details.morale": 3, aac: { value: 9 } });
  assert.deepEqual(out, { aac: { value: 9, mod: 2 }, details: { morale: 3 } });
});

t("mergePatch: {$add} leaves adjust instead of replacing (modifier templates)", () => {
  const out = mergePatch(
    { scores: { str: { value: 13 } }, hp: { value: 20 } },
    { "scores.str.value": { $add: -1 }, hp: { value: { $add: 5 } }, "scores.con.value": { $add: -2 } }
  );
  assert.equal(out.scores.str.value, 12, "dotted relative");
  assert.equal(out.hp.value, 25, "nested relative");
  assert.equal(out.scores.con.value, -2, "missing base counts from 0");
  // A literal object that is NOT an $add leaf still replaces.
  const rep = mergePatch({ x: { $add: 1, note: "n" } }, { x: { $add: 2, note: "m" } });
  assert.deepEqual(rep.x, { $add: 2, note: "m" }, "only exact {$add:number} leaves are relative");
});

t("base foundation applies first; option tint rides out", () => {
  const sys = {
    base: { merge: { details: { alignment: "Chaotic" }, aac: { value: 1 } }, flags: { "acks-extras": { extras: { types: ["monstrosity"] } } } },
    axes: [{
      key: "age", label: "Age", roll: "", derive: { from: "", max: null },
      options: [{ key: "adult", label: "Adult", merge: { aac: { value: 7 } }, items: [], tint: "" }],
    }, {
      key: "type", label: "Type", roll: "", derive: { from: "", max: null },
      options: [{ key: "red", label: "Red", merge: {}, items: [], tint: "#b22222" }],
    }],
  };
  const r = resolveActor(sys, { age: "adult", type: "red" }, { templateName: "Dragon" });
  assert.equal(r.system.details.alignment, "Chaotic", "base merge present");
  assert.equal(r.system.aac.value, 7, "axis overrides base");
  assert.deepEqual(r.flags["acks-extras"].extras.types, ["monstrosity"], "base flags ride");
  assert.equal(r.tint, "#b22222");
});

t("multi axes: opt-in pins only, options stack in list order", () => {
  const sys = {
    axes: [{
      key: "addons", label: "Add-ons", roll: "", multi: true,
      derive: { from: "", max: null },
      options: [
        { key: "a", label: "A", merge: { x: 1, order: "a" }, items: [{ name: "A" }] },
        { key: "b", label: "B", merge: { y: 2, order: "b" }, items: [{ name: "B" }] },
      ],
    }],
  };
  const rng = seededRng(5);
  // Unpinned multi axes contribute nothing — never rolled.
  assert.deepEqual(chooseAxes(sys, { rng }).choices, {});
  const both = chooseAxes(sys, { pinned: { addons: ["b", "a", "ghost"] }, rng });
  assert.deepEqual(both.choices, { addons: ["b", "a"] }, "validated against options");
  const r = resolveActor(sys, both.choices, { templateName: "T" });
  assert.equal(r.system.x, 1);
  assert.equal(r.system.y, 2);
  assert.equal(r.system.order, "b", "applied in option-list order, later wins");
  assert.deepEqual(r.items.map((i) => i.name), ["A", "B"]);
});

t("resolveActor carries preset flags and token fragments", () => {
  const fam = {
    output: { nameFormat: "{variant}" },
    axes: [{
      key: "variant", label: "Variant", roll: "",
      derive: { from: "", max: null },
      options: [{
        key: "lion", label: "Lion", nameLabel: "Cat, Lion",
        merge: { aac: { value: 4 } }, items: [],
        flags: { "acks-extras": { extras: { classification: "Animal" } }, "some-other-module": { cookbook: { id: "mm.catLion" } } },
        token: { width: 2, height: 1 },
      }],
    }],
  };
  const r = resolveActor(fam, { variant: "lion" }, { templateName: "Cat" });
  assert.equal(r.name, "Cat, Lion");
  assert.equal(r.flags["acks-extras"].extras.classification, "Animal");
  assert.equal(r.flags["some-other-module"].cookbook.id, "mm.catLion");
  assert.deepEqual(r.token, { width: 2, height: 1 });
});

t("resolveActor merges axis rows then N-D cells, composes the name", () => {
  const r = resolveActor(TEMPLATE_SYS, { tier: "major", element: "fire" }, { templateName: "Elemental" });
  assert.equal(r.name, "Major Fire Elemental");
  assert.equal(r.system.aac.value, 9);
  assert.equal(r.system.attacks, "special", "2-axis cell applied after axis rows");
  assert.equal(r.items.length, 1);
  assert.equal(r.art, "fire.webp", "per-option art rides along");
  // The petty row's dotted merge lands as nested structure.
  const p = resolveActor(TEMPLATE_SYS, { tier: "petty", element: "water" }, { templateName: "Elemental" });
  assert.equal(p.system.details.xp, 135);
  assert.equal(p.name, "Petty Water Elemental");
  assert.deepEqual(p.htmlParts, ["<p>petty</p>"]);
  // {base} in a nameFormat resolves to the dropped actor's name.
  const mod = { output: { nameFormat: "{base}, Vampire Thrall" }, axes: [] };
  assert.equal(resolveActor(mod, {}, { baseName: "Bob the Fighter" }).name, "Bob the Fighter, Vampire Thrall");
});

/* -------------------------------------------- */
/*  storage-logic: transfers between actors      */
/* -------------------------------------------- */

// The system stores a plain whole number on every Physical Item, a weapon and armour included, and on coin.
const gold = (id, qty, bank = 0) => ({ _id: id, name: "Gold", type: "money", system: { coppervalue: 100, quantity: qty, quantitybank: bank, totalvalue: 999 } });
const silver = (id, qty) => ({ _id: id, name: "Silver", type: "money", system: { coppervalue: 10, quantity: qty, quantitybank: 0 } });
const gear = (id, name, qty) => ({ _id: id, name, type: "item", system: { cost: 1, weight6: 1, quantity: qty } });
const sword = (id) => ({ _id: id, name: "Sword", type: "weapon", system: { cost: 10, weight6: 6, equipped: true } });
// An item copy saved in a module flag before the system flattened its count, which still carries `{value, max}`.
// quantity-shape-ok: the fixture exists to hold the retired shape the seam still answers
const savedGear = (id, name, qty) => ({ _id: id, name, type: "item", system: { cost: 1, weight6: 1, quantity: { value: qty, max: 0 } } });
const swordN = (id, qty) => ({ _id: id, name: "Sword", type: "weapon", system: { cost: 10, weight6: 6, equipped: true, quantity: qty } });
const mailN = (id, qty) => ({ _id: id, name: "Mail", type: "armor", system: { cost: 7, weight6: 10, equipped: false, quantity: qty } });
const inside = (item, containerId) => ({ ...item, flags: { "acks-extras": { containedIn: containerId } } });
const ids = () => {
  let i = 0;
  return () => `new${++i}`;
};

t("quantityOf reads the shape, not the type name", () => {
  assert.deepEqual(quantityOf(gold("g", 5)), { value: 5, path: "system.quantity" });
  assert.deepEqual(quantityOf(gear("i", "Torch", 3)), { value: 3, path: "system.quantity" });
  assert.equal(quantityOf(sword("w")), null); // carries no quantity at all
});

t("quantityOf reads a plain number on every Physical Item, and the old object shape a saved copy keeps", () => {
  assert.deepEqual(quantityOf(gear("i", "Torch", 3)), { value: 3, path: "system.quantity" });
  assert.deepEqual(quantityOf(swordN("w", 1)), { value: 1, path: "system.quantity" });
  assert.deepEqual(quantityOf(swordN("w", 3)), { value: 3, path: "system.quantity" });
  assert.deepEqual(quantityOf(mailN("m", 2)), { value: 2, path: "system.quantity" });
  // quantity-shape-ok: the assertion pins the path the seam answers for a saved item copy
  assert.deepEqual(quantityOf(savedGear("old", "Torch", 3)), { value: 3, path: "system.quantity.value" }, "the object branch stays for a copy saved before the flattening");
});

// A weapon or armour at rest: a quantity, not equipped, no flags.
const swordR = (id, qty, extra = {}) => ({ _id: id, name: "Sword", type: "weapon", system: { cost: 10, weight6: 6, equipped: false, quantity: qty }, ...extra });
const mailR = (id, qty, extra = {}) => ({ _id: id, name: "Mail", type: "armor", system: { cost: 7, weight6: 10, equipped: false, quantity: qty }, ...extra });
const withFlags = (item, flags) => ({ ...item, flags: { "acks-extras": { ...(item.flags?.["acks-extras"] ?? {}), ...flags } } });

t("isStackable: any row carrying a quantity stacks, a weapon and armour included, unless it carries effects of its own", () => {
  assert.equal(isStackable(gear("i", "Torch", 3)), true);
  assert.equal(isStackable(savedGear("old", "Torch", 3)), true, "an old-shape copy of gear still stacks");
  assert.equal(isStackable(gold("g", 5)), true);
  assert.equal(isStackable(swordN("w", 1)), true);
  assert.equal(isStackable(swordN("w", 3)), true);
  assert.equal(isStackable(mailN("m", 2)), true);
  assert.equal(isStackable(sword("w")), false, "a weapon carrying no quantity does not");
  assert.equal(isStackable({ type: "spell", system: {} }), false, "nor anything with no quantity");
  assert.equal(isStackable(null), false);
  assert.equal(isStackable({ ...swordN("w", 3), effects: [{ _id: "e" }] }), false, "a row with an effect of its own stays whole: it would apply once per document");
  assert.equal(isStackable({ ...swordN("w", 3), effects: [] }), true, "an empty list of effects is none");
  assert.equal(isStackable({ ...swordN("w", 3), effects: { size: 1 } }), false, "a document's effects collection has a size and no length");
  assert.equal(isStackable({ ...swordN("w", 3), effects: { size: 0 } }), true);
});

// The ways a row can be marked, applied to a base row of 3. A gear row has no `equipped` field, so it
// has no equipped cell: a row carrying the field is a weapon or armour by that very probe.
const MARKS = {
  none: (row) => row,
  equipped: (row) => ({ ...row, system: { ...row.system, equipped: true } }),
  wornAt: (row) => withFlags(row, { gear: { wornAt: "belt" } }),
  thrown: (row) => withFlags(row, { thrownAway: true }),
  effects: (row) => ({ ...row, effects: [{ _id: "e" }] }),
  container: (row) => withFlags(row, { container: { capacity: 1 } }),
};
const BASES = { gear: gear("g", "Torch", 3), weapon: swordR("w", 3), armour: mailR("m", 3) };
// The answer before a resting weapon stack was offered the controls: nothing core can equip was offered one.
const offersCountBefore = (plain) => {
  if (!isStackable(plain)) return false;
  return !(plain?.system && "equipped" in plain.system);
};

t("offersCount truth table: a stackable row is offered the count, and one core can equip only while it rests", () => {
  const expected = {
    gear: { none: true, wornAt: true, thrown: true, effects: false, container: true },
    weapon: { none: true, equipped: false, wornAt: false, thrown: false, effects: false, container: true },
    armour: { none: true, equipped: false, wornAt: false, thrown: false, effects: false, container: true },
  };
  for (const [kind, cells] of Object.entries(expected)) {
    for (const [mark, answer] of Object.entries(cells)) {
      assert.equal(offersCount(MARKS[mark](BASES[kind])), answer, `${kind} / ${mark}`);
    }
  }
});

t("offersCount: gear answers exactly as it did before, in every cell, a gear stack worn at a place included", () => {
  for (const [mark, mutate] of Object.entries(MARKS)) {
    if (mark === "equipped") continue;
    const row = mutate(BASES.gear);
    assert.equal(offersCount(row), offersCountBefore(row), `gear / ${mark}`);
  }
  assert.equal(offersCount(withFlags(gear("g", "Torch", 3), { gear: { wornAt: "belt" } })), true, "a worn gear stack is still offered the count");
  for (const row of [gold("g", 5), savedGear("old", "Torch", 3), gear("i", "Torch", 1), gear("none", "Torch", 0)]) {
    assert.equal(offersCount(row), offersCountBefore(row), `${row.name} (${JSON.stringify(row.system.quantity)})`);
  }
});

t("offersCount: a resting weapon or armour stack is offered the count, one in use is not, a container at rest is not in use", () => {
  assert.equal(offersCount(swordR("w", 3)), true, "three resting swords");
  assert.equal(offersCount(mailR("m", 2)), true, "two resting suits of mail");
  assert.equal(offersCount(swordN("w", 1)), false, "one drawn sword");
  assert.equal(offersCount(mailN("m", 2)), true, "mailN is a resting row (equipped: false)");
  assert.equal(offersCount(withFlags(swordR("w", 3), { container: { capacity: 1 } })), true, "a container weapon at rest");
  assert.equal(offersCount(withFlags(swordR("w", 3), { thrownAway: false })), true, "a cleared throw is a resting row");
  assert.equal(offersCount(withFlags(swordR("w", 3), { gear: { wornAt: "" } })), true, "an empty wornAt is a resting row");
  assert.equal(offersCount(sword("w")), false, "a row carrying no quantity is offered none");
  assert.equal(offersCount(null), false);
  assert.equal(offersCount({ ...swordR("w", 3), effects: { size: 1 } }), false, "a row with effects of its own moves whole");
});

t("isInUse: equipped, worn at a place or thrown away; a container, a resting row and null are not", () => {
  assert.equal(isInUse(swordN("w", 1)), true, "equipped");
  assert.equal(isInUse(withFlags(swordR("w", 1), { gear: { wornAt: "belt" } })), true, "worn at a place");
  assert.equal(isInUse(withFlags(swordR("w", 1), { thrownAway: true })), true, "thrown away");
  assert.equal(isInUse(withFlags(gear("g", "Torch", 1), { gear: { wornAt: "belt" } })), true, "gear worn at a place");
  assert.equal(isInUse(swordR("w", 1)), false, "at rest");
  assert.equal(isInUse(withFlags(swordR("w", 1), { container: { capacity: 1 } })), false, "a container is not in use");
  assert.equal(isInUse(withFlags(swordR("w", 1), { thrownAway: false, gear: { wornAt: "" } })), false, "cleared marks");
  assert.equal(isInUse(null), false);
  assert.equal(isInUse({}), false);
  assert.equal(isInUse(sword("w")), true, "a drawn row is in use whether or not it carries a quantity");
});

t("stackSignature: null exactly where the row is unstackable, a container or in use, as before isInUse was shared", () => {
  const before = (plain) => !isStackable(plain) || !!plain.flags?.["acks-extras"]?.container || !!(plain.system?.equipped || plain.flags?.["acks-extras"]?.gear?.wornAt || plain.flags?.["acks-extras"]?.thrownAway);
  for (const [kind, base] of Object.entries(BASES)) {
    for (const [mark, mutate] of Object.entries(MARKS)) {
      const row = mutate(base);
      assert.equal(stackSignature(row) === null, before(row), `${kind} / ${mark}`);
    }
  }
});

t("splitSpec: a weapon or armour counts off like any stack; a row carrying no quantity moves whole", () => {
  assert.deepEqual(splitSpec(swordN("w", 3), 1), { move: 1, remain: 2, whole: false, path: "system.quantity" });
  assert.deepEqual(splitSpec(swordN("w", 3)), { move: 3, remain: 0, whole: true, path: "system.quantity" });
  assert.deepEqual(splitSpec(mailN("m", 2), 5), { move: 2, remain: 0, whole: true, path: "system.quantity" }, "clamped, not refused");
  assert.deepEqual(splitSpec(sword("w"), 2), { move: 1, remain: 0, whole: true, path: null });
  assert.deepEqual(splitSpec({ ...swordN("w", 3), effects: [{ _id: "e" }] }, 1), { move: 1, remain: 0, whole: true, path: null }, "a row with effects of its own moves whole");
  assert.deepEqual(splitSpec(gear("i", "Torch", 10), 4), { move: 4, remain: 6, whole: false, path: "system.quantity" });
  assert.deepEqual(splitSpec(swordR("w", 3), 1), { move: 1, remain: 2, whole: false, path: "system.quantity" }, "part of a resting stack of three: one moves, two stay");
  assert.deepEqual(splitSpec(mailR("m", 3), 2), { move: 2, remain: 1, whole: false, path: "system.quantity" });
});

t("stackSignature: identical resting swords share a signature whatever their count; a different one does not", () => {
  assert.equal(stackSignature(swordR("a", 1)), stackSignature(swordR("b", 3)));
  assert.notEqual(stackSignature(swordR("a", 1)), null);
  assert.equal(stackSignature(mailR("a", 1)), stackSignature(mailR("b", 2)));
  assert.notEqual(stackSignature(swordR("a", 1)), stackSignature({ ...swordR("b", 1), name: "Long sword" }));
  assert.equal(stackSignature(sword("a")), null, "a weapon carrying no quantity has none");
  assert.equal(stackSignature({ ...swordR("a", 2), effects: [{ _id: "e" }] }), null, "nor a row with effects of its own");
  assert.equal(stackSignature({ ...swordR("a", 2), effects: { size: 1 } }), null, "read by size on a document");
  assert.equal(stackSignature(gear("a", "Torch", 2)), stackSignature(gear("b", "Torch", 9)), "gear differs by its count only");
});

t("stackSignature: a row in use is null and equals nothing, so nothing folds into a drawn row", () => {
  assert.equal(stackSignature(swordN("a", 1)), null, "equipped");
  assert.equal(stackSignature(withFlags(swordR("a", 1), { gear: { wornAt: "belt" } })), null, "worn at a slot");
  assert.equal(stackSignature(withFlags(swordR("a", 1), { thrownAway: true })), null, "thrown away");
  assert.equal(stackSignature(withFlags(swordR("a", 1), { thrownAway: false })), stackSignature(swordR("b", 1)), "a cleared throw is a resting row");
  const drawn = swordN("drawn", 1);
  const { creates, targetUpdates } = planStackMerge([swordR("n", 2)], [drawn]);
  assert.equal(creates.length, 1, "a resting sword never joins the one in hand");
  assert.deepEqual(targetUpdates, []);
  // Null never equals null: two rows in use are not one thing.
  const two = planStackMerge([swordN("n1", 1), swordN("n2", 1)], [swordN("d", 1)]);
  assert.equal(two.creates.length, 2);
  assert.deepEqual(two.targetUpdates, []);
});

t("stackSignature: the wear leftovers of a resting row and its provenance are not identity; every other mark is", () => {
  const plain = stackSignature(swordR("a", 1));
  for (const left of [{ hand: "main" }, { grip: "2h" }, { strap: "back" }, { splitFrom: "x" }, { unpackedFrom: "b" }, { gear: { wornAt: "" } }]) {
    assert.equal(stackSignature(withFlags(swordR("a", 1), left)), plain, `${Object.keys(left)[0]} is a leftover or provenance`);
  }
  assert.equal(stackSignature(withFlags(swordR("a", 1), { gear: { wornAt: "", slots: ["belt"] } })), stackSignature(withFlags(swordR("b", 3), { gear: { slots: ["belt"], wornAt: "" } })), "a declared slot is compared, wornAt is not");
  assert.notEqual(stackSignature(withFlags(swordR("a", 1), { gear: { slots: ["belt"] } })), plain, "a declaration is a difference");
  for (const mark of [
    { markets: { magic: true } },
    { markets: { identified: "full" } },
    { markets: { cursed: true } },
    { disguise: { apparent: "x" } },
    { named: { givenName: "x" } },
    { silvered: true },
    { pristine: { cost: 1 } },
    { itemLossAc: 1 },
    { destroyed: true },
    { containedIn: "pack" },
  ]) {
    assert.notEqual(stackSignature(withFlags(swordR("a", 1), mark)), plain, `${Object.keys(mark)[0]} keeps its own row`);
  }
  assert.equal(stackSignature(withFlags(swordR("a", 1), { container: { capacity: 1 } })), null, "a container keeps its own row");
});

t("planStackMerge: swords fold into a resting row of the same sword and keep a row of their own when they differ", () => {
  const { creates, targetUpdates } = planStackMerge([swordR("n1", 1), swordR("n2", 3), mailR("n3", 1)], [swordR("held", 1), mailR("hm", 1)]);
  assert.deepEqual(creates, [], "all three fold");
  assert.deepEqual(targetUpdates, [{ _id: "held", "system.quantity": 5 }, { _id: "hm", "system.quantity": 2 }]);
  const other = planStackMerge([withFlags(swordR("n1", 1), { markets: { magic: true } })], [swordR("held", 4)]);
  assert.equal(other.creates.length, 1, "a magic sword is not the plain stack");
  assert.deepEqual(other.targetUpdates, []);
  const apart = planStackMerge([swordR("n1", 1)], [inside(swordR("held", 2), "pack")]);
  assert.equal(apart.creates.length, 1, "one in another container is another row");
});

t("planStackMerge: a row some document is stored inside keeps its own row", () => {
  const sheath = { _id: "v", name: "Silvered", type: "acks-extras.variation", system: {}, flags: { "acks-extras": { containedIn: "held" } } };
  const { creates, targetUpdates } = planStackMerge([swordR("n1", 1)], [swordR("held", 2), sheath]);
  assert.equal(creates.length, 1, "the row holding the variation takes nothing");
  assert.deepEqual(targetUpdates, []);
  const onto = planStackMerge([swordR("n1", 1)], [swordR("held", 2), swordR("other", 3), { ...sheath, flags: { "acks-extras": { containedIn: "held" } } }]);
  assert.deepEqual(onto.targetUpdates, [{ _id: "other", "system.quantity": 4 }], "the arrival joins the row nothing points at");
});

t("buildTransferPayload: a weapon with a quantity of 3 counts off like any stack", () => {
  const { creates, sourceUpdates, sourceDeletes } = buildTransferPayload([swordR("w", 3)], [{ id: "w", quantity: 1 }], { newId: ids() });
  assert.equal(creates.length, 1);
  assert.equal(creates[0].system.quantity, 1, "one arrives");
  assert.deepEqual(sourceUpdates, [{ _id: "w", "system.quantity": 2 }], "two stay");
  assert.deepEqual(sourceDeletes, []);
  const whole = buildTransferPayload([swordR("w", 3)], [{ id: "w" }], { newId: ids() });
  assert.equal(whole.creates[0].system.quantity, 3);
  assert.deepEqual(whole.sourceDeletes, ["w"]);
});

t("buildTransferPayload: a row holding a variation moves whole whatever count was asked", () => {
  const variation = { _id: "v", name: "Silvered", type: "acks-extras.variation", system: {}, flags: { "acks-extras": { containedIn: "w" } } };
  const p = buildTransferPayload([swordR("w", 3), variation], [{ id: "w", quantity: 1 }], { newId: ids() });
  assert.equal(p.creates.find((c) => c.type === "weapon").system.quantity, 3, "the whole row, not one");
  assert.deepEqual(p.sourceDeletes.sort(), ["v", "w"], "and the variation inside it with it");
  assert.deepEqual(p.sourceUpdates, []);
});

t("item model: a weapon with a quantity of 1 or 3 and armour weigh by their count, and the system counts the same", () => {
  assert.equal(weight6Of(swordN("w", 1)), 6);
  assert.equal(weight6Of(swordN("w", 3)), 18);
  assert.equal(weight6Of(mailN("m", 2)), 20);
  assert.equal(weight6Of(savedGear("old", "Torch", 4)), 4, "an old-shape copy weighs by its count");
  assert.equal(weight6Of(sword("w")), 6, "no quantity weighs what is stated");
  assert.equal(coreWeight6Of(swordN("w", 3)), 18);
  assert.equal(coreWeight6Of(mailN("m", 2)), 20);
  assert.equal(coreWeight6Of(gear("i", "Torch", 4)), 4);
  assert.equal(coreWeight6Of({ ...gear("c", "Robes", 4), system: { ...gear("c", "Robes", 4).system, subtype: "clothing" } }), 0, "the system counts no clothing");
  assert.equal(coreWeight6Of(gold("g", 80)), 0, "nor coin");
  assert.equal(stackCountOf(swordN("w", 3)), 3);
  assert.equal(stackCountOf(sword("w")), null);
  assert.equal(hasStock(swordN("w", 1)), true);
  assert.equal(hasStock(swordN("w", 0)), false, "a quantity of none is not carried");
  assert.equal(hasStock(sword("w")), true);
});

t("splitSpec: clamps, defaults to everything, flags whole moves", () => {
  assert.deepEqual(splitSpec(gear("i", "Torch", 10), 4), { move: 4, remain: 6, whole: false, path: "system.quantity" });
  assert.equal(splitSpec(gear("i", "Torch", 10), 99).move, 10); // clamped, not refused
  assert.equal(splitSpec(gear("i", "Torch", 10)).whole, true); // null = all of it
  assert.deepEqual(splitSpec(sword("w"), 3), { move: 1, remain: 0, whole: true, path: null });
  assert.equal(splitSpec(gold("g", 0)).move, 0); // empty stack moves nothing
});

t("expandContainerClosure: contents follow, transitively, cycles terminate", () => {
  const items = [gear("pack", "Backpack", 1), inside(gear("box", "Box", 1), "pack"), inside(gear("gem", "Gem", 1), "box"), gear("loose", "Rope", 1)];
  assert.deepEqual([...expandContainerClosure(items, ["pack"])].sort(), ["box", "gem", "pack"]);
  assert.deepEqual([...expandContainerClosure(items, ["loose"])], ["loose"]);
  const cycle = [inside(gear("a", "A", 1), "b"), inside(gear("b", "B", 1), "a")];
  assert.deepEqual([...expandContainerClosure(cycle, ["a"])].sort(), ["a", "b"]);
});

t("buildTransferPayload: whole move deletes the source, split updates it", () => {
  const items = [gear("torch", "Torch", 10), sword("sw")];
  const p = buildTransferPayload(items, [{ id: "torch", quantity: 4 }, { id: "sw" }], { newId: ids() });
  assert.equal(p.creates.length, 2);
  assert.deepEqual(p.sourceUpdates, [{ _id: "torch", "system.quantity": 6 }]);
  assert.deepEqual(p.sourceDeletes, ["sw"]);
  assert.equal(p.creates.find((c) => c.name === "Torch").system.quantity, 4);
});

t("buildTransferPayload: arrivals are normalised (unequipped, bank zeroed)", () => {
  const p = buildTransferPayload([sword("sw"), gold("g", 5, 120)], [{ id: "sw" }, { id: "g" }], { newId: ids() });
  assert.equal(p.creates.find((c) => c.type === "weapon").system.equipped, false);
  const coin = p.creates.find((c) => c.type === "money");
  assert.equal(coin.system.quantitybank, 0); // the retired bank field never travels
  assert.equal(coin.system.totalvalue, 0); // recomputed by the sheet, never carried
});

t("buildTransferPayload: a coin row moved whole is emptied, not deleted, while a banked balance is still on it", () => {
  const items = [gold("g", 5, 120), gold("h", 5)];
  const p = buildTransferPayload(items, [{ id: "g" }, { id: "h" }], { newId: ids() });
  assert.deepEqual(p.creates.map((c) => c.system.quantity), [5, 5], "what is carried moves either way");
  assert.deepEqual(p.sourceUpdates, [{ _id: "g", "system.quantity": 0 }]);
  assert.deepEqual(p.sourceDeletes, ["h"]);
  // The tidy-up that follows a transfer agrees: the row stays for the sweep to find.
  assert.deepEqual(emptyMoneyDeletes(p.sourceUpdates, items, p.sourceDeletes), { sourceUpdates: [{ _id: "g", "system.quantity": 0 }], sourceDeletes: ["h"] });
});

t("buildTransferPayload: containedIn is remapped when the container comes too, stripped when it does not", () => {
  const items = [gear("pack", "Backpack", 1), inside(gear("gem", "Gem", 1), "pack")];
  const together = buildTransferPayload(items, [{ id: "pack" }], { newId: ids() });
  const packId = together.idMap.get("pack");
  assert.equal(together.creates.find((c) => c.name === "Gem").flags["acks-extras"].containedIn, packId);
  const alone = buildTransferPayload(items, [{ id: "gem" }], { newId: ids() });
  assert.equal(alone.creates[0].flags["acks-extras"].containedIn, undefined); // would dangle
});

t("buildTransferPayload: attribution is stamped, preserved, or stripped", () => {
  const stashed = buildTransferPayload([sword("sw")], [{ id: "sw" }], { stampOwner: true, ownerUuid: "Actor.hero", ownerName: "Hero", newId: ids() });
  assert.deepEqual(stashed.creates[0].flags["acks-extras"].storage, { ownerUuid: "Actor.hero", ownerName: "Hero" });

  const owned = { ...sword("sw"), flags: { "acks-extras": { storage: { ownerUuid: "Actor.hero", ownerName: "Hero" } } } };
  const consolidated = buildTransferPayload([owned], [{ id: "sw" }], { stampOwner: true, preserveOwner: true, ownerUuid: null, ownerName: "", newId: ids() });
  assert.equal(consolidated.creates[0].flags["acks-extras"].storage.ownerUuid, "Actor.hero"); // merging vaults must not launder ownership

  const back = buildTransferPayload([owned], [{ id: "sw" }], { stampOwner: false, newId: ids() });
  assert.equal(back.creates[0].flags["acks-extras"].storage, undefined); // you own what you carry
});

t("buildTransferPayload: unknown ids and zero requests move nothing", () => {
  assert.equal(buildTransferPayload([sword("sw")], [{ id: "nope" }], { newId: ids() }).creates.length, 0);
  assert.equal(buildTransferPayload([gear("t", "Torch", 5)], [{ id: "t", quantity: 0 }], { newId: ids() }).creates.length, 0);
});

t("planStackMerge: folds into an existing row rather than adding a second Gold", () => {
  const { creates, targetUpdates } = planStackMerge([gold("new", 20)], [gold("have", 50)]);
  assert.equal(creates.length, 0);
  assert.deepEqual(targetUpdates, [{ _id: "have", "system.quantity": 70 }]);
});

t("planStackMerge: coin merges by its kind — name and rate — and by nothing else", () => {
  const have = [gold("have", 50)];
  const grown = [{ _id: "have", "system.quantity": 55 }];
  const reskinned = { ...gold("new", 5), img: "other.webp", flags: { "acks-extras": { gear: { perStone: 12 } } } };
  reskinned.system.description = "<p>struck elsewhere</p>";
  assert.deepEqual(planStackMerge([reskinned], have).targetUpdates, grown, "art, text and a stated weight are not identity");
  assert.deepEqual(planStackMerge([{ ...gold("new", 5), name: "  GOLD " }], have).targetUpdates, grown, "nor is case, or the space around a name");
  assert.deepEqual(planStackMerge([inside(gold("new", 5), "pack")], have).targetUpdates, grown, "nor is where the arriving coin was kept");
  assert.equal(planStackMerge([{ ...gold("new", 5), name: "Gold, debased" }], have).creates.length, 1, "another name is another coin");
  const light = gold("new", 5);
  light.system.coppervalue = 90;
  assert.equal(planStackMerge([light], have).creates.length, 1, "another rate is another coin");
  assert.deepEqual(planStackMerge([gold("new", 5, 300)], have).targetUpdates, grown, "a banked balance on the arriving row adds nothing");
});

t("planStackMerge: ordinary stackables merge too — split a stack, put it back, get one row", () => {
  const { creates, targetUpdates } = planStackMerge([gear("moved", "Torch", 4)], [gear("kept", "Torch", 6)]);
  assert.equal(creates.length, 0);
  assert.deepEqual(targetUpdates, [{ _id: "kept", "system.quantity": 10 }]);
});

t("planStackMerge: only things that are genuinely the same merge", () => {
  // Different name, different art, different system data, or living inside a
  // container — each keeps its own row. Over-merging destroys data silently.
  const kept = [gear("kept", "Torch", 6)];
  const differs = (make) => planStackMerge([make], kept).creates.length;
  assert.equal(differs(gear("m", "Lantern", 4)), 1, "different name");
  assert.equal(differs({ ...gear("m", "Torch", 4), img: "other.webp" }), 1, "different art");
  assert.equal(differs({ ...gear("m", "Torch", 4), system: { cost: 99, weight6: 1, quantity: 4 } }), 1, "different cost");
  assert.equal(differs(inside(gear("m", "Torch", 4), "pack")), 1, "inside a container");
  assert.equal(differs({ ...gear("m", "Torch", 4), effects: [{ name: "Blessed" }] }), 1, "carries its own effects");
  assert.equal(differs(sword("s")), 1, "unstackable never merges");
  assert.equal(differs(gear("m", "Torch", 4)), 0, "identical apart from quantity");
});

t("planStackMerge: a transferred item merges with one that never travelled", () => {
  // The regression this guards: an arrival has had keys DELETED from its flags
  // (attribution, a container pointer that would dangle), leaving an empty
  // scope where a plain row has none. Same item — it must still merge.
  const arrival = { ...gear("moved", "Torch", 4), flags: { "acks-extras": {}, "acks-extras": {} } };
  const { creates, targetUpdates } = planStackMerge([arrival], [gear("kept", "Torch", 6)]);
  assert.equal(creates.length, 0);
  assert.deepEqual(targetUpdates, [{ _id: "kept", "system.quantity": 10 }]);
});

t("planStackMerge: at a provider the key carries the owner, so two people's gold stays two rows", () => {
  const stamp = (m, uuid) => ({ ...m, flags: { "acks-extras": { storage: { ownerUuid: uuid, ownerName: uuid } } } });
  const target = [stamp(gold("theirs", 10), "Actor.ally")];
  const byOwner = planStackMerge([stamp(gold("mine", 5), "Actor.hero")], target, { byOwner: true });
  assert.equal(byOwner.creates.length, 1); // a new row for the hero
  assert.equal(byOwner.targetUpdates.length, 0);
  const pooled = planStackMerge([stamp(gold("mine", 5), "Actor.ally")], target, { byOwner: true });
  assert.deepEqual(pooled.targetUpdates, [{ _id: "theirs", "system.quantity": 15 }]);
});

t("planStackMerge: two arriving stacks of one denomination land as one row", () => {
  const { creates } = planStackMerge([gold("a", 5), gold("b", 7), silver("c", 3)], []);
  assert.equal(creates.length, 2);
  assert.equal(creates.find((c) => c.name === "Gold").system.quantity, 12);
});

t("planStackMerge: arriving coin lands in the container it is sent to, and stays in one that travels with it", () => {
  const box = (id) => ({ _id: id, name: "Backpack", type: "item", system: { cost: 2, weight6: 6 }, flags: { "acks-extras": { container: {} } } });
  const held = [gold("loose", 10), box("pack"), inside(silver("packed", 4), "pack")];
  const sent = planStackMerge([gold("a", 5), silver("b", 6)], held, { coinInto: "pack" });
  assert.deepEqual(sent.targetUpdates, [{ _id: "packed", "system.quantity": 10 }], "the row of its kind there takes it");
  assert.deepEqual(sent.creates.map((c) => [c.name, c.flags["acks-extras"].containedIn]), [["Gold", "pack"]], "a kind with no row there is given one inside it");
  assert.deepEqual(planStackMerge([gold("a", 5)], held, { coinInto: "gone" }).targetUpdates, [{ _id: "loose", "system.quantity": 15 }],
    "a container that is not among the target's items is no destination");
  const travelling = planStackMerge([box("sack"), inside(gold("a", 5), "sack")], held, { coinInto: "pack" });
  assert.equal(travelling.creates.find((c) => c.type === "money").flags["acks-extras"].containedIn, "sack");
  assert.equal(travelling.targetUpdates.length, 0);
  const torch = planStackMerge([gear("t", "Torch", 2)], held, { coinInto: "pack" });
  assert.equal(torch.creates[0].flags?.["acks-extras"]?.containedIn, undefined, "only coin is sent there");
  const stray = planStackMerge([gold("a", 5)], [inside(gold("stray", 8), "nowhere")]);
  assert.deepEqual(stray.targetUpdates, [{ _id: "stray", "system.quantity": 13 }], "a row pointing at a container that is not there is the loose pile");
});

t("planCoinFold: rows of one kind kept in one place become the first of them", () => {
  const stamp = (m, uuid) => ({ ...m, flags: { ...(m.flags ?? {}), "acks-extras": { ...(m.flags?.["acks-extras"] ?? {}), storage: { ownerUuid: uuid } } } });
  const box = { _id: "pack", name: "Backpack", type: "item", system: { cost: 2, weight6: 6 }, flags: { "acks-extras": { container: {} } } };
  const held = [gold("a", 3), gold("b", 4), box, inside(gold("c", 5), "pack"), inside(gold("d", 6), "pack"), silver("s", 2), stamp(gold("theirs", 9), "Actor.x"), sword("sw")];
  assert.deepEqual(planCoinFold(held), {
    updates: [{ _id: "a", "system.quantity": 7 }, { _id: "c", "system.quantity": 11 }],
    deletes: ["b", "d"],
    merged: 2,
  }, "loose with loose, packed with packed, and never across owners");
  assert.deepEqual(planCoinFold(held, (row) => row._id !== "b").deletes, ["d"], "only the rows the caller names are folded");
  const banked = planCoinFold([gold("a", 3), gold("b", 4, 50), gold("c", 0, 20)]);
  assert.deepEqual(banked, { updates: [{ _id: "a", "system.quantity": 7 }, { _id: "b", "system.quantity": 0 }], deletes: [], merged: 1 },
    "a folded row carrying a banked balance is emptied and kept, and one already empty is left alone");
  assert.deepEqual(planCoinFold([gold("a", 3), silver("s", 2)]), { updates: [], deletes: [], merged: 0 });
  assert.deepEqual(planCoinFold(null), { updates: [], deletes: [], merged: 0 });
});

t("isShutAway: a lock shuts what is inside the container, and inside anything in it", () => {
  const item = (id, record, parent = null) => ({ id, flags: { "acks-extras": { container: record, ...(parent ? { containedIn: parent } : {}) } } });
  const all = new Map([
    ["open", item("open", {})],
    ["locked", item("locked", { locked: true })],
    ["sprung", item("sprung", { locked: true, opened: true })],
    ["pouch", item("pouch", {}, "locked")],
    ["loopA", item("loopA", {}, "loopB")],
    ["loopB", item("loopB", {}, "loopA")],
  ]);
  assert.deepEqual(["open", "locked", "sprung"].map((id) => isLocked(all.get(id))), [false, true, false], "a lock that has been opened shuts nothing");
  assert.deepEqual(["open", "locked", "sprung", "pouch", "loopA"].map((id) => isShutAway(all.get(id), all)), [false, true, false, true, false],
    "and a pointer loop in the data ends");
  assert.equal(isShutAway(null, all), false);
});

t("emptyMoneyDeletes: a coin row emptied by the move is deleted, unless coin remains in the bank", () => {
  const items = [gold("g", 50), gold("b", 50, 20)];
  const emptied = emptyMoneyDeletes([{ _id: "g", "system.quantity": 0 }], items);
  assert.deepEqual(emptied, { sourceUpdates: [], sourceDeletes: ["g"] });
  const banked = emptyMoneyDeletes([{ _id: "b", "system.quantity": 0 }], items);
  assert.deepEqual(banked.sourceDeletes, []); // left for the vault sweep to find
});

t("coinTotalGC counts the way the system does (100cp = 1gp)", () => {
  assert.equal(coinTotalGC([gold("g", 12), silver("s", 30)]), 15);
  assert.equal(coinTotalGC([sword("w")]), 0);
});

/* -------------------------------------------- */
/*  bundles-logic: a bundle opened onto an actor */
/* -------------------------------------------- */

t("bundleRows reads core's item list and counts every row at least once", () => {
  const rows = bundleRows({ system: { itemList: [{ uuid: "Item.a", name: "Sword", type: "weapon", quantity: 3 }, { uuid: "Item.b", name: "Rope", type: "item", quantity: 0 }, null] } });
  assert.deepEqual(rows.map((r) => r.count), [3, 1, 1]);
  assert.deepEqual(rows[0], { uuid: "Item.a", name: "Sword", type: "weapon", count: 3 });
  assert.deepEqual(bundleRows({ system: {} }), [], "a bundle with no list lists nothing");
});

t("arrivalOf strips placement and keeps identity", () => {
  const worn = { ...sword("sw"), folder: "f", sort: 5, ownership: { default: 3 }, flags: { "acks-extras": { containedIn: "pack", storage: { ownerUuid: "Actor.x" }, cookbook: { id: "c1" } } } };
  const copy = arrivalOf(worn);
  for (const key of ["_id", "folder", "sort", "ownership"]) assert.equal(key in copy, false, `${key} is the source's, not the copy's`);
  assert.equal(copy.system.equipped, false, "a copy arrives unequipped");
  assert.deepEqual(copy.flags["acks-extras"], { cookbook: { id: "c1" } }, "the container pointer and attribution go; identity stays");
  assert.equal(worn.flags["acks-extras"].containedIn, "pack", "the source is not touched");
});

t("goodsForRow delivers the units core's bundle drop does: one row holding the count, whatever the item", () => {
  const swords = goodsForRow(swordN("sw", 1), 3);
  assert.equal(swords.length, 1, "three swords arrive as one row");
  assert.equal(swords[0].system.quantity, 3, "holding three, a plain number");
  assert.equal(goodsForRow(swordN("sw", 1), 1).length, 1);
  const fromThree = goodsForRow(swordN("sw", 3), 2);
  assert.deepEqual(fromThree.map((s) => s.system.quantity), [2], "the source's own quantity is not multiplied in");
  assert.deepEqual(goodsForRow(sword("sw"), 3).map((s) => s.system.quantity), [3], "a source carrying no quantity gets the count");
  assert.equal(goodsForRow({ ...swordR("sw", 1), effects: [] }, 2).length, 1, "a row whose effects list is empty is one row of the count");
  const mail = goodsForRow(mailN("m", 1), 2);
  assert.equal(mail.length, 1, "armour counts as a weapon does");
  assert.equal(mail[0].system.quantity, 2);
  assert.equal(mail[0].system.equipped, false, "and arrives unequipped");
  const arrows = goodsForRow(gear("ar", "Arrows", 20), 2);
  assert.equal(arrows.length, 1);
  assert.equal(arrows[0].system.quantity, 2, "gear holds the row's count, not the count times its own size");
  assert.equal(goodsForRow(gear("e", "Rope", 0), 2)[0].system.quantity, 2, "an old-shape source is written as a plain number");
  assert.equal(goodsForRow(gear("e", "Rope", 0), 2)[0].system.quantity, 2, "an empty source stack is replaced by the row's count");
  const spell = goodsForRow({ _id: "sp", name: "Light", type: "spell", system: {} }, 3);
  assert.equal(spell.length, 1, "what is not a Physical Item arrives once");
  assert.equal("quantity" in spell[0].system, false, "with no quantity");
  const coin = goodsForRow(gold("g", 7), 5);
  assert.equal(coin[0].system.quantity, 5, "coin counts coins, not stacks of the source's size");
  assert.equal(coin[0].system.quantitybank, 0);
});

t("seededId: a pure 16-letter-and-digit id of its seed, the one conditionEffectId pins", () => {
  assert.equal(seededId("charging"), "hkopszYi2vJpXKTu", "a known seed answers the id its effects are stored under");
  assert.equal(seededId("charging"), seededId("charging"), "the same seed twice");
  assert.notEqual(seededId("a|1|5|2"), seededId("a|2|5|2"), "a different seed, a different id");
  for (const seed of ["a", "a|1700000000000|5|2", "x".repeat(60)]) assert.match(seededId(seed), /^[a-zA-Z0-9]{16}$/, seed);
});

t("goodsForRow lands gear with Active Effects of its own as a row per unit, each its own object", () => {
  const source = { ...swordR("sw", 1), effects: [{ _id: "e", name: "Glow" }] };
  const rows = goodsForRow(source, 3);
  assert.equal(rows.length, 3, "three units arrive as three rows");
  assert.deepEqual(rows.map((r) => r.system.quantity), [1, 1, 1], "each holds one");
  assert.equal(new Set(rows).size, 3, "no object is pushed twice");
  assert.equal(new Set(rows.map((r) => r.effects)).size, 3, "each carries an effects array of its own");
  assert.equal(new Set(rows.map((r) => r.system)).size, 3, "and a system of its own");
  rows[0].system.quantity = 9;
  rows[0].effects[0].name = "Changed";
  assert.equal(rows[1].system.quantity, 1, "writing one row leaves the others alone");
  assert.equal(rows[1].effects[0].name, "Glow");
  assert.equal(source.system.quantity, 1, "the source is not touched");
  assert.equal(goodsForRow(source, 1).length, 1, "one unit is one row");
  assert.equal(goodsForRow(source, 0)[0].system.quantity, 1, "a count under one is one");
  const mail = goodsForRow({ ...mailN("m", 1), effects: [{ _id: "e" }] }, 2);
  assert.deepEqual(mail.map((r) => r.system.quantity), [1, 1], "armour with effects splits too");
  assert.deepEqual(goodsForDrop({ ...swordN("sw", 3), effects: [{ _id: "e" }] }).map((r) => r.system.quantity), [1, 1, 1], "a drop of a counted row with effects splits it");
  assert.deepEqual(goodsForRow({ ...gold("g", 7), effects: [{ _id: "e" }] }, 5).map((r) => r.system.quantity), [5], "coin stays one row");
});

t("a row per unit of gear with effects is never folded back together on delivery", () => {
  const goods = goodsForRow({ ...swordR("sw", 1), effects: [{ _id: "e" }] }, 3);
  const merged = planStackMerge(goods, []);
  assert.equal(merged.creates.length, 3, "planStackMerge creates each");
  assert.deepEqual(merged.creates.map((c) => c.system.quantity), [1, 1, 1]);
  const carried = planStackMerge(goods, [{ ...swordR("have", 1), effects: [{ _id: "e" }] }]);
  assert.equal(carried.creates.length, 3, "and folds none into an effects row already carried");
  assert.deepEqual(carried.targetUpdates, []);
  const plan = planEmbeddedUnpack("bundle1", goods, []);
  assert.equal(plan.creates.length, 3, "an embedded bundle's unpack creates each");
  assert.deepEqual(plan.creates.map((c) => c.system.quantity), [1, 1, 1]);
  assert.equal(plan.updates.length, 1, "and writes only its journal");
});

t("goodsForDrop delivers the stack that was dropped: an empty coin is one coin, a counted pile is the pile", () => {
  const shelf = goodsForDrop(gold("g", 0));
  assert.equal(shelf.length, 1);
  assert.equal(shelf[0].system.quantity, 1, "a coin kept on a shelf as a stack of none arrives as one");
  assert.equal("_id" in shelf[0], false, "arrival-shaped: the copy has no id of its own");
  assert.equal(goodsForDrop(gold("g", 250, 40))[0].system.quantity, 250, "a pile counted out beforehand arrives whole");
  assert.equal(goodsForDrop(gold("g", 250, 40))[0].system.quantitybank, 0, "and brings no banked balance with it");
  assert.equal(goodsForDrop(gear("ar", "Arrows", 20))[0].system.quantity, 20, "any other stack arrives as it stands");
  assert.equal(goodsForDrop(gear("ar", "Arrows", 20))[0].system.quantity, 20, "an old-shape stack arrives as a plain number");
  assert.equal(goodsForDrop(gear("e", "Rope", 0))[0].system.quantity, 1, "an empty stack counts as one");
  assert.equal(goodsForDrop(sword("sw")).length, 1);
  assert.equal(goodsForDrop(swordN("sw", 1))[0].system.quantity, 1);
  assert.deepEqual(goodsForDrop(swordN("sw", 3)).map((s) => s.system.quantity), [3], "a weapon dropped with a quantity arrives as one row holding it");
  assert.deepEqual(goodsForDrop(mailN("m", 2)).map((s) => s.system.quantity), [2], "and so does armour");
});

t("goodsForDrop feeds planStackMerge: a second coin off the shelf joins the first", () => {
  const first = planStackMerge(goodsForDrop(gold("shelf", 0)), []);
  assert.equal(first.creates.length, 1);
  const held = [{ ...first.creates[0], _id: "held" }];
  const second = planStackMerge(goodsForDrop(gold("shelf", 0)), held);
  assert.equal(second.creates.length, 0, "never a second row of the same coin");
  assert.deepEqual(second.targetUpdates, [{ _id: "held", "system.quantity": 2 }]);
});

t("goodsForRow feeds planStackMerge: a bundle's arrows join the stack already carried", () => {
  const { creates, targetUpdates } = planStackMerge(goodsForRow(gear("ar", "Arrows", 1), 20), [gear("have", "Arrows", 5)]);
  assert.equal(creates.length, 0);
  assert.deepEqual(targetUpdates, [{ _id: "have", "system.quantity": 25 }]);
});

t("goodsForRow feeds planStackMerge: a bundle's swords join the sword at rest and never the one in hand", () => {
  const rest = planStackMerge([...goodsForRow(swordR("sw", 1), 2), ...goodsForRow(swordR("sw", 1), 1)], [swordR("have", 1)]);
  assert.equal(rest.creates.length, 0, "all three fold into the sword carried");
  assert.deepEqual(rest.targetUpdates, [{ _id: "have", "system.quantity": 4 }]);
  const drawn = planStackMerge([...goodsForRow(swordR("sw", 1), 2), ...goodsForRow(swordR("sw", 1), 1)], [swordN("have", 1)]);
  assert.equal(drawn.creates.length, 1, "against the one in hand they make a row of their own");
  assert.equal(drawn.creates[0].system.quantity, 3, "the arrivals of one batch join each other");
  assert.deepEqual(drawn.targetUpdates, []);
});

t("groupByOwner buckets stored goods, unattributed included", () => {
  const stamp = (m, uuid, name) => ({ ...m, flags: { "acks-extras": { storage: { ownerUuid: uuid, ownerName: name } } } });
  const buckets = groupByOwner([stamp(gold("a", 1), "Actor.hero", "Hero"), stamp(sword("b"), "Actor.hero", "Hero"), silver("orphan", 1)]);
  assert.equal(buckets.get("Actor.hero").items.length, 2);
  assert.equal(buckets.get("Actor.hero").ownerName, "Hero");
  assert.equal(buckets.get("").items.length, 1); // never silently dropped
});

/* ------------------------------------------------------------------ */
/*  place-logic.mjs — nesting, occupancy and stacking                   */
/* ------------------------------------------------------------------ */

/* A realm > town > inn > cellar > chest chain, plus a sibling, as normalised
 * nodes. Deliberately built in a scrambled order: nothing here may depend on
 * the array being pre-sorted parent-first. */
const PLACES = [
  { uuid: "Actor.cellar", parentUuid: "Actor.inn", name: "Cellar", kind: "location", count: 1 },
  { uuid: "Actor.realm", parentUuid: null, name: "Realm", kind: "location", count: 1 },
  { uuid: "Item.chest", parentUuid: "Actor.cellar", name: "Chest", kind: "container", count: 1 },
  { uuid: "Actor.inn", parentUuid: "Actor.town", name: "Inn", kind: "location", count: 1 },
  { uuid: "Actor.town", parentUuid: "Actor.realm", name: "Town", kind: "location", count: 1 },
  { uuid: "Actor.bays", parentUuid: "Actor.town", name: "Bay", kind: "location", count: 8 },
];
const IDX = indexPlaces(PLACES);

t("placePath is the breadcrumb, root first, self last", () => {
  assert.deepEqual(
    placePath("Item.chest", IDX).map((p) => p.name),
    ["Realm", "Town", "Inn", "Cellar", "Chest"],
  );
  assert.deepEqual(placePath("Actor.realm", IDX).map((p) => p.name), ["Realm"]); // a root is itself
  assert.deepEqual(placePath("Actor.nowhere", IDX), []); // unknown ≠ root
});

t("ancestorUuids walks up nearest-first; depthOf counts the walk", () => {
  assert.deepEqual(ancestorUuids("Actor.inn", IDX), ["Actor.town", "Actor.realm"]);
  assert.equal(depthOf("Actor.realm", IDX), 0);
  assert.equal(depthOf("Item.chest", IDX), 4);
});

t("childrenOf is direct children only, in stable name order", () => {
  assert.deepEqual(childrenOf("Actor.town", PLACES).map((p) => p.name), ["Bay", "Inn"]);
  assert.deepEqual(childrenOf("Item.chest", PLACES), []);
});

t("descendantUuids is the whole subtree, excluding itself", () => {
  assert.deepEqual(descendantUuids("Actor.inn", PLACES).sort(), ["Actor.cellar", "Item.chest"]);
  assert.equal(descendantUuids("Actor.realm", PLACES).length, 5);
});

t("emptyOfPlaces keeps an empty place that a staying place sits in, up every level", () => {
  // The cellar holds the chest, which stays: the cellar, inn, town and realm all stay.
  assert.deepEqual([...emptyOfPlaces(PLACES, ["Actor.realm", "Actor.town", "Actor.inn", "Actor.cellar"])], []);
  // An empty leaf goes, and the empty place it alone sat in goes with it in the same sweep.
  const leafy = [...PLACES, { uuid: "Actor.hut", parentUuid: "Actor.yard" }, { uuid: "Actor.yard", parentUuid: "Actor.realm" }];
  assert.deepEqual([...emptyOfPlaces(leafy, ["Actor.yard", "Actor.hut", "Actor.realm"])].sort(), ["Actor.hut", "Actor.yard"]);
  // A place nothing sits in is removed as the other tests found it.
  assert.deepEqual([...emptyOfPlaces(PLACES, ["Actor.bays"])], ["Actor.bays"]);
  const looped = [{ uuid: "A", parentUuid: "B" }, { uuid: "B", parentUuid: "A" }];
  assert.deepEqual([...emptyOfPlaces(looped, ["A", "B"])].sort(), ["A", "B"]);
});

t("a corrupt parent cycle terminates instead of hanging", () => {
  // The invariant the guards exist for: a loop must render short, not spin.
  const looped = [
    { uuid: "A", parentUuid: "B", name: "A" },
    { uuid: "B", parentUuid: "A", name: "B" },
  ];
  const idx = indexPlaces(looped);
  assert.ok(ancestorUuids("A", idx).length <= 2);
  assert.ok(descendantUuids("A", looped).length <= 2);
});

t("wouldCycle refuses self-parenting and any ancestor loop", () => {
  assert.equal(wouldCycle("Actor.town", "Actor.town", IDX), true); // itself
  assert.equal(wouldCycle("Actor.town", "Actor.cellar", IDX), true); // its own descendant
  assert.equal(wouldCycle("Actor.town", "Actor.realm", IDX), false); // its actual parent
  assert.equal(wouldCycle("Actor.bays", "Actor.inn", IDX), false); // a legal move
});

t("planReparent reports why it refused", () => {
  assert.deepEqual(planReparent("Actor.bays", "Actor.inn", IDX), { ok: true });
  assert.equal(planReparent("Actor.bays", "Actor.town", IDX).reason, "same");
  assert.equal(planReparent("Actor.town", "Actor.cellar", IDX).reason, "cycle");
  assert.equal(planReparent("", "Actor.town", IDX).reason, "missing");
  assert.deepEqual(planReparent("Actor.cellar", null, IDX), { ok: true }); // detach to root
});

t("rollup sums a place and everything beneath it", () => {
  const coin = new Map([["Actor.inn", 10], ["Actor.cellar", 5], ["Item.chest", 100]]);
  assert.equal(rollup("Actor.inn", PLACES, coin), 115);
  assert.equal(rollup("Item.chest", PLACES, coin), 100);
  assert.equal(rollup("Actor.bays", PLACES, coin), 0); // absent from the map = 0
});

t("mergeOccupants: stored rows win over derived, and nothing duplicates", () => {
  const stored = [{ uuid: "Actor.cook", name: "Cook", notes: "runs the kitchen" }];
  const derived = [{ uuid: "Actor.cook", name: "Cook" }, { uuid: "Actor.pc", name: "Hero" }];
  const rows = mergeOccupants(stored, derived);
  assert.equal(rows.length, 2);
  // The stored row keeps its notes — the derived duplicate must not clobber it.
  assert.equal(rows[0].notes, "runs the kitchen");
  assert.equal(rows[0].derived, false);
  assert.equal(rows[1].derived, true); // a live observation, never written back
});

t("visibleOccupants hides GM-hidden rows from players, except ones they placed", () => {
  const rows = [
    { uuid: "Actor.a", hidden: false },
    { uuid: "Actor.garrison", hidden: true },
    { uuid: "Actor.myHorse", hidden: true, ownerUuid: "Actor.me" },
  ];
  assert.equal(visibleOccupants(rows, { isGM: true }).length, 3);
  const asPlayer = visibleOccupants(rows, { isGM: false, ownedUuids: ["Actor.me"] });
  assert.deepEqual(asPlayer.map((r) => r.uuid), ["Actor.a", "Actor.myHorse"]);
  assert.equal(visibleOccupants(rows, { isGM: false, ownedUuids: [] }).length, 1);
});

t("visibleOccupants: OWNING the hidden occupant does not reveal it", () => {
  // Regression, found live 2026-08-02: worlds routinely grant players ownership
  // of most actors, so an "you own the occupant" exception made `hidden` mean
  // nothing. Only having PLACED the row reveals it.
  const rows = [{ uuid: "Actor.garrison", hidden: true }];
  const ownsEverything = { isGM: false, ownedUuids: ["Actor.garrison", "Actor.me"] };
  assert.deepEqual(visibleOccupants(rows, ownsEverything), []);
  // ...and the placer exception still works even when they own nothing else.
  const placed = [{ uuid: "Actor.garrison", hidden: true, ownerUuid: "Actor.me" }];
  assert.equal(visibleOccupants(placed, { isGM: false, ownedUuids: ["Actor.me"] }).length, 1);
});

t("headcount counts a group row as its whole stack", () => {
  assert.equal(headcount([{ uuid: "a" }, { uuid: "b", quantity: 30 }]), 31);
  assert.equal(headcount([]), 0);
});

t("headcount counts an emptied group row as none and any other row as at least one", () => {
  assert.equal(headcount([{ uuid: "g", kind: "group", quantity: 0 }]), 0);
  assert.equal(headcount([{ uuid: "g", kind: "group", quantity: 0 }, { uuid: "a", kind: "actor" }, { uuid: "m", kind: "monster", quantity: 0 }]), 2);
  assert.equal(headcount([{ uuid: "g", kind: "group" }]), 0, "a group row with no figure reads none, not one");
  assert.equal(headcount([{ uuid: "g", kind: "group", quantity: 12 }, { uuid: "a", kind: "actor", quantity: 3 }]), 15);
});

/** A group actor of invented bodies: `unit.parentGroupUuid` names the group it stands inside. */
function nestedGroup(uuid, bodies, parent = "") {
  return { uuid, name: uuid, type: "acks-extras.group", system: { totalCurrent: bodies, unit: { parentGroupUuid: parent } } };
}

/** Run `fn` with these groups as the world's actors and `fromUuidSync` answering for them. */
function inWorld(list, fn) {
  const prior = { game: globalThis.game, fromUuidSync: globalThis.fromUuidSync };
  globalThis.game = { actors: list };
  globalThis.fromUuidSync = (uuid) => {
    if (uuid === "Actor.lost") throw new Error("pack not loaded");
    return list.find((a) => a.uuid === uuid) ?? null;
  };
  try {
    return fn();
  } finally {
    globalThis.game = prior.game;
    globalThis.fromUuidSync = prior.fromUuidSync;
  }
}

t("the group walker finds descendants nearest first and ancestors up to the root, and ends on a loop", () => {
  const world = [nestedGroup("Actor.o", 1), nestedGroup("Actor.a", 1, "Actor.o"), nestedGroup("Actor.b", 1, "Actor.o"), nestedGroup("Actor.c", 1, "Actor.b")];
  inWorld(world, () => {
    const nodes = groupNodes();
    assert.deepEqual(groupDescendants(world[0], nodes), ["Actor.a", "Actor.b", "Actor.c"]);
    assert.deepEqual(groupAncestors(world[3], nodes), ["Actor.b", "Actor.o"]);
    assert.deepEqual(groupTree(world[1]).map((g) => g.uuid), ["Actor.a"], "a group nothing is inside is a tree of itself");
    assert.deepEqual(groupTree(world[0]).map((g) => g.uuid), ["Actor.o", "Actor.a", "Actor.b", "Actor.c"]);
  });
  // A loop in stored data, written around the writer: both walks end and report each group once.
  const loop = [nestedGroup("Actor.x", 1, "Actor.y"), nestedGroup("Actor.y", 1, "Actor.x")];
  inWorld(loop, () => {
    assert.deepEqual(groupDescendants(loop[0]), ["Actor.y"]);
    assert.deepEqual(groupAncestors(loop[0]), ["Actor.y"]);
    assert.equal(bodyCount(loop[0]), 2);
  });
});

t("a group cannot be put inside itself or inside a group that stands inside it", () => {
  const world = [nestedGroup("Actor.o", 1), nestedGroup("Actor.a", 1, "Actor.o"), nestedGroup("Actor.c", 1, "Actor.a")];
  inWorld(world, () => {
    assert.equal(wouldCycleGroup("Actor.o", "Actor.o"), true, "inside itself");
    assert.equal(wouldCycleGroup("Actor.o", "Actor.c"), true, "inside its own grandchild");
    assert.equal(wouldCycleGroup("Actor.c", "Actor.o"), false, "a deeper group may move up");
    assert.equal(wouldCycleGroup("Actor.a", "Actor.unseen"), false, "a parent this client cannot see closes nothing");
    assert.equal(wouldCycleGroup("Actor.a", ""), false);
  });
});

t("a group's count is read live with the groups inside it, and an emptied group counts none", () => {
  const world = [nestedGroup("Actor.o", 2), nestedGroup("Actor.a", 3, "Actor.o"), nestedGroup("Actor.b", 0, "Actor.o"), nestedGroup("Actor.c", 4, "Actor.a")];
  inWorld(world, () => {
    assert.equal(bodyCount(world[0]), 9);
    assert.equal(bodyCount(world[1]), 7);
    assert.equal(bodyCount(world[2]), 0, "an emptied group has none, not one");
    assert.equal(bodyCount({ type: "monster" }), 1);
    assert.equal(bodyCount(null), 0);
  });
  // With no world loaded a group answers from its own stacks.
  assert.equal(bodyCount({ type: "acks-extras.group", uuid: "Actor.q", system: { stacks: [{ size: { current: 2 } }, { size: { current: 3 } }] } }), 5);
});

t("a group's sheet totals are the tree's: its own stacks and every group inside, with parts that add to the figure", () => {
  const held = (uuid, name, stacks, pristine, dead, parent = "") => ({
    uuid,
    name,
    type: "acks-extras.group",
    system: {
      stacks: stacks.map(([label, current]) => ({ template: { label }, size: { current } })),
      totalCurrent: stacks.reduce((n, [, current]) => n + current, 0),
      totalPristine: pristine,
      totalDead: dead,
      unit: { parentGroupUuid: parent },
    },
  });
  const world = [
    held("Actor.o", "Warband", [["Knot", 5]], 4, 1),
    held("Actor.a", "Gang A", [["Knot", 3], ["Tangle", 2]], 2, 0, "Actor.o"),
    held("Actor.c", "Gang C", [["Knot", 4]], 3, 2, "Actor.a"),
  ];
  inWorld(world, () => {
    const all = treeTotals(world[0]);
    assert.deepEqual([all.current, all.pristine, all.dead], [14, 9, 3]);
    assert.deepEqual(all.parts, [{ label: "Knot", current: 5 }, { label: "Gang A", current: 5 }, { label: "Gang C", current: 4 }]);
    assert.equal(all.parts.reduce((n, p) => n + p.current, 0), all.current, "the parts produce the figure");
    const inner = treeTotals(world[1]);
    assert.deepEqual([inner.current, inner.pristine, inner.dead], [9, 5, 2], "a group inside reads its own tree");
    const leaf = treeTotals(world[2]);
    assert.deepEqual([leaf.current, leaf.pristine, leaf.dead, leaf.parts.length], [4, 3, 2, 1]);
  });
});

t("a roster row's count is the group's count now, never the figure the row was written with", () => {
  const world = [nestedGroup("Actor.o", 2), nestedGroup("Actor.a", 3, "Actor.o"), nestedGroup("Actor.e", 0)];
  inWorld(world, () => {
    const rows = [
      { uuid: "Actor.o", kind: "group", quantity: 30 },
      { uuid: "Actor.e", kind: "group", quantity: 8 },
      { uuid: "Actor.p", kind: "actor", quantity: 1 },
      { uuid: "Actor.lost", kind: "group", quantity: 6 },
    ];
    const live = liveRows(rows);
    assert.deepEqual(live.map((r) => r.quantity), [5, 0, 1, 6], "stale 30 and 8 are replaced; a person and an unresolvable row keep theirs");
    assert.equal(headcount(live), 12);
    assert.equal(rows[0].quantity, 30, "the stored rows are untouched");
  });
});

t("two roster rows that reach the same bodies count them once", () => {
  const world = [nestedGroup("Actor.o", 2), nestedGroup("Actor.a", 3, "Actor.o")];
  inWorld(world, () => {
    const rows = [{ uuid: "Actor.o", kind: "group", quantity: 1 }, { uuid: "Actor.a", kind: "group", quantity: 3 }];
    assert.deepEqual(liveRows(rows).map((r) => r.quantity), [5, 3], "each row reads its own group's count");
    assert.deepEqual(liveRows(rows).map((r) => !!r.covered), [false, true], "the inner row is marked, since the outer's count holds its bodies");
    assert.equal(headcount(liveRows(rows)), 5, "so the total counts them once");
    assert.equal(headcount(liveRows([rows[1]])), 3, "alone, the inner group counts its own");
  });
});

t("two generated stacks over one creature never match, and a generated stack still matches a plain one", () => {
  const stack = (uuid, part) => ({ template: { uuid }, ...(part ? { gen: { part, cite: "p" } } : {}) });
  const here = [stack("Actor.base", "P1"), stack("Actor.base", "")];
  assert.equal(matchingStack(here, stack("Actor.base", "P1")), here[1], "the same part in another unit is another row; the plain stack takes it");
  assert.equal(matchingStack([here[0]], stack("Actor.base", "P1")), null);
  assert.equal(matchingStack([here[0]], stack("Actor.base", "P2")), null);
  const plain = [stack("Actor.base", "")];
  assert.equal(matchingStack(plain, stack("Actor.base", "")), plain[0], "two plain stacks over one creature merge as before");
});

t("planSplit refuses to empty a stack or split a single place", () => {
  assert.deepEqual(planSplit(8, 1), { from: 7, to: 1 });
  assert.deepEqual(planSplit(8, 3), { from: 5, to: 3 });
  assert.equal(planSplit(8, 8), null); // would leave an empty stack
  assert.equal(planSplit(1, 1), null); // nothing to split
  assert.equal(planSplit(0, 1), null);
  assert.equal(planSplit(8, 0), null);
});

t("isStacked / stackMemberName", () => {
  assert.equal(isStacked({ count: 8 }), true);
  assert.equal(isStacked({ count: 1 }), false);
  assert.equal(isStacked({}), false); // absent count is a single place
  assert.equal(stackMemberName("Bay", 3), "Bay 3");
});

/* -------------------------------------------------------------------------- */
/* Senses → Foundry vision, and who is carrying a light.                       */
/*                                                                             */
/* The mapping table is the rules claim this module makes, so it is asserted    */
/* row by row. The one that matters most is the FIRST: an ordinary character    */
/* sees range 0 — only what is lit. The acks system's own monster packs ship    */
/* every creature at 60, which is the defect this pass exists to fix.           */
/* -------------------------------------------------------------------------- */

/** A mock actor: `extras` becomes the monster stat-block flag, items by name. */
const mockActor = (extras = null, itemNames = [], statuses = []) => ({
  getFlag: (scope, key) => (scope === "acks-extras" && key === "extras" ? extras : undefined),
  items: itemNames.map((name) => ({ type: "ability", name, getFlag: () => undefined })),
  effects: [],
  statuses: new Set(statuses),
});

/**
 * Invented senses figures, registered as an import registers them: the shadowy
 * radius, Night Vision's multiple and a dark sense's default reach. None is a
 * page's, and the radius and the default differ so a read of one for the other
 * fails.
 */
const SENSE_FIGURES = { shadowy: 17, factor: 3, lightless: 41 };
const withSenses = (fn) => {
  T.registerTable({
    id: SENSES_DOC,
    source: { pages: "ZZ p. 9" },
    tables: {
      [SHADOWY_SENSES_TABLE]: { shadowyReach: SENSE_FIGURES.shadowy },
      [NIGHT_VISION_TABLE]: { indoorFactor: SENSE_FIGURES.factor },
      [LIGHTLESS_DEFAULT_TABLE]: { defaultReach: SENSE_FIGURES.lightless },
    },
  }, { priority: T.PRIORITY.WORLD });
  try {
    fn();
  } finally {
    T.unregisterTable(SENSES_DOC);
  }
};

t("senseProfile: ordinary eyes see only what is lit (range 0)", () => {
  const profile = senseProfile(mockActor());
  assert.equal(profile.sightRange, 0);
  assert.equal(profile.visionMode, VISION_MODES.BASIC);
  assert.equal(profile.seesInDark, false);
});

t("senseProfile: lightless vision uses its recorded range, as dim light", () => {
  const profile = senseProfile(mockActor({ vision: ["lightless"], lightlessRange: 90 }));
  assert.equal(profile.sightRange, 90);
  // Its OWN mode, not core's darkvision: darkvision promotes DIM to BRIGHT,
  // which would let the creature read a scroll in a lightless corridor.
  assert.equal(profile.visionMode, VISION_MODES.LIGHTLESS);
  assert.equal(profile.seesInDark, true);
  // And it detects as lightless vision, which Hiding can beat — not as
  // generic sight, which nothing can.
  assert.deepEqual(profile.detection, { [DETECTION_MODES.LIGHTLESS]: 90 });
});

t("senseProfile: lightless vision with no recorded range takes the imported default, and none with nothing imported", () => {
  assert.equal(senseProfile(mockActor({ vision: ["lightless"] })).sightRange, null);
  withSenses(() => assert.equal(senseProfile(mockActor({ vision: ["lightless"] })).sightRange, SENSE_FIGURES.lightless));
});

t("senseProfile: night vision brightens dim light but never pierces total dark", () => {
  const profile = senseProfile(mockActor({ vision: ["night"] }));
  assert.equal(profile.sightRange, 0); // the whole point: dark is still dark
  assert.equal(profile.visionMode, VISION_MODES.NIGHT);
  assert.equal(profile.seesInDark, false);
  assert.deepEqual(profile.detection, {}); // ordinary sight finds things
});

t("senseProfile: night vision sees the imported multiple as far as the light reaching it", () => {
  // The multiple applies to SOMEONE ELSE'S light, so the light is read from
  // the square, not from the sheet, and the multiple is the import's.
  const creature = mockActor({ vision: ["night"] });
  assert.equal(senseProfile(creature, { litBy: 15 }).sightRange, null, "light with no multiple imported is no figure");
  withSenses(() => {
    assert.equal(senseProfile(creature, { litBy: 15 }).sightRange, 15 * SENSE_FIGURES.factor);
    assert.equal(senseProfile(creature, { litBy: 5 }).sightRange, 5 * SENSE_FIGURES.factor);

    // Unlit, it collapses to the total-dark reading whatever the multiple.
    assert.equal(senseProfile(creature, { litBy: 0 }).sightRange, 0);

    // Still not dark sight: a night-vision creature marches blind without a lamp.
    assert.equal(senseProfile(creature, { litBy: 15 }).seesInDark, false);

    // Nobody else reads the light. An ordinary creature standing in the same
    // torchlight gains nothing, and a dark sense keeps its own recorded range.
    assert.equal(senseProfile(mockActor(), { litBy: 15 }).sightRange, 0);
    assert.equal(senseProfile(mockActor({ vision: ["lightless"], lightlessRange: 60 }), { litBy: 15 }).sightRange, 60);
  });
  assert.equal(senseProfile(creature, { litBy: 0 }).sightRange, 0, "unlit needs no figure");
});

t("brightestLightReaching: the strongest source whose bright radius covers the square", () => {
  // 100px grid squares, 10' apiece — so 10px is a foot.
  const scene = { grid: { size: 100, distance: 10 }, lights: [], tokens: [] };
  const at = (x, y, extra = {}) => ({ x, y, width: 1, height: 1, parent: scene, ...extra });
  const me = at(0, 0);

  // Nothing burning: the unlit corridor, which is what keeps night vision dark.
  assert.equal(brightestLightReaching(me), 0);

  // A 32' lamp two squares (20') away reaches; the same lamp hidden does not.
  scene.lights = [{ x: 200, y: 0, width: 0, height: 0, config: { bright: 32 } }];
  assert.equal(brightestLightReaching(me), 32);
  scene.lights[0].hidden = true;
  assert.equal(brightestLightReaching(me), 0);

  // A brighter source out of range loses to a weaker one in range: what counts
  // is being lit by it, not its being the biggest light on the map.
  scene.lights = [
    { x: 5000, y: 0, width: 0, height: 0, config: { bright: 60 } },
    { x: 100, y: 0, width: 0, height: 0, config: { bright: 14 } },
  ];
  assert.equal(brightestLightReaching(me), 14);

  // A torch-bearing token counts like any other light, the creature's own
  // included — a monster holding a lantern lights its own square.
  scene.lights = [];
  scene.tokens = [at(0, 0, { light: { bright: 14 } })];
  assert.equal(brightestLightReaching(me), 14);

  // A light the marching column sheds counts too: the formation feature hands
  // its points over through the namespace, in pixels and scene units.
  scene.tokens = [];
  const formation = { carriedLightPoints: () => [{ x: 150, y: 50, bright: 12 }, { x: 9000, y: 0, bright: 90 }] };
  globalThis.acksExtras = { ...(globalThis.acksExtras ?? {}), formation };
  try {
    assert.equal(brightestLightReaching(me), 12, "the near column light reaches; the far one does not");
  } finally {
    delete globalThis.acksExtras.formation;
  }
});

t("senseProfile: a blind creature navigates by its senses, not by nothing", () => {
  // Blind WITH a ranged sense uses that sense's range...
  const bat = senseProfile(mockActor({ vision: ["blind"], otherSenses: [{ type: "echolocation", range: 60 }] }));
  assert.equal(bat.sightRange, 60);
  assert.equal(bat.seesInDark, true);
  // ...and blind with nothing recorded still navigates, at the imported shadowy
  // radius, or it would be rendered helpless by an empty field rather than by a
  // rule. With no radius imported it still navigates, by no figure.
  withSenses(() => assert.equal(senseProfile(mockActor({ vision: ["blind"] })).sightRange, SENSE_FIGURES.shadowy));
  const unread = senseProfile(mockActor({ vision: ["blind"] }));
  assert.deepEqual([unread.sightRange, unread.seesInDark], [null, true]);
});

t("senseProfile: the longest dark sense wins", () => {
  const profile = senseProfile(
    mockActor({ vision: ["lightless"], lightlessRange: 30, otherSenses: [{ type: "mechTerrestrial", range: 120 }] }),
  );
  assert.equal(profile.sightRange, 120);
});

t("senseProfile: acute vision is not a dark sense", () => {
  // Acute Vision aids surprise and range categories; it does not see in dark.
  const profile = senseProfile(mockActor({ vision: ["standard", "acute"] }));
  assert.equal(profile.sightRange, 0);
  assert.equal(profile.seesInDark, false);
});

t("senseProfile: a thief's shadowy senses read the imported radius, by name", () => {
  withSenses(() => {
    const profile = senseProfile(mockActor(null, ["Shadowy Senses"]));
    assert.equal(profile.sightRange, SENSE_FIGURES.shadowy);
    assert.equal(profile.visionMode, VISION_MODES.SHADOWY);
    assert.deepEqual(profile.detection, { [DETECTION_MODES.SHADOWY]: SENSE_FIGURES.shadowy });
  });
});

t("senseProfile: each sense carries its own detection mode", () => {
  // Echolocation is hearing, not sight — so invisibility and blindness cannot
  // defeat it. Terrestrial mechanoreception is ground vibration, which is
  // core's own feelTremor: through walls, moving targets only.
  const bat = senseProfile(mockActor({ vision: ["blind"], otherSenses: [{ type: "echolocation", range: 60 }] }));
  assert.deepEqual(bat.detection, { [DETECTION_MODES.ECHOLOCATION]: 60 });

  const burrower = senseProfile(mockActor({ otherSenses: [{ type: "mechTerrestrial", range: 40 }] }));
  assert.deepEqual(burrower.detection, { [DETECTION_MODES.TREMOR]: 40 });
  assert.equal(DETECTION_MODES.TREMOR, "feelTremor"); // core's, reused not reinvented

  const spider = senseProfile(mockActor({ otherSenses: [{ type: "mechWebbed", range: 30 }] }));
  assert.deepEqual(spider.detection, { [DETECTION_MODES.MECHANORECEPTION]: 30 });
});

t("senseProfile: several senses all detect, at their own ranges", () => {
  const profile = senseProfile(
    mockActor({
      vision: ["lightless"],
      lightlessRange: 30,
      otherSenses: [{ type: "echolocation", range: 120 }],
    }),
  );
  assert.equal(profile.sightRange, 120); // looks through the longest
  assert.equal(profile.visionMode, VISION_MODES.ECHOLOCATION);
  assert.deepEqual(profile.detection, {
    [DETECTION_MODES.LIGHTLESS]: 30,
    [DETECTION_MODES.ECHOLOCATION]: 120,
  });
});

t("senseProfile: a condition switches shadowy senses off entirely", () => {
  // RULES §4: not while deafened or at running speed — and a condition that
  // carries Deafened with it deafens as surely as Deafened does.
  for (const status of ["deafened", "slumbering", "acks-extras.running"]) {
    const profile = senseProfile(mockActor(null, ["Shadowy Senses"], [status]));
    assert.equal(profile.sightRange, 0, `${status} should blind the thief`);
    assert.equal(profile.seesInDark, false, `${status} should blind the thief`);
    assert.deepEqual(profile.detection, {}, `${status} should remove the detection mode`);
    assert.equal(profile.suppressed, true);
  }
  // A condition that has nothing to do with hearing leaves them alone.
  withSenses(() => assert.equal(senseProfile(mockActor(null, ["Shadowy Senses"], ["prone"])).sightRange, SENSE_FIGURES.shadowy));
});

t("senseProfile: a condition does NOT switch off lightless vision", () => {
  // Infravision is not hearing: deafness is irrelevant to it.
  const profile = senseProfile(mockActor({ vision: ["lightless"], lightlessRange: 60 }, [], ["deafened"]));
  assert.equal(profile.sightRange, 60);
  assert.equal(profile.seesInDark, true);
});

t("senseProfile: infravision by name reads as lightless vision", () => {
  withSenses(() => assert.equal(senseProfile(mockActor(null, ["Infravision"])).sightRange, SENSE_FIGURES.lightless));
  assert.equal(senseProfile(mockActor(null, ["Infravision"])).visionMode, VISION_MODES.LIGHTLESS);
});

/* --- Shadowy Senses is not the monsters' lightless vision ------------------ */
//
// The register has Shadowy Senses `provides: kw:lightlessvision`, so a
// prerequisite written against lightless vision is satisfied by a thief who has
// it. That is a claim about what the sense COUNTS AS, and says nothing about how
// far it reaches — so it is never read as a lightless SOURCE, which would grant
// the lightless default reach: an imported thief would see further than the
// shadowy radius allows, through a sense that deafness, silence and running do
// not switch off.
const capableActor = (names, provides, statuses = []) => ({
  getFlag: () => undefined,
  items: names.map((name) => ({
    type: "ability",
    name,
    flags: { "acks-extras": { cookbook: { id: "def.skill.shadowySenses" } } },
    getFlag: (scope, key) => (scope === "acks-extras" && key === "extras" ? { provides } : undefined),
  })),
  effects: [],
  statuses: new Set(statuses),
});

t("senseProfile: an imported thief reads the shadowy radius, not the lightless default", () => {
  withSenses(() => {
    const profile = senseProfile(capableActor(["Shadowy Senses"], ["kw:lightlessvision"]));
    assert.equal(profile.sightRange, SENSE_FIGURES.shadowy);
    assert.equal(profile.visionMode, VISION_MODES.SHADOWY);
    assert.deepEqual(profile.detection, { [DETECTION_MODES.SHADOWY]: SENSE_FIGURES.shadowy });
  });
});

t("senseProfile: and it is still switched off by deafness", () => {
  // The whole point of getting the sense right: lightless vision is not hearing,
  // so reading it as lightless left the thief seeing through a silence spell.
  const profile = senseProfile(capableActor(["Shadowy Senses"], ["kw:lightlessvision"], ["deafened"]));
  assert.equal(profile.sightRange, 0);
  assert.equal(profile.seesInDark, false);
});

t("senseProfile: naming lightless vision outright still grants its own reach", () => {
  // An elf with real infravision AND thief training has both senses, at their
  // own ranges, and looks through the longer one. A capability alone never
  // outranks a shadowy sense; a NAME does.
  withSenses(() => {
    const profile = senseProfile(capableActor(["Shadowy Senses", "Infravision"], ["kw:lightlessvision"]));
    assert.equal(profile.sightRange, SENSE_FIGURES.lightless);
    assert.deepEqual(profile.detection, {
      [DETECTION_MODES.SHADOWY]: SENSE_FIGURES.shadowy,
      [DETECTION_MODES.LIGHTLESS]: SENSE_FIGURES.lightless,
    });
  });
});

t("senseProfile: a capability with no shadowy sense behind it still reads lightless", () => {
  withSenses(() => {
    const profile = senseProfile(capableActor(["Deep Sight"], ["kw:lightlessvision"]));
    assert.equal(profile.sightRange, SENSE_FIGURES.lightless);
    assert.equal(profile.visionMode, VISION_MODES.LIGHTLESS);
  });
});

t("canSeeInDark agrees with senseProfile on every path", () => {
  // One reading of the sheet: a creature blind to the movement rules and
  // sighted on canvas (or the reverse) is the bug this shared file prevents.
  for (const actor of [
    mockActor(),
    mockActor({ vision: ["lightless"], lightlessRange: 60 }),
    mockActor({ vision: ["night"] }),
    mockActor(null, ["Shadowy Senses"]),
    mockActor(null, ["Swimming"]),
  ]) {
    assert.equal(canSeeInDark(actor), senseProfile(actor).seesInDark);
  }
});

/** Invented light figures, registered as an import registers them. */
const INVENTED_LIGHTS = { candle: { bright: 3, dim: 8, turns: 2 }, torch: { bright: 13, dim: 27, turns: 5 }, lantern: { bright: 12, dim: 27, turns: 9 } };
const importLights = () => T.registerTable({ id: LIGHT_DOC, source: { pages: "ZZ p. 9" }, tables: { [LIGHT_TABLE]: INVENTED_LIGHTS } }, { priority: T.PRIORITY.WORLD });

t("light figures: nothing imported gives no reach and no burn time", () => {
  T.unregisterTable(LIGHT_DOC);
  assert.deepEqual(lightFigures("torch"), { bright: null, dim: null, turns: null });
  assert.equal(lightCite(), null);
  assert.deepEqual(emittedLight([{ type: "torch", lit: true }]), { bright: 0, dim: 0 }, "a lit torch with no reach sheds nothing");
});

t("light figures: an imported figure is read, and the Judge's override wins", () => {
  importLights();
  try {
    assert.deepEqual(lightFigures("lantern"), { bright: 12, dim: 27, turns: 9 });
    assert.equal(lightCite(), "ZZ p. 9");
    T.registerTable({ id: LIGHT_DOC, tables: { [LIGHT_TABLE]: { ...INVENTED_LIGHTS, lantern: { bright: 4, dim: 6, turns: 1 } } } }, { priority: T.PRIORITY.OVERRIDE });
    assert.deepEqual(lightFigures("lantern"), { bright: 4, dim: 6, turns: 1 });
    assert.equal(lightCite(), null, "an override has no page to point at");
    assert.deepEqual(lightFigures("dragonfire"), { bright: null, dim: null, turns: null }, "an unknown kind reads nothing");
  } finally {
    T.unregisterTable(LIGHT_DOC);
  }
});

t("emittedLight: the brightest lit, unshuttered source wins", () => {
  importLights();
  assert.deepEqual(emittedLight([{ type: "candle", lit: true }, { type: "torch", lit: true }]), { bright: 13, dim: 27 });
  // A closed lantern keeps burning but sheds nothing; a doused source is stowed.
  assert.deepEqual(emittedLight([{ type: "lantern", lit: true, shielded: true }]), { bright: 0, dim: 0 });
  assert.deepEqual(emittedLight([{ type: "torch", lit: false }]), { bright: 0, dim: 0 });
  assert.deepEqual(emittedLight([]), { bright: 0, dim: 0 });
});

/**
 * An actor whose applied effects are `effects`, each `{id, name, item, bright,
 * dim, disabled, parent, shuttered}`: the item names the Item the effect rides
 * on (a plain goods item that cannot be worn), `parent` is a whole holder in
 * its place, `shuttered` sets the shutter flag, and a figure may be a string as
 * a change value is stored. Radii here are invented.
 */
const effectActor = (effects, { id = "a1", flameLights = [] } = {}) => ({
  id,
  getFlag: (scope, key) => (scope === "acks-extras" && key === "lights" ? flameLights : undefined),
  appliedEffects: effects
    .filter((e) => !e.disabled)
    .map((e) => ({
      id: e.id,
      name: e.name ?? "",
      disabled: !!e.disabled,
      flags: { "acks-extras": { ...(e.shuttered ? { [LIGHT_SHUTTER_FLAG]: true } : {}), ...(e.cite !== undefined ? { [MAGIC_LIGHT_CITE_FLAG]: e.cite } : {}) } },
      parent: e.parent ?? (e.item ? { documentName: "Item", name: e.item } : { documentName: "Actor" }),
      changes: [
        ...(e.daylight !== undefined ? [{ key: MAGIC_LIGHT_CHANGE_KEYS.daylight, type: "upgrade", value: e.daylight }] : []),
        ...(e.bright !== undefined ? [{ key: MAGIC_LIGHT_CHANGE_KEYS.bright, type: "upgrade", value: e.bright }] : []),
        ...(e.dim !== undefined ? [{ key: MAGIC_LIGHT_CHANGE_KEYS.dim, type: "upgrade", value: e.dim }] : []),
        ...(e.other ? [{ key: "system.something", type: "add", value: "1" }] : []),
      ],
    })),
});

t("magicLights: each applied effect that writes a radius is one named source", () => {
  const actor = effectActor([
    { id: "e1", name: "Glow", item: "Lamp of Testing", bright: "21", dim: "42" },
    { id: "e2", name: "Spark", dim: "9" },
    { id: "e3", name: "Unrelated", other: true },
  ]);
  assert.deepEqual(magicLights(actor), [
    { id: "e1", uuid: null, label: "Glow", itemName: "Lamp of Testing", itemId: null, daylight: null, bright: 21, dim: 42, state: "shining", cite: null },
    { id: "e2", uuid: null, label: "Spark", itemName: null, itemId: null, daylight: null, bright: null, dim: 9, state: "shining", cite: null },
  ]);
  assert.equal(magicLights(effectActor([{ id: "e9", name: "Unrelated", other: true }])).length, 0, "an effect that writes neither key is no light");
});

t("magicLights: an effect that names a light with no figure is listed with none, and a disabled one is not", () => {
  const actor = effectActor([
    { id: "e1", name: "Blank", bright: "", dim: "" },
    { id: "e2", name: "Off", bright: "17", dim: "29", disabled: true },
  ]);
  // The scan skips the disabled effect itself; a suppressed one reaching the list is skipped here.
  actor.appliedEffects.push({ id: "e3", name: "Held", disabled: false, isSuppressed: true, parent: { documentName: "Actor" }, changes: [{ key: MAGIC_LIGHT_CHANGE_KEYS.bright, value: "50" }] });
  actor.appliedEffects.push({ id: "e4", name: "Off", disabled: true, parent: { documentName: "Actor" }, changes: [{ key: MAGIC_LIGHT_CHANGE_KEYS.bright, value: "50" }] });
  assert.deepEqual(magicLights(actor), [{ id: "e1", uuid: null, label: "Blank", itemName: null, itemId: null, daylight: null, bright: null, dim: null, state: "shining", cite: null }]);
  assert.deepEqual(effectLight(actor), { daylight: 0, bright: 0, dim: 0 }, "no figure, no light");
  assert.deepEqual(effectLight({ id: "x" }), { daylight: 0, bright: 0, dim: 0 }, "an actor with no effects sheds none");
});

t("effectLight: daylight is bright light too, so a daylight-only light has a bright reach; a flame sheds no daylight", () => {
  const actor = effectActor([{ id: "e1", name: "Noon", daylight: "8" }]);
  assert.equal(magicLights(actor)[0].daylight, 8);
  assert.deepEqual(effectLight(actor), { daylight: 8, bright: 8, dim: 0 });
  assert.deepEqual(effectLight(effectActor([{ id: "e2", daylight: "8", bright: "16", dim: "24" }])), { daylight: 8, bright: 16, dim: 24 });
  assert.equal(writesMagicLight({ changes: [{ key: MAGIC_LIGHT_CHANGE_KEYS.daylight, value: "" }] }), true, "a daylight key alone declares a light");
  assert.equal(mergeLight({ bright: 30, dim: 60 }, { daylight: 8, bright: 8, dim: 0 }).daylight, 8);
  assert.equal(mergeLight({ bright: 30, dim: 60 }, null).daylight, 0);
});

t("effectLight: several lights take the largest of each radius", () => {
  const actor = effectActor([
    { id: "e1", bright: "15", dim: "30" },
    { id: "e2", bright: "9", dim: "50" },
    { id: "e3", bright: "x", dim: "-4" },
  ]);
  assert.deepEqual(effectLight(actor), { daylight: 0, bright: 15, dim: 50 });
});

t("mergeLight: the larger bright radius wins the kind, and a tie keeps the flame", () => {
  assert.deepEqual(mergeLight({ bright: 10, dim: 20 }, { bright: 14, dim: 14 }), { daylight: 0, bright: 14, dim: 20, kind: "magic" });
  assert.deepEqual(mergeLight({ bright: 10, dim: 20 }, { bright: 10, dim: 20 }), { daylight: 0, bright: 10, dim: 20, kind: "flame" });
  assert.deepEqual(mergeLight({ bright: 10, dim: 20 }, { bright: 10, dim: 25 }), { daylight: 0, bright: 10, dim: 25, kind: "magic" });
  assert.deepEqual(mergeLight(null, null), { daylight: 0, bright: 0, dim: 0, kind: "flame" });
});

t("shedLight: the stronger of flame and effect, and which kind it was", () => {
  importLights();
  const lit = [{ id: "l1", type: "torch", lit: true }];
  const flameOnly = effectActor([], { flameLights: lit });
  assert.deepEqual(shedLight(flameOnly), { daylight: 0, bright: 13, dim: 27, kind: "flame" });
  const bigger = effectActor([{ id: "e1", bright: "20", dim: "35" }], { flameLights: lit });
  assert.deepEqual(shedLight(bigger), { daylight: 0, bright: 20, dim: 35, kind: "magic" });
  const smaller = effectActor([{ id: "e1", bright: "6", dim: "40" }], { flameLights: lit });
  assert.deepEqual(shedLight(smaller), { daylight: 0, bright: 13, dim: 40, kind: "flame" });
  const effectOnly = effectActor([{ id: "e1", bright: "8" }]);
  assert.deepEqual(shedLight(effectOnly), { daylight: 0, bright: 8, dim: 0, kind: "magic" }, "an effect lights a bearer with no flame");
});

/** A scene on a 100px grid, 10 units a square, with `env` for its environment. Every figure is invented. */
const litScene = ({ units = "ft", distance = 10, darkness = 0, global = null, lights = [], tokens = [], regions = [] } = {}) => ({
  grid: { size: 100, distance, units },
  environment: { darknessLevel: darkness, globalLight: global ?? { enabled: false, darkness: { min: 0, max: 1 } } },
  lights,
  tokens,
  regions,
});
const lightTok = (x, y, over = {}) => ({ x, y, width: 1, height: 1, ...over });
/** The `source` a reading names: `{kind, name, cite, id}`; the helpers' documents carry no id. */
const SRC = (kind, name = null, cite = null, id = null) => ({ kind, name, cite, id });
/** An ambient light at (x, y) with the stored figures; `daylight` is the module's flag on it. */
const ambient = (x, y, config, { daylight, name, ...over } = {}) => ({
  x, y, width: 0, height: 0, config, ...(name ? { name } : {}),
  ...(daylight === undefined ? {} : { flags: { "acks-extras": { daylight } } }), ...over,
});
const indoorsRegion = (inside, flagged = true) => ({
  getFlag: (scope, key) => (flagged && scope === "acks-extras" && key === "cookbook" ? { indoors: true } : undefined),
  testPoint: ({ x, y }) => inside(x, y),
});

t("lightLevelAt: the levels in order, and what decided each", () => {
  const origin = { x: 50, y: 50 };
  const scene = litScene();
  assert.deepEqual(LIGHT_LEVELS, ["daylight", "bright", "dim", "dark"]);
  assert.deepEqual(lightLevelAt(scene, origin), { level: "dark", by: "none", source: null });

  // A lamp 30' away (300px): its dim radius reaches 40', its bright radius 20'.
  scene.lights = [{ x: 350, y: 50, width: 0, height: 0, config: { bright: 20, dim: 40 } }];
  assert.deepEqual(lightLevelAt(scene, origin), { level: "dim", by: "light", source: SRC("ambient") });
  scene.lights[0].config.bright = 35;
  assert.deepEqual(lightLevelAt(scene, origin), { level: "bright", by: "light", source: SRC("ambient") });
  scene.lights[0].hidden = true;
  assert.equal(lightLevelAt(scene, origin).level, "dark", "a hidden lamp lights nothing");
  scene.lights[0].hidden = false;
  scene.lights[0].config.darkness = { min: 0.5, max: 1 };
  assert.equal(lightLevelAt(scene, origin).level, "dark", "a lamp that shines only in the dark does not shine at darkness 0");
  scene.lights[0].config = { bright: 35, dim: 40, negative: true };
  assert.equal(lightLevelAt(scene, origin).level, "dark", "a darkness source sheds no light");

  // A token's own light counts like any other.
  scene.lights = [];
  scene.tokens = [lightTok(0, 0, { light: { bright: 0, dim: 12 } })];
  assert.deepEqual(lightLevelAt(scene, origin), { level: "dim", by: "light", source: SRC("token") });
});

t("lightLevelAt: the scene's sky is daylight while its global light is on and the darkness is inside its range, below one half", () => {
  const origin = { x: 50, y: 50 };
  const sky = (darkness, over = {}) => lightLevelAt(litScene({ darkness, global: { enabled: true, darkness: { min: 0, max: 0.8 }, ...over } }), origin);
  assert.deepEqual(sky(0.2), { level: "daylight", by: "sky", source: SRC("sky", null, "RR ch. 6") });
  assert.equal(sky(0.5).level, "dark", "half darkness is no longer day");
  assert.equal(sky(0.7).level, "dark", "inside the range but past half");
  assert.equal(sky(0.2, { darkness: { min: 0.3, max: 1 } }).level, "dark", "darkness below the range the global light is limited to");
  assert.equal(lightLevelAt(litScene({ darkness: 0 }), origin).level, "dark", "no global light, no sky");

  // A night scene still reads the lights on it.
  const night = litScene({ darkness: 0.9, global: { enabled: true, darkness: { min: 0, max: 1 } }, lights: [{ x: 50, y: 50, width: 0, height: 0, config: { bright: 10, dim: 20 } }] });
  assert.deepEqual(lightLevelAt(night, origin), { level: "bright", by: "light", source: SRC("ambient") });

  // The caller's own reading of the hour replaces the scene's.
  const noon = litScene({ darkness: 0, global: { enabled: true, darkness: { min: 0, max: 1 } } });
  assert.equal(lightLevelAt(noon, origin, { daylit: false }).level, "dark");
  assert.deepEqual(lightLevelAt(litScene(), origin, { daylit: true }), { level: "daylight", by: "sky", source: SRC("sky", null, "RR ch. 6") });
});

t("lightLevelAt: a point inside a Region flagged indoors is not under the sky", () => {
  const sky = { enabled: true, darkness: { min: 0, max: 1 } };
  const inside = (x) => x < 500;
  const scene = litScene({ global: sky, regions: [indoorsRegion(inside)] });
  assert.equal(lightLevelAt(scene, { x: 100, y: 50 }).level, "dark", "inside the flagged Region");
  assert.equal(lightLevelAt(scene, { x: 900, y: 50 }).level, "daylight", "outside it");
  assert.equal(lightLevelAt(scene, { x: 100, y: 50 }, { daylit: true }).level, "dark", "a stated hour does not lift the roof");
  assert.equal(lightLevelAt(litScene({ global: sky, regions: [indoorsRegion(inside, false)] }), { x: 100, y: 50 }).level, "daylight", "a Region not flagged indoors roofs nothing");
  const broken = { getFlag: () => ({ indoors: true }), testPoint: () => { throw new Error("no geometry"); } };
  assert.equal(lightLevelAt(litScene({ global: sky, regions: [broken] }), { x: 100, y: 50 }).level, "daylight", "a Region that cannot be tested roofs nothing");
  const lit = litScene({ global: sky, regions: [indoorsRegion(inside)], lights: [{ x: 100, y: 50, width: 0, height: 0, config: { bright: 10, dim: 20 } }] });
  assert.deepEqual(lightLevelAt(lit, { x: 100, y: 50 }), { level: "bright", by: "light", source: SRC("ambient") }, "indoors, the lamp decides");
});

t("lightLevelAt: a magic light's daylight radius lights its reach as daylight, in the scene's own units", () => {
  const origin = { x: 50, y: 50 };
  // 30' of daylight on a yard scene (5 yd a square, so 20px a yard): 10 yd, 200px.
  const bearer = lightTok(0, 0, { actor: effectActor([{ id: "e1", daylight: "30" }]) });
  const near = litScene({ units: "yd", distance: 5, tokens: [bearer] });
  assert.deepEqual(lightLevelAt(near, { x: 50 + 150, y: 50 }), { level: "daylight", by: "light", source: SRC("token", null, "RR p. 228") });
  assert.equal(lightLevelAt(near, { x: 50 + 250, y: 50 }).level, "dark", "past ten yards");
  assert.equal(lightLevelAt(litScene({ tokens: [bearer] }), { x: 50 + 250, y: 50 }).level, "daylight", "the same 30' on a feet scene reaches 250px");

  // A light that is shuttered sheds no daylight, and neither does one on a hidden token.
  const shuttered = lightTok(0, 0, { actor: effectActor([{ id: "e1", daylight: "30", shuttered: true }]) });
  assert.equal(lightLevelAt(litScene({ tokens: [shuttered] }), origin).level, "dark");
  assert.equal(lightLevelAt(litScene({ tokens: [{ ...bearer, hidden: true }] }), origin).level, "dark");

  // A bearer whose light states bright and dim only is bright, never daylight.
  const lamp = lightTok(0, 0, { actor: effectActor([{ id: "e1", bright: "20", dim: "40" }]), light: { bright: 20, dim: 40 } });
  assert.deepEqual(lightLevelAt(litScene({ tokens: [lamp] }), origin), { level: "bright", by: "light", source: SRC("token") });

  // Extra points and the column's points carry daylight too.
  const empty = litScene();
  assert.equal(lightLevelAt(empty, origin, { extra: [{ x: 50, y: 50, daylight: 5, bright: 5 }] }).level, "daylight");
  globalThis.acksExtras = { ...(globalThis.acksExtras ?? {}), formation: { carriedLightPoints: () => [{ x: 50, y: 50, daylight: 0, bright: 8, dim: 16 }] } };
  try {
    assert.deepEqual(lightLevelAt(empty, origin), { level: "bright", by: "light", source: SRC("column") });
    assert.equal(brightestLightReaching({ ...lightTok(0, 0), parent: empty }), 8, "the bright reader is unchanged by the new fields");
  } finally {
    delete globalThis.acksExtras.formation;
  }
});

t("lightLevelOf reads a token's centre; no scene, no grid or no point gives null", () => {
  const scene = litScene({ lights: [{ x: 150, y: 50, width: 0, height: 0, config: { bright: 5, dim: 15 } }] });
  const me = { ...lightTok(0, 0), parent: scene };
  assert.deepEqual(lightLevelOf(me), { level: "dim", by: "light", source: SRC("ambient") });
  assert.equal(lightLevelOf({ ...me, parent: null }), null);
  assert.equal(lightLevelOf({ ...me, parent: { grid: {} } }), null);
  assert.equal(lightLevelOf(null), null);
  assert.equal(lightLevelAt(null, { x: 0, y: 0 }), null);
  assert.equal(lightLevelAt(scene, { x: NaN, y: 0 }), null);
  assert.equal(lightLevelAt(scene, null), null);
});

t("ambientDaylight: a positive figure on the module's flag, else null", () => {
  assert.equal(lightLib.AMBIENT_DAYLIGHT_FLAG, "daylight");
  const of = (value) => lightLib.ambientDaylight({ flags: { "acks-extras": { daylight: value } } });
  assert.equal(of(25), 25);
  assert.equal(of("25"), 25, "a stored text figure reads as its number");
  for (const blank of [undefined, null, "", 0, -5, NaN, "far"]) assert.equal(of(blank), null, `${String(blank)} sheds none`);
  assert.equal(lightLib.ambientDaylight({ flags: {} }), null);
  assert.equal(lightLib.ambientDaylight(null), null);
  assert.equal(lightLib.ambientDaylight({ getFlag: (scope, key) => (scope === "acks-extras" && key === "daylight" ? 12 : undefined) }), 12, "a document is read through getFlag");
});

t("lightLevelAt: an ambient light's daylight radius lights its reach as daylight at night, and names the light", () => {
  const origin = { x: 50, y: 50 };
  // The lamp is 30 units away; core's bright radius is 20, the flag's daylight radius 35.
  const night = (lamp, rest = {}) => litScene({ darkness: 0.9, lights: [lamp], ...rest });
  const flagged = ambient(350, 50, { bright: 20, dim: 40 }, { daylight: 35, name: "Test Lamp" });
  assert.deepEqual(lightLevelAt(night(flagged), origin), { level: "daylight", by: "light", source: SRC("ambient", "Test Lamp", "RR p. 228") });
  assert.deepEqual(lightLevelOf({ ...lightTok(0, 0), parent: night(flagged) }), { level: "daylight", by: "light", source: SRC("ambient", "Test Lamp", "RR p. 228") });

  // The flag blank: the light is the bright light core's radius states, and still names itself.
  for (const blank of [undefined, null, "", 0]) {
    const plain = ambient(350, 50, { bright: 35, dim: 40 }, { daylight: blank, name: "Test Lamp" });
    assert.deepEqual(lightLevelAt(night(plain), origin), { level: "bright", by: "light", source: SRC("ambient", "Test Lamp") }, `flag ${String(blank)}`);
  }

  // Beyond the daylight radius but inside core's bright radius: bright light.
  const wide = ambient(350, 50, { bright: 35, dim: 40 }, { daylight: 20, name: "Test Lamp" });
  assert.deepEqual(lightLevelAt(night(wide), origin), { level: "bright", by: "light", source: SRC("ambient", "Test Lamp") });
  // Beyond both radii but inside dim: dim light, with no page named.
  const far = ambient(350, 50, { bright: 10, dim: 40 }, { daylight: 20, name: "Test Lamp" });
  assert.deepEqual(lightLevelAt(night(far), origin), { level: "dim", by: "light", source: SRC("ambient", "Test Lamp") });
  // Past every radius: dark.
  assert.deepEqual(lightLevelAt(night(ambient(350, 50, { bright: 10, dim: 20 }, { daylight: 20 })), origin), { level: "dark", by: "none", source: null });

  // The activation range, a hidden light and a darkness source stop every radius, daylight included;
  // the next band down is whatever else reaches.
  const backup = lightTok(0, 0, { name: "Test Bearer", light: { bright: 0, dim: 12 } });
  const reading = (over) => lightLevelAt(night(ambient(350, 50, { bright: 20, dim: 40, ...over.config }, { daylight: 35, ...over.light }), { tokens: [backup] }), origin);
  assert.deepEqual(reading({}), { level: "daylight", by: "light", source: SRC("ambient", null, "RR p. 228") });
  assert.deepEqual(reading({ config: { darkness: { min: 0, max: 0.5 } } }), { level: "dim", by: "light", source: SRC("token", "Test Bearer") }, "outside its activation range");
  assert.deepEqual(reading({ light: { hidden: true } }), { level: "dim", by: "light", source: SRC("token", "Test Bearer") }, "hidden");
  assert.deepEqual(reading({ config: { negative: true } }), { level: "dim", by: "light", source: SRC("token", "Test Bearer") }, "a darkness source");

  // A daylight radius is a scene unit like core's: ten yards of daylight on a yard scene is 200px.
  const yards = litScene({ units: "yd", distance: 5, darkness: 0.9, lights: [ambient(250, 50, { bright: 0, dim: 0 }, { daylight: 10 })] });
  assert.equal(lightLevelAt(yards, origin).level, "daylight");
  assert.equal(lightLevelAt(yards, { x: 50 - 100, y: 50 }).level, "dark", "past ten units");
});

t("brightestLightAt: a daylight radius is bright light too, so the larger of the two counts", () => {
  const at = { x: 50, y: 50 };
  const reach = (config, daylight, over = {}) => brightestLightAt(litScene({ lights: [ambient(350, 50, config, { daylight, ...over })] }), at);
  assert.equal(reach({ bright: 20, dim: 40 }, 35), 35, "daylight wider than bright");
  assert.equal(reach({ bright: 50, dim: 60 }, 35), 50, "bright wider than daylight");
  assert.equal(reach({ bright: 50, dim: 60 }, undefined), 50, "no flag, core's radius");
  assert.equal(reach({ bright: 0, dim: 60 }, 35), 35, "daylight alone");
  assert.equal(reach({ bright: 20, dim: 40 }, 25), 0, "out of both radii, the 30 away point is past 25");
  assert.equal(reach({ bright: 20, dim: 40 }, 35, { hidden: true }), 0);
  assert.equal(reach({ bright: 20, dim: 40, negative: true }, 35), 0);
  assert.equal(reach({ bright: 20, dim: 40, darkness: { min: 0.5, max: 1 } }, 35), 0, "not shining at darkness 0");
  // The non-strict reader counts the daylight radius as bright reach as well.
  const scene = litScene({ lights: [ambient(350, 50, { bright: 20, dim: 40 }, { daylight: 35 })] });
  assert.equal(brightestLightReaching({ ...lightTok(0, 0), parent: scene }), 35);
});

t("lightLevelAt: the source is chosen by the largest reach, then by kind order, then by document order", () => {
  const origin = { x: 50, y: 50 };
  // Two ambient lights of one radius: the first listed names the reading.
  const two = litScene({ lights: [ambient(150, 50, { bright: 20, dim: 20 }, { name: "First" }), ambient(50, 150, { bright: 20, dim: 20 }, { name: "Second" })] });
  assert.equal(lightLevelAt(two, origin).source.name, "First");
  // A wider radius wins over an earlier narrower one.
  const wider = litScene({ lights: [ambient(150, 50, { bright: 20, dim: 20 }, { name: "First" }), ambient(50, 150, { bright: 30, dim: 30 }, { name: "Second" })] });
  assert.equal(lightLevelAt(wider, origin).source.name, "Second");
  // Equal radii across kinds: ambient, then token, then column, then extra.
  const token = lightTok(0, 0, { name: "Test Bearer", light: { bright: 20, dim: 20 } });
  const kindOf = (scene, opts) => lightLevelAt(scene, origin, opts).source.kind;
  const both = litScene({ tokens: [token], lights: [ambient(150, 50, { bright: 20, dim: 20 })] });
  assert.equal(kindOf(both, { extra: [{ x: 50, y: 50, bright: 20 }] }), "ambient");
  assert.equal(kindOf(litScene({ tokens: [token] }), { extra: [{ x: 50, y: 50, bright: 20 }] }), "token");
  assert.deepEqual(lightLevelAt(litScene(), origin, { extra: [{ x: 50, y: 50, bright: 20, name: "Test Torch" }] }).source, SRC("extra", "Test Torch"));
  assert.equal(lightLevelAt(litScene(), origin, { extra: [{ x: 50, y: 50, daylight: 5, bright: 5 }] }).source.cite, null, "a caller's own point names no page");
  globalThis.acksExtras = { ...(globalThis.acksExtras ?? {}), formation: { carriedLightPoints: () => [{ x: 50, y: 50, daylight: 6, bright: 6, dim: 6 }] } };
  try {
    assert.deepEqual(lightLevelAt(litScene(), origin).source, SRC("column", null, "RR p. 228"));
    assert.equal(kindOf(litScene(), { extra: [{ x: 50, y: 50, daylight: 6, bright: 6 }] }), "column", "equal reach: the column before extra");
  } finally {
    delete globalThis.acksExtras.formation;
  }
  // A document's own id is named for a placed light and a token, and for no other kind.
  const lamp = ambient(150, 50, { bright: 20, dim: 20 }, { id: "lamp1" });
  assert.equal(lightLevelAt(litScene({ lights: [lamp] }), origin).source.id, "lamp1", "a placed light names its id");
  assert.equal(lightLevelAt(litScene({ tokens: [lightTok(0, 0, { id: "bearer1", light: { bright: 20, dim: 20 } })] }), origin).source.id, "bearer1", "a token names its id");
  assert.equal(lightLevelAt(litScene(), origin, { extra: [{ id: "x", x: 50, y: 50, bright: 20 }] }).source.id, null, "a caller's own point names none");
  // The sky decides before any light, and names no thing.
  const noon =litScene({ darkness: 0, global: { enabled: true, darkness: { min: 0, max: 1 } }, lights: [ambient(50, 50, { bright: 50, dim: 50 }, { daylight: 50 })] });
  assert.deepEqual(lightLevelAt(noon, origin).source, SRC("sky", null, "RR ch. 6"));
});

t("lightAtLeast: brighter satisfies dimmer, and daylight is met by daylight alone", () => {
  assert.equal(lightAtLeast("daylight", "daylight"), true);
  assert.equal(lightAtLeast("bright", "daylight"), false);
  assert.equal(lightAtLeast("daylight", "bright"), true);
  assert.equal(lightAtLeast("dim", "bright"), false);
  assert.equal(lightAtLeast("dark", "dark"), true);
  assert.equal(lightAtLeast("nonsense", "dim"), false);
  assert.equal(lightAtLeast("dim", "nonsense"), false);
});

/**
 * The Item an effect rides on, for the light gate: carried goods that cannot be
 * worn unless `over` says otherwise. `bag1` is the one container its owner
 * holds. Names are invented.
 */
const lightHolder = (over = {}) => ({
  documentName: "Item",
  id: "it1",
  name: "Test Lamp",
  type: "item",
  system: { cost: 1, weight6: 1 },
  flags: {},
  parent: { items: new Map([["bag1", { id: "bag1", name: "Test Pack" }]]) },
  ...over,
});
const gearFlags = (gear, extra = {}) => ({ "acks-extras": { gear, ...extra } });
const stateRow = (parent, extra = {}) => lightStateDetail({ parent, flags: {}, ...extra });

t("lightStateOf: the state table, one row per kind of holder", () => {
  const wearable = { slots: ["worn"] };
  const rows = [
    ["the actor itself", { documentName: "Actor" }, "shining", "actor"],
    ["a spell item: its light is cast, never held", lightHolder({ type: "spell", system: {} }), null, undefined],
    ["an ability, which is no goods", lightHolder({ type: "ability", system: {} }), "shining", "item"],
    ["a wearable thing worn", lightHolder({ flags: gearFlags({ ...wearable, wornAt: "worn" }) }), "shining", "worn"],
    ["a wearable thing not worn", lightHolder({ flags: gearFlags(wearable) }), "stowed", "unworn"],
    ["a wearable thing in a container, not worn", lightHolder({ flags: gearFlags(wearable, { containedIn: "bag1" }) }), "stowed", "container"],
    ["a weapon wielded", lightHolder({ type: "weapon", system: { cost: 1, weight6: 1, equipped: true } }), "shining", "worn"],
    ["a weapon put away", lightHolder({ type: "weapon", system: { cost: 1, weight6: 1, equipped: false } }), "stowed", "unworn"],
    ["a thing that cannot be worn, carried loose", lightHolder(), "shining", "carried"],
    ["a thing that cannot be worn, in a container", lightHolder({ flags: { "acks-extras": { containedIn: "bag1" } } }), "stowed", "container"],
  ];
  for (const [label, parent, state, why] of rows) {
    const detail = stateRow(parent);
    assert.equal(detail?.state ?? null, state, `${label}: state`);
    assert.equal(detail?.why, why, `${label}: why`);
    assert.equal(lightStateOf({ parent, flags: {} }), state, `${label}: lightStateOf agrees`);
  }
  assert.equal(stateRow(lightHolder({ flags: { "acks-extras": { containedIn: "bag1" } } })).container, "Test Pack", "a container is named");
  assert.equal(stateRow(lightHolder({ flags: { "acks-extras": { containedIn: "gone" } } })).container, null, "a container that cannot be found is not named");
  assert.equal(lightStateOf(null), "shining", "an effect with no holder is the actor's own");
});

t("lightStateOf: a shuttered light reads shuttered, but a stowed one stays stowed and keeps the shutter", () => {
  const shutter = { flags: { "acks-extras": { [LIGHT_SHUTTER_FLAG]: true } } };
  assert.equal(lightStateOf({ parent: lightHolder(), ...shutter }), "shuttered");
  assert.equal(lightStateDetail({ parent: lightHolder(), ...shutter }).why, "shuttered");
  assert.equal(lightStateOf({ parent: { documentName: "Actor" }, ...shutter }), "shuttered", "an effect on the actor shutters too");
  const inPack = lightHolder({ flags: { "acks-extras": { containedIn: "bag1" } } });
  assert.equal(lightStateOf({ parent: inPack, ...shutter }), "stowed", "stowed wins while it is put away");
  const out = lightHolder();
  assert.equal(lightStateOf({ parent: out, ...shutter }), "shuttered", "taken out, the shutter is still set");
  assert.equal(isLightShuttered({ getFlag: (scope, key) => (scope === "acks-extras" && key === LIGHT_SHUTTER_FLAG ? true : undefined) }), true, "read through getFlag");
  assert.equal(isLightShuttered({ flags: { "acks-extras": { [LIGHT_SHUTTER_FLAG]: "yes" } } }), false, "only true shutters");
});

t("magicLights and effectLight: only a shining light counts, and a spell's is not listed", () => {
  const worn = { slots: ["worn"], wornAt: "worn" };
  const actor = effectActor([
    { id: "e1", bright: "10", dim: "20", parent: lightHolder({ id: "w1", name: "Worn Lamp", flags: gearFlags(worn) }) },
    { id: "e2", bright: "50", dim: "60", shuttered: true },
    { id: "e3", bright: "99", dim: "99", parent: lightHolder({ id: "p1", name: "Packed Lamp", flags: { "acks-extras": { containedIn: "bag1" } } }) },
    { id: "e4", bright: "77", parent: lightHolder({ type: "spell", system: {} }) },
  ]);
  const lights = magicLights(actor);
  assert.deepEqual(lights.map((l) => [l.id, l.state]), [["e1", "shining"], ["e2", "shuttered"], ["e3", "stowed"]], "the spell's effect is not listed");
  assert.equal(lights[0].itemId, "w1");
  assert.equal(lights[2].itemName, "Packed Lamp");
  assert.deepEqual(effectLight(actor), { daylight: 0, bright: 10, dim: 20 }, "the shuttered and the stowed shed nothing, however large");
  assert.deepEqual(shedLight(actor), { daylight: 0, bright: 10, dim: 20, kind: "magic" });
  const dark = effectActor([{ id: "e5", bright: "30", shuttered: true }]);
  assert.deepEqual(effectLight(dark), { daylight: 0, bright: 0, dim: 0 });
  assert.deepEqual(shedLight(dark), { daylight: 0, bright: 0, dim: 0, kind: "flame" }, "nothing shining: no magic kind");
});

t("magicLightChanges: one upgrade per band in band order, a blank for anything but a positive whole figure", () => {
  const keys = [MAGIC_LIGHT_CHANGE_KEYS.daylight, MAGIC_LIGHT_CHANGE_KEYS.bright, MAGIC_LIGHT_CHANGE_KEYS.dim];
  assert.deepEqual(magicLightChanges({}), keys.map((key) => ({ key, type: "upgrade", value: "" })));
  assert.deepEqual(magicLightChanges(), magicLightChanges({}));
  const stated = magicLightChanges({ daylight: 0, bright: 30, dim: null });
  assert.deepEqual(stated.map((c) => c.key), keys);
  assert.deepEqual(stated.map((c) => c.value), ["", "30", ""]);
  assert.deepEqual(magicLightChanges({ daylight: -5, bright: "30", dim: 12 }).map((c) => c.value), ["", "", "12"], "a negative or a non-number is blank");
});

t("magicLightRecord: the changes, and the page flag only when a cite is named", () => {
  const withCite = magicLightRecord({ bands: { bright: 15 }, cite: "RR 1" });
  assert.deepEqual(withCite.changes.map((c) => c.value), ["", "15", ""]);
  assert.deepEqual(withCite.flags, { [MAGIC_LIGHT_CITE_FLAG]: "RR 1" });
  assert.deepEqual(magicLightRecord({ bands: { dim: 9 } }).flags, {});
  assert.deepEqual(magicLightRecord({ cite: "   " }).flags, {});
  assert.deepEqual(magicLightRecord(), { changes: magicLightChanges({}), flags: {} });
});

t("magicLightCite and magicLights: the page rides the effect's flag, and an effect without one reads null", () => {
  assert.equal(magicLightCite({ flags: { "acks-extras": { [MAGIC_LIGHT_CITE_FLAG]: "RR 1" } } }), "RR 1");
  assert.equal(magicLightCite({ getFlag: (scope, key) => (scope === "acks-extras" && key === MAGIC_LIGHT_CITE_FLAG ? "RR 2" : undefined) }), "RR 2");
  assert.equal(magicLightCite({ flags: { "acks-extras": { [MAGIC_LIGHT_CITE_FLAG]: "  " } } }), null);
  assert.equal(magicLightCite({}), null);
  assert.equal(magicLightCite(null), null);
  const lights = magicLights(effectActor([{ id: "e1", bright: "10", cite: "RR 1" }, { id: "e2", bright: "10" }]));
  assert.deepEqual(lights.map((l) => l.cite), ["RR 1", null]);
});

t("writesMagicLight: an effect declares a light by either radius key", () => {
  assert.equal(writesMagicLight({ changes: [{ key: MAGIC_LIGHT_CHANGE_KEYS.dim, value: "" }] }), true);
  assert.equal(writesMagicLight({ changes: [{ key: "system.something" }] }), false);
  assert.equal(writesMagicLight({}), false);
});

/** An effect that records its flag writes, owned by this seat or not. */
const shutterable = ({ owner = true, shuttered = false, parent = lightHolder() } = {}) => {
  const calls = [];
  const effect = {
    isOwner: owner,
    parent,
    flags: shuttered ? { "acks-extras": { [LIGHT_SHUTTER_FLAG]: true } } : {},
    getFlag(scope, key) {
      return this.flags[scope]?.[key];
    },
    async setFlag(scope, key, value) {
      calls.push(["set", scope, key, value]);
      (this.flags[scope] ??= {})[key] = value;
    },
    async unsetFlag(scope, key) {
      calls.push(["unset", scope, key]);
      delete this.flags[scope]?.[key];
    },
  };
  return { effect, calls };
};

await (async () => {
  const mine = shutterable();
  assert.equal(await setLightShutter(mine.effect, true), true);
  assert.deepEqual(mine.calls, [["set", "acks-extras", LIGHT_SHUTTER_FLAG, true]], "it writes the effect's own flag, not `disabled`");
  assert.equal(lightStateOf(mine.effect), "shuttered");
  assert.equal(await setLightShutter(mine.effect, true), false, "setting what is already set writes nothing");
  assert.equal(await setLightShutter(mine.effect, false), true);
  assert.deepEqual(mine.calls.at(-1), ["unset", "acks-extras", LIGHT_SHUTTER_FLAG], "opening clears the flag rather than writing false");
  assert.equal(lightStateOf(mine.effect), "shining");
  const theirs = shutterable({ owner: false });
  assert.equal(await setLightShutter(theirs.effect, true), false, "a seat that does not own the effect writes nothing");
  assert.deepEqual(theirs.calls, []);
  n++;
  console.log("ok - setLightShutter writes only for the effect's owner, and only a change");
})();

t("lightControl: the badge, the tip and the shutter button name the item, and the button is the owner's", () => {
  const owned = lightControl(shutterable().effect, { name: "Test Lamp", bearer: "Test Bearer" });
  assert.equal(owned.state, "shining");
  assert.equal(owned.shining, true);
  assert.equal(owned.canShutter, true);
  assert.equal(owned.badge, "ACKS-LIB.light.state.label.shining");
  assert.equal(owned.stateTip, "ACKS-LIB.light.state.why.carried");
  assert.equal(owned.actionLabel, "ACKS-LIB.light.state.shutter");
  assert.equal(owned.actionAria, "ACKS-LIB.light.state.shutterAria");
  const seen = lightControl(shutterable({ owner: false, shuttered: true }).effect, { name: "Test Lamp" });
  assert.equal(seen.canShutter, false, "an observer is offered no button");
  assert.equal(seen.state, "shuttered");
  assert.equal(seen.actionLabel, "ACKS-LIB.light.state.open", "a shuttered light offers Open");
  const packed = lightControl(shutterable({ parent: lightHolder({ flags: { "acks-extras": { containedIn: "bag1" } } }) }).effect, { name: "Test Lamp" });
  assert.equal(packed.state, "stowed");
  assert.equal(packed.stateTip, "ACKS-LIB.light.state.why.container");
  const lost = lightControl(shutterable({ parent: lightHolder({ flags: { "acks-extras": { containedIn: "gone" } } }) }).effect, { name: "Test Lamp" });
  assert.equal(lost.stateTip, "ACKS-LIB.light.state.why.containerUnnamed", "an unnamed container has its own wording");
  assert.equal(lightControl(shutterable({ parent: lightHolder({ type: "spell", system: {} }) }).effect, { name: "x" }), null, "a spell's effect has no control");
  const formatted = [];
  const prevGame = globalThis.game;
  globalThis.game = { i18n: { has: () => true, format: (key, data) => (formatted.push([key, data]), key) } };
  try {
    lightControl(shutterable({ parent: lightHolder({ flags: { "acks-extras": { containedIn: "bag1" } } }) }).effect, { name: "Test Lamp", bearer: "Test Bearer" });
  } finally {
    if (prevGame === undefined) delete globalThis.game;
    else globalThis.game = prevGame;
  }
  const tip = formatted.find(([key]) => key.endsWith("why.container"));
  assert.deepEqual(tip[1], { name: "Test Lamp", bearer: "Test Bearer", container: "Test Pack" }, "the tip names the item, its bearer and the container");
});

t("light padding: a managed token's light reaches its figure, a hand-set one keeps core's padding", () => {
  // Core's padding, as `Token#getLightRadius` adds it: half the token's side.
  class FakeToken {
    constructor(document) {
      this.document = document;
      this.externalRadius = 25;
    }
    getLightRadius(units) {
      return units === 0 ? 0 : (Math.abs(units) * 10 + this.externalRadius) * Math.sign(units);
    }
    _getLightSourceData() {
      const { light } = this.document;
      return { x: 1, y: 2, dim: this.getLightRadius(light.dim), bright: this.getLightRadius(light.bright), externalRadius: this.externalRadius };
    }
  }
  const doc = (managed) => ({ light: { bright: 4, dim: 9 }, getFlag: (scope, key) => (scope === "acks-extras" && key === "managedLight" ? managed : undefined) });
  const priorFoundry = globalThis.foundry;
  const priorCanvas = globalThis.canvas;
  const priorWrapper = globalThis.libWrapper;
  globalThis.foundry = { ...priorFoundry, canvas: { ...priorFoundry?.canvas, placeables: { ...priorFoundry?.canvas?.placeables, Token: FakeToken } } };
  globalThis.canvas = { ...priorCanvas, dimensions: { distancePixels: 10 } };
  delete globalThis.libWrapper;
  try {
    installTokenLightPaddingPatch();
    const managed = new FakeToken(doc(true))._getLightSourceData();
    assert.equal(managed.dim, 90, "a managed dim radius is the figure in pixels, unpadded");
    assert.equal(managed.bright, 40);
    assert.equal(managed.x, 1, "the rest of core's data stands");
    const byHand = new FakeToken(doc(undefined))._getLightSourceData();
    assert.equal(byHand.dim, 115, "a light set by hand keeps core's padding");
    assert.equal(byHand.bright, 65);
    assert.equal(new FakeToken({ ...doc(true), light: { bright: 0, dim: 0 } })._getLightSourceData().dim, 0, "no light stays none");
    const edited = {
      light: { bright: 4, dim: 9 },
      getFlag: (scope, key) => (key === "managedLight" ? true : key === "managedLightStamp" ? { bright: 5, dim: 9 } : undefined),
    };
    assert.equal(new FakeToken(edited)._getLightSourceData().bright, 65, "a managed light edited by hand since its stamp keeps core's padding");
  } finally {
    globalThis.foundry = priorFoundry;
    globalThis.canvas = priorCanvas;
    if (priorWrapper !== undefined) globalThis.libWrapper = priorWrapper;
  }
  assert.equal(unpaddedRadius(-3, 10), -30, "a negative radius keeps its sign, as core's does");
});

/**
 * A token on a scene measured in `units`, whose update applies what it is
 * handed the way a document does: a nested object merges, a flag path lands in
 * `flags`. `writes` collects every update sent.
 */
const sceneToken = (units, { sight = false } = {}) => {
  const token = {
    parent: { grid: { units } },
    light: { bright: 0, dim: 0, color: null, alpha: 0.5, animation: { type: null } },
    sight: { enabled: sight, range: 0, visionMode: "basic" },
    flags: {},
    writes: [],
    getFlag: (scope, key) => token.flags[`${scope}.${key}`],
    toObject: () => ({ detectionModes: {} }),
    async update(delta) {
      token.writes.push(delta);
      for (const [path, value] of Object.entries(delta)) {
        if (path === "light" || path === "sight") Object.assign(token[path], value);
        else if (path.startsWith("flags.")) token.flags[path.slice("flags.".length)] = value;
      }
    },
  };
  return token;
};

t("token light: a radius is written in the scene's own units, and a second sync writes nothing", () => {
  importLights();
  const lantern = emittedLight([{ type: "lantern", lit: true }]);
  const lanternFeet = { bright: lantern.bright, dim: lantern.dim };
  assert.ok(lanternFeet.bright > 0 && lanternFeet.dim > lanternFeet.bright, "the fixture is a real light");

  for (const [units, perUnit] of [["ft", 1], ["yd", 3], ["yards", 3]]) {
    const token = sceneToken(units);
    applyTokenLight(token, lanternFeet);
    assert.equal(token.light.bright, lanternFeet.bright / perUnit, `${units}: bright is feet over feet-per-unit`);
    assert.equal(token.light.dim, lanternFeet.dim / perUnit, `${units}: dim is feet over feet-per-unit`);
    applyTokenLight(token, lanternFeet);
    assert.equal(token.writes.length, 1, `${units}: the second sync wrote nothing`);
  }

  // A foot-measured scene of 10 ft squares is the figure untouched.
  const ft = sceneToken("ft");
  ft.parent.grid.distance = 10;
  applyTokenLight(ft, lanternFeet);
  assert.deepEqual(ft.writes[0].light, {
    bright: lanternFeet.bright,
    dim: lanternFeet.dim,
    color: "#ff9b47",
    alpha: 0.3,
    animation: { type: "torch", speed: 2, intensity: 3 },
  });

  // An unrecognised or empty unit reads as feet, as everywhere else.
  for (const units of ["leagues", "", undefined]) {
    const odd = sceneToken(units);
    applyTokenLight(odd, lanternFeet);
    assert.equal(odd.light.bright, lanternFeet.bright, `${JSON.stringify(units)} reads as feet`);
  }

  // A 6-mile hex: the bright radius rounds to nothing, the dim one to the step.
  const mi = sceneToken("mi");
  mi.parent.grid.distance = 6;
  applyTokenLight(mi, lanternFeet);
  assert.equal(mi.light.bright, 0);
  assert.equal(mi.light.dim, 0.01, "dim is a few dozen feet of a mile, to the step");
  assert.equal(mi.light.color, "#ff9b47", "a dim radius alone is still a lit source");
  assert.deepEqual(mi.light.animation, { type: "torch", speed: 2, intensity: 3 });
  assert.equal(mi.flags[`acks-extras.managedLight`], true);
  applyTokenLight(mi, lanternFeet);
  assert.equal(mi.writes.length, 1, "mi: the second sync wrote nothing");

  // Dousing it clears the light it set, in the same units, and drops its stamp
  // with core's deletion operator, supplied here for the one write that uses it.
  const priorFoundry = globalThis.foundry;
  class ForcedDeletion {}
  globalThis.foundry = { ...priorFoundry, data: { ...priorFoundry?.data, operators: { ForcedDeletion } } };
  try {
    applyTokenLight(mi, { bright: 0, dim: 0 });
  } finally {
    globalThis.foundry = priorFoundry;
  }
  assert.equal(mi.light.dim, 0);
  assert.equal(mi.light.color, null);
  assert.equal(mi.flags[`acks-extras.managedLight`], false);
  assert.ok(mi.flags[`acks-extras.managedLightStamp`] instanceof ForcedDeletion, "the stamp goes with the light");

  // A radius that rounds to nothing everywhere is no light, and not ours to clear.
  const km = sceneToken("km");
  applyTokenLight(km, { bright: 5, dim: 10 });
  assert.equal(km.writes.length, 0, "a candle on a kilometre grid sheds nothing");
});

t("token light: a hand edit releases the module's light for good, and a light from before the stamp is stamped", () => {
  // Invented radii: what any lit source writes, not a figure of the book's.
  const feet = { bright: 20, dim: 40 };
  const token = sceneToken("ft");
  applyTokenLight(token, feet);
  assert.deepEqual(token.flags["acks-extras.managedLightStamp"], { bright: 20, dim: 40 }, "a lit write stamps its radii");
  assert.equal(isManagedLight(token), true, "and the light is the module's");
  token.light.bright = 7;
  assert.equal(isManagedLight(token), false, "a hand edit reads as the Judge's at once");
  applyTokenLight(token, feet);
  assert.equal(token.light.bright, 7, "the sync leaves the Judge's light");
  assert.equal(token.flags["acks-extras.managedLight"], false, "and releases the flag");
  assert.deepEqual(token.flags["acks-extras.managedLightStamp"], { released: true }, "with a marker that outlasts the sync");
  const writes = token.writes.length;
  applyTokenLight(token, feet);
  applyTokenLight(token, { bright: 0, dim: 0 });
  assert.equal(token.writes.length, writes, "released for good: neither a lit nor a cleared light is written again");

  const old = sceneToken("ft");
  Object.assign(old.light, { bright: 20, dim: 40 });
  old.flags["acks-extras.managedLight"] = true;
  assert.equal(isManagedLight(old), true, "a managed light from before the stamp reads as managed");
  applyTokenLight(old, feet);
  assert.deepEqual(old.writes, [{ "flags.acks-extras.managedLightStamp": { bright: 20, dim: 40 } }], "and the first sync that finds it right stamps it, writing nothing else");
});

t("token light: a magic light is drawn steady, with no tint and no animation", () => {
  const token = sceneToken("ft");
  applyTokenLight(token, { bright: 20, dim: 35, kind: "magic" });
  assert.deepEqual(token.writes[0].light, {
    bright: 20,
    dim: 35,
    color: MAGIC_LIGHT_LOOK.color,
    alpha: 0.3,
    animation: { type: null },
  });
  assert.equal(token.writes[0].light.color, null, "no tint");
  assert.equal(token.flags["acks-extras.managedLight"], true);
  assert.deepEqual(token.flags["acks-extras.managedLightStamp"], { bright: 20, dim: 35 }, "the stamp is the radii alone, as for a flame");
});

t("token light: the radii compare against the stored source, never the prepared light", () => {
  // Preparation can show a radius the document never stored: it is neither already written nor a hand edit.
  const token = sceneToken("ft");
  token._source = { light: { bright: 0, dim: 0 } };
  token.light.bright = 20;
  token.light.dim = 35;
  applyTokenLight(token, { bright: 20, dim: 35 });
  assert.equal(token.writes.length, 1, "a prepared-only match is still written");

  // A stamped, managed light whose prepared radii drifted is not an edit while its source is intact.
  const stamped = sceneToken("ft");
  stamped._source = { light: { bright: 20, dim: 35 } };
  stamped.light.bright = 25;
  stamped.light.dim = 35;
  stamped.flags["acks-extras.managedLight"] = true;
  stamped.flags["acks-extras.managedLightStamp"] = { bright: 20, dim: 35 };
  assert.equal(isManagedLight(stamped), true, "the stored radii still match the stamp");
  applyTokenLight(stamped, { bright: 20, dim: 35 });
  assert.equal(stamped.writes.length, 0, "the stored light is already right, so nothing is written or released");

  // A stored edit still reads as the Judge's, whatever preparation shows.
  stamped._source.light.bright = 3;
  assert.equal(isManagedLight(stamped), false);
});

t("token sight: a range is written in the scene's units and settles", () => {
  const profile = { sightRange: 60, visionMode: "lightless", detection: { lightlessVision: 60 } };
  for (const [units, perUnit] of [["ft", 1], ["yd", 3]]) {
    const token = sceneToken(units, { sight: true });
    applyTokenVision(token, profile);
    assert.equal(token.writes[0].sight.range, 60 / perUnit, `${units}: sight range`);
    assert.equal(token.writes[0].detectionModes.lightlessVision.range, 60 / perUnit, `${units}: detection range`);
    token.sight.range = token.writes[0].sight.range;
    token.sight.visionMode = "lightless";
    token.toObject = () => ({ detectionModes: { lightlessVision: { enabled: true, range: 60 / perUnit }, basicSight: { enabled: false, range: 0 } } });
    applyTokenVision(token, profile);
    assert.equal(token.writes.length, 1, `${units}: the second sync wrote nothing`);
  }
  const mi = sceneToken("mi", { sight: true });
  applyTokenVision(mi, profile);
  assert.equal(mi.writes[0].sight.range, 0.01, "60 ft of a mile, to the step");
  assert.equal(mi.writes[0]["flags.acks-extras.managedVision"].range, 0.01, "the stamp carries the stored figure");
});

/* -------------------------------------------------------------------------- */
/* The detached-member leash.                                                  */
/* -------------------------------------------------------------------------- */

const scene100 = { grid: { size: 100, distance: 5 } }; // 100px = 5 feet

t("oneRoundFeet: one round is the system's combat speed", () => {
  assert.equal(oneRoundFeet({ system: { movementacks: { combat: 40 } } }), 40);
  // No combat speed recorded: exploration ÷ 3, the same split the system uses.
  assert.equal(oneRoundFeet({ system: { movementacks: { exploration: 120 } } }), 40);
  assert.equal(oneRoundFeet(null), 0);
});

t("leashBreach: a scout may range one round ahead, and no further", () => {
  const member = {
    detach: { anchor: { x: 0, y: 0 } },
    actorId: "a",
  };
  const token = { parent: scene100 };
  const actor = { system: { movementacks: { combat: 40 } } };
  // 40' of allowance = 800px at 100px per 5'.
  const at = (px) => leashBreach(member, token, { x: px, y: 0 }, actor);
  assert.equal(at(700), null); // 35' — fine
  assert.equal(at(800), null); // exactly 40' — the limit is inclusive
  assert.ok(at(900)); // 45' — refused
  assert.equal(at(900).allowance, 40);
});

t("leashBreach: nothing to enforce is never a refusal", () => {
  const token = { parent: scene100 };
  const actor = { system: { movementacks: { combat: 40 } } };
  // No anchor (not detached), and an actor whose sheet states no speed at all:
  // both must let the move through rather than invent a limit. An UNSTATED
  // speed is a gap in the data, not a claim of immobility.
  assert.equal(leashBreach({}, token, { x: 9999, y: 0 }, actor), null);
  assert.equal(leashBreach({ detach: { anchor: { x: 0, y: 0 } } }, token, { x: 9999, y: 0 }, {}), null);
});

t("leashBreach: left in place has no leash, but immobile has no licence", () => {
  const token = { parent: scene100 };
  const anchored = { detach: { anchor: { x: 0, y: 0 } } };
  const stuck = { system: { movementacks: { combat: 0, exploration: 0 } } };

  // A member LEFT IN PLACE — a body on the floor, a camp, the parked wagons —
  // is tethered to nothing, and the party may walk clean away.
  assert.equal(leashBreach({ ...anchored, left: true }, token, { x: 99999, y: 0 }, stuck), null);
  assert.equal(leashBreach({ ...anchored, left: true }, token, { x: 99999, y: 0 },
    { system: { movementacks: { combat: 40 } } }), null, "and it outranks any speed they do have");

  // But a member who merely CANNOT move does not thereby move freely: that is
  // the cheese — forcing a speed to zero to slip the tether.
  const frozen = leashBreach(anchored, token, { x: 900, y: 0 }, stuck);
  assert.ok(frozen, "a stated zero speed refuses the move");
  assert.equal(frozen.allowance, 0);
  assert.equal(frozen.immobile, true);
  // Standing still is always allowed, even at zero.
  assert.equal(leashBreach(anchored, token, { x: 0, y: 0 }, stuck), null);
});

/* ---------------------------------------------------------------- */
/*  Item taxonomy — goods, wear slots, and the two worn-state stores  */
/* ---------------------------------------------------------------- */

/** A core-shaped item. `system` decides which family the schema probe reports. */
const mkItem = (type, system = {}, gear = null) => ({
  type,
  system,
  flags: gear ? { "acks-extras": { gear } } : {},
});
const physical = (over = {}) => ({ cost: 0, weight6: 1, ...over });

/** Register the ring place's capacity as an import would (an invented figure), run `fn`, and withdraw it. */
const withRingCapacity = (capacity, fn, priority = T.PRIORITY.WORLD, extra = {}) => {
  T.registerTable({ id: vocab.WEAR_SLOTS_DOC, ...extra, tables: { [vocab.RING_CAPACITY_TABLE]: { capacity } } }, { priority, source: "import" });
  try { return fn(); } finally { T.unregisterTable(vocab.WEAR_SLOTS_DOC, { priority }); }
};

t("wear slots: the vocabulary carries capacity, and the ring place's is the import's", () => {
  assert.equal(withRingCapacity(3, () => vocab.slotCapacity("ring")), 3);
  // Nothing imported: no cap is known, which is neither unlimited nor a number to count against.
  assert.equal(vocab.slotCapacity("ring"), null);
  assert.equal(withRingCapacity("", () => vocab.slotCapacity("ring")), null, "a blank figure is none");
  assert.equal(withRingCapacity(0, () => vocab.slotCapacity("ring")), null, "a figure below one is none");
  assert.equal(withRingCapacity(2.5, () => vocab.slotCapacity("ring")), null, "a figure that is not whole is none");
  assert.equal(vocab.slotCapacity("head"), 1);
  assert.equal(vocab.slotCapacity("worn"), Infinity); // unlimited
  // Different forms hung from one place: a belt, a pouch and a scabbard, a
  // pack beside a bowcase. The one-of-a-form rule caps none of them.
  assert.equal(vocab.slotCapacity("belt"), Infinity);
  assert.equal(vocab.slotCapacity("back"), Infinity);
  // A typo must not silently grant unlimited wear, nor forbid all of it.
  assert.equal(vocab.slotCapacity("elbow"), 1);
  assert.ok(vocab.isWearSlot("mainHand") && !vocab.isWearSlot("elbow"));
  assert.equal(vocab.SLOT.mainHand, "mainHand");
});

t("wear slots: an imported cap says whether it was read from a page, set by the Judge, or is not imported", () => {
  assert.deepEqual(vocab.slotCapacitySource("ring"), { state: "none", cite: null });
  assert.deepEqual(withRingCapacity(3, () => vocab.slotCapacitySource("ring"), T.PRIORITY.WORLD, { source: { pages: "XX 7" } }), { state: "page", cite: "XX 7" });
  assert.deepEqual(withRingCapacity(3, () => vocab.slotCapacitySource("ring"), T.PRIORITY.OVERRIDE), { state: "judge", cite: null });
  // A slot with a figure of its own has no import to account for.
  assert.equal(vocab.slotCapacitySource("head"), null);
  assert.equal(vocab.slotCapacitySource("elbow"), null);
});

/** Register the retrieval lists as an import would (invented words), run `fn`, and withdraw them. */
const withRetrieval = (lists, fn, priority = T.PRIORITY.WORLD, extra = {}) => {
  T.registerTable({ id: vocab.GEAR_ACCESS_DOC, ...extra, tables: { [vocab.RETRIEVAL_TABLE]: lists } }, { priority, source: "import" });
  try { return fn(); } finally { T.unregisterTable(vocab.GEAR_ACCESS_DOC, { priority }); }
};

t("retrieval: the two kinds are ids, and a carrier's side is the import's", () => {
  assert.deepEqual(Object.keys(vocab.ACCESS_COSTS), ["free", "action"]);
  assert.ok(Object.values(vocab.ACCESS_COSTS).every((v) => !("label" in v)), "no English label rides in source");
  assert.deepEqual(vocab.choicesOf(vocab.ACCESS_COSTS), { free: "free", action: "action" });
  const lists = { action: ["crate", "wicker hamper"], free: ["satchel", "ring-bag"] };
  // Nothing imported: no side is guessed.
  assert.equal(vocab.retrievalAccess("Crate"), "");
  withRetrieval(lists, () => {
    assert.equal(vocab.retrievalAccess("Crate"), "action");
    assert.equal(vocab.retrievalAccess("Satchel, Large (holds 3 stone)"), "free");
    assert.equal(vocab.retrievalAccess("Ring-Bag"), "free", "punctuation and case fold away");
    assert.equal(vocab.retrievalAccess("Wicker Hamper"), "action");
    assert.equal(vocab.retrievalAccess("Lantern"), "", "a name the lists do not hold is blank");
    assert.equal(vocab.retrievalAccess(""), "");
    assert.equal(vocab.retrievalAccess(null), "");
  });
});

t("retrieval: the longest listed word wins, and a tie answers blank", () => {
  withRetrieval({ action: ["hip satchel"], free: ["satchel"] }, () => {
    assert.equal(vocab.retrievalAccess("Hip Satchel"), "action", "the longer listed word decides");
    assert.equal(vocab.retrievalAccess("Satchel, Small"), "free");
  });
  withRetrieval({ action: ["satchel"], free: ["satchel"] }, () => {
    assert.equal(vocab.retrievalAccess("Satchel"), "", "the same word on both sides decides nothing");
  });
  withRetrieval({ action: ["satchel"] }, () => {
    assert.equal(vocab.retrievalAccess("Satchel"), "action", "one side may be unread");
    assert.equal(vocab.retrievalAccess("Crate"), "");
  });
  withRetrieval({ action: "satchel", free: null }, () => assert.equal(vocab.retrievalAccess("Satchel"), "", "a malformed list is none"));
});

t("retrieval: the lists say whether they were read from a page, set by the Judge, or are not imported", () => {
  const lists = { action: ["crate"], free: ["satchel"] };
  assert.deepEqual(vocab.retrievalAccessSource(), { state: "none", cite: null });
  assert.deepEqual(withRetrieval(lists, () => vocab.retrievalAccessSource(), T.PRIORITY.WORLD, { source: { pages: "XX 9" } }), { state: "page", cite: "XX 9" });
  assert.deepEqual(withRetrieval(lists, () => vocab.retrievalAccessSource(), T.PRIORITY.OVERRIDE), { state: "judge", cite: null });
  assert.deepEqual(withRetrieval({}, () => vocab.retrievalAccessSource()), { state: "none", cite: null }, "empty lists are none");
});

t("isGoods: coin is goods despite failing the physical schema probe", () => {
  // The system gives `money` no cost and no weight6 — the gap that grew a
  // `|| i.type === "money"` rider at fifteen call sites.
  assert.equal(isGoods(mkItem("money", { coppervalue: 100, quantity: 5 })), true);
  assert.equal(isGoods(mkItem("item", physical())), true);
  assert.equal(isGoods(mkItem("weapon", physical())), true);
  assert.equal(isGoods(mkItem("ability", {})), false);
  assert.equal(isGoods(mkItem("spell", {})), false);
  // A bundle holds uuid references, not a thing — stowing one nests a pointer.
  assert.equal(isGoods(mkItem("bundle", { itemList: [] })), false);
  assert.equal(isStowable, isGoods); // same question, two readable names
});

t("isWearable: core's equipped field OR a declared slot, never a type list", () => {
  // Core answers for weapon/armor…
  assert.equal(isWearable(mkItem("armor", { ...physical(), equipped: false })), true);
  // …and for nothing else, which is the whole problem: a cloak is a plain
  // `item` and cannot carry `equipped` at all.
  assert.equal(isWearable(mkItem("item", physical())), false);
  // The declaration is what makes it wearable.
  assert.equal(isWearable(mkItem("item", physical(), { slots: ["shoulders"] })), true);
  // Rations declare nothing and stay plain goods — the features off, no flag
  // saying so.
  assert.equal(isWearable(mkItem("item", physical(), { slots: [] })), false);
});

await (async () => {
  // A feature reads an unannotated belt's place off its name; lib cannot.
  const belt = { ...mkItem("item", physical()), name: "Leather belt" };
  assert.deepEqual(wearableSlotsOf(belt), [], "nothing registered: lib reads no name");
  assert.equal(canWear(belt), false);
  const worn = [];
  registerWearInference({ slots: (i) => (/belt/i.test(i.name ?? "") ? ["belt", "elbow"] : []), wear: async (i, s) => (worn.push([i.name, s]), true) });
  try {
    assert.deepEqual(wearableSlotsOf(belt), ["belt"], "the inference answers, and an unknown slot drops");
    assert.equal(canWear(belt), true);
    assert.equal(isWearable(belt), false, "isWearable stays the declaration's answer");
    const nowhere = { ...mkItem("item", physical(), { slots: [] }), name: "Belt of nothing" };
    assert.deepEqual(wearableSlotsOf(nowhere), [], "a declaration of nowhere is not overruled by the name");
    assert.equal(await wearAt(belt, "belt"), true);
    assert.deepEqual(worn, [["Leather belt", "belt"]], "an undeclared plain item wears through the inference");
    const declared = { ...mkItem("item", physical(), { slots: ["belt"] }), name: "Sash", update: async () => {} };
    await wearAt(declared, "belt");
    assert.equal(worn.length, 1, "a declared item wears through setWorn, not the inference");
  } finally {
    registerWearInference(null);
  }
  n++;
  console.log("ok - wearableSlotsOf/canWear/wearAt read a registered inference only where nothing is declared");
})();

t("slotsOf: an unknown slot degrades to fewer slots, never an undrawable one", () => {
  assert.deepEqual(slotsOf(mkItem("item", physical(), { slots: ["belt", "elbow"] })), ["belt"]);
  assert.deepEqual(slotsOf(mkItem("item", physical())), []);
  assert.deepEqual(slotsOf(mkItem("item", physical(), { slots: "belt" })), []); // not an array
});

t("isWorn reads whichever store the type uses", () => {
  // Core's field, where core has one.
  assert.equal(isWorn(mkItem("armor", { ...physical(), equipped: true })), true);
  assert.equal(isWorn(mkItem("armor", { ...physical(), equipped: false })), false);
  // The gear model, where it does not. Gating on `system.equipped` alone —
  // which is what containers.mjs and locks.mjs do today — answers false here
  // and leaves the harness and glove rules permanently inert.
  const cloak = mkItem("item", physical(), { slots: ["shoulders"], wornAt: "shoulders" });
  assert.equal(isWorn(cloak), true);
  assert.equal(isWorn(mkItem("item", physical(), { slots: ["shoulders"] })), false);
});

t("capacity: any gear may hold things, not only recognised containers", () => {
  // A coat with hidden pockets. Capacity lived inside the container record, so
  // only items annotated as carrying devices could have one at all.
  const coat = mkItem("item", { ...physical(), subtype: "clothing" }, { slots: ["worn"], capacity: 0.5 });
  assert.equal(capacityOf(coat), 0.5);
  assert.equal(holdsGear(coat), true);
  // Nothing stated is null, and null is not 0: 0 is a container of unstated
  // size, which never warns, while null holds nothing at all.
  const rock = mkItem("item", physical());
  assert.equal(capacityOf(rock), null);
  assert.equal(holdsGear(rock), false);
  const vague = mkItem("item", physical(), { capacity: 0 });
  assert.equal(capacityOf(vague), 0);
  assert.equal(holdsGear(vague), true);
});

t("capacity: a capacity under the container flag still answers", () => {
  // `flags.acks-extras.container.capacity` is read as a fallback beneath the
  // gear home.
  const legacy ={ type: "item", system: physical(), flags: { "acks-extras": { container: { capacity: 4 } } } };
  assert.equal(capacityOf(legacy), 4);
  assert.equal(holdsGear(legacy), true);
  // The gear home wins where both exist.
  const both = { type: "item", system: physical(), flags: { "acks-extras": { container: { capacity: 4 }, gear: { capacity: 2 } } } };
  assert.equal(capacityOf(both), 2);
});

t("declaresSlots: 'nowhere' and 'never annotated' are different answers", () => {
  // Both give slotsOf() an empty list, so only this can tell them apart — and
  // every name-heuristic fallback gates on it, so a Judge's deliberate "this
  // sits nowhere" is not undone by the item's name.
  assert.equal(declaresSlots(mkItem("item", physical())), false);
  assert.equal(declaresSlots(mkItem("item", physical(), { slots: [] })), true);
  assert.equal(declaresSlots(mkItem("item", physical(), { slots: ["belt"] })), true);
});

t("wornSlotOf: a slot the item no longer declares reads as not worn there", () => {
  const ok = mkItem("item", physical(), { slots: ["feet"], wornAt: "feet" });
  assert.equal(wornSlotOf(ok), "feet");
  // An edit removed the slot but left the state behind.
  const stale = mkItem("item", physical(), { slots: ["belt"], wornAt: "feet" });
  assert.equal(wornSlotOf(stale), null);
});

t("slot use: magic counts by form, armour and weapons by the place, clothing not at all", () => {
  // The markets feature's declaration is one way to be magic.
  const magic = (slot) => ({ ...mkItem("item", physical(), { slots: [slot], wornAt: slot }), flags: { "acks-extras": { gear: { slots: [slot], wornAt: slot }, markets: { magic: true } } } });
  const ring = () => magic("ring");
  const actor = { items: [ring(), ring(), ring()] };
  assert.equal(itemsInSlot(actor, "ring").length, 3);
  // The ring place's cap is the registered one (an invented three here).
  assert.equal(withRingCapacity(3, () => slotOverfilled(actor, "ring")), false);
  actor.items.push(ring());
  assert.equal(withRingCapacity(3, () => slotOverfilled(actor, "ring")), true, "one magic ring past the registered cap overfills");
  assert.deepEqual(withRingCapacity(3, () => slotUse("ring", actor.items)), { equip: 0, magic: 4, cap: 3, used: 4, full: true });
  // Nothing imported: the count stands, the cap is null, and the place is never full.
  assert.deepEqual(slotUse("ring", actor.items), { equip: 0, magic: 4, cap: null, used: 4, full: false });
  assert.equal(slotOverfilled(actor, "ring"), false, "an unknown cap is never full");
  // Three plain rings are jewellery.
  const plain = { items: Array.from({ length: 3 }, () => mkItem("item", physical(), { slots: ["ring"], wornAt: "ring" })) };
  assert.equal(withRingCapacity(2, () => slotOverfilled(plain, "ring")), false);
  // A coif under a helm takes no room; a second helm does; a magic circlet over both is still fine.
  const helm = () => mkItem("armor", { ...physical(), equipped: true, type: "light" }, { slots: ["head"], wornAt: "head" });
  const coif = () => mkItem("item", { ...physical(), subtype: "clothing" }, { slots: ["head"], wornAt: "head" });
  assert.deepEqual(slotUse("head", [helm(), coif()]), { equip: 1, magic: 0, cap: 1, used: 1, full: false });
  assert.equal(slotUse("head", [helm(), helm()]).full, true);
  assert.deepEqual(slotUse("head", [helm(), coif(), magic("head")]), { equip: 1, magic: 1, cap: 1, used: 1, full: false });
  assert.equal(slotUse("head", [magic("head"), magic("head")]).full, true, "two magic of one form");
  // An unlimited slot caps neither, however much is worn.
  const clothes = { items: Array.from({ length: 9 }, () => mkItem("item", physical(), { slots: ["worn"], wornAt: "worn" })) };
  assert.equal(slotOverfilled(clothes, "worn"), false);
  assert.equal(slotUse("belt", [helm(), helm(), magic("belt"), magic("belt")]).full, false);
});

t("isMagical: the markets declaration or a magical variation inside the item", () => {
  const plain = { id: "p", type: "weapon", system: { cost: 0, weight6: 6 }, flags: {} };
  assert.equal(isMagical(plain), false);
  const declared = { ...plain, flags: { "acks-extras": { markets: { magic: true } } } };
  assert.equal(isMagical(declared), true);
  // A variation is a document inside the item, found through its parent's collection.
  const parent = { items: [] };
  const sword = { ...plain, id: "sw", parent };
  const glamour = { id: "v1", type: "acks-extras.variation", system: { key: "magical.glow", kind: "magical" }, flags: { "acks-extras": { containedIn: "sw" } } };
  const finish = { id: "v2", type: "acks-extras.variation", system: { key: "masterwork.blade", kind: "quality" }, flags: { "acks-extras": { containedIn: "sw" } } };
  parent.items = [sword, finish];
  assert.equal(isMagical(sword), false, "a masterwork finish is not magic");
  parent.items = [sword, finish, glamour];
  assert.equal(isMagical(sword), true);
});

t("reliefOf: the harness's own figure, or null when unstated", () => {
  assert.equal(reliefOf(mkItem("item", physical(), { slots: ["belt"], relief: 1 })), 1);
  assert.equal(reliefOf(mkItem("item", physical(), { slots: ["belt"], relief: 0.5 })), 0.5);
  assert.equal(reliefOf(mkItem("item", physical(), { slots: ["belt"] })), null);
  assert.equal(reliefOf(mkItem("item", physical())), null);
});

/* ------------------- selection vocabularies ------------------- */

const abilityWith = (defId, name = "X") => ({ name, flags: { "acks-extras": { cookbook: { id: defId } } } });

t("an ability's own vocabulary wins over its category's", () => {
  // Weapon Focus and Combat Trickery are both category `proficiency`, so a
  // category-keyed vocabulary alone cannot tell them apart.
  const focus = vocab.selectionVocabFor(abilityWith("def.prof.weaponFocus"), "proficiency");
  const trickery = vocab.selectionVocabFor(abilityWith("def.prof.combatTrickery"), "proficiency");
  assert.ok(focus.swordsdaggers && !focus.disarm);
  assert.ok(trickery.disarm && !trickery.swordsdaggers);
});

t("an OPEN family ships EMPTY — its entries are read and registered, never coded", () => {
  // The rule this pins: a shortlist of crafts or professions is a list out of a
  // book. Shipping "a few examples" is shipping a value read off a page, so the
  // only thing in the repo is the fact that the family is open.
  for (const slug of ["artcraft", "profession", "labor", "performance"]) {
    const family = vocab.SELECTION_VOCAB_BY_ABILITY[slug];
    assert.equal(vocab.isOpenVocab(family), true, `${slug} is open`);
    assert.deepEqual(Object.keys(family), ["open"], `${slug} carries no entry of its own`);
  }
  const bare = vocab.selectionVocabFor(abilityWith("def.prof.profession"), "proficiency");
  assert.deepEqual(bare, {}, "and offers nothing until a world fills it");
});

t("a world's registered entries fill an OPEN family and never a closed one", () => {
  T.registerTable(
    {
      id: vocab.SELECTION_VOCAB_DOC,
      // Deliberately invented keys: a test fixture is a repo file too.
      tables: {
        profession: { myKey: { label: "My Trade" } },
        // A closed family is offered the same registration and must ignore it:
        // a sixth fighting style would light no mechanic.
        fightingstylespecialization: { myStyle: { label: "My Style" } },
      },
    },
    { priority: T.PRIORITY.WORLD },
  );
  try {
    const prof = vocab.selectionVocabFor(abilityWith("def.prof.profession"), "proficiency");
    assert.deepEqual(Object.keys(prof), ["myKey"], "the world's entry is the whole list");

    const styles = vocab.selectionVocabFor(abilityWith("def.prof.fightingStyleSpecialization"), "proficiency");
    assert.equal(styles.myStyle, undefined, "a closed family stays closed");
    assert.equal(Object.keys(styles).length, 5);
  } finally {
    T.unregisterTable(vocab.SELECTION_VOCAB_DOC, { priority: T.PRIORITY.WORLD });
  }
  assert.deepEqual(vocab.selectionVocabFor(abilityWith("def.prof.profession"), "proficiency"), {});
});

t("an ability with no vocabulary of its own falls back to its category's", () => {
  const byCategory = vocab.selectionVocabFor(abilityWith("def.prof.somethingElse"), "fightingStyle");
  assert.deepEqual(Object.keys(byCategory), Object.keys(vocab.SELECTION_VOCAB.fightingStyle));
  assert.equal(vocab.selectionVocabFor(abilityWith("def.prof.somethingElse"), "proficiency"), null);
});

t("a template's own phrasing lands on the pick the mechanics read", () => {
  // The importer writes a template cell's parenthesized selection verbatim
  // (a fighting-style specialization cell with its style in brackets, RR p25), so the shortlist has to
  // recognise it rather than leave it in free text where nothing matches it.
  const styles = vocab.SELECTION_VOCAB_BY_ABILITY.fightingstylespecialization;
  assert.equal(vocab.matchSelectionKey(styles, "weapon & shield"), "weaponshield");
  assert.equal(vocab.matchSelectionKey(styles, "2-handed weapon"), "twohanded");
  assert.equal(vocab.matchSelectionKey(styles, "Two Weapon"), "dual");
  assert.equal(vocab.matchSelectionKey(styles, "Missile Weapon"), "missile");
  const focus = vocab.SELECTION_VOCAB_BY_ABILITY.weaponfocus;
  assert.equal(vocab.matchSelectionKey(focus, "Swords"), "swordsdaggers");
});

t("a pick naming one entry outright is never claimed by another's substring", () => {
  const options = { zorb: { label: "Zorbs" }, crosszorb: { label: "Crosszorbs" } };
  // "crosszorb" contains "zorb"; the exact pass has to run over the WHOLE
  // vocabulary before any loose match, or order decides the answer.
  assert.equal(vocab.matchSelectionKey(options, "crosszorb"), "crosszorb");
  assert.equal(vocab.matchSelectionKey(options, "zorb"), "zorb");
});

t("a registered provider answers an ability's vocabulary, and no static copy of Martial Training remains", () => {
  assert.equal(vocab.SELECTION_VOCAB_BY_ABILITY.martialtraining, undefined);
  const item = abilityWith("def.prof.zorbTraining");
  assert.equal(vocab.hasSelectionProvider(item), false);
  assert.equal(vocab.selectionVocabFor(item, "proficiency"), null);
  let live = { one: { label: "One" } };
  vocab.registerSelectionVocab("zorbtraining", () => live);
  try {
    assert.equal(vocab.hasSelectionProvider(item), true);
    assert.deepEqual(vocab.selectionVocabFor(item, "proficiency"), { one: { label: "One" } });
    live = { two: { label: "Two" } };
    assert.deepEqual(Object.keys(vocab.selectionVocabFor(item, "proficiency")), ["two"], "read at every call");
    live = null;
    assert.deepEqual(vocab.selectionVocabFor(item, "proficiency"), {}, "a provider with nothing is an empty vocabulary");
    // The provider wins over the registry and the category's own.
    assert.deepEqual(vocab.selectionVocabFor(item, "fightingStyle"), {});
  } finally {
    vocab.registerSelectionVocab("zorbtraining", null);
  }
  assert.equal(vocab.hasSelectionProvider(item), false);
});

t("a pick the shortlist does not name stays free text", () => {
  // Open families are shortlists: a craft nobody printed is still a valid pick,
  // and a cleared selection must always be typeable by hand.
  const craft = vocab.SELECTION_VOCAB_BY_ABILITY.artcraft;
  assert.equal(vocab.matchSelectionKey(craft, "Woodcarving"), null);
  assert.equal(vocab.matchSelectionKey(craft, ""), null);
  assert.equal(vocab.matchSelectionKey(craft, "a"), null);
});

t("weapon proficiency: every box is a grant token, and the family carries the whole grammar", () => {
  const weapons = vocab.SELECTION_VOCAB.weaponProficiency;
  const keys = vocab.selectionOptions(weapons).map(([k]) => k);
  assert.ok(!keys.includes("exact"), "a meta key is not a box");
  for (const k of ["all", "missile:all", "melee:tiny", "melee:small", "melee:medium", "melee:large", "axe", "sworddagger", "flailhammermace", "spearpolearm", "bowcrossbow", "other"]) {
    assert.ok(keys.includes(k), `${k} is offered`);
  }
  // The phrasings a class spread or a Judge writes land on the box the grammar reads.
  assert.equal(vocab.matchSelectionKey(weapons, "all missile weapons"), "missile:all");
  assert.equal(vocab.matchSelectionKey(weapons, "missile:all"), "missile:all");
  assert.equal(vocab.matchSelectionKey(weapons, "tiny melee weapons"), "melee:tiny");
  assert.equal(vocab.matchSelectionKey(weapons, "medium"), "melee:medium");
  assert.equal(vocab.matchSelectionKey(weapons, "melee:large"), "melee:large");
  assert.equal(vocab.matchSelectionKey(weapons, "all weapons"), "all");
  assert.equal(vocab.matchSelectionKey(weapons, "swordDagger"), "sworddagger");
  assert.equal(vocab.matchSelectionKey(weapons, "Spears & Pole Arms"), "spearpolearm");
  assert.equal(vocab.matchSelectionKey(weapons, "Maces, Flails & Hammers"), "flailhammermace");
});

t("weapon proficiency: a single named weapon is never widened to its group", () => {
  const weapons = vocab.SELECTION_VOCAB.weaponProficiency;
  // A restricted list names weapons one at a time; a group is written in the plural.
  assert.equal(vocab.matchSelectionKey(weapons, "dagger"), null);
  assert.equal(vocab.matchSelectionKey(weapons, "sword"), null);
  assert.equal(vocab.matchSelectionKey(weapons, "long bow"), null);
  assert.equal(vocab.matchSelectionKey(weapons, "sling"), null);
  assert.equal(vocab.matchSelectionKey(weapons, "swords"), "sworddagger");
  // No weapon's name is a member of a class here: the imported rows place a named weapon.
  assert.equal(vocab.matchSelectionKey(weapons, "slings"), null);
  assert.equal(vocab.matchSelectionKey(weapons, "other weapons"), "other");
  // Nor does a compound reach `all` by substring, whatever the entry order.
  assert.equal(vocab.matchSelectionKey(weapons, "tiny and small melee weapons"), null);
  assert.equal(
    vocab.nameWithSelections("Weapons", ["missile:all", "melee:tiny", "dagger"], weapons),
    "Weapons (All missile weapons, Tiny melee, dagger)",
  );
});

t("the (spec) suffix is derived from the pick, and replaced rather than stacked", () => {
  const styles = vocab.SELECTION_VOCAB_BY_ABILITY.fightingstylespecialization;
  // A template's own phrasing arrives written the way the shortlist names it.
  assert.equal(
    vocab.nameWithSelections("Fighting Style Specialization", ["weapon & shield"], styles),
    "Fighting Style Specialization (Weapon & Shield)",
  );
  // Re-picking replaces the suffix; it never grows a second parenthesis.
  assert.equal(
    vocab.nameWithSelections("Fighting Style Specialization (Weapon & Shield)", ["missile"], styles),
    "Fighting Style Specialization (Missile)",
  );
  // Clearing every pick takes the suffix off again.
  assert.equal(
    vocab.nameWithSelections("Fighting Style Specialization (Missile)", [], styles),
    "Fighting Style Specialization",
  );
  // A pick the shortlist does not name is written as it was typed.
  assert.equal(
    vocab.nameWithSelections("Art/Craft", ["Woodcarving"], vocab.SELECTION_VOCAB_BY_ABILITY.artcraft),
    "Art/Craft (Woodcarving)",
  );
});

t("abilitySlug reads the cookbook id, else the name without its pick suffix", () => {
  assert.equal(vocab.abilitySlug(abilityWith("def.prof.weaponFocus")), "weaponfocus");
  assert.equal(vocab.abilitySlug({ name: "Weapon Focus (Swords)" }), "weaponfocus");
});

// --- UI preset: the default-sheet ladder ---------------------------------

t("the ladder tries the preferred rung, then extras, core, foundry", () => {
  assert.deepEqual(rungOrder(UI_PRESET.extras), ["extras", "core", "foundry"]);
  assert.deepEqual(rungOrder(UI_PRESET.core), ["core", "extras", "foundry"]);
  assert.deepEqual(rungOrder(UI_PRESET.foundry), ["foundry", "extras", "core"]);
  assert.equal(presetLook(UI_PRESET.foundry), "core");
  assert.equal(presetLook(UI_PRESET.core), "book");
  assert.equal(presetLook(UI_PRESET.extras), "book");
});

t("withoutLadderPins drops the pins naming a ladder sheet, keeps a stranger's, and leaves the stored value alone", () => {
  const rungOf = (id) => (id.startsWith("acks-extras.") ? "extras" : id.startsWith("acks.") ? "core" : null);
  const stored = { Actor: { character: "acks-extras.AcksCharacterSheet", monster: "acks.AcksActorSheetMonster", "acks-extras.party": "other.PartyBoard" }, Item: {}, Scene: { base: "acks-extras.Whatever" } };
  const { stored: out, unpinned } = withoutLadderPins(stored, rungOf, ["Actor", "Item"]);
  assert.equal(unpinned, true);
  assert.deepEqual(out, { Actor: { "acks-extras.party": "other.PartyBoard" }, Item: {}, Scene: { base: "acks-extras.Whatever" } });
  assert.equal(stored.Actor.character, "acks-extras.AcksCharacterSheet");
  assert.deepEqual(withoutLadderPins({ Actor: { character: "other.Sheet" } }, rungOf, ["Actor", "Item"]), { stored: { Actor: { character: "other.Sheet" } }, unpinned: false });
  assert.deepEqual(withoutLadderPins(undefined, rungOf, ["Actor"]), { stored: {}, unpinned: false });
});

t("chooseDefault falls through to a rung with a sheet, keeps a rung's own choice, stands down for a stranger", () => {
  const character = [
    { id: "acks.AcksActorSheetCharacter", rung: "core", default: false },
    { id: "acks-extras.AcksCharacterSheet", rung: "extras", default: true },
  ];
  assert.equal(chooseDefault(character, UI_PRESET.extras), "acks-extras.AcksCharacterSheet");
  assert.equal(chooseDefault(character, UI_PRESET.core), "acks.AcksActorSheetCharacter");
  // Foundry registers no character sheet: the foundry preset lands on this module's.
  assert.equal(chooseDefault(character, UI_PRESET.foundry), "acks-extras.AcksCharacterSheet");

  // Two extras sheets for monsters. The lib declared the card its default, and
  // that choice survives the flag moving to the system's sheet and back.
  const monster = [
    { id: "acks.AcksActorSheetMonster", rung: "core", default: false },
    { id: "acks-extras.FullMonsterSheet", rung: "extras", default: false },
    { id: "acks-extras.FollowerCardSheet", rung: "extras", default: true },
  ];
  const declared = declaredDefaults(monster);
  assert.deepEqual(declared, { extras: "acks-extras.FollowerCardSheet" });
  const moved = monster.map((s) => ({ ...s, default: s.rung === "core" }));
  assert.equal(chooseDefault(moved, UI_PRESET.extras, declared), "acks-extras.FollowerCardSheet");
  assert.equal(chooseDefault(moved, UI_PRESET.core, declared), "acks.AcksActorSheetMonster");

  // A type only this module gives a sheet is the same under every preset.
  const party = [{ id: "acks-extras.PartySheet", rung: "extras", default: true }];
  for (const p of Object.values(UI_PRESET)) assert.equal(chooseDefault(party, p), "acks-extras.PartySheet");

  // A third-party sheet holding the default is left standing.
  const foreign = [...character.map((s) => ({ ...s, default: false })), { id: "other.Sheet", rung: null, default: true }];
  assert.equal(chooseDefault(foreign, UI_PRESET.extras), null);

  // A sheet that cannot be a default is never chosen; nothing registered, no say.
  const noDefault = [
    { id: "acks-extras.X", rung: "extras", default: false, canBeDefault: false },
    { id: "acks.Y", rung: "core", default: true },
  ];
  assert.equal(chooseDefault(noDefault, UI_PRESET.extras), "acks.Y");
  assert.equal(chooseDefault([], UI_PRESET.extras), null);
});

t("a sub-type this module defines stays on this module's sheet under every preset", () => {
  // The system registers its item sheet for EVERY Item type, this module's
  // sub-types included, so without the type the core preset picks it — and it
  // throws on a type it has no details partial for, which is a window that
  // never opens rather than a different-looking one.
  const trap = [
    { id: "acks.AcksItemSheetV2", rung: "core", default: false },
    { id: "acks-extras.TrapSheet", rung: "extras", default: true },
  ];
  for (const p of Object.values(UI_PRESET)) {
    assert.equal(chooseDefault(trap, p, {}, "acks-extras.trap"), "acks-extras.TrapSheet");
  }
  // A system type is untouched by the rule and still follows the preset.
  assert.equal(chooseDefault(trap, UI_PRESET.core, {}, "weapon"), "acks.AcksItemSheetV2");
});

t("abilityMod, enteredScore and attributeModifier: a monster's entered score gives the system's modifier, a blank gives none, a character keeps its sheet's", () => {
  const had = globalThis.CONFIG;
  const monster = (scores) => ({ type: "monster", system: {}, getFlag: (scope, key) => (scope === "acks-extras" && key === "extras" ? { scores } : undefined) });
  const character = { type: "character", system: { scores: { con: { value: 12, mod: 4 } } }, getFlag: () => undefined };
  try {
    globalThis.CONFIG = undefined;
    assert.equal(attributeModifier(14), null, "no CONFIG, no answer");
    globalThis.CONFIG = { Actor: { dataModels: { character: {} } } };
    assert.equal(attributeModifier(14), null, "no table, no answer");
    // An invented table that, like the system's, reads its own class through `this`.
    const table = { shift: 7, getAttributeModifier(score) { return score >= 14 ? this.shift : score <= 5 ? -this.shift : 0; } };
    globalThis.CONFIG = { Actor: { dataModels: { character: table } } };
    assert.deepEqual([attributeModifier(14), attributeModifier(9), attributeModifier(4)], [7, 0, -7]);
    table.getAttributeModifier = () => "none";
    assert.equal(attributeModifier(14), null, "a table that answers no number gives none");
    table.getAttributeModifier = function (score) { return score >= 14 ? this.shift : 0; };

    assert.equal(enteredScore(monster({ con: 14 }), "con"), 14);
    for (const blank of [null, undefined, "", 0, -3, 12.5, "x"]) assert.equal(enteredScore(monster({ con: blank }), "con"), null, `${JSON.stringify(blank)} is no entered score`);
    assert.equal(enteredScore(monster({}), "con"), null);
    assert.equal(enteredScore({ type: "monster", system: {} }, "con"), null, "a monster with no flag reader");
    assert.equal(enteredScore({ ...character, getFlag: () => ({ scores: { con: 14 } }) }, "con"), null, "only a monster's flag is read");

    assert.equal(abilityMod(monster({ con: 14 }), "con"), 7, "the entered score's modifier");
    assert.equal(abilityMod(monster({ con: 9 }), "con"), 0);
    assert.equal(abilityMod(monster({ str: 14 }), "con"), 0, "another score's field is not this one's");
    assert.equal(abilityMod(monster({}), "con"), 0, "a blank is the default specimen");
    assert.equal(abilityMod({ ...monster({}), system: { scores: { con: { mod: 5 } } } }, "con"), 0, "a monster's sheet modifier is not read");
    globalThis.CONFIG = undefined;
    assert.equal(abilityMod(monster({ con: 14 }), "con"), 0, "where the system gives no table the entered score adds nothing");
    assert.equal(abilityMod(character, "con"), 4, "a character reads its sheet's modifier");
    assert.equal(abilityMod(character, "str"), 0);
    assert.equal(abilityMod(null, "str"), 0);
  } finally {
    globalThis.CONFIG = had;
  }
});

t("hdFormula writes the rating as core's roll formula, and monsterHd reads it back", () => {
  assert.equal(hdFormula({ count: 2, dieType: 8 }), "2d8");
  assert.equal(hdFormula({ count: 3, dieType: 8, bonus: 1 }), "3d8+1");
  assert.equal(hdFormula({ count: 4, dieType: 8, bonus: -2 }), "4d8-2");
  assert.equal(hdFormula({ count: 0.5, dieType: 8 }), "1d4", "a fraction of one die scales the die");
  assert.equal(hdFormula({ count: 0.1, dieType: 8 }), "1d2", "never below d2");
  assert.equal(hdFormula({ count: 2 }), "2d8", "no die type is the monster d8");
  assert.equal(hdFormula({ count: null }), null);
  assert.equal(hdFormula({ count: 0 }), null);
  assert.equal(hdFormula(), null);
  for (const hd of [{ count: 2, dieType: 8 }, { count: 3, dieType: 8, bonus: 1 }, { count: 0.5, dieType: 8 }, { count: 0.25, dieType: 8 }]) {
    const back = monsterHd({ system: { hp: { hd: hdFormula(hd) } } });
    assert.equal(back, hd.count, `round trip ${JSON.stringify(hd)} — a scaled die reads back as the fraction it stands for`);
  }
});

t("monsterHitDice reads the rating and its bonus whichever way the field was written", () => {
  const read = (hd) => monsterHitDice({ system: { hp: { hd } } });
  assert.deepEqual(read("3d8+1"), { count: 3, bonus: 1 });
  assert.deepEqual(read("1d8-1"), { count: 1, bonus: -1 }, "one die with a penalty keeps the penalty");
  assert.deepEqual(read("1d4"), { count: 0.5, bonus: 0 }, "a d4 is half a d8");
  assert.deepEqual(read("1d2"), { count: 0.25, bonus: 0 });
  assert.deepEqual(read("2d4"), { count: 2, bonus: 0 }, "only a single scaled die is a fraction");
  assert.deepEqual(read("1/2"), { count: 0.5, bonus: 0 });
  assert.deepEqual(read("2+1"), { count: 2, bonus: 1 });
  assert.deepEqual(read(4), { count: 4, bonus: 0 });
  assert.deepEqual(read("d8"), { count: 0, bonus: 0 }, "no leading rating is no rating");
  assert.deepEqual(read(""), { count: 0, bonus: 0 });
});

// --- roll dialog and chat audience ----------------------------------------

const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
/** Stand Foundry globals in; the returned function puts back whatever was there before. */
const swapGlobals = (globals) => {
  const prev = Object.fromEntries(Object.keys(globals).map((k) => [k, globalThis[k]]));
  Object.assign(globalThis, globals);
  return () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  };
};
/** Run a synchronous `fn` with Foundry globals stood in. */
const withGlobals = (globals, fn) => {
  const restore = swapGlobals(globals);
  try {
    return fn();
  } finally {
    restore();
  }
};
const i18n = {
  localize: (k) => lang[k] ?? k,
  format: (k, data) => (lang[k] ?? k).replace(/\{(\w+)\}/g, (_m, name) => String(data?.[name] ?? "")),
};
const d20 = (result) => ({ faces: 20, results: [{ result }], total: result });

t("situationalTerm writes a signed, labelled term, and nothing for no modifier", () =>
  withGlobals({ game: { i18n } }, () => {
    assert.equal(situationalTerm(2), " + 2[Situational]");
    assert.equal(situationalTerm(-3), " - 3[Situational]");
    assert.equal(situationalTerm(2.7), " + 2[Situational]", "whole numbers only");
    for (const none of [0, "", null, undefined, "abc"]) assert.equal(situationalTerm(none), "");
  }));

t("skipDialogFor: the caller's explicit true, or the system's skip key held on the event", () =>
  withGlobals({ game: { settings: { get: (ns, key) => (ns === "acks" && key === "skip-dialog-key" ? "ctrlKey" : undefined) } } }, () => {
    assert.equal(skipDialogFor({ ctrlKey: true }), true);
    assert.equal(skipDialogFor({ shiftKey: true }), false, "only the key the system names");
    assert.equal(skipDialogFor(null, true), true);
    assert.equal(skipDialogFor(undefined, undefined), false, "no event and no request shows the dialog");
    globalThis.game.settings.get = () => { throw new Error("not registered"); };
    assert.equal(skipDialogFor({ ctrlKey: true, shiftKey: true }), false, "no system setting, no skip key");
  }));

t("auditOf reads the natural die back out of a plain sum", () => {
  const roll = { terms: [d20(14), { operator: "+" }, { number: 2, flavor: "Situational" }, { operator: "-" }, { number: 3, options: { flavor: "Str" } }], total: 13 };
  assert.deepEqual(auditOf(roll), { natural: 14, terms: [{ value: 2, label: "Situational" }, { value: -3, label: "Str" }], total: 13 });
  assert.equal(auditOf({ terms: [d20(9)], total: 9 }), null, "bare dice have nothing to audit");
  assert.equal(auditOf({ terms: [d20(9), { operator: "+" }, d20(4)], total: 13 }), null, "two dice terms are not one natural");
  assert.equal(auditOf({ terms: [d20(9), { operator: "*" }, { number: 2 }], total: 18 }), null, "only a sum");
  assert.equal(auditOf({ terms: [d20(9), { operator: "+" }, { roll: {} }], total: 9 }), null, "an unknown term");
  assert.equal(auditOf(null), null);
});

t("auditLine prints the audit with a true minus sign", () =>
  withGlobals({ game: { i18n } }, () => {
    const roll = { terms: [d20(14), { operator: "+" }, { number: 2, flavor: "Situational" }, { operator: "-" }, { number: 3 }], total: 13 };
    assert.equal(auditLine(roll), "Natural 14 + 2 (Situational) − 3 = 13");
    assert.equal(auditLine({ terms: [d20(9)], total: 9 }), "");
  }));

t("judgesAndOwners: every GM, then each other user who owns the document", () => {
  const users = [{ id: "g1", isGM: true }, { id: "p1", isGM: false }, { id: "p2", isGM: false }];
  withGlobals({ game: { users } }, () => {
    const doc = { testUserPermission: (u, level) => level === "OWNER" && (u.id === "p1" || u.id === "g1") };
    assert.deepEqual(gmIds(), ["g1"]);
    assert.deepEqual(judgesAndOwners(doc), ["g1", "p1"], "a GM who owns it is listed once");
    assert.deepEqual(judgesAndOwners(null), ["g1"], "no document, the GMs alone");
  });
});

t("elementOf: an element as it stands, a wrapper's first element, and nothing else", () => {
  const root = { nodeType: 1 };
  assert.equal(elementOf(root), root);
  assert.equal(elementOf([root]), root, "an array wrapper");
  assert.equal(elementOf({ 0: root, length: 1, jquery: "3.7.1" }), root, "a jQuery wrapper");
  // A form indexes its own controls, and its first control is an element too.
  const form = { nodeType: 1, 0: { nodeType: 1 }, length: 1 };
  assert.equal(elementOf(form), form, "a form root comes back whole");
  const nothing = [null, undefined, "", "div", 7, {}, [], [null], [{}], { nodeType: 3 }, { nodeType: 11 }, [{ nodeType: 3 }]];
  for (const target of nothing) assert.equal(elementOf(target), null, JSON.stringify(target) ?? "undefined");
});

t("elementOf: an element another window's document built is still an element", () => {
  // A second realm, as a detached browser window is: its objects are instances
  // of no constructor here.
  const foreign = vm.runInNewContext("({ root: { nodeType: 1 }, form: { nodeType: 1, 0: { nodeType: 1 }, length: 1 }, wrapped: [{ nodeType: 1 }] })");
  assert.equal(foreign.root instanceof Object, false, "the stand-in really is from another realm");
  assert.equal(foreign.wrapped instanceof Array, false);
  assert.equal(elementOf(foreign.root), foreign.root);
  assert.equal(elementOf(foreign.form), foreign.form, "and a form there is not indexed either");
  assert.equal(elementOf(foreign.wrapped), foreign.wrapped[0]);
});

// --- the client's pins, on every page --------------------------------------

/**
 * A page as the pin writers see one: an `<html>` holding attributes and an
 * inline style, and a `<body>` holding classes. `seed` is what the page
 * already carries.
 */
const standInPage = (seed = {}) => {
  const attrs = new Map(Object.entries(seed.attrs ?? {}));
  const props = new Map(Object.entries(seed.style ?? {}));
  const classes = new Set(seed.classes ?? []);
  return {
    documentElement: {
      setAttribute: (k, v) => void attrs.set(k, String(v)),
      removeAttribute: (k) => void attrs.delete(k),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      style: {
        setProperty: (k, v) => void props.set(k, String(v)),
        removeProperty: (k) => void props.delete(k),
        getPropertyValue: (k) => props.get(k) ?? "",
      },
    },
    body: {
      classList: {
        toggle: (c, on) => (on ? classes.add(c) : classes.delete(c), on),
        contains: (c) => classes.has(c),
      },
    },
  };
};
/** The same page built in a second realm, as a detached browser window's document is. */
const detachedPage = vm.runInNewContext(`(${standInPage})`);
/** Core's list of detached windows: each entry of `listed` is `[id, page, closed?]`. */
const listing = (listed) => new Map(listed.map(([id, page, closed = false]) => [id, { window: { closed, document: page } }]));
const pagesOf = (main, windows) => ({ document: main, foundry: { applications: { detached: { windows } } } });
const pinsOf = (page) => ({
  look: page.documentElement.getAttribute("data-acks-look"),
  theme: page.documentElement.getAttribute("data-acks-theme"),
  size: page.documentElement.style.getPropertyValue("--acks-fs-base"),
  themed: page.body.classList.contains("acks-lib-sheet-theme"),
});

t("clientPages: the main page, then each detached page core lists, less a closed one", () => {
  const main = standInPage();
  const [one, two, shut] = [detachedPage(), detachedPage(), detachedPage()];
  assert.equal(one instanceof Object, false, "the stand-in really is from another realm");
  const windows = listing([["one", one], ["shut", shut, true], ["two", two]]);
  withGlobals(pagesOf(main, windows), () => {
    const pages = clientPages();
    assert.equal(pages.length, 3, "a window that has closed and is still listed is passed by");
    assert.ok(pages[0] === main && pages[1] === one && pages[2] === two, "the main page first, then core's order");
    windows.delete("one");
    assert.ok(clientPages().length === 2 && clientPages()[1] === two, "the list is read at each call");
  });
  withGlobals({ document: main, foundry: { applications: {} } }, () => {
    const pages = clientPages();
    assert.ok(pages.length === 1 && pages[0] === main, "a core with no detached windows: the main page alone");
  });
});

t("the pin writers set and release each pin on every page, and nothing else there", () => {
  const main = standInPage();
  const fresh = detachedPage({ classes: ["detached"] });
  // A page still carrying what an earlier state left on it.
  const stale = detachedPage({
    attrs: { "data-acks-look": "core", "data-acks-theme": "dark", lang: "en" },
    style: { "--acks-fs-base": "18px", "font-size": "16px" },
    classes: ["detached", "theme-dark"],
  });
  const every = (expected, message) => {
    for (const page of [main, fresh, stale]) assert.deepEqual(pinsOf(page), expected, message);
  };
  withGlobals(pagesOf(main, listing([["fresh", fresh], ["stale", stale]])), () => {
    pinLook(false);
    pinTheme(null);
    pinFontScale(null);
    every({ look: null, theme: null, size: "", themed: true }, "a release takes the pin off the page that still carried it");
    pinLook(true);
    every({ look: "core", theme: null, size: "", themed: false }, "the look's mark goes on as its body class comes off");
    pinTheme("light");
    pinFontScale(16.5);
    every({ look: "core", theme: "light", size: "16.5px", themed: false });
    pinTheme("dark");
    pinFontScale(18);
    pinLook(false);
    every({ look: null, theme: "dark", size: "18px", themed: true });
    pinTheme(null);
    pinFontScale(null);
    every({ look: null, theme: null, size: "", themed: true });
  });
  // One attribute, one class and one property at a time: what else a page carries stays.
  assert.equal(stale.documentElement.getAttribute("lang"), "en");
  assert.equal(stale.documentElement.style.getPropertyValue("font-size"), "16px");
  assert.ok(stale.body.classList.contains("detached") && stale.body.classList.contains("theme-dark"));
  assert.ok(fresh.body.classList.contains("detached"));
});

t("the pin writers reach a page listed since the last write, and write nothing to a closed one", () => {
  const main = standInPage();
  const windows = listing([]);
  withGlobals(pagesOf(main, windows), () => {
    const write = () => {
      pinLook(true);
      pinTheme(null);
      pinFontScale(18);
    };
    write();
    // Core copies the main page's attributes into a page before it lists it:
    // this one took the state before that write.
    const late = detachedPage({ attrs: { "data-acks-theme": "dark" }, classes: ["acks-lib-sheet-theme", "detached"] });
    const shut = detachedPage({ attrs: { "data-acks-theme": "dark" } });
    windows.set("late", { window: { closed: false, document: late } });
    windows.set("shut", { window: { closed: true, document: shut } });
    write();
    assert.deepEqual(pinsOf(late), { look: "core", theme: null, size: "18px", themed: false });
    assert.deepEqual(pinsOf(late), pinsOf(main), "the late page reads as the main one does");
    assert.deepEqual(pinsOf(shut), { look: null, theme: "dark", size: "", themed: false }, "the closed window's page is as it was");
  });
});

/**
 * A detached browser window whose `<body>` reports a write to its `class` as
 * a page does: to every observer of it, whether or not the write changed the
 * value, and once the write has returned. `flush` delivers what is queued
 * until nothing is, answers how many rounds that took, and throws past
 * `limit` of them.
 */
const standInWindow = (classes = [], closed = false) => {
  const held = new Set(classes);
  const observers = [];
  let queued = false;
  const state = { writes: 0 };
  const wrote = () => {
    state.writes += 1;
    queued = true;
  };
  const body = {
    classList: {
      contains: (c) => held.has(c),
      add: (c) => (held.add(c), wrote()),
      toggle: (c, on) => (on ? held.add(c) : held.delete(c), wrote(), on),
    },
    // Core's copy of an attribute: the whole value, written over what was there.
    setAttribute(name, value) {
      if (name !== "class") return;
      held.clear();
      for (const c of String(value).split(" ").filter(Boolean)) held.add(c);
      wrote();
    },
  };
  class MutationObserver {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target, options) {
      observers.push({ observer: this, target, options });
    }
  }
  return {
    window: { closed, document: { body }, MutationObserver },
    body,
    observers,
    state,
    flush(limit = 8) {
      let rounds = 0;
      while (queued) {
        rounds += 1;
        if (rounds > limit) throw new Error("an observer answers its own record without end");
        queued = false;
        for (const { observer, target } of observers) if (target === body) observer.callback([], observer);
      }
      return rounds;
    },
  };
};
/** The same window built in a second realm, as a detached browser window is. */
const detachedWindow = vm.runInNewContext(`(${standInWindow})`);
/** Core's list holding these windows, each entry `[id, window stand-in]`. */
const windowsOf = (entries) => new Map(entries.map(([id, { window }]) => [id, { window }]));

t("keepDetachedMarks: a write that leaves core's mark off a detached body puts it back, once", () => {
  const main = standInPage();
  const page = detachedWindow(["vtt", "game", "detached"]);
  assert.equal(page.window instanceof Object, false, "the stand-in really is from another realm");
  withGlobals(pagesOf(main, windowsOf([["page", page]])), () => {
    keepDetachedMarks();
    assert.equal(page.observers.length, 1);
    assert.equal(page.observers[0].observer instanceof page.window.MutationObserver, true, "the observer is that window's own");
    assert.equal(page.observers[0].target, page.body);
    assert.deepEqual({ ...page.observers[0].options }, { attributes: true, attributeFilter: ["class"] });
    assert.equal(page.state.writes, 0, "a body that carries the mark is not written to");

    // Core's interface pass: the main body's whole class, which has no mark.
    page.body.setAttribute("class", "vtt game theme-dark");
    assert.equal(page.body.classList.contains("detached"), false);
    assert.equal(page.flush(), 2, "one round to put it back, and one that finds it there and writes nothing");
    assert.equal(page.body.classList.contains("detached"), true);
    assert.equal(page.body.classList.contains("theme-dark"), true, "what the write brought stays");
    assert.equal(page.state.writes, 2, "core's write and the one that answers it");

    // Another class changing is answered by no write at all.
    page.body.classList.toggle("acks-lib-sheet-theme", true);
    assert.equal(page.flush(), 1);
    assert.equal(page.state.writes, 3);
  });
  assert.equal(main.body.classList.contains("detached"), false, "the main page is never marked");
});

t("keepDetachedMarks: each body is watched once, a page listed later is taken up, and a closed one is passed by", () => {
  const main = standInPage();
  const first = detachedWindow(["detached"]);
  const windows = windowsOf([["first", first]]);
  withGlobals(pagesOf(main, windows), () => {
    keepDetachedMarks();
    keepDetachedMarks();
    assert.equal(first.observers.length, 1, "a second call adds no second observer");

    // A page that lost the mark before it came under watch, and a window that has closed.
    const late = detachedWindow(["vtt", "game"]);
    const shut = detachedWindow(["vtt", "game"], true);
    windows.set("late", { window: late.window });
    windows.set("shut", { window: shut.window });
    keepDetachedMarks();
    assert.equal(late.body.classList.contains("detached"), true, "the mark goes back as the watch begins");
    assert.equal(late.observers.length, 1);
    assert.equal(late.flush(), 1, "and its own write is answered by none");
    assert.equal(shut.body.classList.contains("detached"), false);
    assert.equal(shut.observers.length, 0);
    assert.equal(first.observers.length, 1);

    late.body.setAttribute("class", "vtt game");
    first.body.setAttribute("class", "vtt game");
    late.flush();
    first.flush();
    assert.ok(late.body.classList.contains("detached") && first.body.classList.contains("detached"), "each page answers its own write");
  });
  withGlobals({ document: main, foundry: { applications: {} } }, () => {
    assert.doesNotThrow(() => keepDetachedMarks(), "a core with no detached windows");
  });
  assert.equal(main.body.classList.contains("detached"), false);
});

t("keepUnrenderedFields: a submitted row keeps every stored field its form did not send", () => {
  const source = {
    name: "Class",
    system: {
      maximumLevel: 20,
      templates: [
        {
          name: "T1", gp: 7, sp: 23,
          abilities: [{ ref: "a", role: "mandatory", choice: { key: "k1", refs: ["x"], count: 2 } }, { ref: "b", role: "joat" }],
          items: [{ name: "i", skinName: "S", cost: 12 }],
        },
        { name: "T2", sp: 5, abilities: [] },
      ],
      languages: { granted: ["One", "Two"], count: 1 },
      paths: [{ key: "p", source: "templates", options: [{ key: "o", training: { weapons: ["all"] } }] }],
    },
  };
  const sent = {
    name: "Class",
    system: {
      maximumLevel: 21,
      templates: {
        0: { name: "T1 renamed", gp: 8, abilities: { 0: { ref: "a2", choice: { count: 3 } }, 1: { ref: "b", role: "" } }, items: { 0: { name: "i" } } },
        1: { name: "T2" },
      },
      languages: { granted: { 0: "One", 1: "Three" } },
      paths: { 0: { key: "p", source: "templates" } },
    },
  };
  const out = keepUnrenderedFields(sent, source);
  assert.equal(out, sent, "fills in place and returns what it was given");
  const [t0, t1] = [out.system.templates[0], out.system.templates[1]];
  assert.deepEqual([t0.name, t0.gp, t0.sp], ["T1 renamed", 8, 23], "a sent field wins; an unsent one comes back");
  assert.deepEqual(t0.abilities[0], { ref: "a2", role: "mandatory", choice: { count: 3, key: "k1", refs: ["x"] } }, "a nested row fills at every depth");
  assert.equal(t0.abilities[1].role, "", "a sent blank is a value, not an absence");
  assert.deepEqual(t0.items[0], { name: "i", skinName: "S", cost: 12 });
  assert.deepEqual(t1, { name: "T2", sp: 5, abilities: [] });
  assert.deepEqual(out.system.paths[0].options, [{ key: "o", training: { weapons: ["all"] } }], "a nested list the form never rendered comes back whole");
  assert.deepEqual(out.system.languages.granted, { 0: "One", 1: "Three" }, "a list of strings is the form's, as sent");
  assert.equal("count" in out.system.languages, false, "outside an array nothing is filled: the update keeps it");
  assert.equal(out.system.maximumLevel, 21);
  out.system.paths[0].options[0].training.weapons.push("melee:all");
  assert.deepEqual(source.system.paths[0].options[0].training.weapons, ["all"], "a filled value is a copy, never the stored one");
});

t("keepUnrenderedFields: the form decides how many rows a list holds, and what a typed value is", () => {
  const source = { system: { rows: [{ a: 1, b: 2 }, { a: 3, b: 4 }, { a: 5, b: 6 }], tags: ["one", "two"] } };
  const fill = (system) => keepUnrenderedFields({ system }, source).system;
  assert.deepEqual(fill({ rows: { 0: { a: 9 } } }).rows, { 0: { a: 9, b: 2 } }, "no stored row is appended");
  assert.deepEqual(fill({ rows: { 0: { a: 1 }, 3: { a: 7 } } }).rows, { 0: { a: 1, b: 2 }, 3: { a: 7 } }, "a row with no stored twin stays as sent");
  assert.deepEqual(fill({ rows: [{ a: 0 }] }).rows, [{ a: 0, b: 2 }], "a list sent as an array fills the same way");
  assert.equal(fill({ tags: "one" }).tags, "one", "a lone checked box, sent as a string, is left as sent");
  assert.deepEqual(fill({ tags: ["two"] }).tags, ["two"], "a shorter list of strings is the form's");
  assert.equal(fill({ rows: { 0: { b: "3, 4" } } }).rows[0].b, "3, 4", "a value typed as text is the form's");
  assert.deepEqual(keepUnrenderedFields({ system: { rows: { 0: { a: 1 } } } }, { system: {} }).system.rows, { 0: { a: 1 } }, "nothing stored, nothing filled");
});

t("rowListUpdate: a row control writes the outermost list its path runs through, whole", () => {
  const system = () => ({
    levels: [{ level: 1 }],
    languages: { granted: ["One"], count: 0 },
    templates: [{ name: "T0", gp: 7, abilities: [{ ref: "a" }, { ref: "b" }] }, { name: "T1", abilities: [] }],
  });
  const nested = rowListUpdate(system(), "templates.0.abilities", (list) => list.splice(0, 1));
  assert.deepEqual(Object.keys(nested), ["system.templates"], "a path through a row writes the outer list");
  assert.deepEqual(nested["system.templates"], [{ name: "T0", gp: 7, abilities: [{ ref: "b" }] }, { name: "T1", abilities: [] }], "every other row and field rides along");
  assert.deepEqual(rowListUpdate(system(), "levels", (list) => list.push({ level: 2 })), { "system.levels": [{ level: 1 }, { level: 2 }] });
  assert.deepEqual(rowListUpdate(system(), "languages.granted", (list) => list.push("")), { "system.languages.granted": ["One", ""] }, "a list inside a plain object is written at its own path");
  assert.deepEqual(rowListUpdate(system(), "templates.1.items", (list) => list.push({ qty: 1 }))["system.templates"][1].items, [{ qty: 1 }], "a list the row lacks starts empty");
  assert.equal(rowListUpdate(system(), "templates.5.abilities", () => assert.fail("no row, no change")), null, "a row that no longer exists writes nothing");
});

await (async () => {
  const shown = [];
  const created = [];
  const roll = { render: async () => '<div class="dice-roll">7</div>' };
  const restore = swapGlobals({
    game: { users: [{ id: "g1", isGM: true }, { id: "p1", isGM: false }], user: { id: "p1" }, dice3d: { showForRoll: (...args) => shown.push(args) } },
    ChatMessage: { create: async (data) => { created.push(data); return data; } },
  });
  try {
    await postToJudges({ content: "<p>card</p>", rolls: [roll], speaker: { alias: "X" } });
    assert.deepEqual(created[0], { content: "<p>card</p>", speaker: { alias: "X" }, whisper: ["g1"], rolls: [] }, "a card with its own markup keeps it, and carries no rolls");
    assert.deepEqual(shown[0].slice(2), [true, ["g1"], false], "the dice show to the GMs alone");
    await postToJudges({ flavor: "f", rolls: roll });
    assert.equal(created[1].content, '<div class="dice-roll">7</div>', "plain content becomes the dice, as Foundry would have drawn them");
    assert.deepEqual(created[1].rolls, []);
    delete globalThis.game.dice3d;
    await postToJudges({ content: "plain" });
    assert.equal(created[2].content, "plain", "no dice, nothing drawn");
    await postToJudges({ content: "3 &lt; 4 <!-- note -->", rolls: [roll] });
    assert.equal(created[3].content, '<div class="dice-roll">7</div>', "text, entities and comments are not markup");
    await postToJudges({ content: "<br/>", rolls: [roll] });
    assert.equal(created[4].content, "<br/>", "a self-closing tag is");
  } finally {
    restore();
  }
  n++;
  console.log("ok - postToJudges whispers to the GMs with no rolls attached");
})();

await (async () => {
  const shown = [];
  const created = [];
  const users = [{ id: "g1", isGM: true }, { id: "p1", isGM: false }];
  const world = (user) => ({
    users,
    user,
    i18n: { localize: (key) => key },
    dice3d: { showForRoll: (...args) => shown.push(args) },
  });
  const restore = swapGlobals({
    game: world(users[1]),
    foundry: { utils: { escapeHTML: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;") } },
    ChatMessage: { getSpeaker: ({ actor }) => ({ alias: actor.name }), create: async (data) => { created.push(data); return data; } },
  });
  try {
    const roll = { render: async () => "<b>dice</b>" };
    const owned = { name: "Ana", hasPlayerOwner: true };
    const unowned = { name: "Bram", hasPlayerOwner: false };

    await postToJudges({ content: "<p>card</p>", rolls: [roll], blind: true });
    assert.equal(shown[0][4], true, "postToJudges forwards blind to Dice So Nice");
    assert.equal(created[0].blind, true, "and carries it on the message");
    shown.length = 0;
    created.length = 0;
    await postToJudges({ content: "<p>card</p>", rolls: [roll] });
    assert.equal(shown[0][4], false, "no blind, no change for any other caller");
    assert.equal("blind" in created[0], false);

    shown.length = 0;
    created.length = 0;
    assert.equal(await postNotice({ actor: unowned, subtitle: "Listening" }), null);
    assert.equal(await postNotice({}), null, "no actor, no line");
    assert.equal(created.length, 0, "an actor no player owns announces nothing");
    await postNotice({ actor: owned, subtitle: "Listening" });
    assert.equal(created.length, 1);
    const [line] = created;
    assert.deepEqual(line.speaker, { alias: "Ana" }, "the actor speaks");
    assert.equal("whisper" in line || "rolls" in line || "blind" in line, false, "public, with no roll");
    assert.match(line.content, /<h3 class="acks-chat-title">Ana<\/h3>/);
    assert.match(line.content, /<span class="acks-chat-subtitle">Listening<\/span>/);
    assert.match(line.content, /ACKS-LIB\.rollAudience\.toJudges/);

    created.length = 0;
    await postSecretThrow({ actor: owned, notice: "Searching", content: "<p>card</p>", rolls: [roll] });
    assert.equal(created.length, 2, "the line, then the card");
    assert.equal("whisper" in created[0], false, "the line is public");
    assert.deepEqual([created[1].whisper, created[1].blind, created[1].rolls], [["g1"], true, []], "a player's card is blind to the GMs");
    assert.equal(shown.at(-1)[4], true, "and its dice blind");

    created.length = 0;
    globalThis.game.user = users[0];
    await postSecretThrow({ actor: owned, notice: "Searching", content: "<p>card</p>", rolls: [roll] });
    assert.deepEqual([created.length, created[1].blind], [2, false], "a GM's card is not blind");

    created.length = 0;
    await postSecretThrow({ actor: unowned, notice: "Searching", content: "<p>card</p>" });
    assert.equal(created.length, 1, "a Judge's throw for an unowned actor posts the card alone");
    assert.deepEqual(created[0].whisper, ["g1"]);

    users[0].active = false;
    created.length = 0;
    globalThis.game.user = { id: "p9", isGM: false };
    await postSecretThrow({ actor: owned, notice: "Searching", content: "<p>card</p>" });
    assert.equal(created.length, 2, "with no GM connected both messages still post");
  } finally {
    restore();
  }
  n++;
  console.log("ok - postSecretThrow announces the throw and posts the result to the Judges, blind from a player's seat");
})();

await (async () => {
  const shown = [];
  const created = [];
  const listeners = new Map();
  const roll = { total: 3 };
  const table = (results) => ({
    id: "tbl1",
    asked: [],
    async draw(options) {
      this.asked.push(options);
      return { roll, results };
    },
    async toMessage(results, { roll: drawnRoll }) {
      const doc = { flags: { core: { RollTable: "tbl1" } }, rolls: [drawnRoll], sound: "dice.wav", getFlag: (ns, key) => doc.flags[ns]?.[key], updateSource(patch) { Object.assign(doc, patch); } };
      for (const fn of listeners.get("preCreateChatMessage") ?? []) fn(doc, {}, {}, "p1");
      created.push(doc);
    },
  });
  const restore = swapGlobals({
    game: { users: [{ id: "g1", isGM: true }, { id: "p1", isGM: false }], user: { id: "p1" }, dice3d: { showForRoll: (...args) => shown.push(args) } },
    Hooks: {
      on: (name, fn) => listeners.set(name, [...(listeners.get(name) ?? []), fn]),
      off: (name, fn) => listeners.set(name, (listeners.get(name) ?? []).filter((f) => f !== fn)),
    },
  });
  try {
    const quiet = table([{ name: "Row" }]);
    const drawn = await drawQuietly(quiet, { displayChat: true, rollMode: "gmroll" });
    assert.deepEqual(quiet.asked, [{ displayChat: false, rollMode: "gmroll" }], "a quiet draw never posts core's card, whatever it is asked");
    assert.equal(drawn.roll, roll, "and hands back what the table drew");
    assert.equal(created.length, 0, "nothing is posted");
    assert.deepEqual(shown.map((args) => [args[0], args[3]]), [[roll, ["g1"]]], "the dice show to the GMs alone");

    shown.length = 0;
    await drawQuietly(table([]));
    assert.equal(shown.length, 0, "a draw that lands on no row shows no dice");

    const judged = table([{ name: "Row" }]);
    await drawForJudges(judged);
    assert.deepEqual(judged.asked, [{ displayChat: false }], "drawForJudges draws through the same quiet step");
    assert.equal(shown.length, 1, "showing the dice once");
    assert.equal(created.length, 1, "then posts core's own card");
    assert.deepEqual([created[0].rolls, created[0].sound], [[], null], "with the roll and the sound taken off it");
    assert.equal((listeners.get("preCreateChatMessage") ?? []).length, 0, "and the hook removed");
  } finally {
    restore();
  }
  n++;
  console.log("ok - drawQuietly draws without posting, and drawForJudges is built on it");
})();

/* --- the world clock: where the dark begins, and whether it is dark now ---- */
t("darkBounds stands a blank hour at the day's quarter points", () => {
  assert.deepEqual(darkBounds(24), { dawn: 6, dusk: 18 });
  assert.deepEqual(darkBounds(24, { dawn: null, dusk: "" }), { dawn: 6, dusk: 18 });
  assert.deepEqual(darkBounds(20), { dawn: 5, dusk: 15 }, "the day's own arithmetic, not a figure");
  assert.deepEqual(darkBounds(undefined), { dawn: 6, dusk: 18 }, "no day length reads as a day of 24");
  assert.deepEqual(darkBounds(24, { dawn: 5, dusk: 21 }), { dawn: 5, dusk: 21 });
  assert.deepEqual(darkBounds(24, { dawn: "7", dusk: 19 }), { dawn: 7, dusk: 19 }, "a stored string is an hour");
  assert.deepEqual(darkBounds(24, { dawn: -3, dusk: 40 }), { dawn: 0, dusk: 24 }, "a stated hour is kept inside the day");
  assert.deepEqual(darkBounds(24, { dawn: "noon" }), { dawn: 6, dusk: 18 }, "not a number: the quarter point");
});

t("isDarkAt reads light from dawn up to dusk, and over midnight when stated that way round", () => {
  const b = { dawn: 6, dusk: 18 };
  assert.equal(isDarkAt(5, b), true);
  assert.equal(isDarkAt(6, b), false, "dawn itself is light");
  assert.equal(isDarkAt(12, b), false);
  assert.equal(isDarkAt(18, b), true, "dusk itself is dark");
  assert.equal(isDarkAt(23, b), true);
  assert.equal(isDarkAt(0, b), true);
  // A dusk before its dawn: light runs over midnight.
  const over = { dawn: 20, dusk: 4 };
  assert.equal(isDarkAt(22, over), false);
  assert.equal(isDarkAt(2, over), false);
  assert.equal(isDarkAt(12, over), true);
  assert.equal(isDarkAt(4, over), true);
  // Equal figures are a day with no dark.
  assert.equal(isDarkAt(3, { dawn: 6, dusk: 6 }), false);
  // Not an hour: null, never a guess.
  assert.equal(isDarkAt("x", b), null);
  assert.equal(isDarkAt(3, { dawn: NaN, dusk: 18 }), null);
});

t("clockReading reads the calendar and the two settings, and is null without a calendar", () => {
  const settings = { dawnHour: null, duskHour: null };
  const get = (_mod, key) => settings[key];
  assert.equal(withGlobals({ game: { time: {}, settings: { get } } }, clockReading), null, "no calendar");
  assert.equal(withGlobals({ game: { time: { calendar: { days: { hoursPerDay: 24 } } }, settings: { get } } }, clockReading), null, "no components");
  const at = (hour, minute = 0, hoursPerDay = 24, extra = {}, second) =>
    withGlobals({ game: { time: { calendar: { days: { hoursPerDay, ...extra } }, components: { hour, minute, second } }, settings: { get } } }, clockReading);
  assert.deepEqual(at(12, 30), { hour: 12, minute: 30, second: 0, hoursPerDay: 24, secondsPerHour: 3600, dawn: 6, dusk: 18, dark: false });
  assert.deepEqual(at(21), { hour: 21, minute: 0, second: 0, hoursPerDay: 24, secondsPerHour: 3600, dawn: 6, dusk: 18, dark: true });
  settings.dawnHour = 8; settings.duskHour = 22;
  assert.deepEqual(at(21), { hour: 21, minute: 0, second: 0, hoursPerDay: 24, secondsPerHour: 3600, dawn: 8, dusk: 22, dark: false }, "the settings move the bounds");
  assert.equal(at(7).dark, true);
  settings.dawnHour = null; settings.duskHour = null;
  assert.deepEqual(at(4, 0, 20), { hour: 4, minute: 0, second: 0, hoursPerDay: 20, secondsPerHour: 3600, dawn: 5, dusk: 15, dark: true }, "a shorter day keeps its own quarters");
  // The second and the calendar's own hour length ride along.
  const fine = at(9, 15, 24, { minutesPerHour: 50, secondsPerMinute: 30 }, 12);
  assert.equal(fine.second, 12, "the second is read");
  assert.equal(fine.secondsPerHour, 1500, "an hour is minutes-per-hour times seconds-per-minute");
  assert.equal(at(9, 15, 24, { minutesPerHour: 60 }).secondsPerHour, 3600, "one stated factor alone falls back to 3600");
});

t("secondsToNextDawn counts to the next dawn, strictly after now", () => {
  const at = (hour, minute = 0, second = 0, hoursPerDay = 24, dawn = 6) => ({ hour, minute, second, hoursPerDay, dawn });
  assert.equal(secondsToNextDawn(at(8, 30)), 77400, "morning waits out the day");
  assert.equal(secondsToNextDawn(at(21)), 32400, "after dusk");
  assert.equal(secondsToNextDawn(at(2)), 14400, "past midnight, dawn is the same day");
  assert.equal(secondsToNextDawn(at(6, 0, 0)), 86400, "exactly at dawn is a whole day");
  assert.equal(secondsToNextDawn(at(5, 59, 30)), 30, "half a minute short");
  assert.equal(secondsToNextDawn(at(10, 0, 0, 20, 5)), 15 * 3600, "a 20-hour day with dawn at 5");
  assert.equal(secondsToNextDawn(at(8, 30), { secondsPerHour: 60 }), 1290, "a shorter hour scales the answer");
  assert.equal(secondsToNextDawn(at(0, 0, 0, 24, 0)), 86400, "a dawn at midnight from midnight is a day");
  assert.equal(secondsToNextDawn(null), null);
  assert.equal(secondsToNextDawn({ hour: "x", hoursPerDay: 24, dawn: 6 }), null, "not an hour");
  assert.ok(Number.isInteger(secondsToNextDawn(at(8, 30, 17))), "whole seconds");
});

t("untilNextDawn reads the clock, and is null without a calendar", () => {
  const get = () => null;
  assert.equal(withGlobals({ game: { time: {}, settings: { get } } }, untilNextDawn), null);
  const on = (hour, days) =>
    withGlobals({ game: { time: { calendar: { days: { hoursPerDay: 24, ...days } }, components: { hour, minute: 0, second: 0 } }, settings: { get } } }, untilNextDawn);
  assert.equal(on(21, {}), 32400);
  assert.equal(on(21, { minutesPerHour: 1, secondsPerMinute: 60 }), 540, "the calendar's own hour is 60 seconds, so nine hours of those");
});

t("a scene cell is read in miles, and a mile or more is the expedition scale", () => {
  const cell = (distance, units) => ({ grid: { distance, units } });
  assert.equal(sceneMilesPerCell(cell(31680, "ft")), 6);
  assert.equal(isExpeditionScale(cell(31680, "ft")), true);
  assert.equal(sceneMilesPerCell(cell(6, "mi")), 6);
  assert.equal(isExpeditionScale(cell(6, "mi")), true);
  assert.equal(sceneMilesPerCell(cell(0.5, "mi")), 0.5);
  assert.equal(isExpeditionScale(cell(0.5, "mi")), false);
  assert.equal(isExpeditionScale(cell(1, "mi")), true, "exactly a mile counts");
  assert.equal(isExpeditionScale(cell(5279, "ft")), false, "a foot short does not");
  assert.equal(isExpeditionScale(cell(5, "furlongs")), false, "an unknown unit reads as feet");
  assert.equal(sceneMilesPerCell({}), 0);
  assert.equal(isExpeditionScale({}), false, "no grid");
  assert.equal(isExpeditionScale(null), false);
});

/**
 * Register an `expedition` table of INVENTED figures for the length of `fn`:
 * a ratio of 7, a 9-hour dedicated day, a 15-hour forced one, 3 ancillary
 * hours and a wilderness scale of 4. Tests never read the page's own.
 */
const withExpedition = (fn, figures = {}) => {
  T.registerTable({
    id: TRAVEL_DOC,
    source: { pages: "BK p.1" },
    tables: { [EXPEDITION_TABLE]: { feetPerMilePerDay: 7, dedicatedHours: 9, forcedHours: 15, ancillaryHours: 3, wildernessFactor: 4, ...figures } },
  }, { priority: T.PRIORITY.WORLD });
  try {
    return fn();
  } finally {
    T.unregisterTable(TRAVEL_DOC, { priority: T.PRIORITY.WORLD });
  }
};

t("expeditionFrom states hexes per day only against a stated hex", () => withExpedition(() => {
  assert.equal(expeditionFrom(70).hexesPerDay, null);
  assert.equal(expeditionFrom(70, { milesPerHex: 5 }).hexesPerDay, 2);
  assert.equal(expeditionFrom(70, { milesPerHex: 20 }).hexesPerDay, 0.5);
  assert.equal(expeditionFrom(70, { milesPerHex: 0 }).hexesPerDay, null);
  assert.equal(expeditionFrom(70, { milesPerHex: null }).hexesPerDay, null);
  assert.equal(expeditionFrom(70, { milesPerHex: 5 }).milesPerDay, expeditionFrom(70).milesPerDay, "the hex changes no mileage");
}));

t("expeditionFrom divides by the imported ratio and each pace's own day", () => withExpedition(() => {
  const dedicated = expeditionFrom(70);
  assert.equal(dedicated.milesPerDay, 10);
  assert.equal(dedicated.milesPerHour, Math.round((10 / 9) * 100) / 100);
  assert.equal(expeditionFrom(70, { multiplier: 0.5 }).milesPerDay, 5, "terrain and road ride in as one multiplier");
  const forced = expeditionFrom(70, { pace: "forced" });
  assert.equal(forced.milesPerDay, Math.round((10 * 15 / 9) * 100) / 100, "a pace's multiplier is its hours over the dedicated day's");
  assert.equal(forced.milesPerHour, dedicated.milesPerHour, "a longer day is not a faster march");
  const ancillary = expeditionFrom(70, { pace: "ancillary" });
  assert.equal(ancillary.milesPerDay, Math.round((10 * 3 / 9) * 100) / 100);
  assert.equal(ancillary.milesPerHour, dedicated.milesPerHour);
  assert.equal(expeditionFrom(70, { pace: "no-such-pace" }).milesPerDay, 10, "an unknown pace is the dedicated day");
  assert.equal(expeditionFrom(-70).milesPerDay, 0, "nothing goes negative");
}));

t("a Judge's override of the table replaces the import", () => withExpedition(() => {
  T.registerTable({ id: TRAVEL_DOC, tables: { [EXPEDITION_TABLE]: { feetPerMilePerDay: 10, dedicatedHours: 9 } } }, { priority: T.PRIORITY.OVERRIDE });
  try {
    assert.equal(expeditionFrom(70).milesPerDay, 7);
    assert.equal(expeditionFrom(70, { pace: "forced" }).milesPerDay, null, "the override carries no forced day, so a forced march is not priced");
    assert.equal(expeditionCite(), null, "an override has no page to point at");
  } finally {
    T.unregisterTable(TRAVEL_DOC, { priority: T.PRIORITY.OVERRIDE });
  }
}));

t("with nothing imported every expedition figure is null, never zero or a default", () => {
  assert.deepEqual(Object.values(expeditionFigures()), [null, null, null, null, null]);
  const e = expeditionFrom(70, { milesPerHex: 5 });
  assert.deepEqual([e.milesPerDay, e.hexesPerDay, e.milesPerHour], [null, null, null]);
  assert.equal(e.explorationFeetPerTurn, 70, "the feet are the party's own and need no import");
  assert.equal(explorationFromExpedition(10), null);
  assert.equal(inWilderness(40), null);
  assert.deepEqual(paceFigures("dedicated"), { hours: null, multiplier: 1 }, "the table's own basis needs no import");
  assert.deepEqual(paceFigures("forced"), { hours: null, multiplier: null });
  assert.equal(expeditionCite(), null);
  assert.equal(expeditionTip(), "", "nothing imported, so the tip is blank");
});

t("a window that did not read costs its figure and nothing beside it", () => {
  withExpedition(() => {
    const e = expeditionFrom(70);
    assert.equal(e.milesPerDay, 10, "the miles stand on the ratio alone for the dedicated day");
    assert.equal(e.milesPerHour, null, "the hour needs the day's hours");
    assert.equal(expeditionFrom(70, { pace: "forced" }).milesPerDay, null);
  }, { dedicatedHours: null });
  withExpedition(() => {
    assert.equal(expeditionFrom(70).milesPerDay, null, "no ratio, no miles");
    assert.equal(paceFigures("forced").multiplier, 15 / 9);
    assert.equal(inWilderness(40), 160);
  }, { feetPerMilePerDay: null });
  withExpedition(() => {
    assert.equal(expeditionFrom(70).milesPerDay, 10);
    assert.equal(inWilderness(40), null, "the wilderness scale is its own figure");
  }, { wildernessFactor: "" });
});

t("a figure that is not a positive number reads as absent", () => {
  for (const bad of [0, -3, "x", "", null, NaN]) {
    withExpedition(() => assert.equal(expeditionFigures().dedicatedHours, null, `${String(bad)}`), { dedicatedHours: bad });
  }
});

t("the table runs back to exploration speed and out to the wilderness", () => withExpedition(() => {
  assert.equal(explorationFromExpedition(10), 70);
  assert.equal(explorationFromExpedition(-1), 0);
  assert.equal(inWilderness(40), 160);
  assert.equal(inWilderness(-5), 0);
}));

t("the pace vocabulary holds names and hour keys, never a figure", () => {
  assert.deepEqual(Object.keys(TRAVEL_PACE), ["dedicated", "forced", "ancillary"]);
  for (const spec of Object.values(TRAVEL_PACE)) {
    assert.deepEqual(Object.keys(spec).sort(), ["hoursKey", "label"]);
  }
});

t("the tooltip names each imported part with its figure and the page, and leaves out what is not imported", () => {
  withExpedition(() => {
    const tip = expeditionTip({ pace: "forced" });
    assert.ok(tip.includes("BK p.1"), "the page the table was read from");
    assert.equal(tip.split(" · ").length, 3, "ratio, pace and page");
    assert.equal(expeditionCite(), "BK p.1");
  });
  withExpedition(() => {
    assert.equal(expeditionTip({ pace: "forced" }).split(" · ").length, 2, "the ratio and the page; the forced day is not imported");
  }, { forcedHours: null });
});

/** A part root holding staging picks: a select offers `options`, an input has none. */
function pickRoot(controls) {
  return {
    querySelectorAll: (selector) => (selector === PICK_SELECTOR ? controls : []),
  };
}
/** A select now on `value`, rendered with `rendered` marked selected (none: it opened on its first). */
const pickSelect = (pick, value, offered, rendered) => ({
  dataset: { pick },
  value,
  options: offered.map((v) => ({ value: v, selected: v === value, defaultSelected: v === rendered })),
});
/** An input now holding `value`, rendered with `rendered` as its value attribute. */
const pickInput = (pick, value, rendered = "") => ({ dataset: { pick }, value, defaultValue: rendered });

t("picks: a re-render keeps every staging pick it still offers", () => {
  const prior = pickRoot([pickSelect("lightBearer", "b", ["a", "b", "c"]), pickInput("spellName", "Probe"), pickSelect("lightType", "lantern", ["torch", "lantern"])]);
  const picks = readPicks(prior);
  assert.deepEqual([...picks], [["lightBearer", "b"], ["spellName", "Probe"], ["lightType", "lantern"]]);

  const next = [pickSelect("lightBearer", "a", ["a", "b", "c"]), pickInput("spellName", ""), pickSelect("lightType", "torch", ["torch"])];
  restorePicks(pickRoot(next), picks);
  assert.equal(next[0].value, "b", "the member picked before the redraw");
  assert.equal(next[1].value, "Probe", "typed text");
  assert.equal(next[2].value, "torch", "a value the redraw no longer offers leaves the template's default");
});

t("picks: only a pick the user changed is carried, and a spent one is not", () => {
  const rename = pickInput("rename", "Old", "Old");
  const trueName = pickInput("trueName", "Typed", "Stored");
  const ladder = pickInput("ladder", "hit", "damage");
  const marked = pickSelect("stance", "b", ["a", "b"], "b");
  const first = pickSelect("bearer", "a", ["a", "b"]);
  const prior = pickRoot([rename, trueName, ladder, marked, first]);
  assert.deepEqual([...readPicks(prior)], [["trueName", "Typed"], ["ladder", "hit"]], "untouched fields and selects on their opening option are not read");

  const next = [pickInput("rename", "Newer", "Newer"), pickInput("trueName", "Stored", "Stored")];
  restorePicks(pickRoot(next), readPicks(prior));
  assert.equal(next[0].value, "Newer", "an untouched field shows the newer stored value");
  assert.equal(next[1].value, "Typed", "a typed field keeps what was typed");

  spendPicks(prior, ["trueName"]);
  assert.deepEqual([...readPicks(prior)], [["ladder", "hit"]], "a spent field is no longer carried");
  first.value = "b";
  first.options.forEach((option) => (option.selected = option.value === "b"));
  assert.equal(pickChanged(first), true);
  spendPicks(prior, ["bearer"]);
  assert.equal(pickChanged(first), false, "a spent select opens on its pick");
  spendPicks(null, ["ladder"]);
});

t("picks: nothing to restore, nothing to read, and the submit test", () => {
  const next = [pickSelect("lightBearer", "a", ["a", "b"])];
  restorePicks(pickRoot(next), new Map());
  restorePicks(pickRoot(next), undefined);
  assert.equal(next[0].value, "a");
  assert.equal(readPicks(null).size, 0);
  assert.equal(readPicks({}).size, 0, "a root that is no element");

  const inside = { closest: (selector) => (selector === PICK_SELECTOR ? {} : null) };
  const outside = { closest: () => null };
  assert.equal(isPick(inside), true);
  assert.equal(isPick(outside), false);
  assert.equal(isPick(null), false, "a submit with no event");
  assert.equal(isPick({}), false, "a target with no closest");
});

t("picks: a per-row pick carries its row's key, since one key restores one value", () => {
  const shared = readPicks(pickRoot([pickInput("deployCount", "5"), pickInput("deployCount", "2")]));
  assert.deepEqual([...shared], [["deployCount", "2"]], "two rows under one key keep only the last");
  const keyed = readPicks(pickRoot([pickInput("deployCount-a", "5"), pickInput("deployCount-b", "2")]));
  const next = [pickInput("deployCount-a", "1"), pickInput("deployCount-b", "1")];
  restorePicks(pickRoot(next), keyed);
  assert.deepEqual(next.map((c) => c.value), ["5", "2"]);
});

t("picks: the mixin carries picks across a part sync and keeps a pick's change from the form", () => {
  const calls = [];
  class Base {
    _preSyncPartState(...args) { calls.push(["pre", ...args]); }
    _syncPartState(...args) { calls.push(["sync", ...args]); }
    _onChangeForm(formConfig, event) { calls.push(["change", formConfig, event]); return "submitted"; }
  }
  const app = new (PicksMixin(Base))();
  const state = {};
  const prior = pickRoot([pickSelect("relationPick", "b", ["a", "b"])]);
  const next = [pickSelect("relationPick", "a", ["a", "b"])];
  app._preSyncPartState("body", pickRoot(next), prior, state);
  app._syncPartState("body", pickRoot(next), prior, state);
  assert.equal(next[0].value, "b", "the pick survives the sync");
  assert.deepEqual(calls.map((c) => c[0]), ["pre", "sync"], "both sync hooks reach the base");

  const pick = { closest: (selector) => (selector === PICK_SELECTOR ? {} : null) };
  const field = { closest: () => null };
  assert.equal(app._onChangeForm({ submitOnChange: true }, { target: pick }), undefined, "a pick's change submits nothing");
  assert.equal(app._onChangeForm({ submitOnChange: true }, { target: field }), "submitted", "any other change reaches the form");
  assert.equal(calls.filter((c) => c[0] === "change").length, 1);
});

await (async () => {
  const wrapCalls = [];
  // libWrapper's MIXED shape: the wrapper gets the wrapped method first, then the call's arguments.
  const libWrapper = {
    register(id, target, fn, type) {
      wrapCalls.push([id, target, type]);
      const path = target.split(".");
      const prop = path.pop();
      const owner = path.reduce((o, k) => o[k], globalThis);
      const original = owner[prop];
      owner[prop] = function (...args) {
        return fn.call(this, (...a) => original.apply(this, a), ...args);
      };
    },
  };
  /** A stand-in for the system's Item: core's cast count and card, as one method. */
  const makeItemClass = () => class FakeItem {
    cast = 0;
    options = [];
    async _useSpell(options) {
      this.options.push(options);
      this.cast += 1;
    }
  };
  const logged = [];
  const priorError = console.error;
  const claimed = [];
  /** Stand the globals in, install on a fresh class, run `fn(item)`, and put everything back. */
  const run = async (fn, { wrapper = libWrapper } = {}) => {
    const FakeItem = makeItemClass();
    const restore = swapGlobals({ CONFIG: { Item: { documentClass: FakeItem } }, libWrapper: wrapper });
    if (!wrapper) delete globalThis.libWrapper;
    console.error = (...args) => logged.push(args.map(String).join(" "));
    try {
      installSpellUsePatch();
      await fn(new FakeItem(), FakeItem);
    } finally {
      console.error = priorError;
      for (const key of claimed.splice(0)) removeSpellUseClaimant(key);
      restore();
    }
  };
  const claimant = (key, spec) => {
    claimed.push(key);
    addSpellUseClaimant({ key, claims: () => true, cast: async () => {}, ...spec });
  };

  await run(async (item) => {
    await item._useSpell({ a: 1 });
    assert.equal(item.cast, 1, "no claimant: the system's cast runs once");
    assert.deepEqual(item.options, [{ a: 1 }], "and receives the options it was given");
    await item._useSpell();
    assert.deepEqual(item.options[1], {}, "an absent options bag reaches the system as an empty one");
  });
  assert.deepEqual(wrapCalls[0], ["acks-extras", "CONFIG.Item.documentClass.prototype._useSpell", "MIXED"], "one MIXED wrapper, under the module id");
  assert.equal(wrapCalls.length, 1);

  await run(async (item) => {
    const seen = [];
    claimant("a", { cast: async (it, options, spend) => { seen.push([it, options, typeof spend]); } });
    await item._useSpell({ b: 2 });
    assert.equal(item.cast, 0, "a claimant that never spends costs the spell nothing");
    assert.deepEqual(seen, [[item, { b: 2 }, "function"]], "the claimant is handed the item, the options and spend");
  });

  await run(async (item) => {
    let reached;
    claimant("a", { cast: async (it, options, spend) => {
      assert.equal(item.cast, 0, "nothing has run before spend is called");
      reached = [await spend(), await spend()];
      assert.equal(item.cast, 1, "two calls to spend run the system's cast once");
    } });
    await item._useSpell({ c: 3 });
    assert.equal(item.cast, 1);
    assert.deepEqual(item.options, [{ c: 3 }], "spend runs the system's method with the call's options");
    assert.deepEqual(reached, [true, true], "both calls settle true on the one cast");
  });

  await run(async (item) => {
    logged.length = 0;
    let late;
    claimant("a", { cast: async (it, o, spend) => { late = spend; } });
    await item._useSpell();
    assert.equal(item.cast, 0, "a claimant that returns without spending spends nothing");
    const answer = await late();
    assert.equal(answer, false, "a spend after cast returned resolves false");
    assert.equal(item.cast, 0, "and the system's cast never runs");
    assert.equal(logged.length, 1, "and one error is logged");
    assert.match(logged[0], /claimant "a" called spend after its cast returned; the cast was not counted/);
    assert.equal(await late(), false, "a second late spend answers the same");
    assert.equal(item.cast, 0);

    logged.length = 0;
    let early;
    claimant("a", { cast: async (it, o, spend) => { early = spend; assert.equal(await spend(), true, "spend before cast returns resolves true"); } });
    await item._useSpell();
    assert.equal(item.cast, 1);
    assert.equal(await early(), false, "a spend after a cast that spent is still late, and does not run the system's cast again");
    assert.equal(item.cast, 1, "the cast is counted once");
    assert.equal(logged.length, 1);
  });

  await run(async (item) => {
    let asked = 0;
    let cast = 0;
    claimant("a", { claims: () => false, cast: async () => { cast += 1; } });
    claimant("b", { claims: () => { asked += 1; return false; } });
    await item._useSpell();
    assert.equal(cast, 0, "a claimant whose claims is false is skipped");
    assert.equal(asked, 1, "every claimant is asked");
    assert.equal(item.cast, 1, "and the system's cast runs");
  });

  await run(async (item) => {
    logged.length = 0;
    const order = [];
    claimant("a", { claims: () => { order.push("a"); throw new Error("claims broke"); }, cast: async () => order.push("a-cast") });
    claimant("b", { claims: () => { order.push("b"); return true; }, cast: async (it, o, spend) => { order.push("b-cast"); await spend(); } });
    claimant("c", { claims: () => { order.push("c"); return true; }, cast: async () => order.push("c-cast") });
    await item._useSpell();
    assert.deepEqual(order, ["a", "b", "b-cast"], "a throwing claims is passed over, the first true wins and the rest are not asked");
    assert.equal(item.cast, 1);
    assert.match(logged[0], /claimant "a" threw in claims/, "and the throw is logged");
    removeSpellUseClaimant("b");
    removeSpellUseClaimant("c");
    await item._useSpell();
    assert.equal(item.cast, 2, "with no claimant left that claims, the system's cast runs");
  });

  await run(async (item) => {
    let cast = 0;
    claimant("a", { claims: async () => true, cast: async () => { cast += 1; } });
    claimant("b", { claims: () => "yes", cast: async () => { cast += 1; } });
    await item._useSpell();
    assert.equal(cast, 0, "only an answer of exactly true claims: a promise or a string declines");
    assert.equal(item.cast, 1, "and the system's cast runs");
  });

  await run(async (item) => {
    logged.length = 0;
    claimant("only", { claims: () => { throw new Error("claims broke"); } });
    await item._useSpell();
    assert.equal(item.cast, 1, "a throwing claims with no other claimant falls through to the system");
  });

  await run(async (item) => {
    logged.length = 0;
    claimant("a", { cast: async () => { throw new Error("cast broke"); } });
    await item._useSpell();
    assert.equal(item.cast, 0, "a throwing cast spends nothing");
    assert.match(logged[0], /claimant "a" threw in cast; nothing was spent/);
    claimant("a", { cast: async (it, o, spend) => { await spend(); throw new Error("after spend"); } });
    await item._useSpell();
    assert.equal(item.cast, 1, "a cast that throws after spend keeps the spend, once");
    assert.match(logged[1], /already spent/);
    claimant("a", { cast: async (it, o, spend) => { void spend(); } });
    await item._useSpell();
    assert.equal(item.cast, 2, "a spend the claimant did not await has settled when the wrapper's promise does");
  });

  await run(async (item) => {
    let done = false;
    claimant("a", { cast: async (it, o, spend) => { await new Promise((r) => setTimeout(r, 15)); await spend(); done = true; } });
    const settled = item._useSpell();
    assert.equal(done, false, "the cast has not finished when the call returns");
    await settled;
    assert.equal(done, true, "the promise settles when the claimant's cast does");
    assert.equal(item.cast, 1);
  });

  await run(async (item) => {
    const order = [];
    claimant("a", { cast: async () => order.push("first") });
    claimant("b", { cast: async () => order.push("b") });
    claimant("a", { cast: async () => order.push("replacement") });
    await item._useSpell();
    assert.deepEqual(order, ["replacement"], "a duplicate key replaces the earlier claimant, keeping its place");
    assert.equal(removeSpellUseClaimant("a"), true);
    assert.equal(removeSpellUseClaimant("a"), false, "a key already removed reports it");
  });

  await run(async (item) => {
    const registered = wrapCalls.length;
    installSpellUsePatch();
    let cast = 0;
    claimant("a", { cast: async (it, o, spend) => { cast += 1; await spend(); } });
    await item._useSpell();
    assert.equal(cast, 1, "installing again adds no second layer");
    assert.equal(item.cast, 1);
    assert.equal(wrapCalls.length, registered, "the second install on the same class registers nothing");
  });

  await run(async (item) => {
    claimant("a", { cast: async (it, o, spend) => { await spend(); } });
    await item._useSpell();
    assert.equal(item.cast, 1, "without libWrapper the method is wrapped directly and a claimant still takes the cast");
    removeSpellUseClaimant("a");
    await item._useSpell();
    assert.equal(item.cast, 2, "and with none the system's method runs");
  }, { wrapper: null });

  assert.throws(() => addSpellUseClaimant({ key: "", claims: () => true, cast: async () => {} }), TypeError, "a claimant needs a key");
  assert.throws(() => addSpellUseClaimant({ key: "x", claims: () => true }), TypeError, "a claimant needs both functions");
  n++;
  console.log("ok - the cast seam: a claimant takes a cast over, spends once, and never costs the table its cast");
})();

// Score bounds come off the system's schema field per actor type, never from
// a literal. Invented ranges: a character's morale -3..7, a monster's -9..2,
// loyalty bounded below only.
{
  const saved = globalThis.CONFIG;
  const field = (min, max) => ({ min, max });
  const fields = {
    character: { "details.morale": field(-3, 7), "retainer.loyalty": field(-5, undefined) },
    monster: { "details.morale": field(-9, 2) },
  };
  globalThis.CONFIG = {
    Actor: { dataModels: Object.fromEntries(Object.entries(fields).map(([type, f]) => [type, { schema: { getField: (p) => f[p] } }])) },
  };
  try {
    assert.deepEqual(moraleBounds("character"), { min: -3, max: 7 }, "a character's morale range is its schema field's");
    assert.deepEqual(moraleBounds("monster"), { min: -9, max: 2 }, "a monster's is its own");
    assert.deepEqual(loyaltyBounds("character"), { min: -5, max: null }, "an unbounded side is null");
    assert.deepEqual(loyaltyBounds("monster"), { min: null, max: null }, "a type without the field bounds nothing");
    assert.deepEqual(schemaBounds("nope", "details.morale"), { min: null, max: null }, "an unknown type bounds nothing");
    assert.equal(clampScore(9.4, moraleBounds("character")), 7, "a score above the range is held to its top");
    assert.equal(clampScore(-12, moraleBounds("monster")), -9, "a monster keeps its own floor");
    assert.equal(clampScore(40, loyaltyBounds("character")), 40, "an open side leaves the score alone");
    assert.equal(clampScore(2.6), 3, "no bounds only rounds");
    globalThis.CONFIG = undefined;
    assert.deepEqual(moraleBounds("character"), { min: null, max: null }, "no CONFIG bounds nothing");
  } finally {
    globalThis.CONFIG = saved;
  }
  const groupSource = readFileSync(new URL("../scripts/lib/data/group-data.mjs", import.meta.url), "utf8");
  assert.ok(!/Math\.max\(\s*-?\d+\s*,\s*Math\.min\(\s*-?\d+/.test(groupSource), "a group's morale holds no literal range");
  n++;
  console.log("ok - score bounds: the system's schema range per type, an open side stays open, a group reads it too");
}

/* ---------------------------------------------------------------- */
/*  Scoping: alignment reader, kinds, enemies, anyOf                  */
/* ---------------------------------------------------------------- */

t("alignmentKey folds the words a sheet or a page writes to an ALIGNMENTS key, and anything else to null", () => {
  for (const [text, key] of [["L", "lawful"], ["Lawful", "lawful"], ["law", "lawful"], ["  LAWFUL good ", "lawful"], ["c", "chaotic"], ["Chaos", "chaotic"], ["Chaotic", "chaotic"], ["N", "neutral"], ["neutral", "neutral"]]) {
    assert.equal(vocab.alignmentKey(text), key, `"${text}"`);
    assert.ok(Object.hasOwn(vocab.ALIGNMENTS, key), "every key it answers is an ALIGNMENTS key");
  }
  for (const text of ["None", "", "  ", null, undefined, "evil", "good", "3"]) assert.equal(vocab.alignmentKey(text), null, `"${text}" names none`);
  assert.equal(actorAlignment({ system: { details: { alignment: "Chaotic" } } }), "chaotic", "an actor's sheet is read through it");
  assert.equal(actorAlignment({ system: {} }), null);
});

t("hasScope counts kinds, an alignment, the source's alignment, an enemy test and an anyOf, and not a tone", () => {
  assert.equal(vocab.hasScope({}), false);
  assert.equal(vocab.hasScope(undefined), false);
  assert.equal(vocab.hasScope({ vsKinds: [], anyOf: [] }), false, "empty lists declare nothing");
  assert.equal(vocab.hasScope({ vsEnemy: false }), false);
  assert.equal(vocab.hasScope({ tones: ["diplomacy"] }), false, "a tone is the roll's, not the target's");
  for (const scope of [{ vsKinds: ["x"] }, { vsAlignment: "lawful" }, { vsAlignmentOf: "source" }, { vsEnemy: true }, { anyOf: [{ vsEnemy: true }] }]) {
    assert.equal(vocab.hasScope(scope), true, JSON.stringify(scope));
  }
});

t("scopeApplies: except against a fixed alignment and against the source's", () => {
  const fixed = { vsAlignment: "lawful", vsAlignmentMode: "except" };
  assert.deepEqual(vocab.scopeApplies(fixed, { alignment: "chaotic" }), { applies: true, sign: 1, undetermined: false });
  assert.equal(vocab.scopeApplies(fixed, { alignment: "lawful" }).applies, false);
  assert.equal(vocab.scopeApplies(fixed, {}).undetermined, true, "no alignment known is undetermined");
  const ofSource = { vsAlignmentOf: "source", vsAlignmentMode: "except" };
  assert.equal(vocab.scopeApplies(ofSource, { alignment: "neutral", sourceAlignment: "lawful" }).applies, true);
  assert.equal(vocab.scopeApplies(ofSource, { alignment: "lawful", sourceAlignment: "lawful" }).applies, false);
  assert.equal(vocab.scopeApplies(ofSource, { alignment: "lawful" }).undetermined, true, "a source with no alignment settles nothing");
  assert.equal(vocab.scopeApplies(ofSource, { sourceAlignment: "lawful" }).undetermined, true, "nor does a target with none");
  const gate = { vsAlignmentOf: "source" };
  assert.equal(vocab.scopeApplies(gate, { alignment: "lawful", sourceAlignment: "lawful" }).applies, true, "a source gate applies to the same alignment");
  assert.equal(vocab.scopeApplies(gate, { alignment: "chaotic", sourceAlignment: "lawful" }).applies, false);
  const signed = { vsAlignment: "lawful", vsAlignmentMode: "sign" };
  assert.deepEqual(vocab.scopeApplies(signed, { alignment: "chaotic" }), { applies: true, sign: -1, undetermined: false }, "the sign flip is untouched");
});

t("scopeApplies: vsEnemy is true for an enemy, fails for a friend and is undetermined when unknown", () => {
  const scope = { vsEnemy: true };
  assert.equal(vocab.scopeApplies(scope, { enemy: true }).applies, true);
  assert.deepEqual(vocab.scopeApplies(scope, { enemy: false }), { applies: false, sign: 1, undetermined: false });
  for (const enemy of [null, undefined]) assert.equal(vocab.scopeApplies(scope, { enemy }).undetermined, true);
  assert.equal(vocab.scopeApplies({ vsEnemy: false }, { enemy: false }).applies, true, "a false flag declares no test");
});

t("scopeApplies: anyOf applies when a branch does, is undetermined when none does and one is, and fails otherwise", () => {
  const effect = {
    anyOf: [
      { vsEnemy: true, vsAlignmentOf: "source", vsAlignmentMode: "except" },
      { vsKinds: ["alpha", "beta"], vsAlignment: "chaotic" },
    ],
  };
  const verdict = (ctx) => {
    const r = vocab.scopeApplies(effect, ctx);
    return r.applies ? "applies" : r.undetermined ? "undetermined" : "fails";
  };
  const enemyOther = { enemy: true, alignment: "neutral", sourceAlignment: "lawful" };
  assert.equal(verdict(enemyOther), "applies", "branch one alone");
  assert.equal(verdict({ enemy: false, alignment: "chaotic", kinds: ["beta"] }), "applies", "branch two alone");
  assert.equal(verdict({ ...enemyOther, kinds: ["gamma"] }), "applies", "a failing branch does not mask a passing one");
  assert.equal(verdict({ enemy: false, alignment: "lawful", sourceAlignment: "lawful", kinds: ["gamma"] }), "fails", "both determined false");
  assert.equal(verdict({ enemy: false, alignment: "neutral", sourceAlignment: "lawful", kinds: ["alpha"] }), "fails", "kinds met but the alignment fails, and branch one fails on the enemy test");
  assert.equal(verdict({ enemy: null, alignment: "neutral", sourceAlignment: "lawful", kinds: ["gamma"] }), "undetermined", "branch one cannot be settled and branch two fails");
  assert.equal(verdict({ enemy: false, alignment: "chaotic" }), "undetermined", "branch two has no kinds to read");
  assert.equal(verdict({}), "undetermined");
  // A branch never carries a sign: a sign mode there is a gate.
  const sign = { anyOf: [{ vsAlignment: "lawful", vsAlignmentMode: "sign" }] };
  assert.deepEqual(vocab.scopeApplies(sign, { alignment: "chaotic" }), { applies: false, sign: 1, undetermined: false });
  // A branch that declares no clause settles nothing; the effect's own clauses are ANDed with it.
  assert.equal(vocab.scopeApplies({ anyOf: [{}] }, {}).undetermined, true);
  const both = { vsKinds: ["alpha"], anyOf: effect.anyOf };
  assert.equal(vocab.scopeApplies(both, { kinds: ["gamma"], ...enemyOther }).applies, false, "a failing top-level clause beats a passing branch");
  assert.equal(vocab.scopeApplies(both, { kinds: ["alpha"], ...enemyOther }).applies, true);
  assert.equal(vocab.scopeApplies(both, { kinds: ["gamma"], enemy: null }).applies, false, "and beats an undetermined anyOf");
});

t("creatureKinds: types, summoned, the defined term enchanted, character, and an untyped monster is empty", () => {
  const monster = (types, summoner) => ({
    type: "monster",
    getFlag: (scope, key) => (scope === "acks-extras" && key === "extras" ? { types } : scope === "acks-extras" && key === "summonedBy" ? summoner : undefined),
  });
  assert.deepEqual([...creatureKinds(monster(["Beta"]))], ["beta"], "a type is lowercased and nothing is added to it");
  assert.deepEqual([...creatureKinds(monster(new Set(["undead"])))].sort(), ["enchanted", "undead"], "a set of types reads like a list");
  for (const type of ["construct", "enchanted", "incarnation"]) assert.ok(creatureKinds(monster([type])).has("enchanted"), `${type} is enchanted`);
  assert.ok(!creatureKinds(monster(["beta"])).has("enchanted"));
  assert.deepEqual([...creatureKinds(monster(["beta"], "Actor.x"))].sort(), ["beta", "enchanted", "summoned"], "a summoned creature is enchanted whatever its type");
  assert.deepEqual([...creatureKinds(monster([], "Actor.x"))].sort(), ["enchanted", "summoned"]);
  assert.equal(creatureKinds(monster([])).size, 0, "an untyped, unsummoned monster is empty");
  assert.equal(creatureKinds({ type: "monster", getFlag: () => undefined }).size, 0, "a monster with no stat block is empty");
  assert.deepEqual([...creatureKinds({ type: "character", getFlag: () => undefined })], ["character"]);
  assert.equal(creatureKinds(null).size, 0);
});

t("inService: a character is in service while marked a retainer with an employer named; core's dismissal leaves the mark and clears the employer", () => {
  const actor = (retainer) => ({ system: { retainer } });
  assert.equal(inService(actor({ enabled: true, managerid: "boss" })), true);
  assert.equal(inService(actor({ enabled: true, managerid: "" })), false, "a dismissed character is free");
  assert.equal(inService(actor({ enabled: true })), false, "no employer field is no employer");
  assert.equal(inService(actor({ enabled: false, managerid: "boss" })), false, "an employer with the block off is not service");
  assert.equal(inService(actor({})), false);
  assert.equal(inService({ system: {} }), false);
  assert.equal(inService(null), false);
});

{
  const { occupantKindOf, OCCUPANT_KIND } = await import("../scripts/lib/place.mjs");
  t("occupantKindOf: a dismissed character is an ordinary occupant, not a henchman", () => {
    const actor = (retainer) => ({ type: "character", system: { retainer } });
    assert.equal(occupantKindOf(actor({ enabled: true, managerid: "boss" })), OCCUPANT_KIND.HENCHMAN);
    assert.equal(occupantKindOf(actor({ enabled: true, managerid: "" })), OCCUPANT_KIND.ACTOR);
    assert.equal(occupantKindOf(actor({ enabled: false, managerid: "" })), OCCUPANT_KIND.ACTOR);
  });
}

t("areEnemies: friendly against hostile is true, one side false, neutral secret and missing are unknown", () => {
  const prior = globalThis.CONST;
  globalThis.CONST = { TOKEN_DISPOSITIONS: { FRIENDLY: 7, HOSTILE: 3, NEUTRAL: 0, SECRET: -9 } };
  try {
    const tok = (disposition) => ({ disposition });
    assert.equal(areEnemies(tok(7), tok(3)), true);
    assert.equal(areEnemies(tok(3), tok(7)), true, "in either order");
    assert.equal(areEnemies(tok(7), tok(7)), false);
    assert.equal(areEnemies(tok(3), tok(3)), false);
    assert.equal(areEnemies(tok(0), tok(3)), null, "a neutral token is unknown");
    assert.equal(areEnemies(tok(7), tok(-9)), null, "a secret token is unknown");
    assert.equal(areEnemies(tok(7), null), null);
    assert.equal(areEnemies(undefined, undefined), null);
    assert.equal(areEnemies({ document: { disposition: 7 } }, { document: { disposition: 3 } }), true, "a placeable reads its document");
  } finally {
    globalThis.CONST = prior;
  }
});

{
  const { modifierDisposition, DISPOSITION } = await import("../scripts/lib/typed-modifiers.mjs");
  t("a row's scope reaches its roll: modifierDisposition treats the new scope fields as roll scope", () => {
    const base = { type: "modifier", target: "ac", mode: "add", value: { kind: "flat", flat: 1 } };
    for (const scope of [{ vsEnemy: true }, { vsAlignmentOf: "source" }, { anyOf: [{ vsEnemy: true }] }]) {
      assert.equal(modifierDisposition({ ...base, ...scope }).kind, DISPOSITION.AT_ROLL, JSON.stringify(scope));
    }
  });
}

{
  const { coreDamageKey, weaponBaseDamage, extraordinaryOf, silverOf, damageTypeUpdate, damageTypeOf, ownDamageType } = await import("../scripts/lib/damage-type.mjs");
  const MODULE = "acks-extras";
  /** A live-shaped weapon: `types` is a Set, as the system's SetField hydrates it. */
  const weapon = ({ types = [], extraordinary, flags = {} } = {}) => ({
    system: { damage: { base: { types: new Set(types), ...(extraordinary === undefined ? {} : { extraordinary }) } } },
    getFlag: (m, k) => (m === MODULE ? flags[k] : undefined),
  });

  t("coreDamageKey: every vocabulary key is the system's, and varies is variesByWeapon", () => {
    for (const key of Object.keys(vocab.DAMAGE_TYPES)) {
      assert.equal(coreDamageKey(key), key === "varies" ? "variesByWeapon" : key, key);
    }
    assert.equal(Object.keys(vocab.DAMAGE_TYPES).length, 13);
  });
  t("coreDamageKey: a key the system does not accept is null", () => {
    assert.equal(coreDamageKey("zorp"), null);
    assert.equal(coreDamageKey(""), null);
    assert.equal(coreDamageKey(null), null);
    assert.equal(coreDamageKey("toString"), null);
  });
  t("coreDamageKey: the weapon schema's own choices decide where there is one", () => {
    globalThis.CONFIG = { Item: { dataModels: { weapon: { schema: { getField: () => ({ element: { choices: { fire: {}, variesByWeapon: {} } } }) } } } } };
    try {
      assert.equal(coreDamageKey("fire"), "fire");
      assert.equal(coreDamageKey("varies"), "variesByWeapon");
      assert.equal(coreDamageKey("cold"), null, "a vocabulary key the schema does not list");
    } finally {
      delete globalThis.CONFIG;
    }
  });
  t("weaponBaseDamage: the die, the system's type key and the extraordinary mark", () => {
    assert.deepEqual(weaponBaseDamage("1d6", "fire", true), { base: { formula: "1d6", types: ["fire"], extraordinary: true } });
    assert.deepEqual(weaponBaseDamage("1d6", "varies"), { base: { formula: "1d6", types: ["variesByWeapon"] } });
    assert.deepEqual(weaponBaseDamage(undefined), { base: { formula: "" } });
    assert.deepEqual(weaponBaseDamage("1d4", "zorp", null), { base: { formula: "1d4" } }, "an unknown type and an unset mark write nothing");
  });
  t("damageTypeOf: core's types alone, so a flag where core is silent answers nothing", () => {
    assert.equal(damageTypeOf(weapon({ types: ["fire"], flags: { damageType: "slashing" } })), "fire");
    assert.equal(damageTypeOf(weapon({ types: [], flags: { damageType: "slashing" } })), null);
    assert.equal(damageTypeOf(weapon({ types: [], flags: { damageTypeOverride: "slashing" } })), null);
    assert.equal(damageTypeOf(weapon({ types: ["fire"], flags: { damageTypeOverride: "slashing" } })), "fire");
    assert.equal(damageTypeOf(weapon({ types: ["variesByWeapon"] })), "varies");
    assert.equal(damageTypeOf(null), null);
  });
  t("damageTypeOf: equipment's classifier is never asked", () => {
    const had = globalThis.acksExtras;
    let asked = 0;
    globalThis.acksExtras = { equipment: { classifyWeapon: () => (asked++, { type: "piercing" }) } };
    try {
      assert.equal(damageTypeOf(weapon({ types: [] })), null);
      assert.equal(damageTypeOf(weapon({ types: ["cold"] })), "cold");
      assert.equal(asked, 0);
    } finally {
      globalThis.acksExtras = had;
    }
  });
  t("ownDamageType: reads core only, never the flag", () => {
    assert.equal(ownDamageType(weapon({ types: [], flags: { damageType: "slashing" } })), null);
    assert.equal(ownDamageType(weapon({ types: ["cold"], flags: { damageType: "slashing" } })), "cold");
  });
  t("extraordinaryOf: only the system's own field is true", () => {
    assert.equal(extraordinaryOf(weapon({ extraordinary: true })), true);
    assert.equal(extraordinaryOf(weapon({ extraordinary: false, flags: { extraordinary: true } })), false);
    assert.equal(extraordinaryOf(weapon({ flags: { extraordinary: true } })), false);
    assert.equal(extraordinaryOf(null), false);
  });
  t("silverOf: only the system's special.silver is true", () => {
    assert.equal(silverOf({ system: { special: { silver: true } } }), true);
    assert.equal(silverOf({ system: { special: { silver: false } } }), false);
    assert.equal(silverOf({ system: { special: {} } }), false);
    assert.equal(silverOf({ name: "Silver Sword", system: {}, getFlag: () => true }), false, "neither a name nor a flag");
    assert.equal(silverOf({ system: { silver: true } }), false, "the field is special.silver");
    assert.equal(silverOf(null), false);
  });
  t("damageTypeUpdate: a pick replaces the set, a blank clears it, varies maps", () => {
    assert.deepEqual(damageTypeUpdate("cold"), { "system.damage.base.types": ["cold"] });
    assert.deepEqual(damageTypeUpdate("varies"), { "system.damage.base.types": ["variesByWeapon"] });
    assert.deepEqual(damageTypeUpdate(""), { "system.damage.base.types": [] });
    assert.deepEqual(damageTypeUpdate(null), { "system.damage.base.types": [] });
  });
}

// Lighting a torch from a stack takes one off the stack, where the stack keeps a plain-number quantity.
await (async () => {
  const { prepareToLight } = await import("../scripts/lib/light.mjs");
  const prior = globalThis.acksExtras;
  globalThis.acksExtras = {};
  try {
    const writes = [];
    const stack = { id: "t1", name: "Torches", type: "item", system: { cost: 0, weight6: 0, quantity: 4 }, update: async (u) => { writes.push(u); } };
    const ok = await prepareToLight({ name: "Bearer", items: [stack] }, "torch");
    assert.equal(ok, true);
    assert.deepEqual(writes, [{ "system.quantity": 3 }], "one torch leaves the stack, written at the plain field");
    const blade = { id: "w1", name: "Torch", type: "weapon", system: { cost: 0, weight6: 0, equipped: false, quantity: 1 }, update: async (u) => writes.push(u) };
    writes.length = 0;
    await prepareToLight({ name: "Bearer", items: [blade] }, "torch");
    assert.deepEqual(writes, [], "a torch carried as a weapon is never taken off a stack");
    const bundle = { ...blade, id: "w3", system: { ...blade.system, quantity: 3 } };
    await prepareToLight({ name: "Bearer", items: [bundle] }, "torch");
    assert.deepEqual(writes, [], "nor is a row of three torch weapons: its count is torches, not fuel");
  } finally {
    globalThis.acksExtras = prior;
  }
  n++;
  console.log("ok - prepareToLight: a plain-number stack loses one, a weapon torch loses none");
})();

{
  // The system's create seeds its new-actor flag ahead of the caller's system data; a module sub-type drops it.
  const { clearNewOnModuleType } = await import("../scripts/lib/actor-compat.mjs");
  const doc = (type, isNew) => {
    const d = { type, _source: { system: { isNew } }, writes: [] };
    d.updateSource = (u) => { d.writes.push(u); d._source.system.isNew = u["system.isNew"]; };
    return d;
  };
  const group = doc("acks-extras.group", true);
  clearNewOnModuleType(group);
  assert.deepEqual(group.writes, [{ "system.isNew": false }]);
  const monster = doc("monster", true);
  clearNewOnModuleType(monster);
  assert.deepEqual(monster.writes, [], "the system's own types keep the flag");
  const quiet = doc("acks-extras.group", false);
  clearNewOnModuleType(quiet);
  assert.deepEqual(quiet.writes, [], "nothing to clear writes nothing");
  const foreign = doc("other-module.thing", true);
  clearNewOnModuleType(foreign);
  assert.deepEqual(foreign.writes, [], "another module's sub-type is its own business");
  n++;
  console.log("ok - a module sub-type's create drops the system's new-actor flag");
}

{
  // The template editor's Default select writes through setAxisDefault; deleting an option goes through removeAxisOption.
  const { setAxisDefault, removeAxisOption } = await import("../scripts/lib/template-logic.mjs");
  const axes = () => [
    { key: "kind", options: [{ key: "a" }, { key: "b" }], default: "a" },
    { key: "extras", multi: true, options: [{ key: "x" }] },
    { key: "size", options: [{ key: "s" }] },
  ];
  const set = setAxisDefault(axes(), "size", "s");
  assert.equal(set.find((a) => a.key === "size").default, "s", "a default names one of the axis's options");
  assert.equal(set.find((a) => a.key === "kind").default, "a", "other axes are untouched");
  assert.equal(setAxisDefault(axes(), "kind", "b").find((a) => a.key === "kind").default, "b", "a default is replaced");
  assert.equal(setAxisDefault(axes(), "kind", "").find((a) => a.key === "kind").default, "", "an empty value clears the default");
  assert.equal(setAxisDefault(axes(), "kind", "gone").find((a) => a.key === "kind").default, "", "a key naming no option clears it");
  assert.equal(setAxisDefault(axes(), "extras", "x").find((a) => a.key === "extras").default, undefined, "a multi axis takes no default");
  const source = axes();
  setAxisDefault(source, "kind", "b");
  assert.equal(source[0].default, "a", "the input array is not mutated");
  const dropped = removeAxisOption(axes(), "kind", "a");
  assert.deepEqual(dropped.find((a) => a.key === "kind").options.map((o) => o.key), ["b"]);
  assert.equal(dropped.find((a) => a.key === "kind").default, "", "deleting the default option clears the default");
  assert.equal(removeAxisOption(axes(), "kind", "b").find((a) => a.key === "kind").default, "a", "deleting another option keeps it");
  n++;
  console.log("ok - the template editor sets, clears and drops an axis default through pure helpers");
}

console.log(`\n${n} tests passed`);
