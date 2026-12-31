/**
 * Typed modifiers: which of an ability's imported `modifier` specs change a
 * number on the actor by themselves, and by how much.
 *
 * The importer materializes each ability's mechanics into
 * `flags["acks-extras"].extras.effects` (the shape `fields.mjs` `effectField`
 * declares). This file decides, per spec, what happens to it:
 *
 *   standing     written onto a core field by the equipment loadout effect
 *   gated        standing while a registered gate answers yes
 *   atRoll       scoped to a roll's context (a creature kind, an alignment,
 *                a tone, one save, an opponent's attack); listed, not applied
 *   situational  a free-text condition, or a gate nothing can decide; listed
 *   consumed     read by the feature that owns the roll (influence, the
 *                ability's own throws, henchmen, markets)
 *   unsupported  no field to write, or a mode that is not an addition
 *
 * It then resolves what the standing ones are worth on one actor and how they
 * meet: copies of one definition count once, valued at rank; abilities that
 * provide one capability, and pairs a spec names in `notStacksWith`, do not
 * stack, and the larger applies; a pair named in `stacksWith` adds whatever
 * else they share; everything else adds. An ability whose own enabled Active
 * Effect writes the field stands aside for that field.
 *
 * Standing modifiers are a character's only: a monster's stat line is the
 * total its page prints. A spec gated by a ROLL gate (`registerGate`'s
 * `at: "roll"`, the light gate) is read at the roll on any actor, a monster
 * included, and is never written. Every number comes from the spec; this file
 * ships the procedure and the map from a target to the field it writes. A
 * `spellcastingMod` row is no `modifier` and none of the above reads it:
 * `spellcastingRows` gathers an actor's, and the cast matches them to a spell.
 * Foundry-free.
 */
import { MODULE_ID } from "./constants.mjs";
import { resolveLevelValue, scopeApplies, satisfies, abilitySlug, hasScope, slug } from "./vocab.mjs";
import { cookbookId, itemCite, byCookbookId, libraryDocsWhere } from "./library.mjs";
import { heldAbility, rankOf } from "./capabilities.mjs";
import { RELEASED_SAVE_KEYS } from "./actor-compat.mjs";
import { gearCastingRows } from "./gear-spell-rows.mjs";
import { ladderLevel } from "./actor-read.mjs";
import { LIGHT_LEVELS, lightAtLeast, lightLevelOf } from "./light.mjs";
import { AC_WAIVER_TARGET } from "./conditions.mjs";

const FLAG_SCOPE = "acks-extras";

/**
 * The field each self-targeted modifier writes, by actor type. A list means
 * one spec writes every path in it (an attack throw bonus the page does not
 * narrow to melee or missile reaches both). `type` is the change type: a
 * saving throw is a target number, so a bonus to one lowers it.
 */
export const MODIFIER_PATHS = Object.freeze({
  character: Object.freeze({
    ac: [{ path: "system.ac.mod", type: "add" }],
    save: [{ path: "system.save.mod", type: "add" }],
    initiative: [{ path: "system.initiative.mod", type: "add" }],
    surprise: [{ path: "system.surprise.avoidsurprise", type: "add" }],
    cleaves: [{ path: "system.fight.cleaves", type: "add" }],
    // Core adds it to the base speed, which the combat and running speeds follow.
    speed: [{ path: "system.movement.mod", type: "add" }],
    strength: [{ path: "system.scores.str.value", type: "add" }],
    intellect: [{ path: "system.scores.int.value", type: "add" }],
    will: [{ path: "system.scores.wis.value", type: "add" }],
    dexterity: [{ path: "system.scores.dex.value", type: "add" }],
    constitution: [{ path: "system.scores.con.value", type: "add" }],
    charisma: [{ path: "system.scores.cha.value", type: "add" }],
    attackThrow: [
      { path: "system.attack.mod.melee", type: "add", delivery: "melee" },
      { path: "system.attack.mod.missile", type: "add", delivery: "missile" },
    ],
    damage: [
      { path: "system.damage.mod.melee", type: "add", delivery: "melee" },
      { path: "system.damage.mod.missile", type: "add", delivery: "missile" },
    ],
  }),
});

/**
 * The field an opponent-targeted modifier writes on the character imposing
 * it. Core's surprise matrix adds the highest `surpriseothers` among a side's
 * opponents to each of their rolls, so a penalty the character imposes is
 * stored with its own sign.
 */
export const OPPONENT_PATHS = Object.freeze({
  character: Object.freeze({
    surprise: [{ path: "system.surprise.surpriseothers", type: "add" }],
  }),
});

/**
 * Targets another feature reads off the spec itself, by the feature that reads
 * it. `acWaiver` is `conditions.mjs`' (`subjectOf`), `damageReduction` is
 * `defenses.mjs`' (`actorReductions`), and `damageDice` (a multiple of a
 * weapon's dice under a gate) and `extraDamageDice` (dice added to them) are
 * `roll-gates.mjs`' (`damageFormula` answer);
 * `maneuverRider` (dice added to the damage of a named manoeuvre) is the
 * equipment feature's (`damageRows`), as is `swapWaiver` (a row waiving the
 * action a step of changing the weapons in hand costs, `switchWaivers`).
 */
