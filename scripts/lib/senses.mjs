// @ts-check
/**
 * What a creature can PERCEIVE — the one place ACKS senses are read, and the
 * one place they become Foundry token vision. Read raw from the Full Monster
 * Sheet stat block first, so this stays independent of feature load order;
 * falls back to a capability, then to item/effect names.
 */

import { hasCapability, holdsAbility } from "./capabilities.mjs";
import { DETECTION_MODES, STATUS_RUNNING, VISION_MODES } from "./perception.mjs";
import { conditionSet } from "./conditions.mjs";
import { engagementFeet } from "./distance-units.mjs";
import { citeOf, expectTables, getDoc, hasDoc, inHand } from "./tables.mjs";
import { storedWorldFigure } from "./rules/world-figure.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./capabilities.mjs").AbilityItem} AbilityItem */

/** @typedef {{name: string, disabled?: boolean, isSuppressed?: boolean}} SenseEffect  An active effect, as the name matcher reads it. */

/**
 * An actor, or a stand-in carrying only what the senses read of one.
 * @typedef {null | undefined | {
 *   items?: Iterable<AbilityItem>;
 *   effects?: Iterable<SenseEffect>;
 *   statuses?: Set<string> | string[];
 *   getFlag?(scope: string, key: string): unknown;
 *   allApplicableEffects?(): Iterable<SenseEffect>
 * }} SenseHolder
 */

/** @typedef {"lightless" | "shadowy" | "echolocation" | "mechTerrestrial" | "mechAerial" | "mechAquatic" | "mechWebbed"} SenseKey */

/** @typedef {{key: SenseKey, range: number | null, rangeSource: "stat" | "table"}} Sense  One sense an actor has, its range null where the figure is not imported. */

/** @typedef {{seesInDark: boolean, sightRange: number | null, rangeSource: "stat" | "table" | null, visionMode: string, detection: Record<string, number>, suppressed: boolean, blinded: boolean}} SenseProfile */

/** Re-exported so callers name a mode from the file that produced the profile. */
export { VISION_MODES, DETECTION_MODES };

/** The registered document the senses' printed figures arrive in. */
export const SENSES_DOC = "senses";
/** Its table holding Night Vision's indoor multiplier (MM p. 13): `{indoorFactor}`. */
export const NIGHT_VISION_TABLE = "nightVisionProse";
/** Its table holding the shadowy senses' radius (RR p. 265): `{shadowyReach}`, feet. */
export const SHADOWY_SENSES_TABLE = "shadowySensesProse";

/** Its table holding the reach a lightless vision has when the stat line records none (MM p. 392): `{defaultReach}`, feet. */
export const LIGHTLESS_DEFAULT_TABLE = "lightlessDefaultProse";

/** Declare the senses tables, so an import names them as missing until they land. */
export function declareSenseTables() {
  expectTables(SENSES_DOC, [NIGHT_VISION_TABLE, SHADOWY_SENSES_TABLE, LIGHTLESS_DEFAULT_TABLE]);
}

/** The id of the world figure that stores the three reaches (`senses-figure.mjs`). */
export const SENSES_FIGURE = "senseReach";

/** The setting of that figure, `worldFigureKey(SENSES_FIGURE)` written out. */
export const SETTING_SENSE_REACH = "figureSenseReach";

/** The figure's members, each with the table that holds it: `{member: tableId}`. */
const SENSE_TABLES = Object.freeze({
  indoorFactor: NIGHT_VISION_TABLE,
  shadowyReach: SHADOWY_SENSES_TABLE,
  defaultReach: LIGHTLESS_DEFAULT_TABLE,
});

/** @typedef {keyof typeof SENSE_TABLES} SenseMember */

/**
 * A stored or read figure as a positive number, or null for anything not read.
 * @param {unknown} value
 * @returns {number | null}
 */
