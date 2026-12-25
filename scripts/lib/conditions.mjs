// @ts-check
/**
 * Conditions: the catalogue, and the math it performs. The catalogue is
 * Appendix B (RR 507-515) and the states a combatant declares or takes up in a
 * round (RR 291-303): readied, delayed, casting, defending, countercharging,
 * in cover, retreating, withdrawing.
 *
 * What ships is the PROCEDURE — which conditions exist, what each carries with
 * it, what it takes away, which rolls it reaches, whose roll that is, and how
 * two of them combine. Every size is printed: it arrives through the
 * `conditions` registered document and is read here by slot name, from the
 * rows each condition's own effect stores (`condition-figures.mjs`), so a roll
 * reads its figures from the creature and no table. A slot nothing stored
 * contributes nothing and is reported in `unpriced`, so an unimported world
 * toggles conditions and applies no invented figure.
 *
 * A figure the system's own condition Active Effect applies (the eleven that
 * carry `system.changes` in `CONFIG.ACKS.conditions`) has no row here: that
 * effect applies it, and the module reads it only where the effect does not
 * reach (`conditionSteps`, `roll-mods.mjs`).
 *
 * A creature either has a condition or does not (RR 507): every reader here
 * takes the SET of a creature's conditions, closed under `implies`, so two
 * effects naming one condition count once. The exceptions are the rows marked
 * `per`, where the rule itself counts causes.
 *
 * Foundry-free: the status-effect registration and the roll seams are
 * `status-effects.mjs`. A condition's name is read from `globalThis` at the
 * call (`conditionNameKey`, `conditionLabel`), as the figures it reads are.
 */
import { MODULE_ID, LANG_PREFIX, STATUS_LATCHED, STATUS_NONLETHAL, STATUS_RUNNING, STATUS_SWALLOWED, STATUS_TEMPORARY } from "./constants.mjs";
import { itemCite } from "./library.mjs";
import { ensure, optTable } from "./tables.mjs";
import { figureValuesOf } from "./condition-figure-keys.mjs";
import { numOrNull } from "./util.mjs";
import { getPath } from "./dotted-path.mjs";
import { foldName, matchProficiency } from "./name-match.mjs";

/** The registered document the modifier sizes are read from. */
export const CONDITIONS_DOC = "conditions";

/** That document's one table: `{ <condition>: { <slot>: figure } }`. */
export const CONDITIONS_TABLE = "modifiers";

/**
 * What a condition can take away. `act` is every action at once; the rest are
 * the single things a rule withholds while leaving the others.
 */
export const ACTS = Object.freeze([
  "act",
  "attack",
  "missile",
  "cast",
  "move",
  "speak",
  "run",
  "charge",
  "forceMarch",
  "naturalHealing",
]);

/** The three ways an attack throw is made, as a modifier's `scope` names them. */
export const ATTACK_KINDS = Object.freeze(["melee", "missile", "thrown"]);

/** The system's saving throws, by the key each is stored and rolled under, as a modifier's `saves` names them. */
export const SAVE_KINDS = Object.freeze(["death", "implements", "paralysis", "blast", "spell"]);

/**
 * What can take a state away before it ends: the creature takes damage, fails
 * a saving throw, is moved when it is not its turn to move, or is attacked,
 * whether or not the attack hits.
 */
export const LOSSES = Object.freeze(["damage", "save", "moved", "attacked"]);

const MELEE = Object.freeze(["melee"]);
const THROWN = Object.freeze(["thrown"]);
const MISSILE = Object.freeze(["missile"]);
const MISSILE_THROWN = Object.freeze(["missile", "thrown"]);
const BLAST = Object.freeze(["blast"]);
const HURT_OR_FAILED = Object.freeze(["damage", "save"]);
/** The slots a `castFail` reads: the die's size and the highest result on which the spell fails. */
const CAST_FAIL_DIE = "failDie";
const CAST_FAIL_EDGE = "failEdge";
/** The slots of the missed prayer or study that brings the condition: the days that may be missed, and in how many. */
const STUDY_MISSED = "missedDays";
const STUDY_WITHIN = "missedWithin";
const CAST_FAIL_DIVINE = Object.freeze({ kind: "divine", die: CAST_FAIL_DIE, edge: CAST_FAIL_EDGE, missed: STUDY_MISSED, within: STUDY_WITHIN, raw: "disfavoredProse" });
const CAST_FAIL_ARCANE = Object.freeze({ kind: "arcane", die: CAST_FAIL_DIE, edge: CAST_FAIL_EDGE, missed: STUDY_MISSED, within: STUDY_WITHIN, raw: "forgetfulProse" });

/**
 * One row per roll a condition reaches.
 *
 *  - `on`     the roll: `attack`, `damage`, `ac`, `save`, `throw`, `morale`,
 *             `surprise`, or the multipliers `damageFactor` / `speedFactor`.
 *  - `slot`   the figure's key in the registered row.
 *  - `side`   `against` when the figure belongs to whoever attacks the
 *             creature; absent when it is the creature's own roll.
 *  - `scope`  the attack kinds it reaches; absent for all three. On an `ac`
 *             row, the kinds of attack the figure stands against.
 *  - `saves`  the saving throws a `save` row reaches; absent for all of them.
 *  - `per`    `stack` multiplies by the number of causes, `extraCause` by the
 *             causes past the first.
 *  - `when`   `source`: only against what imposed the condition. `shield`:
 *             only for a creature known to hold an equipped shield (`shieldOf`);
 *             known not to, the row is left out, and unknown, it is returned as
 *             pending. Any other value names a circumstance no roll can see
 *             (`fear`, `sight`, `voice`) and is returned as pending rather than
 *             applied.
 *  - `unless` a condition that supersedes this row: on the same creature,
 *             or on whoever gave the creature the state.
 *
 * @param {string} on
 * @param {string} slot
 * @param {Omit<ConditionMod, "on" | "slot">} [extra]
 * @returns {Readonly<ConditionMod>}
 */
const row = (on, slot, extra = {}) => Object.freeze({ on, slot, ...extra });

/** @typedef {"melee"|"missile"|"thrown"} AttackKind */

/**
 * One `row` of a condition's `mods`.
 * @typedef {object} ConditionMod
 * @property {string} on
 * @property {string} slot
 * @property {"against"} [side]
 * @property {readonly string[]} [scope]
 * @property {readonly string[]} [saves]
 * @property {"stack"|"extraCause"} [per]
 * @property {string} [when]
 * @property {string} [unless]
 */

/**
 * A condition's `castFail` spec.
 * @typedef {object} CastFailSpec
 * @property {string} kind
 * @property {string} die
 * @property {string} edge
 * @property {string} missed
 * @property {string} within
 * @property {string} raw
 */

/**
 * One catalogue row, by the fields documented on `CONDITIONS`.
 * @typedef {object} Condition
 * @property {string} [img]
 * @property {boolean} [state]
 * @property {readonly string[]} [implies]
 * @property {readonly string[]} [forbids]
 * @property {readonly string[]} [shuts]
 * @property {string} [exposes]
 * @property {"turn"|"combat"} [ends]
 * @property {boolean} [given]
 * @property {readonly string[]} [lost]
 * @property {readonly string[]} [spent]
 * @property {readonly string[]} [shields]
 * @property {readonly string[]} [autoHit]
 * @property {boolean} [noMorale]
 * @property {Readonly<CastFailSpec>} [castFail]
 * @property {readonly Readonly<ConditionMod>[]} [mods]
 */

