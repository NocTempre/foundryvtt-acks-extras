/**
 * Pure-logic tests (Foundry-free) for the class-builder derivation engine,
 * run via `npm test`. Table values here are FIXTURES invented for the tests —
 * no book value ships in this repo; a world's real tables arrive by import.
 */
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import { holding, passed, putBack, test, testAsync as atest, until } from "./suite.mjs";
import { Semaphore } from "./semaphore-mock.mjs";
import {
  BUILDER_DOC_ID,
  BUILDER_TABLE_IDS,
  attackBands,
  bandify,
  baseXpCost,
  cleavesValue,
  derivePlan,
  damageBonusKey,
  deriveTradition,
  pointsSpent,
  racialMaxLevel,
  roundToStep,
  savesChassis,
  scaleSlots,
  valueRow,
  xpSchedule,
} from "../scripts/classes/builder-logic.mjs";
import { builderType, classBands, FACTOR_TYPES, priceType, RESEARCH_KINDS, researchOpen, TYPE_VALUES, typeLadder, typeWarnings } from "../scripts/classes/magic-type-cost.mjs";
import { effectiveMagicValue, powerSummary, racialStacking } from "../scripts/classes/builder-powers.mjs";
import { classUpdateData, damageBonusLadder, grantFixedAwards, rebindsHeldClass, syncClassTraining } from "../scripts/classes/apply.mjs";
import { clampLevel, atLevelCap, levelCap } from "../scripts/classes/level-cap.mjs";
import { classForActor, findByRef, chassisBands, ladderRungs, laddersOf } from "../scripts/classes/registry.mjs";
import { poolState, stripHtml, traditionCapAt } from "../scripts/classes/casting.mjs";
import { powerSwitchOf } from "../scripts/classes/power-chip.mjs";
import { casterLevel as resolveCasterLevel } from "../scripts/magic/cast-level.mjs";
import { CLASS_TYPE, LANG_PREFIX } from "../scripts/classes/constants.mjs";
import { builderUpdate } from "../scripts/importer/builder-binding.mjs";
import { awardsAt, awardsThrough, choosableGenerals, spellLanes, admitsSpell, choosableSpells, roundPicks } from "../scripts/classes/grants.mjs";
import { ANSWERED, closesRung, comingWith, grantableRefs, grantsFrom } from "../scripts/classes/picks.mjs";
import {
  rebuildHitPoints,
  rollFullHitPoints,
  firstLevelDieMinimum,
  importedDieMinimum,
  hdAt,
  lastDieLevel,
  storedMaxHp,
  closeHpRolls,
  hitPointRolls,
  withHpRoll,
  hitPointAudit,
  hitPointAuditText,
  parseHd,
  FIRST_LEVEL_RULES,
  HITPOINTS_DOC,
} from "../scripts/classes/hitpoints.mjs";
import { adjusted, freeScore, newAdjusting } from "../scripts/classes/score-adjust.mjs";
import { registerTable, unregisterTable, PRIORITY } from "../scripts/lib/tables.mjs";
import { matchSelectionKey, selectionLabel } from "../scripts/lib/vocab.mjs";
import { choiceOptions } from "../scripts/lib/choice-spec.mjs";
import { libraryPackLabel } from "../scripts/lib/library.mjs";
import { isOffer, offerKey } from "../scripts/classes/pending-choices.mjs";
import { TRAINING_KEYS, normalizeTraining, trainingChanges, trainingOf, withTraining, classTrainingEffect, trainingIsBlank, planTrainingSync } from "../scripts/classes/training-logic.mjs";
import { readFileSync } from "node:fs";
import { LITERACY, languageGrant, languagesFromAbilities, wordPrefixMatch } from "../scripts/classes/languages.mjs";

/* ---------------------------- fixtures ---------------------------- */

/** A builder's racial value for a class with no racial category. */
const NO_RACE = { value: -1 };

const TABLES = {
  budget: {
    basePoints: 4,
    savesPrecedence: ["arcane", "divine", "fighting", "thievery"],
    smoothing: { level: 7, nearest: 5000 },
    postEight: { crusaderThief: 100_000, fighter: 120_000, mage: 150_000 },
    xpFlatAfter: 6, xpGrowth: 2,
    hpPastLastDie: { crusaderMage: 3, fighterThief: 5, afterLevel: 6 },
    // Invented figures: a cap per total of build points, and the one a human
    // class takes; none is a figure the book prints.
    racialCaps: [
      { points: 8, maxLevel: 8 },
      { points: 7, maxLevel: 11 },
      { points: 6, maxLevel: 12 },
      { points: 5, maxLevel: 14 },
      { points: 4, maxLevel: 15 },
    ],
    humanMaxLevel: 16,
    tradeInXp: 250,
  },
  hd: [
    { value: 0, die: "d4", mortalWounds: 0, cost: 0 },
    { value: 1, die: "d6", mortalWounds: 2, cost: 500 },
    { value: 2, die: "d8", mortalWounds: 4, cost: 1000 },
  ],
  fighting: [
    { value: 0, sub: "", label: "Mage", cost: 0, attackAs: "mage", attack: { step: 2, every: 6 }, damage: null, cleaves: "none" },
    { value: 1, sub: "a", label: "Crusader", cost: 500, attackAs: "crusader", attack: { step: 2, every: 4 }, damage: null, cleaves: "half" },
    { value: 1, sub: "b", label: "Thief", cost: 500, attackAs: "thief", attack: { step: 2, every: 4 }, damage: null, cleaves: "half" },
    { value: 2, sub: "", label: "Fighter", cost: 1000, attackAs: "fighter", attack: { step: 2, every: 3 }, damage: { step: 1, every: 3 }, cleaves: "full" },
    { value: 4, sub: "", label: "Hero", cost: 2000, attackAs: "", attack: { step: 3, every: 2 }, damage: { step: 1, every: 3 }, cleaves: "full" },
  ],
  thievery: [
    { value: 0, skills: 0, cost: 0 },
    { value: 1, skills: 4, cost: 250 },
    { value: 2, skills: 8, cost: 500 },
  ],
  magicTypes: {
    arcane: {
      label: "Arcane",
      kind: "vancian",
      repertoire: "arcaneInt",
      savesAs: "mage",
      progenitor: "mage",
      values: [
        { value: 1, cost: 625, fraction: 0.33, slots: [{ atLevel: 1, s1: 1, casterLevel: 0 }, { atLevel: 2, s1: 1, casterLevel: 1 }], delayedSlots: [{ atLevel: 1, casterLevel: 0 }, { atLevel: 2, s1: 1, casterLevel: 1 }] },
        { value: 2, cost: 1250, fraction: 0.5 },
        { value: 4, cost: 2500, fraction: 1, slots: [{ atLevel: 1, s1: 1, casterLevel: 1 }, { atLevel: 2, s1: 2, casterLevel: 2 }] },
        { value: 7, cost: null, fraction: 1.66 },
      ],
    },
    fairie: {
      label: "Fairie",
      kind: "points",
      repertoire: "order",
      savesAs: "crusader",
      progenitor: "witch",
      values: [{ value: 2, cost: 1000, fraction: 0.5 }],
    },
  },
  tradeoffs: [
    { key: "armour.heavyMedium", label: "Armour Heavy → Medium", powersGained: 1, xpDelta: 0 },
    { key: "weapons.broadNarrow", label: "Weapons Broad → Narrow", powersGained: 2, xpDelta: 500 },
  ],
};

const FIGHTER_ATTACK = [
  { minLevel: 1, maxLevel: 3, throw: 10 },
  { minLevel: 4, maxLevel: 6, throw: 8 },
  { minLevel: 7, maxLevel: 9, throw: 6 },
  { minLevel: 10, maxLevel: 12, throw: 4 },
  { minLevel: 13, maxLevel: null, throw: 2 },
];
const CHASSIS_ATTACK = new Map([
  ["fighter", FIGHTER_ATTACK],
  ["mage", [{ minLevel: 1, maxLevel: 6, throw: 10 }, { minLevel: 7, maxLevel: 12, throw: 8 }, { minLevel: 13, maxLevel: null, throw: 6 }]],
]);

const ELF = {
  stacksWith: "arcane",
  stackXpDiscount: 125,
  postEight: [{ chassis: "", delta: 50_000 }],
  // The elf prints no hit-point rate past the last hit die; null is the printed absence.
  hpPastLastDie: null,
  minimumAttributes: [{ attr: "int", min: 9 }],
  values: [
    { value: 1, label: "Elf + 33% Arcane", xpCost: 750, powers: ["def.power.elfTongues"] },
    { value: 2, label: "Elf + 50% Arcane", xpCost: 1375, powers: [] },
    { value: 3, label: "Elf + 66% Arcane", xpCost: 2000, powers: [] },
  ],
};
const DWARF = {
  stacksWith: "",
  postEight: [
    { chassis: "fighter", delta: 10_000 },
    { chassis: "crusaderThief", delta: 30_000 },
  ],
  hpPastLastDie: 2,
  minimumAttributes: [{ attr: "con", min: 9 }],
  values: [{ value: 0, label: "Dwarf", xpCost: 200, powers: ["def.power.hardy", "def.power.dwarfTongues"] }],
};

/* ------------------------------ tests ----------------------------- */

test("contract names are stable", () => {
  assert.equal(BUILDER_DOC_ID, "acks.classBuilder");
  assert.ok(BUILDER_TABLE_IDS.includes("magicTypes"));
});

test("xpSchedule doubles to the imported level, rounds the smoothing level's threshold, then climbs flat", () => {
  const xp = xpSchedule(1750, 12, { smoothing: { level: 7, nearest: 5000 }, flatIncrement: 120_000, flatAfter: 6, growth: 2 });
  // 1750 3500 7000 14000 28000 (L6) → L7 148000 rounded to 150000 → flat steps
  assert.deepEqual(xp.slice(0, 7), [0, 1750, 3500, 7000, 14_000, 28_000, 150_000]);
  assert.equal(xp[7], 270_000);
  assert.equal(xp[8], 390_000);
});

test("xpSchedule stops after the 2nd level where no level for the flat step was imported", () => {
  assert.deepEqual(xpSchedule(1750, 12, { flatIncrement: 120_000 }), [0, 1750]);
});

test("xpSchedule survives a base the tables never answered", () => {
  assert.deepEqual(xpSchedule(null, 3), [0]);
});

test("roundToStep leaves values alone without a step", () => {
  assert.equal(roundToStep(123, 0), 123);
  assert.equal(roundToStep(56_000, 5000), 55_000);
});

test("valueRow honours the fighting a/b split and falls back on value", () => {
  assert.equal(valueRow(TABLES.fighting, 1, "b").label, "Thief");
  assert.equal(valueRow(TABLES.fighting, 1, "a").label, "Crusader");
  assert.equal(valueRow(TABLES.fighting, 2, "").label, "Fighter");
  assert.equal(valueRow(TABLES.fighting, 1).sub, "a"); // first printed row
});

test("pointsSpent counts every category including the racial value", () => {
  const spent = pointsSpent({ hdValue: 1, fighting: { value: 2 }, magic: [{ type: "arcane", value: 1 }], race: { value: 3 } });
  assert.equal(spent, 7);
});

test("powerSummary balances trade-off yields against chosen costs", () => {
  const s = powerSummary(
    { tradeoffs: ["armour.heavyMedium", "weapons.broadNarrow"], powers: [{ ref: "a", cost: 1 }, { ref: "b" }] },
    TABLES,
  );
  assert.deepEqual([s.gained, s.spent, s.left, s.shortLevel], [3, 2, 1, null]);
  // A drawback gives a pick back.
  assert.equal(powerSummary({ powers: [{ ref: "a", cost: -1 }, { ref: "b", cost: 1 }] }, TABLES).left, 0);
});

/** An invented trade: one pick for one at a later level and one later still. */
const TRADES = [{ key: "late", spend: { count: 1, atLevel: 1 }, gain: [{ count: 1, atLevel: 4 }, { count: 1, atLevel: 9 }] }];

test("a trade moves picks to later levels, and a power taken before its pick opens is named", () => {
  const tables = { ...TABLES, powerTrades: TRADES };
  const at = (...levels) => powerSummary({ tradeoffs: ["armour.heavyMedium"], trades: [{ key: "late" }], powers: levels.map((atLevel) => ({ ref: "a", atLevel })) }, tables);
  assert.deepEqual([at(4, 9).left, at(4, 9).shortLevel], [0, null]);
  assert.equal(at(1).shortLevel, 1);
  assert.equal(at(4, 5).shortLevel, 5);
});

test("a thief-skill trade opens later skills, and one no skill took is a power pick", () => {
  const tables = { ...TABLES, powerTrades: TRADES };
  const build = (/** @type {object[]} */ skills, /** @type {object[]} */ unlocks = []) => powerSummary({ thievery: { value: 1, skills, unlocks }, trades: [{ key: "late", skills: true }], powers: [] }, tables);
  // Three of the four picks stay at 1st; the two later ones are free for powers.
  assert.deepEqual([build(["a", "b", "c"]).skillsExpected, build(["a", "b", "c"]).left], [3, 2]);
  const late = build(["a", "b", "c", "d"], [{ ref: "d", atLevel: 4 }]);
  assert.deepEqual([late.skillsExpected, late.left, late.skillShortLevel], [4, 1, null]);
  assert.equal(build(["a", "b", "c", "d"]).skillShortLevel, 1);
});

test("Derive grants the chosen powers and skills at their levels, and leaves a hand's awards alone", () => {
  const builder = { hdValue: 1, race: NO_RACE, powers: [{ ref: "p", name: "P", atLevel: 5 }, { ref: "q", name: "Q" }], thievery: { value: 1, skills: ["s"], unlocks: [{ ref: "s", atLevel: 3 }] } };
  const skillLadders = new Map([["s", { key: "s", label: "S", values: [{ atLevel: 1, value: 9 }, { atLevel: 2, value: 8 }, { atLevel: 4, value: 7 }] }]]);
  const derive = (awards, b = builder) => derivePlan({ builder: b, tables: TABLES, race: null, skillLadders, held: { awards, hasKeys: true } }).update;
  const hand = [{ atLevel: 1, kind: "fixed", ref: "q" }, { atLevel: 2, kind: "choice", ref: "" }];
  const first = derive(hand);
  assert.equal(first.awards.map((a) => `${a.atLevel}${a.ref}${a.derived ? "*" : ""}`).join(" "), "1q 2 3s* 5p*");
  assert.deepEqual(first.ladders.find((l) => l.key === "s").values, [{ atLevel: 3, value: 8 }, { atLevel: 4, value: 7 }]);
  // Again with the picks gone: only what Derive wrote goes with them.
  assert.deepEqual(derive(first.awards, { hdValue: 1, race: NO_RACE }).awards, hand);
  assert.equal(derive(hand, { hdValue: 1, race: NO_RACE }).awards, undefined);
});

test("a power that raises the maximum level raises the cap once, from the race or by choice", () => {
  const raise = { id: "r", name: "Raise", flags: { "acks-extras": { extras: { effects: [{ type: "modifier", target: "maximumLevel", mode: "add", value: 2 }] } } } };
  const cap = (builder, race = null) => derivePlan({ builder: { hdValue: 1, race: NO_RACE, ...builder }, tables: TABLES, race, powerDocs: new Map([["r", raise]]) }).update.maximumLevel;
  assert.equal(cap({}), 16);
  assert.equal(cap({ powers: [{ ref: "r" }] }), 18);
  const race = { values: [{ value: 0, xpCost: 0, powers: ["r"] }] };
  assert.equal(cap({ fighting: { value: 3 }, race: { value: 0 }, powers: [{ ref: "r" }] }, race), 17);
});

test("a race moves the hit die, limits a category, and casts by its value alone", () => {
  const race = { ...ELF, key: "elf", hitDieSteps: -1, categoryLimits: [{ category: "fighting", max: 1 }] };
  const plan = derivePlan({ builder: { hdValue: 1, fighting: { value: 2, sub: "" }, race: { value: 1 } }, tables: TABLES, race, chassisAttack: CHASSIS_ATTACK });
  assert.equal(plan.update.hitDie, "1d4");
  assert.ok(plan.issues.some((i) => i.key === "categoryOver" && i.category === "fighting"));
  assert.deepEqual(plan.update.casting.map((t) => t.key), ["arcane"]);
});

test("the category values open strongholds, magic items and key attributes", () => {
  const strongholds = [
    { key: "keep", label: "Keep", minimum: 7, followers: "some", needs: [{ of: "fighting", from: 1 }] },
    { key: "hall", label: "Hall", minimum: 9, followers: "kin", needs: [{ of: "elf", from: 0 }] },
  ];
  const tables = { ...TABLES, strongholds, budget: { ...TABLES.budget, itemsFrom: 2, keysFrom: 2, strongholdPower: { stronghold: "keep", atLevel: 6 } } };
  const derive = (builder, race = null, hasKeys = false) =>
    derivePlan({ builder: { hdValue: 1, race: NO_RACE, ...builder }, tables, race, chassisAttack: CHASSIS_ATTACK, chassisKeys: new Map([["fighter", ["str"]], ["thief", ["dex"]]]), held: { awards: [], hasKeys } });
  const plan = derive({ fighting: { value: 2 }, thievery: { value: 2, skills: [] }, stronghold: "keep" });
  assert.deepEqual(plan.update.stronghold, { name: "Keep", minimum: 7, followers: "some" });
  assert.deepEqual([plan.summary.powers.gained, plan.update.magicItemsAs, plan.update.keyAttributes], [1, ["fighter", "thief"], ["str", "dex"]]);
  assert.equal(derive({ fighting: { value: 2 } }, null, true).update.keyAttributes, undefined, "stated key attributes stand");
  assert.ok(derive({ stronghold: "hall" }).issues.some((i) => i.key === "strongholdClosed"));
  // A race's own stronghold brings the pick too, unless the class casts.
  const kin = { key: "elf", values: [{ value: 0, xpCost: 0, powers: [] }] };
  const hall = { fighting: { value: 1 }, race: { value: 0 }, stronghold: "hall" };
  assert.equal(derive(hall, kin).summary.powers.gained, 1);
  assert.equal(derive({ ...hall, magic: [{ type: "arcane", value: 2 }] }, kin).summary.powers.gained, 0);
});

test("racial stacking raises the stacked category's effective value", () => {
  const stacking = racialStacking({ race: { value: 3 } }, ELF);
  assert.equal(stacking.stackValue, 3);
  assert.equal(effectiveMagicValue({ type: "arcane", value: 1 }, stacking), 4);
  assert.equal(effectiveMagicValue({ type: "divine", value: 1 }, stacking), 1);
});

/* A magic type of one's own. Every figure is invented. */
const TYPE_ROW = { factor: null, closed: false };
/** @returns {import("../scripts/classes/magic-type-cost.mjs").TypeSystem} */
const ownType = (over = {}) => ({
  key: "own", kind: "vancian", progression: "standard", repertoire: "order", savesAs: "crusader", code: false, baseXp: null, spells: [{ ref: "s", level: 2 }, { ref: "t", level: null }],
  factors: { ...Object.fromEntries(FACTOR_TYPES.map((type) => [type, TYPE_ROW])), ...over.factors },
  values: TYPE_VALUES.map((value) => ({ value, power: null, cost: null, powers: value === 1 ? 1 : 0 })),
  research: Object.fromEntries(RESEARCH_KINDS.map((kind) => [kind, ""])),
  ...Object.fromEntries(Object.entries(over).filter(([key]) => key !== "factors")),
});
const TYPE_CHARTS = {
  factors: FACTOR_TYPES.map(() => ({ base: 3, cost: 70 })),
  rules: {
    factor: { min: 2, max: 4, totalMin: 25, totalMax: 40 }, baseXp: { constant: 700, step: 10, floor: 600 }, closed: { total: 2, cost: 7, low: 1, low1: 1 }, improved: { percent: 7, step: 10 },
    prayer: { spells: 1500 }, power: { cost: 30 }, bands: { high: 800, middle: 750 }, research: { brew: 2.5, items: 3 }, saves: { low: 30, high: 35 }, items: { low: 0.5, high: 1.5 }, after: { high: 35, middle: 32, highXp: 7, middleXp: 8, lowXp: 9 },
  },
  category: TYPE_VALUES.map((value) => ({ value, lowPower: value * 25, lowCost: value / 4, highPower: 11 })),
  strengths: [{ power: 25, part: 1, of: 2 }],
  grid: (progression, power, late) => (power === 100 && !late ? [{ atLevel: 1, s1: 1, casterLevel: 1 }] : []),
};

test("a magic type of one's own is priced from its factors, warned of its bounds and spent like a printed one", () => {
  assert.deepEqual([priceType(ownType(), TYPE_CHARTS).total, priceType(ownType(), TYPE_CHARTS).worked], [33, 700]);
  const eased = { factors: { blast: { factor: 2, closed: false } } };
  assert.equal(priceType(ownType(eased), TYPE_CHARTS).worked, 770);
  // The share of a faster progression is taken before the rounding, and rounds up.
  assert.equal(priceType(ownType({ ...eased, progression: "improved" }), TYPE_CHARTS).worked, 830);
  assert.equal(priceType(ownType({ baseXp: 5 }), TYPE_CHARTS).baseXp, 5);
  // A closed type lets one factor under the least, and no factor over the chart's own.
  const shut = { factors: { wall: { factor: null, closed: true }, blast: { factor: 1, closed: false }, death: { factor: 1, closed: false }, healing: { factor: 3.5, closed: false } } };
  assert.deepEqual(typeWarnings(ownType(shut), TYPE_CHARTS).map(({ key, type }) => `${key} ${type}`), ["factorHigh healing", "factorLow death"]);
  const ladder = typeLadder(ownType(), TYPE_CHARTS);
  assert.deepEqual(ladder.map(({ power, cost, spells }) => [power, cost, spells]), [[25, 205, 2], [50, 350, null], [75, 525, null], [100, 700, 3]]);
  assert.equal(typeLadder(ownType({ baseXp: 900 }), TYPE_CHARTS)[0].power, 11);
  /** @param {ReturnType<typeof ownType>} system */
  const open = (system) => Object.fromEntries(researchOpen(system, TYPE_CHARTS).map((row) => [row.kind, row.open]));
  assert.deepEqual([open(ownType()).potions, open(ownType()).items, open(ownType()).unlife, open(ownType()).spells, open(ownType({ repertoire: "studious" })).spells], [false, true, null, false, true]);
  assert.equal(open(ownType({ research: { potions: "open" } })).potions, true);
  assert.deepEqual(classBands(ownType(), TYPE_CHARTS), { saves: "middle", items: "middle", keys: "", afterXp: 8 });

  const tables = { ...TABLES, magicTypes: { ...TABLES.magicTypes, own: builderType(ownType(), "Own", TYPE_CHARTS) } };
  const plan = derivePlan({ builder: { hdValue: 0, race: NO_RACE, magic: [{ type: "own", value: 4 }] }, tables, race: null });
  assert.equal(plan.summary.baseXp, 700);
  assert.deepEqual([plan.update.saveChassis, plan.update.casting[0].slots.length, plan.update.casting[0].spellList, plan.update.casting[0].spellLevels], ["crusader", 1, ["s", "t"], [{ ref: "s", level: 2 }]]);
  assert.equal(plan.update.levels[7].xp - plan.update.levels[6].xp, 8);
});

test("baseXpCost sums categories, race rung, trade-offs, and the elf discount", () => {
  const issues = [];
  const base = baseXpCost(
    {
      hdValue: 1,
      fighting: { value: 2 },
      magic: [{ type: "arcane", value: 1 }],
      race: { value: 3 },
    },
    TABLES,
    ELF,
    issues,
  );
  // 500 + 1000 + 625 − 125 (stack discount) + 2000 (elf 3) = 4000 — the JJ's
  // own spellsword arithmetic, run on fixture rows.
  assert.equal(base, 4000);
  assert.deepEqual(issues, []);
});

test("baseXpCost reports what the tables cannot answer", () => {
  const issues = [];
  baseXpCost({ hdValue: 9, magic: [{ type: "gnostic", value: 1 }], race: { value: 3 } }, TABLES, DWARF, issues);
  const keys = new Set(issues.map((i) => i.key));
  assert.ok(keys.has("missingHdRow"));
  assert.ok(keys.has("unknownMagicType"));
  assert.ok(keys.has("missingRaceRow"));
});

test("bandify compresses equal consecutive throws", () => {
  const bands = bandify([
    { level: 1, value: 10 },
    { level: 2, value: 10 },
    { level: 3, value: 9 },
    { level: 4, value: 9 },
  ]);
  assert.deepEqual(bands, [
    { minLevel: 1, maxLevel: 2, throw: 10 },
    { minLevel: 3, maxLevel: 4, throw: 9 },
  ]);
});

test("attackBands borrows the named chassis and caps at max level", () => {
  const issues = [];
  const bands = attackBands(valueRow(TABLES.fighting, 2), TABLES, 5, CHASSIS_ATTACK, issues);
  assert.deepEqual(bands, [
    { minLevel: 1, maxLevel: 3, throw: 10 },
    { minLevel: 4, maxLevel: 5, throw: 8 },
  ]);
  assert.deepEqual(issues, []);
});

test("attackBands generates from parameters off the fighter base when no chassis fits", () => {
  const issues = [];
  const bands = attackBands(valueRow(TABLES.fighting, 4), TABLES, 4, CHASSIS_ATTACK, issues);
  // base 10, +3 every 2: L1-2 10, L3-4 7
  assert.deepEqual(bands, [
    { minLevel: 1, maxLevel: 2, throw: 10 },
    { minLevel: 3, maxLevel: 4, throw: 7 },
  ]);
  assert.ok(issues.some((i) => i.key === "attackFromParams"));
});

test("attackBands prefers an imported grid over everything", () => {
  const tables = { ...TABLES, attackThrows: [{ level: 1, values: { 2: 9 } }, { level: 2, values: { 2: 9 } }] };
  const bands = attackBands({ value: 2, attackAs: "fighter" }, tables, 2, CHASSIS_ATTACK, []);
  assert.deepEqual(bands, [{ minLevel: 1, maxLevel: 2, throw: 9 }]);
});

test("savesChassis: largest wins, ties break by printed precedence, racial value never counts", () => {
  assert.equal(savesChassis({ fighting: { value: 2 }, magic: [{ type: "arcane", value: 1 }] }, TABLES, null), "fighter");
  // tie fighting 2 vs arcane 2 → arcane precedes fighting in the printed order
  assert.equal(savesChassis({ fighting: { value: 2 }, magic: [{ type: "arcane", value: 2 }] }, TABLES, null), "mage");
  // elf 3 stacks onto arcane 1 for CASTING, but saves ignore the racial
  // value (JJ: "not used … even when the Racial Value stacks") → fighter
  assert.equal(savesChassis({ fighting: { value: 2 }, magic: [{ type: "arcane", value: 1 }], race: { value: 3 } }, TABLES, ELF), "fighter");
});

test("scaleSlots rounds halves up and leaves unprinted cells null", () => {
  const row = scaleSlots({ atLevel: 3, s1: 2, s2: 1, s3: null, s4: null, s5: null, s6: null }, 0.5);
  assert.equal(row.s1, 1);
  assert.equal(row.s2, 1); // 0.5 rounds up
  assert.equal(row.s3, null);
});

test("deriveTradition uses the value's printed grid and lifts its caster ladder", () => {
  const issues = [];
  const d = deriveTradition({ type: "arcane", value: 1 }, TABLES.magicTypes.arcane, null, 14, issues);
  assert.equal(d.tradition.slots.length, 2);
  assert.equal(d.tradition.casterLevel, "arcaneCasterLevel");
  assert.equal(d.ladder.values[0].value, 0); // printed caster level lags
  assert.deepEqual(issues, []);
});

test("deriveTradition scales the 100% grid when the value prints none", () => {
  const d = deriveTradition({ type: "arcane", value: 2 }, TABLES.magicTypes.arcane, null, 14, []);
  assert.equal(d.tradition.slots.length, 2);
  assert.equal(d.tradition.slots[1].s1, 1); // 2 × 0.5
});

test("deriveTradition delayed uses the delayed grid; missing one is an issue", () => {
  const d = deriveTradition({ type: "arcane", value: 1, delayed: true }, TABLES.magicTypes.arcane, null, 14, []);
  assert.equal(d.tradition.slots[0].s1, null); // delayed start
  const issues = [];
  deriveTradition({ type: "arcane", value: 2, delayed: true }, TABLES.magicTypes.arcane, null, 14, issues);
  assert.ok(issues.some((i) => i.key === "missingDelayedGrid"));
});

test("deriveTradition scales a progenitor pool for pool-kind magic", () => {
  const d = deriveTradition({ type: "fairie", value: 2 }, TABLES.magicTypes.fairie, { slots: [], pool: [{ atLevel: 1, value: 4 }] }, 14, []);
  assert.equal(d.tradition.pool[0].value, 2);
});

test("cleavesValue maps table tokens to LevelValues", () => {
  assert.deepEqual(cleavesValue({ cleaves: "none" }), { kind: "flat", flat: 0 });
  assert.equal(cleavesValue({ cleaves: "full" }).per, 1);
  assert.equal(cleavesValue({ cleaves: "half" }).per, 0.5);
  assert.equal(cleavesValue({}), null);
});

test("racialMaxLevel reads the printed points→cap table", () => {
  assert.equal(racialMaxLevel(7, TABLES.budget), 11);
  assert.equal(racialMaxLevel(4, TABLES.budget), 15);
  assert.equal(racialMaxLevel(9, TABLES.budget), null);
});

test("derivePlan with no tables yields only the missing-tables issue", () => {
  const plan = derivePlan({ builder: { hdValue: 1 }, tables: null, race: null });
  assert.deepEqual(plan.update, {});
  assert.equal(plan.issues[0].key, "missingTables");
});

