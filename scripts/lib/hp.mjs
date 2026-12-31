// @ts-check
/* global game, Roll, ChatMessage, Hooks */
/**
 * The group hit-point tool's Foundry half: which rows a selection becomes
 * (`resolveTargets`), the writes (`adjustHp`, `restoreHp`) and the report.
 * What a creature carries of nonlethal damage is written with them, as the
 * stacks of its `STATUS_NONLETHAL` condition, and so are its temporary hit
 * points (`temporary-hp.mjs`); a stashed member carries neither.
 * Also the hook that keeps a re-created token's own hit points
 * (`installRecreatedHitPoints`).
 *
 * Damage and healing are written by core's own `applyDamage`. A value set
 * outright, and damage held at 0, are written as an ordinary actor update.
 * Either way the write is an actor update, so everything that reacts to one
 * reacts here too. A party member riding in the party token's stash has no
 * document to update: the `party-roster` service (docs/lib/API.md) writes
 * that member's stashed token for it, through the Judge's client for any seat
 * that is not one. A seat writes only the rows it owns (`resolveForSeat`).
 */
import { LANG_PREFIX, STATUS_NONLETHAL } from "./constants.mjs";
import { makeLoc } from "./util.mjs";
import { throwsAsDamage } from "./dice-parts.mjs";
import { isRecord } from "./sheet-rows.mjs";
import * as services from "./services.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { postToJudges, showDice } from "./roll-audience.mjs";
import { heldToBed } from "./bed-rest.mjs";
import { HP_MODE, HP_REASON, hpEligibility, keepsOwnHitPoints, planHpChange, recreatedHitPointsPatch, roundHalfEven } from "./hp-logic.mjs";
import { deployedTree, isGroupActor } from "./group-logic.mjs";
import { notifyGuidance } from "./notify.mjs";
import { setTemporary, temporaryOf, temporaryRows, writeTemporary } from "./temporary-hp.mjs";

const loc = makeLoc(LANG_PREFIX);

/** Why a write did not land. Each key is also the last part of its label's lang key, hp.why.<key> under lib's root. */
export const HP_WHY = Object.freeze({
  gone: "gone",
  moved: "moved",
  noHp: "noHp",
  failed: "failed",
  noJudge: "noJudge",
  notOwner: "notOwner",
  stashed: "stashed",
});

/** @typedef {import("./roll-audience.mjs").CardRoll} CardRoll */
/** @typedef {import("./hp-logic.mjs").TokenLike} TokenLike */
/** @typedef {{value: number, max?: number|null}} HpFigures */
/** @typedef {{ok: true, before: number, after: number, max: number|null}|{ok: false, why?: string}} StashedWrite */
/**
 * @typedef {object} RosterMember
 * @property {string} actorId
 * @property {string} name
 * @property {Actor.Implementation|null} [actor]
 * @property {Actor.Implementation|null} [document]
 * @property {HpFigures|null} [hp]
 */
/**
 * The `party-roster` service as this file reads it; each member is optional.
 * @typedef {object} RosterService
 * @property {() => Array<{id: string, name: string}>} [list]
 * @property {(id: string) => RosterMember[]} [members]
 * @property {(token: TokenDocument) => string|null} [partyOf]
 * @property {(party: string, actorId: string, change: {mode: string, amount: number, multiplier: number, floorAtZero: boolean}) => Promise<StashedWrite|null|undefined>} [changeStashedHp]
 */

/** @typedef {{tokens?: Array<Token.Implementation|TokenDocument.Implementation|null|undefined>, actors?: Array<Actor.Implementation|null|undefined>, parties?: string[]}} HpSelection */

/**
 * A selected token as its document: a placeable gives its own.
 * @param {Token.Implementation|TokenDocument.Implementation|null|undefined} token
 * @returns {TokenDocument.Implementation|null}
 */
function tokenDocumentOf(token) {
  if (!token) return null;
  return "document" in token ? token.document : token;
}