/**
 * The conditions, keyed by status id. An id the system ships in
 * `CONFIG.ACKS.conditions` or `combatStates` takes the system's name and icon,
 * so its row carries no `img` (`conditionNameKey`,
 * `conditionLabel`); `surprised`, `slumbering`, `readied` and `delayed` are the
 * system's own ids for the same four, so the system's tracker and this
 * catalogue mark one thing. A row for an id the system does not ship carries
 * its own `img`, and a lang name of the module's own
 * (`conditionNameKey`).
 *
 *  - `img`      the icon of a row the system does not ship.
 *  - `state`    the palette files it under States rather than Conditions:
 *               a posture, a cover or a mark the weather leaves, not an
 *               Appendix B entry.
 *  - `implies`  conditions the creature also has while it has this one.
 *  - `forbids`  members of `ACTS`.
 *  - `shuts`    conditions this one makes the creature immune to.
 *  - `exposes`  a condition the creature's TARGET counts as having.
 *  - `ends`     `turn` (the creature's next initiative) or `combat` — when
 *               the tracker lifts it. The system lifts `surprised` itself.
 *  - `given`    another combatant can give the creature the state: it then
 *               ends at the giver's next initiative, not the creature's.
 *  - `lost`     members of `LOSSES` that take the state away early.
 *  - `spent`    the creature's own deeds, `attack` and `moved`, after which
 *               the state ends with its turn.
 *  - `shields`  attack kinds that cannot be made against the creature.
 *  - `autoHit`  attack kinds that need no throw against it, from an attacker
 *               its size or larger.
 *  - `noMorale` the creature never checks morale.
 *  - `castFail` a throw the creature makes when it casts, on which the spell
 *             can fail: `{kind, die, edge}`. `kind` is the magic kind of the
 *             casts it reaches (`divine`, `arcane`); `die` and `edge` are the
 *             slots of the registered row that hold the die's size and the
 *             highest result on which the spell fails (`castFailOf`); `raw`
 *             is the importer's raw table the two are read from, whose
 *             recorded page is the figures' page.
 *
 * @type {Readonly<Record<string, Readonly<Condition>>>}
 */
export const CONDITIONS = Object.freeze({
  "beholding": {},
  "berserk": {
    shuts: ["cowering", "faltering", "frightened"],
    noMorale: true,
    ends: "combat",
    // The melee and missile throws are core's Active Effect; the thrown throw is the module's.
    mods: [row("attack", "attack", { scope: THROWN })],
  },
  "bewitched": {},
  "blessed": {
    mods: [row("morale", "all"), row("save", "all", { when: "fear" })],
  },
  "blinded": {
    shuts: ["beholding"],
    forbids: ["missile"],
    mods: [
      row("surprise", "surprise"),
      row("throw", "proficiency", { when: "sight" }),
      row("speedFactor", "speedFactor"),
    ],
  },
  "burning": {},
  "captured": { img: "icons/svg/padlock.svg", state: true, noMorale: true, forbids: ["attack", "cast"] },
  // A spell declared before initiative (RR 291, 293). Declaring one ends what
  // a Defend action gave (RR 294), which is the `unless` on those rows.
  "casting": { img: "icons/svg/book.svg", state: true, ends: "turn", lost: HURT_OR_FAILED },
  "charging": { implies: ["disordered"], ends: "turn" },
  "choking": { forbids: ["act", "speak"] },
  "clambering": {
    exposes: "vulnerable",
    mods: [row("attack", "attack", { when: "source" }), row("attack", "against", { side: "against", when: "source" })],
  },
  "concentrating": { lost: HURT_OR_FAILED },
  "concentrating-and-stationary": { lost: HURT_OR_FAILED },
  // A readied attack made against a charge (RR 295). It leaves its maker
  // Disordered, whose Armor Class figure is the system's effect.
  "countercharging": {
    img: "icons/svg/jump.svg",
    state: true,
    implies: ["disordered"],
    ends: "turn",
    mods: [row("attack", "attack")],
  },
  // Cover comes in two grades (RR 297, 303); the chest-high grade supersedes the waist-high.
  "cover-waist-high": {
    img: "icons/svg/wall-direction.svg",
    state: true,
    mods: [
      row("attack", "against", { side: "against", scope: MISSILE_THROWN, unless: "cover-chest-high" }),
      row("save", "blast", { saves: BLAST, unless: "cover-chest-high" }),
    ],
  },
  "cover-chest-high": {
    img: "icons/svg/castle.svg",
    state: true,
    mods: [row("attack", "against", { side: "against", scope: MISSILE_THROWN }), row("save", "blast", { saves: BLAST })],
  },
  "cowering": { implies: ["vulnerable"], forbids: ["act"] },
  "deafened": {
    mods: [row("surprise", "surprise"), row("throw", "proficiency", { when: "voice" })],
  },
  // The Defend action (RR 294), on whoever it protects: the defender, or the
  // ally it stands beside. The melee figure is the action's own; the other
  // three wait on a shield, read at the roll (`shieldOf`).
  "defending": {
    img: "icons/svg/tower.svg",
    state: true,
    ends: "turn",
    given: true,
    mods: [
      row("ac", "melee", { scope: MELEE, unless: "casting" }),
      row("ac", "thrown", { scope: THROWN, when: "shield", unless: "casting" }),
      row("ac", "missile", { scope: MISSILE, when: "shield", unless: "casting" }),
      row("save", "blast", { saves: BLAST, when: "shield", unless: "casting" }),
    ],
  },
  "dehydrated": { forbids: ["forceMarch", "naturalHealing"] },
  // Holding an initiative for later in the round (RR 292). The system's
  // tracker sets and clears it.
  "delayed": {},
  // `diseased` and `frostbitten` are marks the weather leaves (RR 277-279), not
  // Appendix B entries: they carry no figures and forbid nothing, and name a
  // body the Judge resolves from the book.
  "diseased": { img: "icons/svg/pill.svg", state: true },
  "disfavored": { castFail: CAST_FAIL_DIVINE },
  "disordered": { ends: "turn" },
  "dominated": {},
  "drowning": { implies: ["vulnerable"], forbids: ["act"] },
  "enervated": {},
  "engaged": { forbids: ["charge"] },
  "enlarged": { mods: [row("attack", "attack", { scope: MELEE })] },
  "enslaved": {},
  "enthralled": { forbids: ["attack", "cast", "speak"] },
  "faltering": {
    mods: [
      row("attack", "all", { when: "source" }),
      row("throw", "all", { when: "source" }),
      row("save", "all", { when: "source" }),
    ],
  },
  "fatigued": {
    mods: [
      row("attack", "all", { per: "stack" }),
      row("throw", "all", { per: "stack" }),
      row("save", "all", { per: "stack" }),
      row("damage", "all", { per: "stack" }),
    ],
  },
  // The bonus for attacking a flanked creature is the system's own: the attack
  // dialog's direction choice carries it, so the status marks the state and
  // puts no row of its own on the throw.
  "flanked": {},
  "forgetful": { castFail: CAST_FAIL_ARCANE },
  // The deeper fear stands in place of the lesser (MM p. 18).
  "frightened": { shuts: ["faltering"], forbids: ["attack", "cast", "speak"] },
  "frostbitten": { img: "icons/svg/frozen.svg", state: true },
  "grabbed": { implies: ["vulnerable"], forbids: ["attack", "cast", "move"] },
  "helpless": { implies: ["vulnerable"], forbids: ["act"], autoHit: MELEE },
  "hidden": {
    shields: ["missile", "thrown"],
    mods: [row("attack", "against", { side: "against", scope: MELEE })],
    spent: ["attack", "moved"],
  },
  "hungry": {
    mods: [row("throw", "all")],
  },
  "hypothermic": { forbids: ["forceMarch", "naturalHealing"] },
  "immune": { img: "icons/svg/shield.svg" },
  "incapacitated": {
    forbids: ["attack", "cast", "run", "forceMarch"],
    mods: [row("speedFactor", "speedFactor")],
  },
  "infuriated": { shuts: ["cowering", "frightened"], noMorale: true, forbids: ["speak"] },
  "inspired": {
    mods: [row("morale", "all"), row("save", "all", { when: "fear" })],
  },
  // Fastened onto, or swallowed whole (MM p. 21): the record's origin names the creature that did it, which `strike-turns.mjs` reads.
  [STATUS_LATCHED]: { img: "icons/svg/blood.svg", state: true },
  [STATUS_SWALLOWED]: { img: "icons/svg/stoned.svg", state: true },
  "mad": {},
  "mesmerized": { implies: ["mute"], forbids: ["act"] },
  "mute": { forbids: ["speak", "cast"] },
  // Nonlethal damage carried (RR 301): the stacks are how much, written with the hit points (`hp.mjs`).
  [STATUS_NONLETHAL]: { img: "icons/svg/daze.svg", state: true },
  // Temporary hit points: the stacks are how many are left (`temporary-hp.mjs`).
  [STATUS_TEMPORARY]: { img: "icons/svg/regen.svg", state: true },
  "paralyzed": { implies: ["helpless", "mute"] },
  "petrified": { implies: ["helpless"] },
  "prone": { implies: ["vulnerable"], forbids: ["run", "charge"] },
  "queasy": {
    mods: [row("throw", "all")],
  },
  // An action held for a trigger (RR 295): it lasts until the creature's own
  // initiative comes round again.
  "readied": { ends: "turn", lost: ["damage", "save", "moved"] },
  "resistant": { img: "icons/svg/mage-shield.svg" },
  "restrained": {
    implies: ["vulnerable"],
    forbids: ["move"],
    mods: [row("attack", "perCause", { per: "extraCause" })],
  },
  // The two defensive movements, declared before initiative (RR 291, 293-294).
  "retreating": { img: "icons/svg/door-exit.svg", state: true, implies: ["disordered"], ends: "turn" },
  // A run (RR 293): the senses and the darkness read its id. `run-mark.mjs` sets it from a move in a fight.
  [STATUS_RUNNING]: { img: "icons/svg/wingfoot.svg", state: true, implies: ["disordered"], ends: "turn" },
  "shaken": {
    mods: [row("morale", "all"), row("save", "all", { when: "fear" })],
  },
  "shrunk": {
    mods: [row("attack", "attack", { scope: MELEE }), row("damageFactor", "damageFactor")],
  },
  "slumbering": {
    implies: ["helpless", "blinded", "deafened", "mute"],
    lost: ["attacked", "damage", "moved"],
  },
  // A coup de grace makes no attack throw, so it spends nothing here (RR 284).
  "sneaking": { spent: ["attack"] },
  "starving": {
    implies: ["hungry"],
    forbids: ["forceMarch", "naturalHealing"],
  },
  "stuck": { implies: ["vulnerable"], forbids: ["attack", "cast", "move"] },
  // A subjacent target's modifier is the attack dialog's own checkbox, as the
  // flank's bonus is its direction choice.
  "subjacent": { img: "icons/svg/mountain.svg" },
  "surprised": {
    implies: ["vulnerable"],
    forbids: ["act"],
  },
  "surrendered": { img: "icons/svg/downgrade.svg", state: true, noMorale: true, forbids: ["attack", "cast"] },
  "unconscious": {
    implies: ["helpless", "blinded", "deafened", "mute"],
  },
  "underfed": {
    implies: ["hungry"],
    forbids: ["forceMarch", "naturalHealing"],
  },
  "vexed": {},
  "vomiting": { forbids: ["act", "speak"] },
  "vulnerable": {
    mods: [row("attack", "against", { side: "against" })],
  },
  "webbed": {
    implies: ["vulnerable"],
    forbids: ["move"],
    mods: [row("attack", "perCause", { per: "extraCause" })],
  },
  "winded": { forbids: ["run", "charge"] },
  "withdrawing": { img: "icons/svg/door-open-outline.svg", state: true, ends: "turn" },
  "wrestled": { implies: ["vulnerable"], forbids: ["attack", "cast", "move"] },
});