export const CONSUMED_TARGETS = Object.freeze({
  [AC_WAIVER_TARGET]: "conditions",
  damageReduction: "defenses",
  damageDice: "roll-gates",
  extraDamageDice: "roll-gates",
  repertoirePlaces: "magic",
  maneuverRider: "equipment",
  swapWaiver: "equipment",
  reaction: "influence",
  morale: "influence",
  loyalty: "influence",
  proficiencyThrow: "abilities",
  marketClass: "henchmen",
  retainBonus: "henchmen",
  baseLoyalty: "henchmen",
  henchmanMorale: "henchmen",
  moraleBase: "henchmen",
  marketImpact: "markets",
  signatureHours: "magic",
  firstHitDie: "classes",
  restHealing: "formation",
});

/** Dispositions, as `modifierDisposition` names them. */
export const DISPOSITION = Object.freeze({
  STANDING: "standing",
  GATED: "gated",
  AT_ROLL: "atRoll",
  SITUATIONAL: "situational",
  CONSUMED: "consumed",
  UNSUPPORTED: "unsupported",
});

/** The subjects a record's row names for whoever carries the record; `modifierDisposition`'s `bearer` reads each as `self`. */
const BEARER_SUBJECTS = Object.freeze(["target", "recipient", "area"]);

/* ---------------------------------------------------------------------- */
/*  Gates                                                                  */
/* ---------------------------------------------------------------------- */

const GATES = new Map();
const ROLL_GATES = new Set();
const ITEM_GATES = new Set();

/**
 * Register the evaluator for one gate kind. `evaluate(actor, gate, ctx)`
 * answers true (the spec applies now), false (it does not), or null (it
 * cannot decide: an argument the import did not read, a context it lacks).
 * A later registration of the same kind replaces the earlier one, and its
 * `at` with it.
 *
 * `at: "roll"` marks a gate that describes the roller's place or the attack's
 * moment (a token's light, the target's condition, the round), not the actor's
 * state: a spec it gates is never written as a standing modifier, on any actor,
 * and a roll reads it with the context the roll holds (`ctx.token`, and for an
 * attack `target`, `targetActor`, `item` and `type`). A reader that holds less
 * gets null from a gate that needs more.
 *
 * `at: "item"` marks a gate that describes the weapon the roll is made with
 * (`ctx.item`): a spec it gates is never written as a standing modifier and
 * is not a roll-gated row either, so the light gate's readers never ask it.
 * Only a reader that holds a weapon asks it.
 *
 * A gate that counts a bonus only by how far it exceeds something else answers
 * with a number where the reader passes the bonus as `ctx.value`: what the
 * bonus is worth now, nothing leaving the part out.
 */
export function registerGate(kind, evaluate, { at } = {}) {
  if (!kind || typeof evaluate !== "function") return;
  const key = String(kind);
  GATES.set(key, evaluate);
  ROLL_GATES.delete(key);
  ITEM_GATES.delete(key);
  if (at === "roll") ROLL_GATES.add(key);
  else if (at === "item") ITEM_GATES.add(key);
}

/** Whether a gate kind has an evaluator. */
export const hasGate = (kind) => GATES.has(String(kind ?? ""));

/** Whether a gate kind is read at the roll (`registerGate`'s `at: "roll"`). */
export const isRollGate = (kind) => ROLL_GATES.has(String(kind ?? ""));

/** Whether a gate kind is read off the weapon of a roll (`registerGate`'s `at: "item"`). */
export const isItemGate = (kind) => ITEM_GATES.has(String(kind ?? ""));

/**
 * One gate's verdict for one actor: true, false, or null when no evaluator is
 * registered for its kind or the evaluator could not decide or threw; a
 * number where the gate reduces the bonus `ctx.value` (`registerGate`).
 */
export function gateVerdict(actor, gate, ctx = {}) {
  const evaluate = GATES.get(String(gate?.kind ?? ""));
  if (!evaluate) return null;
  try {
    const verdict = evaluate(actor, gate, ctx);
    return verdict === true || verdict === false || typeof verdict === "number" ? verdict : null;
  } catch {
    return null;
  }
}

// A status gate needs nothing but the actor: whether it carries the status, and
// for `noStatus` whether it does not.
for (const [kind, wanted] of /** @type {const} */ ([["status", true], ["noStatus", false]])) {
  registerGate(kind, (/** @type {{statuses?: Set<string> | string[]} | null} */ actor, /** @type {{status?: string}} */ gate) => {
    if (!gate.status || !actor?.statuses) return null;
    return [...actor.statuses].includes(gate.status) === wanted;
  });
}

// A light gate asks the roller's token how brightly its place is lit, so it
// answers only at a roll that names the token, and only for a level it knows.
registerGate(
  "light",
  (_actor, gate, ctx) => {
    if (!ctx?.token || !LIGHT_LEVELS.includes(gate?.light)) return null;
    const lit = lightLevelOf(ctx.token);
    return lit ? lightAtLeast(lit.level, gate.light) : null;
  },
  { at: "roll" },
);

/* ---------------------------------------------------------------------- */
/*  One spec                                                               */
/* ---------------------------------------------------------------------- */

/**
 * A stable key for one spec, from its content rather than its position:
 * Update Abilities rewrites `extras.effects`, so an index names a different
 * spec after a re-import.
 */
