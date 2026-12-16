// @ts-check
/**
 * The magic vocabulary — the enums the spell primitive, the cast engine and
 * the spell builder branch on. FOUNDRY-FREE and Node-importable, like
 * `vocab.mjs`, which re-exports everything here so consumers keep one import
 * path.
 *
 * Every family here names a MECHANISM this module implements: a stat-line
 * shape the importer parses a printed line onto, an axis of the builder's
 * tables, a branch of the cast engine. A list a reader picks from — schools,
 * elements, shades, components — is not here: it ships empty as an open
 * vocabulary family (`SELECTION_VOCAB_DOC` in `vocab.mjs`) and is filled from
 * the Judge's own book. See docs/magic/DECISIONS.md, "A code enum names a
 * mechanism; a pick-list ships empty".
 *
 * Each family is a descriptor map `{ key: { label } }`. The inline label is
 * the fallback; the label a window shows comes from
 * `lang/en.json` under `ACKS-LIB.enum.<family>.<key>`, where `<family>` is the
 * family's key in `MAGIC_VOCAB`. `tools/test-magic.mjs` walks every family
 * against the lang file in both directions, so a member without a key, or a
 * key without a member, fails offline. Adding a family means: declare it,
 * register it in `MAGIC_VOCAB`, add its keys to `lang/en.json`.
 */

/** The thirteen spell types (RR ch. 5 §V.6; JJ ch. 14) — the builder's table axis. */
export const SPELL_TYPES = Object.freeze({
  blast: { label: "Blast" },
  death: { label: "Death" },
  detection: { label: "Detection" },
  elemental: { label: "Elemental" },
  enchantment: { label: "Enchantment" },
  esoteric: { label: "Esoteric" },
  healing: { label: "Healing" },
  illusion: { label: "Illusion" },
  movement: { label: "Movement" },
  protection: { label: "Protection" },
  summoning: { label: "Summoning" },
  transmogrification: { label: "Transmogrification" },
  wall: { label: "Wall" },
});

/**
 * The shapes a printed range line takes (RR ch. 5 §V.8). The number on the
 * line is content and rides the spell's `value`; the shape says how to read it.
 */
export const RANGE_SHAPES = Object.freeze({
  self: { label: "Self" },
  touch: { label: "Touch" },
  touchOrDistance: { label: "Touch, or a distance" },
  distance: { label: "A distance" },
  distancePerLevel: { label: "A distance per caster level" },
  unlimited: { label: "Unlimited" },
  special: { label: "Special" },
});

/** The unit a range value is printed in. */
export const DISTANCE_UNITS = Object.freeze({
  feet: { label: "Feet" },
  miles: { label: "Miles" },
});

/**
 * The shapes a printed duration line takes (RR ch. 5 §V.8; JJ ch. 14 duration
 * rows). `fixed`, `perLevel`, `basePlusPerLevel` and `dice` read a value and a
 * `TIME_UNITS` unit; the concentration shapes read `CONCENTRATION_KINDS` for
 * whether the caster may move.
 */
export const DURATION_SHAPES = Object.freeze({
  instantaneous: { label: "Instantaneous" },
  fixed: { label: "A fixed time" },
  perLevel: { label: "A time per caster level" },
  basePlusPerLevel: { label: "A base time plus a time per caster level" },
  dice: { label: "A rolled time" },
  concentration: { label: "Concentration" },
  concentrationMax: { label: "Concentration, up to a maximum" },
  concentrationPlus: { label: "Concentration, plus a time after" },
  perpetual: { label: "Perpetual" },
  indefinite: { label: "Indefinite" },
  permanent: { label: "Permanent" },
  special: { label: "Special" },
});

/**
 * ACKS time units. An ACKS `turns` is the dungeon turn (`lib/time-unit.mjs`),
 * never a Foundry combat turn; the mapping onto Foundry's effect durations is the
 * cast engine's, not this table's.
 */
export const TIME_UNITS = Object.freeze({
  rounds: { label: "Rounds" },
  turns: { label: "Turns" },
  minutes: { label: "Minutes" },
  hours: { label: "Hours" },
  days: { label: "Days" },
  weeks: { label: "Weeks" },
  months: { label: "Months" },
  years: { label: "Years" },
});

/**
 * What concentrating costs the caster (RR ch. 5 §V.8 defined terms): mobile
 * concentration ends on an attack, a cast or a long move; stationary
 * concentration ends on any action but sustaining the spell.
 */
export const CONCENTRATION_KINDS = Object.freeze({
  mobile: { label: "Concentration" },
  stationary: { label: "Stationary concentration" },
});