/** Every condition key, in catalogue order. */
export const CONDITION_IDS = Object.freeze(Object.keys(CONDITIONS));

/**
 * The id of the conditions-catalogue entry a printed word names, or null. A
 * word that is an id answers it; then an exact fold of an id, the
 * first in catalogue order; then the inflection fold of `matchProficiency`,
 * which answers only when exactly one entry qualifies. An id folds to the
 * printed name, and the localized name is never read: a printed word is matched
 * with no lang loaded. A word no entry answers, or
 * that two answer inflected, gets null: the caller writes nothing on a guess.
 *
 * @param {string | number | null | undefined} word
 * @returns {string | null}
 */
export function matchCondition(word) {
  const raw = String(word ?? "").trim();
  if (Object.hasOwn(CONDITIONS, raw)) return raw;
  const target = foldName(raw);
  if (!target) return null;
  const exact = CONDITION_IDS.find((id) => foldName(id) === target);
  if (exact) return exact;
  const hits = CONDITION_IDS.filter((id) => matchProficiency(raw, [{ name: id }]));
  return hits.length === 1 ? (hits[0] ?? null) : null;
}

/**
 * The circumstance words the catalogue's rows wait on (`when`), read off the
 * rows themselves: the ones no roll can see (`fear`, `sight`, `voice`), never
 * the two a roll settles by itself (`source`, `shield`). A caller that knows it
 * is making a throw under one names it (`saveSpec`'s `circumstances`).
 */
export const CIRCUMSTANCES = Object.freeze([
  ...new Set(
    Object.values(CONDITIONS)
      .flatMap((condition) => (condition.mods ?? []).flatMap((mod) => (mod.when ? [mod.when] : [])))
      .filter((when) => when !== "source" && when !== "shield"),
  ),
]);

/**
 * The circumstance word a printed word names, or null: a word folds to letters
 * only and must equal a `CIRCUMSTANCES` word. No inflection and no near match,
 * so a word that is not one writes nothing on a guess.
 *
 * @param {string | number | null | undefined} word
 * @returns {string | null}
 */
export function circumstanceOf(word) {
  const folded = String(word ?? "").toLowerCase().replaceAll(/[^a-z]/gu, "");
  return CIRCUMSTANCES.find((circumstance) => circumstance.toLowerCase() === folded) ?? null;
}

/** @typedef {{id: string, name?: string, img?: string}} SystemCondition */

/** @typedef {Iterable<SystemCondition | null | undefined> | null | undefined} SystemConditionList */

/** @returns {{conditions?: SystemConditionList, combatStates?: SystemConditionList} | undefined} the system's `CONFIG.ACKS`, where it is loaded */
function acksConfig() {
  /** @type {unknown} */
  const config = typeof CONFIG === "undefined" ? undefined : CONFIG;
  return /** @type {{ACKS?: {conditions?: SystemConditionList, combatStates?: SystemConditionList}} | undefined} */ (config)?.ACKS;
}

/** @returns {{localize?: (key: string) => string} | undefined} the game's i18n, where the game exists */
function i18nNow() {
  return typeof game === "undefined" ? undefined : game.i18n;
}

/**
 * The system's own entry for status `id`, from `CONFIG.ACKS.conditions` then
 * `CONFIG.ACKS.combatStates`, read at the call; undefined where the system
 * ships no such id (or is not loaded).
 *
 * @param {string} id
 * @returns {SystemCondition|undefined}
 */
export function systemEntryOf(id) {
  const acks = acksConfig();
  for (const list of [acks?.conditions, acks?.combatStates]) {
    for (const entry of list ?? []) if (entry?.id === id) return entry;
  }
  return undefined;
}

/**
 * The i18n key naming one condition: the system's own `name` key for an id it
 * ships, the module's `ACKS-LIB.condition.<id>` for any other. The one place a
 * condition's name key is built.
 *
 * @param {string} id
 * @returns {string}
 */

export const conditionNameKey = (id) => systemEntryOf(id)?.name || `${LANG_PREFIX}.condition.${id}`;

/**
 * A condition's name as a reader shows it: the localized name where lang
 * resolves the key, else the id. Read at the call, so a name asked before lang or the
 * system has loaded is not frozen.
 *
 * @param {string} id
 * @returns {string}
 */
export function conditionLabel(id) {
  const key = conditionNameKey(id);
  const word = i18nNow()?.localize?.(key);
  if (typeof word === "string" && word && word !== key) return word;
  return id;
}

/**
 * The slots each condition's registered row is read by — the contract the
 * importer's binding fills. Derived from the catalogue, so a row added there
 * is asked for here without a second list.
 */
export const CONDITION_SLOTS = Object.freeze(slotTable());

/** @returns {Record<string, readonly string[]>} each condition that reads slots, with the distinct slots it reads */
function slotTable() {
  /** @type {Record<string, readonly string[]>} */
  const table = {};
  for (const [key, c] of Object.entries(CONDITIONS)) {
    const slots = new Set([...(c.mods ?? []).map((m) => m.slot), ...(c.castFail ? [c.castFail.die, c.castFail.edge, c.castFail.missed, c.castFail.within] : [])]);
    if (slots.size) table[key] = Object.freeze([...slots]);
  }
  return table;
}

