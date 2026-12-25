// @ts-check
/* global game, Hooks */
/**
 * Nonlethal damage (RR p. 301) where it is dealt, rolled on and slept off: the
 * Damage row of the system's attack window, what it adds to a creature's
 * maximum in the system's Mortal Wounds window, and its return by the hour.
 *
 * What a creature carries is the stacks of its Nonlethal damage condition,
 * written with its hit points by `lib/hp.mjs`. A strike with fist or foot opens
 * on nonlethal (RR p. 305), one made with Unarmed Fighting on lethal (RR p. 121);
 * a weapon turned to nonlethal declares the incapacitating maneuver, whose
 * penalty is the maneuvers' own (RR p. 306).
 */
import { automated, automationOn, unswitched } from "../lib/automations.mjs";
import { MODULE_ID, LANG, EFFECT_DOMAINS } from "./constants.mjs";
import { isUnarmedStrike } from "./actions.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { hasEffectFlag } from "./effects.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { STATUS_NONLETHAL } from "../lib/constants.mjs";
import { adjustHp, postHpReport, resolveTargets } from "../lib/hp.mjs";
import { HP_MODE } from "../lib/hp-logic.mjs";
import { serialLane } from "../lib/lanes.mjs";
import { actorsHolding } from "../lib/record-holders.mjs";
import { conditionStacksOf } from "../lib/status-effects.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { onWorldTimeAdvanced, spanSeconds } from "../lib/world-time.mjs";
import { el, makeLoc, numOrNull } from "../lib/util.mjs";

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {Item.Implementation | null} item
 * @property {string | null} type
 * @property {string | null} maneuver
 * @property {boolean} [nonlethal]  what the hit's Apply writes
 */

const INCAPACITATE = "incapacitate";
/** The `equipment` table of the return by the hour. */
const RECOVERY_TABLE = "nonlethalRecovery";
/** The flag on the condition's effect: the world time its return is counted from. */
const COUNTED_FLAG = "nonlethalCounted";
const WOUNDS_CLASS = "mortal-wounds-app";
const ROW_CLASS = "acks-extras-nonlethal";
const NONLETHAL_PREFIX = `${LANG}.nonlethal`;
const loc = makeLoc(NONLETHAL_PREFIX);

/**
 * Whether an attack opens on nonlethal damage.
 * @param {AttackCtx} ctx
 * @returns {boolean}
 */
const opensNonlethal = ({ actor, item, maneuver }) => maneuver === INCAPACITATE || (isUnarmedStrike(item) && !hasEffectFlag(actor, EFFECT_DOMAINS.UNARMED_FIGHTING));

const contributor = Object.freeze({
  /**
   * @param {AttackCtx} ctx
   * @returns {Promise<boolean>}
   */
  prepare(ctx) {
    ctx.nonlethal = opensNonlethal(ctx);
    return Promise.resolve(true);
  },
  /**
   * @param {AttackCtx} ctx
   * @param {string} type
   * @param {[string, unknown][]} marks
   * @returns {[string, unknown][]}
   */
  hitMarks: (ctx, type, marks) => (type === "melee" && ctx.nonlethal ? [...marks, ["nonlethal", true]] : marks),
});

/**
 * Take the window's choice onto the attack.
 * @param {AttackCtx} ctx
 * @param {boolean} nonlethal
 */
function choose(ctx, nonlethal) {
  ctx.nonlethal = nonlethal;
  if (nonlethal && !ctx.maneuver && !isUnarmedStrike(ctx.item)) ctx.maneuver = INCAPACITATE;
  else if (!nonlethal && ctx.maneuver === INCAPACITATE) ctx.maneuver = null;
}

/**
 * Write the Damage row above the direction in the window's options.
 * @param {HTMLElement} element
 * @param {AttackCtx} ctx
 */
function writeRow(element, ctx) {
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction || ctx.type !== "melee") return;
  const { row, picked } = segmentedRow({
    name: "acksExtrasNonlethal",
    label: loc("label"),
    tip: loc("tip"),
    options: ["lethal", "nonlethal"].map((each) => ({ value: each, label: loc(`kind.${each}`) })),
    value: ctx.nonlethal ? "nonlethal" : "lethal",
  });
  row.classList.add(ROW_CLASS);
  row.addEventListener("change", () => {
    choose(ctx, picked() === "nonlethal");
  });
  direction.before(row);
}

/**
 * The maximum each open Mortal Wounds window counts with, nonlethal damage included.
 * @type {WeakMap<object, string>}
 */
const maxima = new WeakMap();

/**
 * Add the maximum to a character's Mortal Wounds window as a field of its own,
 * opened with the nonlethal damage added. The system's form reads the field by
 * its name and works out its modifier again.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 */
