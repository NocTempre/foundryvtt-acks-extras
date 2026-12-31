// @ts-check
/* global CONFIG, game, Hooks */
/**
 * A charge on the attack throw: the Charge row in the system's attack window
 * and the rows it puts on the throw (RR 293, 295).
 *
 * How the attack stands to a charge is `chargeOf(ctx)`: what a cleave carried,
 * else what the window's row says, else what the attacker's conditions say. The
 * attack bonus stays the Charging and Countercharging conditions' own figure;
 * this file adds it where the row names a charge the attacker is not marked
 * with, takes it back where the row denies one it is, and marks the attacker
 * once the throw is made. The facts under the row warn and never refuse.
 */
import { automated } from "../lib/automations.mjs";
import { MODULE_ID, LANG } from "./constants.mjs";
import { CHARGE_KINDS, chargeKindOf, impactDice, isStraight } from "./cleave-logic.mjs";
import { addAttackContributor, attackInFlight, POST_ATTACK_HOOK } from "../lib/patches/attack-throw.mjs";
import { carryOf } from "../lib/attack-retarget.mjs";
import { attackMath, conditionLabel, conditionSet, conditionValues, CONDITIONS_DOC, CONDITIONS_TABLE, ensureConditionTables, forbiddenBy, subjectOf } from "../lib/conditions.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { inHand } from "../lib/tables.mjs";
import { conditionSteps } from "../lib/roll-mods.mjs";
import { ownSpeeds } from "../lib/movement-scales.mjs";
import { feetPerUnit } from "../lib/distance-units.mjs";
import { isNaturalWeapon } from "../lib/item-model.mjs";
import { getPath } from "../lib/dotted-path.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { el, makeLoc } from "../lib/util.mjs";

/** @typedef {import("./cleave-logic.mjs").ChargeKind} ChargeKind */

/** @typedef {{kind: ChargeKind, impact: string | null}} Charge  `impact` null takes the weapon's own dice */

/** @typedef {{n: number, allowed: number | null, charge: Charge, hadCharge: boolean, fields: Record<string, string>, rangeRow: Row | null}} CleaveOrder  what a press tells the attack it makes: which cleave it is, and the choices of the attack before it */

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {TokenDocument.Implementation | null} token
 * @property {Item.Implementation | null} item
 * @property {TokenDocument.Implementation | null} target
 * @property {Actor.Implementation | null} targetActor
 * @property {string | null} targetName
 * @property {string | null} type
 * @property {string | null} damageMode
 * @property {{acksLib?: {cleave?: CleaveOrder}}} options
 * @property {Charge} [charge]  the window's row
 * @property {string} [chargeFormula]  the damage formula of the grip last asked for
 * @property {HTMLElement} [attackForm]  the window's form, whose fields outlive its close
 */

/** @typedef {{label: string, value: number | string}} Row */

const CHARGE_PREFIX = `${LANG}.charge`;
const loc = makeLoc(CHARGE_PREFIX);
const ROW_CLASS = "acks-extras-charge";
const IMPACT_FIELD = "acksExtrasImpact";
const MELEE_MOD = "system.attack.mod.melee";
/** The condition each kind of charge marks its maker with. */
const MARKS = Object.freeze({ charge: "charging", countercharge: "countercharging" });

/**
 * The attack an actor is making right now, or null.
 * @param {unknown} actor
 * @returns {AttackCtx | null}
 */
function flightOf(actor) {
  /** @type {unknown} */
  const ctx = attackInFlight(actor);
  return /** @type {AttackCtx | null} */ (ctx);
}

/**
 * How an attack stands to a charge when nobody has said: by the marks on the two creatures.
 * @param {AttackCtx} ctx
 * @returns {ChargeKind}
 */
function markedKind(ctx) {
  const own = ctx.actor.statuses;
  if (own.has(MARKS.countercharge)) return "countercharge";
  if (own.has(MARKS.charge)) return "charge";
  return own.has("readied") && ctx.targetActor?.statuses.has(MARKS.charge) && hasImpact(ctx.item) ? "set" : "none";
}

/**
 * @param {Item.Implementation | null} item
 * @returns {boolean}
 */
const hasImpact = (item) => getPath(item, "system.special.impact") === true;

/**
 * How the attack stands to a charge: a cleave's order, the window's row, or the marks.
 * @param {AttackCtx} ctx
 * @returns {Charge}
 */
export const chargeOf = (ctx) => ctx.charge ?? ctx.options.acksLib?.cleave?.charge ?? { kind: markedKind(ctx), impact: null };

/**
 * The extra damage the attack's impact deals: what was typed, else the weapon's own dice; blank with no charge.
 * @param {AttackCtx} ctx
 * @returns {string}
 */