test("derivePlan assembles a racial build end-to-end (the spellsword shape)", () => {
  const plan = derivePlan({
    builder: {
      hdValue: 1,
      fighting: { value: 2, sub: "" },
      thievery: { value: 0, skills: [] },
      magic: [{ type: "arcane", value: 1 }],
      race: { value: 3 },
      tradeoffs: [],
      powers: [],
    },
    tables: TABLES,
    race: ELF,
    chassisAttack: CHASSIS_ATTACK,
    fighterLadders: { damageBonus: { key: "damageBonus", label: "Damage Bonus", values: [{ atLevel: 1, value: 1 }, { atLevel: 3, value: 2 }] } },
    titles: [{ level: 1, title: "Novice" }],
  });
  const u = plan.update;
  assert.equal(u.maximumLevel, 11); // 7 total points → the table's row
  assert.equal(u.hitDie, "1d6");
  assert.equal(u.levels.length, 11);
  assert.equal(u.levels[0].title, "Novice");
  assert.equal(u.levels[1].xp, 4000); // the discounted spellsword base
  // saves ignore the racial value: fighting 2 beats arcane 1 → fighter;
  // post-8 increment = fighter 120000 + elf 50000
  assert.equal(u.saveChassis, "fighter");
  assert.equal(u.levels[9].xp - u.levels[8].xp, 170_000);
  assert.ok(u.attack.length > 0);
  assert.equal(u.casting.length, 1);
  assert.equal(u.casting[0].slots.length, 2); // stacked to arcane 4 → its printed grid
  assert.ok(u.ladders.some((l) => l.key === "damageBonus"));
  assert.ok(u.ladders.some((l) => l.key === "mortalWounds"));
  assert.deepEqual(u.requirements, [{ attr: "int", min: 9 }]);
  assert.ok(u.racialTraits.some((t) => t.ref === "def.power.elfTongues"));
  // Where the die count stops the flat starts: the fixture's last die level,
  // the fighter chassis's fixture rate, and the elf prints no racial rate to
  // add to it.
  assert.equal(u.levels[5].hd, "6d6");
  assert.equal(u.levels[6].hd, "6d6+5");
  assert.equal(u.levels[9].hd, "6d6+20");
});

test("a race's hit points past the last hit die add to the chassis rate, and the flat is cumulative", () => {
  // The shared DWARF fixture deliberately has no value-3 rung (another test
  // asserts that gap is reported), so this build supplies one.
  const dwarf = { ...DWARF, values: [...DWARF.values, { value: 3, label: "Dwarf +3", xpCost: 900, powers: [] }] };
  const plan = derivePlan({
    builder: { hdValue: 1, fighting: { value: 0 }, magic: [{ type: "fairie", value: 2 }], race: { value: 3 } },
    tables: TABLES,
    race: dwarf,
    chassisAttack: CHASSIS_ATTACK,
  });
  const u = plan.update;
  assert.equal(u.saveChassis, "crusader"); // fairie saves as crusader
  assert.ok(plan.issues.every((i) => !(i.key === "missingHpPastLastDie")));
  // crusader -> crusaderMage fixture rate, plus the dwarf's own = 5 per level.
  assert.equal(u.levels[5].hd, "6d6");
  assert.equal(u.levels[6].hd, "6d6+5");
  assert.equal(u.levels[7].hd, "6d6+10"); // cumulative, not per-level
});

test("the level hit dice stop rising at is read from the budget, and a missing read costs only itself", () => {
  const plan = (hpPastLastDie) =>
    derivePlan({
      builder: { hdValue: 1, fighting: { value: 2, sub: "" }, magic: [], race: NO_RACE, tradeoffs: [], powers: [] },
      tables: { ...TABLES, budget: { ...TABLES.budget, hpPastLastDie } },
      race: null,
      chassisAttack: CHASSIS_ATTACK,
    });
  const has = (p, key) => p.issues.some((i) => i.key === key);
  // Another last die level moves where the dice stop and the flat starts.
  const moved = plan({ crusaderMage: 3, fighterThief: 5, afterLevel: 4 });
  assert.deepEqual([moved.update.levels[3].hd, moved.update.levels[4].hd], ["4d6", "4d6+5"]);
  assert.ok(!has(moved, "missingLastDieLevel") && !has(moved, "missingHpPastLastDie"));
  // No last die level: no level's dice count is known, so no cell is written.
  const noLevel = plan({ crusaderMage: 3, fighterThief: 5 });
  assert.ok(noLevel.update.levels.every((r) => r.hd === ""), "no hit-dice cell without the level");
  assert.ok(has(noLevel, "missingLastDieLevel"));
  assert.ok(!has(noLevel, "missingHpPastLastDie"), "a rate that was read is not reported missing");
  // Neither read: both gaps are named, since the rate cannot be ruled out as needed.
  const neither = plan({});
  assert.ok(has(neither, "missingLastDieLevel") && has(neither, "missingHpPastLastDie"));
  assert.equal(noLevel.update.hitDie, "1d6", "the hit die itself is unaffected");
  // No rates: the dice rise to the last die level and carry no flat, and the gap is named.
  const noRate = plan({ afterLevel: 6 });
  assert.deepEqual([noRate.update.levels[5].hd, noRate.update.levels[9].hd], ["6d6", "6d6"]);
  assert.ok(has(noRate, "missingHpPastLastDie") && !has(noRate, "missingLastDieLevel"));
  // A class that never passes the last die level needs no rate.
  const short = plan({ afterLevel: 20 });
  assert.ok(!has(short, "missingHpPastLastDie"), "a cap under the last die level has no flat to price");
  assert.equal(short.update.levels.at(-1).hd, `${short.update.levels.length}d6`);
});

test("the trade-off ticks decide who a built class's damage bonus applies to", () => {
  // No damage trade-off: unrestricted, the bare key (the bard's shape).
  assert.equal(damageBonusKey({ tradeoffs: [], fighting: { value: 2, damageBonus: "" } }), "damageBonus");
  // One side kept, unnamed: each character elects (the barbarian's shape).
  assert.equal(damageBonusKey({ tradeoffs: ["damage.eliminateOne"], fighting: { value: 2, damageBonus: "" } }), "electedDamageBonus");
  // One side kept and named by the Judge (the paladin's shape).
  assert.equal(damageBonusKey({ tradeoffs: ["damage.eliminateOne"], fighting: { value: 2, damageBonus: "Melee" } }), "meleeDamageBonus");
  assert.equal(damageBonusKey({ tradeoffs: ["damage.eliminateOne"], fighting: { value: 2, damageBonus: "missile" } }), "missileDamageBonus");
  // Both eliminated: no ladder at all, whatever the election says.
  assert.equal(damageBonusKey({ tradeoffs: ["damage.eliminateBoth"], fighting: { value: 2, damageBonus: "melee" } }), null);

  const fighterLadders = { damageBonus: { key: "damageBonus", label: "Damage Bonus", values: [{ atLevel: 1, value: 1 }] } };
  const plan = (tradeoffs, damageBonus = "") =>
    derivePlan({
      builder: { hdValue: 1, fighting: { value: 2, sub: "", damageBonus }, magic: [], race: NO_RACE, tradeoffs, powers: [] },
      tables: TABLES,
      race: null,
      chassisAttack: CHASSIS_ATTACK,
      fighterLadders,
    }).update.ladders;
  assert.ok(plan([]).some((l) => l.key === "damageBonus"));
  assert.ok(plan(["damage.eliminateOne"]).some((l) => l.key === "electedDamageBonus"));
  assert.ok(plan(["damage.eliminateOne"], "missile").some((l) => l.key === "missileDamageBonus" && l.label === "Missile Damage Bonus"));
  assert.ok(plan(["damage.eliminateBoth"]).every((l) => !/damageBonus$/i.test(l.key)));
});

test("derivePlan copies progenitor thief-skill ladders for chosen skills", () => {
  const plan = derivePlan({
    builder: {
      hdValue: 1,
      fighting: { value: 1, sub: "b" },
      thievery: { value: 1, skills: ["def.skill.climbing", "def.skill.hiding", "def.skill.sneaking", "def.skill.lockpicking"] },
      magic: [],
      race: NO_RACE,
    },
    tables: TABLES,
    race: null,
    chassisAttack: CHASSIS_ATTACK,
    skillLadders: new Map([["def.skill.climbing", { key: "climbing", label: "Climbing", values: [{ atLevel: 1, value: 6 }] }]]),
  });
  const skills = plan.update["inventory.skills"];
  assert.equal(skills.length, 4);
  assert.equal(skills[0].ladderKey, "climbing");
  assert.equal(skills[1].ladderKey, "");
  assert.ok(plan.update.ladders.some((l) => l.key === "climbing"));
  assert.deepEqual(plan.summary.points, { spent: 3, base: 4 });
  assert.ok(plan.issues.some((i) => i.key === "pointsOff"));
});

test("a blank thief-skill row is neither counted nor bound", () => {
  const skills = ["def.skill.climbing", "", "def.skill.hiding", null, "def.skill.sneaking", "def.skill.lockpicking", ""];
  const plan = derivePlan({
    builder: { hdValue: 1, fighting: { value: 1, sub: "b" }, thievery: { value: 1, skills }, magic: [], race: NO_RACE },
    tables: TABLES,
    race: null,
    chassisAttack: CHASSIS_ATTACK,
  });
  // The four named skills meet the fixture's allowance of four; the blanks do not push it over.
  assert.ok(plan.issues.every((i) => !(i.key === "skillCountOff")));
  assert.deepEqual(
    plan.update["inventory.skills"].map((row) => row.ref),
    ["def.skill.climbing", "def.skill.hiding", "def.skill.sneaking", "def.skill.lockpicking"],
  );
  // Only blanks: nothing is counted, so the shortfall is reported against the allowance and nothing is granted.
  const blank = derivePlan({
    builder: { hdValue: 1, fighting: { value: 1, sub: "b" }, thievery: { value: 1, skills: ["", ""] }, magic: [], race: NO_RACE },
    tables: TABLES,
    race: null,
    chassisAttack: CHASSIS_ATTACK,
  });
  assert.deepEqual(blank.issues.find((i) => i.key === "skillCountOff"), { key: "skillCountOff", chosen: 0, expected: 4 });
  assert.equal(blank.update["inventory.skills"], undefined);
});

test("a blank power row on a race rung is not granted as a racial trait", () => {
  const race = { ...ELF, values: [{ value: 1, label: "Rung", xpCost: 750, powers: ["", "def.power.elfTongues", null] }] };
  const plan = derivePlan({
    builder: { hdValue: 1, fighting: { value: 2, sub: "" }, thievery: { value: 0, skills: [] }, magic: [{ type: "arcane", value: 1 }], race: { value: 1 } },
    tables: TABLES,
    race,
    chassisAttack: CHASSIS_ATTACK,
  });
  assert.deepEqual(plan.update.racialTraits?.map((t) => t.ref), ["def.power.elfTongues"]);
});

test("a blank inventory row is never offered as a choice", () => {
  const inventory = { classProfs: ["def.prof.a", "", "def.prof.b"], powers: [null, "def.power.c", ""] };
  assert.deepEqual(choiceOptions({ from: "classInventory", filter: "any" }, { inventory }), ["def.prof.a", "def.prof.b", "def.power.c"]);
  assert.deepEqual(choiceOptions({ from: "classInventory", filter: "proficiencies" }, { inventory }), ["def.prof.a", "def.prof.b"]);
  assert.deepEqual(choiceOptions({ from: "classInventory", filter: "powers" }, { inventory }), ["def.power.c"]);
  assert.deepEqual(choiceOptions({ from: "custom", refs: ["", "def.prof.a", ""] }), ["def.prof.a"]);
  assert.deepEqual(choiceOptions({ from: "generalList" }, { generalRefs: ["", "def.prof.d"] }), ["def.prof.d"]);
  assert.deepEqual(choiceOptions({ from: "classInventory", filter: "any" }, { inventory: { classProfs: [""], powers: [""] } }), []);
});

test("derivePlan skips what a partial table set cannot answer", () => {
  const plan = derivePlan({
    builder: { hdValue: 0, fighting: { value: 2 }, magic: [] },
    tables: { budget: { humanMaxLevel: TABLES.budget.humanMaxLevel, xpFlatAfter: TABLES.budget.xpFlatAfter, xpGrowth: TABLES.budget.xpGrowth }, hd: TABLES.hd, fighting: TABLES.fighting },
    race: null,
  });
  assert.equal(plan.update.hitDie, "1d4");
  assert.equal(plan.update.attack, undefined); // no chassis map, no base → absent
  assert.ok(plan.issues.some((i) => i.key === "missingAttackBase" || i.key === "missingAttackResolution"));
  assert.ok(plan.issues.some((i) => i.key === "missingPostEight"));
  // A rate the world never imported is named, and the cell simply carries no
  // flat — never an invented one.
  assert.ok(plan.issues.some((i) => i.key === "missingHpPastLastDie"));
  assert.ok(plan.issues.some((i) => i.key === "missingLastDieLevel"));
  assert.ok(plan.update.levels.every((r) => r.hd === ""), "no last die level, no hit-dice cell");
});

test("derivePlan writes no level rows where the level the XP rule changes at was not imported", () => {
  const { xpFlatAfter: _gone, ...budget } = TABLES.budget;
  const plan = derivePlan({
    builder: { hdValue: 0, fighting: { value: 2 }, magic: [] },
    tables: { ...TABLES, budget },
    race: null,
  });
  assert.ok(plan.issues.some((i) => i.key === "missingPostEight"));
  assert.equal(plan.update.levels, undefined, "a short schedule is never written as if it were whole");
});

/* A class's cap is the book's, or nothing: a human build reads the budget's
 * one figure for it, a racial build the table's row on its points, and one the
 * world lacks is a named gap with no cap and no level rows. The figures are the
 * fixture's own. */

const BUILD = (over = {}) => ({ hdValue: 1, fighting: { value: 2, sub: "" }, thievery: { value: 1, skills: [] }, magic: [], race: NO_RACE, tradeoffs: [], powers: [], ...over });
const planWith = (builder, budget, extra = {}) =>
  derivePlan({ builder, tables: { ...TABLES, budget }, race: null, chassisAttack: CHASSIS_ATTACK, ...extra });
const hasIssue = (p, key) => p.issues.some((i) => i.key === key);
const { humanMaxLevel: _human, ...NO_HUMAN } = TABLES.budget;

test("a human build takes the budget's cap, and every row runs to it", () => {
  const plan = planWith(BUILD({ thievery: { value: 0, skills: [] } }), TABLES.budget);
  assert.equal(plan.update.maximumLevel, TABLES.budget.humanMaxLevel);
  assert.equal(plan.update.levels.length, TABLES.budget.humanMaxLevel);
  assert.equal(plan.summary.maxLevel, TABLES.budget.humanMaxLevel);
  assert.ok(!hasIssue(plan, "missingHumanMaxLevel"));
  // Another imported figure moves it.
  assert.equal(planWith(BUILD(), { ...TABLES.budget, humanMaxLevel: 9 }).update.maximumLevel, 9);
});

test("a human build with no imported cap has none, writes no rows, and names the gap", () => {
  const plan = planWith(BUILD(), NO_HUMAN);
  assert.equal("maximumLevel" in plan.update, false, "no stand-in cap is written");
  assert.equal(plan.update.levels, undefined, "no number of rows is known");
  assert.equal(plan.summary.maxLevel, null);
  assert.ok(hasIssue(plan, "missingHumanMaxLevel"));
  assert.equal(plan.update.hitDie, "1d6", "what the cap does not touch is still derived");
  assert.ok(!hasIssue(plan, "missingHpPastLastDie"), "with no rows there is no flat to price");
  // A cap that is not a whole level is no cap.
  for (const bad of [0, -3, 2.5, "9", null, NaN]) assert.ok(hasIssue(planWith(BUILD(), { ...TABLES.budget, humanMaxLevel: bad }), "missingHumanMaxLevel"), `${bad}`);
  // A racial build never reads it.
  const racial = planWith(BUILD({ race: { value: 3 }, hdValue: 1, fighting: { value: 0 } }), NO_HUMAN, { race: ELF });
  assert.ok(!hasIssue(racial, "missingHumanMaxLevel"));
});

test("racial value -1 is no racial category and 0 or more is one: the racial row, no base-budget check", () => {
  // 4 total points; -1 adds none and 0 adds none.
  const human = BUILD();
  assert.equal(human.race.value, -1);
  const zero = BUILD({ race: { value: 0 } });
  assert.equal(pointsSpent(human), 4);
  assert.equal(pointsSpent(zero), 4, "a racial value of 0 spends nothing");
  assert.equal(pointsSpent(BUILD({ race: { value: 1 } })), 5);
  // -1 takes the imported human figure; 0 takes the table's row on its total, with no race document.
  assert.equal(planWith(human, TABLES.budget).update.maximumLevel, TABLES.budget.humanMaxLevel);
  const racial = planWith(zero, TABLES.budget);
  assert.equal(racial.update.maximumLevel, racialMaxLevel(4, TABLES.budget), "the table's row, not the human figure");
  assert.notEqual(racial.update.maximumLevel, TABLES.budget.humanMaxLevel);
  assert.ok(!hasIssue(racial, "missingRacialCap") && !hasIssue(racial, "missingRaceDoc") && !hasIssue(racial, "missingHumanMaxLevel"));
  // A build that stores no racial value at all is -1.
  assert.equal(planWith(BUILD({ race: undefined }), TABLES.budget).update.maximumLevel, TABLES.budget.humanMaxLevel);
  assert.equal(derivePlan({ builder: { hdValue: 1 }, tables: { ...TABLES, budget: { basePoints: 4, humanMaxLevel: 9 } }, race: null }).update.maximumLevel, 9);
  // A racial value is extra and the categories keep the base budget: a build past it is named, whatever its race, and so is a racial one short of it in all.
  const over = (value) => BUILD({ hdValue: 2, race: { value } });
  assert.equal(pointsSpent(over(0)), 5);
  assert.ok(hasIssue(planWith(over(0), TABLES.budget), "pointsOff"));
  const two = planWith(BUILD({ race: { value: 2 } }), TABLES.budget);
  assert.deepEqual(two.summary.points, { spent: 4, base: 4, race: 2 });
  assert.equal(two.update.maximumLevel, racialMaxLevel(6, TABLES.budget), "the level is read off both together");
  assert.ok(!hasIssue(two, "pointsOff"));
  assert.ok(hasIssue(planWith(BUILD({ hdValue: 0, race: { value: 0 } }), TABLES.budget), "pointsOff"));
  assert.ok(hasIssue(planWith(over(-1), TABLES.budget), "pointsOff"));
  // The gate is the value, never a race's name, species or document: an invented folk that calls
  // itself human, spending racial value, takes the racial row on its total; the same document
  // beside a -1 build changes nothing.
  for (const key of ["qa-folk", "human"]) {
    const folk = { ...DWARF, key, name: key, species: "human", values: [{ value: 1, label: key, xpCost: 100, powers: [] }] };
    const spending = BUILD({ hdValue: 1, fighting: { value: 2, sub: "" }, thievery: { value: 0, skills: [] }, race: { value: 1 } });
    const plan = planWith(spending, TABLES.budget, { race: folk });
    assert.equal(plan.update.maximumLevel, racialMaxLevel(4, TABLES.budget), `${key} takes the racial row`);
    assert.ok(!hasIssue(plan, "pointsOff"));
    assert.equal(planWith(human, TABLES.budget, { race: folk }).update.maximumLevel, TABLES.budget.humanMaxLevel, `${key} beside -1 stays at the human figure`);
  }
  // A racial total the table has no row for is named and caps nothing: never the human figure.
  const narrow = BUILD({ thievery: { value: 0, skills: [] }, race: { value: 0 } });
  assert.equal(pointsSpent(narrow), 3);
  const wide = planWith(narrow, TABLES.budget, { race: DWARF });
  assert.ok(hasIssue(wide, "missingRacialCap"));
  assert.equal("maximumLevel" in wide.update, false);
  assert.equal(wide.update.levels, undefined);
  assert.ok(hasIssue(planWith(narrow, TABLES.budget), "missingRaceDoc"), "no row and no race document: that is named");
  // No cap table imported: the same, for a racial build.
  const noTable = planWith(zero, { ...TABLES.budget, racialCaps: undefined }, { race: DWARF });
  assert.ok(hasIssue(noTable, "missingRacialCap") && !("maximumLevel" in noTable.update));
});

test("a printed rate absent and no cap: no hit-point rate is demanded, with a cap it is", () => {
  const { hpPastLastDie: _hp, ...NO_RATES } = TABLES.budget;
  assert.ok(!hasIssue(planWith(BUILD(), { ...NO_RATES, humanMaxLevel: undefined }), "missingHpPastLastDie"));
  assert.ok(hasIssue(planWith(BUILD(), NO_RATES), "missingHpPastLastDie"));
});

test("with no cap, attack bands and traditions take what the imported tables hold", () => {
  // The imported grid is taken whole.
  const grid = { ...TABLES, attackThrows: [1, 2, 3, 20, 25].map((level) => ({ level, values: { 2: 9 } })) };
  assert.equal(attackBands({ value: 2 }, grid, null, CHASSIS_ATTACK, []).at(-1).maxLevel, 25);
  // The chassis's bands are taken as printed: its open-ended band stays open, and none is clamped to a stand-in.
  const open = attackBands(valueRow(TABLES.fighting, 2), TABLES, null, CHASSIS_ATTACK, []);
  assert.deepEqual(open, FIGHTER_ATTACK);
  assert.deepEqual(attackBands(valueRow(TABLES.fighting, 2), TABLES, 5, CHASSIS_ATTACK, []).at(-1), { minLevel: 4, maxLevel: 5, throw: 8 });
  // A progression can only be unrolled to some level: no cap, no bands, and no invented ones.
  const issues = [];
  assert.deepEqual(attackBands(valueRow(TABLES.fighting, 4), TABLES, null, CHASSIS_ATTACK, issues), []);
  assert.deepEqual(issues, []);
  // The tradition keeps every grid row; a cap trims them.
  const arcane = (cap) => deriveTradition({ type: "arcane", value: 1 }, TABLES.magicTypes.arcane, null, cap, []);
  assert.equal(arcane(null).tradition.slots.length, 2);
  assert.equal(arcane(1).tradition.slots.length, 1);
  assert.equal(arcane(null).ladder.values.length, 2);
  assert.equal(arcane(undefined).tradition.slots.length, 2);
  // A grid row far above any level a stand-in could name is still kept.
  const tall = { ...TABLES.magicTypes.arcane, values: [{ ...TABLES.magicTypes.arcane.values[0], slots: [{ atLevel: 1, s1: 1, casterLevel: 0 }, { atLevel: 40, s1: 9, casterLevel: 9 }] }] };
  assert.equal(deriveTradition({ type: "arcane", value: 1 }, tall, null, null, []).tradition.slots.length, 2);
  assert.equal(deriveTradition({ type: "arcane", value: 1 }, tall, null, 12, []).tradition.slots.length, 1);
  // And through the whole derivation: ladders are not filtered to nothing.
  const plan = planWith(BUILD({ magic: [{ type: "arcane", value: 1 }] }), NO_HUMAN, {
    fighterLadders: { damageBonus: { key: "damageBonus", label: "Damage Bonus", values: [{ atLevel: 1, value: 1 }, { atLevel: 30, value: 2 }] } },
  });
  assert.equal(plan.update.ladders.find((l) => l.key === "damageBonus").values.length, 2);
  assert.equal(plan.update.casting[0].slots.length, 2);
});

test("a tradition the tables cannot answer leaves casting out of the update, never writes it empty", () => {
  const noMagic = planWith(BUILD({ magic: [] }), NO_HUMAN);
  assert.deepEqual(noMagic.update.casting, []); // a class with no magic is written none
  const unknown = planWith(BUILD({ magic: [{ type: "nosuchtradition", value: 1 }] }), NO_HUMAN);
  assert.ok(hasIssue(unknown, "unknownMagicType"));
  assert.ok(!("casting" in unknown.update));
  const noFraction = planWith(BUILD({ magic: [{ type: "arcane", value: 1 }] }), NO_HUMAN, {
    tables: { ...TABLES, magicTypes: { ...TABLES.magicTypes, arcane: { ...TABLES.magicTypes.arcane, values: [{ value: 1 }] } } },
  });
  assert.ok(hasIssue(noFraction, "missingMagicFraction"));
  assert.ok(!("casting" in noFraction.update));
  // One tradition failing withholds the whole list: the others would drop it.
  const mixed = planWith(BUILD({ magic: [{ type: "arcane", value: 1 }, { type: "nosuchtradition", value: 1 }] }), NO_HUMAN);
  assert.ok(!("casting" in mixed.update));
});

/* ------------------- awards owed for a level held ------------------- */

/* Whether an ability is already owned is partly a question about the WORLD —
 * an owned copy carries its own uuid, so a ref that resolves to nothing has to
 * fall back to the source's name. These cases supply the two lookups that
 * answer it, empty: still Foundry-free, and every ref below resolves to
 * nothing, which is what makes "not owned" the honest answer. */
globalThis.game = { items: [] };
globalThis.fromUuidSync = () => null;

/** A world ability item as `refOf` addresses it: the importer's cookbook stamp. */
const stamped = (id) => ({ flags: { "acks-extras": { cookbook: { id } } } });

/** A class whose ladder prints one fixed and one choice award per level. */
const LADDERED = {
  system: {
    inventory: ["def.prof.combatTrickery", "def.prof.berserkergang"],
    awards: [
      { atLevel: 1, kind: "fixed", ref: "def.power.ambush", name: "Ambush" },
      { atLevel: 1, kind: "choice", choice: { label: "Class proficiency", from: "classInventory", filter: "any", count: 1 } },
      { atLevel: 2, kind: "fixed", ref: "def.power.hearNoise", name: "Hear Noise" },
      { atLevel: 4, kind: "fixed", ref: "def.power.backstab", name: "Backstab" },
      { atLevel: 5, kind: "choice", choice: { label: "General proficiency", from: "generalList", filter: "any", count: 1 } },
      { atLevel: 9, kind: "fixed", ref: "def.power.stronghold", name: "Stronghold" },
    ],
  },
};

test("a level owes every rung at or below it, not only the one just reached", () => {
  const owed = awardsThrough({ items: [] }, LADDERED, 5);
  assert.deepEqual(
    owed.fixed.map((a) => a.ref),
    ["def.power.ambush", "def.power.hearNoise", "def.power.backstab"],
  );
  assert.equal(owed.choices.length, 2);
  // The rung above the held level stays unearned.
  assert.ok(owed.fixed.every((a) => !(a.ref === "def.power.stronghold")));
});

test("first level owes its own rung — the case a bound character got nothing for", () => {
  const owed = awardsThrough({ items: [] }, LADDERED, 1);
  assert.deepEqual(
    owed.fixed.map((a) => a.ref),
    ["def.power.ambush"],
  );
  assert.equal(owed.choices.length, 1);
});

test("a fixed award the character already carries is not offered again", () => {
  const actor = { items: [stamped("def.power.ambush"), stamped("def.power.backstab")] };
  const owed = awardsThrough(actor, LADDERED, 5);
  assert.deepEqual(
    owed.fixed.map((a) => a.ref),
    ["def.power.hearNoise"],
  );
});

test("a pick that rests on another opens with it: held, answered in the same window, or handed over by the package", () => {
  const cls = { system: { awards: [
    { atLevel: 1, kind: "choice", choice: { from: "custom", refs: ["def.power.reed", "def.power.moss"] } },
    { atLevel: 3, kind: "choice", needs: "def.power.reed", choice: { from: "custom", refs: ["def.prof.a", "def.prof.b"] } },
  ] } };
  /** @type {(items: object[], coming?: (ref: string) => boolean) => void} */
  const opens = (items, coming) => {
    assert.deepEqual(awardsThrough({ items }, cls, 3, ["0:1"], coming).choices.map(({ key }) => String(key)), ["1:3"]);
  };
  const reed = "def.power.reed";
  opens([stamped(reed)]);
  opens([], comingWith([reed]));
  opens([], comingWith([], { refs: new Set([reed]), names: new Set() }));
  assert.throws(() => {
    opens([]);
  });
  assert.throws(() => {
    opens([], comingWith(["def.power.moss"]));
  });
});

test("an award with no printed level is a first-level award", () => {
  const cls = { system: { awards: [{ kind: "fixed", ref: "def.power.unlevelled" }] } };
  assert.equal(awardsThrough({ items: [] }, cls, 1).fixed.length, 1);
});

test("a rung parked at level 0 is owed at no level, fixed or choice", () => {
  const cls = { system: { awards: [
    { atLevel: 1, kind: "fixed", ref: "def.power.lanternWard", name: "Lantern Ward" },
    { atLevel: 0, kind: "fixed", ref: "def.power.emberTongue", name: "Ember Tongue", note: "level unresolved" },
    { atLevel: 0, kind: "choice", choice: { label: "Lampwright path", from: "custom", refs: ["def.power.lanternWard"], count: 1 }, note: "level unresolved" },
    { atLevel: 3, kind: "fixed", ref: "def.power.emberTongue", name: "Ember Tongue" },
  ] } };
  for (const level of [1, 3, 14]) {
    const owed = awardsThrough({ items: [] }, cls, level);
    assert.ok(!owed.choices.length, `no parked choice is asked at level ${level}`);
    assert.deepEqual(
      owed.fixed.map((a) => [a.ref, a.atLevel]),
      level >= 3 ? [["def.power.lanternWard", 1], ["def.power.emberTongue", 3]] : [["def.power.lanternWard", 1]],
      `only placed rungs are granted at level ${level}`,
    );
  }
  assert.deepEqual(awardsThrough({ items: [] }, cls, 0).fixed, [], "level 0 owes nothing, not the parked rungs");
  // Keys stay positional over the whole list, so a parked rung shifts none.
  assert.equal(awardsThrough({ items: [] }, { system: { awards: [
    ...cls.system.awards,
    { atLevel: 2, kind: "choice", choice: { label: "Later", from: "generalList", count: 1 } },
  ] } }, 5).choices[0].key, "4:2");
});

/* A world that has materialized its class templates holds one specialized copy
 * of a proficiency per class that prints a specialty — ordinary general
 * abilities in every respect but the stamp naming what they are a part of. */
test("the general list offers definitions, never a class's specialized copy", () => {
  const general = (name, part = null) => ({
    type: "ability",
    name,
    system: { proficiencytype: "general" },
    flags: part ? { "acks-extras": { templatePart: { classKey: part, kind: "ability" } } } : {},
  });
  holding(globalThis.game, { items: [
    general("Performance"),
    general("Performance (singing)", "bard"),
    general("Performance (singing)", "witch"),
    general("Adventuring"),
  ] }, () => {
    // Adventuring is never on offer; the two copies are not two more options.
    assert.deepEqual(choosableGenerals(globalThis.game.items).map((i) => i.name), ["Performance"]);
  });
});

test("a class with an empty ladder owes nothing at any level", () => {
  const owed = awardsThrough({ items: [] }, { system: {} }, 14);
  assert.deepEqual(owed.fixed, []);
  assert.deepEqual(owed.choices, []);
});

test("a choice rung already answered is not asked again on re-apply", () => {
  const first = awardsThrough({ items: [] }, LADDERED, 5);
  assert.equal(first.choices.length, 2);
  // Answering both records their keys; the next apply offers neither.
  const taken = first.choices.map((c) => c.key);
  const again = awardsThrough({ items: [] }, LADDERED, 5, taken);
  assert.deepEqual(again.choices, []);
  // A rung answered at 5th does not suppress one that first appears later.
  const higher = awardsThrough({ items: [] }, { system: { awards: [
    ...LADDERED.system.awards,
    { atLevel: 7, kind: "choice", choice: { label: "Later", from: "generalList", count: 1 } },
  ] } }, 7, taken);
  assert.equal(higher.choices.length, 1);
  assert.equal(higher.choices[0].choice.label, "Later");
});