export function specKey(spec) {
  const { from: _from, ...rest } = spec ?? {};
  const text = JSON.stringify(rest, Object.keys(rest).sort());
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return `m${(h >>> 0).toString(36)}`;
}

/** A spec carries a gate when its `kind` is set. */
const gateOf = (spec) => (spec?.gate?.kind ? spec.gate : null);

/** The save a `forWhat` names, as the system's key, or null. */
export function saveKeyOf(forWhat) {
  const s = String(forWhat ?? "").toLowerCase().replaceAll(/[^a-z]/g, "");
  if (!s) return null;
  return RELEASED_SAVE_KEYS.find((k) => s === k || s === `${k}s` || s === `${k}es`) ?? null;
}

/**
 * The fields a spec writes on an actor of `actorType`: `[{path, type}]`,
 * empty when the target has no field there. A `forWhat` of "melee" or
 * "missile" narrows an attack or damage modifier to that path; any other
 * activity on one leaves it for the roll. A `forWhat` naming one saving throw
 * writes that throw's target instead of the all-save modifier.
 */
export function modifierPaths(spec, actorType) {
  const opponent = spec?.appliesTo === "opponent";
  const table = (opponent ? OPPONENT_PATHS : MODIFIER_PATHS)[actorType];
  const rows = table?.[spec?.target];
  if (!rows) return [];
  const forWhat = String(spec.forWhat ?? "").trim().toLowerCase();
  if (spec.target === "save" && forWhat) {
    const k = saveKeyOf(forWhat);
    return k ? [{ path: `system.saves.${k}.value`, type: "subtract" }] : [];
  }
  if (rows.some((r) => r.delivery) && forWhat) {
    const one = rows.filter((r) => r.delivery === forWhat);
    return one;
  }
  return rows.map(({ path, type }) => ({ path, type }));
}

/** True when a spec states a scope a roll must settle. */
function hasRollScope(spec) {
  return hasScope(spec) || (spec.tones?.length ?? 0) > 0;
}

/**
 * What happens to one spec on an actor of `actorType`, before any value is
 * resolved: `{kind, reason?, consumer?, paths}`. `kind` is a `DISPOSITION`
 * value; `reason` is a short machine word a surface localizes. A spec whose
 * gate is a roll gate is AT_ROLL with reason `gate` for any actor type, and
 * carries its `gate`; one whose gate is an item gate is AT_ROLL with reason
 * `item` on either path. Null for a spec that is not a modifier.
 *
 * `bearer` reads a spec on the actor that carries it as a record: a spell's
 * row whose subject is its `target`, `recipient` or `area` is the bearer's own
 * (`self`), and the actor-type refusal waits until the answers read at the
 * roll (an item gate, a scope) have been tried, so a monster bearer's scoped or
 * item-gated row answers AT_ROLL. Without `bearer` every answer is the
 * ability reader's: those three subjects are unsupported and a monster is
 * refused first.
 *
 * A spec that declares `attackKinds` is AT_ROLL with reason `narrowed` for
 * either reader: the standing write has no attack kind to narrow by. With
 * `bearer`, a `set` on `ac` is AT_ROLL with reason `set` (the attack reads it
 * as a lift, `roll-mods.mjs`), and a spec under any other gate is AT_ROLL with
 * reason `gate`, since a record's part is tested at the roll (`partHolds`) and
 * never written.
 */
export function modifierDisposition(spec, { actorType = "character", bearer = false } = {}) {
  if (spec?.type !== "modifier") return null;
  const paths = [];
  const out = (kind, extra = {}) => ({ kind, paths, ...extra });
  const rollGate = gateOf(spec) && isRollGate(gateOf(spec).kind) ? gateOf(spec) : null;
  const itemGate = gateOf(spec) && isItemGate(gateOf(spec).kind) ? gateOf(spec) : null;
  const narrowedKinds = Array.isArray(spec.attackKinds) && spec.attackKinds.length > 0;
  const recordSet = bearer && spec.mode === "set" && spec.target === "ac";
  const recordGate = bearer && gateOf(spec) && !rollGate && !itemGate ? gateOf(spec) : null;
  if (!MODIFIER_PATHS[actorType] && !rollGate && !(bearer && (itemGate || hasRollScope(spec) || narrowedKinds || recordSet || recordGate))) {
    return out(DISPOSITION.UNSUPPORTED, { reason: "actorType" });
  }
  const consumer = CONSUMED_TARGETS[spec.target];
  if (consumer) return out(DISPOSITION.CONSUMED, { consumer });
  if (spec.appliesToRoll) return out(DISPOSITION.CONSUMED, { consumer: "abilities" });
  const own = spec.appliesTo === "self" || spec.appliesTo === "opponent" || (bearer && BEARER_SUBJECTS.includes(spec.appliesTo));
  // A set on armour class is the one non-additive mode a record's attack reads.
  if (recordSet && (!spec.appliesTo || own)) return out(DISPOSITION.AT_ROLL, { reason: "set" });
  if (spec.mode && spec.mode !== "add") return out(DISPOSITION.UNSUPPORTED, { reason: "mode" });
  if (spec.appliesTo && !own) return out(DISPOSITION.UNSUPPORTED, { reason: "subject" });
  // A roll gate waits for the roll on any actor: the loadout never writes it.
  if (rollGate) return out(DISPOSITION.AT_ROLL, { reason: "gate", gate: rollGate });
  // An item gate waits for the weapon of the roll, which only a roll holds.
  if (itemGate) return out(DISPOSITION.AT_ROLL, { reason: "item", gate: itemGate });
  if (recordGate) return out(DISPOSITION.AT_ROLL, { reason: "gate", gate: recordGate });
  if (hasRollScope(spec)) return out(DISPOSITION.AT_ROLL, { reason: "scope" });
  if (narrowedKinds) return out(DISPOSITION.AT_ROLL, { reason: "narrowed" });
  paths.push(...modifierPaths(spec, actorType));
  if (!paths.length) {
    // A target the actor has a field for, narrowed past it, waits on the roll;
    // a target with no field at all is not applied anywhere.
    const known = (spec.appliesTo === "opponent" ? OPPONENT_PATHS : MODIFIER_PATHS)[actorType]?.[spec.target];
    if (known) return out(DISPOSITION.AT_ROLL, { reason: "narrowed" });
    return out(spec.appliesTo === "opponent" ? DISPOSITION.AT_ROLL : DISPOSITION.UNSUPPORTED, {
      reason: spec.appliesTo === "opponent" ? "opponent" : "field",
    });
  }
  const gate = gateOf(spec);
  if (gate) {
    return hasGate(gate.kind) ? out(DISPOSITION.GATED, { gate }) : out(DISPOSITION.SITUATIONAL, { reason: "gate", gate });
  }
  if (spec.condition) return out(DISPOSITION.SITUATIONAL, { reason: "condition" });
  return out(DISPOSITION.STANDING);
}