/**
 * A registered figure as a whole number of at least one, else null.
 * @param {unknown} value
 * @returns {number | null}
 */
const wholeOrNull = (value) => {
  const n = numOrNull(value);
  return n != null && Number.isInteger(n) && n >= 1 ? n : null;
};

/**
 * The failure throw a creature's conditions put on one cast, or null where none
 * reaches it. A condition reaches a cast of the magic kind its `castFail` names;
 * the first in catalogue order answers. Each figure is a whole number or null
 * where the registry holds none, and a caller makes the throw only when both
 * are numbers.
 *
 * @param {Iterable<string> | null | undefined} set  the creature's conditions (`conditionSet`)
 * @param {string|null} castKind  the cast's magic kind (`divine`, `arcane`); null where it cannot be told
 * @param {ConditionValues} [values]  the caster's stored rows (`subjectOf`'s `values`); none stored reads as unpriced
 * @returns {{condition: string, die: number|null, edge: number|null, raw: string}|null}
 *   `die` is the size of the die rolled, `edge` the highest result on which the spell fails, `raw` the importer's raw table the figures are read from
 */
export function castFailOf(set, castKind, values) {
  if (!castKind) return null;
  const held = new Set(set);
  for (const key of CONDITION_IDS) {
    const spec = CONDITIONS[key]?.castFail;
    if (spec?.kind !== castKind || !held.has(key)) continue;
    return { condition: key, die: wholeOrNull(values?.[key]?.[spec.die]), edge: wholeOrNull(values?.[key]?.[spec.edge]), raw: spec.raw };
  }
  return null;
}

/**
 * The conditions a creature has, given the status ids on it: those ids that
 * name a condition, plus everything they imply, less whatever one of them
 * shuts out. Ids that name no condition are dropped.
 *
 * @param {Iterable<string> | null | undefined} statuses
 * @returns {Set<string>}
 */
export function conditionSet(statuses) {
  let seeds = [...new Set(statuses)].filter((s) => CONDITIONS[s]);
  // A shut-out condition takes what it implied with it, so the closure is
  // retaken from the seeds that survive rather than pruned in place.
  for (;;) {
    const out = closure(seeds);
    const shut = new Set([...out].flatMap((key) => CONDITIONS[key]?.shuts ?? []));
    const kept = seeds.filter((s) => !shut.has(s));
    if (kept.length === seeds.length) {
      for (const key of shut) out.delete(key);
      return out;
    }
    seeds = kept;
  }
}

/**
 * `seeds` and everything they imply, in catalogue order so every reader lists them alike.
 * @param {Iterable<string>} seeds
 * @returns {Set<string>}
 */
function closure(seeds) {
  /** @type {Set<string>} */
  const found = new Set();
  const queue = [...seeds];
  while (queue.length) {
    const key = queue.pop();
    if (key === undefined || found.has(key)) continue;
    found.add(key);
    for (const implied of CONDITIONS[key]?.implies ?? []) queue.push(implied);
  }
  return new Set(CONDITION_IDS.filter((key) => found.has(key)));
}

/**
 * The statuses one effect carries in its own right: `statuses` less each that
 * another of them implies, by closure, in the order given. An effect for a
 * status that implies others carries the whole closure (`knownStatuses`), so
 * what it was made for is what is left. Ids that name no condition are kept.
 *
 * @param {Iterable<string> | null | undefined} statuses  the status ids of one effect
 * @returns {string[]}
 */
export function ownStatuses(statuses) {
  const all = [...(statuses ?? [])];
  const implied = new Set(all.flatMap((id) => (CONDITIONS[id] ? [...closure([id])].filter((other) => other !== id) : [])));
  return all.filter((id) => !implied.has(id));
}

/**
 * The statuses of one effect a change it holds can belong to: those it carries
 * in its own right (`ownStatuses`), and the ones each of those implies directly
 * while its closure leaves acting, which are the brought conditions whose
 * changes the palette writes onto the same effect (`knownStatuses`). A status
 * carried only to be read off `actor.statuses` (a slumber's blindness) holds no
 * change of the effect's, so the wound or hand change beside it is never put
 * to its name.
 *
 * @param {Iterable<string> | null | undefined} statuses  the status ids of one effect
 * @returns {string[]}
 */
export function attributableStatuses(statuses) {
  const all = [...(statuses ?? [])];
  const own = ownStatuses(all);
  const merged = new Set(own.flatMap((id) => (forbiddenBy(conditionSet([id]), "act").length ? [] : CONDITIONS[id]?.implies ?? [])));
  return all.filter((id) => own.includes(id) || merged.has(id));
}

/**
 * The registered modifier rows as the registry holds them now, or an empty
 * object where the table failed to load or is not imported. The document
 * refuses a read no entry loaded (`optTable` throws `TableNotInHand`), so a
 * caller reads it inside an entry of a set that names `conditions`: the party's
 * (the blinded share), the equipment's escape and webs sets (the web's per-cause
 * penalty), or the figure keeper's pass and the figure writers behind their
 * `held` test. No roll's math reads it: a condition's figures ride on its effect
 * (`condition-figures.mjs`).
 *
 * @returns {ConditionValues}
 */
export function conditionValues() {
  /** @type {unknown} */
  const table = optTable(CONDITIONS_DOC, CONDITIONS_TABLE);
  return table && typeof table === "object" ? /** @type {ConditionValues} */ (table) : {};
}

/**
 * Load the modifier rows before a figure writer stores from them (the toggle's,
 * and the effect and actor hooks': `condition-figure-effects.mjs`, which never
 * refuses a toggle for a table that did not load), and resolve once they have
 * loaded or failed. Never rejects.
 * @returns {Promise<void>}
 */
export const ensureConditionTables = () => ensure(CONDITIONS_DOC, [CONDITIONS_TABLE]);

/** @typedef {Record<string, Record<string, number>>} ConditionValues  `{<condition>: {<slot>: figure}}` */

/**
 * A subject as the readers below take it.
 *
 * @typedef {object} ConditionSubject
 * @property {Iterable<string>} statuses  status ids on the creature; from `subjectOf`, a Set that leaves out those carried only beside a status implying them (`implied`)
 * @property {Record<string, number>} [counts]  causes per condition, where more than one
 * @property {Record<string, string[]>} [sources]  the origin uuid of each effect imposing a condition
 * @property {Record<string, ConditionGift>} [gifts]  for a state another combatant gave, that giver's statuses and `shieldOf`
 * @property {string | null} [id]  the creature's own uuid, matched against another's `sources`
 * @property {string[]} [acWaived]  condition ids whose Armor Class figure the creature does not suffer (`AC_WAIVER_TARGET`)
 * @property {string[]} [implied]  condition ids carried only by effects that also carry a status implying them
 * @property {boolean|null} [shield]  `shieldOf` for the creature; absent reads as unknown
 * @property {ConditionValues} [values]  the condition rows the creature's enabled effects store (`figureValuesOf`); what every reader's math takes its figures from
 */

/** @typedef {{statuses: Iterable<string> | null | undefined, shield?: boolean | null}} ConditionGift */

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */

/** @typedef {import("./condition-figure-keys.mjs").FigureEffect} FigureEffect */

/**
 * An item as the readers here take it: the library document's fields, and the system's own.
 * @typedef {LibraryDoc & {system?: object | null}} ItemLike
 */

/** @typedef {{id?: string | null, actor?: ActorLike | null}} CombatantLike */

/** @typedef {Iterable<CombatantLike | null | undefined> & {get?: (id: string) => CombatantLike | undefined, values?: () => Iterable<CombatantLike | null | undefined>}} CombatantsLike */

/**
 * An active effect as the readers here take it.
 * @typedef {FigureEffect & {
 *   flags?: Record<string, Record<string, unknown> | undefined>,
 *   statuses?: Iterable<string> | null,
 *   origin?: string | null,
 *   start?: {initiative?: number | null, combatant?: string | null, combat?: {combatants?: CombatantsLike} | null} | null,
 * }} EffectLike
 */