test("answering only one of two rungs leaves the other still owed", () => {
  const owed = awardsThrough({ items: [] }, LADDERED, 5);
  const again = awardsThrough({ items: [] }, LADDERED, 5, [owed.choices[0].key]);
  assert.equal(again.choices.length, 1);
  assert.equal(again.choices[0].key, owed.choices[1].key);
});

test("a hand-made ability is matched by uuid, so its award is not re-granted", () => {
  const actor = { items: [{ uuid: "Item.abc123", flags: {} }] };
  const cls = { system: { awards: [{ atLevel: 1, kind: "fixed", ref: "uuid:Item.abc123" }] } };
  assert.deepEqual(awardsThrough(actor, cls, 3).fixed, []);
});

test("a copy this module granted is recognised by its stamp, not by its own uuid", () => {
  // The trap that doubled abilities live: an OWNED copy has its own uuid, so
  // matching a `uuid:` ref against it never succeeds. The grant stamp does.
  const owned = { uuid: "Actor.a1.Item.copy9", flags: { "acks-extras": { grantedFrom: "uuid:Item.world7" } } };
  const cls = { system: { awards: [{ atLevel: 1, kind: "fixed", ref: "uuid:Item.world7" }] } };
  assert.deepEqual(awardsThrough({ items: [owned] }, cls, 1).fixed, []);
  // Without the stamp the ref no longer matches, and the world lookup is what
  // has to answer — empty here, so the award stands.
  const bare = { uuid: "Actor.a1.Item.copy9", flags: {} };
  assert.equal(awardsThrough({ items: [bare] }, cls, 1).fixed.length, 1);
});

/* --------------------- first-level hit points --------------------- */

// hitpoints.mjs reads no Foundry global but `Roll`, so the shipped path runs
// offline against a scripted die.
const scriptDie = (faces) => {
  let next = 0;
  return class {
    constructor(formula) {
      this.formula = formula;
    }

    async evaluate() {
      const count = parseInt(/^(\d+)d/.exec(this.formula)?.[1] ?? "1", 10);
      const rolled = Array.from({ length: count }, () => faces[next++ % faces.length]);
      this.dice = [{ results: rolled.map((result) => ({ result, active: true })) }];
      this.total = rolled.reduce((sum, face) => sum + face, 0);
      return this;
    }
  };
};

/**
 * An invented class whose hit dice rise through level `cap` in dice of `sides`
 * (a die no page prints), then print a flat bonus. Six rows; none is a figure
 * any book carries.
 */
const diceClass = (cap = 4, sides = 7) => {
  const levels = Array.from({ length: 6 }, (_, i) => ({ level: i + 1, hd: `${Math.min(i + 1, cap)}d${sides}${i + 1 > cap ? "+1" : ""}` }));
  return {
    system: {
      maximumLevel: 6,
      hitDie: `1d${sides}`,
      levels,
      levelRow(n) {
        return this.levels.find((r) => r.level === n) ?? null;
      },
    },
  };
};

const atLevel = async (conMod, faces, level = 1) => {
  globalThis.Roll = scriptDie(faces);
  const cls = diceClass();
  return (await rebuildHitPoints({ system: { scores: { con: { mod: conMod } } } }, cls, level)).max;
};
const atLevelOne = (conMod, faces) => atLevel(conMod, faces, 1);

// Nothing is registered in this block, so these are the totals a world that
// has imported no book still gets: no floor above the per-die one.
await atest("with no book imported, first level applies Constitution to the die it rolls", async () => {
  assert.equal(await atLevelOne(2, [1]), 3);
  assert.equal(await atLevelOne(2, [8]), 10);
});

await atest("with no book imported, a Constitution penalty cannot take the first die below one", async () => {
  assert.equal(await atLevelOne(-3, [1]), 1);
  assert.equal(await atLevelOne(-3, [2]), 1);
  assert.equal(await atLevelOne(-3, [8]), 5);
});

// Every figure here is invented; the printed die and carry are the importer's.
await atest("a campaign's other ways to make 1st level's hit points", async () => {
  const first = async (rule, conMod, faces) => {
    globalThis.Roll = scriptDie(faces);
    return rebuildHitPoints({ system: { scores: { con: { mod: conMod } } } }, diceClass(), 1, { rule });
  };
  const full = await first("full", 1, []);
  assert.deepEqual([full.max - 1, full.steps[0].rule], [full.steps[0].faces[0], "full"], "the die's own maximum, nothing rolled");
  registerTable({ id: HITPOINTS_DOC, tables: { firstLevel: { dieMinimum: 3 }, zeroLevel: { die: "1d7", carry: 2 } } }, { priority: PRIORITY.WORLD });
  await until(() => unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD }), async () => {
    assert.equal((await first("standard", 0, [1])).max, 3);
    assert.equal((await first("plain", 0, [1])).max, 1, "no floor");
    const held = await first("zeroth", 0, [2, 6]);
    assert.deepEqual([held.max, held.steps[0].total, held.steps[0].prior, held.steps[0].before.faces], [8, 2, 6, [6]], "held above the 0th-level roll by the carry");
    assert.equal((await first("zeroth", 0, [5, 1])).max, 5, "a better 1st-level roll stands");
  });
  assert.equal((await first("zeroth", 0, [2])).steps[0].rule, undefined, "no die imported: the printed roll");
});

test("scores are changed only within the imported figures, and each change can be taken back", () => {
  registerTable({ id: "chargen", tables: { scoreChanges: { bonusPool: "2d5", cap: 14, give: 3, gain: 2, floor: 6 } } }, { priority: PRIORITY.WORLD });
  until(() => unregisterTable("chargen", { priority: PRIORITY.WORLD }), () => {
    const scores = { str: 13, int: 9, wis: 8, dex: 10, con: 10, cha: 10 };
    const held = { ...newAdjusting(), faces: [4, 1], placed: [] };
    const one = adjusted("die:0:str", held, scores, []);
    assert.equal(one.str, 14, "held at the cap");
    assert.equal(adjusted("die:0:int", held, one, []), null, "a die is placed once");
    Object.assign(held, { a: "str", b: "int" });
    const two = adjusted("swap", held, one, []);
    assert.deepEqual([two.str, two.int, held.placed[0]], [9, 14, "int"], "the die goes with its score");
    Object.assign(held, { from: "wis", to: "str" });
    assert.equal(adjusted("trade", held, two, ["str"]), null, "not below the floor");
    held.from = "dex";
    const three = adjusted("trade", held, two, ["str"]);
    assert.deepEqual([three.dex, three.str], [7, 11]);
    assert.deepEqual([adjusted("undo", held, three, []), adjusted("undo", held, two, []), adjusted("undo", held, one, [])], [two, one, scores]);
    assert.equal(adjusted("undo", held, scores, []), null);
    held.placed = ["str"];
    freeScore(held, "str");
    assert.deepEqual(held.placed, [null], "a score cleared gives its die back");
  });
});

// The floor is an invented fixture, deliberately NOT the printed one: what the
// book says is the book's business, and a test asserting it would put the
// number back in the repo. 3 proves the arithmetic; the importer's own suite
// proves the read.
await atest("the first-level die floor is read from the world, and absent means no floor", async () => {
  assert.equal(firstLevelDieMinimum(), 1, "unregistered");
  const register = (dieMinimum) =>
    registerTable({ id: HITPOINTS_DOC, tables: { firstLevel: { dieMinimum } } }, { priority: PRIORITY.WORLD });
  until(() => unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD }), () => {
    register(3);
    assert.equal(firstLevelDieMinimum(), 3);
    unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD });
    register("four");
    assert.equal(firstLevelDieMinimum(), 1, "a non-integer is not a floor");
    unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD });
    register(undefined);
    assert.equal(firstLevelDieMinimum(), 1, "an empty table is not a floor");
  });
  assert.equal(firstLevelDieMinimum(), 1, "unregistered again");
});

await atest("the floor raises the DIE, and Constitution lands after it", async () => {
  registerTable({ id: HITPOINTS_DOC, tables: { firstLevel: { dieMinimum: 3 }, levelGain: { minimum: 2 } } }, { priority: PRIORITY.WORLD });
  await until(() => unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD }), async () => {
    // A face under the floor is read at the floor, THEN takes Constitution.
    assert.equal(await atLevelOne(2, [1]), 5);
    // A face above it is untouched.
    assert.equal(await atLevelOne(2, [8]), 10);
    // Flooring the TOTAL instead would give 3 here. The die is raised to 3 and
    // the penalty then takes it below one, where the per-die minimum holds it.
    assert.equal(await atLevelOne(-5, [1]), 1);
    assert.equal(await atLevelOne(-1, [1]), 2);
    // The floor reaches the FIRST die only: at 2nd level both faces would be
    // floored to 3 (total 6) if it leaked past level one. The total of 2 is held
    // at the 3 of level one plus the gain.
    assert.equal(await atLevel(0, [1, 1], 2), 5);
    // A 1st level that prints several dice floors the first of them: 3 + 1,
    // where flooring every die would give 6.
    globalThis.Roll = scriptDie([1, 1]);
    const twoAtFirst = { system: { maximumLevel: 6, hitDie: "1d7", levelRow: () => ({ hd: "2d7" }) } };
    assert.equal((await rebuildHitPoints({ system: { scores: { con: { mod: 0 } } } }, twoAtFirst, 1)).max, 4);
    // Constitution still lands on every die, after the floor: (3 + 1) + (1 + 1).
    globalThis.Roll = scriptDie([1, 1]);
    assert.equal((await rebuildHitPoints({ system: { scores: { con: { mod: 1 } } } }, twoAtFirst, 1)).max, 6);
  });
});

await atest("the sheet's full reroll: a class rebuilds level by level, any other formula takes Constitution and the floor once", async () => {
  registerTable({ id: HITPOINTS_DOC, tables: { firstLevel: { dieMinimum: 3 }, levelGain: { minimum: 2 } } }, { priority: PRIORITY.WORLD });
  await until(() => unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD }), async () => {
    const cls = diceClass();
    const actor = (level, con, hd) => ({ system: { details: { level }, scores: { con: { mod: con } }, hp: { hd } } });
    // 1st level: 1 floored to 3, +1 = 4. 2nd: two 1s +1 each = 4, held at the gain over: 6.
    globalThis.Roll = scriptDie([1]);
    let built = await rollFullHitPoints(actor(2, 1, "2d7"), cls);
    assert.deepEqual([built.max, built.steps.length], [6, 2], "the class's level chain, one step per level");
    // No class: the formula rolls once, the first die floored, Constitution on both.
    globalThis.Roll = scriptDie([1]);
    built = await rollFullHitPoints(actor(2, 1, "2d7"), null);
    assert.deepEqual([built.max, built.steps.length, built.steps[0].formula], [6, 1, "2d7"]);
    // 0th level is not 1st, so no floor applies, with a class or without.
    globalThis.Roll = scriptDie([1]);
    assert.equal((await rollFullHitPoints(actor(0, 0, "1d5"), cls)).max, 1);
    globalThis.Roll = scriptDie([1]);
    assert.equal((await rollFullHitPoints(actor(0, -2, "1d5"), null)).max, 1, "never below one");
    // A flat bonus printed past the dice takes no Constitution.
    globalThis.Roll = scriptDie([5]);
    assert.equal((await rollFullHitPoints(actor(1, 2, "1d7+2"), null)).max, 9);
    assert.equal(await rollFullHitPoints(actor(1, 0, "1d7+1d5"), null), null, "not one cell of dice, so nothing is rolled");
    // A class printing no hit-dice cell has no chain to roll, so the caller falls back there too.
    const bare = { system: { maximumLevel: 6, levels: [], levelRow: () => null } };
    assert.equal(await rollFullHitPoints(actor(2, 1, "2d7"), bare), null, "no printed hit dice: nothing is guessed");
    assert.equal(await rebuildHitPoints(actor(2, 1, "2d7"), bare, 2), null);
  });
});

