// @ts-check
/* global game */
/**
 * The roll gates that describe an attack's moment, registered through
 * `typed-modifiers.mjs` `registerGate` with `at: "roll"`: the target's
 * condition (`targetCondition`), the encounter's round (`combatRound`), the
 * two sides of the fight (`outnumbering`), the distance to the target
 * (`rangeBand`), an opponent open to an ambush (`ambush`) and a conjunction of those (`allOf`). They are the roll-gate half of `roll-gates.mjs`, which asks
 * them with the attack's context and labels the row they admit.
 *
 * Each evaluator answers true, false, or null, and null whenever the context
 * to decide is missing (no token, no target, no combat, a figure the import did
 * not read): a gate never guesses. A figure a gate compares against (`round`,
 * `ratio`) arrives on the gate from the imported table, never from here.
 *
 * The context is the attack's own: `token` (the attacker's token), `target` and
 * `targetActor` (the first targeted token and its actor), `item` (the weapon)
 * and `type` (the delivery, `melee` or `missile`). See `docs/lib/API.md`,
 * "Typed modifiers", for what each gate reads.
 *
 * Foundry-free: every read goes through the objects the context holds.
 */
import { registerGate, gateVerdict } from "./typed-modifiers.mjs";
import { CONDITIONS, conditionSet, subjectOf } from "./conditions.mjs";
import { areEnemies } from "./actor-read.mjs";
import { tokenGapFeet } from "./distance-units.mjs";
import { numOrNull as finite } from "./util.mjs";
import { holdsAbility } from "./capabilities.mjs";
import { bodyCount } from "./group-logic.mjs";
import { outOfFight } from "./hp-logic.mjs";

/**
 * A roll gate as the import wrote it: the fields each kind reads, unchecked.
 * @typedef {object} RollGate
 * @property {unknown} [condition]
 * @property {unknown} [round]
 * @property {unknown} [ratio]
 * @property {unknown} [strict]
 * @property {unknown} [side]
 * @property {unknown} [of]
 * @property {unknown} [band]
 */

/**
 * The attack a roll gate is asked about.
 * @typedef {object} GateContext
 * @property {TokenDocument | null} [token] the attacker's token
 * @property {TokenDocument | null} [target] the first targeted token
 * @property {import("./conditions.mjs").ActorLike | null} [targetActor]
 * @property {{system?: {range?: Record<string, unknown> | null} | null} | null} [item] the weapon
 * @property {string} [type] the delivery: `melee`, `missile` or `thrown`
 * @property {string | null} [direction] the direction picked in the dialog, core's own value
 * @property {string | null} [side] the side the map reads the attacker on
 */

/** The bands a `rangeBand` gate names: melee, and the three bands of a ranged weapon, nearest first. */
export const RANGE_BANDS = Object.freeze(["melee", "short", "medium", "long"]);

/**
 * The non-blank strings of a value that is one string or a list of them.
 * @param {unknown} value
 * @returns {string[]}
 */
const wordsOf = (value) => {
  /** @type {unknown[]} */
  const list = Array.isArray(value) ? value : [value];
  return list.map((w) => (typeof w === "string" ? w.trim() : "")).filter(Boolean);
};

/**
 * The combats the world holds, none before the game has them.
 * @returns {Iterable<Combat> | undefined}
 */
function worldCombats() {
  return typeof game === "undefined" ? undefined : game.combats;
}

/**
 * The encounter the attacker's token fights in, or null. Core's
 * `token.combatant` reads only the combat this client's tracker views, so a
 * token fighting in another one is looked for among every combat: a combatant
 * of that token on that scene, the active combat first, then a begun one.
 * @param {TokenDocument | null | undefined} token
 * @returns {Combat | null}
 */
function combatOf(token) {
  const combatant = token?.combatant;
  const own = combatant?.parent ?? combatant?.combat ?? null;
  if (own || !token?.id) return own;
  const sceneId = token.parent?.id ?? null;
  /** @param {Combat} combat */
  const holds = (combat) => [...combat.combatants].some((c) =>
    c.tokenId === token.id && (!sceneId || (c.sceneId ?? combat.scene?.id ?? sceneId) === sceneId));
  const found = [...(worldCombats() ?? [])].filter(holds);
  return found.find((c) => c.active) ?? found.find((c) => c.round > 0) ?? found[0] ?? null;
}