/* ---------------------------------------------------------------------- */
/*  One actor                                                              */
/* ---------------------------------------------------------------------- */

const extrasOf = (item) => item?.getFlag?.(FLAG_SCOPE, "extras") ?? item?.flags?.[FLAG_SCOPE]?.extras ?? null;

/** The definition a copy is of: its import's id, else its name without a pick. */
const definitionKey = (item) => cookbookId(item) || `name:${abilitySlug(item)}`;

/**
 * Whether an ability's mechanics came from the prose scan rather than a
 * extraction: its import's `effectsFrom` stamp says "scan".
 */
export function isUnverified(item) {
  return (extrasOf(item) ?? {}).effectsFrom === "scan";
}

/** The paths an item's own enabled Active Effects write. */
function ownEffectPaths(item) {
  const out = new Set();
  for (const effect of [...(item?.effects ?? [])]) {
    if (effect?.disabled) continue;
    for (const change of effect.changes ?? []) if (change?.key) out.add(String(change.key));
  }
  return out;
}

/** The default resolver: the classes feature's, which completes class progressions, else lib's. */
const defaultResolve = (value, level, scales) => (globalThis.acksExtras?.classes?.resolveLevelValue ?? resolveLevelValue)(value, level, scales);

/** A value as a finite number at `scales`, or null. */
function resolveValue(value, scales, resolve) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value == null) return null;
  let n = null;
  try {
    n = resolve(value, scales.level, scales);
  } catch {
    return null;
  }
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/**
 * One spec's value for the actor holding `item`, as `standingModifiers` values
 * it: at the actor's level and the ability's rank (`rankOf`). Null when it does not resolve.
 *
 * @param {object} actor
 * @param {object} item the ability carrying the spec
 * @param {object} spec
 * @param {{resolve?: Function}} [options]
 * @returns {{value: number|null, level: number, rank: number}}
 */
export function modifierValue(actor, item, spec, { resolve = defaultResolve } = {}) {
  const scales = { level: ladderLevel(actor), rank: rankOf(actor, item) };
  return { value: resolveValue(spec?.value, scales, resolve), level: scales.level, rank: scales.rank };
}

/**
 * The modifiers an actor's abilities carry for one target that a ROLL gate
 * decides (`registerGate`'s `at: "roll"`), on an actor of any type: `[{item,
 * spec, index, gate, value}]` with the value resolved as `standingModifiers`
 * resolves it. Copies of one definition count once. A spec that does not
 * resolve to a nonzero number is left out, as is one the actor imposes on an
 * opponent. The gate itself is NOT asked: the roll holds the context it needs
 * (`gateVerdict`), and settles the rows it admits (`resolveStacking`).
 *
 * @param {object} actor
 * @param {string} target a modifier target, `attackThrow` for the attack throw
 * @param {{resolve?: Function}} [options]
 */
export function rollGatedModifiers(actor, target, { resolve = defaultResolve } = {}) {
  const out = [];
  if (!actor?.items) return out;
  const seen = new Set();
  for (const item of actor.items) {
    if (item?.type !== "ability") continue;
    const effects = extrasOf(item)?.effects;
    if (!Array.isArray(effects)) continue;
    const key = definitionKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    effects.forEach((spec, index) => {
      if (spec?.target !== target || spec.appliesTo === "opponent") return;
      const disposition = modifierDisposition(spec, { actorType: actor.type });
      if (disposition?.kind !== DISPOSITION.AT_ROLL || disposition.reason !== "gate") return;
      const { value } = modifierValue(actor, item, spec, { resolve });
      if (value === null || value === 0) return;
      out.push({ item, spec, index, gate: disposition.gate, value });
    });
  }
  return out;
}