function impactOf(ctx) {
  const { kind, impact } = chargeOf(ctx);
  if (kind === "none") return "";
  if (impact !== null) return impact;
  return ctx.item && hasImpact(ctx.item) ? impactDice(ctx.chargeFormula ?? "", isNaturalWeapon(ctx.item, { ownerType: ctx.actor.type })) : "";
}

/**
 * What one condition's rows come to.
 * @param {{condition: string, value: number}[]} rows
 * @param {string} condition
 * @returns {number}
 */
const totalOf = (rows, condition) => rows.reduce((sum, row) => (row.condition === condition ? sum + row.value : sum), 0);

/**
 * What the Countercharging condition is worth on the attack. A sheet draws its
 * attacks without waiting for `ready`, so a table not loaded yet answers 0.
 * @returns {number}
 */
const counterWorth = () => (inHand(CONDITIONS_DOC, [CONDITIONS_TABLE]) ? Number(conditionValues()[MARKS.countercharge]?.["attack"]) || 0 : 0);

/**
 * The attack bonus a kind of charge gives: what the attacker's mark already puts on the throw, and what the condition is worth.
 * @param {"charge" | "countercharge"} kind
 * @param {Actor.Implementation} actor
 * @returns {{held: number, worth: number}}
 */
function bonusOf(kind, actor) {
  if (kind === "charge") {
    const entries = /** @type {{id: string, system?: {changes?: {key: string, value: unknown}[]}}[] | undefined} */ (getPath(Reflect.get(CONFIG, "ACKS"), "conditions"));
    const change = entries?.find((entry) => entry.id === MARKS.charge)?.system?.changes?.find((c) => c.key === MELEE_MOD);
    const steps = /** @type {{condition: string, value: number}[]} */ (conditionSteps(actor, MELEE_MOD).steps);
    return { held: totalOf(steps, MARKS.charge), worth: Number(change?.value) || 0 };
  }
  const { terms } = attackMath({ attacker: subjectOf(/** @type {import("../lib/conditions.mjs").ActorLike} */ (/** @type {unknown} */ (actor))), kind: "melee" });
  return { held: totalOf(terms, MARKS.countercharge), worth: counterWorth() };
}

/**
 * The rows that bring the throw's charge bonus to what `chargeOf` says.
 * @param {AttackCtx} ctx
 * @returns {Row[]}
 */
function attackRows(ctx) {
  const { kind } = chargeOf(ctx);
  return (/** @type {const} */ (["charge", "countercharge"])).flatMap((each) => {
    const { held, worth } = bonusOf(each, ctx.actor);
    if (kind === each) return held || !worth ? [] : [{ label: loc(`kind.${each}`), value: worth }];
    return held ? [{ label: loc("lost"), value: -held }] : [];
  });
}

const contributor = Object.freeze({
  ready: ensureConditionTables,
  /**
   * @param {AttackCtx} ctx
   * @param {string} type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  attack: (ctx, type, rows) => (type === "melee" ? [...rows, ...attackRows(ctx)] : rows),
  /**
   * @param {AttackCtx} ctx
   * @param {string} type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  damage(ctx, type, rows) {
    const dice = type === "melee" ? impactOf(ctx) : "";
    return dice && throwsAsDamage(dice) ? [...rows, { label: loc("impactRow"), value: dice }] : rows;
  },
  /**
   * @param {Item.Implementation} item
   * @param {string} _mode
   * @param {string} formula
   * @returns {string}
   */
  damageFormula(item, _mode, formula) {
    const ctx = flightOf(item.parent);
    if (ctx) ctx.chargeFormula = formula;
    return formula;
  },
});

/**
 * How far the token has moved this turn, in feet, and whether in one line; null where the map does not say.
 * @param {TokenDocument.Implementation | null} token
 * @returns {{feet: number, straight: boolean} | null}
 */
function movedOf(token) {
  const scene = token?.parent;
  const points = token?.movementHistory ?? [];
  const perUnit = feetPerUnit(scene?.grid.units);
  if (!token || !scene || points.length < 2 || !perUnit) return null;
  const feet = Math.round(token.measureMovementPath(points).distance * perUnit);
  return feet > 0 ? { feet, straight: isStraight(points, scene.grid.size / 2) } : null;
}

/**
 * What the map and the marks say of a charge, as one line.
 * @param {AttackCtx} ctx
 * @returns {string}
 */
function factsLine(ctx) {
  const moved = movedOf(ctx.token);
  const { run } = ownSpeeds(/** @type {Parameters<typeof ownSpeeds>[0]} */ (/** @type {unknown} */ (ctx.actor)));
  const barred = forbiddenBy(conditionSet(ctx.actor.statuses), "charge");
  return [
    moved ? loc(moved.straight ? "movedStraight" : "movedBent", { feet: moved.feet }) : loc("movedUnknown"),
    run === null ? "" : loc("run", { feet: run }),
    barred.length ? loc("barred", { conditions: barred.map((id) => conditionLabel(id)).join(", ") }) : "",
  ].filter(Boolean).join(" ");
}

