/**
 * Static rules data for ACKS II dungeon delves (exploration formations).
 * Sourced from the Revised Rulebook "Adventures" chapter (pp. 263–271), the
 * Judges Journal sequence of play (pp. 35–37), and the Dungeon Delves I/II
 * reference sheets. See the formation RULES.md on the local rules shelf for the exhaustive rules summary.
 *
 * All user-facing labels are localization keys resolved via game.i18n; see
 * lang/en.json.
 */

import { MODULE_ID } from "../lib/constants.mjs";
import { optTable } from "../lib/tables.mjs";
import { atRestFormation } from "./at-rest.mjs";
// The turn's length and its rounds are the module's own time unit, read
// through lib (`lib/time-unit.mjs`); nothing here states them.
export { MODULE_ID };

/** Flag on the party TokenDocument / party Actor pointing back at a formation. */
export const FLAG_FORMATION_ID = "formationId";

/** The hook a turn's wandering table fires once drawn, on the client that drew it, with `{formation, results, distance, base}`. */
export const ENCOUNTER_DRAWN = "acksExtras.encounterDrawn";
/** Called where a party comes into a city from outside it, with `{formationId, name, sceneId}`. */
export const CITY_REACHED = "acksExtras.cityReached";
/** The dedicated party actor sub-type (`party-actor.mjs`). */
export const PARTY_TYPE = `${MODULE_ID}.party`;
/** Flag on member actors while the party is winded (marker Active Effect id). */
export const WINDED_EFFECT_NAME = "Winded";

/** The registered document this feature's printed figures arrive in. */
export const FORMATION_DOC = "formation";

/**
 * One printed figure, or null when nothing is registered — the same shape
 * `flight.mjs` and `foraging.mjs` read.
 */
export const formationValue = (key) => optTable(FORMATION_DOC, key);

/**
 * Turns of exploration a party may spend before it owes a rest, or null when
 * the figure has not been imported — the clock then counts turns and asks for
 * no rest, because nothing here knows when one is due. The figure the
 * formation's party actor stores (`at-rest.mjs`), so reading it loads no table.
 * @param {unknown} formation the formation record, which names its party actor
 */
export const restInterval = (formation) => atRestFormation(formation, "restInterval");

/** World setting: whether the delve demands rests at all. */
export const SETTING_REST_REQUIRED = "restRequired";

/**
 * Whether the delve counts turns since the last rest, warns that one is due
 * and winds the party past the interval. Off, the clock still runs and a rest
 * turn still advances it; nothing counts toward a rest, announces one or
 * penalises its absence. An unregistered setting reads as on, which is the
 * default.
 */
export function restEnforced() {
  return globalThis.game?.settings?.get(MODULE_ID, SETTING_REST_REQUIRED) !== false;
}

/**
 * Whether the clock has reached the rest interval: rests are enforced, the
 * interval is imported and above zero, and the turns since the last rest have
 * come up to it. The party sheet's warning and the rest prompt both ask it; the
 * prompt adds its own gates (the mode, a fight, a move).
 * @param {{clock?: {turnsSinceRest?: number}} | null | undefined} formation the formation record, which names its party actor
 */
export function restDueFor(formation) {
  const interval = restInterval(formation);
  return restEnforced() && Number(interval) > 0 && (formation?.clock?.turnsSinceRest ?? 0) >= interval;
}

/**
 * User flag holding, per formation id, the rest-prompt key the user last
 * answered or closed: a scalar per party, so a write replaces and never merges.
 */
export const REST_PROMPT_FLAG = "restPrompt";

/**
 * What a party token is on the map. `order`: a one-cell head with the marching
 * column drawn behind it along the ground it walked. `fixed`: whatever size the
 * Judge gives it, with nothing drawn. Lights shine from the bearers' places in
 * the column in both.
 */
export const PARTY_TOKEN_SHAPES = Object.freeze(["order", "fixed"]);

/** World setting: the shape a party takes until its own sheet chooses one. */
export const SETTING_PARTY_TOKEN_SHAPE = "partyTokenShape";

/**
 * Token flag stamping the size the module last wrote, `{width, height}`. A
 * token whose size still matches it is the module's to resize; one a hand has
 * changed since is the Judge's.
 */
export const FLAG_PARTY_SIZE = "partySize";

/**
 * Token flag set the first time the environment sync reads a party token's
 * sight, after giving it sight where it had none. Sight a hand changes after
 * that is the Judge's.
 */
export const FLAG_PARTY_SIGHT = "partySight";

/**
 * Token flag holding the ground the party token walked, `{sceneId, points}`:
 * cell top-left corners from the head backward, bounded to the column's depth.
 */
export const FLAG_TRAIL = "trail";

/**
 * The registered document the delve's wandering-monster throw arrives in
 * (JJ p. 36). Four scalar tables, so an override of one leaves the rest
 * imported: `die`, the encounter throw's dice; `every`, the turns between
 * throws; `target`, the throw that meets a wandering monster; `distance`, the
 * dice of the encounter distance in feet; and `levelRate` (`importedLevelRate`),
 * the share the number appearing changes by per level step.
 */