/**
 * The rows of one `modifier` target an actor's abilities carry, whatever the
 * disposition, for the feature that consumes the target: `[{item, spec, index,
 * value}]` in item and row order, `value` resolved as `standingModifiers`
 * resolves it (null where it does not). Copies of one definition count once. A
 * row is read as it is stored; the caller decides what its gate, its subject
 * and its scope mean. Any actor type.
 *
 * @param {object} actor
 * @param {string} target a modifier target
 * @param {{resolve?: Function}} [options]
 */
export function consumedRows(actor, target, { resolve = defaultResolve } = {}) {
  const out = [];
  if (!actor?.items) return out;
  const seen = new Set();
  for (const item of actor.items) {
    if (item?.type !== "ability") continue;
    const effects = extrasOf(item)?.effects;
    if (!Array.isArray(effects)) continue;
    const key = definitionKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    effects.forEach((spec, index) => {
      if (spec?.type !== "modifier" || spec.target !== target) return;
      out.push({ item, spec, index, value: modifierValue(actor, item, spec, { resolve }).value });
    });
  }
  return out;
}

/**
 * How to find each proficiency whose term a crossing or a run reads, for
 * `proficiencyTerm`: its capability `token`, a name `pattern` for a hand-made
 * ability, the `defId` of its imported definition, and the `target` of the row
 * that carries the term. Swimming (RR p. 119) is a `proficiencyThrow` row of its
 * own; Acrobatics (RR p. 105), Endurance (RR p. 110), Cat Burglary (RR p. 108) and
 * Contortionism (RR p. 109) are `save` rows. A crossing asks Contortionism of one save alone,
 * so it carries the `forWhat`; a caller asking of the others passes its own.
 * Cat Burglary's two `proficiencyThrow` rows are asked for with their own
 * `target` and `forWhat` over this query (`mountaineering.mjs` `catBurglaryTerm`).
 */
export const PROFICIENCY_QUERIES = Object.freeze({
  swimming: Object.freeze({ token: "kw:swimming", pattern: /\bswimming\b/i, defId: "def.prof.swimming", cite: "RR p.119", target: "proficiencyThrow", forWhat: "Swimming" }),
  acrobatics: Object.freeze({ token: "kw:acrobatics", pattern: /acrobatics/i, defId: "def.prof.acrobatics", cite: "RR p.105", target: "save" }),
  endurance: Object.freeze({ token: "kw:endurance", pattern: /^endurance\b/iu, defId: "def.prof.endurance", cite: "RR p.110", target: "save" }),
  catBurglary: Object.freeze({ token: "kw:catburglary", pattern: /cat\s*burglary/i, defId: "def.prof.catBurglary", cite: "RR p.108", target: "save" }),
  contortionism: Object.freeze({ token: "kw:contortionism", pattern: /contortionism/i, defId: "def.prof.contortionism", cite: "RR p.109", target: "save", forWhat: "Paralysis" }),
  // Healing's `patients` limitation and `patientCare` roll are read by `proficiencyRows` (RR p. 112).
  healing: Object.freeze({ token: "kw:healing", pattern: /^healing\b/iu, defId: "def.prof.healing", cite: "RR p.112" }),
  // Mountaineering (RR p. 115) carries no modifier: its limitation and outcome rows are read by `proficiencyRows`.
  mountaineering: Object.freeze({ token: "kw:mountaineering", pattern: /mountaineering/i, defId: "def.prof.mountaineering", cite: "RR p.115" }),
});

/**
 * The imported rows of one proficiency, for a feature that reads rows a
 * `modifier` query cannot (a limitation's figure, an outcome's band): null
 * where the actor holds none, else `{rows, library, rolls, libraryRolls, rank, label, cite, itemId}`.
 * `rows` are the holder's own `effects`, `library` those of the world's
 * imported definition `defId`, which a reader falls back to row by row, since a
 * holder copied before a row was imported lacks it. The holder is found as
 * `proficiencyTerm` finds it.
 *
 * @param {object} actor
 * @param {{token?: string, pattern?: RegExp, defId?: string, cite?: string}} query
 * @returns {{rows: object[], library: object[], rolls: object[], libraryRolls: object[], rank: number, label: string, cite: string, itemId: string|null}|null}
 */
export function proficiencyRows(actor, { token, pattern, defId, cite = "" } = {}) {
  const holder = heldAbility(actor, token, pattern);
  if (!holder) return null;
  let def = null;
  try {
    def = defId ? byCookbookId("Item", defId, { original: true }) : null;
  } catch {
    def = null;
  }
  const listOf = (item, key = "effects") => (Array.isArray(extrasOf(item)?.[key]) ? extrasOf(item)[key] : []);
  return {
    rows: listOf(holder),
    library: listOf(def),
    rolls: listOf(holder, "rolls"),
    libraryRolls: listOf(def, "rolls"),
    rank: rankOf(actor, holder),
    label: String(holder.name ?? ""),
    cite: cite || itemCite(holder),
    itemId: holder.id ?? null,
  };
}