/**
 * An actor as the readers here take it.
 * @typedef {object} ActorLike
 * @property {string} [type]
 * @property {string | null} [uuid]
 * @property {Iterable<ItemLike | null | undefined> | null} [items]
 * @property {Iterable<string> | null} [statuses]
 * @property {Iterable<EffectLike | null | undefined> | null} [appliedEffects]
 * @property {Iterable<EffectLike | null | undefined> | null} [effects]
 */

/** Flag key under `flags["acks-extras"]` on an effect: how many causes it stands for. */
export const STACKS_FLAG = "conditionStacks";

/**
 * The `modifier` target of an ability row that waives the Armor Class figures
 * of the conditions its `conditions` list names: `{type: "modifier", target:
 * "acWaiver", conditions: [...]}`, with no value. `subjectOf` reads it off the
 * actor's abilities; a row under a gate counts only while the gate stands
 * (`gateStands`), and one under a free-text condition is not read, so a waiver
 * is never applied on a guess.
 */
export const AC_WAIVER_TARGET = "acWaiver";

/**
 * The conditions an actor's abilities name in an Armor Class waiver row, each
 * once in the order the rows name them, catalogue conditions only, with the
 * abilities that name each: `Map<id, [{name, cite}]>`. An ability with no name
 * names its condition and no source.
 *
 * @param {ActorLike | null | undefined} actor
 * @returns {Map<string, WaiverSource[]>}
 */
function waiverRows(actor) {
  /** @type {Map<string, WaiverSource[]>} */
  const out = new Map();
  for (const item of actor?.items ?? []) {
    if (item?.type !== "ability") continue;
    const name = (item.name ?? "").trim();
    for (const spec of waiverSpecs(item, actor)) {
      for (const id of Array.from(spec.conditions ?? [])) {
        if (!CONDITIONS[id]) continue;
        const sources = out.get(id) ?? [];
        out.set(id, sources);
        const cite = itemCite(item);
        if (name && sources.every((s) => !(s.name === name && s.cite === cite))) sources.push({ name, cite });
      }
    }
  }
  return out;
}

/** @typedef {{name: string, cite: string}} WaiverSource */

/** @typedef {{type?: unknown, target?: unknown, gate?: {kind?: unknown} | null, condition?: unknown, conditions?: Iterable<string> | null}} WaiverSpec */

/**
 * The Armor Class waiver rows an ability's extras hold: modifier rows on the waiver target, under no free-text condition and no gate that does not stand.
 * @param {ItemLike} item
 * @param {ActorLike | null | undefined} actor its holder, whom a gate is asked of
 * @returns {WaiverSpec[]}
 */
function waiverSpecs(item, actor) {
  /** @type {unknown} */
  const extras = item.getFlag?.(MODULE_ID, "extras") ?? item.flags?.[MODULE_ID]?.["extras"];
  const effects = /** @type {{effects?: unknown} | null | undefined} */ (extras)?.effects;
  /** @type {unknown[]} */
  const rows = Array.isArray(effects) ? effects : [];
  return rows.flatMap((entry) => {
    const spec = /** @type {WaiverSpec | null | undefined} */ (entry);
    return spec?.type === "modifier" && spec.target === AC_WAIVER_TARGET && !spec.condition && gateStands(actor, spec.gate) ? [spec] : [];
  });
}

/**
 * Whether a waiver's gate stands now: no gate always does, and any other is the equipment module's to say from what the actor wears and carries. Undecided, or with that module absent, it does not.
 * @param {ActorLike | null | undefined} actor
 * @param {{kind?: unknown} | null | undefined} gate
 * @returns {boolean}
 */
function gateStands(actor, gate) {
  if (!gate?.kind) return true;
  /** @type {unknown} */
  const api = globalThis.acksExtras;
  const equipment = /** @type {{equipment?: {gateHolds?: (actor: unknown, gate: unknown) => boolean}} | undefined} */ (api)?.equipment;
  return equipment?.gateHolds?.(actor, gate) === true;
}

/**
 * The condition ids an actor's abilities waive the Armor Class figure of, each once, catalogue conditions only.
 * @param {ActorLike | null | undefined} actor
 * @returns {string[]}
 */
function waivedBy(actor) {
  return [...waiverRows(actor).keys()];
}

/**
 * What waives the Armor Class figure of each condition an actor's abilities
 * name: `Map<conditionId, [{name, cite}]>`, the ability's own name and its
 * citation (blank where it has none). A condition the waived one implies takes
 * the sources of the condition that implies it, as the decision
 * (`acWaivedSet`) spares it with that one. Read from the same rows as
 * `subjectOf`'s `acWaived`, so a row that is not read there names no source here.
 *
 * @param {ActorLike | null | undefined} actor
 * @returns {Map<string, WaiverSource[]>}
 */
export function acWaiverSources(actor) {
  const named = waiverRows(actor);
  const out = new Map([...named].map(([id, sources]) => [id, [...sources]]));
  for (const [id, sources] of named) {
    for (const brought of closure([id])) {
      if (named.has(brought)) continue;
      const held = out.get(brought) ?? [];
      out.set(brought, held);
      for (const source of sources) if (held.every((s) => !(s.name === source.name && s.cite === source.cite))) held.push({ ...source });
    }
  }
  return out;
}

/** @returns {((item: ItemLike) => unknown) | undefined} the equipment module's `shieldDefends`, where it is loaded */
function shieldDefendsFn() {
  /** @type {unknown} */
  const api = globalThis.acksExtras;
  return /** @type {{equipment?: {shieldDefends?: (item: ItemLike) => unknown}} | undefined} */ (api)?.equipment?.shieldDefends;
}

/**
 * Does the actor hold an equipped shield? True for an armour item of the
 * shield type that is equipped and that the Defend action reads as carried: a
 * back-strapped shield is not in a hand and protects only from behind, and a
 * variant whose Defend column denies its carry position does not count either
 * (JJ pp. 407-408, shield variants). The equipment module owns both
 * (`shieldDefends`, which reads every shield as held with the shield-variants
 * overlay off); with it absent every equipped shield reads as held. With none held, false for a character, whose armour the sheet records,
 * and null for any other actor type, whose Armor Class is typed by hand and
 * whose carried gear nothing imports: no item reads as unknown there, not as
 * absent. Read off the items, never off `system.ac.shield`, which is the sum of
 * the shields' Armor Class values and reads as none for an equipped shield
 * whose Armor Class is blank.
 *
 * The item test is `item-model.mjs`'s `isShield` and `isWorn` for an armour
 * item, spelled out here with bare literals as `waivedBy` does: `vocab.mjs`
 * reads this catalogue at load, so this file imports nothing that reaches it,
 * and `item-model.mjs` does.
 *
 * @param {ActorLike | null | undefined} actor
 * @returns {boolean|null}
 */
export function shieldOf(actor) {
  if (!actor) return null;
  const defends = shieldDefendsFn();
  for (const item of actor.items ?? []) {
    if (item?.type === "armor" && getPath(item.system, "type") === "shield" && getPath(item.system, "equipped") === true && defends?.(item) !== false) return true;
  }
  return actor.type === "character" ? false : null;
}

/**
 * Who gave `actor` the state an effect carries: the combatant that was acting
 * when the effect was made, where that is another creature still in that
 * fight and `actor` is in that fight too. Null for a state the creature took
 * up itself, one made outside a running fight, one made while a fight the
 * creature is not in was the world's current one (Foundry stamps every new
 * effect with the current fight, on a scene or none), one made before that
 * round's initiative was rolled (the tracker's current combatant is not acting
 * then), and one whose giver has left the fight. Foundry records the acting
 * combatant and its initiative on every effect an actor is given (`start`).
 * A creature is in a fight when one of its combatants holds the same actor
 * object or the same non-null uuid, which also reads an unlinked token's
 * synthetic actor.
 *
 * @param {EffectLike | null | undefined} effect
 * @param {ActorLike | null | undefined} actor
 * @returns {(CombatantLike & {actor: ActorLike}) | null} the giver's combatant
 */