/**
 * Whether the attacker's target carries any of the conditions the gate names
 * (`gate.condition`, one id of the conditions catalogue or a list). A state
 * the carried one implies counts; an id the catalogue does not hold is
 * ignored, and a gate naming none is undecided, as is an attack with no target.
 * @param {RollGate | null | undefined} gate
 * @param {GateContext | null | undefined} ctx
 * @returns {boolean | null}
 */
export function targetConditionHolds(gate, ctx) {
  const wanted = wordsOf(gate?.condition).filter((id) => CONDITIONS[id]);
  const statuses = ctx?.targetActor?.statuses;
  if (!wanted.length || !statuses) return null;
  // The subject's statuses leave out those only an implying status carries, so a shut-out condition takes them with it.
  const carried = conditionSet(subjectOf(ctx.targetActor)?.statuses ?? statuses);
  return wanted.some((id) => carried.has(id));
}

/**
 * Whether the encounter's round is the one the gate names: `gate.round` as a
 * number is that round exactly, as `{from, to}` the rounds from one to the
 * other inclusive, either bound optional. Undecided for a token in no combat, a
 * combat not yet begun (round 0), or a gate naming no round.
 * @param {RollGate | null | undefined} gate
 * @param {GateContext | null | undefined} ctx
 * @returns {boolean | null}
 */
export function combatRoundHolds(gate, ctx) {
  const round = combatOf(ctx?.token)?.round;
  if (round === undefined || !Number.isInteger(round) || round < 1) return null;
  const named = gate?.round;
  if (named && typeof named === "object") {
    const from = "from" in named ? finite(named.from) : null;
    const to = "to" in named ? finite(named.to) : null;
    if (from === null && to === null) return null;
    return (from === null || round >= from) && (to === null || round <= to);
  }
  const exact = finite(named);
  return exact === null ? null : round === exact;
}

/**
 * The bodies on the attacker's side and on the opposing one among the combatants not down.
 * @param {Combat} combat
 * @param {TokenDocument} attacker
 * @returns {{own: number, opposing: number}}
 */
function sideBodies(combat, attacker) {
  let own = 0;
  let opposing = 0;
  for (const combatant of combat.combatants) {
    const token = combatant.token;
    if (!token || outOfFight(combatant)) continue;
    const enemies = areEnemies(attacker, token);
    if (enemies === null) continue;
    /** @type {Actor | null} */
    const actor = combatant.actor ?? token.actor ?? null;
    const bodies = actor ? bodyCount(actor) : 1;
    if (enemies) opposing += bodies;
    else own += bodies;
  }
  return { own, opposing };
}

/**
 * Whether the attacker's side outnumbers the opposing side by at least
 * `gate.ratio` (the attackers' count against ratio times the opponents'), or
 * with `gate.side: "against"` the opposing side the attacker's.
 *
 * Sides are the friendly and the hostile token dispositions (`areEnemies`),
 * counted among the combatants of the attacker's own combat that are not down
 * (`outOfFight`: defeated, at zero hit points or below, surrendered or captured), the
 * attacker included in its side. A combatant counts the bodies it stands for
 * (`bodyCount`: a stack its living bodies, any other actor one; a combatant
 * whose actor cannot be read counts one). A neutral or secret attacker, a token
 * in no combat, a gate that is no clause, and a fight with nobody on the other
 * side are undecided.
 *
 * A gate with no ratio is a clause that prints none (`gate.strict`): the
 * comparison is then strictly more, the attacker's side over the opposing one
 * (or with `side: "against"` the opposing over the attacker's). With neither a
 * ratio nor `strict` the gate is a ratio the import failed to read, and
 * undecided.
 * @param {RollGate | null | undefined} gate
 * @param {GateContext | null | undefined} ctx
 * @returns {boolean | null}
 */
export function outnumberingHolds(gate, ctx) {
  const ratio = Number(gate?.ratio);
  const strict = gate?.strict === true && !(ratio > 0);
  const combat = combatOf(ctx?.token);
  if ((!(ratio > 0) && !strict) || !combat || !ctx?.token || areEnemies(ctx.token, ctx.token) === null) return null;
  const { own, opposing } = sideBodies(combat, ctx.token);
  if (opposing === 0) return null;
  if (strict) return gate.side === "against" ? opposing > own : own > opposing;
  return gate?.side === "against" ? opposing >= ratio * own : own >= ratio * opposing;
}