/** @returns {RosterService|null} */
const roster = () => /** @type {RosterService|null} */ (services.get("party-roster"));

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * An actor's hit points as `{value, max}`, or null when it has none.
 * @param {{system?: unknown}|null|undefined} actor
 * @returns {{value: number, max: number}|null}
 */
function hpOf(actor) {
  const system = actor?.system;
  const hp = isRecord(system) ? system["hp"] : null;
  if (!isRecord(hp)) return null;
  const { value, max } = hp;
  return typeof value === "number" && Number.isFinite(value) && typeof max === "number" && Number.isFinite(max) ? { value, max } : null;
}

/**
 * @typedef {object} HpTarget
 * @property {string} key       unique per target: the uuid of the actor it
 *                              updates, or `party.<id>.<actorId>` for a member
 *                              in a party token's stash
 * @property {string} name
 * @property {string} img
 * @property {Actor.Implementation|null} document  the actor an update reaches: a world actor
 *                              or a token's synthetic actor; null for a stashed
 *                              member
 * @property {{party: string, actorId: string}|null} stash  where a stashed
 *                              member's hit points are kept
 * @property {HpFigures|null} hp  `max` is absent or null for a stashed member whose maximum is not known
 * @property {string|null} reason  a key of `HP_REASON` when it cannot be adjusted
 * @property {string} partyName the party it was found through, or ""
 * @property {boolean} owned    whether this seat may write it: a Judge always,
 *                              else Foundry's OWNER test on the actor behind it
 */

/**
 * Does this seat own `actor`? A Judge owns every one; anyone else by Foundry's own OWNER test.
 * @param {Actor.Implementation|null|undefined} actor
 * @returns {boolean}
 */
const seatOwns = (actor) => seatUser()?.isGM === true || actor?.isOwner === true;

/**
 * A target updated through an actor document: a world actor, or a token's synthetic actor.
 * @param {Actor.Implementation} actor
 * @param {{name?: string|null, partyName?: string}} [opts]
 * @returns {HpTarget}
 */
function documentTarget(actor, { name = null, partyName = "" } = {}) {
  return {
    key: actor.uuid ?? "",

    name: name || actor.name,
    img: actor.img ?? "",
    document: actor,
    stash: null,
    hp: hpOf(actor),
    reason: hpEligibility(actor),
    partyName,
    owned: seatOwns(actor),
  };
}

/**
 * A token's target: its world actor when linked, else the token's own actor.
 * @param {TokenDocument.Implementation} token
 * @param {string} [partyName]
 * @returns {HpTarget|null}
 */
function tokenTarget(token, partyName = "") {
  const actor = token.actor;
  if (!actor) return null;
  return documentTarget(actor, { name: token.actorLink ? actor.name : token.name, partyName });
}

/**
 * A group's targets: each of its bodies on the map, those of the groups inside
 * it included, or, while none is, the group itself, which is left out with its
 * reason.
 * @param {Actor.Implementation} group
 * @param {string} [partyName]
 * @returns {HpTarget[]}
 */
function stackTargets(group, partyName = "") {
  const bodies = deployedTree(group, game.scenes);
  if (!bodies.length) return [documentTarget(group, { partyName })];
  return bodies.map((token) => tokenTarget(token, partyName)).filter((target) => target !== null);
}

/**
 * Every member of party `id`, as targets. Nothing without a roster.
 * @param {string} id
 * @returns {HpTarget[]}
 */
function partyTargets(id) {
  const svc = roster();
  if (!svc) return [];
  const partyName = svc.list?.().find((p) => p.id === id)?.name ?? "";
  return (svc.members?.(id) ?? []).flatMap((m) => {
    if (m.actor && isGroupActor(m.actor)) return stackTargets(m.actor, partyName);
    if (m.document) return documentTarget(m.document, { name: m.name, partyName });
    const reason = hpEligibility(m.actor);
    return {
      key: `party.${id}.${m.actorId}`,
      name: m.name,
      img: m.actor?.img ?? "icons/svg/mystery-man.svg",
      document: null,
      stash: { party: id, actorId: m.actorId },
      hp: m.hp ?? null,
      reason: reason ?? (m.hp ? null : HP_REASON.noHp),
      partyName,
      owned: seatOwns(m.actor),
    };
  });
}