/**
 * Resolves once the imported definition of every `PROFICIENCY_QUERIES`
 * proficiency is held, in one narrow read, so `proficiencyTerm` finds the figure
 * a holder's own row lacks. A caller that can wait awaits it before it builds a
 * row or a roll that reads a term. A read that fails is reported by the library
 * and leaves the term blank, as an unimported definition does.
 * @returns {Promise<void>}
 */
export async function proficiencyTermsReady() {
  const ids = new Set(Object.values(PROFICIENCY_QUERIES).map((q) => q.defId));
  try {
    await libraryDocsWhere("Item", (row) => ids.has(cookbookId(row)) && !row.flags?.[MODULE_ID]?.templatePart);
  } catch {
    /* the term reads as it does with the definition not imported */
  }
}

/**
 * The first `modifier` row of `effects` that adds to `target`, for a roll about
 * `forWhat`: `{spec, index}` or null. A row with no `forWhat` is not narrowed
 * and answers any; a save's narrowing is compared as the system's save key
 * (`saveKeyOf`), any other as its folded words. The row's `condition` is not
 * read: the caller is the situation it names.
 */
function termRow(effects, target, forWhat) {
  const same = (a, b) => (target === "save" ? saveKeyOf(a) === saveKeyOf(b) : slug(a) === slug(b));
  const wanted = String(forWhat ?? "").trim();
  for (let index = 0; index < (effects?.length ?? 0); index++) {
    const spec = effects[index];
    if (spec?.type !== "modifier" || spec.target !== target || (spec.mode && spec.mode !== "add")) continue;
    const narrowed = String(spec.forWhat ?? "").trim();
    if (wanted && narrowed && !same(narrowed, wanted)) continue;
    return { spec, index };
  }
  return null;
}

/**
 * What one proficiency adds to a roll a feature owns, read once from the
 * proficiency's own imported `modifier` row: null where the actor holds none,
 * else `{value, label, cite, itemId, index, from, standAside}`.
 *
 * The holder is the first ability item answering `token`, else the first whose
 * name matches `pattern`. The row is the first of its `modifier` specs that
 * adds to `target` for `forWhat` (an absent `forWhat` asks for any). `value` is
 * the holder's own row, else the world's imported definition `defId` read the
 * same way (`from` is `"item"` or `"library"`), else null; a row that does not
 * resolve to a nonzero number is no figure, and a figure is never invented, so
 * a holder with none answers `value: null` and `from: null`. `cite` is the
 * query's page, else the one the holder was read from. `standAside` is set when an
 * enabled Active Effect of the holder's own writes the row's field: the caller
 * then adds 0.
 *
 * @param {object} actor
 * @param {object} query
 * @param {string} [query.token] capability token the holder answers
 * @param {RegExp} [query.pattern] name of a hand-made holder
 * @param {string} [query.defId] cookbook id of the imported definition
 * @param {string} [query.cite] the page that definition prints on
 * @param {string} query.target the `modifier` target of the row
 * @param {string} [query.forWhat] the roll asked about; absent matches any row
 * @param {Function} [query.resolve] replaces the level-value resolver
 * @returns {{value: number|null, label: string, cite: string, itemId: string|null, index: number|null, from: "item"|"library"|null, standAside: boolean}|null}
 */
export function proficiencyTerm(actor, { token, pattern, defId, cite = "", target, forWhat, resolve = defaultResolve } = {}) {
  const abilities = [...(actor?.items ?? [])].filter((i) => i?.type === "ability");
  const holder = heldAbility(actor, token, pattern);
  if (!holder) return null;
  const figure = (item, row) => {
    const { value } = modifierValue(actor, item, row.spec, { resolve });
    return value !== null && value !== 0 ? value : null;
  };
  const result = { value: null, label: String(holder.name ?? ""), cite: cite || itemCite(holder), itemId: holder.id ?? null, index: null, from: null, standAside: false };
  let row = termRow(extrasOf(holder)?.effects, target, forWhat);
  let value = row ? figure(holder, row) : null;
  let from = "item";
  if (value === null) {
    let def = null;
    try {
      def = defId ? byCookbookId("Item", defId, { original: true }) : null;
    } catch {
      def = null;
    }
    row = def ? termRow(extrasOf(def)?.effects, target, forWhat) : null;
    value = row ? figure(def, row) : null;
    from = "library";
  }
  if (value === null) return result;
  const written = new Set(abilities.filter((i) => definitionKey(i) === definitionKey(holder)).flatMap((i) => [...ownEffectPaths(i)]));
  const standAside = modifierPaths(row.spec, actor.type).some((p) => written.has(p.path));
  return { ...result, value, index: row.index, from, standAside };
}

/**
 * The picks recorded on one ability copy: the abilities feature's reading
 * where it is live (it also reads a pick named in the item's name), else the
 * stored `selections` array. Trimmed, blanks dropped.
 */
function picksOf(item) {
  const api = globalThis.acksExtras?.abilities;
  if (api?.selectionsOf) {
    try {
      return [...api.selectionsOf(item)].map((s) => String(s).trim()).filter(Boolean);
    } catch {
      /* fall through */
    }
  }
  const stored = extrasOf(item)?.selections;
  return Array.isArray(stored) ? stored.map((s) => String(s).trim()).filter(Boolean) : [];
}