/**
 * How long a casting takes (RR ch. 6). `round` is a spell cast from the
 * repertoire or a scroll; `action` is a spell-like ability or an implement;
 * `timed` reads a value and a `TIME_UNITS` unit (rituals, ceremonies, long
 * summonings).
 */
export const CASTING_TIME_SHAPES = Object.freeze({
  action: { label: "A combat action" },
  round: { label: "One round" },
  timed: { label: "A stated time" },
  special: { label: "Special" },
});

/**
 * What a spell is aimed at (RR ch. 5 §V.8 defined terms; JJ ch. 14 targeting
 * rows). `creature` and `object` read a count; `recipient` is a willing
 * target, which skips the attack throw and the save; `hdPool` reads a pool of
 * Hit Dice; `area` reads an `AREA_SHAPES` shape and its size.
 */
export const TARGET_MODELS = Object.freeze({
  self: { label: "The caster" },
  creature: { label: "Creatures" },
  recipient: { label: "Willing recipients" },
  hdPool: { label: "Creatures, by a pool of Hit Dice" },
  area: { label: "An area" },
  object: { label: "Objects" },
  structure: { label: "A structure" },
  special: { label: "Special" },
});

/** The geometries an area spell fills (JJ ch. 14 area rows; RR wall spells). */
export const AREA_SHAPES = Object.freeze({
  sphere: { label: "Sphere" },
  cone: { label: "Cone" },
  line: { label: "Line" },
  cube: { label: "Cube" },
  cylinder: { label: "Cylinder" },
  cloud: { label: "Cloud" },
  wall: { label: "Wall" },
  special: { label: "Special" },
});

/**
 * The measure a page prints an area's size in: a radius, a diameter, or a
 * length (which is read with a width). The figure rides the spell's
 * `target.area.size`; this says which one it is, so the extent is normalized
 * where it is used (`magic/cast-area.mjs`).
 */
export const AREA_MEASURES = Object.freeze({
  radius: { label: "Radius" },
  diameter: { label: "Diameter" },
  length: { label: "Length and width" },
});

/**
 * Which creatures a spell can affect — the RR ch. 5 §V.8 defined terms the
 * cast engine filters targets by. A spell lists the filters it applies; an
 * empty list affects any target.
 */
export const TARGET_FILTERS = Object.freeze({
  living: { label: "Living" },
  dead: { label: "Dead" },
  undead: { label: "Undead" },
  enchanted: { label: "Enchanted creatures" },
  humanoid: { label: "Humanoids" },
  animal: { label: "Animals" },
  plant: { label: "Plants" },
  object: { label: "Objects" },
  structure: { label: "Structures" },
  sapient: { label: "Sapient creatures" },
  ally: { label: "Allies" },
  enemy: { label: "Enemies" },
});

/** The saving-throw categories, in the acks system's own keys, plus none. */
export const SAVE_CATEGORIES = Object.freeze({
  none: { label: "No saving throw" },
  paralysis: { label: "Paralysis" },
  death: { label: "Death" },
  blast: { label: "Blast" },
  implements: { label: "Implements" },
  spell: { label: "Spells" },
});

/**
 * What a successful save does to the spell's effect. `none` marks a row no
 * saving throw governs: nothing is resisted and the whole effect applies.
 */
export const SAVE_EFFECTS = Object.freeze({
  none: { label: "No saving throw governs it" },
  negates: { label: "Negates the effect" },
  half: { label: "Halves the effect" },
  partial: { label: "Reduces the effect" },
  special: { label: "Special" },
});

/**
 * How a saving throw reaches a spell (`save.kind`): `save` is a throw the
 * recipient rolls, `attack` an attack throw the caster makes in its place,
 * `other` a number the spell derives (a target's score, an item's bonus) that
 * the Judge decides.
 */
export const SAVE_KINDS = Object.freeze({
  save: { label: "A saving throw" },
  attack: { label: "An attack throw" },
  other: { label: "Something else" },
});

/**
 * How an effect row reaches its target (`delivery`): `none` needs no throw, the
 * others need the caster to land an attack of that kind first.
 */
export const EFFECT_DELIVERIES = Object.freeze({
  none: { label: "No attack throw" },
  melee: { label: "Melee attack throw" },
  missile: { label: "Missile attack throw" },
});

/**
 * Whether a row is spent in the cast (`instant`), lasts as long as the spell
 * (`duration`), ends with the bearer's next turn (`nextTurn`) or after a
 * number of the bearer's rounds read from the page (`rounds`, with the row's
 * `rounds` formula) or until the bearer's following turn begins (`followingTurn`).
 */
