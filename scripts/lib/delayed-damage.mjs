// @ts-check
/* global game, Hooks, ChatMessage, Roll */
/**
 * Damage that lands on its bearer a count of its turns after it was dealt: the
 * record, the clocks that bring it due, and the readers that apply it. A record
 * may owe a condition in place of damage (`state`), for a poison's onset.
 *
 * The record is a `flags["acks-extras"].delayedDamage` flag on an Active Effect
 * of the struck creature: a clock and the damage, a flat `amount` or a dice
 * `formula`, with the `source` and `cite` named on the card. The number of turns
 * or rounds, the amount and the formula are the carrier's, imported; nothing
 * here fixes one. It is its own flag and never `turnLife`, since the tracker
 * deletes a turn-life record as it comes due, before anything could apply the
 * damage (`status-effects.mjs`).
 *
 * The record keeps one of two clocks. The combat clock is the one of
 * `turn-life.mjs` (`{combatId, combatantId, edge, count, seen}`, counting the
 * bearer's own turns, one a round). The world clock is `{dueAt}`, a reading of
 * `game.time.worldTime` in seconds: a record made outside any fight starts on
 * it, and a record whose fight ends before it is due is moved onto it. A
 * `dueAt` that is present wins: a flag that still holds the combat fields beside
 * it is read as a world-clock record.
 *
 * `delayedDamageStep` and `delayedDamageDue` are the pure steps.
 * `liftDelayedDamage` is the combat reader, run on `TURN_BEGAN_HOOK`,
 * `TURN_ENDED_HOOK` and `ROUND_ENDED_HOOK`, which fire once per real turn or
 * round and not for a re-sort or a step back; `liftWorldDelayedDamage` is the world reader, run when the clock
 * moves forward; `convertDelayedDamage` moves a deleted fight's records onto the
 * world clock. A due record is deleted FIRST (a client whose delete fails
 * applies nothing, so the damage lands once), then the damage is written through
 * `adjustHp` and a card names source, cite and amount. A bearer that is gone or
 * down gets nothing; its record is deleted without a card.
 *
 * The rounds a fight still had to run become seconds at the world's round
 * length, read at the moment of conversion (`time-unit.mjs` `roundSeconds`).
 */