/**
 * The `spellcastingMod` rows an actor's abilities and worn gear carry, for the cast to match
 * against a spell: `[{item, spec, index, value, selections, ref, unverified}]`
 * in item and row order. Copies of one definition (one cookbook id, else one
 * name) count once, read from the first copy; `selections` is every copy's
 * picks pooled, each once, so an ability taken once per element names each
 * element. `value` is the row's located figure at the actor's level and the
 * ability's rank, resolved as `modifierValue` resolves it, and is null when
 * the row carries none (a blank figure applies nothing, and the row is kept so
 * a surface can name it). A carried item's rows (`gearCastingRows`) are its own
 * and are never pooled with another's of its name; `gear` marks them. `ref` is `{id, provides}`, what `stackingPart`
 * builds a part from, and `unverified` is true for a row the prose scan wrote.
 * The row's narrowing fields are on `spec`; nothing is matched to a spell here.
 * Any actor type.
 *
 * @param {object} actor
 * @param {{resolve?: Function}} [options]
 */
export function spellcastingRows(actor, { resolve = defaultResolve } = {}) {
  const out = [];
  if (!actor?.items) return out;
  const groups = new Map();
  for (const item of actor.items) {
    if (item?.type !== "ability") continue;
    const effects = extrasOf(item)?.effects;
    if (!Array.isArray(effects) || effects.every((e) => !(e?.type === "spellcastingMod"))) continue;
    const key = definitionKey(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const copies of groups.values()) {
    const item = copies[0];
    const extras = extrasOf(item) ?? {};
    const selections = [...new Set(copies.flatMap(picksOf))];
    const ref = { id: cookbookId(item) || null, provides: extras.provides ?? [] };
    const unverified = isUnverified(item);
    extras.effects.forEach((spec, index) => {
      if (spec?.type !== "spellcastingMod") return;
      const { value } = modifierValue(actor, item, spec, { resolve });
      out.push({ item, spec, index, value, selections, ref, unverified });
    });
  }
  return [...out, ...gearCastingRows(actor, (item, spec) => modifierValue(actor, item, spec, { resolve }).value)];
}

/**
 * Whether two parts on one field stack. A pair either part names in
 * `stacksWith` adds. Otherwise two abilities that provide one capability do
 * not stack, nor does a pair either part names in `notStacksWith`.
 */
function conflicts(a, b) {
  const named = (part, refs) => (refs ?? []).some((ref) => satisfies([part.ref], ref));
  if (named(b, a.stacksWith) || named(a, b.stacksWith)) return false;
  if (named(b, a.notStacksWith) || named(a, b.notStacksWith)) return true;
  const capsA = new Set(a.caps);
  return b.caps.some((c) => capsA.has(c));
}

/**
 * The capabilities a `{id, provides}` reference provides, its own id's
 * included, folded: `def.<kind>.<slug>` gives `kw:<slug>`.
 */
export function capabilitiesOf(ref) {
  const out = [];
  if (ref?.id) {
    const tail = slug(String(ref.id).split(".").slice(2).join(""));
    if (tail) out.push(`kw:${tail}`);
  }
  for (const p of ref?.provides ?? []) out.push(String(p).toLowerCase());
  return out;
}

/**
 * The one way to build a part `resolveStacking` can order: `{value, label}` and
 * the reference (`{id, provides}`) it stacks as, with the capabilities that
 * reference provides and the refs it names in `stacksWith` and
 * `notStacksWith`. Any other field (the caller's own) rides along unchanged.
 * `resolveStacking` reads `caps` and `ref` on every part, so a part built any
 * other way throws there.
 * @param {{value?: number, label?: string, ref?: object, stacksWith?: string[], notStacksWith?: string[], [own: string]: unknown}} [part]
 */
export function stackingPart({ value, label, ref = {}, stacksWith = [], notStacksWith = [], ...rest } = {}) {
  return { ...rest, value, label, ref, caps: capabilitiesOf(ref), stacksWith, notStacksWith };
}

/**
 * The part one modifier row of an ability stacks as on a roll: two rows stand
 * apart only where one names the other, never by a shared capability. An entry
 * that is another's second name also stands apart from it and its other names.
 * @param {unknown} held the ability
 * @param {unknown} row its effect
 * @param {{value: number}} fields the row's figure, and any field to ride along
 * @returns {object}
 */
export function abilityRowPart(held, row, fields) {
  const item = /** @type {{name?: string, flags?: {"acks-extras"?: {extras?: {provides?: string[], aliasOf?: string}}}}} */ (held);
  const effect = /** @type {{notStacksWith?: string[]}} */ (row);
  const { provides = [], aliasOf } = item.flags?.["acks-extras"]?.extras ?? {};
  const notStacksWith = [...(effect.notStacksWith ?? []), ...capabilitiesOf({ id: aliasOf })];
  const part = /** @type {object} */ (stackingPart({ label: item.name, ...fields, ref: { id: cookbookId(item) || null, provides }, notStacksWith }));
  return { ...part, caps: [] };
}

/**
 * The parts on one field that apply after stacking: the largest first, each
 * kept unless it conflicts with one already kept. Returns the kept parts in
 * their input order and the dropped ones, each carrying the part it yielded to.
 */
export function resolveStacking(parts) {
  const order = [...parts].sort((x, y) => y.value - x.value);
  const kept = [];
  const dropped = [];
  for (const part of order) {
    const over = kept.find((k) => conflicts(k, part));
    if (over) dropped.push({ ...part, yieldsTo: over.label });
    else kept.push(part);
  }
  return { kept: parts.filter((p) => kept.includes(p)), dropped };
}

/**
 * Every typed modifier an actor's abilities carry, resolved for this actor.
 *
 * `parts` are the contributions to write, after stacking and stand-aside:
 * `[{path, type, value, itemId, index, key, label, target, unverified,
 * gated}]`, in item and spec order. `listed` are the specs that carry a
 * number for a field this actor has and are not applied, each with its
 * `kind` and `reason` (a gate that answered no, a condition, a roll scope, a
 * value that did not resolve, a stand-aside, a larger peer), for a surface
 * that names what it leaves out.
 *
 * @param {object} actor
 * @param {{ctx?: object, resolve?: Function}} [options] `ctx` reaches every
 *   gate evaluator (the loadout, for one); `resolve(value, level, scales)`
 *   replaces the level-value resolver.
 */
export function standingModifiers(actor, { ctx = {}, resolve = defaultResolve } = {}) {
  const result = { parts: [], listed: [] };
  const actorType = actor?.type;
  if (!MODIFIER_PATHS[actorType] || !actor?.items) return result;
  const level = ladderLevel(actor);

  // Copies of one definition are one ability at a rank.
  const groups = new Map();
  for (const item of actor.items) {
    if (item?.type !== "ability") continue;
    const effects = extrasOf(item)?.effects;
    if (!Array.isArray(effects) || effects.every((e) => !(e?.type === "modifier"))) continue;
    const key = definitionKey(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const candidates = [];
  for (const copies of groups.values()) {
    const item = copies[0];
    const extras = extrasOf(item) ?? {};
    const ref = { id: cookbookId(item) || null, provides: extras.provides ?? [] };
    const caps = capabilitiesOf(ref);
    const scales = { level, rank: rankOf(actor, item) };
    const standAside = new Set(copies.flatMap((c) => [...ownEffectPaths(c)]));
    const unverified = isUnverified(item);
    const label = String(item.name ?? "");
    extras.effects.forEach((spec, index) => {
      const disposition = modifierDisposition(spec, { actorType });
      if (!disposition || !disposition.paths.length) {
        if (disposition && (disposition.kind === DISPOSITION.AT_ROLL || disposition.kind === DISPOSITION.SITUATIONAL)) {
          result.listed.push({ itemId: item.id, index, label, target: spec.target, kind: disposition.kind, reason: disposition.reason, unverified });
        }
        return;
      }
      const base = { itemId: item.id, index, key: specKey(spec), label, target: spec.target, unverified };
      let value = /** @type {number | null} */ (resolveValue(spec.value, scales, resolve));
      // A field an enabled effect of the ability's own writes is listed as stood
      // aside whatever else would list it: that effect, not this row, is what
      // the field carries, a started quick effect included.
      const listAll = (kind, reason) => {
        for (const p of disposition.paths) result.listed.push({ ...base, path: p.path, kind, reason: standAside.has(p.path) ? "standAside" : reason, value });
      };
      if (value === null || value === 0) return listAll(disposition.kind, "unresolved");
      if (disposition.kind === DISPOSITION.SITUATIONAL) return listAll(disposition.kind, disposition.reason);
      let gated = false;
      if (disposition.kind === DISPOSITION.GATED) {
        const verdict = gateVerdict(actor, disposition.gate, { ...ctx, value });
        if (verdict === null) return listAll(DISPOSITION.SITUATIONAL, "gate");
        if (verdict === false || verdict === 0) return listAll(disposition.kind, verdict === 0 ? "covered" : "gateOff");
        if (verdict !== true) value = Number(verdict);
        gated = true;
      }
      for (const p of disposition.paths) {
        if (standAside.has(p.path)) {
          result.listed.push({ ...base, path: p.path, kind: disposition.kind, reason: "standAside", value });
          continue;
        }
        candidates.push({ ...base, path: p.path, type: p.type, value, gated, ref, caps, stacksWith: spec.stacksWith ?? [], notStacksWith: spec.notStacksWith ?? [] });
      }
    });
  }

  // Stacking is decided per field, among the parts that reach it.
  const byPath = new Map();
  for (const c of candidates) {
    if (!byPath.has(c.path)) byPath.set(c.path, []);
    byPath.get(c.path).push(c);
  }
  const kept = new Set();
  for (const parts of byPath.values()) {
    const { kept: k, dropped } = resolveStacking(parts);
    for (const p of k) kept.add(p);
    for (const d of dropped) {
      result.listed.push({ itemId: d.itemId, index: d.index, key: d.key, label: d.label, target: d.target, path: d.path, kind: DISPOSITION.STANDING, reason: "notStacking", value: d.value, yieldsTo: d.yieldsTo, unverified: d.unverified });
    }
  }
  for (const c of candidates) {
    if (!kept.has(c)) continue;
    const { ref: _r, caps: _c, stacksWith: _s, notStacksWith: _n, ...part } = c;
    result.parts.push(part);
  }
  return result;
}