/**
 * The rows a selection becomes, in the order given, each once. A token the
 * party roster knows as a party token becomes that party's members. A linked
 * token becomes its world actor, so two tokens of one character make one row;
 * an unlinked token is its own row. A stack becomes its bodies on the map.
 *
 * @param {HpSelection} [from]
 * @param {{ownedOnly?: boolean}} [opts]  `ownedOnly` drops the rows this seat does not own
 * @returns {HpTarget[]}
 */
export function resolveTargets({ tokens = [], actors = [], parties = [] } = {}, { ownedOnly = false } = {}) {
  /** @type {Map<string, HpTarget>} */
  const out = new Map();
  /** @type {Set<string>} */
  const seenParties = new Set();
  /** @param {HpTarget|null} target */
  const add = (target) => {
    if (target && !out.has(target.key)) out.set(target.key, target);
  };
  /** @param {string|null|undefined} id */
  const addParty = (id) => {
    if (!id || seenParties.has(id)) return;
    seenParties.add(id);
    for (const target of partyTargets(id)) add(target);
  };
  /** @param {TokenDocument.Implementation} token */
  const addToken = (token) => {
    const party = roster()?.partyOf?.(token) ?? null;
    if (party) addParty(party);
    else if (token.actor && isGroupActor(token.actor)) stackTargets(token.actor).forEach(add);
    else add(tokenTarget(token));
  };
  for (const t of tokens) {
    const token = tokenDocumentOf(t);
    if (token) addToken(token);
  }
  for (const actor of actors) {
    if (!actor) continue;
    if (isGroupActor(actor)) stackTargets(actor).forEach(add);
    else add(documentTarget(actor));
  }
  for (const id of parties) addParty(id);
  const rows = [...out.values()];
  return ownedOnly ? rows.filter((r) => r.owned) : rows;
}

/**
 * What `from` names, for this seat: the rows it owns, and whether it was
 * refused, which is when `from` names rows and the seat owns none of them. A
 * Judge owns every row, so is never refused.
 * @param {HpSelection|null|undefined} from
 * @returns {{targets: HpTarget[], refused: boolean}}
 */
export function resolveForSeat(from) {
  const named = resolveTargets(from ?? {});
  const targets = named.filter((r) => r.owned);
  return { targets, refused: Boolean(named.length) && !targets.length };
}

/**
 * A token's synthetic actor, found again through its scene: null once the token is gone.
 * @param {Actor.Implementation} doc
 * @returns {Actor.Implementation|null}
 */
function tokenActorOf(doc) {
  return tokenOf(doc)?.actor ?? null;
}

/**
 * The token a synthetic actor belongs to, as its scene holds it now.
 * @param {Actor.Implementation} doc
 * @returns {TokenDocument.Stored|undefined}
 */
function tokenOf(doc) {
  return doc.token?.parent?.tokens.get(doc.token.id ?? "");
}

/**
 * The same target as it stands now, with its hit points re-read. A stashed
 * member who has since been deployed becomes their token's target. A target
 * whose document is gone keeps its row with `document` and `hp` null.
 * @param {HpTarget} target
 * @returns {HpTarget}
 */
export function refreshTarget(target) {
  const keep = { name: target.name, partyName: target.partyName };
  const { stash } = target;
  if (stash) {
    const member = roster()?.members?.(stash.party).find((m) => m.actorId === stash.actorId);
    if (!member) return { ...target, hp: null };
    if (member.document) return { ...documentTarget(member.document, keep), key: target.key };
    return { ...target, hp: member.hp ?? null };
  }
  const doc = target.document;
  // A token's synthetic actor is rebuilt with its token, so it is found again
  // through the token, and the token is what can be gone.
  const actor = doc?.isToken ? tokenActorOf(doc) : doc && game.actors.get(doc.id ?? "");
  return actor ? { ...documentTarget(actor, keep), key: target.key } : { ...target, document: null, hp: null };
}