await atest("the sheet's full reroll applies Constitution on every branch and never reaches the system's own roll", async () => {
  // One cell of dice in any spelling Foundry rolls the same way; two terms stay unreadable.
  assert.deepEqual(parseHd("2D6"), { dice: 2, sides: 6, flat: 0 });
  assert.deepEqual(parseHd("d8"), { dice: 1, sides: 8, flat: 0 });
  assert.deepEqual(parseHd("1d8 - 1"), { dice: 1, sides: 8, flat: -1 });
  assert.deepEqual(parseHd("3d6+2"), { dice: 3, sides: 6, flat: 2 });
  for (const bad of ["1d7+1d5", "", "0d6", "1d0", "5", null]) assert.equal(parseHd(bad), null, `${bad} is not one cell of dice`);
  const refused = () => { throw new Error("the system's roll applies no Constitution"); };
  const actor = (level, con, hd) => ({ system: { details: { level }, scores: { con: { mod: con } }, hp: { hd } }, rollHP: refused });
  // No class, an upper-case formula: both dice take Constitution (1 + 2 each).
  globalThis.Roll = scriptDie([1]);
  let built = await rollFullHitPoints(actor(2, 2, "2D6"), null, { dieMinimum: null });
  assert.deepEqual([built.max, built.steps[0].con, built.steps[0].faces], [6, 2, [1, 1]]);
  // A negative flat lands after Constitution: 4 + 1 - 1.
  globalThis.Roll = scriptDie([4]);
  built = await rollFullHitPoints(actor(1, 1, "1d8-1"), null, { dieMinimum: null });
  assert.deepEqual([built.max, built.steps[0].flat], [4, -1]);
  // A class: every level's dice take Constitution. 1st: 1 + 2 = 3; 2nd: two dice of 1 + 2 = 6.
  globalThis.Roll = scriptDie([1]);
  built = await rollFullHitPoints(actor(2, 2, "1d8"), diceClass(), { dieMinimum: null });
  assert.deepEqual(built.steps.map((s) => [s.con, s.total]), [[2, 3], [2, 6]]);
  // Nothing readable: null, and still no system roll.
  assert.equal(await rollFullHitPoints(actor(2, 2, "1d7+1d5"), null), null);
  assert.equal(await rollFullHitPoints(actor(2, 2, "2d7"), { system: { maximumLevel: 6, levels: [], levelRow: () => null } }), null);
  // Neither the roll nor the sheet's button calls the system's roll, and the module says why it wrote nothing.
  for (const file of ["classes/hitpoints.mjs", "classes/levelup.mjs", "character-sheet/sheet.mjs"]) {
    const src = readFileSync(new URL(`../scripts/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(src.replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /\.rollHP\(/, `${file} calls the system's roll`);
  }
  const levelup = readFileSync(new URL("../scripts/classes/levelup.mjs", import.meta.url), "utf8");
  const en = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
  for (const key of ["rerollNoHd", "rerollUnreadable"]) {
    assert.ok(levelup.includes(`levelup.${key}`) && en[`${LANG_PREFIX}.levelup.${key}`], `${key} is said and has its text`);
  }
});

await atest("the level-up wizard never passes a first-level floor", () => {
  // levelup.mjs adds ONE level to a total that already exists; the floor is a
  // 1st-level rule and a third argument there would apply it to every reroll.
  const src = readFileSync(new URL("../scripts/classes/levelup.mjs", import.meta.url), "utf8");
  for (const call of src.matchAll(/rollHitDice\(([^)]*)\)/g)) {
    assert.equal(call[1].split(",").length, 2, `rollHitDice(${call[1]}) takes a third argument`);
  }
});

await atest("the class picker keeps hit points when it re-binds the class held, at the level held", () => {
  const holder = (key, level) => ({
    system: { details: { level } },
    getFlag: (_m, k) => (k === "classes" && key ? { key } : undefined),
  });
  const cls = (key) => ({ name: "Invented", system: { key } });
  assert.equal(rebindsHeldClass(holder("invented", 3), cls("invented"), 3), true, "same class, same level");
  assert.equal(rebindsHeldClass(holder("invented", 3), cls("invented"), 4), false, "same class at another level sets that level");
  assert.equal(rebindsHeldClass(holder("other", 3), cls("invented"), 3), false, "another class");
  assert.equal(rebindsHeldClass(holder(null, 1), cls("invented"), 1), false, "no class held");
  assert.equal(rebindsHeldClass(holder("invented", 2), { name: "Invented", system: {} }, 2), true, "a class with no key is matched by its name");
});

/* ------------------ answering a rung of the ladder ------------------ */

await atest("a level-up climbs exactly one rung, keyed as the picker remembers it", () => {
  // Proves awardsAt and awardsThrough key the same rung identically. See
  // docs/classes/DECISIONS.md, "a pick the character owes is an item on the
  // character" (identity is content, never position).
  const at5 = awardsAt({ items: [] }, LADDERED, 5);
  assert.equal(at5.choices.length, 1);
  assert.equal(at5.fixed.length, 0);
  const through5 = awardsThrough({ items: [] }, LADDERED, 5);
  const matching = through5.choices.find((c) => c.atLevel === 5);
  assert.equal(at5.choices[0].key, matching.key, "the two surfaces key the same rung alike");
  // And with that key recorded, the picker does not ask it again.
  assert.ok(awardsThrough({ items: [] }, LADDERED, 5, [at5.choices[0].key]).choices.every((c) => !(c.atLevel === 5)));
});

await atest("a rung answered anywhere closes it; only a ref grants from it", () => {
  // "Already on the sheet" closes the question without granting. See
  // docs/classes/DECISIONS.md, "a template is a bundle of repairable
  // documents, in a table on the class".
  assert.equal(closesRung(ANSWERED), true);
  assert.equal(grantsFrom(ANSWERED), false);
  assert.equal(closesRung("def.prof.berserkergang"), true);
  assert.equal(grantsFrom("def.prof.berserkergang"), true);
  // A rung left open is the one answer that closes nothing.
  assert.equal(closesRung(""), false);
  assert.equal(grantsFrom(""), false);
  assert.deepEqual(grantableRefs(["def.prof.a", ANSWERED, "", "def.prof.a", "def.prof.b"]), [
    "def.prof.a",
    "def.prof.b",
  ]);
});

await atest("an option the character already holds is offered, never removed", () => {
  // See docs/classes/DECISIONS.md, "a template is a bundle of repairable
  // documents, in a table on the class" — held options are marked, not
  // filtered out; `grantAbility` is what declines to double them.
  const src = readFileSync(new URL("../scripts/classes/apply.mjs", import.meta.url), "utf8");
  assert.ok(
    !src.includes("filter((o) => !ownsRef("),
    "apply.mjs must not filter owned options out of a rung's list",
  );
});

await atest("every surface asks a rung through the one control", () => {
  // See docs/classes/DECISIONS.md, "three pickers were one question".
  const callers = ["apply.mjs", "levelup.mjs", "stat-page.mjs", "assign-app.mjs"].filter((f) =>
    readFileSync(new URL(`../scripts/classes/${f}`, import.meta.url), "utf8").includes("optionsForChoice"),
  );
  assert.deepEqual(callers, [], "no surface may build a rung's options for itself");
  for (const file of ["apply.mjs", "levelup.mjs", "stat-page.mjs", "assign-app.mjs"]) {
    const src = readFileSync(new URL(`../scripts/classes/${file}`, import.meta.url), "utf8");
    assert.match(src, /from "\.\/picks\.mjs"/, `${file} asks through picks.mjs`);
  }
});

await atest("the class picker never wipes what a character already owns", () => {
  // See docs/classes/DECISIONS.md, "three pickers were one question" —
  // merge, opt-in, never wipe.
  const src = readFileSync(new URL("../scripts/classes/assign-app.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes("applyChargen"), "assign-app must not route through the wiping path");
});

await atest("a tradition's list narrows the spell offer and its grid caps it by level", () => {
  // See docs/classes/DECISIONS.md, "A tradition's list narrows the picker, a
  // level caps it". Every title here is invented.
  const row = (atLevel, s1, s2, s3) => ({ atLevel, s1, s2, s3, s4: 0, s5: 0, s6: 0 });
  const spell = (name, uuid, lvl, source, cid = null) => ({
    uuid,
    name,
    type: "spell",
    system: { lvl, class: "" },
    flags: {
      "acks-extras": {
        ...(cid ? { cookbook: { id: cid } } : {}),
        spell: { lists: source ? [{ source, level: lvl }] : [] },
      },
    },
  });
  const docs = {
    "def.spell.a": spell("Quiet Step", "Item.a", 1, "divine", "def.spell.a"),
    "def.spell.b": spell("Loud Bang", "Item.b", 2, "divine", "def.spell.b"),
  };
  const resolve = (ref) => docs[ref] ?? null;
  const classItem = {
    system: {
      casting: [
        {
          key: "divine",
          label: "Divine",
          kind: "vancian",
          spellList: ["def.spell.a", "def.spell.b", "def.spell.gone"],
          slots: [row(1, 1, 0, 0), row(3, 2, 1, 0), row(5, 2, 2, 1)],
        },
      ],
    },
  };
  const lanes = spellLanes(classItem, { level: 3, resolve });
  assert.equal(lanes.length, 1);
  assert.equal(lanes[0].cap, 2, "the highest level the grid grants at 3rd");
  assert.deepEqual([...lanes[0].narrow.uuids].sort(), ["Item.a", "Item.b"], "a reference nothing resolves narrows nothing");
  assert.equal(spellLanes(classItem, { resolve })[0].cap, null, "no level asked, no cap");
  const arcane = (slots, spellList = []) => ({ system: { casting: [{ key: "arcane", slots, spellList }] } });
  assert.equal(spellLanes(arcane([row(2, 1, 0, 0)]), { level: 1, resolve })[0].cap, 0, "a grid that grants nothing yet caps at zero");
  assert.equal(spellLanes(arcane([]), { level: 1, resolve })[0].cap, null, "no grid, no cap");
  assert.equal(spellLanes(arcane([], ["def.spell.none"]), { resolve })[0].narrow, null, "a list none of whose references resolve is no list");
  assert.deepEqual(spellLanes({ system: {} }, { level: 1, resolve }), []);

  assert.ok(admitsSpell(lanes, docs["def.spell.a"]), "on the list, at a level cast");
  assert.ok(admitsSpell(lanes, spell("Loud Bang", "Compendium.acks.x.Item.z", 2, "divine")), "a namesake of a listed spell, by name");
  assert.ok(!admitsSpell(lanes, spell("Dim Lantern", "Item.c", 1, "divine")), "off the list");
  assert.ok(!admitsSpell(lanes, spell("Loud Bang", "Item.b", 3, "divine")), "above the cap");
  assert.ok(admitsSpell(lanes, spell("Quiet Step", "Item.a", 1, "arcane", "def.spell.a")), "a spell the class's own list holds is offered whatever tradition its own lists name");
  assert.ok(!admitsSpell(lanes, spell("Dim Lantern", "Item.c", 1, "arcane", "def.spell.c")), "off the list, under another tradition");
  assert.ok(admitsSpell(lanes, spell("Quiet Step", "Item.a", 1, null)), "an unlabelled spell is offered, not hidden");
  const broad = spellLanes({ system: { casting: [{ key: "divine", slots: [row(1, 1, 0, 0)], spellList: [] }] } }, { level: 1, resolve });
  assert.ok(admitsSpell(broad, spell("Dim Lantern", "Item.c", 1, "divine")), "no list: the tradition whole");
  assert.ok(!admitsSpell(broad, spell("Loud Bang", "Item.b", 2, "divine")), "still capped at what 1st casts");

  // The picker's own walk of the library follows the same lanes, resolving
  // the list through the registry, and offers a spell once however many
  // copies the library holds.
  holding(globalThis.game, { items: [
    docs["def.spell.a"],
    docs["def.spell.b"],
    spell("Loud Bang", "Item.b2", 2, "divine"),
    spell("Dim Lantern", "Item.c", 1, "divine"),
  ] }, () => {
    assert.deepEqual(choosableSpells(classItem, { level: 3 }).map((i) => i.uuid), ["Item.a", "Item.b"]);
    assert.deepEqual(choosableSpells(classItem, { level: 1 }).map((i) => i.uuid), ["Item.a"]);
    assert.deepEqual(choosableSpells(classItem).map((i) => i.uuid), ["Item.a", "Item.b"]);
    assert.deepEqual(choosableSpells({ system: { casting: [] } }, { level: 1 }), []);
  });
});

/* ---------------------- template packages ------------------------- */

const {
  templateItemName,
  isPlainBase,
  sharedPartsLeft,
  sharedPartKey,
  describedName,
  planKitEntry,
  buildGearData,
} = await import("../scripts/classes/template-packages.mjs");
const kits = await import("../scripts/classes/starting-templates.mjs");
const { plainNameMatch, wordingParts, nameWith } = await import("../scripts/lib/name-match.mjs");
const { setPath } = await import("../scripts/lib/dotted-path.mjs");

const { pathGroups, pathOptions, chosenOption, pathTrainingChanges, unansweredGroups, templateSelection }
  = await import("../scripts/classes/paths.mjs");

/** A class stating two groups, the second with no options yet. */
const pathSystem = () => ({
  paths: [
    {
      key: "region",
      label: "Region",
      options: [
        { key: "fenmark", label: "Fenmark", training: { weapons: ["axe"], armour: "medium", styles: ["twohanded"] } },
        { key: "saltreach", label: "Saltreach", training: { weapons: ["bola"], armour: "light", styles: ["dual"] } },
      ],
    },
    { key: "caste", label: "Caste", options: [{ key: "reedborn", label: "Reedborn" }] },
  ],
});

test("an option is matched by key OR by what the page printed", () => {
  const sys = pathSystem();
  assert.equal(chosenOption(sys, "region", "fenmark")?.key, "fenmark");
  assert.equal(chosenOption(sys, "region", "Fenmark")?.key, "fenmark");
  // An unknown selection chooses NOTHING — silently picking the first would
  // grant a training nobody selected.
  assert.equal(chosenOption(sys, "region", "duneholm"), null);
  assert.equal(chosenOption(sys, "region", ""), null);
});

test("the chosen option's training becomes effect changes, and only the chosen one", () => {
  const sys = pathSystem();
  const changes = pathTrainingChanges(sys, { region: "saltreach" });
  const byKey = Object.fromEntries(changes.map((c) => [c.key.split(".").pop(), c.value]));
  assert.equal(byKey.weaponProf, "bola");
  assert.equal(byKey.armourProficiency, "light");
  assert.equal(byKey.styleProficient, "dual");
  assert.ok(changes.every((c) => c.type === "add" && !("mode" in c)), "a change is typed by its string, never by the numeric mode");
  // Nothing chosen, nothing granted — a class with an unanswered group grants
  // no training rather than a default one.
  assert.equal(pathTrainingChanges(sys, {}).length, 0);
});

test("a group with no answer is reported unanswered", () => {
  const sys = pathSystem();
  assert.equal(unansweredGroups(sys, {}).length, 2);
  assert.equal(unansweredGroups(sys, { region: "fenmark" }).length, 1);
  assert.equal(unansweredGroups(sys, { region: "fenmark", caste: "reedborn" }).length, 0);
});

test("a template answers the group its class option stands in", () => {
  const sys = pathSystem();
  assert.deepEqual(templateSelection(sys, { path: "Fenmark" }), { group: "region", option: "fenmark" });
  // A row printing no variant answers nothing rather than guessing.
  assert.equal(templateSelection(sys, { path: "" }), null);
});

test("a class stating no paths asks nothing and grants nothing", () => {
  assert.deepEqual(pathGroups({}), []);
  assert.deepEqual(pathTrainingChanges({}, { region: "fenmark" }), []);
  assert.deepEqual(unansweredGroups({}, {}), []);
});

test("templateItemName keeps a bracketed price out of nothing it owns", () => {
  // The price rides its own field; the NAME is still what the page printed,
  // brackets and all, because that is what the reader will look for.
  assert.equal(templateItemName({ name: "silver amulet (50gp value)", qty: 1 }), "Silver Amulet (50gp Value)");
});

await atest("a kit entry is a copy of its base under the base's name, with the printed wording inside", async () => {
  const stamp = { cookbook: { id: "def.test", read: { days: 3 } } };
  const base = {
    name: "Loaf", uuid: "Item.loaf", flags: { "acks-extras": stamp }, system: { cost: 2 },
    toObject: () => ({ _id: "x", name: "Loaf", type: "item", system: { quantity: 1, cost: 2 }, flags: { "acks-extras": structuredClone(stamp) } }),
  };
  await holding(globalThis, { foundry: { utils: { Semaphore, setProperty: setPath } } }, async () => {
    const made = await buildGearData({ name: "2 mossy loaves", qty: 2, cost: 5, ref: "def.test" }, { base });
    assert.equal(made.data.name, "Loaf", "named by what it is");
    assert.deepEqual([made.data.system.quantity, made.data.system.cost], [2, 5], "the printed count and price");
    assert.deepEqual(made.data.flags["acks-extras"], stamp, "the base's identity and the sizes its page gave");
    assert.deepEqual(made.variations.map((v) => [v.name, v.system.affix, v.system.key]), [["Mossy", "prefix", "descriptor.printed"]], "what one unit's description adds to the name");
    assert.ok(!made.variations[0].flags["acks-extras"].templatePart, "inside an item it stands for nothing");
    const priced = await buildGearData({ name: "loaf", qty: 1, cost: 5, ref: "def.test" }, { base });
    assert.deepEqual(priced.variations, [], "a wording that only repeats the name is left out");
    assert.equal(priced.data.system.cost, 5);
  });
});

test("an Intellect shortfall takes the last proficiency and the first spell the bonus pays for", () => {
  const rows = [
    { type: "ability", name: "A" }, { type: "ability", name: "B", extra: true },
    { type: "weapon", name: "Sword" },
    { type: "spell", name: "S1" }, { kind: "spell", name: "S2", extra: true }, { type: "spell", name: "S3" },
  ];
  const { kept, dropped } = kits.applyShortfall(rows, { profs: 1, spells: 1 });
  assert.deepEqual(dropped, ["B", "S2"], "a printed name still waiting is dropped like a document");
  assert.deepEqual(kept.map((r) => r.name), ["A", "Sword", "S1", "S3"]);
  assert.deepEqual(kits.applyShortfall([{ type: "spell", name: "Only" }], { profs: 0, spells: 1 }).dropped, [], "what is not marked is never dropped");
  assert.deepEqual([...kits.bonusNeeded([{ key: "a", kind: "ability" }, { key: "b", kind: "ability" }], 2)], [["b", 2], ["a", 1]], "the last listed needs the whole bonus");
});

test("a printed count lives on quantity, never in the name", () => {
  assert.equal(templateItemName({ name: "2 flasks of holy water", qty: 2 }), "Flasks of Holy Water");
  assert.equal(templateItemName({ name: "staff", qty: 1 }), "Staff");
});

test("an offer is a pick, and only an explicit flag makes one", () => {
  // See docs/classes/DECISIONS.md, "a pick the character owes is an item on
  // the character".
  assert.equal(isOffer({ offer: true, choice: { from: "spellList" } }), true);
  assert.equal(isOffer({ name: "Fireball", choice: { from: "spellList" } }), false);
  assert.equal(isOffer({ rank: 1 }), false);
  assert.equal(isOffer({ choice: { from: "classInventory" } }), false);
  assert.equal(isOffer(null), false);
});

test("an offer is remembered by what it offers, never by where it sits", () => {
  // See docs/classes/DECISIONS.md, "a pick the character owes is an item on
  // the character" (identity is content, never position).
  const entry = { offer: true, choice: { from: "spellList", filter: "any", count: 1, label: "Starting spell" } };
  const ctx = { classKey: "mage", band: "Apprentice", kind: "spell" };
  assert.equal(offerKey(entry, ctx), offerKey({ ...entry }, ctx));
  assert.notEqual(offerKey(entry, ctx), offerKey(entry, { ...ctx, band: "Scholar" }));
  assert.notEqual(offerKey(entry, ctx), offerKey(entry, { ...ctx, kind: "ability" }));
  // An importer-written key wins over the content fold.
  const keyed = { offer: true, choice: { key: "rr-mage-2", from: "spellList" } };
  assert.ok(offerKey(keyed, ctx).includes("rr-mage-2"));
});

test("nothing in the pending-choice path can write to the world library", () => {
  // See docs/classes/DECISIONS.md, "a pick the character owes is an item on
  // the character" — a placeholder on a character is a true statement about
  // what they owe; one in the library is a lie about what the world contains.
  const src = readFileSync(new URL("../scripts/classes/pending-choices.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /Item\.implementation\.create|game\.items\.create/);
  assert.match(src, /createEmbeddedDocuments/);
});

const kitDoc = (/** @type {string} */ id, type = "item") => ({ id, uuid: `Item.${id}`, name: id, type, img: "" });
const blankKit = () => kits.kitOf(null);

test("a thing added twice is one row that counts two, and none left takes it out", () => {
  const spear = kitDoc("spear", "weapon");
  const two = kits.withRow(kits.withRow(blankKit(), spear), spear);
  assert.deepEqual(two.list.map(({ uuid, quantity }) => [uuid, quantity]), [["Item.spear", 2]]);
  const held = kits.placedAt(kits.placedAt(two, spear.uuid, "mainHand"), spear.uuid, "offHand");
  assert.deepEqual(held.worn.map(({ at }) => at).sort((a, b) => a.localeCompare(b)), ["mainHand", "offHand"], "two of a thing fill both hands");
  assert.equal(kits.looseCount(held, held.list[0]), 0);
  assert.deepEqual(kits.counted(held, spear.uuid, 1).worn.length, 1, "a hand the count no longer fills is emptied");
  for (const n of [0, -3, Number.NaN]) assert.deepEqual(kits.counted(held, spear.uuid, n), { ...blankKit(), list: [], worn: [], extra: [] });
});

test("a place for one thing gives up what stood there, which is carried instead", () => {
  const [mail, hide, ring, band] = ["mail", "hide", "ring", "band"].map((id) => kitDoc(id));
  let state = [mail, hide, ring, band].reduce((held, doc) => kits.withRow(held, doc), blankKit());
  state = kits.placedAt(kits.placedAt(state, mail.uuid, "body"), hide.uuid, "body");
  assert.deepEqual(state.worn, [{ uuid: hide.uuid, at: "body" }]);
  assert.equal(state.list.length, 4, "the mail is still in the template");
  assert.equal(kits.looseCount(state, state.list[0]), 1);
  const one = kits.placedAt(kits.placedAt(state, ring.uuid, "mainHand"), ring.uuid, "offHand");
  assert.deepEqual(one.worn.filter(({ uuid }) => uuid === ring.uuid).map(({ at }) => at), ["offHand"], "a single thing moves from hand to hand");
  assert.deepEqual(kits.takenOff(one, ring.uuid, "offHand").worn, state.worn);
});

test("the count and the mark of a row an Intellect bonus pays for in part change together", () => {
  const sense = kitDoc("sense", "ability");
  const part = kits.withRow(kits.withRow(blankKit(), sense), sense, { extra: true });
  assert.deepEqual([part.list[0].quantity, kits.extraCount(part, sense.uuid)], [2, 1]);
  assert.equal(kits.extraCount(kits.counted(part, sense.uuid, 5), sense.uuid), 1, "more of it is the character's own");
  assert.equal(kits.extraCount(kits.extraToggled(part, sense.uuid), sense.uuid), 0);
  const all = kits.extraToggled(kits.extraToggled(part, sense.uuid), sense.uuid);
  assert.equal(kits.extraCount(all, sense.uuid), 2);
  assert.equal(kits.extraCount(kits.counted(all, sense.uuid, 3), sense.uuid), 3, "a row marked whole stays whole");
  assert.equal(kits.extraCount(kits.counted(all, sense.uuid, 1), sense.uuid), 1);
});

test("a document put behind a printed name keeps its count and its mark, and leaves the other names standing", () => {
  const waiting = [{ kind: "ability", name: "Reed Sense", qty: 2, extra: true }, { kind: "gear", name: "Eel spear", qty: 1 }];
  const state = kits.filled({ ...blankKit(), waiting }, 0, kitDoc("sense", "ability"));
  assert.deepEqual([state.list[0].quantity, state.extra, state.waiting.map(({ name }) => name)], [2, ["Item.sense", "Item.sense"], ["Eel spear"]]);
  assert.equal(kits.filled(state, 9, kitDoc("x")), state, "a row that is not there changes nothing");
});

test("what a template hands over is read off its rows and its waiting names, coin by the name of its purse", () => {
  const bundle = {
    system: { itemList: [{ type: "ability", name: "Alpha", uuid: "Item.a", quantity: 2 }, { type: "money", name: "Gold", uuid: "Item.g", quantity: 7 }, { type: "money", name: "Trade bead", uuid: "Item.b", quantity: 3 }, { type: "weapon", name: "Hook", uuid: "Item.h", quantity: 1 }] },
    flags: { "acks-extras": { startingTemplate: { path: "Fenmark", waiting: [{ kind: "coin", name: "Silver", qty: 4 }, { kind: "spell", name: "Ember", qty: 1 }, { kind: "spell", name: "", qty: 1, offer: true, choice: {} }] } } },
  };
  const has = kits.templateContents(bundle);
  assert.deepEqual([has.gp, has.sp], [7, 4]);
  assert.deepEqual(has.items, [{ name: "Trade bead", qty: 3 }, { name: "Hook", qty: 1 }]);
  assert.deepEqual(has.spells, [{ name: "Ember" }], "a pick the player makes is no spell yet");
  assert.deepEqual([...kits.templateGrantKeys(has).names], ["alpha"]);
  assert.equal(kits.kitOf(bundle).path, "Fenmark");
});

test("a package never consumes the imports it points at", () => {
  // The item library is a source, not a package's private contents: nothing here deletes an item.
  const src = readFileSync(new URL("../scripts/classes/template-packages.mjs", import.meta.url), "utf8");
  assert.deepEqual([...src.matchAll(/\.delete\(\)|deleteDocuments/g)], []);
});

test("a plain entry names its base and nothing else", () => {
  const torch = { name: "Torch", uuid: "Item.torch", system: { cost: 1 } };
  assert.equal(nameWith("Kitshare flask", wordingParts("Round Kit Share Flask Daubed with Moss", "Kitshare flask")), "Round Kitshare flask, Daubed with Moss", "a side each, and a name spelled in two words is still the name");
  assert.equal(plainNameMatch("Torches", "Torch"), true, "the base's plural");
  assert.deepEqual(["1 Lb Kitshare Moss", "Kitshare Moss (Dried)", "Jar of Kitshare Moss"].map((w) => nameWith("Moss", wordingParts(w, "Moss, kitshare"))), ["Moss", "Moss, Dried", "Moss, Jar"]);
  assert.equal(plainNameMatch("Torch, oiled", "Torch"), false, "an embellished name is a skin");
  assert.equal(plainNameMatch("Waterskin", "Waterskin/Wineskin"), false, "a slash variant is not plain");
  assert.equal(plainNameMatch("", ""), false);
  assert.equal(isPlainBase({ name: "torches", qty: 1 }, torch), true);
  assert.equal(isPlainBase({ name: "6 torches", qty: 6 }, torch), true, "the count lives on the quantity");
  assert.equal(isPlainBase({ name: "mossy torch", qty: 1 }, torch), false);
  assert.equal(isPlainBase({ name: "torch", qty: 1, cost: 5 }, torch), false, "a price the base does not carry");
  assert.equal(isPlainBase({ name: "torch", qty: 1, cost: 1 }, torch), true, "the base's own price is no skin");
});

test("a shared part's key names what it is and no class", () => {
  const base = { name: "Kitshare tunic", uuid: "Item.tunicBase" };
  const entry = { name: "mossy kitshare tunic", qty: 1 };
  const key = sharedPartKey({ kind: "gear", entry, base });
  assert.equal(key, sharedPartKey({ kind: "gear", entry: { ...entry, qty: 3 }, base }), "the quantity is not part of the key");
  assert.notEqual(key, sharedPartKey({ kind: "gear", entry: { name: "frayed kitshare tunic", qty: 1 }, base }), "another descriptor");
  assert.notEqual(key, sharedPartKey({ kind: "gear", entry: { ...entry, cost: 4 }, base }), "another printed price");
  assert.notEqual(key, sharedPartKey({ kind: "gear", entry, base: { ...base, uuid: "Item.other" } }), "another base");
  const stamped = { ...base, flags: { "acks-extras": { cookbook: { id: "def.kitshare.tunic" } } } };
  assert.match(sharedPartKey({ kind: "gear", entry, base: stamped }), /^gear\|def\.kitshare\.tunic\|/, "the importer's ref outranks the uuid");
  assert.match(sharedPartKey({ kind: "gear", entry, rootType: "item" }), /^gear\|root:item\|/, "no base: the root's type");
  const source = { uuid: "Item.prof" };
  assert.notEqual(
    sharedPartKey({ kind: "ability", source, selection: "Alpha" }),
    sharedPartKey({ kind: "ability", source, selection: "Beta" }),
  );
  assert.equal(sharedPartKey({ kind: "spell", source }), sharedPartKey({ kind: "spell", source }));
  const styles = { uuid: "Item.styles", name: "Fighting Style Specialization" };
  /** @type {(selection: string) => string} */
  const pickKey = (selection) => sharedPartKey({ kind: "ability", source: styles, selection });
  assert.equal(pickKey("dual weapons"), pickKey("dual weapon"), "two spellings of one pick are one part");
  assert.notEqual(pickKey("dual weapon"), pickKey("single weapon"));
});

test("a pick outside an open list answers to the longest entry its own words open with, never to one inside a word", () => {
  const vocab = { open: true, mith: { label: "Mith" }, oremith: { label: "Oremith" } };
  assert.equal(matchSelectionKey(vocab, "ore-mithing"), "oremith");
  assert.equal(matchSelectionKey(vocab, "fine mithing"), "mith");
  assert.equal(matchSelectionKey(vocab, "lanmithing"), null, "another thing, written as printed");
  assert.equal(matchSelectionKey({ ...vocab, open: false }, "lanmithing"), "mith", "a closed list holds every pick there is");
});

test("a smith's work and the smith are one pick of an open list, and one shared copy", () => {
  const open = { open: true };
  assert.equal(selectionLabel(open, "oresmithing"), "oresmith");
  assert.equal(selectionLabel(open, "oresmith"), "oresmith");
  assert.equal(selectionLabel(open, "smithing"), "smithing", "no smith of a named kind");
  assert.equal(selectionLabel(open, "ore-carving"), "ore-carving", "another word is written as typed");
  assert.equal(selectionLabel({}, "oresmithing"), "oresmithing", "a closed list has its own words");
  const source = { uuid: "Item.craft", name: "Art/Craft" };
  const key = (/** @type {string} */ selection) => sharedPartKey({ kind: "ability", source, selection });
  assert.equal(key("Oresmithing"), key("oresmith"));
  assert.notEqual(key("oresmith"), key("tinsmith"));
});

await atest("a repair takes every shared part nothing left in the world links, whether or not a book's mark is on it", async () => {
  const at = (/** @type {string} */ name) => name.replace(" ", "").padEnd(16, "x");
  const part = (/** @type {string} */ name, /** @type {string} */ kind, asImported = name) => ({
    id: at(name), uuid: `Compendium.w.p.Item.${at(name)}`, name, type: "x", system: {}, flags: { "acks-extras": { templatePart: { kind, key: `${kind}|root:x|${name}` }, asImported: { name: asImported } } },
    toObject: () => ({ name }),
  });
  const linking = (/** @type {object} */ data) => ({ toObject: () => data });
  const items = [part("copy", "ability"), part("cloak", "gear"), part("old cloak", "gear"), part("spell", "spell"), part("hers", "gear", "as made"), part("place good", "placeGood"), part("stocked", "gear"), part("told", "gear")];
  const staying = [
    ...items,
    linking({ system: { stock: [{ uuid: `Compendium.w.p.Item.${at("stocked")}` }] } }),
    linking({ text: `<p>@UUID[Compendium.w.p.Item.${at("told")}]</p>` }),
    linking({ _stats: { compendiumSource: `Compendium.w.p.Item.${at("cloak")}` } }),
  ];
  const held = globalThis.foundry;
  globalThis.foundry = /** @type {typeof foundry} */ (/** @type {unknown} */ ({ utils: { filterObject: (/** @type {{name: string}} */ { name }) => ({ name }), equals: isDeepStrictEqual } }));
  const left = await sharedPartsLeft(items, staying);
  globalThis.foundry = held;
  assert.deepEqual(left.map(({ doc }) => doc.id), ["copy", "cloak", "old cloak", "spell"].map((name) => at(name)));
});

test("one unit of a counted entry is named in the singular, and shares the part of the entry that prints one", () => {
  const base = { name: "Kitshare flask/jug", uuid: "Item.flaskBase" };
  const keyOf = (entry) => sharedPartKey({ kind: "gear", entry, base });
  assert.equal(keyOf({ name: "mossy kitshare flask", qty: 1 }), keyOf({ name: "2 mossy kitshare flasks", qty: 2 }));
  assert.equal(describedName({ name: "2 kitshare jugs", qty: 2 }, base.name), "Kitshare Jug", "either variant of the base");
  assert.equal(describedName({ name: "2 flasks of mossy dew", qty: 2 }, "Mossy dew"), "Flask of Mossy Dew", "the head noun, not the last word");
  assert.equal(describedName({ name: "3 hooked knives", qty: 3 }, "Knife"), "Hooked Knife", "the form the base's name ends in");
  assert.equal(describedName({ name: "2 saddlebags, worn", qty: 2 }, "Pouch"), "Saddlebag, Worn");
  assert.equal(describedName({ name: "30 sharp stones", qty: 30 }, "Sling stones"), "Sharp Stones", "a base named in the plural keeps the print");
  assert.equal(describedName({ name: "mossy boots", qty: 1 }, "Boot"), "Mossy Boots", "an entry that counts one is as printed");
});

test("a kit entry links its plain base, reuses a shared part, or mints", () => {
  const base = { name: "Kitshare flask", uuid: "Item.flask", system: {} };
  const plain = { name: "kitshare flasks", qty: 3 };
  assert.deepEqual(planKitEntry({ entry: plain, base, linkable: true, key: "k" }), { action: "link", doc: base });
  const skin = { name: "mossy kitshare flask", qty: 1 };
  const existing = new Map([["k", "Item.skin"]]);
  assert.deepEqual(planKitEntry({ entry: skin, base, linkable: true, existing, key: "k" }), {
    action: "reuse",
    uuid: "Item.skin",
    key: "k",
  });
  assert.deepEqual(planKitEntry({ entry: skin, base, linkable: true, existing, key: "other" }), { action: "mint", key: "other" });
  // A base a pack outside the library holds cannot be linked: the plain entry is a shared part instead.
  assert.equal(planKitEntry({ entry: plain, base, linkable: false, key: "k" }).action, "mint");
  assert.equal(planKitEntry({ entry: plain, base: null, key: "k" }).action, "mint");
});

/* --------------------- class damage bonus --------------------- */

/** A class carrying one damage-bonus ladder; the values are test fixtures. */
const dmgClass = (key) => ({
  name: "Fixture",
  system: {
    key: "fixture",
    maximumLevel: 20,
    ladders: [{ key, values: [{ atLevel: 1, value: 1 }, { atLevel: 3, value: 2 }] }],
    levelRow: () => null,
    nextXp: () => null,
    cleaves: null,
    casting: [],
    requirements: [],
  },
});
const dmgMods = (update) => ({ melee: update["system.damage.mod.melee"], missile: update["system.damage.mod.missile"] });

test("a column's key says who the damage bonus applies to", () => {
  assert.equal(damageBonusLadder(dmgClass("meleeDamageBonus")).scope, "melee");
  assert.equal(damageBonusLadder(dmgClass("missileDamageBonus")).scope, "missile");
  // Bare is unrestricted (the fighter, the bard); only an ELECTED column is
  // the character's choice, asked at apply.
  assert.equal(damageBonusLadder(dmgClass("damageBonus")).scope, "both");
  assert.equal(damageBonusLadder(dmgClass("electedDamageBonus")).scope, null);
  assert.equal(damageBonusLadder({ system: { ladders: [{ key: "acBonus", values: [] }] } }), null);
  assert.equal(damageBonusLadder({ system: {} }), null);
});

test("a qualified damage bonus reaches only the attacks its column names", () => {
  // The rung at or below the level, not the first rung and not the last.
  assert.deepEqual(dmgMods(classUpdateData({}, dmgClass("meleeDamageBonus"), 3).update), { melee: 2, missile: undefined });
  assert.deepEqual(dmgMods(classUpdateData({}, dmgClass("missileDamageBonus"), 2).update), { melee: undefined, missile: 1 });
});

test("an elected damage bonus waits for the election rather than guessing; a bare one writes both", () => {
  assert.deepEqual(dmgMods(classUpdateData({}, dmgClass("electedDamageBonus"), 3).update), { melee: undefined, missile: undefined });
  assert.deepEqual(dmgMods(classUpdateData({}, dmgClass("electedDamageBonus"), 3, { election: "missile" }).update), { melee: undefined, missile: 2 });
  // No election needed, and one given does not narrow an unrestricted bonus.
  assert.deepEqual(dmgMods(classUpdateData({}, dmgClass("damageBonus"), 3).update), { melee: 2, missile: 2 });
  assert.deepEqual(dmgMods(classUpdateData({}, dmgClass("damageBonus"), 3, { election: "missile" }).update), { melee: 2, missile: 2 });
});

test("a class with no damage bonus writes no damage mod at all", () => {
  const plain = dmgClass("damageBonus");
  plain.system.ladders = [];
  assert.deepEqual(dmgMods(classUpdateData({}, plain, 3, { election: "both" }).update), { melee: undefined, missile: undefined });
});

/* ---- the training editor: units, organisations, the canonical grant ---- */
const { grantedKeys, toggleTraining, editedSlots, trainingProvenance, classTraining, setClassTraining } = await import("../scripts/classes/training.mjs");
const { FLAG_FROM_CLASS } = await import("../scripts/classes/constants.mjs");
const { useWeaponFixture, FIXTURE_ROWS } = await import("./weapon-fixture.mjs");
const { weaponUnits, TRAINING_VIEWS, arrangeUnits, coveredUnits, canonicalGrant, toggledGrant, nextTrainingView } = await import(
  "../scripts/equipment/training-view.mjs",
);

// A named weapon is placed through the weapon seam, over rows the suite
// invents (tools/weapon-fixture.mjs).
const restoreWeapons = useWeaponFixture();

const trainingActor = (weapons, { from = "Item.class1", extra = [] } = {}) => {
  const effect = {
    name: "Class Training",
    changes: [{ key: "flags.acks-extras.weaponProf", type: "add", value: weapons, priority: 20 }],
    getFlag: (_m, k) => (k === FLAG_FROM_CLASS ? from : undefined),
    async update(data) {
      Object.assign(effect, data);
      return effect;
    },
  };
  const actor = { type: "character", items: [], effects: [effect, ...extra], effect, getFlag: () => undefined };
  actor.appliedEffects = actor.effects;
  return actor;
};
const weaponGrant = (a) => a.effect.changes.find((c) => c.key === "flags.acks-extras.weaponProf")?.value ?? "";

await until(restoreWeapons, async () => {
  test("every weapon is one unit, placed exactly once by every organisation", () => {
    assert.equal(weaponUnits().length, Object.keys(FIXTURE_ROWS).length);
    for (const view of TRAINING_VIEWS) {
      const groups = arrangeUnits(view.key);
      const placed = groups.flatMap((g) => g.members.map((m) => m.key));
      assert.equal(placed.length, weaponUnits().length, `${view.key} places every unit`);
      assert.equal(new Set(placed).size, placed.length, `${view.key} places each unit once`);
      assert.ok(groups.every((g) => !(g.key === "leftovers")), `${view.key} leaves nothing over for the invented rows`);
    }
    // The staff sling is melee AND missile: its melee size claims it first.
    const bySize = arrangeUnits("size");
    assert.ok(bySize.find((g) => g.key === "melee-medium").members.some((m) => m.key === "staffsling"));
    assert.ok(bySize.find((g) => g.key === "missile").members.every((m) => !(m.key === "staffsling")));
    assert.ok(arrangeUnits("category").find((g) => g.key === "other").members.some((m) => m.key === "staffsling"));
    assert.equal(arrangeUnits("flat").length, 1);
    assert.equal(nextTrainingView("flat"), "category");
    assert.equal(nextTrainingView("nonsense"), "category");
  });

  test("the canonical grant is the shortest clause list for the set, in a fixed order", () => {
    const every = weaponUnits().map((u) => u.key);
    assert.equal(canonicalGrant(every), "all");
    const thief = coveredUnits(["missile:all", "melee:tiny", "melee:small", "melee:medium"]);
    assert.equal(canonicalGrant(thief.units), "missile:all,melee:tiny,melee:small,melee:medium");
    // A category minus one weapon is written as the weapons that remain.
    const axes = coveredUnits(["axe"]).units;
    axes.delete("greataxe");
    assert.equal(canonicalGrant(axes), "battleaxe,handaxe");
    // Unknown tokens ride at the end, as written.
    assert.equal(canonicalGrant(axes, ["pointy stick"]), "battleaxe,handaxe,pointy stick");
    assert.deepEqual(coveredUnits(["axe", "pointy stick"]).unknown, ["pointy stick"]);
  });

  test("the class-granularity reading still lights what a clause covers", () => {
    const thief = trainingActor("missile:all,melee:tiny,melee:small,melee:medium");
    const lit = grantedKeys(thief.effect, "weapons");
    for (const k of ["bowcrossbow", "other", "axe", "sworddagger", "flailhammermace", "spearpolearm"]) assert.ok(lit.has(k), `${k} lit`);
    assert.ok(!lit.has("unarmed"), "a class grant says nothing about unarmed");
    // A size clause lights only the classes holding a weapon of that size: no
    // axe is tiny, so a grant reduced to `melee:tiny` cannot keep Axes lit.
    const tiny = grantedKeys(trainingActor("melee:tiny").effect, "weapons");
    assert.deepEqual([...tiny].sort(), ["other", "sworddagger"]);
    assert.ok(!tiny.has("axe"));
  });

  await atest("a toggle at any granularity rewrites the grant canonically, and never widens it", async () => {
    // ON one weapon that completes a category collapses to the category.
    const mage = trainingActor("club,dagger,dart,staff,battleaxe,handaxe");
    await toggleTraining(mage, "weapons", "greataxe");
    assert.equal(weaponGrant(mage), "axe,club,dagger,dart,staff");
    // OFF one weapon from `all` names the rest — no clause left whole loses its members.
    const fighter = trainingActor("all");
    await toggleTraining(fighter, "weapons", "weapon:crossbow");
    assert.ok(!weaponGrant(fighter).split(",").includes("all"));
    assert.ok(!weaponGrant(fighter).split(",").includes("crossbow"));
    assert.ok(weaponGrant(fighter).split(",").includes("arbalest"));
    await toggleTraining(fighter, "weapons", "weapon:crossbow");
    assert.equal(weaponGrant(fighter), "all");
    // Bows and crossbows are one category, so the bare `crossbow` names the one weapon and
    // `bowcrossbow` the whole of it.
    assert.equal(canonicalGrant(["crossbow"]), "crossbow");
    assert.deepEqual([...coveredUnits(["weapon:crossbow"]).units], ["crossbow"]);
    assert.deepEqual([...coveredUnits(["crossbow"]).units], ["crossbow"]);
    assert.deepEqual([...coveredUnits(["bowcrossbow"]).units].sort(), ["arbalest", "compositebow", "crossbow", "longbow", "shortbow"]);
    assert.equal(weaponUnits().find((u) => u.key === "crossbow").token, "crossbow");
    assert.equal(weaponUnits().find((u) => u.key === "arbalest").token, "arbalest");
    // OFF a size group from a size grant drops exactly that size.
    const thief = trainingActor("missile:all,melee:tiny,melee:small,melee:medium");
    await toggleTraining(thief, "weapons", "melee:small");
    assert.equal(weaponGrant(thief), "missile:all,melee:tiny,melee:medium");
    // OFF one weapon inside a size clause names the size's other weapons.
    await toggleTraining(thief, "weapons", "sword");
    assert.ok(!weaponGrant(thief).includes("melee:medium"));
    assert.ok(!weaponGrant(thief).split(",").includes("sword"));
    assert.ok(weaponGrant(thief).split(",").includes("battleaxe"));
    // A token nothing recognises rides along; unarmed is no weapon and writes nothing.
    const typo = trainingActor("axe,pointy stick");
    assert.equal(await toggleTraining(typo, "weapons", "unarmed"), false);
    await toggleTraining(typo, "weapons", "bowcrossbow");
    assert.equal(weaponGrant(typo), "axe,bowcrossbow,pointy stick");
    assert.equal(toggledGrant("axe", "nonsense"), null);
    // A partly covered group completes when left to decide; forced OFF it withdraws.
    const partly = trainingActor("missile:all,melee:tiny,melee:small,melee:medium");
    await toggleTraining(partly, "weapons", "axe", { on: false });
    const after = weaponGrant(partly).split(",");
    assert.ok(after.includes("missile:all") && after.includes("melee:tiny"), "whole clauses stand");
    assert.ok(after.every((t) => !["axe", "battleaxe", "handaxe", "greataxe"].includes(t)), "no axe remains");
    assert.ok(!after.includes("melee:small") && after.includes("shortsword"), "a clause missing one weapon names the rest");
    assert.equal(toggledGrant("melee:medium", "axe"), "melee:medium,axe");
  });

  await atest("the shield is the Weapon & Shield style by another name", async () => {
    const actor = trainingActor("axe");
    await toggleTraining(actor, "armour", "shield");
    assert.equal(actor.effect.changes.find((c) => c.key === "flags.acks-extras.styleProficient")?.value, "weaponShield");
    await toggleTraining(actor, "armour", "shield");
    assert.ok(actor.effect.changes.every((c) => !(c.key === "flags.acks-extras.styleProficient")));
  });

  test("provenance names each source, and the badge marks a departure from the printed grant", () => {
    const martial = {
      name: "Martial Training (Swords)",
      changes: [{ key: "flags.acks-extras.martialWeapons", type: "add", value: "swordDagger", priority: 20 }],
      getFlag: () => undefined,
    };
    const actor = trainingActor("axe", { extra: [martial] });
    actor.getFlag = (_m, k) => (k === "weaponProficiency" ? "sling" : undefined);
    const prov = trainingProvenance(actor);
    assert.deepEqual(
      prov.weapons.map((c) => c.source),
      ["class", "effect", "flag"],
    );
    assert.equal(prov.weapons[1].name, "Martial Training (Swords)");
    assert.deepEqual(classTraining(actor).weapons, ["axe"]);

    // The class prints axes; a hand added the great sword and dropped the hand axe.
    // `effects` is an EmbeddedCollection at runtime — iterable, `map` and
    // `filter`, never `flatMap`.
    class CollectionLike {
      #rows;
      constructor(rows) {
        this.#rows = rows;
      }

      [Symbol.iterator]() {
        return this.#rows[Symbol.iterator]();
      }

      map(fn) {
        return this.#rows.map(fn);
      }

      filter(fn) {
        return this.#rows.filter(fn);
      }
    }
    const printed = {
      documentName: "Item",
      effects: new CollectionLike([{ changes: [{ key: "flags.acks-extras.weaponProf", value: "axe" }] }]),
      system: {},
      type: "acks-extras.class",
    };
    holding(globalThis, { fromUuidSync: (uuid) => (uuid === "Item.class1" ? printed : null) }, () => {
      const edited = editedSlots(trainingActor("battleaxe,greataxe,twohandedsword"));
      assert.ok(edited.known);
      assert.deepEqual([...edited.weapons].sort(), ["handaxe", "twohandedsword"]);
      assert.equal(editedSlots(trainingActor("axe")).weapons.size, 0);
      assert.equal(editedSlots(trainingActor("axe", { from: "manual" })).known, false);
    });
  });

  // See docs/classes/DECISIONS.md, "A class answer is a document or nothing".
  test("a class evicted from its pack answers as unbound, not as an index row", () => {
    const bound = (uuid) => ({ getFlag: (m, k) => (m === "acks-extras" && k === "classes" ? { uuid } : undefined), system: { details: { class: "" } } });
    const row = { _id: "c1", uuid: "Compendium.world.shelf.Item.c1", name: "Paladin", type: "acks-extras.class", img: "" };
    const doc = { ...row, uuid: "Item.c2", documentName: "Item", system: { casting: [] } };
    holding(globalThis, { fromUuidSync: (uuid) => (uuid === row.uuid ? row : uuid === "Item.c2" ? doc : null) }, () => {
      assert.equal(classForActor(bound(row.uuid)), null);
      assert.equal(classForActor(bound("Item.c2")), doc);
      assert.equal(findByRef(`uuid:${row.uuid}`), null);
      assert.equal(findByRef("uuid:Item.c2"), doc);
    });
  });

  // See docs/classes/DECISIONS.md, "A casting row's level cap is its own key".
  test("a capacity-only tradition reads its ladder from levelCap, and a blank casterLevel is the class level", () => {
    const reach = { key: "reachLadder", values: [{ atLevel: 1, value: 1 }, { atLevel: 4, value: 2 }, { atLevel: 7, value: 3 }] };
    const held = (casting, level) => {
      const doc = { documentName: "Item", uuid: "Item.cap1", type: CLASS_TYPE, name: "Invented Seer", system: { casting, ladders: [reach] } };
      globalThis.fromUuidSync = (uuid) => (uuid === "Item.cap1" ? doc : null);
      return { doc, actor: { getFlag: (m, k) => (m === "acks-extras" && k === "classes" ? { uuid: "Item.cap1" } : undefined), system: { details: { level, class: "" } } } };
    };
    const row = (extra) => ({ key: "reach", label: "Reach", kind: "gnosis", slots: [], pool: [], casterLevel: "", levelCap: "", ...extra });
    holding(globalThis, { fromUuidSync: globalThis.fromUuidSync }, () => {
      const capped = held([row({ levelCap: "reachLadder" })], 5);
      assert.deepEqual(poolState(capped.actor), [
        { key: "reach", label: "Reach", kind: "gnosis", capacity: "2", ladder: "reachLadder", level: 5, className: "Invented Seer", cite: "" },
      ]);
      assert.equal(poolState(held([row({ levelCap: "reachLadder" })], 9).actor)[0].capacity, "3");

      // The cap is not read from the caster-level key.
      assert.deepEqual(poolState(held([row({ casterLevel: "reachLadder" })], 5).actor), []);
      // A cap naming no ladder shows nothing.
      assert.deepEqual(poolState(held([row({ levelCap: "absent" })], 5).actor), []);

      // The caster level the cast engine resolves: blank is the class level, a named ladder is its rung.
      const tradition = capped.doc.system.casting[0];
      const ladderOf = (t) => (t.casterLevel ? (capped.doc.system.ladders.find((l) => l.key === t.casterLevel) ?? { values: [] }) : null);
      const viaCap = resolveCasterLevel({ matched: true, classLevel: 5, ladder: ladderOf(tradition) });
      assert.deepEqual([viaCap.value, viaCap.source], [5, "class"]);
      const viaLadder = resolveCasterLevel({ matched: true, classLevel: 5, ladder: ladderOf(row({ casterLevel: "reachLadder" })) });
      assert.deepEqual([viaLadder.value, viaLadder.source], [2, "ladder"]);
    });
  });

  test("a ladder capacity's tooltip names the ladder, rung, class, level and the class's page; a slot or pool tradition is unchanged", () => {
    const held = (cite) => {
      const doc = {
        documentName: "Item", uuid: "Item.tip1", type: CLASS_TYPE, name: 'Seer "Q"',
        system: {
          source: { cite },
          ladders: [{ key: "reachLadder", label: "Reach Ladder", values: [{ atLevel: 1, value: 1, text: "" }, { atLevel: 4, value: 2, text: "two" }] }],
          casting: [
            { key: "reach", label: "Reach", kind: "gnosis", slots: [], pool: [], casterLevel: "", levelCap: "reachLadder" },
            { key: "pts", label: "Points", kind: "points", slots: [], pool: [{ atLevel: 1, value: 3 }], casterLevel: "", levelCap: "" },
            { key: "van", label: "Slots", kind: "vancian", slots: [{ atLevel: 1, s1: 1 }], pool: [], casterLevel: "", levelCap: "" },
          ],
        },
      };
      globalThis.fromUuidSync = (uuid) => (uuid === "Item.tip1" ? doc : null);
      return { getFlag: (m, k) => (m === "acks-extras" && k === "classes" ? { uuid: "Item.tip1" } : undefined), isOwner: false, system: { details: { level: 5, class: "" } } };
    };
    holding(globalThis, {
      game: { ...globalThis.game, user: { isGM: false }, time: { worldTime: 0 }, i18n: { localize: (k) => k, format: (k, d) => `${k.slice(k.lastIndexOf(".") + 1)} ${JSON.stringify(d)}` } },
      foundry: { ...globalThis.foundry, utils: { ...globalThis.foundry?.utils, escapeHTML: (s) => String(s).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;") } },
      fromUuidSync: globalThis.fromUuidSync,
    }, () => {
      const withCite = held("RR p.1");
      const entry = poolState(withCite).find((t) => t.key === "reach");
      assert.deepEqual(entry, { key: "reach", label: "Reach", kind: "gnosis", capacity: "two", ladder: "Reach Ladder", level: 5, className: 'Seer "Q"', cite: "RR p.1" });
      const html = stripHtml(withCite, powerSwitchOf(null));
      assert.ok(html.includes(`data-tooltip-text="capacityTipCite ${JSON.stringify({ ladder: "Reach Ladder", rung: "two", class: 'Seer "Q"', level: 5, cite: "RR p.1" }).replaceAll('"', "&quot;")}">two</span>`), html);
      const plain = stripHtml(held(""), powerSwitchOf(null));
      assert.ok(plain.includes(`data-tooltip-text="capacityTip ${JSON.stringify({ ladder: "Reach Ladder", rung: "two", class: 'Seer "Q"', level: 5 }).replaceAll('"', "&quot;")}">two</span>`), plain);
      // A slot and a pool tradition carry no capacity parts and no capacity tooltip.
      const others = poolState(withCite).filter((t) => t.key !== "reach");
      assert.equal(others.length, 2);
      for (const t of others) assert.deepEqual(Object.keys(t).filter((k) => ["capacity", "ladder", "className", "cite"].includes(k)), []);
      // Only the ladder tradition carries a capacity tooltip; the gnostic row's ceremony section draws tooltips of its own.
      assert.equal(html.split('data-tooltip-text="capacityTip').length - 1, 1);
      assert.ok(html.includes("0/3") && html.includes("data-slot=\"s1\""));
    });
  });

  test("traditionCapAt is the number at the class level on the ladder the row's levelCap names", () => {
    const ladders = [
      { key: "reachLadder", values: [{ atLevel: 1, value: 1 }, { atLevel: 4, value: 2 }, { atLevel: 7, value: 3 }] },
      { key: "wordsOnly", values: [{ atLevel: 1, value: null, text: "two" }] },
    ];
    const rowOf = (levelCap) => ({ key: "reach", kind: "gnosis", levelCap });
    const cls = { system: { casting: [rowOf("reachLadder")], ladders } };
    assert.equal(traditionCapAt(cls, rowOf("reachLadder"), 1), 1);
    assert.equal(traditionCapAt(cls, rowOf("reachLadder"), 4), 2, "an exact rung");
    assert.equal(traditionCapAt(cls, rowOf("reachLadder"), 6), 2, "else the highest below");
    assert.equal(traditionCapAt(cls, rowOf("reachLadder"), 12), 3);
    assert.equal(traditionCapAt(cls, "reach", 7), 3, "a tradition key reads its row");
    assert.equal(traditionCapAt(cls, "absent", 7), null, "an unknown key");
    assert.equal(traditionCapAt(cls, rowOf(""), 7), null, "no levelCap");
    assert.equal(traditionCapAt(cls, rowOf("absent"), 7), null, "no such ladder");
    assert.equal(traditionCapAt(cls, rowOf("wordsOnly"), 7), null, "a rung that is not a number");
    assert.equal(traditionCapAt(cls, rowOf("reachLadder"), 0), null, "a level below every rung");
    assert.equal(traditionCapAt({ system: {} }, rowOf("reachLadder"), 5), null, "a class with no ladders");
    assert.equal(traditionCapAt(null, rowOf("reachLadder"), 5), null);
    assert.equal(traditionCapAt(cls, null, 5), null);
  });

  test("every compiled gnosis casting row names its level cap and leaves the caster level at the class level", () => {
    const compiled = JSON.parse(readFileSync(new URL("../cookbook/classes.json", import.meta.url), "utf8"));
    const rows = [];
    const walk = (node) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== "object") return;
      if (node.kind === "gnosis" && typeof node.key === "string") rows.push(node);
      Object.values(node).forEach(walk);
    };
    walk(compiled);
    assert.ok(rows.length >= 1, "the compiled cookbook holds a gnosis row");
    for (const r of rows) {
      assert.ok(r.levelCap, `${r.key} names a level cap`);
      assert.equal(r.casterLevel ?? "", "", `${r.key} leaves caster level blank`);
    }
  });

  test("a class table that prints two lists reads each list's slot columns side by side, no list's between another's", () => {
    const { entries } = /** @type {{entries: Record<string, {fields?: {progression?: {cols?: {key: string, x0: number}[]}}}>}} */ (JSON.parse(readFileSync(new URL("../cookbook/classes.json", import.meta.url), "utf8")));
    const grids = Object.values(entries).map((e) => (e.fields?.progression?.cols ?? []).filter((c) => /^[ad][1-6]$/u.test(c.key)).toSorted((x, y) => x.x0 - y.x0).map((c) => c.key));
    const two = grids.filter((keys) => new Set(keys.map((key) => key[0])).size > 1);
    assert.ok(two.length > 0, "the compiled cookbook holds such a table");
    for (const keys of two) assert.deepEqual(keys, keys.toSorted((x, y) => x.localeCompare(y)), "columns in printed order");
  });

  test("a class's bands, ladders and cite are read off its Item, and a homebrew class cites none", () => {
    const cls = (key, cite) => ({
      type: CLASS_TYPE,
      name: key,
      system: {
        key,
        source: { book: "rr", cite },
        saves: [{ minLevel: 1, maxLevel: 4, paralysis: 11, death: 12, blast: 13, implements: 14, spells: 15 }],
        attack: [{ minLevel: 1, maxLevel: 4, throw: 9 }],
        ladders: [{ key: "sneak", values: [{ atLevel: 1, value: 7 }] }],
      },
    });
    holding(globalThis.game, { items: [cls("fighter", "RR p.9"), cls("tinkerer", "")] }, () => {
      assert.equal(chassisBands("fighter", "saves").cite, "RR p.9");
      assert.equal(chassisBands("fighter", "attack").rows[0].throw, 9);
      assert.deepEqual(laddersOf("fighter"), ["sneak"]);
      assert.deepEqual(ladderRungs("fighter", "sneak").map((r) => [r.atLevel, r.value]), [[1, 7]]);
      assert.equal(chassisBands("tinkerer", "saves").cite, null, "a homebrew class cites no page");
      assert.equal(chassisBands("tinkerer", "saves").rows.length, 1, "though its bands are read");
      assert.deepEqual(chassisBands("absent", "saves"), { rows: [], cite: null });
      assert.deepEqual(laddersOf("absent"), []);
    });
  });
});

test("normalizeTraining splits CSV text, keeps arrays, and never keeps an empty token", () => {
  assert.deepEqual(normalizeTraining({ weapons: "sword, dagger ,, ", armour: " chain ", styles: "" }), { weapons: ["sword", "dagger"], armour: "chain", styles: [] });
  assert.deepEqual(normalizeTraining({ weapons: ["all", ""], styles: [" twoHanded "] }), { weapons: ["all"], armour: "", styles: ["twoHanded"] });
  // The model has already cast the text box to a one-element array by the time the sheet normalizes.
  assert.deepEqual(normalizeTraining({ weapons: ["dagger, sling"], styles: [null] }), { weapons: ["dagger", "sling"], armour: "", styles: [] });
  assert.deepEqual(normalizeTraining(undefined), { weapons: [], armour: "", styles: [] });
  assert.equal(trainingIsBlank({ weapons: "", armour: "", styles: [] }), true);
  assert.equal(trainingIsBlank({ armour: "leather" }), false);
});

test("trainingChanges writes one add per non-empty group under the training keys", () => {
  const changes = trainingChanges({ weapons: ["melee:medium", "bow"], armour: "", styles: "twoHanded" });
  assert.deepEqual(changes, [
    { key: TRAINING_KEYS.weapons, type: "add", value: "melee:medium,bow", priority: 20 },
    { key: TRAINING_KEYS.styles, type: "add", value: "twoHanded", priority: 20 },
  ]);
  assert.deepEqual(trainingChanges({}), []);
  assert.deepEqual(trainingOf(changes), { weapons: ["melee:medium", "bow"], armour: "", styles: ["twoHanded"] });
});

test("trainingOf reads every change on a key and takes the last armour rung", () => {
  const read = trainingOf([
    { key: TRAINING_KEYS.weapons, type: "add", value: "sword" },
    { key: "flags.acks-extras.other", type: "add", value: "x" },
    { key: TRAINING_KEYS.armour, type: "add", value: "leather" },
    { key: TRAINING_KEYS.weapons, type: "add", value: "bow,dagger" },
    { key: TRAINING_KEYS.armour, type: "add", value: "chain" },
  ]);
  assert.deepEqual(read, { weapons: ["sword", "bow", "dagger"], armour: "chain", styles: [] });
});

test("withTraining rewrites the training keys and keeps every other change", () => {
  const before = [
    { key: "flags.acks-extras.other", type: "add", value: "x", priority: 5 },
    { key: TRAINING_KEYS.weapons, type: "add", value: "sword", priority: 20 },
    { key: TRAINING_KEYS.styles, type: "add", value: "twoHanded", priority: 20 },
  ];
  const after = withTraining(before, { weapons: "bow", armour: "plate", styles: "" });
  assert.deepEqual(after, [
    { key: "flags.acks-extras.other", type: "add", value: "x", priority: 5 },
    { key: TRAINING_KEYS.weapons, type: "add", value: "bow", priority: 20 },
    { key: TRAINING_KEYS.armour, type: "add", value: "plate", priority: 20 },
  ]);
  assert.equal(before.length, 3, "the input is not mutated");
});

test("classTrainingEffect finds the effect carrying a training change, else null", () => {
  const plain = { id: "a", changes: [{ key: "flags.acks-extras.other", value: "1" }] };
  const training = { id: "b", changes: [{ key: TRAINING_KEYS.armour, value: "leather" }] };
  assert.equal(classTrainingEffect({ effects: [plain, training] }), training);
  assert.equal(classTrainingEffect({ effects: [plain] }), null);
  assert.equal(classTrainingEffect(null), null);
});

await atest("an edit of a class's training rewrites its effect and takes the minted stamp off with the operator", async () => {
  // `unset()` builds core's deletion operator when it is called, so a stand-in
  // class is enough to tell the operator from a stored null.
  class ForcedDeletion {}
  await holding(globalThis, { foundry: { data: { operators: { ForcedDeletion } } } }, async () => {
    const writes = [];
    const effect = {
      changes: [
        { key: "flags.acks-extras.other", type: "add", value: "x", priority: 5 },
        { key: TRAINING_KEYS.weapons, type: "add", value: "axe", priority: 20 },
      ],
      async update(data) {
        writes.push(data);
      },
    };
    assert.equal(await setClassTraining({ effects: [effect] }, { weapons: "bow", armour: "", styles: "" }), "updated");
    assert.equal(writes.length, 1);
    // Two keys and no third: the stamp goes by its own path, with no `-=` key beside it.
    assert.deepEqual(Object.keys(writes[0]), ["changes", "flags.acks-extras.minted"]);
    assert.ok(writes[0]["flags.acks-extras.minted"] instanceof ForcedDeletion);
    assert.deepEqual(writes[0].changes, [
      { key: "flags.acks-extras.other", type: "add", value: "x", priority: 5 },
      { key: TRAINING_KEYS.weapons, type: "add", value: "bow", priority: 20 },
    ]);
  });
});

/* A class document whose one effect states `training`, and the copy an apply
 * leaves on a character: core stamps the copy's start and metadata, and
 * another module may have flagged it since. */
const trainingClass = (uuid, name, training, ownFlags = {}) => ({
  uuid,
  name,
  system: {},
  effects: [
    {
      changes: trainingChanges(training),
      toObject: () => ({
        _id: `${name}-src`,
        name: `${name} Combat Training`,
        img: "icons/svg/upgrade.svg",
        changes: trainingChanges(training),
        transfer: true,
        disabled: false,
        duration: { value: null, units: "" },
        start: null,
        _stats: { createdTime: 1 },
        flags: { "acks-extras": { ...ownFlags } },
      }),
    },
  ],
});
const heldCopy = (id, cls) => {
  const src = cls.effects[0].toObject();
  return {
    ...src,
    _id: id,
    transfer: false,
    start: { time: 4242, combat: null, round: null },
    _stats: { createdTime: 99 },
    flags: { ...src.flags, "acks-extras": { ...src.flags["acks-extras"], fromClass: cls.uuid }, "other": { pinned: true } },
  };
};
const syncedActor = (held) => {
  const log = [];
  return {
    log,
    effects: held.map((src) => ({ id: src._id, getFlag: (scope, key) => src.flags?.[scope]?.[key], toObject: () => structuredClone(src) })),
    getFlag: () => undefined,
    async updateEmbeddedDocuments(_type, updates) {
      log.push(["update", updates]);
    },
    async createEmbeddedDocuments(_type, data) {
      log.push(["create", data.map((d) => d.name)]);
    },
    async deleteEmbeddedDocuments(_type, ids) {
      log.push(["remove", ids]);
    },
  };
};
const withTrainingStubs = async (/** @type {() => unknown} */ fn) => {
  const merge = (a, b) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(out[k] ?? {}, v) : v;
    return out;
  };
  await holding(globalThis, { foundry: { utils: { mergeObject: merge }, data: { operators: { ForcedReplacement: { create: (value) => ({ replaced: value }) } } } } }, fn);
};
const FIGHTER_TRAINING = { weapons: "all", armour: "heavy", styles: "dual,twohanded,weaponshield" };

await atest("re-applying the class a character holds writes no training at all", async () => {
  // A write here, even an identical one, sends every loadout reader a change
  // to react to; see docs/classes/DECISIONS.md, "a re-apply replaces the
  // training in place".
  await withTrainingStubs(async () => {
    const fighter = trainingClass("Item.fighter", "Fighter", FIGHTER_TRAINING, { minted: true });
    const actor = syncedActor([heldCopy("eff1", fighter)]);
    await syncClassTraining(actor, fighter);
    assert.deepEqual(actor.log, []);
  });
});

await atest("a class change rewrites the held training in place, its own flags whole, and removes a surplus last", async () => {
  await withTrainingStubs(async () => {
    const fighter = trainingClass("Item.fighter", "Fighter", FIGHTER_TRAINING, { minted: true });
    const thief = trainingClass("Item.thief", "Thief", { weapons: "melee:small", armour: "light", styles: "" });
    const manual = { _id: "eff2", name: "Training", changes: trainingChanges({ styles: "single" }), flags: { "acks-extras": { fromClass: "manual" } } };
    const actor = syncedActor([heldCopy("eff1", fighter), manual]);
    await syncClassTraining(actor, thief);
    assert.deepEqual(actor.log.map(([kind]) => kind), ["update", "remove"], "nothing is removed before its replacement lands");
    assert.deepEqual(actor.log[1][1], ["eff2"]);
    const [kind, [update]] = actor.log[0];
    assert.equal(kind, "update");
    assert.equal(update._id, "eff1");
    assert.equal(update.name, "Thief Combat Training");
    assert.deepEqual(update.changes, trainingChanges({ weapons: "melee:small", armour: "light" }));
    // The fighter's `minted` stamp is not the thief's, so it comes off with the replacement.
    assert.deepEqual(update["flags.acks-extras"], { replaced: { fromClass: "Item.thief" } });
    assert.ok(!("start" in update) && !("_stats" in update), "core's own stamps are left alone");
  });
});

test("training sync pairs by name before position and writes only what an update would change", () => {
  const fighter = trainingClass("Item.fighter", "Fighter", FIGHTER_TRAINING).effects[0].toObject();
  const keep = { ...fighter, _id: "keep", start: { time: 7 }, flags: { ...fighter.flags, other: { x: 1 } } };
  const old = { _id: "old", name: "Retired Training", changes: trainingChanges({ armour: "light" }), flags: {} };
  const path = { name: "Path Training", changes: trainingChanges({ weapons: "bow" }), flags: { "acks-extras": { fromClass: "x" } } };
  // The held copy listed second still answers to its own name; the stranger takes the leftover.
  const plan = planTrainingSync([old, keep], [path, { ...fighter, _id: undefined }]);
  assert.deepEqual(plan.update.map((u) => u._id), ["old"]);
  assert.deepEqual(plan.create, []);
  assert.deepEqual(plan.remove, []);
  const fewer = planTrainingSync([keep, old], [fighter]);
  assert.deepEqual([fewer.update, fewer.create, fewer.remove], [[], [], ["old"]]);
  const more = planTrainingSync([keep], [fighter, path]);
  assert.deepEqual([more.update, more.create.map((d) => d.name), more.remove], [[], ["Path Training"], []]);
});

// The data model touches Foundry only when its schema is built, so a stub of
// the base class and the utils `normalize` reads is enough to import it.
globalThis.foundry ??= {};
foundry.abstract ??= { TypeDataModel: class {} };
foundry.data ??= { fields: {} };
foundry.data.operators ??= { ForcedDeletion: class ForcedDeletion {} };
foundry.utils = {
  ...foundry.utils,
  deepClone: (o) => structuredClone(o),
  getProperty: (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o),
  setProperty: (o, p, v) => { const ks = p.split("."); const last = ks.pop(); const t = ks.reduce((a, k) => (a[k] ??= {}), o); t[last] = v; return true; },
};
const { default: ClassData } = await import("../scripts/classes/class-data.mjs");

test("a path option's CSV training normalizes on submit and flows into the path effect", () => {
  const system = ClassData.normalize({
    paths: [{ key: "origin", label: "Origin", options: [{ key: "hills", label: "Hills", training: { weapons: "dagger, sling", armour: "", styles: "" } }, { key: "plains", label: "Plains", training: { weapons: "", armour: "leather", styles: "" } }] }],
  });
  assert.deepEqual(system.paths[0].options[0].training, { weapons: ["dagger", "sling"], armour: "", styles: [] });
  assert.deepEqual(system.paths[0].options[1].training, { weapons: [], armour: "leather", styles: [] });
  const changes = pathTrainingChanges(system, { origin: "hills" });
  assert.deepEqual(changes, [{ key: TRAINING_KEYS.weapons, type: "add", value: "dagger,sling", priority: 20 }]);
});

/* ------------- casting pools: the spent count stays within the maximum ------------- */

const { adjustPool } = await import("../scripts/classes/casting.mjs");

/** An actor bound to a class with one vancian tradition (`arc`, 2 first-level slots) and one points tradition (`pts`, a pool of 3), holding `spent` and logging its writes. */
const poolActor = (spent) => {
  const doc = {
    documentName: "Item",
    uuid: "Item.pool1",
    type: CLASS_TYPE,
    system: {
      casting: [
        { key: "arc", label: "Arc", kind: "vancian", slots: [{ atLevel: 1, s1: 2 }], pool: [] },
        { key: "pts", label: "Pts", kind: "points", slots: [], pool: [{ atLevel: 1, value: 3 }] },
        { key: "cap", label: "Cap", kind: "gnosis", slots: [], pool: [] },
      ],
      ladders: [],
    },
  };
  globalThis.fromUuidSync = (uuid) => (uuid === "Item.pool1" ? doc : null);
  const writes = [];
  const flags = { uuid: "Item.pool1", ...(spent ? { pools: spent } : {}) };
  return {
    writes,
    getFlag: (m, k) => (m === "acks-extras" && k === "classes" ? flags : undefined),
    system: { details: { level: 1, class: "" } },
    update: async (data) => {
      writes.push(data);
      flags.pools = data["flags.acks-extras.classes.pools"];
    },
  };
};
const POOLS_PATH = "flags.acks-extras.classes.pools";

await atest("adjustPool spends up to the slot maximum and no further, and writes nothing at the ceiling", async () => {
  await holding(globalThis, { fromUuidSync: globalThis.fromUuidSync }, async () => {
    const full = poolActor({ arc: { s1: 2 } });
    await adjustPool(full, "arc", "s1", 1);
    assert.deepEqual(full.writes, [], "a spend past the maximum changes nothing, so it writes nothing");
    assert.equal(poolState(full)[0].slots[0].used, 2);
    const one = poolActor({ arc: { s1: 1 } });
    await adjustPool(one, "arc", "s1", 1);
    assert.equal(one.writes[0][POOLS_PATH].arc.s1, 2);
  });
});

await atest("adjustPool refunds from the maximum when an older write stored a count above it", async () => {
  await holding(globalThis, { fromUuidSync: globalThis.fromUuidSync }, async () => {
    const over = poolActor({ arc: { s1: 3 } });
    await adjustPool(over, "arc", "s1", -1);
    assert.equal(over.writes[0][POOLS_PATH].arc.s1, 1, "the refund counts from the figure shown (2), not the stored 3");
    assert.equal(poolState(over)[0].slots[0].used, 1);
    const stuck = poolActor({ arc: { s1: 3 } });
    await adjustPool(stuck, "arc", "s1", 1);
    assert.equal(stuck.writes[0][POOLS_PATH].arc.s1, 2, "a spend repairs the stored count to the maximum");
    const empty = poolActor({ arc: { s1: 0 } });
    await adjustPool(empty, "arc", "s1", -1);
    assert.deepEqual(empty.writes, [], "a refund at zero writes nothing");
  });
});

await atest("adjustPool clamps a points pool at its maximum the same way", async () => {
  await holding(globalThis, { fromUuidSync: globalThis.fromUuidSync }, async () => {
    const full = poolActor({ pts: { points: 3 } });
    await adjustPool(full, "pts", "points", 2);
    assert.deepEqual(full.writes, []);
    const over = poolActor({ pts: { points: 5 } });
    await adjustPool(over, "pts", "points", -1);
    assert.equal(over.writes[0][POOLS_PATH].pts.points, 2);
    const near = poolActor({ pts: { points: 2 } });
    await adjustPool(near, "pts", "points", 4);
    assert.equal(near.writes[0][POOLS_PATH].pts.points, 3, "a bigger spend still stops at the maximum");
  });
});

await atest("adjustPool keeps the floor-only behaviour where no maximum is known", async () => {
  await holding(globalThis, { fromUuidSync: globalThis.fromUuidSync }, async () => {
    const ladder = poolActor({ cap: { s1: 4 } });
    await adjustPool(ladder, "cap", "s1", 1);
    assert.equal(ladder.writes[0][POOLS_PATH].cap.s1, 5, "a capacity-only tradition has no ceiling");
    const unknown = poolActor({ arc: { s1: 1 } });
    await adjustPool(unknown, "arc", "s9", 3);
    assert.equal(unknown.writes[0][POOLS_PATH].arc.s9, 3, "an unknown slot has no ceiling");
    await adjustPool(unknown, "arc", "s9", -9);
    assert.equal(unknown.writes[1][POOLS_PATH].arc.s9, 0, "the floor is zero");
    const unbound = { getFlag: () => undefined, system: { details: { level: 1, class: "" } }, update: async () => { throw new Error("no write expected"); } };
    await adjustPool(unbound, "arc", "s1", -1);
  });
});

/* ------------- level-up safety: the one-level cap, level down ------------- */

const { xpCeiling, capXpGain, guardLevelWrite, uncappedXp, levelUpHitPoints } = await import("../scripts/classes/levelup.mjs");
const { awardKeyLevel, heldCount } = await import("../scripts/classes/grants.mjs");

/** An invented experience schedule: `nextXp(n)` is what reaching n + 1 takes. */
const SCHEDULE = { maximumLevel: 5, nextXp: (n) => ({ 1: 100, 2: 200, 3: 400, 4: 800 })[n] ?? null };

test("an award stops one point short of the level after next", () => {
  assert.equal(xpCeiling(SCHEDULE, 1), 199);
  assert.equal(xpCeiling(SCHEDULE, 3), 799);
  // Near the top no second level is left to skip.
  assert.equal(xpCeiling(SCHEDULE, 4), null);
  assert.deepEqual(capXpGain(0, 1000, 199), { value: 199, lost: 801 });
  assert.deepEqual(capXpGain(0, 150, 199), { value: 150, lost: 0 });
  // A gain on experience already past the ceiling adds nothing and takes nothing.
  assert.deepEqual(capXpGain(300, 400, 199), { value: 300, lost: 100 });
  // Lowering is never capped.
  assert.deepEqual(capXpGain(300, 250, 199), { value: 250, lost: 0 });
  assert.deepEqual(capXpGain(0, 1000, null), { value: 1000, lost: 0 });
});

await atest("a class with no level cap has none: nothing clamps a level and no figure stands in", async () => {
  // The cap is an integer from 1 up, and anything else is no cap.
  for (const bad of [null, undefined, 0, -1, 2.5, "7", NaN]) assert.equal(levelCap({ maximumLevel: bad }), null, `${bad} is no cap`);
  assert.equal(levelCap(undefined), null);
  assert.equal(levelCap({ maximumLevel: 20 }), 20);
  assert.equal(clampLevel({ maximumLevel: null }, 99), 99, "unbounded above without a cap");
  assert.equal(clampLevel({ maximumLevel: 20 }, 99), 20);
  assert.deepEqual([0, undefined, -4].map((n) => clampLevel({ maximumLevel: null }, n)), [1, 1, 1], "never below first");
  assert.deepEqual([atLevelCap({ maximumLevel: null }, 99), atLevelCap({ maximumLevel: 20 }, 19), atLevelCap({ maximumLevel: 20 }, 20)], [false, false, true]);
  // The class apply holds a level to the cap where there is one, and writes the level asked where there is none.
  const capped = dmgClass("damageBonus");
  const open = { ...capped, system: { ...capped.system, maximumLevel: null } };
  assert.equal(classUpdateData({}, capped, 99).update["system.details.level"], 20);
  assert.equal(classUpdateData({}, open, 99).update["system.details.level"], 99);
  // The next threshold stops at a cap, and without one it reads the next row or says none.
  const rows = [{ level: 1, xp: 0 }, { level: 2, xp: 100 }, { level: 3, xp: 300 }];
  const withCap = (maximumLevel) => ({ maximumLevel, levelRow: (n) => rows.find((r) => r.level === n) ?? null });
  assert.deepEqual([1, 2, 3].map((n) => ClassData.prototype.nextXp.call(withCap(2), n)), [100, null, null]);
  assert.deepEqual([1, 2, 3].map((n) => ClassData.prototype.nextXp.call(withCap(null), n)), [100, 300, null], "no cap answers from the rows, never 0");
});

test("no source stands a level cap in for a class that sets none", () => {
  for (const file of ["classes/apply.mjs", "classes/levelup.mjs", "classes/hitpoints.mjs", "classes/assign-app.mjs", "character-sheet/tabs/class.mjs", "classes/builder-logic.mjs"]) {
    const src = readFileSync(new URL(`../scripts/${file}`, import.meta.url), "utf8").replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(src, /(maximumLevel|maxLevel|cap)\s*(\|\||\?\?)\s*\d/, `${file} falls back to a cap`);
    assert.doesNotMatch(src, /(?:let|const)\s+(?:maxLevel|cap)\s*=\s*\d/, `${file} starts a cap at a figure`);
  }
});

test("an award key names the level it was minted for", () => {
  assert.equal(awardKeyLevel("10:3"), 3);
  assert.equal(awardKeyLevel("0:1"), 1);
  assert.equal(awardKeyLevel("legacy"), null);
});

/** A ladder printing one ability at two rungs — a second copy owed at 3rd. */
const RANKED = {
  system: {
    awards: [
      { atLevel: 1, kind: "fixed", ref: "def.power.knack", name: "Knack" },
      { atLevel: 3, kind: "fixed", ref: "def.power.knack", name: "Knack" },
      { atLevel: 3, kind: "fixed", ref: "def.power.other", name: "Other" },
    ],
  },
};

test("a ref printed at a second rung owes a second copy, and only that", () => {
  const one = { items: [stamped("def.power.knack")] };
  const two = { items: [stamped("def.power.knack"), stamped("def.power.knack")] };
  assert.equal(heldCount(two, "def.power.knack"), 2);
  assert.deepEqual(
    awardsAt(one, RANKED, 3).fixed.map((a) => [a.ref, a.copies]),
    [["def.power.knack", 2], ["def.power.other", 1]],
  );
  assert.deepEqual(awardsAt(two, RANKED, 3).fixed.map((a) => a.ref), ["def.power.other"]);
  // The whole ladder at 3rd owes both copies to a character holding none.
  assert.deepEqual(
    awardsThrough({ items: [] }, RANKED, 3).fixed.map((a) => [a.ref, a.copies]),
    [["def.power.knack", 1], ["def.power.knack", 2], ["def.power.other", 1]],
  );
  assert.deepEqual(awardsThrough(one, RANKED, 1).fixed, []);
});

test("a rung that adds a rank is owed over a rank picked elsewhere, once", () => {
  const cls = { system: { awards: [{ atLevel: 3, kind: "fixed", ref: "def.prof.knack", adds: true }] } };
  const picked = { items: [stamped("def.prof.knack")] };
  const [rung] = awardsAt(picked, cls, 3).fixed;
  assert.equal(rung.key, "0:3");
  assert.deepEqual(awardsThrough(picked, cls, 3, [rung.key]).fixed, []);
});

/* The guard reads the bound class through the registry, so the world lookup
 * answers one invented class here, and the toast and its wording are caught. */
const GUARD_CLASS = {
  type: CLASS_TYPE,
  documentName: "Item",
  name: "Probe",
  system: {
    ...SCHEDULE,
    key: "probe",
    levelRow: (n) => ({ title: `Rank ${n}`, hd: `${n}d6`, xp: ({ 1: 0, 2: 100, 3: 200, 4: 400, 5: 800 })[n] }),
    saves: [
      { minLevel: 1, maxLevel: 2, paralysis: 15, death: 14, blast: 16, implements: 15, spells: 17 },
      { minLevel: 3, maxLevel: 5, paralysis: 13, death: 12, blast: 14, implements: 13, spells: 15 },
    ],
    attack: [{ minLevel: 1, maxLevel: 2, throw: 10 }, { minLevel: 3, maxLevel: 5, throw: 9 }],
    cleaves: null,
    casting: [],
    ladders: [],
  },
};
const toasts = [];
const guarded = (/** @type {() => unknown} */ fn) => {
  toasts.length = 0;
  holding(globalThis, { fromUuidSync: (uuid) => (uuid === "Item.probeClass" ? GUARD_CLASS : null), ui: { notifications: { info: (m) => toasts.push(m) } } }, () => holding(globalThis.game, { i18n: { format: (key, data) => `${key} ${JSON.stringify(data)}` } }, fn));
};
const boundAt = (level, xp, flag = {}, hp = { max: 14, value: 10 }) => ({
  type: "character",
  name: "Probe",
  system: { details: { level, xp: { value: xp } }, hp },
  getFlag: (scope, key) => (scope === "acks-extras" && key === "classes" ? { uuid: "Item.probeClass", ...flag } : undefined),
});
const flagOf = (changes) => changes.flags?.["acks-extras"]?.classes ?? {};

test("a write raising experience past the ceiling is cut back, whatever surface made it", () => {
  guarded(() => {
    const typed = { system: { details: { xp: { value: 1000 } } } };
    guardLevelWrite(boundAt(1, 0), typed, {});
    assert.equal(typed.system.details.xp.value, 199);
    assert.equal(toasts.length, 1);
    // A form submits the unchanged level beside the new experience; it sets nothing.
    const submitted = { system: { details: { level: 1, xp: { value: 1000 } } } };
    guardLevelWrite(boundAt(1, 0), submitted, {});
    assert.equal(submitted.system.details.xp.value, 199);
  });
});

test("a write that sets the level, or opts out, keeps its experience", () => {
  guarded(() => {
    const picker = { system: { details: { level: 3, xp: { value: 400 } } } };
    guardLevelWrite(boundAt(1, 0), picker, {});
    assert.equal(picker.system.details.xp.value, 400);
    const successor = { system: { details: { xp: { value: 5000 } } } };
    guardLevelWrite(boundAt(1, 0), successor, uncappedXp());
    assert.equal(successor.system.details.xp.value, 5000);
    // An actor bound to nothing has no schedule to cap against.
    const unbound = { system: { details: { xp: { value: 5000 } } } };
    guardLevelWrite({ ...boundAt(1, 0), getFlag: () => undefined }, unbound, {});
    assert.equal(unbound.system.details.xp.value, 5000);
    // The raised level alone says what it leaves undone; no experience was cut back.
    assert.equal(toasts.length, 1);
    assert.ok(String(toasts[0]).startsWith("ACKS-CLASSES.levelup.typed "));
  });
});

test("lowering a level reopens the rungs above it and puts back the maximum a climb recorded", () => {
  guarded(() => {
    const flag = {
      awardsTaken: ["1:1", "3:3", "5:4", "legacy"],
      notifiedLevel: 3,
      hpAt: [{ level: 1, max: 6 }, { level: 2, max: 9 }, { level: 3, max: 12 }, { level: 4, max: 14 }],
    };
    const typed = { system: { details: { level: 2 } } };
    guardLevelWrite(boundAt(4, 900, flag), typed, {});
    assert.deepEqual(flagOf(typed).awardsTaken, ["1:1", "legacy"]);
    assert.equal(flagOf(typed).notifiedLevel, null);
    assert.equal(typed.system.hp.max, 9);
    assert.equal(typed.system.hp.value, 9, "current hit points are capped beneath the restored maximum");
    assert.deepEqual(flagOf(typed).hpAt, [{ level: 1, max: 6 }, { level: 2, max: 9 }]);
    // Experience past the lowered level's band drops to one short of the next.
    assert.equal(typed.system.details.xp.value, 199);
    // A sheet submits every field: the maximum it already holds rides along
    // unchanged and must not read as a rebuilt one.
    const submitted = { system: { details: { level: 2, xp: { value: 900 } }, hp: { max: 14, value: 10 } } };
    guardLevelWrite(boundAt(4, 900, flag), submitted, {});
    assert.equal(submitted.system.hp.max, 9);
    assert.deepEqual(flagOf(submitted).hpAt, [{ level: 1, max: 6 }, { level: 2, max: 9 }]);
  });
});

test("a level set with a rebuilt maximum keeps that maximum and starts the record over", () => {
  guarded(() => {
    const flag = { awardsTaken: ["1:1", "3:3"], hpAt: [{ level: 2, max: 9 }, { level: 3, max: 12 }] };
    const picker = {
      system: { details: { level: 2, xp: { value: 199 } }, hp: { max: 7, value: 7 } },
      flags: { "acks-extras": { classes: { appliedLevel: 2, awardsTaken: ["1:1", "3:3", "2:2"] } } },
    };
    guardLevelWrite(boundAt(3, 400, flag), picker, {});
    assert.equal(picker.system.hp.max, 7);
    assert.deepEqual(flagOf(picker).awardsTaken, ["1:1", "2:2"]);
    assert.deepEqual(flagOf(picker).hpAt, [{ level: 2, max: 7 }]);
    const raised = { system: { details: { level: 5 }, hp: { max: 30, value: 30 } } };
    guardLevelWrite(boundAt(3, 400, flag), raised, {});
    assert.deepEqual(flagOf(raised).hpAt, [{ level: 5, max: 30 }]);
    assert.equal(toasts.length, 0, "a write bringing its own maximum leaves nothing to say");
    assert.equal(flagOf(raised).awardsTaken, undefined, "raising a level reopens nothing");
  });
});

test("a lowered level with no record leaves hit points alone", () => {
  guarded(() => {
    const typed = { system: { details: { level: 2 } } };
    guardLevelWrite(boundAt(4, 900, {}), typed, {});
    assert.equal(typed.system.hp.max, undefined);
    assert.equal(typed.system.hp.value, undefined);
  });
});

test("a level typed by hand carries its class row, up or down", () => {
  guarded(() => {
    const raised = { system: { details: { level: 3 } } };
    guardLevelWrite(boundAt(1, 0), raised, {});
    assert.equal(raised.system.details.level, 3);
    assert.equal(raised.system.details.class, undefined, "the class name stays as written");
    assert.equal(raised.system.details.title, "Rank 3");
    assert.equal(raised.system.details.xp.next, 400);
    assert.equal(raised.system.hp.hd, "3d6");
    assert.equal(raised.system.saves.death.value, 12);
    assert.equal(raised.system.attack.throw, 9);
    assert.equal(flagOf(raised).appliedLevel, 3);
    assert.equal(flagOf(raised).applied.system.saves.death.value, 12, "the next apply reads the row as its own");
    assert.equal(raised.system.hp.max, undefined, "a typed raise rolls nothing");
    const lowered = { system: { details: { level: 2 } } };
    guardLevelWrite(boundAt(4, 900), lowered, {});
    assert.equal(lowered.system.details.title, "Rank 2");
    assert.equal(lowered.system.attack.throw, 10);
    assert.equal(flagOf(lowered).appliedLevel, 2);
  });
});

test("a level set by hand carries experience into its band, and a written figure wins", () => {
  guarded(() => {
    const raised = { system: { details: { level: 3 } } };
    guardLevelWrite(boundAt(1, 0), raised, {});
    assert.equal(raised.system.details.xp.value, 200, "a raise lifts experience to the new level's floor");
    const inBand = { system: { details: { level: 3 } } };
    guardLevelWrite(boundAt(1, 250), inBand, {});
    assert.equal(inBand.system.details.xp?.value, undefined, "experience already in the band stays");
    const written = { system: { details: { level: 3, xp: { value: 50 } } } };
    guardLevelWrite(boundAt(1, 0), written, {});
    assert.equal(written.system.details.xp.value, 50, "a figure the write carries is the writer's");
    const npc = { system: { details: { level: 4 } } };
    guardLevelWrite({ ...boundAt(1, 0), hasPlayerOwner: false }, npc, {});
    assert.equal(npc.system.details.xp.value, 400, "an NPC's experience follows its level too");
  });
});

test("experience is capped only for those who earn it", () => {
  guarded(() => {
    const npc = { system: { details: { xp: { value: 5000 } } } };
    guardLevelWrite({ ...boundAt(1, 0), hasPlayerOwner: false }, npc, {});
    assert.equal(npc.system.details.xp.value, 5000, "a character nobody owns or hired is not capped");
    const zero = { system: { details: { xp: { value: 5000 } } } };
    guardLevelWrite(boundAt(0, 0), zero, {});
    assert.equal(zero.system.details.xp.value, 5000, "a 0th-level character has no class schedule to cap against");
    assert.equal(toasts.length, 0);
  });
});

test("a value the write sets itself outranks the row, and a submitted one gives way", () => {
  guarded(() => {
    const actor = boundAt(1, 0);
    actor.system.saves = { death: { value: 14 }, paralysis: { value: 15 } };
    const form = { system: { details: { level: 3 }, saves: { death: { value: 14 }, paralysis: { value: 11 } } } };
    guardLevelWrite(actor, form, {});
    assert.equal(form.system.saves.death.value, 12);
    assert.equal(form.system.saves.paralysis.value, 11);
    assert.equal(flagOf(form).applied.system.saves.paralysis, undefined);
    // An apply writes its own row and records appliedLevel; the guard adds none.
    const apply = { system: { details: { level: 3 } }, flags: { "acks-extras": { classes: { appliedLevel: 3 } } } };
    guardLevelWrite(boundAt(1, 0), apply, {});
    assert.equal(apply.system.details.title, undefined);
  });
});

test("a typed level carries the damage bonus only under the character's standing election", () => {
  holding(GUARD_CLASS.system, { ladders: [{ key: "electedDamageBonus", values: [{ atLevel: 1, value: 1 }, { atLevel: 3, value: 2 }] }] }, () => {
    guarded(() => {
      const elected = { system: { details: { level: 3 } } };
      guardLevelWrite(boundAt(1, 0, { damageBonus: { class: "probe", applies: "melee" } }), elected, {});
      assert.equal(elected.system.damage.mod.melee, 2);
      assert.equal(elected.system.damage.mod.missile, undefined);
      // An election made for another class is not this one's.
      const other = { system: { details: { level: 3 } } };
      guardLevelWrite(boundAt(1, 0, { damageBonus: { class: "elsewhere", applies: "melee" } }), other, {});
      assert.equal(other.system.damage, undefined);
    });
  });
});

// A grant reads its definition through the awaited reader, which resolves a uuid ref with `fromUuid`.
globalThis.fromUuid = (uuid) => Promise.resolve(globalThis.fromUuidSync?.(uuid) ?? null);

await atest("a rung's pick is granted as the type of the list it was picked from", async () => {
  const { rungProficiencyType, grantAbility } = await import("../scripts/classes/grants.mjs");
  assert.equal(rungProficiencyType({ from: "classInventory" }), "class");
  assert.equal(rungProficiencyType({ from: "generalList" }), "general");
  assert.equal(rungProficiencyType({ from: "spellList" }), null);
  assert.equal(rungProficiencyType(undefined), null);
  // A definition the importer typed general because it is on both lists.
  const source = {
    documentName: "Item",
    uuid: "Item.bothLists",
    name: "Both Lists",
    type: "ability",
    toObject: () => ({ _id: "src", name: "Both Lists", type: "ability", system: { proficiencytype: "general" }, flags: {} }),
  };
  await holding(globalThis, { fromUuidSync: (uuid) => (uuid === "Item.bothLists" ? source : null) }, async () => {
    const grantTo = async (options) => {
      const made = [];
      const actor = { items: [], createEmbeddedDocuments: async (_type, data) => made.push(...data) };
      await grantAbility(actor, "uuid:Item.bothLists", [], options);
      return made[0];
    };
    assert.equal((await grantTo({ proficiencyType: "class" })).system.proficiencytype, "class");
    assert.equal((await grantTo({})).system.proficiencytype, "general", "no rung type keeps the definition's");
    // A count of two met before a count of one lands both copies in the one call.
    const made = [];
    const grants = [];
    const actor = { items: [], createEmbeddedDocuments: async (_type, data) => made.push(...data) };
    await grantAbility(actor, "uuid:Item.bothLists", grants, { upTo: 2 });
    assert.equal(made.length, 2);
    assert.equal(grants.length, 2);
  });
});

await atest("a caster who studies one list and prays for another is given each spell for its own list", async () => {
  const { grantAbility, learnedBy, ownsPick } = await import("../scripts/classes/grants.mjs");
  const { owedRepertoire, grantRepertoire } = await import("../scripts/classes/order-repertoire.mjs");
  /** @typedef {{uuid: string, name: string, documentName: string, type: string, system: object, flags: object, toObject: () => object}} DualSpell */
  /** @typedef {{name: string, flags: {"acks-extras": {heldFor: string[]}}, id: string, update: (patch: Record<string, string[]>) => Promise<void>}} DualItem */
  /** @typedef {{items: DualItem[], createEmbeddedDocuments: (type: string, data: DualItem[]) => Promise<void>, updateEmbeddedDocuments: (type: string, rows: (Record<string, string[]> & {_id: string})[]) => Promise<void>}} Holder */
  /** @type {(id: string, ...sources: string[]) => DualSpell} */
  const dualSpell = (id, ...sources) => ({
    documentName: "Item", uuid: `Item.${id}`, name: id, type: "spell", system: { lvl: 1, class: "" }, flags: { "acks-extras": { spell: { lists: sources.map((source) => ({ source, level: 1 })) } } },
    toObject() { return structuredClone({ _id: id, name: id, type: "spell", system: this.system, flags: this.flags }); },
  });
  /** @type {Record<string, object>} */
  const world = {};
  for (const s of [dualSpell("Ash Veil", "arcane"), dualSpell("Cold Lamp", "arcane", "divine"), dualSpell("Ember Psalm", "divine")]) world[s.uuid] = s;
  const slots = [{ atLevel: 1, s1: 1 }];
  const casting = [
    { key: "arcane", label: "Arcane", repertoire: "arcaneInt", spellList: [], slots },
    { key: "divine", label: "Divine", repertoire: "order", spellList: ["uuid:Item.Cold Lamp", "uuid:Item.Ember Psalm"], slots },
  ];
  const cls = { system: { casting } };
  /** @type {(item: DualItem) => string[]} */
  const heldFor = (item) => item.flags["acks-extras"].heldFor;
  /** @type {(item: DualItem, patch: Record<string, string[]>) => Promise<void>} */
  const change = (item, patch) => {
    for (const [path, value] of Object.entries(patch)) foundry.utils.setProperty(item, path, value);
    return Promise.resolve();
  };
  /** @type {() => Holder} */
  const holder = () => {
    /** @type {DualItem[]} */
    const items = [];
    return {
      items,
      createEmbeddedDocuments: (_type, data) => {
        for (const d of data) {
          const item = { ...d, id: `held${items.length}`, update: (/** @type {Record<string, string[]>} */ patch) => change(item, patch) };
          items.push(item);
        }
        return Promise.resolve();
      },
      updateEmbeddedDocuments: async (_type, rows) => {
        for (const r of rows) await change(items.find((i) => i.id === r._id), r);
      },
    };
  };
  await holding(globalThis, { fromUuidSync: (uuid) => world[uuid] ?? null }, async () => {
    /** @type {(choice: {from: string, list?: string}) => string[]} */
    const offered = (choice) => choosableSpells(cls, { level: 1, spells: Object.values(world), casting: learnedBy(cls, choice).keys.map((key) => casting.find((list) => list.key === key)) }).map((s) => String(s.name));
    assert.deepEqual(offered({ from: "spellList" }), ["Ash Veil", "Cold Lamp"], "a free pick never offers the prayed list");
    assert.deepEqual(offered({ from: "spellList", list: "divine" }), ["Cold Lamp", "Ember Psalm"], "a pick that names a list keeps to it");

    const prays = holder();
    await grantRepertoire(prays, await owedRepertoire(prays, cls, 1));
    assert.deepEqual(prays.items.map((i) => [i.name, heldFor(i)]), [["Cold Lamp", ["divine"]], ["Ember Psalm", ["divine"]]]);
    const learned = learnedBy(cls, { from: "spellList" });
    assert.equal(ownsPick(prays, "uuid:Item.Cold Lamp", learned), false, "a prayed spell can still be studied");
    await grantAbility(prays, "uuid:Item.Cold Lamp", [], { learned });
    assert.deepEqual([prays.items.length, heldFor(prays.items[0])], [2, ["divine", "arcane"]], "studied, it is one item held for both");
    assert.equal(ownsPick(prays, "uuid:Item.Cold Lamp", learned), true);

    const studies = holder();
    await grantAbility(studies, "uuid:Item.Cold Lamp", [], { learned });
    await grantRepertoire(studies, await owedRepertoire(studies, cls, 1));
    assert.deepEqual(studies.items.map((i) => [i.name, heldFor(i)]), [["Cold Lamp", ["arcane", "divine"]], ["Ember Psalm", ["divine"]]]);
    assert.equal((await owedRepertoire(studies, cls, 1)).spells.length, 0, "nothing is owed twice");
    assert.equal(learnedBy({ system: { casting: [casting[1]] } }, null), null, "a class with one list marks nothing");

    const { keepSpell, replaceable } = await import("../scripts/magic/research-books.mjs");
    world["Item.dual"] = { documentName: "Item", type: "acks-extras.class", uuid: "Item.dual", name: "Dual", ...cls };
    const researcher = Object.assign(holder(), { uuid: "Actor.dual", name: "Dual", documentName: "Actor", system: { details: { level: 1 } }, getFlag: (_scope, key) => (key === "classes" ? { uuid: "Item.dual" } : undefined) });
    world["Actor.dual"] = researcher;
    const project = (id) => ({ kind: "practice", researcher: "Actor.dual", level: 1, subject: { uuid: `Item.${id}` } });
    await grantRepertoire(researcher, await owedRepertoire(researcher, cls, 1));
    assert.deepEqual(replaceable(project("Ash Veil")).map((s) => s.name), [], "a prayed spell is never pushed out by a studied one");
    await keepSpell(project("Cold Lamp"), world["Item.Cold Lamp"]);
    assert.deepEqual(heldFor(researcher.items[0]).toSorted((a, b) => a.localeCompare(b)), ["arcane", "divine"], "researched, a prayed spell is studied as well");
    assert.deepEqual(replaceable(project("Ash Veil")).map((s) => s.name), ["Cold Lamp"]);
    const { formMarks } = await import("../scripts/magic/spell-forms.mjs");
    const lamp = Object.assign(researcher.items[0], { parent: researcher });
    await change(lamp, { "flags.acks-extras.bookOnly": ["arcane"] });
    lamp.flags["acks-extras"].spell = { ...lamp.flags["acks-extras"].spell, reversible: true };
    assert.equal((await keepSpell(project("Cold Lamp"), world["Item.Cold Lamp"])).both, false, "taken from the book alone, it is learned in one form");
    const again = await keepSpell(project("Cold Lamp"), world["Item.Cold Lamp"]);
    assert.deepEqual([formMarks(lamp), again.both, again.learned], [{ arcane: "both" }, true, true], "practised again, its other form is learned");
    const third = await keepSpell(project("Cold Lamp"), world["Item.Cold Lamp"]);
    assert.deepEqual([third.both, third.learned], [false, false], "and there is no third");
  });
});

await atest("a bonus past the assumed one owes a spell a point on each list studied from 1st level", async () => {
  const idle = () => undefined;
  globalThis.Hooks ??= { on: idle, once: idle, off: idle, call: idle, callAll: idle };
  /** @type {(key: string) => string} */
  const same = (key) => key;
  globalThis.game = { ...globalThis.game, i18n: { localize: same, format: same, ...globalThis.game?.i18n } };
  const { bonusSpellOffers } = await import("../scripts/classes/chargen.mjs");
  /** @type {(key: string, repertoire: string, s1?: number) => object} */
  const list = (key, repertoire, s1 = 1) => ({ key, label: key, repertoire, slots: [{ atLevel: 1, s1 }] });
  const both = { system: { casting: [list("arcane", "arcaneInt"), list("divine", "studious"), list("late", "studious", 0), list("prayed", "order")] } };
  assert.deepEqual(bonusSpellOffers(both, 2).map((o) => o.choice.key), ["bonus:arcane:1", "bonus:arcane:2", "bonus:divine:1", "bonus:divine:2"]);
  assert.deepEqual(bonusSpellOffers(both, 0), []);
});

/* A character from a page holds its class's fixed awards (`grantFixedAwards`). */
await atest("fixed awards through the held level are granted at the copies owed, and nothing else is written", async () => {
  const world = {
    "Item.ward": { name: "Lantern Ward", type: "ability" },
    "Item.tongue": { name: "Ember Tongue", type: "ability" },
    "Item.later": { name: "Distant Light", type: "ability" },
    "Item.parked": { name: "Parked Light", type: "ability" },
  };
  const docs = Object.fromEntries(Object.entries(world).map(([uuid, d]) => [uuid, {
    documentName: "Item", uuid, ...d,
    toObject: () => ({ _id: "src", name: d.name, type: d.type, system: {}, flags: {} }),
  }]));
  const lampwright = { system: { awards: [
    { atLevel: 1, kind: "fixed", ref: "uuid:Item.ward", name: "Lantern Ward" },
    { atLevel: 1, kind: "choice", choice: { label: "Class proficiency", from: "classInventory", filter: "any", count: 1 } },
    { atLevel: 2, kind: "fixed", ref: "uuid:Item.tongue", name: "Ember Tongue" },
    { atLevel: 3, kind: "fixed", ref: "uuid:Item.ward", name: "Lantern Ward" },
    { atLevel: 6, kind: "fixed", ref: "uuid:Item.later", name: "Distant Light" },
    { atLevel: 0, kind: "fixed", ref: "uuid:Item.parked", name: "Parked Light" },
    { atLevel: 2, kind: "fixed", ref: "uuid:Item.absent", name: "Gone" },
  ] } };
  await holding(globalThis, { fromUuidSync: (uuid) => docs[uuid] ?? null }, async () => {
    const mine = (items) => {
      const made = [];
      let updated = 0;
      const actor = {
        items,
        update: async () => void updated++,
        setFlag: async () => void updated++,
        createEmbeddedDocuments: async (_type, data) => {
          made.push(...data);
          items.push(...data.map((d) => ({ ...d, type: d.type })));
        },
      };
      return { actor, made, updates: () => updated };
    };
    const held = mine([]);
    const grants = await grantFixedAwards(held.actor, lampwright, 3);
    assert.deepEqual(held.made.map((d) => d.name), ["Lantern Ward", "Ember Tongue", "Lantern Ward"], "rungs through the level, a second copy where a second rung prints it");
    assert.ok(held.made.every((d) => d.flags["acks-extras"].grantedFrom), "each copy is stamped with where it came from");
    assert.ok(held.made.every((d) => !/Distant|Parked/.test(d.name)), "a higher rung and a level-0 rung are skipped");
    assert.deepEqual(grants.filter((g) => g.missing).map((g) => g.name), ["uuid:Item.absent"], "a ref the world lacks is named, not dropped");
    assert.equal(held.updates(), 0, "no actor update, no award record");
    const again = await grantFixedAwards(held.actor, lampwright, 3);
    assert.equal(held.made.length, 3, "a second run grants nothing");
    assert.deepEqual(again.filter((g) => !g.missing), []);

    // A copy the stat line granted with a pick, stamped, counts as held.
    const picked = mine([{ name: "Lantern Ward (steady)", type: "ability", flags: { "acks-extras": { grantedFrom: "uuid:Item.ward" } } }]);
    await grantFixedAwards(picked.actor, lampwright, 1);
    assert.deepEqual(picked.made.map((d) => d.name), [], "the picked copy blocks the bare one");
  });
});

/* A spell on the ladder is held under the list its row names, though the spell names another. */
await atest("an awarded spell is held under the row's list at the row's level, once", async () => {
  const { listsHeldUnder, spellRead } = await import("../scripts/magic/cast-capacity.mjs");
  const spell = { name: "Reed Whisper", type: "spell", system: { lvl: 4 }, flags: { "acks-extras": { spell: { lists: [{ source: "arcane", level: 4 }] } } } };
  const source = { documentName: "Item", uuid: "Item.whisper", ...spell, toObject: () => structuredClone(spell) };
  const cls = { system: { awards: [{ atLevel: 1, kind: "fixed", ref: "uuid:Item.whisper", list: "divine", spellLevel: 2 }] } };
  /** @type {{flags: {"acks-extras": {spell: {lists: object[]}}}}[]} */
  const items = [];
  const actor = { items, createEmbeddedDocuments: (/** @type {string} */ _type, /** @type {typeof items} */ data) => Promise.resolve(items.push(...data)) };
  await holding(globalThis, { fromUuidSync: (/** @type {string} */ uuid) => (uuid === "Item.whisper" ? source : null) }, async () => {
    await grantFixedAwards(actor, cls, 1);
    await grantFixedAwards(actor, cls, 1);
  });
  assert.equal(items.length, 1);
  const [held] = items;
  assert.ok(held);
  assert.deepEqual(held.flags["acks-extras"].spell.lists, [{ source: "arcane", level: 4 }, { source: "divine", level: 2 }]);
  const casting = [{ key: "arcane", label: "Arcane" }, { key: "divine", label: "Divine" }];
  assert.deepEqual(listsHeldUnder(casting, spellRead(held)).map(({ key }) => key), ["divine"]);
});

/* An award that stands for several ranks is bound as several rungs of one ref at one level. */
await atest("several same-level rungs of one ref grant that many copies, a re-apply adds none, and a partial holding is topped up", async () => {
  const source = {
    documentName: "Item", uuid: "Item.ranked", name: "Widgetry", type: "ability",
    toObject: () => ({ _id: "src", name: "Widgetry", type: "ability", system: {}, flags: {} }),
  };
  const ranked = { system: { awards: [
    { atLevel: 1, kind: "fixed", ref: "uuid:Item.ranked", name: "" },
    { atLevel: 1, kind: "fixed", ref: "uuid:Item.ranked", name: "" },
    { atLevel: 1, kind: "fixed", ref: "uuid:Item.ranked", name: "" },
  ] } };
  await holding(globalThis, { fromUuidSync: (uuid) => (uuid === "Item.ranked" ? source : null) }, async () => {
    const seat = (items) => {
      const actor = {
        items,
        createEmbeddedDocuments: async (_type, data) => void items.push(...data.map((d) => ({ ...d }))),
      };
      return actor;
    };
    const fresh = seat([]);
    await grantFixedAwards(fresh, ranked, 1);
    assert.equal(fresh.items.length, 3, "one copy per rung");
    await grantFixedAwards(fresh, ranked, 1);
    assert.equal(fresh.items.length, 3, "a second apply grants none");

    const partial = seat([{ name: "Widgetry", type: "ability", flags: { "acks-extras": { grantedFrom: "uuid:Item.ranked" } } }]);
    await grantFixedAwards(partial, ranked, 1);
    assert.equal(partial.items.length, 3, "a holding short of the count is topped up to it");

    const single = seat([]);
    await grantFixedAwards(single, /** @type {never} */ ({ system: { awards: ranked.system.awards.slice(0, 1) } }), 1);
    assert.equal(single.items.length, 1, "one rung stays one copy");
  });
});

test("a henchman's page import grants no class awards, and the fixed-award grant writes no record, tongue, card or dialog", () => {
  const src = readFileSync(new URL("../scripts/character-sheet/pdf/apply.mjs", import.meta.url), "utf8");
  const hench = src.slice(src.indexOf("async function fillHenchman"), src.indexOf("async function fillHenchman") + 1200);
  assert.doesNotMatch(hench, /grantFixedAwards|fixedAwards/, "a henchman's sheet import grants no class awards");
  const apply = readFileSync(new URL("../scripts/classes/apply.mjs", import.meta.url), "utf8");
  const fn = apply.slice(apply.indexOf("export async function grantFixedAwards"));
  assert.doesNotMatch(fn, /awardsTaken|grantLanguages|ChatMessage|DialogV2|actor\.update/, "no record, tongue, card or dialog");
});

/* ------------------- hit points: derived dice, stored maximum, one roll ------------------- */

await atest("the last die level is read off the class's own rows, and a missing row follows it", () => {
  assert.equal(lastDieLevel(diceClass(4, 7)), 4);
  assert.equal(lastDieLevel(diceClass(2, 5)), 2);
  // A row the class never typed takes one die per level up to that level, in the size its rows print.
  const gap = diceClass(4, 7);
  gap.system.levels = gap.system.levels.filter((r) => r.level !== 3 && r.level !== 6);
  assert.deepEqual(hdAt(gap, 3), { dice: 3, sides: 7, flat: 0 });
  assert.deepEqual(hdAt(gap, 6), { dice: 4, sides: 7, flat: 0 }, "past the last die level the count stops");
  assert.deepEqual(hdAt(gap, 2), { dice: 2, sides: 7, flat: 0 }, "a printed cell is read as printed");
  assert.deepEqual(hdAt(diceClass(2, 5), 5), { dice: 2, sides: 5, flat: 1 });
  // The die size is the rows', not a remembered one: the class document's own field is not consulted.
  gap.system.hitDie = "1d3";
  assert.equal(hdAt(gap, 6).sides, 7);
});

await atest("a class printing no hit-dice cell answers null, and nothing is guessed", () => {
  const empty = { system: { maximumLevel: 6, hitDie: "1d7", levels: [], levelRow: () => null } };
  assert.equal(lastDieLevel(empty), null);
  assert.equal(hdAt(empty, 1), null);
  const unreadable = { system: { levels: [{ level: 1, hd: "—" }, { level: 2, hd: "" }], levelRow: (n) => ({ hd: n === 1 ? "—" : "" }) } };
  assert.equal(lastDieLevel(unreadable), null);
  assert.equal(hdAt(unreadable, 2), null);
});

await atest("the Intellect bonus picks are the system's modifier for the score, never below zero", async () => {
  // An invented modifier, so no printed band figure sits in the suite.
  const { netBonusPicks, templateShortfall } = await import("../scripts/classes/chargen.mjs");
  const { intBonusPicks } = await import("../scripts/classes/chargen-values.mjs");
  holding(globalThis, { Hooks: { once() {}, on() {} }, CONFIG: { Actor: { dataModels: { character: { getAttributeModifier: (score) => Math.trunc((score - 10) / 4) } } } } }, () => {
    assert.equal(intBonusPicks(10), 0);
    assert.equal(intBonusPicks(14), 1);
    assert.equal(intBonusPicks(30), 5, "the modifier keeps rising where a table would have stopped");
    assert.equal(intBonusPicks(2), 0, "a penalty is no picks, never fewer");
    // A character's own modifier, where there is one, is the figure.
    const held = (mod) => ({ system: { scores: { int: { mod } } } });
    assert.equal(intBonusPicks(3, held(2)), 2);
    assert.equal(intBonusPicks(30, held(-1)), 0);
    assert.equal(intBonusPicks(14, held(undefined)), 1, "no modifier on the actor reads the score");
    assert.equal(netBonusPicks(18, 1), 1);
    assert.equal(netBonusPicks(14, 3), 0);
    assert.deepEqual(templateShortfall(10, 2), { profs: 2, spells: 2 });
    assert.deepEqual(templateShortfall(18, 2), { profs: 0, spells: 0 });
    // A bonus pays for a spell of each list the class studies.
    const twice = { casting: [{ repertoire: "studious" }, { repertoire: "arcaneInt" }] };
    assert.deepEqual(templateShortfall(10, 1, null, twice), { profs: 1, spells: 2 });
    // A system with no modifier function yields no picks rather than a guess.
    globalThis.CONFIG = { Actor: { dataModels: {} } };
    assert.equal(intBonusPicks(30), 0);
  });
});

/**
 * A character at `level` whose PREPARED maximum differs from the STORED one, as
 * effects and modifiers make it, with the flag and update plumbing the level-up
 * roll uses. `updates` records every write.
 */
const climber = ({ level = 3, stored = 10, prepared = 13, con = 1, flag = {} } = {}) => {
  const updates = [];
  const actor = {
    name: "Probe",
    system: { details: { level }, scores: { con: { mod: con } }, hp: { max: prepared, value: 5 } },
    _source: { system: { hp: { max: stored } } },
    flag,
    updates,
    getFlag: (scope, key) => (scope === "acks-extras" && key === "classes" ? actor.flag : undefined),
    update: async (data) => {
      updates.push(data);
      for (const [path, value] of Object.entries(data)) {
        const key = path.replace("flags.acks-extras.classes.", "");
        if (key !== path) actor.flag = { ...actor.flag, [key]: value };
      }
    },
  };
  return actor;
};

await atest("the stored maximum, not the prepared one, is what a hit-point change starts from", async () => {
  const actor = climber();
  assert.equal(actor.system.hp.max, 13);
  assert.equal(storedMaxHp(actor), 10);
  assert.equal(storedMaxHp({ system: { hp: { max: 8 } } }), 8, "a plain object has only its own figure");
  assert.equal(storedMaxHp({}), 0);
  // 4 dice of 2 with Constitution 1 each = 12: over the stored 10, and not over the prepared 13.
  globalThis.Roll = scriptDie([2]);
  const climb = await levelUpHitPoints(actor, diceClass(), 4);
  assert.deepEqual([climb.oldMax, climb.newMax], [10, 12]);
  // The class apply reads the same figure, never `system.hp.max`.
  const apply = readFileSync(new URL("../scripts/classes/apply.mjs", import.meta.url), "utf8");
  assert.ok(!apply.includes("actor.system?.hp?.max"), "apply.mjs never reads the prepared maximum");
});

await atest("the level-up roll is made once per character and level, and reopening reuses it", async () => {
  const cls = diceClass();
  const actor = climber();
  globalThis.Roll = scriptDie([2]);
  const first = await levelUpHitPoints(actor, cls, 4);
  assert.equal(actor.updates.length, 1);
  assert.equal(first.roll.total, 8);
  assert.equal(first.newMax, 12);
  // The wizard is cancelled and opened again: better dice are on offer and are not used.
  globalThis.Roll = scriptDie([7]);
  const again = await levelUpHitPoints(actor, cls, 4);
  assert.deepEqual([again.newMax, again.roll.total, again.roll.formula], [first.newMax, first.roll.total, first.roll.formula]);
  assert.equal(actor.updates.length, 1, "nothing is rolled or written the second time");
  // Another level is another roll.
  globalThis.Roll = scriptDie([7]);
  const other = await levelUpHitPoints(actor, cls, 5);
  assert.equal(actor.updates.length, 2);
  assert.notEqual(other.roll.total, first.roll.total);
  assert.equal(actor.flag.levelUpRoll.level, 5, "one record, for the level being climbed");
  // Changed hit dice roll afresh: the kept dice answered another question.
  globalThis.Roll = scriptDie([2]);
  await levelUpHitPoints(actor, diceClass(4, 5), 5);
  assert.equal(actor.updates.length, 3);
  // A roll kept under a mode the wizard no longer offers is not the rules' roll.
  const moded = climber({ flag: { levelUpRoll: { level: 4, mode: "additive", hd: "4d7", con: 1, formula: "1d7", dice: 6, faces: [6], total: 6 } } });
  globalThis.Roll = scriptDie([2]);
  const rerolled = await levelUpHitPoints(moded, cls, 4);
  assert.deepEqual([moded.updates.length, moded.flag.levelUpRoll.mode, moded.flag.levelUpRoll.faces], [1, "full", [2, 2, 2, 2]]);
  assert.equal(rerolled.newMax, 12);
});

await atest("a changed Constitution keeps the kept dice and recomputes only its own part, per die", async () => {
  const cls = diceClass();
  const actor = climber({ stored: 4, con: 1 });
  globalThis.Roll = scriptDie([1, 5, 2, 6]);
  const first = await levelUpHitPoints(actor, cls, 4);
  assert.deepEqual(actor.flag.levelUpRoll.faces, [1, 5, 2, 6], "the record keeps each face");
  assert.equal(first.newMax, 2 + 6 + 3 + 7);
  // A bonus, a penalty and back: never a new roll, and no die below one.
  globalThis.Roll = scriptDie([7]);
  actor.system.scores.con.mod = 3;
  const raised = await levelUpHitPoints(actor, cls, 4);
  assert.equal(raised.newMax, 4 + 8 + 5 + 9);
  actor.system.scores.con.mod = -2;
  const lowered = await levelUpHitPoints(actor, cls, 4);
  assert.equal(lowered.newMax, Math.max(1 + 3 + 1 + 4, 4 + 1), "the penalty floors the 1 and the 2 at one");
  actor.system.scores.con.mod = 1;
  const back = await levelUpHitPoints(actor, cls, 4);
  assert.equal(back.newMax, first.newMax);
  assert.equal(actor.updates.length, 1, "nothing was rolled or written after the first open");
  assert.equal(raised.roll.total, first.roll.total, "the line shows the same dice");
});

await atest("a kept roll recorded without its faces counts only for the modifier it was rolled under", async () => {
  const cls = diceClass();
  const actor = climber({ con: 1, flag: { levelUpRoll: { level: 4, mode: "full", hd: "4d7", con: 1, formula: "4d7", dice: 8, total: 12 } } });
  globalThis.Roll = scriptDie([2]);
  const same = await levelUpHitPoints(actor, cls, 4);
  assert.deepEqual([same.newMax, actor.updates.length], [12, 0], "the same modifier reads the record as it stands");
  actor.system.scores.con.mod = 2;
  globalThis.Roll = scriptDie([3]);
  const moved = await levelUpHitPoints(actor, cls, 4);
  assert.equal(actor.updates.length, 1, "another modifier with no faces to apply it to rolls again");
  assert.deepEqual(actor.flag.levelUpRoll.faces, [3, 3, 3, 3]);
  assert.equal(moved.newMax, 4 * 5);
});

// An invented level gain, held for one test: the figure a world imports, which
// no assertion here takes from the page.
const withGain = async (minimum, /** @type {() => unknown} */ fn) => {
  registerTable({ id: HITPOINTS_DOC, tables: { levelGain: { minimum } } }, { priority: PRIORITY.WORLD });
  await until(() => unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD }), fn);
};

await atest("past the last die level a climb rolls the whole pool, and keeps the better of it and the old maximum plus the gain", () => withGain(2, async () => {
  const cls = diceClass();
  // 5th prints 4d7+1. Faces of 2 with Constitution 1: 4 × 3 + 1 = 13, over 10 + 2.
  globalThis.Roll = scriptDie([2]);
  const won = await levelUpHitPoints(climber(), cls, 5);
  assert.deepEqual([won.roll.formula, won.newMax, won.step.kind, won.step.faces.length, won.step.flat, won.step.total], ["4d7", 13, "roll", 4, 1, 13]);
  assert.equal("prior" in won.step, false, "the roll won");
  // Faces of 1: 4 × 2 + 1 = 9, under 10 + 2, which the step names.
  globalThis.Roll = scriptDie([1]);
  const held = await levelUpHitPoints(climber(), cls, 5);
  assert.deepEqual([held.newMax, held.step.kind, held.step.total, held.step.prior], [12, "roll", 9, 10]);
}));

await atest("a class with no hit dice set rolls no dice, adds the gain over the old maximum and says so", async () => {
  const bare = { system: { maximumLevel: 6, levels: [], levelRow: () => null } };
  await withGain(2, async () => {
    const actor = climber();
    const climb = await levelUpHitPoints(actor, bare, 4);
    assert.deepEqual([climb.missingHd, climb.roll, climb.newMax], [true, null, 12]);
    assert.equal(actor.updates.length, 0);
  });
  const none = climber();
  assert.equal((await levelUpHitPoints(none, bare, 4)).newMax, 10, "with no gain imported a level adds nothing");
});

test("the kept roll is cleared when the level moves, and by nothing else", () => {
  guarded(() => {
    const flag = { levelUpRoll: { level: 2, mode: "full", hd: "2d7", con: 0, formula: "2d7", dice: 5, total: 5 } };
    const typed = { system: { details: { level: 3 } } };
    guardLevelWrite(boundAt(1, 0, flag), typed, {});
    assert.ok(flagOf(typed).levelUpRoll instanceof foundry.data.operators.ForcedDeletion, "a level moved by any surface drops the record");
    const experience = { system: { details: { xp: { value: 10 } } } };
    guardLevelWrite(boundAt(1, 0, flag), experience, {});
    assert.equal(flagOf(experience).levelUpRoll, undefined);
    const none = { system: { details: { level: 3 } } };
    guardLevelWrite(boundAt(1, 0, {}), none, {});
    assert.equal(flagOf(none).levelUpRoll, undefined, "no record, nothing to clear");
  });
});

/* ------------- the hit point record: one step per level rolled ------------- */

// Every figure below is invented: a die no page prints, a floor of 3 that is
// deliberately not the printed one, made-up maxima.

await atest("a rebuild records every level it rolls: dice, faces, Constitution, the floor, the figure", async () => {
  const actor = { system: { scores: { con: { mod: 1 } } } };
  assert.equal(importedDieMinimum(), null, "nothing imported reads as no floor");
  globalThis.Roll = scriptDie([2]);
  let built = await rebuildHitPoints(actor, diceClass(), 2);
  assert.equal(built.steps[0].floor, null, "the 1st-level step says no floor was imported");
  assert.equal("floor" in built.steps[1], false, "the floor is a 1st-level part only");
  registerTable({ id: HITPOINTS_DOC, tables: { firstLevel: { dieMinimum: 3 }, levelGain: { minimum: 2 } } }, { priority: PRIORITY.WORLD });
  await until(() => unregisterTable(HITPOINTS_DOC, { priority: PRIORITY.WORLD }), async () => {
    assert.equal(importedDieMinimum(), 3);
    // 1st: a 1 floored to 3, +1 = 4. 2nd: 4 and 2, +1 each = 8, over 4 + 2.
    globalThis.Roll = scriptDie([1, 4, 2]);
    built = await rebuildHitPoints(actor, diceClass(), 2);
    const [one, two] = built.steps;
    assert.deepEqual(
      [one.level, one.kind, one.formula, one.faces, one.con, one.floor, one.total, one.max],
      [1, "roll", "1d7", [1], 1, 3, 4, 4],
    );
    assert.deepEqual([two.level, two.formula, two.faces, two.con, two.total, two.max], [2, "2d7", [4, 2], 1, 8, 8]);
    assert.equal(built.max, two.max, "the last step's maximum is the one written");
    assert.ok(Number.isFinite(one.at), "each step says when");
    // The flat a row prints past its dice is its own part.
    globalThis.Roll = scriptDie([1]);
    built = await rebuildHitPoints(actor, diceClass(), 5);
    assert.deepEqual([built.steps.length, built.steps[4].flat, built.steps[4].total], [5, 1, 9]);
    assert.deepEqual([built.steps[4].kind, built.steps[4].faces.length], ["roll", 4], "past the last die level the whole pool is rolled");
    // A class that sets a maximum is rolled to it and no further; one that sets none goes on.
    built = await rebuildHitPoints(actor, diceClass(), 9);
    assert.equal(built.steps.length, 6, "a level asked past the class's maximum rolls to the maximum");
    const uncapped = diceClass();
    uncapped.system.maximumLevel = null;
    built = await rebuildHitPoints(actor, uncapped, 9);
    assert.equal(built.steps.length, 9, "with no maximum nothing stops the climb at a stand-in level");
    // A level whose roll falls under the last plus the gain keeps that, and names it:
    // 1st a 6; 2nd two 1s = 2, under 6 + 2.
    globalThis.Roll = scriptDie([6, 1, 1]);
    built = await rebuildHitPoints({ system: { scores: { con: { mod: 0 } } } }, diceClass(), 2);
    assert.deepEqual([built.steps[1].total, built.steps[1].max, built.steps[1].prior, "prior" in built.steps[0]], [2, 8, 6, false]);
    // The sheet's reroll without a class records its one roll the same way.
    globalThis.Roll = scriptDie([1]);
    built = await rollFullHitPoints({ system: { details: { level: 1 }, scores: { con: { mod: 0 } }, hp: { hd: "1d5" } } }, null);
    assert.deepEqual([built.steps[0].level, built.steps[0].floor, built.steps[0].max, built.steps[0].whole], [1, 3, 3, true]);
    globalThis.Roll = scriptDie([2]);
    const classless = { system: { details: { level: 3 }, scores: { con: { mod: 0 } }, hp: { hd: "3d5", max: 0 } }, getFlag: () => ({}) };
    built = await rollFullHitPoints(classless, null);
    classless.getFlag = () => ({ hpRolls: built.steps });
    classless.system.hp.max = built.max;
    const audit = hitPointAudit(classless);
    assert.deepEqual([audit.state, audit.missing], ["recorded", []], "one roll of the whole formula stands for every level up to its own");
  });
});

test("a rebuilt record closes on the maximum written, and a level's step replaces that level and everything above", () => {
  const steps = [{ level: 1, max: 4 }, { level: 2, max: 6 }];
  assert.equal(closeHpRolls(steps, 6, 9), steps, "the written maximum is the last step's own");
  assert.deepEqual(closeHpRolls(steps, 10, 9).at(-1), { level: 2, max: 10, prior: 9 });
  assert.deepEqual(closeHpRolls([], 5, 4), []);
  const record = [{ level: 1 }, { level: 2 }, { level: 3 }];
  assert.deepEqual(withHpRoll(record, { level: 4 }).map((s) => s.level), [1, 2, 3, 4]);
  assert.deepEqual(withHpRoll(record, { level: 2, n: "new" }), [{ level: 1 }, { level: 2, n: "new" }]);
  assert.deepEqual(withHpRoll(undefined, { level: 1 }), [{ level: 1 }]);
  const holder = { getFlag: () => ({ hpRolls: [{ level: 2 }, null, { level: 1 }, { level: "x" }] }) };
  assert.deepEqual(hitPointRolls(holder), [{ level: 1 }, { level: 2 }], "in level order, malformed steps left out");
  assert.deepEqual(hitPointRolls({ getFlag: () => undefined }), []);
});

/** A character carrying `hpRolls`, at `level`, storing `stored` and preparing `prepared`. */
const recorded = ({ steps, level = 2, stored = 7, prepared = stored }) => ({
  system: { details: { level }, hp: { max: prepared } },
  _source: { system: { hp: { max: stored } } },
  getFlag: (scope, key) => (scope === "acks-extras" && key === "classes" && steps ? { hpRolls: steps } : undefined),
});
const STEPS = [
  { level: 1, mode: "full", kind: "roll", formula: "1d7", faces: [1], con: 1, flat: 0, floor: 3, total: 4, max: 4 },
  { level: 2, mode: "full", kind: "roll", formula: "2d7", faces: [4, 2], con: 1, flat: 0, total: 7, max: 7 },
];
/** @type {(actor: object) => {tip: string, line: string}} The audit text with each lang key read as its last segment and its data. */
const auditText = (actor) => /** @type {never} */ (holding(globalThis.game, { i18n: { format: (key, data) => `${key.slice(key.lastIndexOf(".") + 1)}${data ? JSON.stringify(data) : ""}` } }, () => hitPointAuditText(actor)));

test("the sheet reads the record against the stored maximum, and says what it does not account for", () => {
  assert.equal(hitPointAudit(recorded({ steps: STEPS })).state, "recorded");
  assert.deepEqual(hitPointAudit(recorded({ steps: STEPS, stored: 8 })).state, "differs", "a hand edit is not a roll");
  assert.equal(hitPointAudit(recorded({ steps: STEPS, level: 3 })).state, "level", "a level set by hand rolled nothing");
  assert.equal(hitPointAudit(recorded({})).state, "none");
  const climbed = hitPointAudit(recorded({ steps: [{ ...STEPS[1], level: 3 }], level: 3 }));
  assert.deepEqual([climbed.state, climbed.missing], ["recorded", [1, 2]], "a climb on a character built before the record");
  const zeroth = hitPointAudit(recorded({ steps: [{ ...STEPS[0], level: 0 }], level: 0, stored: 4 }));
  assert.deepEqual([zeroth.state, zeroth.missing], ["recorded", []]);
});

test("the maximum's tooltip names each level's parts with the character's numbers, and the visible line carries the same record", () => {
  const ok = auditText(recorded({ steps: STEPS, prepared: 9 }));
  assert.equal(ok.state, "recorded");
  assert.match(ok.tip, /^head\{"max":7\}/);
  assert.match(ok.tip, /stepRoll\{"level":1,"total":4,"max":4,"formula":"1d7","faces":"1","parts":"conPerDie\{\\"con\\":\\"\+1\\"\}, floor\{\\"floor\\":3\}"\}/);
  assert.match(ok.tip, /stepRoll\{"level":2,[^}]*"faces":"4, 2","parts":"conPerDie\{\\"con\\":\\"\+1\\"\}"\}/, "no floor part past 1st level");
  assert.match(ok.tip, /inForce\{"value":9\}/, "effects' figure, since the field's own effect note is covered");
  assert.match(ok.line, /^line\{"steps":"short\{\\"level\\":1,\\"faces\\":\\"1\\",\\"max\\":4\} · short/);
  const noFloor = auditText(recorded({ steps: [{ ...STEPS[0], floor: null }], level: 1, stored: 4 }));
  assert.doesNotMatch(noFloor.tip, /floor/, "a step with no floor names none");
  const byHand = auditText(recorded({ steps: STEPS, stored: 8 }));
  assert.match(byHand.tip, /differs\{"recorded":7,"stored":8\}/);
  assert.match(byHand.line, /differs/, "what the user needs to act on is visible too");
  assert.doesNotMatch(byHand.tip, /inForce/);
  const none = auditText(recorded({}));
  assert.deepEqual([none.state, none.line], ["none", "lineNone"]);
  assert.match(none.tip, /^head\{"max":7\} · none$/, "no steps invented");
  const gaps = auditText(recorded({ steps: [{ ...STEPS[1], level: 3 }], level: 3 }));
  assert.match(gaps.tip, /missing\{"levels":"1, 2"\}/);
  const moved = auditText(recorded({ steps: STEPS, level: 4 }));
  assert.match(moved.tip, /otherLevel\{"recorded":2,"level":4\}/);
  const kinds = auditText(
    recorded({
      steps: [
        { level: 1, kind: "roll", formula: "1d7", faces: [5], con: -1, flat: 0, total: 4, max: 4 },
        { level: 2, kind: "none", faces: null, total: 0, max: 5, prior: 4 },
        { level: 3, kind: "roll", formula: "2d7", faces: null, con: 0, flat: 2, total: 5, max: 6, prior: 5 },
      ],
      level: 3,
      stored: 6,
    }),
  );
  assert.match(kinds.tip, /stepRoll\{"level":1,[^}]*"parts":"conPerDie\{\\"con\\":\\"−1\\"\}"\}/);
  assert.match(kinds.tip, /stepNone\{"level":2,"total":0,"max":5,"prior":4\} · /, "a level with no hit dice names the maximum it rose from, once");
  assert.match(kinds.tip, /stepRoll\{"level":3,"total":5,"max":6,"formula":"2d7","faces":"facesUnknown",.*?flat\{\\"flat\\":\\"\+2\\"\}.*?\} prior\{"prior":5\}/, "a level past the last die rolls its whole pool, held over the previous");
  const whole = auditText(recorded({ steps: [{ ...STEPS[1], level: 3, whole: true }], level: 3, stored: 7 }));
  assert.match(whole.tip, /stepWhole\{"level":3,/);
  assert.doesNotMatch(whole.tip, /missing/);
});

test("every audit string the record's text asks for is in the language file", () => {
  const src = readFileSync(new URL("../scripts/classes/hitpoints.mjs", import.meta.url), "utf8");
  const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
  const asked = new Set([...src.matchAll(/fmt\(\s*"(\w+)"/g)].map((m) => m[1]));
  for (const m of src.matchAll(/"(step\w+)"/g)) asked.add(m[1]);
  for (const m of src.matchAll(/\?\s*"(\w+)"\s*:\s*"(\w+)"/g)) asked.add(m[1]).add(m[2]);
  for (const rule of FIRST_LEVEL_RULES.slice(1)) asked.add(`rule.${rule}`);
  // The audit's state names ride the same ternary shape and are not strings.
  for (const state of ["differs", "recorded"]) if (!src.includes(`fmt("${state}"`)) asked.delete(state);
  assert.equal(asked.size, Object.keys(lang).filter((k) => k.startsWith(`${LANG_PREFIX}.hpAudit.`)).length, "every string asked for, and none left over");
  for (const segment of asked) assert.ok(`${LANG_PREFIX}.hpAudit.${segment}` in lang, `${segment} has no string`);
  // A hand edit, a level lowered by hand and core's own roll all differ alike.
  const differs = lang[`${LANG_PREFIX}.hpAudit.differs`];
  assert.doesNotMatch(differs, /hand/i, "the mismatch names no cause");
  assert.ok(differs.includes("{stored}") && differs.includes("{recorded}"));
});

await atest("the level-up wizard's step is made from the figures it writes", async () => {
  const cls = diceClass();
  globalThis.Roll = scriptDie([2]);
  const full = await levelUpHitPoints(climber(), cls, 4);
  assert.deepEqual(
    [full.step.level, full.step.kind, full.step.formula, full.step.faces, full.step.con, full.step.total, full.step.max],
    [4, "roll", "4d7", [2, 2, 2, 2], 1, 12, full.newMax],
  );
  assert.equal("floor" in full.step, false, "a climb is never rolled under the 1st-level floor");
  assert.equal("prior" in full.step, false, "the roll is the maximum");
  await withGain(2, async () => {
    globalThis.Roll = scriptDie([1]);
    const held = await levelUpHitPoints(climber(), cls, 4);
    assert.deepEqual([held.step.total, held.step.max, held.step.prior], [8, 12, 10], "held over the stored maximum, which the step names");
    const bare = await levelUpHitPoints(climber(), { system: { maximumLevel: 6, levels: [], levelRow: () => null } }, 4);
    assert.deepEqual([bare.step.kind, bare.step.faces, bare.step.max, bare.step.prior], ["none", null, bare.newMax, 10]);
  });
  assert.equal("mode" in full.step, false, "the wizard has one procedure, so a step names none");
});

test("a lowered level drops the record's steps above it, unless the write carries its own", () => {
  guarded(() => {
    const flag = { hpRolls: [1, 2, 3, 4].map((level) => ({ level, max: level * 3 })) };
    const lowered = { system: { details: { level: 2 } } };
    guardLevelWrite(boundAt(4, 0, flag), lowered, {});
    assert.deepEqual(flagOf(lowered).hpRolls.map((s) => s.level), [1, 2]);
    const rebuilt = { system: { details: { level: 2 } }, flags: { "acks-extras": { classes: { hpRolls: [{ level: 1 }, { level: 2 }] } } } };
    guardLevelWrite(boundAt(4, 0, flag), rebuilt, {});
    assert.deepEqual(flagOf(rebuilt).hpRolls, [{ level: 1 }, { level: 2 }]);
    const raised = { system: { details: { level: 5 } } };
    guardLevelWrite(boundAt(4, 0, flag), raised, {});
    assert.equal(flagOf(raised).hpRolls, undefined, "a raised level rolled nothing and touches nothing");
  });
});

/* ---------- the builder's "no racial category" is -1 ---------- */

test("an imported build naming no race stores -1, and one naming a race stores its value", () => {
  const base = { hdValue: 1, fighting: { value: 2, sub: "" }, thievery: 1, magic: [], notes: "n" };
  assert.equal(builderUpdate(base)["system.builder.race.value"], -1);
  assert.equal(builderUpdate({ ...base, race: { key: "qa-folk", value: 0 } })["system.builder.race.value"], 0);
  assert.equal(builderUpdate({ ...base, race: { key: "qa-folk", value: 3 } })["system.builder.race.value"], 3);
  assert.equal(builderUpdate({})["system.builder.race.value"], -1, "a paragraph that reads nothing is no racial category");
});

await atest("a score rolled before the library arrives is counted against the dice allowance", async () => {
  const errors = [];
  const handlers = {};
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  // A cold shelf: its index holds more rows than are loaded, so the library wait stays pending until released.
  await holding(globalThis, {
    Hooks: { on: (name, fn) => (handlers[name] = fn), once() {} },
    game: {
      system: { id: "acks" },
      user: { isGM: false, getFlag: () => false },
      settings: { get: () => "standard" },
      items: [],
      packs: [
        { metadata: { packageType: "world", label: libraryPackLabel("Item") }, documentName: "Item", index: new Map([["c1", { type: "class" }], ["c2", { type: "class" }]]), size: 1, contents: [], get: () => null, getIndex: async () => new Map([["c1", { _id: "c1", type: "class" }], ["c2", { _id: "c2", type: "class" }]]), getDocuments: () => gate },
      ],
    },
  }, () => holding(console, { error: (...args) => errors.push(args) }, () => until(() => {
    unregisterTable("chargen", { priority: PRIORITY.WORLD });
  }, async () => {
    // The page module registers hooks at load, so it is imported once a Hooks stand-in exists.
    const { chargenStateOf, registerChargenPage } = await import("../scripts/classes/stat-page.mjs");
    registerChargenPage();
    // Invented figures, none of them the printed ones: the rule is what a world imported.
    const floor = 11;
    const formula = "7d3kh3";
    registerTable(
      { id: "chargen", tables: { standard: { pool1: "7d3", count1: 1, floor1: floor, pool2: "6d3", lastSlot2: 3, floor2: 4, pool3: "2d3" } } },
      { priority: PRIORITY.WORLD },
    );
    const input = { name: "scores.str", value: "", valueAsNumber: NaN };
    const root = {
      nodeType: 1,
      isConnected: true,
      dataset: {},
      classList: { add() {} },
      querySelector: (sel) => (sel.includes('name="scores.str"') ? input : /rollTemplate|scores\.template/.test(sel) ? {} : null),
      querySelectorAll: () => [],
    };
    let thrown = 0;
    const app = {
      actor: { isOwner: true, system: {} },
      options: {
        actions: {
          rollScore: async () => {
            thrown++;
            input.value = "8";
            input.valueAsNumber = 8;
          },
          rollGold: async () => {},
          rollTemplate: async () => {},
        },
      },
    };
    const render = handlers.renderApplicationV2(app, root);
    // The library is still loading: no injected control exists yet, and the roll is thrown now.
    await app.options.actions.rollScore.call(app, {}, { dataset: { score: "str", formula } });
    assert.equal(thrown, 1, "core's own roll still runs");
    assert.deepEqual(chargenStateOf(app).rolledWith, { str: formula }, "the early roll is recorded");
    assert.equal(input.value, floor, "and the printed floor is applied to it");
    release();
    await render;
    assert.deepEqual(chargenStateOf(app).rolledWith, { str: formula }, "the late injection keeps the record");
    assert.deepEqual(errors, []);
  })));
});

await atest("the Scores Generator's dice are read from core's own buttons, and an absent button yields none", async () => {
  const { formulaOf } = await import("../scripts/classes/stat-page.mjs");
  const root = {
    querySelector: (sel) => (sel === 'button[data-action="rollGold"]' ? { dataset: { formula: "2d5+1" } } : sel.includes("rollTemplate") ? { dataset: {} } : null),
  };
  assert.equal(formulaOf(root, "rollGold"), "2d5+1");
  assert.equal(formulaOf(root, "rollTemplate"), "", "a button that names no formula yields none");
  assert.equal(formulaOf(root, "rollScore"), "", "no button, no formula");
});

await atest("a legacy ledger write re-renders the open sheets of that player's characters, and only those", async () => {
  await holding(globalThis, {
    Hooks: { on() {}, once() {} },
    foundry: {
      applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class {} }, instances: new Map() },
      utils: { Semaphore },
    },
    CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } },
    game: globalThis.game,
  }, async () => {
    const { rerenderLegacySheets } = await import("../scripts/classes/legacy.mjs");
    const alice = { id: "u1", isGM: false };
    const bob = { id: "u2", isGM: false };
    globalThis.game = { users: { get: () => null, find: (fn) => [alice, bob].find(fn) } };
    const owned = (by, type = "character") => ({ documentName: "Actor", type, getFlag: () => undefined, testUserPermission: (u) => u === by });
    const renders = [];
    const sheet = (name, actor, rendered = true) => ({ rendered, actor, render: () => renders.push(name) });
    globalThis.foundry.applications.instances = new Map([
      ["a", sheet("alice's", owned(alice))],
      ["b", sheet("bob's", owned(bob))],
      ["c", sheet("alice's closed", owned(alice), false)],
      ["d", sheet("alice's monster", owned(alice, "monster"))],
      ["e", { rendered: true, render: () => renders.push("no actor") }],
    ]);
    const changed = { flags: { "acks-extras": { legacy: { entries: [], starts: [] } } } };
    rerenderLegacySheets(alice, changed);
    assert.deepEqual(renders, ["alice's"], "only an open character sheet of that player is redrawn");
    renders.length = 0;
    rerenderLegacySheets(alice, { flags: { "acks-extras": { legacy: null } } });
    assert.deepEqual(renders, ["alice's"], "removing the ledger redraws too");
    renders.length = 0;
    rerenderLegacySheets(alice, { flags: { "acks-extras": { chargenJudgeUnlock: true } } });
    for (const other of [{ color: "#fff" }, undefined]) rerenderLegacySheets(alice, other);
    assert.deepEqual(renders, [], "a change to anything else redraws nothing");
    const wired = readFileSync(new URL("../scripts/classes/module.mjs", import.meta.url), "utf8");
    assert.match(wired, /Hooks\.on\("updateUser", legacy\.rerenderLegacySheets\)/, "the hook is registered");
  });
});