import { automated, automationOn } from "./automations.mjs";
import { MODULE_ID, LANG_PREFIX, FLAG_DELAYED_DAMAGE, ROUND_ENDED_HOOK, TURN_BEGAN_HOOK, TURN_ENDED_HOOK } from "./constants.mjs";
import { readTurnLife, turnLifeStep } from "./turn-life.mjs";
import { roundSeconds } from "./time-unit.mjs";
import { isPrimaryGM, makeLoc, numOrNull, unset } from "./util.mjs";
import { onWorldTimeAdvanced } from "./world-time.mjs";
import { actorsHolding, flaggedEffects } from "./record-holders.mjs";
import { serialLane } from "./lanes.mjs";
import { notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { actorDefenses, defenseFigures, defenseStage } from "./defenses.mjs";
import { amountAfter } from "./hp-logic.mjs";
import { fightOf } from "./actor-read.mjs";
import { timedConditionData } from "./timed-condition.mjs";

/** @typedef {import("./record-holders.mjs").EffectLike} EffectLike */
/** @typedef {import("./turn-life.mjs").TurnLife} TurnLife */
/** @typedef {import("./timed-condition.mjs").TimedState} TimedState */
/** @typedef {{types?: string[], share?: number, state?: TimedState, bearerId?: string}} Owed What a record may carry besides: the damage's types, which a defense reads as it lands, the share of the roll it deals, a condition in place of damage, or the bearer's own combatant where the clock counts another's turns. */
/** @typedef {{formula: string, source: string, cite: string, combatId?: string, combatantId?: string}} AfterHit What a hit deals again a round later, on the turn of the combatant named, else a round on by the world clock. */
/** @typedef {{amount: number|null, formula: string, source: string, cite: string} & Owed} Damage What a record deals and how the card names it. */
/** @typedef {TurnLife & Damage} CombatRecord A record on the combat clock. */
/** @typedef {{dueAt: number} & Damage} WorldRecord A record on the world clock. */
/** @typedef {CombatRecord|WorldRecord} DelayedRecord */
/** @typedef {{statuses?: {has?: (status: string) => boolean}}} Statused What `actorDown` reads of an actor. */
/** @typedef {{isDefeated?: boolean|undefined, name?: string|null|undefined, actor?: Actor.Implementation|null|undefined, token?: TokenDocument|null|undefined}} CombatantLike */
/** @typedef {{id?: string|null, combatants?: (Iterable<CombatantLike|null|undefined> & {get?: (id: string) => CombatantLike|undefined})|null}} CombatLike */
/** @typedef {EffectLike & {id: string, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, update: (data: Record<string, unknown>) => Promise<unknown>}} DocEffect An effect document, as an actor's own effects are. */
/** @typedef {Pick<import("./hp.mjs").HpResult, "ok" | "why" | "before" | "after">} HpResult What the hit-point writer answers for one target, as far as this file reads it. */
/** @typedef {{name: string, source: string, cite: string, amount: number, result: HpResult, condition?: string}} Landed */
/** @typedef {{roll: (formula: string) => unknown, damage: (hit: {actor: Actor.Implementation, combatant: CombatantLike|null, amount: number}) => Promise<HpResult>, post: (entry: Landed) => Promise<void>, soften?: (hit: {actor: Actor.Implementation, amount: number, record: DelayedRecord}) => number|null, afflict?: (hit: {actor: Actor.Implementation, combatant: CombatantLike|null, state: TimedState}) => Promise<string>}} DelayedDeps */

const loc = makeLoc(LANG_PREFIX);

/** The combat-clock keys a conversion takes off the flag. */
const COMBAT_KEYS = Object.freeze(["combatId", "combatantId", "edge", "count", "seen"]);

/**
 * A stored text field trimmed: a string or a number as written, blank for anything else.
 * @param {unknown} value
 * @returns {string}
 */
const wordsOf = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

/**
 * What a flag holds beside its damage, each key only where it is stated.
 * @param {Record<string, unknown>} raw
 * @returns {Owed}
 */
function owedOf(raw) {
  const types = Array.isArray(raw["types"]) ? raw["types"].map(wordsOf).filter(Boolean) : [];
  const share = numOrNull(raw["share"]);
  const state = isRecord(raw["state"]) ? raw["state"] : {};
  const status = wordsOf(state["status"]);
  const bearerId = wordsOf(raw["bearerId"]);
  return {
    ...(types.length > 0 ? { types } : {}),
    ...(share !== null && share !== 1 ? { share } : {}),
    ...(status ? { state: { status, lasts: wordsOf(state["lasts"]), unit: wordsOf(state["unit"]) } } : {}),
    ...(bearerId ? { bearerId } : {}),
  };
}

/**
 * A stored flag as a well-formed record, or null: a clock (the world's `dueAt`,
 * else a turn-life clock), a damage (a flat amount of zero or more, or a
 * formula) and the source it is named by. The page is blank where the carrier
 * read none. A world-clock record carries `dueAt` and no combat fields.
 *
 * @param {unknown} [raw]
 * @returns {DelayedRecord|null}
 */
export function readDelayedDamage(raw) {
  if (!isRecord(raw)) return null;
  const amount = numOrNull(raw["amount"]);
  const formula = typeof raw["formula"] === "string" ? raw["formula"].trim() : "";
  const owed = owedOf(raw);
  if ((amount === null || amount < 0) && !formula && !owed.state) return null;
  const damage = { amount: amount !== null && amount >= 0 ? amount : null, formula, source: wordsOf(raw["source"]), cite: wordsOf(raw["cite"]), ...owed };
  const dueAt = numOrNull(raw["dueAt"]);
  if (dueAt !== null) return { dueAt, ...damage };
  const life = readTurnLife(raw);
  return life ? { ...life, ...damage } : null;
}

/**
 * Whether a read record is on the world clock.
 * @param {DelayedRecord|null} record
 * @returns {record is WorldRecord}
 */
const onWorldClock = (record) => record !== null && "dueAt" in record;

/**
 * What one turn event does to a record: `{act, seen, record}`. `act` is `none`
 * (not this record's event, or nothing to write), `count` (a turn counted: write
 * `seen`), `apply` (due: delete, then deal the damage) or `drop` (due, but the
 * bearer is gone or down: delete and deal nothing). `bearer` is `{gone, down}`.
 * Pure over the clock of `turnLifeStep`. A world-clock record is never touched
 * by a turn.
 *
 * @param {unknown} raw  the stored flag
 * @param {{kind: "began"|"ended"|"roundEnded", combatId: string, combatantId: string}} event
 * @param {{gone?: boolean, down?: boolean}} [bearer]
 * @returns {{act: "none", seen: number, record: null}|{act: "none"|"count"|"apply"|"drop", seen: number, record: CombatRecord}}
 */
export function delayedDamageStep(raw, event, { gone = false, down = false } = {}) {
  const record = readDelayedDamage(raw);
  if (!record || onWorldClock(record)) return { act: "none", seen: 0, record: null };
  const step = turnLifeStep(record, event);
  if (!step.lift) return { act: step.seen !== record.seen ? "count" : "none", seen: step.seen, record };
  return { act: gone || down ? "drop" : "apply", seen: step.seen, record };
}

/**
 * What the world clock does to a record: `{act, record}`. `act` is `none` (not a
 * world-clock record, or not yet due), `apply` (due: delete, then deal the
 * damage) or `drop` (due, but the bearer is down: delete and deal nothing).
 * Pure.
 *
 * @param {unknown} raw  the stored flag
 * @param {number} worldTime  the clock's reading, in seconds
 * @param {{down?: boolean}} [bearer]
 * @returns {{act: "none", record: null}|{act: "apply"|"drop", record: WorldRecord}}
 */
export function delayedDamageDue(raw, worldTime, { down = false } = {}) {
  const record = readDelayedDamage(raw);
  const now = numOrNull(worldTime);
  if (!onWorldClock(record) || now === null || now < record.dueAt) return { act: "none", record: null };
  return { act: down ? "drop" : "apply", record };
}

/**
 * What a fight's end does to one of its combat-clock records: `{act, record}`.
 * `none` for a record that is not this fight's or already on the world clock;
 * `drop` for a bearer that is gone or down (nothing is owed); `convert` with the
 * world-clock `record`, due the rounds still to run from `now`. The rounds
 * still to run are the count less the turns seen, at least none, each a whole
 * round of `roundSeconds`. A reading of the clock that is no number leaves the
 * record as it is. Pure.
 *
 * @param {unknown} raw  the stored flag
 * @param {string} combatId  the fight that ended
 * @param {{now: number, roundSeconds: number, gone?: boolean, down?: boolean}} at
 * @returns {{act: "none", record: null}|{act: "drop", record: CombatRecord}|{act: "convert", record: WorldRecord}}
 */
export function delayedDamageToWorld(raw, combatId, { now, roundSeconds: seconds, gone = false, down = false }) {
  const record = readDelayedDamage(raw);
  if (!record || onWorldClock(record) || record.combatId !== combatId) return { act: "none", record: null };
  if (gone || down) return { act: "drop", record };
  const at = numOrNull(now);
  if (at === null) return { act: "none", record: null };
  const rounds = Math.max(record.count - record.seen, 0);
  const { amount, formula, source, cite } = record;
  return { act: "convert", record: { dueAt: Math.ceil(at + rounds * seconds), amount, formula, source, cite, ...owedOf(record) } };
}

/**
 * The Active Effect data that carries a record, or null for an ill-formed one:
 * what a feature that deals delayed damage creates on the struck creature's
 * actor. A `dueAt` (world seconds) puts it on the world clock, the combat
 * fields being left out; otherwise `edge` is `start` unless named and `seen` is
 * none.
 *
 * @param {{amount?: number, formula?: string, source: string, cite?: string, dueAt?: number, combatId?: string, combatantId?: string, count?: number, edge?: string, name?: string, img?: string} & Owed} p
 * @returns {{name: string, img?: string, flags: Record<string, Record<string, DelayedRecord>>}|null}
 */
export function delayedDamageEffectData({ amount, formula, source, cite = "", dueAt, combatId, combatantId, bearerId, count, edge = "start", name, img, types, share, state }) {
  const clock = numOrNull(dueAt) !== null ? { dueAt } : { combatId, combatantId, edge, count, seen: 0 };
  const record = readDelayedDamage({ ...clock, amount, formula, source, cite, types, share, state, ...(dueAt === undefined ? { bearerId } : {}) });
  if (!record) return null;
  return { name: name ?? source, ...(img ? { img } : {}), flags: { [MODULE_ID]: { [FLAG_DELAYED_DAMAGE]: record } } };
}

/**
 * Whether an actor is marked dead.
 * @param {Statused|null|undefined} actor
 * @returns {boolean}
 */
const actorDown = (actor) => actor?.statuses?.has?.("dead") === true;

/**
 * Whether a combatant is out of the fight: defeated by core's reading (`isDefeated`), or its actor marked dead.
 * @param {CombatantLike|null|undefined} combatant
 * @returns {boolean}
 */
const isDown = (combatant) => combatant?.isDefeated === true || actorDown(combatant?.actor);

/**
 * Every delayed-damage effect on `actors`, once each (one actor behind two combatants holds each record once).
 * @param {Iterable<Actor.Implementation|null|undefined>} actors
 * @returns {Generator<{actor: Actor.Implementation, effect: DocEffect, raw: unknown}>}
 */
const recordEffects = (actors) => /** @type {Generator<{actor: Actor.Implementation, effect: DocEffect, raw: unknown}>} */ (flaggedEffects(actors, FLAG_DELAYED_DAMAGE));

/**
 * Roll or read a due record's amount and write it: the entry that landed, or null when no amount could be read.
 * @param {Actor.Implementation} actor
 * @param {CombatantLike|null} combatant
 * @param {string} name
 * @param {DelayedRecord} record
 * @param {DelayedDeps} deps
 * @returns {Promise<Landed|null>}
 */
async function deal(actor, combatant, name, record, deps) {
  const { source, cite, state } = record;
  if (state) {
    const condition = await deps.afflict?.({ actor, combatant, state });
    return condition ? { name, source, cite, amount: 0, result: { ok: true }, condition } : null;
  }
  const rolled = record.amount ?? numOrNull(await deps.roll(record.formula));
  if (rolled === null || rolled < 0) return null;
  const amount = record.types || record.share !== undefined ? (deps.soften?.({ actor, amount: rolled, record }) ?? null) : rolled;
  if (amount === null) return { name, source, cite, amount: rolled, result: { ok: false, why: loc("delayedDamage.judge", { amount: rolled }) } };
  const result = await deps.damage({ actor, combatant, amount });
  return { name, source, cite, amount, result };
}

/**
 * The combatant that bears a combat-clock record: the one it names, else the one whose turns it counts.
 * @param {CombatLike|null|undefined} combat
 * @param {DelayedRecord|null} record
 * @returns {CombatantLike|null}
 */
const bearerOf = (combat, record) => (record && !onWorldClock(record) ? combat?.combatants?.get?.(record.bearerId ?? record.combatantId) : null) ?? null;

/**
 * Apply a turn event to every delayed-damage record on the actors of `combat`.
 * One actor behind two combatants holds each record once. The damage, its
 * rolling and its card are the `deps`' (`deps.roll(formula)` answers a number,
 * `deps.damage({actor, combatant, amount})` the `adjustHp` result,
 * `deps.post({...})` the card), so this is testable without Foundry.
 *
 * @param {CombatLike|null|undefined} combat
 * @param {string} combatantId  the combatant whose turn began or ended, blank as a round ends
 * @param {"began"|"ended"|"roundEnded"} kind
 * @param {DelayedDeps} deps
 * @returns {Promise<Landed[]>} what landed
 */
export async function liftDelayedDamage(combat, combatantId, kind, deps) {
  /** @type {Landed[]} */
  const landed = [];
  const event = { kind, combatId: combat?.id ?? "", combatantId };
  for (const { actor, effect, raw } of recordEffects([...(combat?.combatants ?? [])].map((holder) => holder?.actor))) {
    const read = readDelayedDamage(raw);
    const bearer = bearerOf(combat, read);
    const step = delayedDamageStep(raw, event, { gone: !bearer?.actor, down: isDown(bearer) });
    if (step.act === "none") continue;
    try {
      if (step.act === "count") {
        await effect.setFlag(MODULE_ID, FLAG_DELAYED_DAMAGE, { ...step.record, seen: step.seen });
        continue;
      }
      // Claim the record before dealing it: a delete that fails means another client has it.
      await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
      if (step.act !== "apply") continue;
      const entry = await deal(actor, bearer, bearer?.name ?? actor.name, step.record, deps);
      if (!entry) continue;
      landed.push(entry);
      await deps.post(entry);
    } catch (error) {
      console.error(`${MODULE_ID} | delayed damage on ${actor.name} could not be run`, error);
    }
  }
  return landed;
}

/**
 * Lift every world-clock record of `actors` that the clock's reading has
 * reached: delete first, then roll, write and post as `liftDelayedDamage` does.
 * A bearer marked dead gets nothing, and its record goes.
 *
 * @param {Iterable<Actor.Implementation|null|undefined>} actors  every actor that may hold a record
 * @param {number} worldTime  the clock's reading, in seconds
 * @param {DelayedDeps} deps
 * @returns {Promise<Landed[]>} what landed
 */
export async function liftWorldDelayedDamage(actors, worldTime, deps) {
  /** @type {Landed[]} */
  const landed = [];
  for (const { actor, effect, raw } of recordEffects(actors)) {
    const step = delayedDamageDue(raw, worldTime, { down: actorDown(actor) });
    if (step.act === "none") continue;
    try {
      await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
      if (step.act !== "apply") continue;
      const entry = await deal(actor, null, actor.name, step.record, deps);
      if (!entry) continue;
      landed.push(entry);
      await deps.post(entry);
    } catch (error) {
      console.error(`${MODULE_ID} | delayed damage on ${actor.name} could not be run`, error);
    }
  }
  return landed;
}

/**
 * A fight has ended: move each of its pending records onto the world clock.
 * `actors` is every actor that may hold one (the fight's own combatants may be
 * gone with their tokens, but a record lives on its actor). A record moves with
 * one write; one whose bearer is down is deleted with nothing owed (a bearer
 * that has left the fight is still struck, so its record moves).
 *
 * @param {CombatLike|null|undefined} combat
 * @param {Iterable<Actor.Implementation|null|undefined>} actors
 * @param {{now: number, roundSeconds: number}} clock  the clock's reading and the round's seconds, read by the caller at this moment
 * @returns {Promise<Array<{name: string, act: "convert"|"drop"}>>}
 */
export async function convertDelayedDamage(combat, actors, { now, roundSeconds: seconds }) {
  /** @type {Array<{name: string, act: "convert"|"drop"}>} */
  const done = [];
  for (const { actor, effect, raw } of recordEffects(actors)) {
    const life = readDelayedDamage(raw);
    if (!life || onWorldClock(life) || life.combatId !== combat?.id) continue;
    const bearer = combat.combatants?.get?.(life.combatantId) ?? null;
    // The bearer's place in the fight no longer matters on the world's clock: only a bearer that is down is owed nothing.
    const step = delayedDamageToWorld(raw, life.combatId, { now, roundSeconds: seconds, down: isDown(bearer) || actorDown(actor) });
    if (step.act === "none") continue;
    const name = bearer?.name ?? actor.name;
    try {
      if (step.act === "convert") {
        const path = `flags.${MODULE_ID}.${FLAG_DELAYED_DAMAGE}`;
        // The combat keys are unset in the same write, so no flag holds two clocks.
        await effect.update({ [path]: { ...step.record, ...Object.fromEntries(COMBAT_KEYS.map((key) => [key, unset()])) } });
      } else {
        await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
      }
      done.push({ name, act: step.act });
    } catch (error) {
      console.error(`${MODULE_ID} | delayed damage on ${actor.name} could not be moved to the world clock`, error);
    }
  }
  return done;
}

/* -------------------------------------------- */
/*  Foundry                                      */
/* -------------------------------------------- */

/**
 * The real hands of the readers: a roll, an `adjustHp` write and the hit-point card.
 * @returns {DelayedDeps}
 */
function foundryDeps() {
  return {
    roll: async (formula) => (await new Roll(formula).evaluate()).total,
    damage: async ({ actor, combatant, amount }) => {
      const { resolveTargets, adjustHp } = await import("./hp.mjs");
      const token = combatant?.token ?? null;
      const [target] = resolveTargets(token ? { tokens: [token] } : { actors: [actor] });
      if (!target || target.reason) return { ok: false, why: target?.reason ?? "gone" };
      const [written] = await adjustHp([{ target, amount, multiplier: 1 }], { mode: "damage" });
      return written ?? { ok: false, why: "failed" };
    },
    soften: ({ actor, amount, record }) => {
      const stage = defenseStage(actorDefenses(actor), { types: record.types ?? [] }, defenseFigures(actor));
      return amountAfter(amount, { fraction: record.share ?? 1, stages: [stage] }).applied;
    },
    afflict: async ({ actor, combatant, state }) => {
      const fight = combatant?.token ? fightOf(combatant.token) : null;
      const at = fight?.combat.id && fight.combatant.id ? { combatId: fight.combat.id, combatantId: fight.combatant.id } : null;
      const { data, name, count } = await timedConditionData({ state, rowKey: "delayed", fight: at });
      await actor.createEmbeddedDocuments("ActiveEffect", [/** @type {ActiveEffect.CreateData} */ (data)]);
      return count === null ? name : loc(`delayedDamage.lasts.${state.unit}`, { name, count });
    },
    post: async ({ name, source, cite, amount, result, condition }) => {
      const { renderRollCard } = await import("./roll-card.mjs");
      if (!result.ok) {
        notifyGuidance("warn", loc("delayedDamage.refused", { name, source, why: result.why ?? "" }));
        return;
      }
      const dealt = cite ? loc("delayedDamage.detail", { amount, source, cite }) : loc("delayedDamage.detailBare", { amount, source });
      const content = renderRollCard({
        title: loc(condition ? "delayedDamage.conditionTitle" : "delayedDamage.title"),
        sections: [{
          rows: [{
            name,
            total: condition ?? `${result.before} → ${result.after}`,
            detail: condition ? source : dealt,
            ...(cite ? { tooltip: cite } : {}),
          }],
        }],
        labels: { total: condition ? loc("delayedDamage.colCondition") : loc("hp.card.colHp") },
      });
      if (content) await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker() });
    },
  };
}