/**
 * Whether every gate of `gate.of` (a list of gates, each asked through
 * `gateVerdict` with the same context) holds. Any gate false is false; all true
 * is true; otherwise, with none false and one undecided, the answer is
 * undecided. An empty or missing list is undecided.
 * @param {Actor | null | undefined} actor
 * @param {RollGate | null | undefined} gate
 * @param {GateContext | undefined} ctx
 * @returns {boolean | null}
 */
export function allOfHolds(actor, gate, ctx) {
  /** @type {unknown[]} */
  const parts = Array.isArray(gate?.of) ? gate.of : [];
  if (!parts.length) return null;
  const verdicts = parts.map((part) => {
    /** @type {unknown} */
    const verdict = gateVerdict(actor, part, ctx);
    return verdict === true || verdict === false ? verdict : null;
  });
  if (verdicts.includes(false)) return false;
  return verdicts.every((v) => v === true) ? true : null;
}

/**
 * The band the target stands in, from the weapon's own range figures: `melee`
 * for a melee attack, else the first of short, medium and long whose reach the
 * token gap (feet) does not exceed. Null where the delivery, the gap or the
 * weapon's figures cannot say, and beyond the long reach.
 * @param {GateContext | null | undefined} ctx
 * @returns {string | null}
 */
export function rangeBandOf(ctx) {
  if (ctx?.type === "melee") return "melee";
  if (ctx?.type !== "missile" && ctx?.type !== "thrown") return null;
  if (!ctx.token || !ctx.target) return null;
  const gap = tokenGapFeet(ctx.token, ctx.target);
  const range = ctx.item?.system?.range;
  if (gap === null || !range) return null;
  for (const band of RANGE_BANDS.slice(1)) {
    const reach = Number(range[band]);
    if (Number.isFinite(reach) && reach > 0 && gap <= reach) return band;
  }
  return null;
}

/**
 * Whether the attack's range band is one the gate names (`gate.band`, one band or a list); undecided where the band is.
 * @param {RollGate | null | undefined} gate
 * @param {GateContext | null | undefined} ctx
 * @returns {boolean | null}
 */
export function rangeBandHolds(gate, ctx) {
  const wanted = wordsOf(gate?.band).filter((band) => RANGE_BANDS.includes(band));
  if (!wanted.length) return null;
  const band = rangeBandOf(ctx);
  return band === null ? null : wanted.includes(band);
}

/** The bands an ambush reaches, and those the Sniping proficiency adds (RR p. 105, p. 119). */
const AMBUSH_BANDS = Object.freeze({ own: ["melee", "short"], sniper: [...RANGE_BANDS] });

/**
 * Whether the attack can be an ambush (RR p. 105): the target is vulnerable, or
 * taken from its rear, and the attack is in melee or in a band the attacker
 * may ambush at. A backstab picked in the dialog is the system's own and never
 * an ambush beside it.
 * @param {Actor | null | undefined} actor
 * @param {GateContext | null | undefined} ctx
 * @returns {boolean | null}
 */
function ambushHolds(actor, ctx) {
  if (ctx?.direction === "backstab") return false;
  const open = ctx?.side === "rear" && ctx.direction === "flank" ? true : targetConditionHolds({ condition: "vulnerable" }, ctx);
  if (open !== true) return open;
  return rangeBandHolds({ band: holdsAbility(actor, "kw:sniping", /^sniping$/iu) ? AMBUSH_BANDS.sniper : AMBUSH_BANDS.own }, ctx);
}

/**
 * Registers one roll gate kind with its evaluator.
 * @param {string} kind
 * @param {(actor: Actor | null | undefined, gate: RollGate | null | undefined, ctx: GateContext | undefined) => boolean | null} evaluate
 */
const registerRollGate = (kind, evaluate) => {
  registerGate(kind, evaluate, { at: "roll" });
};

registerRollGate("targetCondition", (_actor, gate, ctx) => targetConditionHolds(gate, ctx));
registerRollGate("combatRound", (_actor, gate, ctx) => combatRoundHolds(gate, ctx));
registerRollGate("outnumbering", (_actor, gate, ctx) => outnumberingHolds(gate, ctx));
registerRollGate("rangeBand", (_actor, gate, ctx) => rangeBandHolds(gate, ctx));
registerRollGate("ambush", (actor, _gate, ctx) => ambushHolds(actor, ctx));
registerRollGate("allOf", (actor, gate, ctx) => allOfHolds(actor, gate, ctx));