await atest("a legacy ledger is written by the seat Foundry lets write that User on a character it owns; a funeral stays the Judge's press", async () => {
  const saved = {
    game: globalThis.game, foundry: globalThis.foundry, CONST: globalThis.CONST, Hooks: globalThis.Hooks,
    ui: globalThis.ui, ChatMessage: globalThis.ChatMessage,
  };
  globalThis.Hooks = { on() {}, once() {} };
  globalThis.foundry = {
    applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class {} }, instances: new Map() },
    utils: { Semaphore, randomID: (() => { let n = 0; return () => `id${++n}`; })(), deepClone: (o) => structuredClone(o) },
  };
  globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } };
  const paid = [];
  const warned = [];
  // The adapter holds the namespace object itself, so the coin sink is set on it and put back.
  const ns = (globalThis.acksExtras ??= {});
  const savedLib = ns.lib;
  ns.lib = { ...savedLib, money: { sinkCoin: async (_actor, gp) => { paid.push(gp); return { ok: true }; } } };
  globalThis.ui = { notifications: { warn: (m) => warned.push(m) } };
  globalThis.ChatMessage = { create: () => {}, getSpeaker: () => ({}) };
  // Invented figures: the imported percentages are the Judge's own.
  registerTable({ id: "experience", tables: { reserveRate: 5, funeralRate: 10, bankFee: 2 } }, { priority: PRIORITY.WORLD });
  try {
    const { recordLegacy, deleteLegacyEntry, startFromLegacy, ledgerOf } = await import("../scripts/classes/legacy.mjs");
    const user = (id, isGM = false) => ({
      id, isGM, name: id, flags: {},
      canUserModify(who) { return who.isGM || who.id === this.id; },
      getFlag(_m, k) { return this.flags[k]; },
      async setFlag(_m, k, v) { this.flags[k] = v; return v; },
    });
    const judge = user("judge", true);
    const alice = user("alice");
    const bob = user("bob");
    const people = [judge, alice, bob];
    globalThis.game = {
      user: alice,
      users: { get: (id) => people.find((u) => u.id === id) ?? null, find: (fn) => people.find(fn), filter: (fn) => people.filter(fn) },
      i18n: { format: (key) => key, localize: String },
      time: { worldTime: 0 },
    };
    // `ownedBy` is the user whose character this is; `isOwner` is what the SEAT reading it holds.
    const character = (name, ownedBy, flags = {}) => {
      const updates = [];
      return {
        name, uuid: `Actor.${name}`, isOwner: false, updates,
        system: { details: { xp: { value: 0 } } },
        getFlag: (_m, k) => flags[k],
        testUserPermission: (u) => u.id === ownedBy.id,
        update: async (data) => { updates.push(data); },
      };
    };
    const seat = (who, actor) => { globalThis.game.user = who; actor.isOwner = who.isGM || actor.testUserPermission(who); };
    const reset = () => { paid.length = 0; warned.length = 0; alice.flags = {}; bob.flags = {}; };

    const mine = character("Mine", alice);
    seat(alice, mine);
    const entry = await recordLegacy(mine, { kind: "reserve", gp: 1000, pay: true });
    assert.ok(entry, "the ledger's own player records the reserve fund on a character they own");
    assert.deepEqual(paid, [1000], "and the coin leaves the purse first");
    assert.equal(ledgerOf(alice).entries.length, 1, "the entry lands on their own User");
    assert.equal(entry.xp, 50, "its experience is worked out from the rate");

    seat(bob, mine);
    assert.equal(await deleteLegacyEntry(alice, entry.id), false, "another non-GM user cannot strike it");
    assert.equal(ledgerOf(alice).entries.length, 1, "and the entry stands");
    seat(alice, mine);
    assert.equal(await deleteLegacyEntry(alice, entry.id), true, "a player strikes their own entry");
    assert.equal(ledgerOf(alice).entries.length, 0);

    reset();
    seat(alice, mine);
    assert.equal(await recordLegacy(mine, { kind: "funeral", gp: 1000, pay: true }), null, "a funeral is refused on a player's seat");
    assert.deepEqual(paid, [], "nothing is paid for it");
    assert.equal(ledgerOf(alice).entries.length, 0, "nothing is written");
    assert.deepEqual(warned, ["ACKS-CLASSES.legacy.funeralJudge"], "and the seat is told");

    reset();
    const theirs = character("Theirs", bob);
    seat(alice, theirs);
    assert.equal(await recordLegacy(theirs, { kind: "reserve", gp: 1000, pay: true }), null, "a seat that owns no part of the character records nothing");
    assert.deepEqual(paid, [], "and pays nothing");
    assert.equal(ledgerOf(bob).entries.length, 0);
    // The seat owns the character but it feeds another player's ledger: the User is not the seat's to write.
    const named = character("Named", alice, { legacyPlayer: "bob" });
    seat(alice, named);
    assert.equal(await recordLegacy(named, { kind: "reserve", gp: 1000, pay: true }), null, "a ledger the seat may not write refuses it");
    assert.deepEqual(paid, [], "before any coin leaves the purse");
    assert.equal(ledgerOf(bob).entries.length, 0);

    reset();
    seat(judge, mine);
    assert.ok(await recordLegacy(mine, { kind: "reserve", gp: 1000, pay: true }), "a GM writes a reserve entry");
    assert.ok(await recordLegacy(mine, { kind: "funeral", gp: 1000, pay: true }), "and a funeral");
    assert.deepEqual(paid, [1000, 1000]);
    assert.equal(ledgerOf(alice).entries.length, 2);
    assert.equal(await deleteLegacyEntry(alice, ledgerOf(alice).entries[0].id), true, "a GM strikes any user's entry");

    // Starting a character from the legacy: the owning player's seat writes.
    reset();
    const fallen = character("Fallen", alice);
    fallen.system.details.xp.value = 1000;
    seat(alice, mine);
    assert.ok(await recordLegacy(mine, { kind: "reserve", gp: 1000, pay: false }));
    const result = await startFromLegacy(mine, fallen);
    assert.ok(result, "the owning player starts their character from the legacy");
    assert.equal(mine.updates.length, 1, "the character's experience is raised");
    assert.equal(mine.updates[0]["system.details.xp.value"], result.xp);
    assert.equal(ledgerOf(alice).starts.length, 1, "and the start is recorded");
    // Bob's ledger holds a fund, so a start for his character would raise it were the seat allowed.
    const other = character("Other", bob);
    seat(bob, other);
    assert.ok(await recordLegacy(other, { kind: "reserve", gp: 1000, pay: false }));
    warned.length = 0;
    seat(alice, other);
    assert.equal(await startFromLegacy(other, fallen), null, "a seat that does not own the successor starts nothing");
    assert.equal(other.updates.length, 0, "its experience is not raised");
    assert.equal(ledgerOf(bob).starts?.length ?? 0, 0, "and no start is recorded");
    assert.deepEqual(warned, [], "refused for the seat, not for want of a grant");
    assert.equal(await startFromLegacy(mine, null), null, "no prior, no start");
  } finally {
    unregisterTable("experience", { priority: PRIORITY.WORLD });
    putBack(saved);
    if (savedLib === undefined) delete ns.lib;
    else ns.lib = savedLib;
  }
});