/**
 * Put on a struck creature what a hit deals it again a round later.
 * @param {Actor.Implementation} actor
 * @param {TokenDocument.Implementation | null} token  its body on the map
 * @param {AfterHit} after
 * @param {string[]} types  the hit's own damage types
 * @returns {Promise<string | null>} the id of the effect that holds it
 */
export async function owedAfterHit(actor, token, { formula, source, cite, combatId = "", combatantId = "" }, types) {
  const bearer = token && fightOf(token);
  const counted = bearer?.combat.id === combatId && combatId && combatantId;
  const clock = counted ? { combatId, combatantId, bearerId: bearer.combatant.id ?? "", count: 1 } : { dueAt: game.time.worldTime + roundSeconds() };
  const data = delayedDamageEffectData({ formula, source, cite, types, name: loc("delayedDamage.again", { source }), img: "icons/svg/fire.svg", ...clock });
  if (!data) return null;
  const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [/** @type {ActiveEffect.CreateData} */ (data)]);
  return made?.id ?? null;
}

/**
 * Every world actor and unlinked token's actor that holds a delayed-damage record, as `recordEffects` reads one.
 * @returns {Actor.Implementation[]}
 */
function recordHolders() {
  return actorsHolding((effect) => effect.flags?.[MODULE_ID]?.[FLAG_DELAYED_DAMAGE] !== undefined);
}