export function giverOf(effect, actor) {
  const start = effect?.start;
  if (start?.initiative == null) return null;
  const combatants = start.combat?.combatants;
  const giver = (start.combatant == null ? undefined : combatants?.get?.(start.combatant)) ?? null;
  if (!combatants || !hasActor(giver) || !actor) return null;
  /**
   * @param {ActorLike | null | undefined} other
   * @returns {boolean}
   */
  const same = (other) => other === actor || (other?.uuid != null && other.uuid === actor.uuid);
  if (same(giver.actor)) return null;
  for (const combatant of combatants.values?.() ?? combatants) if (same(combatant?.actor)) return giver;
  return null;
}

/**
 * @param {CombatantLike | null | undefined} combatant
 * @returns {combatant is CombatantLike & {actor: ActorLike}}
 */
const hasActor = (combatant) => Boolean(combatant?.actor);

/**
 * An actor as a subject: its statuses, how many enabled effects carry each
 * condition, where those effects came from, who gave it the states another
 * can give, and which conditions only an effect that also carries a status
 * implying them carries (`implied`). Its `statuses` are a Set of
 * `actor.statuses` less `implied`: an effect for a status that implies others
 * carries them (`knownStatuses`), and a condition shut out takes what it
 * implied with it, which the carried copy would otherwise keep standing. Null
 * for no actor. `values` is the rows its enabled effects store.
 *
 * @param {ActorLike | null | undefined} actor
 * @returns {ConditionSubject|null}
 */
export function subjectOf(actor) {
  if (!actor) return null;
  /** @type {SubjectTally} */
  const tally = { counts: {}, sources: {}, gifts: {}, ownRight: new Set(), held: new Set() };
  const own = new Set(actor.statuses);
  for (const effect of actor.appliedEffects ?? actor.effects ?? []) {
    if (!effect || effect.disabled) continue;
    tallyEffect(effect, actor, own, tally);
  }
  const { counts, sources, gifts } = tally;
  const implied = [...tally.held].filter((status) => !tally.ownRight.has(status));
  const statuses = new Set([...(actor.statuses ?? [])].filter((status) => !implied.includes(status)));
  return { statuses, counts, sources, gifts, id: actor.uuid ?? null, acWaived: waivedBy(actor), implied, shield: shieldOf(actor), values: figureValuesOf(actor) };
}

/** @typedef {{counts: Record<string, number>, sources: Record<string, string[]>, gifts: Record<string, ConditionGift>, ownRight: Set<string>, held: Set<string>}} SubjectTally */

/**
 * Adds one enabled effect's conditions to `tally`: the causes it stands for, its origin, and what its giver gave.
 * @param {EffectLike} effect
 * @param {ActorLike} actor
 * @param {Set<string>} own  the actor's own `statuses`
 * @param {SubjectTally} tally
 */
function tallyEffect(effect, actor, own, tally) {
  const stacks = Math.max(1, Math.floor(numOrNull(effect.flags?.[MODULE_ID]?.[STACKS_FLAG]) ?? 1));
  const carried = [...(effect.statuses ?? [])].filter((status) => CONDITIONS[status]);
  const brought = new Set(carried.flatMap((status) => CONDITIONS[status]?.implies ?? []));
  for (const status of carried) {
    const entry = CONDITIONS[status];
    (brought.has(status) ? tally.held : tally.ownRight).add(status);
    tally.counts[status] = (tally.counts[status] ?? 0) + stacks;
    if (effect.origin) (tally.sources[status] ??= []).push(effect.origin);
    const giver = entry?.given ? giverOf(effect, actor) : null;
    if (!giver) continue;
    const gift = { statuses: giver.actor.statuses ?? [], shield: shieldOf(giver.actor) };
    tally.gifts[status] = gift;
    // What a given state implies came with it, unless the creature has that in its own right.
    for (const implied of entry?.implies ?? []) if (CONDITIONS[implied]?.given && !own.has(implied)) tally.gifts[implied] = gift;
  }
}

/** @typedef {{condition: string, value: number, side: "own"|"target"}} Part */

/** @typedef {{condition: string, value: number, when: string}} Pending */

/** @typedef {{condition: string, value: number}} Waived */

/** @typedef {{total?: number, parts: Part[], pending: Pending[], unpriced: string[], waived?: Waived[]}} Tally  what `collect` appends to */

/** @returns {Tally & {waived: Waived[]}} an empty tally */
const emptyMath = () => ({ total: 0, parts: [], pending: [], unpriced: [], waived: [] });

/**
 * The one decision of the Armor Class waiver: the conditions whose Armor Class
 * figure a subject does not suffer. Each id its `acWaived` names that it
 * carries, and each condition it carries only because a waived one implies it
 * (a charge's disorder). A condition another status the creature carries in
 * its own right brings stands: waiving the charge leaves the disorder a
 * countercharge or a hand-set status causes. A status an effect carries beside
 * the condition that implies it (`implied`) is not carried in its own right, or
 * the waived condition would sustain itself.
 *
 * Two appliers read it: `collect` for the module's own `ac` rows, and the step
 * reader (`conditionSteps`, `roll-mods.mjs`) for a monster's `system.ac.mod`
 * steps.
 *
 * @param {ConditionSubject | null | undefined} subject
 * @returns {Set<string>}
 */
export function acWaivedSet(subject) {
  const named = [...new Set(subject?.acWaived)].filter((id) => CONDITIONS[id]);
  if (!named.length) return new Set();
  const implied = new Set(subject?.implied);
  const statuses = [...(subject?.statuses ?? [])];
  const carried = conditionSet(statuses);
  const standing = conditionSet(statuses.filter((id) => !named.includes(id) && !implied.has(id)));
  return new Set([...carried].filter((id) => named.includes(id) || !standing.has(id)));
}

/**
 * How many times a `per` row counts.
 * @param {Readonly<ConditionMod>} mod
 * @param {string} key
 * @param {ConditionSubject | null | undefined} subject
 * @returns {number}
 */
function multiplier(mod, key, subject) {
  const causes = Math.max(1, Math.floor(numOrNull(subject?.counts?.[key]) ?? 1));
  if (mod.per === "stack") return causes;
  if (mod.per === "extraCause") return causes - 1;
  return 1;
}

/**
 * Does a `when: "source"` row reach this opponent? With no source recorded it
 * does: a condition toggled by hand names nobody, and a row that then never
 * applied would be a condition with no effect.
 *
 * @param {string} key
 * @param {ConditionSubject | null | undefined} subject
 * @param {ConditionSubject | null | undefined} opponent
 * @returns {boolean}
 */
function reaches(key, subject, opponent) {
  const sources = subject?.sources?.[key];
  if (!sources?.length || !opponent?.id) return true;
  // An origin is the opponent itself or a document it holds.
  return sources.some((origin) => origin === opponent.id || origin.startsWith(`${opponent.id}.`));
}

/**
 * Whose shield a `when: "shield"` row reads: the giver's for a state another
 * combatant gave, else the creature's own. A subject or gift that records none
 * is unknown, and so is a gift whose giver's shield is unknown: the creature's
 * own is never read in its place.
 *
 * @param {ConditionSubject | null | undefined} subject
 * @param {ConditionGift | undefined} gift
 * @returns {boolean | null}
 */
function shieldAt(subject, gift) {
  const held = gift ? gift.shield : subject?.shield;
  return held === true || held === false ? held : null;
}

/**
 * Walk one creature's rows for one roll, collecting what applies.
 *
 * @param {object} p
 * @param {Set<string>} p.set  the creature's conditions, already closed
 * @param {ConditionSubject | null | undefined} p.subject
 * @param {string} p.on  the roll
 * @param {"own"|"against"} p.side
 * @param {string | undefined} [p.kind]  the attack kind, for `scope`; a scoped row waits on one
 * @param {string | undefined} [p.save]  the saving throw, for `saves`; a row naming saves waits on one
 * @param {ConditionSubject | null | undefined} [p.opponent]  for `when: "source"`
 * @param {ConditionValues | null | undefined} [p.values]  the rows the figures are read from; the subject's own stored rows when omitted
 * @param {Tally} p.out  appended to
 * @param {number} [p.sign]  -1 turns a figure on a creature's AC into one on its attacker's roll
 */