/**
 * Is `amount` a whole number as typed, needing no roll?
 * @param {number|string|null|undefined} amount
 * @returns {boolean}
 */
export const isFlatAmount = (amount) => /^\s*-?\d+\s*$/u.test(String(amount ?? ""));

/**
 * The amount each of `count` targets takes: a whole number as it stands, a
 * formula rolled once for everyone or once per target.
 * @param {number|string|null|undefined} amount
 * @param {number} count
 * @param {{perTarget?: boolean}} [opts]
 * @returns {Promise<{amounts: number[], rolls: Array<Roll.Evaluated<Roll>>, formula: string|null}>}
 * @throws {Error} when the formula is not one Foundry can roll
 */
export async function rollAmounts(amount, count, { perTarget = false } = {}) {
  if (isFlatAmount(amount)) return { amounts: Array.from({ length: count }, () => parseInt(String(amount), 10)), rolls: [], formula: null };
  const formula = String(amount ?? "").trim();
  if (!formula || !throwsAsDamage(formula)) throw new Error(loc("hp.badFormula", { formula }));
  /** @type {Array<Roll.Evaluated<Roll>>} */
  const rolls = [];
  for (let i = 0; i < (perTarget ? count : 1); i++) rolls.push(await new Roll(formula).evaluate());
  const amounts = perTarget ? rolls.map((r) => r.total) : Array.from({ length: count }, () => rolls[0]?.total ?? 0);
  return { amounts, rolls, formula };
}

/**
 * What one write came to: the values before and after, or why none landed.
 * @typedef {{ok: true, before: number, after: number, max: number|null, nonlethal?: NonlethalChange, temporary?: TemporaryChange}|{ok: false, why: string, error?: string}} HpOutcome
 */

/** @typedef {{before: number, after: number}} NonlethalChange  the nonlethal damage a creature carried before a write and after it */

/** @typedef {{before: number, after: number, rows: import("./temporary-hp.mjs").TemporaryRow[]}} TemporaryChange  the temporary hit points carried before a write and after it; `rows` are the shares from before */

/**
 * `held` sets the nonlethal damage carried and `shares` the temporary hit points, whatever the change comes to.
 * @typedef {{mode: string, amount: number, multiplier: number, floorAtZero: boolean, nonlethal: boolean, temporary?: boolean, held?: number | undefined, shares?: import("./temporary-hp.mjs").TemporaryRow[] | undefined}} HpWrite
 */

/**
 * One target's result of `adjustHp`.
 * @typedef {object} HpResult
 * @property {HpTarget} target
 * @property {number} amount
 * @property {number} multiplier
 * @property {boolean} ok  whether the write landed
 * @property {number} [before]  hit points before; set when `ok`
 * @property {number} [after]   hit points after; set when `ok`
 * @property {number|null} [max]  the maximum read after the write; set when `ok`
 * @property {NonlethalChange} [nonlethal]  set when `ok` and the write changed it
 * @property {TemporaryChange} [temporary]  set when `ok` and the write changed it
 * @property {boolean} [crossedDown]  set when `ok`: the value fell to 0 or below
 * @property {boolean} [crossedUp]    set when `ok`: the value rose above 0
 * @property {string} [why]  a key of `HP_WHY`; set when not `ok`
 * @property {string} [error]  the message of a thrown write
 */

/**
 * The outcome of the roster's write for a stashed member, or why it did not land.
 * @param {StashedWrite|null|undefined} done
 * @returns {HpOutcome}
 */
function stashedOutcome(done) {
  if (done?.ok) return { ok: true, before: done.before, after: done.after, max: done.max ?? null };
  const why = done?.why;
  return { ok: false, why: why !== undefined && Object.hasOwn(HP_WHY, why) ? why : HP_WHY.failed };
}