let installed = false;
const clockLane = serialLane();

/** Run `work` after the one before it, so two turns or clock steps in quick succession never touch one record twice. A failure is logged, never thrown. */
const queued = (/** @type {() => Promise<unknown>} */ work) => clockLane(work).catch((/** @type {unknown} */ error) => {
  console.error(`${MODULE_ID} | delayed damage could not be run`, error);
});

/**
 * Listen on the tracker's turn edges, on a fight's deletion and on the world
 * clock, once. Only the primary GM's client acts, as the turn hooks fire there
 * alone and the clock registrar gates on it.
 */
export function installDelayedDamage() {
  if (installed) return;
  installed = true;
  /** @type {(kind: "began"|"ended"|"roundEnded") => (combat: CombatLike, combatantId: string) => void} */
  const on = (kind) => (combat, combatantId) => {
    // A round's end and the next turn's beginning come as one: the second finds the record the first took already gone.
    if (isPrimaryGM()) void queued(() => liftDelayedDamage(combat, combatantId, kind, foundryDeps()));
  };
  Hooks.on(TURN_BEGAN_HOOK, automated("automateDelayedDamage", on("began")));
  Hooks.on(TURN_ENDED_HOOK, automated("automateDelayedDamage", on("ended")));
  const roundOver = on("roundEnded");
  Hooks.on(ROUND_ENDED_HOOK, automated("automateDelayedDamage", (/** @type {CombatLike} */ combat) => {
    roundOver(combat, "");
  }));
  Hooks.on("deleteCombat", (combat) => {
    if (!isPrimaryGM()) return;
    void queued(async () => {
      const now = game.time.worldTime;
      const actors = [...[...combat.combatants].map((holder) => holder.actor), ...recordHolders()];
      const deps = foundryDeps();
      await convertDelayedDamage(combat, actors, { now, roundSeconds: roundSeconds() });
      if (automationOn("automateDelayedDamage")) await liftWorldDelayedDamage(actors, now, deps);
    });
  });
  onWorldTimeAdvanced(automated("automateDelayedDamage", (worldTime) => {
    void queued(async () => liftWorldDelayedDamage(recordHolders(), worldTime, foundryDeps()));
  }));
}