function collect({ set, subject, on, side, kind, save, opponent, values, out, sign = 1 }) {
  const rows = values ?? subject?.values ?? {};
  const waived = on === "ac" && side === "own" ? acWaivedSet(subject) : null;
  for (const key of set) {
    // A state another gave is superseded by what its giver does, not its bearer.
    const gift = subject?.gifts?.[key];
    const superseding = gift ? conditionSet(gift.statuses) : set;
    for (const mod of CONDITIONS[key]?.mods ?? []) {
      if (!rowAsked(mod, { on, side, kind, save }, superseding)) continue;
      const shield = mod.when === "shield" ? shieldAt(subject, gift) : undefined;
      if (shield === false) continue;
      const figure = numOrNull(rows[key]?.[mod.slot]);
      if (figure == null) {
        out.unpriced.push(key);
        continue;
      }
      const value = figure * multiplier(mod, key, subject) * sign;
      if (value) place({ mod, key, value, shield, waived, side, sign, on, subject, opponent }, out);
    }
  }
}

/**
 * Does a catalogue row belong to the roll asked for: its roll, its side, the attack kind and saving throw it names, and no superseding condition held.
 * @param {Readonly<ConditionMod>} mod
 * @param {{on: string, side: "own"|"against", kind?: string | undefined, save?: string | undefined}} asked
 * @param {Set<string>} superseding  the conditions that supersede a row naming `unless`
 * @returns {boolean}
 */
function rowAsked(mod, { on, side, kind, save }, superseding) {
  if (mod.on !== on || (mod.side === "against") !== (side === "against")) return false;
  if (mod.scope && !(kind && mod.scope.includes(kind))) return false;
  if (mod.saves && !(save && mod.saves.includes(save))) return false;
  return !(mod.unless && superseding.has(mod.unless));
}

/**
 * @typedef {object} PricedRow  one priced, non-zero figure of a row, with what decides where it lands
 * @property {Readonly<ConditionMod>} mod
 * @property {string} key  the condition
 * @property {number} value
 * @property {boolean | null | undefined} shield  `shieldAt` for a `shield` row, else undefined
 * @property {Set<string> | null} waived  the Armor Class figures waived (`acWaivedSet`), on an own `ac` roll
 * @property {"own"|"against"} side
 * @property {number} sign
 * @property {string} on
 * @property {ConditionSubject | null | undefined} subject
 * @property {ConditionSubject | null | undefined} opponent
 */

/**
 * Files a priced figure as waived, pending on a circumstance, or applied; a source-bound row that does not reach the opponent is dropped.
 * @param {PricedRow} f
 * @param {Tally} out
 */
function place({ mod, key, value, shield, waived, side, sign, on, subject, opponent }, out) {
  if (waived?.has(key)) {
    (out.waived ??= []).push({ condition: key, value });
    return;
  }
  if (mod.when && mod.when !== "source" && shield !== true) {
    out.pending.push({ condition: key, value, when: mod.when });
    return;
  }
  // A source-bound row on a roll that names no opponent cannot be placed.
  if (mod.when === "source") {
    if (side !== "against" && !opponent && on !== "attack") {
      out.pending.push({ condition: key, value, when: "source" });
      return;
    }
    if (!reaches(key, subject, opponent)) return;
  }
  out.parts.push({ condition: key, value, side: side === "against" || sign < 0 ? "target" : "own" });
}

/**
 * @param {readonly {value: number}[]} parts
 * @returns {number}
 */
const total = (parts) => parts.reduce((sum, p) => sum + p.value, 0);

/**
 * The conditions in `set` that take `act` away.
 * @param {Iterable<string>} set
 * @param {string} act
 * @returns {string[]}
 */
export function forbiddenBy(set, act) {
  /** @type {string[]} */
  const out = [];
  for (const key of set) {
    const forbids = CONDITIONS[key]?.forbids ?? [];
    if (forbids.includes("act") || forbids.includes(act)) out.push(key);
  }
  return out;
}

/**
 * The conditions in `set` that rule one kind of attack out: melee is the
 * `attack` act, and a missile or thrown attack is `attack` plus `missile`,
 * since a thrown attack counts as a missile one (RR ch. 6, Missile Attacks).
 *
 * @param {Iterable<string>} set  condition ids, as `conditionSet` gives them
 * @param {string} kind  one of `ATTACK_KINDS`
 * @returns {string[]}
 */
export function attackForbiddenBy(set, kind) {
  const held = new Set(set);
  return [...new Set([...forbiddenBy(held, "attack"), ...(kind === "melee" ? [] : forbiddenBy(held, "missile"))])];
}

/**
 * Which kinds of attack a creature's conditions leave it, among the kinds on
 * offer. Pure: `barred` maps each ruled-out kind (offered or requested) to
 * the conditions that rule it out, `left` is the offered kinds not ruled out,
 * and `refused` says the attack cannot be made at all: the requested kind is
 * ruled out, or no offered kind is left.
 *
 * @param {Iterable<string> | null | undefined} statuses  the creature's status ids
 * @param {object} [p]
 * @param {ReadonlyArray<string> | null} [p.offered]  the kinds the attack offers; every kind where none is named
 * @param {string|null} [p.requested]  the kind already asked for, or null where the dialog still picks
 * @returns {{left: string[], barred: Record<string, string[]>, refused: boolean, kind: string|null}}
 */
export function attackBars(statuses, { offered = ATTACK_KINDS, requested = null } = {}) {
  const set = conditionSet(statuses);
  const kind = requested !== null && ATTACK_KINDS.includes(requested) ? requested : null;
  const asked = [...new Set(offered)].filter((k) => ATTACK_KINDS.includes(k));
  const given = asked.length ? asked : [...ATTACK_KINDS];
  /** @type {Record<string, string[]>} */
  const barred = {};
  for (const k of new Set([...given, ...(kind ? [kind] : [])])) {
    const by = attackForbiddenBy(set, k);
    if (by.length) barred[k] = by;
  }
  const left = given.filter((k) => !barred[k]);
  return { left, barred, refused: (kind !== null && Boolean(barred[kind])) || left.length === 0, kind };
}

/**
 * Adds to `theirs` each state the attacker's own conditions put on the target, and returns the attacker's stored rows for them. A state the attacker's condition puts on the target has no effect on the target to store it, so the attacker's row for it stands for the target's side; the target's own row for the same state wins.
 * @param {Set<string>} own  the attacker's conditions
 * @param {ConditionSubject | null} attacker
 * @param {ConditionSubject} target
 * @param {Set<string>} theirs  the target's conditions, added to
 * @returns {ConditionValues}
 */
function exposeStates(own, attacker, target, theirs) {
  /** @type {ConditionValues} */
  const exposed = {};
  for (const key of own) {
    const state = CONDITIONS[key]?.exposes;
    if (!state || !reaches(key, attacker, target)) continue;
    theirs.add(state);
    const stored = attacker?.values?.[state];
    if (stored) exposed[state] = stored;
  }
  return exposed;
}

/**
 * What the conditions on both sides do to one attack throw.
 *
 * The defender's own AC figures are returned as terms on the ATTACKER's roll,
 * sign reversed: a throw that must beat a lower AC and a throw with that much
 * added are the same throw, and a term carries the condition's name where a
 * moved AC would not.
 *
 * @param {object} p
 * @param {ConditionSubject | null} p.attacker
 * @param {ConditionSubject|null} [p.target]
 * @param {AttackKind} [p.kind]  `melee` where none is named
 * @param {number|null} [p.attackerSize]  ordinal; with `targetSize`, decides `autoHit`
 * @param {number|null} [p.targetSize]
 * @param {ConditionValues} [p.values]  the rows both sides' figures are read from; each creature's own stored rows when omitted
 * @returns {{terms: Part[],
 *   damage: Array<{condition: string, value: number}>, damageFactor: number,
 *   damageFactorBy: string[], forbidden: string[], shielded: string[],
 *   autoHit: string|null, pending: Pending[], unpriced: string[], waived: Waived[]}}
 *   `autoHit` is the target's condition that waives the throw; `damageFactorBy`
 *   the attacker's conditions that scaled the damage; `waived` the target's
 *   Armor Class rows it does not suffer (`acMath`), left out of `terms`, each
 *   with the figure as a term would have carried it.
 */