await atest("a class with no bands of its own takes its throws from the chassis class's Item, at every level, and its own bands win when it has them", async () => {
  const { saveBandAt, attackBandAt, effectiveSaves, effectiveAttack } = await import("../scripts/classes/registry.mjs");
  const save = (minLevel, maxLevel, n) => ({ minLevel, maxLevel, paralysis: n, death: n + 1, blast: n + 2, implements: n + 3, spells: n + 4 });
  const chassis = { type: CLASS_TYPE, name: "Chassis Class", system: { key: "fighter", saves: [save(1, 3, 12), save(4, 6, 10)], attack: [{ minLevel: 1, maxLevel: 3, throw: 10 }, { minLevel: 4, maxLevel: 6, throw: 8 }] } };
  const borrower = { type: CLASS_TYPE, name: "Borrowing Class", system: { key: "borrower", saveChassis: "fighter", attackChassis: "fighter", saves: [], attack: [] } };
  const own = { type: CLASS_TYPE, name: "Own Class", system: { key: "own", saveChassis: "fighter", attackChassis: "fighter", saves: [save(1, 9, 5)], attack: [{ minLevel: 1, maxLevel: 9, throw: 6 }] } };
  holding(globalThis.game, { items: [chassis, borrower, own] }, () => {
    for (const level of [1, 3, 4, 6]) {
      assert.deepEqual(saveBandAt(borrower, level), saveBandAt(chassis, level), `level ${level} save band`);
      assert.equal(attackBandAt(borrower, level).throw, attackBandAt(chassis, level).throw, `level ${level} attack throw`);
    }
    assert.equal(saveBandAt(borrower, 1).paralysis, 12);
    assert.equal(attackBandAt(borrower, 4).throw, 8);
    assert.equal(saveBandAt(borrower, 7), null, "past the chassis's last band the class has none");
    assert.equal(saveBandAt(own, 4).paralysis, 5, "a class's own band outranks the chassis");
    assert.equal(attackBandAt(own, 4).throw, 6);
    globalThis.game.items = [borrower];
    assert.deepEqual([effectiveSaves(borrower), effectiveAttack(borrower)], [[], []], "no chassis class held, nothing is lent");
    assert.equal(saveBandAt(borrower, 1), null);
    assert.equal(attackBandAt(borrower, 1), null);
  });
});