function writeMaximum(app, element) {
  const actor = /** @type {{actor?: Actor.Implementation | null}} */ (app.options).actor;
  const shown = element.querySelector('input[name="hitPointsModifier"]')?.closest(".form-group");
  const carried = actor ? conditionStacksOf(actor, STATUS_NONLETHAL) : 0;
  const first = !maxima.has(app);
  if (!shown || !actor || element.querySelector('input[name="maxHitPoints"]') || (first && !carried)) return;
  const max = numOrNull(/** @type {{hp?: {max?: unknown}}} */ (/** @type {unknown} */ (actor.system)).hp?.max) ?? 0;
  const value = maxima.get(app) ?? String(max + carried);
  const row = el("label", "form-group");
  row.dataset["tooltipText"] = loc("maximumTip", { max, carried });
  const fields = el("div", "form-fields flex-1");
  const input = /** @type {HTMLInputElement} */ (el("input"));
  input.type = "number";
  input.name = "maxHitPoints";
  input.value = value;
  input.dataset["dtype"] = "Number";
  input.addEventListener("change", () => maxima.set(app, input.value));
  fields.append(input);
  row.append(el("span", "flex-2", loc("maximum")), fields);
  shown.after(row);
  if (first) input.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  try {
    if (!app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
    /** @type {unknown} */
    const ctx = attackInFlight(context.actor);
    if (ctx) writeRow(element, /** @type {AttackCtx} */ (ctx));
  } catch (error) {
    console.error(`${MODULE_ID} | the attack window's Damage row could not be written; the attack keeps the kind it opened on`, error);
  }
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 */
function onRenderWounds(app, element) {
  if (!app.options.classes.includes(WOUNDS_CLASS)) return;
  try {
    writeMaximum(app, element);
  } catch (error) {
    console.error(`${MODULE_ID} | nonlethal damage could not be counted in the Mortal Wounds window`, error);
  }
}

/**
 * Give one creature back what the hours since its last count return. One at 0
 * or below gets nothing: its recovery is its Mortal Wounds roll's. Switched
 * off, the hours are counted and return nothing, so none are owed later.
 * @param {Actor.Implementation} actor
 * @param {{now: number, dt: number, hour: number, rate: number}} clock
 * @returns {Promise<import("../lib/hp.mjs").HpResult[]>}
 */
async function recoverOne(actor, { now, dt, hour, rate }) {
  const effect = [...actor.effects].find((each) => each.statuses.has(STATUS_NONLETHAL));
  const carried = conditionStacksOf(actor, STATUS_NONLETHAL);
  const [target] = resolveTargets({ actors: [actor] });
  if (!effect || !carried || !target?.hp || target.reason) return [];
  const flags = /** @type {Record<string, unknown> | undefined} */ (/** @type {Record<string, unknown>} */ (effect.flags)[MODULE_ID]);
  const from = numOrNull(flags?.[COUNTED_FLAG]) ?? numOrNull(/** @type {{start?: {time?: unknown}}} */ (/** @type {unknown} */ (effect)).start?.time) ?? now - dt;
  const hours = Math.floor((now - from) / hour);
  if (hours < 1) return [];
  const back = target.hp.value > 0 && automationOn("automateNonlethal") ? Math.min(carried, hours * rate) : 0;
  if (back < carried) await effect.update(/** @type {ActiveEffect.UpdateData} */ ({ [`flags.${MODULE_ID}.${COUNTED_FLAG}`]: from + hours * hour }));
  return back ? adjustHp([{ target, amount: back, held: carried - back }], { mode: HP_MODE.heal }) : [];
}

/**
 * Return the hours' nonlethal damage to every creature that carries some, on
 * one card for the Judges. Nothing returns while the rate is not imported.
 * @param {number} now
 * @param {number} dt
 */
async function recover(now, dt) {
  const holders = actorsHolding((effect) => [...(/** @type {{statuses?: Iterable<string>}} */ (effect).statuses ?? [])].includes(STATUS_NONLETHAL));
  if (!holders.length) return;
  await ensure(RULEDATA_DOC, [RECOVERY_TABLE]);
  const rate = numOrNull(/** @type {{perHour?: unknown} | null} */ (optTable(RULEDATA_DOC, RECOVERY_TABLE) ?? null)?.perHour);
  const hour = spanSeconds(1, "hour");
  if (!rate || !hour) return;
  /** @type {import("../lib/hp.mjs").HpResult[]} */
  const results = [];
  for (const actor of holders) results.push(...(await recoverOne(actor, { now, dt, hour, rate })));
  if (results.length) await postHpReport(results, { mode: HP_MODE.heal, alsoTo: [game.user.id] });
}

const lane = serialLane();

/** Take the Damage row's seat at the attack throw and in its window. */
export function installNonlethalRow() {
  addAttackContributor(contributor);
  Hooks.on("renderApplicationV2", onRenderDialog);
}

/** Listen for the Mortal Wounds window and for the clock. */
export function installNonlethal() {
  Hooks.on("renderApplicationV2", automated("automateNonlethal", onRenderWounds));
  onWorldTimeAdvanced(unswitched((now, dt) => {
    void lane(() => recover(now, dt)).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | nonlethal damage could not be returned`, error);
    });
  }));
}
