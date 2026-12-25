// @ts-check
/* global foundry, game, Hooks */
/**
 * A sweep attack (RR p. 306): one attack throw at each creature the seat
 * targets, made in turn, and one damage roll divided among them all, those it
 * missed included. The first hit rolls the damage; a later hit's card shows
 * that roll's total, and each hit's Apply takes its share. The dice of a
 * charge's impact are left out. A cleave is offered once more than the imported
 * share of the targets are felled (`sweepFelled`); none is where it was not read.
 *
 * A target the attacker does not engage, or fewer than two, refuses a player
 * and warns a Judge. The window's choices for the first throw stand for the rest.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { attackerToken } from "./attack-row.mjs";
import { choicesOf } from "./charge.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { engages, nameSeen } from "../lib/engagement.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { withOnlyTarget } from "../lib/one-target.mjs";
import { addAttackContributor, ATTACK_APPLY_FLAG, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { el, elementOf, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {TokenDocument.Implementation} Token */

/** @typedef {{label: string, value: number | string}} Row */

/** @typedef {{id: string, n: number, total: number, share: number | null}} SweepStamp  what a hit of a sweep keeps on its Apply: the sweep, its count of targets, its one damage roll and the share a cleave waits on */

/**
 * One sweep as its attacks share it.
 * @typedef {object} Sweep
 * @property {string} id
 * @property {number} n  the targets it was made at
 * @property {number | null} share  the imported share of the targets that must be passed for a cleave
 * @property {number | null} total  the damage the first hit rolled
 * @property {number | null} dice  the dice of that roll
 * @property {Record<string, string>} [fields]  the choices the first throw was made with
 */

/** @typedef {import("./charge.mjs").AttackCtx & {hit?: {rolled: number, dice?: number}, options: {acksLib?: {sweep?: Sweep}}}} AttackCtx  `hit` is the stamp being made (`attack-throw.mjs`) */

const LEAST = 2;
/** The `equipment` table of the share of a sweep's targets a cleave waits on. */
const SWEEP_TABLE = "sweepCleave";
const LINE_CLASS = "acks-extras-sweep-line";
const SWEEP_PREFIX = `${LANG}.sweep`;
const loc = makeLoc(SWEEP_PREFIX);

/**
 * The sweep an attack is part of.
 * @param {AttackCtx | null} ctx
 * @returns {Sweep | null}
 */
const sweepOf = (ctx) => ctx?.options.acksLib?.sweep ?? null;

const contributor = Object.freeze({
  /** @param {AttackCtx} ctx */
  prepare(ctx) {
    if (sweepOf(ctx)) ctx.charge = { kind: "none", impact: null };
  },
  /**
   * After the first hit the damage is that hit's total, which holds every row already.
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  damage: (ctx, _type, rows) => (typeof sweepOf(ctx)?.total === "number" ? [] : rows),
  /**
   * @param {Item.Implementation} item
   * @param {string} _mode
   * @param {string} formula
   * @returns {string}
   */
  damageFormula(item, _mode, formula) {
    /** @type {unknown} */
    const flight = attackInFlight(item.parent);
    const total = sweepOf(/** @type {AttackCtx | null} */ (flight))?.total;
    return typeof total === "number" ? String(total) : formula;
  },
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {[string, unknown][]} marks
   * @returns {[string, unknown][]}
   */
  hitMarks(ctx, _type, marks) {
    const sweep = sweepOf(ctx);
    if (!sweep || !ctx.hit) return marks;
    sweep.total ??= ctx.hit.rolled;
    sweep.dice ??= ctx.hit.dice ?? null;
    return [...marks, ["rolled", Math.floor(sweep.total / sweep.n)], ["sweep", { id: sweep.id, n: sweep.n, total: sweep.total, share: sweep.share }], ...(sweep.dice === null ? [] : [/** @type {[string, unknown]} */ (["dice", sweep.dice])])];
  },
  /**
   * Keep the first throw's choices for the rest.
   * @param {AttackCtx} ctx
   * @param {string | null} type
   * @param {[string, unknown][]} pairs
   * @returns {[string, unknown][]}
   */
  cardFlags(ctx, type, pairs) {
    const sweep = sweepOf(ctx);
    if (sweep) sweep.fields ??= choicesOf(ctx, type);
    return pairs;
  },
});