/**
 * Write a planned change to an actor: core's `applyDamage` where it stores what
 * the plan says, else the planned value as an update. Core is handed the whole
 * amount, since it rounds a fraction up and the plan rounds it by RR p. 10.
 * @param {Actor.Implementation} actor
 * @param {{mode: string, amount: number, multiplier: number, floorAtZero: boolean}} change
 * @param {HpFigures} hp  the hit points the plan was made from
 * @param {number} after  the planned value
 * @returns {Promise<void>}
 */
async function writePlanned(actor, { mode, amount, multiplier }, hp, after) {
  const core = mode === HP_MODE.set ? null : planHpChange(hp, { mode, amount, multiplier });
  const damageable = /** @type {Actor.Implementation & {applyDamage?: (amount: number, multiplier: number) => Promise<unknown>}} */ (actor);
  if (core?.after === after && typeof damageable.applyDamage === "function") {
    const whole = roundHalfEven(amount * multiplier);
    await damageable.applyDamage(mode === HP_MODE.heal ? -whole : whole, 1);
  } else {
    // @ts-expect-error -- fvtt-types types an update as nested data and has no dotted-path key; core expands it
    await actor.update({ "system.hp.value": after });
  }
}

/**
 * Write what a change leaves of an actor's temporary hit points: the shares an Undo hands back, else the plan's figure.
 * @param {Actor.Implementation} actor
 * @param {HpWrite} change
 * @param {{spare: number, left: number}} figures  carried now, and after the change
 * @returns {Promise<{temporary?: TemporaryChange}>}  what the write changed
 */
async function writeSpare(actor, { shares }, { spare, left }) {
  if (!shares && left === spare) return {};
  const rows = temporaryRows(actor);
  await (shares ? writeTemporary(actor, shares) : setTemporary(actor, left));
  const after = temporaryOf(actor);
  return after === spare ? {} : { temporary: { before: spare, after, rows } };
}

/**
 * Write one target. Damage and healing go through core's `applyDamage`
 * unless the floor at 0 changes what core would store; then, and for a set,
 * the planned value is written as an update. Planned from the value read now.
 * @param {HpTarget} target
 * @param {HpWrite} asked
 * @returns {Promise<HpOutcome>}
 */
async function writeOne(target, asked) {
  const fresh = refreshTarget(target);
  const change = heldToBed(fresh.document, asked, fresh.hp?.value);
  if (fresh.stash && !fresh.document) {
    // The roster's write checks the sender's ownership on the Judge's client and builds the new value there.
    const { mode, amount, multiplier } = change;
    if (change.temporary || (change.nonlethal && mode === HP_MODE.set)) return { ok: false, why: HP_WHY.stashed };
    const floorAtZero = change.floorAtZero || change.nonlethal;
    return stashedOutcome(await roster()?.changeStashedHp?.(fresh.stash.party, fresh.stash.actorId, { mode, amount, multiplier, floorAtZero }));
  }
  const actor = fresh.document;
  if (!actor) return { ok: false, why: HP_WHY.gone };
  const conditions = await import("./status-effects.mjs");
  const recorded = conditions.conditionStacksOf(actor, STATUS_NONLETHAL);
  const spare = temporaryOf(actor);
  const plan = planHpChange(fresh.hp, { ...change, recorded, spare });
  if (!plan || !fresh.hp) return { ok: false, why: HP_WHY.noHp };
  const temporary = await writeSpare(actor, change, { spare, left: plan.spare });
  if (plan.delta !== 0) await writePlanned(actor, change, fresh.hp, plan.after);
  else await conditions.markHurt(actor, plan.before, plan.soaked);
  const held = change.held ?? plan.nonlethal;
  if (held !== recorded) await conditions.setConditionStacks(actor, STATUS_NONLETHAL, held);
  const { value = plan.after, max = plan.max } = hpOf(actor) ?? {};
  return {
    ok: true,
    before: plan.before,
    after: value,
    max,
    ...(held === recorded ? {} : { nonlethal: { before: recorded, after: held } }),
    ...temporary,
  };
}