export const EFFECT_LASTS = Object.freeze({
  instant: { label: "Once, at the cast" },
  duration: { label: "For the duration" },
  nextTurn: { label: "Until the bearer's next turn ends" },
  followingTurn: { label: "Until the bearer's following turn begins" },
  rounds: { label: "For a number of rounds" },
});

/**
 * Whether a row repeats while the spell lasts (`recur`): `eachRound` resolves
 * at the cast and again every round, `laterRounds` only from the round after.
 */
export const EFFECT_RECURRENCES = Object.freeze({
  none: { label: "Does not repeat" },
  eachRound: { label: "Each round" },
  laterRounds: { label: "Each later round" },
});

/** Whose turn a recurring row resolves on (`recurAt`). */
export const EFFECT_RECUR_MOMENTS = Object.freeze({
  casterTurn: { label: "On the caster's turn" },
  bearerStart: { label: "At the start of the bearer's turn" },
  bearerEnd: { label: "At the end of the bearer's turn" },
});

/**
 * What a recurring row asks of its bearer before it resolves (`recurSave`):
 * blank asks nothing; `row` is a saving throw whose pass ends the bearer's
 * record of the row, `cast` one whose pass ends the cast, `fail` one that
 * ends nothing and whose failure writes the row's conditions (a condition row
 * that recurs from the later rounds writes nothing at the cast but its anchor).
 */
export const EFFECT_RECUR_SAVES = Object.freeze({
  row: { label: "A pass ends this row" },
  cast: { label: "A pass ends the cast" },
  fail: { label: "A fail writes the condition" },
});

/** Who a recurring row resolves against (`recurTarget`): blank is its bearer, `pick` a target the caster picks each time. */
export const EFFECT_RECUR_TARGETS = Object.freeze({
  pick: { label: "A target the caster picks" },
});

/**
 * The `origin` of an effect row the importer wrote from a register extraction. A
 * repair replaces rows that carry it and keeps every other row; the row editor
 * clears it on any edit, which hands the row to the Judge.
 */
export const REGISTER_ORIGIN = "register";

/**
 * The shape of a register row's authored `key` (a module word). A row a Judge
 * adds is keyed `_` plus a random id, so it never matches.
 */
export const REGISTER_KEY = /^[a-z][A-Za-z0-9]*$/u;

/** What a `heal` effect restores — the heal executor's branch. */
export const HEAL_KINDS = Object.freeze({
  hitPoints: { label: "Hit points" },
  trauma: { label: "Trauma and lost limbs" },
  condition: { label: "A condition" },
  level: { label: "Drained levels" },
  life: { label: "Life" },
});

/** A summoned or commanded creature's disposition toward the caster. */
export const CONTROL_KINDS = Object.freeze({
  obedient: { label: "Obedient" },
  cooperative: { label: "Cooperative" },
  indifferent: { label: "Indifferent" },
  hostile: { label: "Hostile" },
  uncontrolled: { label: "Uncontrolled" },
});

/**
 * What becomes of a summons when its control ends (RR ch. 5, Summoning
 * Spells), the row key `controlEnd`: the creatures stay and their summoner
 * keeps no control, they are removed, or they turn hostile. A blank row, and a
 * summons with no row, reads as `stays`. Not `CONTROL_KINDS`, which is the
 * creature's disposition while the control lasts.
 */
export const CONTROL_ENDS = Object.freeze({
  stays: { label: "They stay" },
  gone: { label: "They go" },
  hostile: { label: "They turn hostile" },
});

/** The three summoning formats (RR ch. 5 §V.6) — how a summons resolves its creature. */
export const SUMMON_FORMATS = Object.freeze({
  calling: { label: "Calling" },
  conjuration: { label: "Conjuration" },
  summoning: { label: "Summoning" },
});

/**
 * How often a spell-like ability or an item power may be used. One
 * vocabulary for abilities, monster powers and item activation: the monsters
 * feature's `USAGE` is this table, and the importer's frequency scan emits
 * these keys. A `printed` member names a frequency the module acts on but
 * whose wording is the book's: its label is neutral, and a row carries the
 * phrase the importer read from the Judge's copy beside the key
 * (`printedFrequencyText`).
 */