export const DELVE_ENCOUNTER_DOC = "delveEncounters";

/** A stored figure as a positive whole number, or null. */
const positiveWhole = (value) => {
  const n = Number(value);
  return value != null && value !== "" && Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * A stored dice formula (`NdM`, or `NdM*K`), rebuilt from its integers, or
 * null: a Judge's override is free text, and nothing but dice reaches a roll.
 */
export const diceFormula = (value) => {
  const m = /^\s*(\d+)\s*d\s*(\d+)\s*(?:[*×x]\s*(\d+)\s*)?$/i.exec(String(value ?? ""));
  if (!m || !(Number(m[1]) > 0) || !(Number(m[2]) > 0)) return null;
  return m[3] && Number(m[3]) > 0 ? `${Number(m[1])}d${Number(m[2])}*${Number(m[3])}` : `${Number(m[1])}d${Number(m[2])}`;
};

/**
 * The imported delve throw, `{die, every, target, distance}`, each null where
 * nothing imported it.
 */
export function importedEncounterCadence() {
  const read = (key) => optTable(DELVE_ENCOUNTER_DOC, key);
  return {
    die: diceFormula(read("die")),
    every: positiveWhole(read("every")),
    target: positiveWhole(read("target")),
    distance: diceFormula(read("distance")),
  };
}

/**
 * The imported share by which a wandering table's number appearing changes
 * per step between the dungeon level and the table's monster level (JJ p. 36),
 * as a fraction above 0 and at most 1; null where nothing imported it or a
 * Judge's override is no such fraction. A Judge's override wins over the import.
 */
export function importedLevelRate() {
  const n = Number(optTable(DELVE_ENCOUNTER_DOC, "levelRate"));
  return Number.isFinite(n) && n > 0 && n <= 1 ? n : null;
}

/** Special formation roles (marching order itself is the member list order). */
export const ROLES = Object.freeze({
  MAPPER: "mapper",
  SCOUT: "scout",
  REARGUARD: "rearguard",
  POLE: "pole",
  NONCOMBATANT: "noncombatant",
  CARRIER: "carrier",
});

/** The roles in the order they are listed. */
export const ROLE_ORDER = Object.freeze([
  ROLES.SCOUT,
  ROLES.MAPPER,
  ROLES.POLE,
  ROLES.REARGUARD,
  ROLES.NONCOMBATANT,
  ROLES.CARRIER,
]);

/** The lang key of each role's label. */
export const ROLE_LABELS = Object.freeze({
  [ROLES.MAPPER]: "ACKS-FORMATION.role.mapper",
  [ROLES.SCOUT]: "ACKS-FORMATION.role.scout",
  [ROLES.REARGUARD]: "ACKS-FORMATION.role.rearguard",
  [ROLES.POLE]: "ACKS-FORMATION.role.pole",
  [ROLES.NONCOMBATANT]: "ACKS-FORMATION.role.noncombatant",
  [ROLES.CARRIER]: "ACKS-FORMATION.role.carrier",
});

/** The lang key of each role's hint. */
export const ROLE_HINTS = Object.freeze({
  [ROLES.MAPPER]: "ACKS-FORMATION.role.mapperHint",
  [ROLES.SCOUT]: "ACKS-FORMATION.role.scoutHint",
  [ROLES.REARGUARD]: "ACKS-FORMATION.role.rearguardHint",
  [ROLES.POLE]: "ACKS-FORMATION.role.poleHint",
  [ROLES.NONCOMBATANT]: "ACKS-FORMATION.role.noncombatantHint",
  [ROLES.CARRIER]: "ACKS-FORMATION.role.carrierHint",
});

/**
 * ACKS II saving throw keys (system: actor.system.saves[key].value), as the
 * released system spells them. See docs/formation/DECISIONS.md, "Save keys
 * track the RELEASED system, never the dev branch".
 */
export { RELEASED_SAVE_KEYS as SAVE_KEYS } from "../lib/actor-compat.mjs";

/*
 * Thief skill level ladders are read from the GM's own book, not shipped here.
 * See `ability-bridge.mjs` (`importedLadderFor`) for the lookup and
 * docs/formation/DECISIONS.md, "The ladders come from the GM's own book".
 */

/**
 * The ACKS light table lives in `lib/light.mjs`: a lone actor with a torch needs
 * it as much as a formation does. Re-exported so this feature's existing imports
 * keep reading it from one place.
 */
export { LIGHT_SOURCES, lightGear } from "../lib/light.mjs";

/** A pole probe needs the physical implement: a pole item or a polearm. */
export const POLE_ITEM_PATTERN = /\bpole\b|polearm|spear|pike|halberd|glaive|lance/i;

/**
 * The trap Item sub-type (declared in module.json `documentTypes.Item`).
 *
 * Named here rather than beside its data model because the trap CODE that is
 * Foundry-free — the wall geometry, the rules, the offline tests — needs to
 * recognise the type, and `data/trap-data.mjs` cannot be imported without
 * Foundry: its class extends a Foundry base at load time.
 */
export const TRAP_ITEM_TYPE = `${MODULE_ID}.trap`;

/** The Trap Zone RegionBehavior sub-type. Named here for the same reason. */
export const TRAP_ZONE_TYPE = `${MODULE_ID}.trapZone`;

/** The Region behavior sub-type of a stretch of sewer sludge. */
export const SLUDGE_BEHAVIOR_TYPE = `${MODULE_ID}.sludge`;

/** The Hazard Item sub-type: one obstacle or condition a place can carry, made by the import into the library's Item compendium. */
export const HAZARD_ITEM_TYPE = `${MODULE_ID}.hazard`;

/** The Item sub-type of a fight in the wilds. */
export const FIGHT_TYPE = `${MODULE_ID}.fight`;

/** The flag a door's ACKS state is kept under on its wall, beside Foundry's own door state. */
export const DOOR_FLAG = "door";

/** The Door Item sub-type: one kind of door, which a door on a map points at. */
export const DOOR_ITEM_TYPE = `${MODULE_ID}.door`;

/**
 * The implement each role needs before a character can take it up, in the
 * shape `grantGear` reads: one list both refuses the role without the gear
 * and, for a Judge who overrides, supplies what was missing. See
 * docs/formation/DECISIONS.md, "2026-08-03 — The mapper's kit is quill and
 * parchment, one hand each." (RR p. 266).
 */
export const ROLE_GEAR = Object.freeze({
  [ROLES.POLE]: Object.freeze([
    { pattern: POLE_ITEM_PATTERN, name: "Pole, Wooden", label: "ACKS-FORMATION.kit.pole" },
  ]),
  [ROLES.MAPPER]: Object.freeze([
    { pattern: /quill/i, name: "Quill, writing", label: "ACKS-FORMATION.kit.quill" },
    {
      pattern: /parchment|vellum|graph paper/i,
      name: "Parchment",
      label: "ACKS-FORMATION.kit.parchment",
      fallback: { system: { quantity: 1, weight6: 0 } },
    },
  ]),
});

/**
 * Roles whose kit is HELD rather than merely carried, and so costs hands for as
 * long as the role is held. Only mapping does: a pole is probed with and set
 * down again, while the mapper's quill and parchment stay in both hands — which
 * is what makes mapping and a drawn sword mutually exclusive.
 */
export const ROLE_HAND_COST = Object.freeze({
  [ROLES.MAPPER]: ROLE_GEAR[ROLES.MAPPER].length,
});

/**
 * Carrying a body: what the carried character weighs, and what share of
 * their kit is carried with them. See docs/formation/DECISIONS.md, "Three
 * printed figures leave the module; the rest are inventoried".
 *
 * @returns {{stone: number|null, gearShare: number|null}}
 */
export const carriedBody = () => ({
  stone: formationValue("carriedBodyStone"),
  gearShare: formationValue("carriedGearShare"),
});

/**
 * The name a hand-made food item carries when it has no imported identity and
 * no declaration: the WORD "ration", never a fragment of another ("Regeneration",
 * "Restoration"). [provisions.mjs](./provisions.mjs) `provisionOf` is the only
 * reader that applies it, and only as its last step.
 */
export const RATION_PATTERN = /\brations?\b/i;

/**
 * The name a hand-made water vessel carries with no identity and no
 * declaration: a waterskin or a canteen as words, never "holy water",
 * "Water Walking" or "Goatskin". Applied by `provisionOf` as its last step.
 */
export const WATER_PATTERN = /\b(?:water ?skins?|canteens?)\b/i;

/** The whole name of a hand-made barrel with no word of what it holds: "Barrel (20 gallon)", never "Barrel of ale" or "Barrel stave". */
export const BARREL_PATTERN = /^\s*(?:water )?barrels?\s*(?:\([^)]*\)\s*)?$/iu;

/** Default image used for the party token / party actor. */
export const DEFAULT_PARTY_IMAGE = "icons/environment/people/group.webp";

/**
 * User flag holding, per party actor id, whether the party sheet's panel is
 * hidden under its tab row. A viewing preference lives with the viewer: an
 * observer seat can hide the panel of a sheet it cannot edit.
 */
export const PANEL_FLAG = "partyPanel";

/* Exploration speed reads `actor.system.movementacks.exploration`, which the
   acks system computes. See docs/formation/DECISIONS.md, "Three printed
   figures leave the module; the rest are inventoried". */

/** The flag, under `flags.acks-extras`, of a place made as a party's base camp. */
export const PARTY_CAMP_FLAG = "partyCamp";

/** The language keys of the party's base. */
export const BASE_PREFIX = "ACKS-FORMATION.base";

/** The lang branch of a skirmish between platoons. */
export const SKIRMISH_PREFIX = "ACKS-FORMATION.skirmish";