/**
 * Apply one change to each entry, one write per target. A target that fails
 * is reported and the rest still land.
 *
 * @param {Array<{target: HpTarget, amount: number, multiplier?: number, held?: number | undefined, shares?: HpWrite["shares"]}>} entries  `held` and `shares` as in `HpWrite`
 * @param {{mode?: string, floorAtZero?: boolean, nonlethal?: boolean, temporary?: boolean}} [opts]  `nonlethal` and `temporary` as in `planHpChange`
 * @returns {Promise<HpResult[]>} per entry, in order
 */
export async function adjustHp(entries, { mode = HP_MODE.damage, floorAtZero = false, nonlethal = false, temporary = false } = {}) {
  /** @type {HpResult[]} */
  const results = [];
  for (const { target, amount, multiplier = 1, held, shares } of entries) {
    /** @type {HpOutcome} */
    let outcome;
    try {
      outcome = await writeOne(target, { mode, amount, multiplier, floorAtZero, nonlethal, temporary, held, shares });
    } catch (error) {
      console.error(`acks-extras | hit points for ${target.name} were not written`, error);
      outcome = { ok: false, why: HP_WHY.failed, error: error instanceof Error ? error.message : String(error) };
    }
    /** @type {HpResult} */
    const result = { target, amount, multiplier, ...outcome };
    if (outcome.ok) {
      result.crossedDown = outcome.before > 0 && outcome.after <= 0;
      result.crossedUp = outcome.before <= 0 && outcome.after > 0;
    }
    results.push(result);
  }
  return results;
}

/**
 * Put back what `results` changed: each written target returns to its value
 * from before, as a set, and carries the nonlethal damage and the temporary hit points it carried.
 * @param {Array<Pick<HpResult, "target"|"ok"|"before"|"after"|"nonlethal"|"temporary">>} results  only these are read
 * @returns {Promise<HpResult[]>} results in `adjustHp`'s shape
 */
export async function restoreHp(results) {
  const entries = results.filter((r) => r.ok && (r.after !== r.before || (r.nonlethal ?? r.temporary)));
  /** @type {HpResult[]} */
  const restored = [];
  for (const r of entries) {
    if (r.before === undefined) continue;
    const [back] = await adjustHp([{ target: r.target, amount: r.before, held: r.nonlethal?.before, shares: r.temporary?.rows }], { mode: HP_MODE.set });
    if (back) restored.push(back);
  }
  return restored;
}

/** The multiplier the card prints as a ½ glyph. */
const HALF = 0.5;

/**
 * A multiplier as the card prints it: nothing for ×1, a half as ½.
 * @param {number|string|null|undefined} multiplier
 * @returns {string}
 */
export function multiplierLabel(multiplier) {
  const m = Number(multiplier);
  if (m === 1 || !Number.isFinite(m)) return "";
  return `×${m === HALF ? "½" : m}`;
}

/**
 * What was done to one row, for the line under its name.
 * @param {HpResult} result
 * @param {string} mode
 * @returns {string}
 */
function detailOf(result, mode) {
  if (!result.ok) return [loc(`hp.why.${result.why}`), result.error].filter(Boolean).join(" ");
  const mult = mode === HP_MODE.set ? "" : multiplierLabel(result.multiplier);
  const said = loc(`hp.card.${mode}`, { amount: result.amount, mult }).trim();
  const { nonlethal, temporary } = result;
  return [said, nonlethal && loc("hp.card.nonlethal", nonlethal), temporary && loc("hp.card.temporary", { before: temporary.before, after: temporary.after })].filter(Boolean).join(" · ");
}

/**
 * The report column for a row that crossed 0, and how it is stressed.
 * @param {HpResult} result
 * @returns {{outcome: string, emphasis?: "failure"|"success"}}
 */
function crossingOf(result) {
  if (result.crossedDown) return { outcome: loc("hp.card.down"), emphasis: "failure" };
  if (result.crossedUp) return { outcome: loc("hp.card.up"), emphasis: "success" };
  return { outcome: "" };
}