export function attackMath({ attacker, target = null, kind = "melee", attackerSize = null, targetSize = null, values }) {
  const own = conditionSet(attacker?.statuses);
  const theirs = new Set(target ? conditionSet(target.statuses) : []);
  const exposed = target ? exposeStates(own, attacker, target, theirs) : {};
  const theirValues = values ?? (Object.keys(exposed).length ? { ...exposed, ...target?.values } : target?.values);

  /** @type {Tally} */
  const out = { parts: [], pending: [], unpriced: [] };
  collect({ set: own, subject: attacker, on: "attack", side: "own", kind, opponent: target, values, out });
  if (target) {
    collect({ set: theirs, subject: target, on: "attack", side: "against", kind, opponent: attacker, values: theirValues, out });
    collect({ set: theirs, subject: target, on: "ac", side: "own", kind, values: theirValues, out, sign: -1 });
  }

  /** @type {Tally} */
  const dmg = { parts: [], pending: [], unpriced: [] };
  collect({ set: own, subject: attacker, on: "damage", side: "own", values, out: dmg });
  /** @type {Tally} */
  const factor = { parts: [], pending: [], unpriced: [] };
  collect({ set: own, subject: attacker, on: "damageFactor", side: "own", values, out: factor });

  const forbidden = attackForbiddenBy(own, kind);
  const shielded = [...theirs].filter((key) => CONDITIONS[key]?.shields?.includes(kind));
  const attackerRank = numOrNull(attackerSize);
  const targetRank = numOrNull(targetSize);
  const sized = attackerRank != null && targetRank != null && attackerRank >= targetRank;
  const autoHit = sized ? ([...theirs].find((key) => CONDITIONS[key]?.autoHit?.includes(kind)) ?? null) : null;

  return {
    terms: out.parts,
    damage: dmg.parts.map(({ condition, value }) => ({ condition, value })),
    damageFactor: factor.parts.reduce((f, p) => f * p.value, 1),
    damageFactorBy: factor.parts.map((p) => p.condition),
    forbidden,
    shielded,
    autoHit,
    pending: out.pending,
    unpriced: [...new Set([...out.unpriced, ...dmg.unpriced, ...factor.unpriced])],
    waived: out.waived ?? [],
  };
}

/**
 * What a creature's conditions add to one of its own rolls: `save`, `throw`
 * (proficiency and adventuring), `morale` or `surprise`. A positive total
 * helps the roll. Rows bound to a circumstance the roll does not state are
 * returned in `pending`, unapplied. A row that reaches only some saving throws
 * is read when `save` names one of them, and left out when no save is named.
 *
 * @param {"save"|"throw"|"morale"|"surprise"} on
 * @param {ConditionSubject | null | undefined} subject
 * @param {ConditionValues} [values]  the rows the figures are read from; the subject's own stored rows when omitted
 * @param {{save?: string}} [options]  `save`: which of `SAVE_KINDS` is rolled
 * @returns {{total: number, parts: Array<{condition: string, value: number}>,
 *   pending: Array<{condition: string, value: number, when: string}>,
 *   unpriced: string[], exempt: string[]}}
 */
export function rollMath(on, subject, values, { save } = {}) {
  const set = conditionSet(subject?.statuses);
  const out = emptyMath();
  collect({ set, subject, on, side: "own", save, values, out });
  return {
    total: total(out.parts),
    parts: out.parts.map(({ condition, value }) => ({ condition, value })),
    pending: out.pending,
    unpriced: [...new Set(out.unpriced)],
    exempt: on === "morale" ? [...set].filter((key) => CONDITIONS[key]?.noMorale) : [],
  };
}

/**
 * What the module's own Armor Class rows do to a creature's Armor Class, as a
 * signed total: Defend's, the rows no Active Effect of core's carries. A figure
 * core's condition effect applies is not here: it is in a character's
 * `ac.value`, and a monster's is read by `conditionSteps` (`roll-mods.mjs`).
 * An attack reads the same rows through `attackMath`. With no `kind` it is the
 * Armor Class against every attack, and a row that stands against only some
 * kinds is left out.
 *
 * A condition the subject's `acWaived` names is not suffered (`acWaivedSet`):
 * its row is left out of `parts` and `total` and reported in `waived`, and so
 * is the row of a condition that is carried only because a waived one implies
 * it. Only the Armor Class figure is waived; the caller still reads the
 * condition's other rows and what it forbids.
 *
 * @param {ConditionSubject | null | undefined} subject
 * @param {ConditionValues} [values]  the rows the figures are read from; the subject's own stored rows when omitted
 * @param {{kind?: AttackKind}} [options]
 * @returns {{total: number, parts: Array<{condition: string, value: number}>, unpriced: string[],
 *   waived: Array<{condition: string, value: number}>}}
 */
export function acMath(subject, values, { kind } = {}) {
  const out = emptyMath();
  collect({ set: conditionSet(subject?.statuses), subject, on: "ac", side: "own", kind, values, out });
  return {
    total: total(out.parts),
    parts: out.parts.map(({ condition, value }) => ({ condition, value })),
    unpriced: out.unpriced,
    waived: out.waived,
  };
}

/**
 * The share of its speed a creature keeps. Several reductions do not compound:
 * the slowest governs.
 *
 * @param {ConditionSubject | null | undefined} subject
 * @param {ConditionValues} [values]  the rows the figures are read from; the subject's own stored rows when omitted
 * @returns {{factor: number, parts: Array<{condition: string, value: number}>, unpriced: string[]}}
 */
export function speedMath(subject, values) {
  const out = emptyMath();
  collect({ set: conditionSet(subject?.statuses), subject, on: "speedFactor", side: "own", values, out });
  const parts = out.parts.filter((p) => p.value > 0 && p.value < 1).map(({ condition, value }) => ({ condition, value }));
  return { factor: parts.reduce((f, p) => Math.min(f, p.value), 1), parts, unpriced: out.unpriced };
}

/**
 * Which of a combatant's conditions the tracker lifts at this moment.
 *
 * @param {Iterable<string> | null | undefined} statuses  the ids on the creature's effects (`actor.statuses`), not closed under `implies` by `conditionSet`
 * @param {"turn"|"combat"} moment
 * @returns {string[]}
 */
export function endingAt(statuses, moment) {
  return [...(statuses ?? [])].filter((s) => CONDITIONS[s]?.ends === moment);
}

/**
 * Which of a combatant's conditions the tracker lifts as one turn begins: a
 * state that ends with a turn ends at its bearer's, and one another combatant
 * gave at the giver's.
 *
 * @param {Iterable<string>} statuses  the ids actually on the creature
 * @param {object} p
 * @param {string} p.self    the creature's own combatant id
 * @param {string} p.acting  the combatant whose turn begins
 * @param {Record<string, string>} [p.givers]  for a state another gave, the giver's combatant id
 * @returns {string[]}
 */
export function endingAtTurn(statuses, { self, acting, givers = {} }) {
  return endingAt(statuses, "turn").filter((s) => ((CONDITIONS[s]?.given ? givers[s] : undefined) ?? self) === acting);
}

/**
 * Which of a creature's states `cause` takes away.
 *
 * @param {Iterable<string> | null | undefined} statuses  the ids actually on the creature
 * @param {"damage"|"save"|"moved"|"attacked"} cause  one of `LOSSES`
 * @returns {string[]}
 */
export function lostTo(statuses, cause) {
  return [...(statuses ?? [])].filter((s) => CONDITIONS[s]?.lost?.includes(cause));
}

/**
 * Which of a creature's states its own `deed` ends with its turn.
 * @param {Iterable<string> | null | undefined} statuses  the ids actually on the creature
 * @param {"attack"|"moved"} deed
 * @returns {string[]}
 */
export function spentBy(statuses, deed) {
  return [...(statuses ?? [])].filter((s) => CONDITIONS[s]?.spent?.includes(deed));
}