/**
 * Write the Charge row above the direction in the window's options.
 * @param {HTMLElement} element
 * @param {AttackCtx} ctx
 */
function writeRow(element, ctx) {
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction || ctx.type !== "melee") return;
  const { kind } = chargeOf(ctx);
  const block = el("div", ROW_CLASS);

  const { row, picked } = segmentedRow({
    name: "acksExtrasCharge",
    label: loc("label"),
    tip: loc("tip"),
    options: CHARGE_KINDS.map((each) => ({ value: each, label: loc(`kind.${each}`) })),
    value: kind,
  });

  const extra = el("label", "form-group");
  extra.dataset["tooltipText"] = loc("impactTip");
  const input = /** @type {HTMLInputElement} */ (el("input"));
  input.type = "text";
  input.name = IMPACT_FIELD;
  input.autocomplete = "off";
  input.value = impactOf(ctx);
  input.disabled = kind === "none";
  extra.append(el("span", undefined, loc("impact")), input);

  block.append(row, el("p", `${ROW_CLASS}__facts`, factsLine(ctx)), extra);
  // Heard here before the window's own change handler, which then builds the throw again from the attack's context.
  block.addEventListener("change", (event) => {
    if (event.target === input) {
      ctx.charge = { kind: chargeOf(ctx).kind, impact: input.value.trim() };
      return;
    }
    ctx.charge = { kind: chargeKindOf(picked()), impact: null };
    input.value = impactOf(ctx);
    input.disabled = ctx.charge.kind === "none";
  });
  direction.before(block);
}

/**
 * The choices an attack is made with: its window's form, else the ones it was asked with.
 * @param {AttackCtx} ctx
 * @param {string | null} type  the kind of attack its card names
 * @returns {Record<string, string>}
 */
export function choicesOf(ctx, type) {
  const { attackType, damageMode, range } = ctx.attackForm ? carryOf(ctx.attackForm) : { damageMode: ctx.damageMode ?? "", ...ctx.options.acksLib?.cleave?.fields };
  return Object.fromEntries(Object.entries({ attackType: type ?? attackType, damageMode, range }).flatMap(([key, value]) => (value ? [[key, value]] : [])));
}

/**
 * The range row the window shows checked, as the throw lists it, or null at a range that costs nothing.
 * @param {AttackCtx} ctx
 * @returns {Row | null}
 */
export function rangeRowOf(ctx) {
  const shown = ctx.attackForm?.querySelector('input[name="range"]:checked')?.closest("label")?.textContent.trim() ?? "";
  const value = /\((?<value>[+-]?\d+)\)$/u.exec(shown)?.groups?.["value"];
  return value ? { label: game.i18n.format("ACKS.throw.modifier.range", { range: shown.slice(0, shown.lastIndexOf("(")).trim() }), value: Number(value) } : null;
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!app.options.classes.includes(ATTACK_DIALOG)) return;
  const ctx = flightOf(context.actor);
  if (!ctx) return;
  ctx.attackForm = element;
  try {
    if (!options.parts || options.parts.includes("options")) writeRow(element, ctx);
    // Another grip has other dice, so a figure nobody typed is read again.
    const input = /** @type {HTMLInputElement | null} */ (element.querySelector(`input[name="${IMPACT_FIELD}"]`));
    if (input && chargeOf(ctx).impact === null) input.value = impactOf(ctx);
  } catch (error) {
    console.error(`${MODULE_ID} | the attack window's Charge row could not be written; the conditions still count`, error);
  }
}

/**
 * Mark an attacker whose window named a charge it was not marked with.
 * @param {Actor.Implementation} actor
 * @param {AttackCtx} ctx
 * @param {{result?: {attackType?: string}}} outcome
 */
function onResolved(actor, ctx, outcome) {
  const kind = ctx.charge?.kind;
  if (outcome.result?.attackType !== "melee" || (kind !== "charge" && kind !== "countercharge") || actor.statuses.has(MARKS[kind])) return;
  actor.toggleStatusEffect(MARKS[kind], { active: true }).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | ${actor.name} could not be marked as charging`, error);
  });
}

/** Take the charge's seat at the attack throw and in its window. */
export function installCharge() {
  addAttackContributor(contributor, "automateCharges");
  Hooks.on("renderApplicationV2", automated("automateCharges", onRenderDialog));
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ (POST_ATTACK_HOOK)), /** @type {(...args: never[]) => void} */ (automated("automateCharges", onResolved)));
}