export const SPELL_LIKE_FREQ = Object.freeze({
  atWill: { label: "At will" },
  perRound: { label: "Once per round" },
  perTurn: { label: "Once per turn" },
  printedFreq1: { label: "Printed frequency 1 (from the book)", printed: true },
  perHour: { label: "Once per hour" },
  printedFreq2: { label: "Printed frequency 2 (from the book)", printed: true },
  printedFreq3: { label: "Printed frequency 3 (from the book)", printed: true },
  perDay: { label: "Once per day" },
  perWeek: { label: "Once per week" },
  perMonth: { label: "Once per month" },
  perSeason: { label: "Once per season" },
  perYear: { label: "Once per year" },
  byLevel: { label: "By caster level (scheduled)" },
});

/**
 * Which imported corruption multiplier an invocation's cast uses (BTA pp.
 * 122-123), the spell's `corruption`. `none` adds no corruption; `creates` and
 * `souls` each name the multiplier the importer read for that source. A blank
 * reads as `none`.
 */
export const CORRUPTION_KINDS = Object.freeze({
  none: { label: "None" },
  creates: { label: "Creates" },
  souls: { label: "Souls" },
});

/**
 * Every magic family by the id its lang keys use: `ACKS-LIB.enum.<id>.<key>`.
 * `tools/test-magic.mjs` reads this to prove the lang file complete.
 */
export const MAGIC_VOCAB = Object.freeze({
  spellType: SPELL_TYPES,
  rangeShape: RANGE_SHAPES,
  distanceUnit: DISTANCE_UNITS,
  durationShape: DURATION_SHAPES,
  timeUnit: TIME_UNITS,
  concentrationKind: CONCENTRATION_KINDS,
  castingTimeShape: CASTING_TIME_SHAPES,
  targetModel: TARGET_MODELS,
  areaShape: AREA_SHAPES,
  areaMeasure: AREA_MEASURES,
  targetFilter: TARGET_FILTERS,
  saveCategory: SAVE_CATEGORIES,
  saveEffect: SAVE_EFFECTS,
  saveKind: SAVE_KINDS,
  effectDelivery: EFFECT_DELIVERIES,
  effectLasts: EFFECT_LASTS,
  effectRecur: EFFECT_RECURRENCES,
  effectRecurMoment: EFFECT_RECUR_MOMENTS,
  effectRecurSave: EFFECT_RECUR_SAVES,
  effectRecurTarget: EFFECT_RECUR_TARGETS,
  healKind: HEAL_KINDS,
  controlKind: CONTROL_KINDS,
  controlEnd: CONTROL_ENDS,
  summonFormat: SUMMON_FORMATS,
  spellLikeFreq: SPELL_LIKE_FREQ,
  corruptionKind: CORRUPTION_KINDS,
});

/** @typedef {Readonly<Record<string, {label: string, printed?: boolean} | undefined>>} Members  One family's descriptor map, read by an arbitrary key. */

/** @type {Readonly<Record<string, Members | undefined>>} */
const FAMILIES = MAGIC_VOCAB;

/**
 * The label a window shows for one member of a magic family: the lang string
 * when the running client has it, else the member's inline label, else the
 * key itself. Empty for a blank key. Safe under Node, where there is no
 * `game`.
 * @param {string} family   A key of `MAGIC_VOCAB`.
 * @param {string | number | null | undefined} key
 * @returns {string}
 */
export function vocabLabel(family, key) {
  if (key == null || key === "") return "";
  const full = `ACKS-LIB.enum.${family}.${key}`;
  /** @type {{has?: (id: string) => boolean, localize: (id: string) => string} | undefined} */
  const i18n = typeof game === "undefined" ? undefined : game.i18n;
  if (i18n?.has?.(full)) return i18n.localize(full);
  return FAMILIES[family]?.[key]?.label ?? `${key}`;
}

/**
 * The phrase to show for a frequency: the text the importer read from the
 * Judge's copy, when `key` is a `printed` member and the row holds one, else
 * "". A caller falls back to the member's label.
 * @param {string | null | undefined} key
 * @param {string | number | null | undefined} phrase
 * @returns {string}
 */
export function printedFrequencyText(key, phrase) {
  const member = key == null ? undefined : /** @type {Members} */ (SPELL_LIKE_FREQ)[key];
  return member?.printed ? String(phrase ?? "").trim() : "";
}

/**
 * `{ key: label }` for one magic family, labelled through `vocabLabel` — what a `<select>` renders.
 * @param {string} family   A key of `MAGIC_VOCAB`.
 * @returns {Record<string, string>}
 */
export function vocabChoices(family) {
  return Object.fromEntries(Object.keys(FAMILIES[family] ?? {}).map((k) => [k, vocabLabel(family, k)]));
}