/**
 * What the page rules out, as the line a seat is told; blank where nothing is.
 * @param {Token | null} token
 * @param {Token[]} targets
 * @returns {string}
 */
function barOf(token, targets) {
  if (targets.length < LEAST) return loc("tooFew");
  const free = token ? targets.filter((target) => !engages(token, target)) : [];
  return free.length > 0 ? loc("notEngaged", { targets: free.map((each) => nameSeen(each) ?? loc("someone")).join(", ") }) : "";
}

/**
 * Sweep the seat's targets with a weapon.
 * @param {Actor.Implementation} actor
 * @param {Item.Implementation} item
 * @param {{skipDialog: boolean, damageMode: string}} how  the window opens for the first throw alone
 * @returns {Promise<boolean>} whether any throw was made
 */
export async function sweepAttack(actor, item, { skipDialog, damageMode }) {
  const targets = [...game.user.targets].map((each) => each.document);
  const bar = barOf(attackerToken(actor), targets);
  if (bar) notifyGuidance("warn", bar);
  if (targets.length === 0 || (bar && !game.user.isGM)) return false;
  await ensure(RULEDATA_DOC, [SWEEP_TABLE]);
  const row = /** @type {{share?: unknown} | null} */ (optTable(RULEDATA_DOC, SWEEP_TABLE) ?? null);
  /** @type {Sweep} */
  const sweep = { id: foundry.utils.randomID(), n: targets.length, share: numOrNull(row?.share), total: null, dice: null };
  const attacker = /** @type {{makeAttackThrow: (options: object) => Promise<unknown>}} */ (/** @type {unknown} */ (actor));
  for (const [index, target] of targets.entries()) {
    const thrown = await withOnlyTarget({ id: target.id ?? "", parent: target.parent }, () => attacker.makeAttackThrow({
      item, attackType: "melee", skipDialog: skipDialog || index > 0,
      acksLib: { damageMode: sweep.fields?.["damageMode"] ?? damageMode, sweep },
    }));
    // A closed window ends the sweep with the throws it has made.
    if (!thrown.ok || !thrown.value) return index > 0;
  }
  return true;
}

/**
 * Whether a hit's stamp lets its attack be followed by a cleave: always for an
 * attack that is no sweep, and for a sweep once more than its share of the targets are felled.
 * @param {SweepStamp | undefined} sweep
 * @param {(result: unknown) => boolean} felled
 * @returns {boolean}
 */
export function sweepFelled(sweep, felled) {
  if (!sweep) return true;
  const { share } = sweep;
  if (typeof share !== "number") return false;
  const hits = game.messages.contents.map((message) => /** @type {{sweep?: SweepStamp, result?: unknown} | undefined} */ (message.flags[MODULE_ID]?.[ATTACK_APPLY_FLAG]));
  return hits.filter((hit) => hit?.sweep?.id === sweep.id && felled(hit.result)).length > sweep.n * share;
}

/**
 * Say on a sweep's card how its damage was divided.
 * @param {ChatMessage.Implementation} message
 * @param {HTMLElement} html
 */
function onRenderMessage(message, html) {
  const hit = /** @type {{rolled?: number, sweep?: SweepStamp} | undefined} */ (message.flags[MODULE_ID]?.[ATTACK_APPLY_FLAG]);
  const body = elementOf(html)?.querySelector(".message-content");
  if (!hit?.sweep || !body) return;
  body.querySelector(`.${LINE_CLASS}`)?.remove();
  const line = el("p", `acks-extras-roll-footnote ${LINE_CLASS}`, loc("share", { total: hit.sweep.total, n: hit.sweep.n, share: hit.rolled ?? 0 }));
  body.querySelector(".attack-throw-card")?.after(line);
}

/** Take the sweep's seat at the attack throw and on its cards. */
export function installSweep() {
  addAttackContributor(contributor);
  Hooks.on("renderChatMessageHTML", onRenderMessage);
}