await atest("a class's templates are read from its table, the lowest band first, and a link whose template is gone still stands", async () => {
  const kit = { uuid: "Item.kit", name: "Eel catcher", img: "k.png", system: { itemList: [{ type: "ability", name: "Lantern Ward", quantity: 1, uuid: "Item.w" }] } };
  const results = [
    { id: "r2", range: [5, 9], name: "Gone kit", documentUuid: "Item.gone" },
    { id: "r1", range: [3, 4], name: "Old name", documentUuid: "Item.kit" },
    { id: "r3", range: [10, 10], name: "Plain words" },
  ];
  const docs = { "RollTable.t": { uuid: "RollTable.t", results }, "Item.kit": kit };
  await holding(globalThis, {
    foundry: { ...globalThis.foundry, utils: { ...globalThis.foundry?.utils, parseUuid: () => ({}) } },
    fromUuidSync: (uuid) => docs[uuid] ?? null,
    fromUuid: async (uuid) => {
      if (uuid === "Item.gone") throw new Error("no such shelf");
      return docs[uuid] ?? null;
    },
  }, async () => {
    const read = await kits.readTemplates({ system: { templateTable: "RollTable.t" } });
    assert.deepEqual(read.map(({ id, name, rollMin, rollMax }) => [id, name, rollMin, rollMax]), [["r1", "Eel catcher", 3, 4], ["r2", "Gone kit", 5, 9]]);
    assert.deepEqual([read[0].abilities[0].name, read[1].bundle], ["Lantern Ward", null]);
    assert.deepEqual(kits.legalTemplates(read, 4).map(({ id }) => id), ["r1"], "the rolled band and every lower one");
    assert.deepEqual(await kits.readTemplates({ system: { templateTable: "" } }), []);
  });
});