/**
 * Post the report of a change, or of its undo: one row per target with its
 * hit points before and after, under the party's name when every row came
 * from one party. Whispered to the GMs, with the dice shown to them alone,
 * unless `visible`. `alsoTo` adds users who read the whispered card: the seat
 * that made the change.
 * @param {HpResult[]} results `adjustHp`'s results
 * @param {{mode: string, formula?: string|null, rolls?: CardRoll[], visible?: boolean, undone?: boolean, alsoTo?: string[]}} opts
 * @returns {Promise<ChatMessage.Stored|null|undefined>}
 */
export async function postHpReport(results, { mode, formula = null, rolls = [], visible = false, undone = false, alsoTo = [] }) {
  const parties = new Set(results.map((r) => r.target.partyName));
  const rows = results.map((r) => ({
    name: r.target.name,
    total: r.ok ? `${r.before} → ${r.after}` : "—",
    detail: detailOf(r, mode),
    ...(formula === null ? {} : { tooltip: formula }),
    ...crossingOf(r),
  }));
  const content = renderRollCard({
    title: undone ? loc("hp.card.undoTitle") : game.i18n.localize("ACKS.Health"),
    subtitle: parties.size === 1 ? ([...parties][0] ?? "") : "",
    sections: [{ rows }],
    labels: { total: loc("hp.card.colHp") },
  });
  if (!content) return null;
  if (!visible) return postToJudges({ content, rolls, alsoTo });
  await showDice(rolls);
  return ChatMessage.create({ content, speaker: ChatMessage.getSpeaker() });
}

/**
 * Adjust the hit points of everyone `from` names, with no window: the API's
 * way, for a macro. Rows that cannot be adjusted are left out, and so are the
 * rows the seat does not own.
 * @param {HpSelection} from
 * @param {{mode?: string, amount?: number|string, multiplier?: number, perTarget?: boolean,
 *   floorAtZero?: boolean, nonlethal?: boolean, temporary?: boolean, report?: boolean, visible?: boolean}} [opts]  without an `amount`, the write throws the bad-formula error
 * @returns {Promise<HpResult[]|null>} `adjustHp`'s results, or null when `from` names rows and the seat owns none
 */
export async function adjustTargets(
  from,
  { mode = HP_MODE.damage, amount, multiplier = 1, perTarget = false, floorAtZero = false, nonlethal = false, temporary = false, report = true, visible = false } = {},
) {
  const { targets: owned, refused } = resolveForSeat(from);
  if (refused) {
    notifyGuidance("warn", loc("hp.noneOwned"));
    return null;
  }
  const targets = owned.filter((t) => !t.reason && t.hp);
  if (!targets.length) return [];
  const { amounts, rolls, formula } = await rollAmounts(amount, targets.length, { perTarget });
  const entries = targets.map((target, i) => ({ target, amount: amounts[i] ?? 0, multiplier }));
  const results = await adjustHp(entries, { mode, floorAtZero, nonlethal, temporary });
  if (report) await postHpReport(results, { mode, formula, rolls, visible, alsoTo: [game.user.id] });
  return results;
}

/**
 * A token created again keeps its own hit points (`recreatedHitPointsPatch`),
 * over the roll the system's `_preCreate` gives every unlinked monster token
 * it creates: one core creates under its own id, or one a caller makes for a
 * creature it already holds (`keepsOwnHitPoints`). Registered once, at init.
 * The hook runs after `_preCreate`, on the client that asked for the create;
 * for a teleport that is the GM who ran the batch.
 */
export function installRecreatedHitPoints() {
  Hooks.on("preCreateToken", (tokenDoc, data, options) => {
    // Reading `delta` builds one a token has not made yet, so every other create is left untouched.
    if (!keepsOwnHitPoints(options)) return;
    const baseActor = typeof data.actorId === "string" ? (game.actors.get(data.actorId) ?? null) : null;
    const patch = recreatedHitPointsPatch(/** @type {TokenLike} */ ({ ...data, actorLink: Boolean(data.actorLink) }), options, tokenDoc.delta?._source, baseActor);
    if (patch) tokenDoc.delta?.updateSource(patch);
  });
}