function positiveSense(value) {
  const n = Number(value);
  return value != null && value !== "" && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * One member of the senses figure read from its table, or null where it is not imported. Reads a table, so it is for a caller with the table in hand (`senseTableFigures`).
 * @param {SenseMember} member
 * @returns {number | null}
 */
function senseTableFigure(member) {
  if (!hasDoc(SENSES_DOC)) return null;
  const table = getDoc(SENSES_DOC).tables?.[SENSE_TABLES[member]];
  return positiveSense(isRecord(table) ? table[member] : undefined);
}

/**
 * The three reaches read from the senses tables themselves, which the figure keeper stores: `{indoorFactor, shadowyReach, defaultReach}`, each null where not imported. A reader at rest reads the stored figure through `nightLightFactor` and its two siblings.
 * @returns {{indoorFactor: number | null, shadowyReach: number | null, defaultReach: number | null}}
 */
export function senseTableFigures() {
  return { indoorFactor: senseTableFigure("indoorFactor"), shadowyReach: senseTableFigure("shadowyReach"), defaultReach: senseTableFigure("defaultReach") };
}

/**
 * Whether the sense figures are known: the keeper has stored them, or every table is in hand to read them from (`inHand`, which starts no load). A writer derived from a sense figure writes nothing while this is false, since a null then means "not computed yet" and not "not imported".
 * @returns {boolean}
 */
export function senseFiguresKnown() {
  return Boolean(storedWorldFigure(SENSES_FIGURE)) || inHand(SENSES_DOC, Object.values(SENSE_TABLES));
}

/**
 * One member of the senses figure as a reader at rest reads it: the stored figure, else the table where it is in hand, else null.
 * @param {SenseMember} member
 * @returns {number | null}
 */
function senseFigure(member) {
  const stored = storedWorldFigure(SENSES_FIGURE);
  if (stored) return positiveSense(/** @type {Record<string, unknown>} */ (stored)[member]);
  return inHand(SENSES_DOC, [SENSE_TABLES[member]]) ? senseTableFigure(member) : null;
}

/**
 * The multiple Night Vision applies to the light that reaches its holder,
 * from the world's `senses` table (the Judge's override over the import), or
 * null when no figure is imported. Nothing is defaulted: with none, Night
 * Vision has no multiplied reach to give.
 * @returns {number | null}
 */
export function nightLightFactor() {
  return senseFigure("indoorFactor");
}

/**
 * The radius in feet the shadowy senses see out to, from the world's `senses`
 * table (the Judge's override over the import), or null when none is
 * imported: the sense is then present with no radius.
 * @returns {number | null}
 */
export function shadowySenseRange() {
  return senseFigure("shadowyReach");
}

/**
 * The reach in feet a dark sense has when the creature's own stat line records
 * none, from the world's `senses` table (the Judge's override over the import),
 * or null when none is imported: the sense is then present with no reach.
 * @returns {number | null}
 */
export function lightlessDefaultRange() {
  return senseFigure("defaultReach");
}

/** @typedef {"night"|"shadowy"|"lightless"} SenseName */

/** Each sense's table. */
const SENSE_CITE_TABLES = Object.freeze({ night: NIGHT_VISION_TABLE, shadowy: SHADOWY_SENSES_TABLE, lightless: LIGHTLESS_DEFAULT_TABLE });

/**
 * The page each senses table was read from, asked of the layers: what the figure keeper stores, keyed by sense. A table no layer holds starts its load (`citeOf`), so a reader at rest takes `senseCite`.
 * @returns {Record<SenseName, string | null>}
 */
export function senseTableCites() {
  return {
    night: citeOf(SENSES_DOC, NIGHT_VISION_TABLE),
    shadowy: citeOf(SENSES_DOC, SHADOWY_SENSES_TABLE),
    lightless: citeOf(SENSES_DOC, LIGHTLESS_DEFAULT_TABLE),
  };
}

/**
 * The page a senses table was read from, as the keeper stored it with the figure, or null when it is the Judge's own or nothing is registered. A figure not yet stored answers from the table where it is in hand; a cite read loads no table.
 * @param {SenseName} sense
 * @returns {string | null}
 */
export function senseCite(sense) {
  const stored = storedWorldFigure(SENSES_FIGURE);
  if (stored) {
    const cite = /** @type {{cites?: Record<string, unknown>}} */ (stored).cites?.[sense];
    return typeof cite === "string" ? cite : null;
  }
  return inHand(SENSES_DOC, [SENSE_CITE_TABLES[sense]]) ? citeOf(SENSES_DOC, SENSE_CITE_TABLES[sense]) : null;
}

/** The monsters feature's flag scope, holding the `MonsterExtras` stat block. */
const MONSTERS_ID = "acks-extras";
const FLAG_EXTRAS = "extras";

/** Sight without light, as a capability token (see `capabilities.mjs`). */
const CAP_LIGHTLESS = "kw:lightlessvision";

/**
 * Non-visual senses that substitute for sight in darkness (their "sight" counts
 * as dim light, MM p. 13): echolocation and the mechanoreception family. Acute
 * hearing/olfaction only aid surprise, so they do NOT count.
 */
const DARK_SENSES = new Set(["echolocation", "mechAerial", "mechAquatic", "mechTerrestrial", "mechWebbed"]);

/**
 * Name matchers for actors with no stat block and no declared capability,
 * split by range: the two ACKS senses do not reach equally far, so one
 * pattern per sense keeps the range distinguishable.
 */
const SHADOWY_PATTERN = /shadowy\s*sense/iu;
const LIGHTLESS_PATTERN = /lightless\s*vision|infravision|darkvision|dark\s*sight/iu;

/* -------------------------------------------- */
/*  Reading the sheet                           */
/* -------------------------------------------- */

/**
 * Does this stand-in read flags, as a document does?
 * @param {object | null | undefined} actor
 * @returns {actor is {getFlag(scope: string, key: string): unknown}}
 */
const readsFlags = (actor) => actor !== null && actor !== undefined && "getFlag" in actor && typeof actor.getFlag === "function";

/**
 * The monster's extended stat block, or null if it has no Full Monster Sheet.
 * Reads the flag off the document and touches nothing else global, so this file
 * stays importable by the offline tests.
 * @param {object | null | undefined} actor
 * @returns {Record<string, unknown> | null}
 */
export function getMonsterExtras(actor) {
  const extras = readsFlags(actor) ? actor.getFlag(MONSTERS_ID, FLAG_EXTRAS) : undefined;
  if (!isRecord(extras)) return null;
  return Object.keys(extras).length ? extras : null;
}

/**
 * A stat block's list field as an array, empty where it holds anything else.
 * @param {unknown} value
 * @returns {unknown[]}
 */
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * True if the actor carries any structured senses/vision data.
 * @param {Record<string, unknown>} extras
 * @returns {boolean}
 */
function hasSenseData(extras) {
  return listOf(extras["vision"]).length > 0 || listOf(extras["otherSenses"]).length > 0;
}

/**
 * Does an ability item (never gear) or an applying effect (enabled, not expired, not held back by wear) on this actor match `pattern` by name?
 * @param {SenseHolder} actor
 * @param {RegExp} pattern
 * @returns {boolean}
 */
function matchesByName(actor, pattern) {
  if (holdsAbility(actor, null, pattern)) return true;
  const effects = typeof actor?.allApplicableEffects === "function" ? actor.allApplicableEffects() : actor?.effects;
  for (const effect of effects ?? []) {
    if (effect.disabled || effect.isSuppressed === true) continue;
    if (pattern.test(effect.name)) return true;
  }
  return false;
}

/**
 * Can this actor operate without light? One reading of the sheet, shared with
 * token vision, so a creature is never blind to the movement rules and
 * sighted on canvas (or the reverse).
 * @param {SenseHolder} actor
 * @returns {boolean}
 */
export function canSeeInDark(actor) {
  return actor ? senseProfile(actor).seesInDark : false;
}

/* -------------------------------------------- */
/*  Foundry vision                              */
/* -------------------------------------------- */

/**
 * The condition that suppresses the shadowy senses (RULES §4: they fail
 * running or deafened). Mute does not suppress them, and the system maps
 * Foundry's silence status to Mute, so a creature in magical silence has them
 * only until its Judge sets Deafened. Magical darkness is enforced in
 * `perception.mjs` instead — a property of the ground, not the creature.
 */
const SHADOWY_SUPPRESSOR = "deafened";

/** The condition that takes a creature's sight away (RR 507-515). */
const BLINDING_CONDITION = "blinded";

/** The senses that are sight, which blindness switches off; the rest do not depend on the eyes. */
const SIGHT_SENSES = new Set(["lightless"]);

/**
 * Status ids currently on an actor, as a Set (empty for a plain object).
 * @param {SenseHolder} actor
 * @returns {Set<string>}
 */
function statusesOf(actor) {
  const statuses = actor?.statuses;
  if (statuses instanceof Set) return statuses;
  return new Set(Array.isArray(statuses) ? statuses : []);
}

/**
 * Which detection mode carries each ACKS sense, and which vision mode it looks
 * like. `perception.mjs` defines what those modes actually DO.
 */
const SENSE_MODES = Object.freeze({
  lightless: { detect: DETECTION_MODES.LIGHTLESS, vision: VISION_MODES.LIGHTLESS },
  shadowy: { detect: DETECTION_MODES.SHADOWY, vision: VISION_MODES.SHADOWY },
  echolocation: { detect: DETECTION_MODES.ECHOLOCATION, vision: VISION_MODES.ECHOLOCATION },
  mechTerrestrial: { detect: DETECTION_MODES.TREMOR, vision: VISION_MODES.ECHOLOCATION },
  mechAerial: { detect: DETECTION_MODES.MECHANORECEPTION, vision: VISION_MODES.ECHOLOCATION },
  mechAquatic: { detect: DETECTION_MODES.MECHANORECEPTION, vision: VISION_MODES.ECHOLOCATION },
  mechWebbed: { detect: DETECTION_MODES.MECHANORECEPTION, vision: VISION_MODES.ECHOLOCATION },
});

/**
 * Longest range first; a sense with no range (not imported) after every one that has one.
 * @param {Sense} a
 * @param {Sense} b
 * @returns {number}
 */
const byRange = (a, b) => (b.range ?? -1) - (a.range ?? -1);

/**
 * Is this a stat-block `otherSenses` type that stands in for sight in the dark?
 * @param {unknown} type
 * @returns {type is Exclude<SenseKey, "lightless" | "shadowy">}
 */
const isDarkSense = (type) => typeof type === "string" && DARK_SENSES.has(type);

/**
 * Every sense this actor has, as `[{ key, range, rangeSource }]`, longest first.
 * A range is null where it stands on a figure the world has not imported (the
 * shadowy radius, or the reach a dark sense takes when the stat line records
 * none): the creature still has the sense, with no radius to give it.
 * `rangeSource` is whose figure the range is: `"stat"` or `"table"`.
 * @param {SenseHolder} actor
 * @returns {Sense[]}
 */
function sensesOf(actor) {
  /** @type {Sense[]} */
  const found = [];
  const extras = getMonsterExtras(actor);
  if (extras && hasSenseData(extras)) {
    const vision = listOf(extras["vision"]);
    for (const mode of vision) {
      if (mode === "lightless") found.push(statSense("lightless", extras["lightlessRange"]));
    }
    for (const sense of listOf(extras["otherSenses"])) {
      if (isRecord(sense) && isDarkSense(sense["type"])) found.push(statSense(sense["type"], sense["range"]));
    }
    // Blind with nothing else recorded still navigates — it simply has no
    // number on its sheet, which is not the same as being helpless.
    if (!found.length && vision.includes("blind")) {
      found.push({ key: "shadowy", range: shadowySenseRange(), rangeSource: "table" });
    }
    return found.sort(byRange);
  }

  // No stat block: the capability register, then names. Shadowy senses are
  // checked first — the capability claims what the sense counts as, not how
  // far it reaches, so it never outranks a named shadowy-sense match alone.
  const shadowy = matchesByName(actor, SHADOWY_PATTERN);
  if (shadowy) found.push({ key: "shadowy", range: shadowySenseRange(), rangeSource: "table" });
  if (matchesByName(actor, LIGHTLESS_PATTERN) || (!shadowy && hasCapability(actor, CAP_LIGHTLESS))) {
    found.push({ key: "lightless", range: lightlessDefaultRange(), rangeSource: "table" });
  }
  return found.sort(byRange);
}

/**
 * A dark sense off a stat block, at its recorded reach or the senses table's default.
 * @param {SenseKey} key
 * @param {unknown} recorded
 * @returns {Sense}
 */
function statSense(key, recorded) {
  const own = Number(recorded);
  return own ? { key, range: own, rangeSource: "stat" } : { key, range: lightlessDefaultRange(), rangeSource: "table" };
}

/**
 * Is this sense switched off by a condition the creature is currently under?
 * @param {SenseKey} key
 * @param {Set<string>} statuses
 * @returns {boolean}
 */
function suppressed(key, statuses) {
  if (key !== "shadowy") return false;
  return statuses.has(STATUS_RUNNING) || conditionSet(statuses).has(SHADOWY_SUPPRESSOR);
}

/**
 * What Night Vision sees by `litBy` feet of light: nothing where none reaches, null where the multiple is not imported.
 * @param {number} litBy
 * @returns {number | null}
 */
function nightReach(litBy) {
  if (!(litBy > 0)) return 0;
  const factor = nightLightFactor();
  return factor === null ? null : factor * litBy;
}

/**
 * Does this creature's stat block record Night Vision?
 * @param {SenseHolder} actor
 * @returns {boolean}
 */
export function hasNightVision(actor) {
  return listOf(getMonsterExtras(actor)?.["vision"]).includes("night");
}

/**
 * How this actor's token should perceive:
 * `{ seesInDark, sightRange, rangeSource, visionMode, detection, suppressed, blinded }`.
 * `rangeSource` is null where the creature sees by no dark sense.
 *
 * While the creature holds Blinded (a condition that implies it counts) its
 * sight senses are gone, lightless vision and Night Vision, and `blinded` is
 * true: basic sight and light perception are off. The senses that are not
 * sight keep working under their own suppressors, touch is added to
 * `detection` at the engagement reach, and the view is the longest kept
 * sense's, or touch's own at that reach where none is kept or the longest is
 * shorter than a touch.
 *
 * A creature with several senses looks through its longest, and detects with
 * all of them at their own ranges.
 *
 * `sightRange` is null where the figure it stands on is not imported: the
 * shadowy senses' radius, the default reach of a dark sense whose stat line
 * records none, or Night Vision's multiple with light reaching the creature. A sense with no radius adds no detection range.
 *
 * @param {SenseHolder} actor
 * @param {object} [context]
 * @param {number} [context.litBy] the bright radius, in scene units, of the
 *   strongest light reaching this creature — the number Night Vision
 *   multiplies. Omitted (0) yields the total-dark reading.
 * @returns {SenseProfile}
 */
export function senseProfile(actor, { litBy = 0 } = {}) {
  const statuses = statusesOf(actor);
  const blinded = conditionSet(statuses).has(BLINDING_CONDITION);
  const senses = sensesOf(actor).filter((s) => !(blinded && SIGHT_SENSES.has(s.key)));
  const live = senses.filter((s) => !suppressed(s.key, statuses));
  const detection = detectionOf(live);

  if (blinded) return blindedProfile(live, senses.length > 0, detection);

  const best = live[0];
  if (!best) {
    // Night Vision multiplies nearby light and grants nothing of its own;
    // unlit means 0, and seesInDark stays false — that flag means "without
    // light at all". Light with no imported multiple has no multiplied reach.
    const night = hasNightVision(actor);
    return {
      seesInDark: false,
      sightRange: night ? nightReach(litBy) : 0,
      rangeSource: null,
      visionMode: night ? VISION_MODES.NIGHT : VISION_MODES.BASIC,
      detection,
      suppressed: senses.length > 0,
      blinded: false,
    };
  }

  return {
    seesInDark: true,
    sightRange: best.range,
    rangeSource: best.rangeSource,
    visionMode: SENSE_MODES[best.key].vision,
    detection,
    suppressed: false,
    blinded: false,
  };
}

/**
 * Each live sense's detection mode at its own range, the longest where two share a mode; a sense with no range adds none.
 * @param {Sense[]} live
 * @returns {Record<string, number>}
 */
function detectionOf(live) {
  /** @type {Record<string, number>} */
  const detection = {};
  for (const { key, range } of live) {
    const mode = SENSE_MODES[key].detect;
    if (range !== null) detection[mode] = Math.max(detection[mode] ?? 0, range);
  }
  return detection;
}

/**
 * The profile of a blinded creature: touch joins `detection` at the engagement reach, and the view is the longest kept sense's where it reaches a touch, else touch's own.
 * @param {Sense[]} live  The senses that survive blindness and their suppressors.
 * @param {boolean} anySense  Whether the creature had any sense before suppression.
 * @param {Record<string, number>} detection  The live senses' detection, added to.
 * @returns {SenseProfile}
 */
function blindedProfile(live, anySense, detection) {
  const touch = engagementFeet();
  detection[DETECTION_MODES.TOUCH] = touch;
  const first = live[0];
  const view = first && first.range !== null && first.range >= touch ? first : null;
  return {
    seesInDark: live.length > 0,
    sightRange: view ? view.range : touch,
    rangeSource: view ? view.rangeSource : null,
    visionMode: view ? SENSE_MODES[view.key].vision : VISION_MODES.BLINDED,
    detection,
    suppressed: anySense && !live.length,
    blinded: true,
  };
}