await atest("two classes printing one kit link one shared library: the plain base itself, one minted skin", async () => {
  const { fillTemplates, materializeTemplates } = await import("../scripts/classes/template-packages.mjs");
  const saved = { game: globalThis.game, foundry: globalThis.foundry, fromUuid: globalThis.fromUuid, fromUuidSync: globalThis.fromUuidSync, Item: globalThis.Item, RollTable: globalThis.RollTable };
  const merge = (a, b) => {
    for (const [k, v] of Object.entries(b ?? {})) {
      a[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(a[k] && typeof a[k] === "object" ? a[k] : {}, v) : v;
    }
    return a;
  };
  const world = [];
  const make = (data, uuid) => {
    const doc = { ...structuredClone(data), documentName: "Item", id: uuid.split(".", 2)[1], uuid, pack: null, toObject: () => structuredClone({ name: doc.name, type: doc.type, system: doc.system, flags: doc.flags, img: doc.img }) };
    Object.assign(doc, {
      isOwner: true,
      update: async (/** @type {object} */ patch) => {
        for (const [key, value] of Object.entries(patch)) setPath(doc, key, value);
        return doc;
      },
    });
    world.push(doc);
    return doc;
  };
  /** Core's own: the members of `from` that `like` has, all the way down. */
  /** @type {(from: Record<string, object>, like: Record<string, object>) => object} */
  const only = (from, like) => Object.fromEntries(Object.keys(like).filter((k) => k in from).map((k) => [k, like[k] && typeof like[k] === "object" && !Array.isArray(like[k]) ? only(/** @type {Record<string, object>} */ (from[k]), /** @type {Record<string, object>} */ (like[k])) : from[k]]));
  let serial = 0;
  const flaskBase = make({ name: "Kitshare flask", type: "item", system: { cost: 2 }, flags: {} }, "Item.flaskBase");
  make({ name: "Kitshare tunic", type: "item", system: { cost: 5 }, flags: {} }, "Item.tunicBase");
  const rows = (/** @type {object[]} */ items) => [{ name: "Kit", annotation: "Fenmark", rollMin: 3, rollMax: 18, abilities: [{ name: "Reed Sense", rank: 1 }], items, spells: [], gp: 5 }];
  const klass = (/** @type {string} */ name, /** @type {string} */ key, templatesAssumeIntBonus = 0) => ({
    uuid: `Item.${key}`,
    name,
    pack: null,
    isOwner: true,
    system: { key, templateTable: "", templatesAssumeIntBonus },
    async update(patch) {
      this.system.templateTable = patch["system.templateTable"];
    },
  });
  const classA = klass("Kitshare Class A", "kitsharea");
  const rowsA = rows([{ name: "kitshare flask", qty: 1 }, { ref: "uuid:Item.tunicBase", name: "mossy kitshare tunic", qty: 1 }]);
  const classB = klass("Kitshare Class B", "kitshareb", 1);
  const rowsB = rows([{ name: "3 kitshare flasks", qty: 3 }, { ref: "uuid:Item.tunicBase", name: "mossy kitshare tunic", qty: 1 }]);
  rowsB[0].abilities.push({ name: "Reed Sense", rank: 2 });
  globalThis.game = { user: { isGM: true, can: () => true }, items: world };
  globalThis.foundry = {
    ...saved.foundry,
    utils: { ...saved.foundry.utils, fromUuid: (uuid) => globalThis.fromUuid(uuid), parseUuid: () => ({}), filterObject: only, equals: isDeepStrictEqual, mergeObject: (a, b) => merge(a, b), randomID: () => `id${++serial}` },
  };
  globalThis.fromUuidSync = (uuid) => [...world, ...tables].find((d) => d.uuid === uuid) ?? null;
  globalThis.fromUuid = async (uuid) => globalThis.fromUuidSync(uuid);
  const written = [];
  globalThis.Item = {
    implementation: {
      create: async (data) => {
        const doc = make(data, `Item.${data._id ?? `made${++serial}`}`);
        written.push(doc);
        return doc;
      },
      createDocuments: async (list) => Promise.all(list.map((data) => globalThis.Item.implementation.create(data))),
    },
  };
  /** @type {{ uuid: string, results: { range: number[], documentUuid: string }[] }[]} */
  const tables = [];
  globalThis.RollTable = { implementation: { create: async (/** @type {{ results: { range: number[], documentUuid: string }[] }} */ data) => {
    const results = data.results.map((r, n) => ({ ...r, id: `r${n}` }));
    tables.push({ ...data, results, uuid: `RollTable.${tables.length}`, update: () => Promise.resolve() });
    return tables.at(-1);
  } } };
  const opts = (key) => ({ folder: `F.${key}`, sharedFolder: "F.shared", tableFolder: "F.tables" });
  const skins = () => world.filter((d) => d.flags?.["acks-extras"]?.templatePart?.kind === "gear");
  /** @typedef {{ classUuid: string, path: string, waiting: { kind: string, name: string, qty: number }[] }} KitFlag */
  /** @typedef {{ uuid: string, type: string, folder: string, system: { itemList: { uuid: string, quantity: number }[] }, flags: { "acks-extras": { startingTemplate: KitFlag, templatePart: { classUuid: string } } } }} KitDoc */
  const bundleOf = (/** @type {{ uuid: string }} */ cls) => /** @type {KitDoc} */ (/** @type {KitDoc[]} */ (world).find((d) => d.type === "bundle" && d.flags["acks-extras"].templatePart.classUuid === cls.uuid));
  try {
    const first = await materializeTemplates(/** @type {never} */ (classA), rowsA, opts("A"));
    const second = await materializeTemplates(/** @type {never} */ (classB), rowsB, opts("B"));
    assert.equal(skins().length, 1, "one skin for two classes");
    const [skin] = skins();
    assert.equal(skin.name, "Mossy Kitshare Tunic");
    assert.equal(skin.folder, "F.shared", "a shared part is filed in the shared folder");
    assert.deepEqual(Object.keys(skin.flags["acks-extras"].templatePart).sort(), ["base", "key", "kind"], "no class identity on a shared part");
    assert.ok(first.created.includes("Mossy Kitshare Tunic"));
    assert.ok(!second.created.includes("Mossy Kitshare Tunic"), "the second class mints nothing it can link");
    const [flaskA, tunicA] = bundleOf(classA).system.itemList;
    const [flaskB, tunicB] = bundleOf(classB).system.itemList;
    assert.equal(flaskA.uuid, flaskBase.uuid, "a plain entry links the base itself");
    assert.equal(flaskB.uuid, flaskBase.uuid, "a plural entry too");
    assert.equal(flaskB.quantity, 3, "the count rides the bundle row");
    assert.equal(tunicA.uuid, skin.uuid);
    assert.equal(tunicB.uuid, skin.uuid, "both bundles link the one skin");
    assert.equal(bundleOf(classA).folder, "F.A", "a bundle is filed with its class");
    const kit = bundleOf(classA).flags["acks-extras"].startingTemplate;
    assert.deepEqual([kit.classUuid, kit.path], [classA.uuid, "Fenmark"]);
    assert.deepEqual(kit.waiting.map(({ kind, name, qty }) => [kind, name, qty]), [["ability", "Reed Sense", 1], ["coin", "Gold", 5]], "what no document answers waits under its printed name");
    make({ name: "Reed Sense", type: "ability", system: {}, flags: {} }, "Item.sense");
    await fillTemplates(/** @type {never} */ (classA), opts("A"));
    assert.deepEqual(bundleOf(classA).flags["acks-extras"].startingTemplate.waiting.map(({ name }) => name), ["Gold"], "a name the library holds now is filled");
    assert.ok(bundleOf(classA).system.itemList.some(({ uuid }) => uuid === "Item.sense"));
    assert.deepEqual(tables.map(({ results }) => results.map(({ range, documentUuid }) => [range, documentUuid])), [[[[3, 18], bundleOf(classA).uuid]], [[[3, 18], bundleOf(classB).uuid]]], "each class's table links its own bundle at the printed band");
    await fillTemplates(/** @type {never} */ (classB), opts("B"));
    const { rows: ranked } = await kits.expandTemplate({ bundle: /** @type {never} */ (bundleOf(classB)) });
    const senses = ranked.filter(({ type }) => type === "ability");
    assert.deepEqual(senses.map(({ quantity, extra }) => [quantity, extra]), [[1, false], [1, true]], "listed again one rank higher it is one rank more, and only that one is the bonus's");
    assert.deepEqual(kits.applyShortfall(senses, { profs: 1, spells: 0 }).kept.map(({ quantity }) => quantity), [1], "a character without the bonus keeps the first rank");
    // The bonus's spell is the second of each list the class studies.
    const spellsOf = async (/** @type {string} */ key, /** @type {string[]} */ lists, /** @type {string[]} */ names) => {
      const studied = klass(`Kitshare ${key}`, key, 1);
      Object.assign(studied.system, { casting: lists.map((list) => ({ key: list, label: list, repertoire: "studious" })) });
      await materializeTemplates(/** @type {never} */ (studied), [{ ...rows([])[0], abilities: [], gp: 0, spells: names.map((name) => ({ name })) }], opts(key));
      const { rows: printed, waiting } = await kits.expandTemplate({ bundle: /** @type {never} */ (bundleOf(studied)) });
      return kits.applyShortfall([...printed, ...waiting], { profs: 0, spells: lists.length }).dropped;
    };
    const printed = ["Reedlight", "Eel charm", "Fen shroud", "Mudstep"];
    assert.deepEqual(await spellsOf("one", ["marsh"], printed), ["Eel charm"]);
    assert.deepEqual(await spellsOf("two", ["marsh", "tide"], printed), ["Eel charm", "Mudstep"], "names no spell stands for are shared out in their printed order");
    for (const [at, name] of printed.entries()) make({ name, type: "spell", system: { class: at % 2 ? "tide" : "marsh" }, flags: {} }, `Item.spell${at}`);
    assert.deepEqual(await spellsOf("three", ["marsh", "tide"], printed), ["Fen shroud", "Mudstep"], "a spell counts for the list it is on");
    const again = await materializeTemplates(/** @type {never} */ (classA), rowsA, opts("A"));
    assert.deepEqual(again.created, [], "a second pass makes nothing");
    assert.equal(again.relinked.length, 1, "it writes the template nobody edited again");
    assert.ok(bundleOf(classA).system.itemList.some(({ uuid }) => uuid === "Item.sense"));
    assert.equal(world.filter((d) => d.name === "Kitshare flask").length, 1, "the base is never copied");
    const kept = bundleOf(classA);
    Object.assign(kept, { flags: { ...kept.flags, "acks-extras": { ...kept.flags["acks-extras"], startingTemplate: { ...kit, path: "Saltreach" } } } });
    assert.deepEqual((await materializeTemplates(/** @type {never} */ (classA), rowsA, opts("A"))).skippedEdited, ["Kit"], "a template a Judge edited is left as it is");
    assert.equal(kits.kitOf(bundleOf(classA)).path, "Saltreach");
  } finally {
    Object.assign(globalThis, { game: saved.game, foundry: saved.foundry, fromUuid: saved.fromUuid, fromUuidSync: saved.fromUuidSync, Item: saved.Item, RollTable: saved.RollTable });
    for (const key of ["fromUuid", "Item", "RollTable"]) if (saved[key] === undefined) delete globalThis[key];
  }
});

await atest("package building loads the roll table shelf itself: the ready warm leaves it cold, and a cold shelf would hide a class's table", async () => {
  const { shelfMock, sourceDoc } = await import("./lib-shelf-mock.mjs");
  const { findSource, resolveBaseDoc, materializeTemplates } = await import("../scripts/classes/template-packages.mjs");
  const saved = { game: globalThis.game, CONFIG: globalThis.CONFIG, foundry: globalThis.foundry, Item: globalThis.Item, RollTable: globalThis.RollTable, fromUuid: globalThis.fromUuid, fromUuidSync: globalThis.fromUuidSync };
  const world = () => {
    const tablePart = { "acks-extras": { templatePart: { kind: "table", classKey: "kitx" } } };
    const items = shelfMock({ type: "Item", docs: [sourceDoc("base0", "Kitx base", "item")] });
    const tables = shelfMock({
      type: "RollTable",
      docs: [{ ...sourceDoc("tbl0", "Kitx table", "base"), flags: tablePart }, { ...sourceDoc("tbl1", "Someone else's table", "base"), flags: {} }],
    });
    globalThis.game = { user: { isGM: true, can: () => true }, items: [], tables: [], packs: [items, tables] };
    return { items, tables };
  };
  const klass = () => ({
    uuid: "Item.kitx",
    name: "Kitx",
    pack: null,
    isOwner: true,
    system: { key: "kitx", templateTable: "" },
    async update(patch) {
      this.system.templateTable = patch["system.templateTable"] ?? this.system.templateTable;
    },
  });
  globalThis.fromUuidSync = () => null;
  globalThis.fromUuid = async (uuid) => ({ uuid, results: [], flags: {} });
  globalThis.CONFIG = { ...saved.CONFIG, Item: { compendiumIndexFields: [] } };
  globalThis.foundry = { ...saved.foundry, utils: { ...saved.foundry.utils, fromUuid: async () => null, mergeObject: (a, b) => Object.assign(a, b) } };
  globalThis.Item = { implementation: { create: async (data) => ({ ...data, id: "made", uuid: "Item.made", name: data.name }) } };
  globalThis.RollTable = { implementation: { create: async () => ({ uuid: "RollTable.t" }) } };
  const built = klass();
  const printed = [{ name: "Kit", rollMin: 3, rollMax: 18, abilities: [], items: [{ name: "Nothing by this name", qty: 1 }], spells: [] }];
  try {
    for (const [label, run] of [
      ["findSource", () => findSource({ name: "Nothing by this name" })],
      ["resolveBaseDoc", () => resolveBaseDoc({ name: "Nothing by this name", ref: "" })],
      ["materializeTemplates", () => materializeTemplates(/** @type {never} */ (built), printed, { folder: "F.a", sharedFolder: "F.s", tableFolder: "F.t" })],
    ]) {
      const { items, tables } = world();
      assert.equal(tables.size, 0, `${label}: the roll table shelf starts cold`);
      await run();
      if (label === "materializeTemplates") assert.equal(built.system.templateTable, "Compendium.tbl0", "materialize finds the class's table on the shelf and adopts it");
      if (label === "materializeTemplates") assert.equal(tables.size, 2, `${label}: loads the roll table shelf whole before its first read`);
      else assert.equal(tables.size, 0, `${label}: reads only Items, so it leaves the roll table shelf cold`);
      assert.equal(items.size, 1, `${label}: loads the Item shelf whole before its first read`);
    }
  } finally {
    Object.assign(globalThis, saved);
    for (const key of ["Item", "RollTable", "fromUuid", "fromUuidSync"]) if (saved[key] === undefined) delete globalThis[key];
  }
});

/* ---------------------- the race of a class's name ------------------- */

const { raceOfCharacterClass } = await import("../scripts/classes/builder.mjs");

test("raceOfCharacterClass answers the race a class is bound to, human for a library class bound to none, and null for a name no class answers to", () => {
  const cls = (name, key, race) => ({ type: CLASS_TYPE, name, system: { key, race: "" }, flags: race ? { "acks-extras": { tongues: { race } } } : {} });
  holding(globalThis.game, { items: [cls("Axeman", "axeman", "Dwarf"), cls("Wanderer", "wanderer", "")] }, () => {
    assert.equal(raceOfCharacterClass("Axeman"), "dwarf", "the class's race key, lowercase");
    assert.equal(raceOfCharacterClass("axeman"), "dwarf", "by key as well as by name");
    assert.equal(raceOfCharacterClass("Wanderer"), "human", "a class bound to no race is a human one");
    assert.equal(raceOfCharacterClass("Stranger"), null, "a name no class answers to");
    assert.equal(raceOfCharacterClass(""), null);
  });
});

test("the tongues a character is owed: class, race, a bonus of Intellect, and abilities", () => {
  const from = { classLanguages: { granted: ["Quillish", null], count: 1 }, raceLanguages: { granted: ["Quillish", "Umber"], count: 2 } };
  const grant = languageGrant({ ...from, intMod: 2, fromAbilities: 4 });
  assert.deepEqual([grant.granted, grant.openSlots, grant.literacy], [["Quillish", "Umber"], 9, LITERACY.LITERATE]);
  const dull = languageGrant({ ...from, intMod: -2 });
  assert.deepEqual([dull.openSlots, dull.literacy], [3, LITERACY.ILLITERATE], "a penalty costs reading and no tongue");
  assert.equal(languageGrant({ intMod: 0 }).literacy, LITERACY.LITERATE);
  const ability = (/** @type {number} */ count) => ({ flags: { "acks-extras": { languageGrant: count } } });
  assert.equal(languagesFromAbilities(/** @type {never} */ ({ items: [ability(2), ability(2), ability(-1), {}] })), 4, "each rank buys its own");
  assert.deepEqual([wordPrefixMatch("Umber", ["Umber Low", "Umberic"]), wordPrefixMatch("Umber", ["Umber Low", "Umber High"])], ["Umber Low", null], "two that fit are not guessed between");
});

test("an added rank to an ability picked in the same window lands after the pick", () => {
  const [other, added, plain] = [{ ref: "b", adds: true }, { ref: "a", adds: true }, { ref: "a", adds: false }];
  assert.deepEqual(roundPicks([other, added, plain], ["a", null]), { before: [other, plain], after: [added] });
});

console.log(`test-classes: ${passed} assertion groups passed.`);
