// @ts-check
/* global Hooks */
/**
 * What an artillery crew's throw is made with (RR pp. 137, 298-299): the rows
 * of an untrained crew, crude shot, a trebuchet's own aim and a small or moving
 * target, and the rows of the system's attack window that say what the engine
 * is loaded with and how far the target went. An engine has no range bands and
 * its crew add nothing to its damage. A figure not imported adds no row.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { engineShotOf, shotDamage } from "./engine-carrier.mjs";
import { rankOfSize, sizeKeyOf } from "../lib/actor-read.mjs";
import { GROUP_TYPE } from "../lib/constants.mjs";
import { addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { el, makeLoc, numOrNull } from "../lib/util.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { ENGINE_DOC } from "../vehicles/engine.mjs";

/** @typedef {import("./engine-carrier.mjs").EngineShot} EngineShot */
/** @typedef {import("./engine-carrier.mjs").Load} Load */
/** @typedef {{label: string, value: number | string}} Row */
/** @typedef {{actor: Actor.Implementation, item: Item.Implementation | null, targetActor: Actor.Implementation | null}} AttackCtx */

const NOTES_TABLE = "artilleryNotes";
const SCATTER_TABLE = "artilleryScatter";
const AIM_TABLE = "artilleryAim";
const SIPHON_TABLE = "fireSiphon";
/** The `warMachines` tables of the rules of a shot. */
const SHOT_TABLES = Object.freeze([NOTES_TABLE, SCATTER_TABLE, AIM_TABLE, SIPHON_TABLE]);

const ROW_CLASS = "acks-extras-engine-aim";
const AIM_PREFIX = `${LANG}.engineShot`;
const loc = makeLoc(AIM_PREFIX);

/** Load the rules of a shot. */
export const shotReady = () => ensure(ENGINE_DOC, [...SHOT_TABLES]);

/**
 * The figures of a shot, a missing one null or blank.
 * @returns {{number: (key: string) => number | null, dice: (key: string) => string}}
 */
export function shotFigures() {
  const all = Object.fromEntries(SHOT_TABLES.flatMap((table) => {
    /** @type {unknown} */
    const held = optTable(ENGINE_DOC, table);
    return Object.entries(/** @type {Record<string, unknown> | null | undefined} */ (held) ?? {});
  }));
  return {
    number: (key) => numOrNull(all[key]),
    dice: (key) => (typeof all[key] === "string" ? all[key] : ""),
  };
}

/** Whether a shot is thrown in an arc, which a small or moving creature is hard to hit with. */
const isLobbed = (/** @type {EngineShot} */ { family }) => family === "catapult" || family === "trebuchet";

/**
 * The figure key of what the target's size costs a lobbed shot, null for none.
 * @param {Actor.Implementation} target
 * @returns {"manSized" | "large" | null}
 */
function sizeCost(target) {
  if (/** @type {string} */ (target.type) === GROUP_TYPE) return null;
  /** @type {unknown} */
  const size = sizeKeyOf(target);
  if (size === "large") return "large";
  const rank = /** @type {number | null} */ (rankOfSize(size));
  const man = /** @type {number | null} */ (rankOfSize("man"));
  return rank !== null && man !== null && rank <= man ? "manSized" : null;
}

/**
 * The rows a shot adds to its crew's throw.
 * @param {EngineShot} shot
 * @param {Actor.Implementation | null} target
 * @returns {Row[]}
 */
function aimRows(shot, target) {
  const { number } = shotFigures();
  const creature = target && /** @type {string} */ (target.type) !== VEHICLE_TYPE && isLobbed(shot) ? target : null;
  const size = creature && sizeCost(creature);
  const step = number("movedFt");
  const steps = creature && step ? Math.floor(shot.movedFt / step) : 0;
  /** @type {[string, number | null][]} */
  const rows = [
    ["untrained", shot.trained ? null : number("untrained")],
    ["crude", shot.load === "crude" ? number("crudeShot") : null],
    ["trebuchet", shot.family === "trebuchet" ? number("trebuchet") : null],
    [`size.${size ?? "none"}`, size ? number(size) : null],
    ["moved", steps * (number("moved") ?? 0)],
  ];
  return rows.flatMap(([key, value]) => (value ? [{ label: loc(`row.${key}`), value }] : []));
}

const contributor = Object.freeze({
  /** @type {(ctx: AttackCtx, type: string | null, rows: Row[]) => Row[]} */
  attack(ctx, _type, rows) {
    const shot = engineShotOf(ctx.item);
    return shot ? [...rows, ...aimRows(shot, ctx.targetActor)] : rows;
  },
  /** @type {(ctx: AttackCtx, type: string | null, rows: Row[]) => Row[]} */
  damage: (ctx, _type, rows) => (engineShotOf(ctx.item) ? [] : rows),
  /** @type {(item: Item.Implementation | null, mode: string, formula: string) => string} */
  damageFormula(item, _mode, formula) {
    const shot = engineShotOf(item);
    return shot ? shotDamage(shot).formula : formula;
  },
  /** @type {(ctx: AttackCtx, type: string | null, marks: [string, unknown][]) => [string, unknown][]} */
  hitMarks(ctx, _type, marks) {
    const shot = engineShotOf(ctx.item);
    if (!shot) return marks;
    const { type, extraordinary } = shotDamage(shot);
    return [...marks, ["types", [type]], ["extraordinary", extraordinary]];
  },
});

/**
 * The box of how far the target went in its last turn.
 * @param {EngineShot} shot
 * @returns {HTMLElement}
 */
function movedRow(shot) {
  const row = el("div", "form-group");
  row.dataset["tooltipText"] = loc("movedTip");
  const input = /** @type {HTMLInputElement} */ (el("input"));
  input.type = "number";
  input.min = "0";
  input.name = "acksExtrasMoved";
  input.value = String(shot.movedFt);
  // Heard here before the window's own change handler, which then builds the throw again from the shot.
  input.addEventListener("change", () => {
    shot.movedFt = Math.max(0, numOrNull(input.value) ?? 0);
  });
  const fields = el("div", "form-fields");
  fields.append(input);
  row.append(el("label", undefined, loc("moved")), fields);
  return row;
}

/**
 * Write the shot's rows above the direction in the window's options, and take out the range band.
 * @param {HTMLElement} element
 * @param {EngineShot} shot
 */
function writeRows(element, shot) {
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction) return;
  element.querySelector('[name="range"]')?.closest(".form-group")?.remove();
  const block = el("div", ROW_CLASS);
  const loads = ["sound", "crude", ...(shot.figures.pitchDamage ? ["pitch"] : [])];
  const { row, picked } = segmentedRow({ name: "acksExtrasLoad", label: loc("load.label"), tip: loc("load.tip"), options: loads.map((value) => ({ value, label: loc(`load.${value}`) })), value: shot.load });
  row.addEventListener("change", () => {
    shot.load = /** @type {Load} */ (picked() ?? "sound");
  });
  block.append(row, ...(isLobbed(shot) ? [movedRow(shot)] : []));
  direction.before(block);
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  try {
    /** @type {unknown} */
    const flight = attackInFlight(context.actor);
    const shot = engineShotOf(/** @type {AttackCtx | null} */ (flight)?.item);
    if (shot) writeRows(element, shot);
  } catch (error) {
    console.error(`${MODULE_ID} | the attack window's rows for an artillery shot could not be written`, error);
  }
}

/** Take an artillery shot's seat at the attack throw and in its window. */
export function installEngineAim() {
  // At ready, behind every other contributor, so what they add to its damage goes too.
  Hooks.once("ready", () => {
    addAttackContributor(contributor);
  });
  Hooks.on("renderApplicationV2", onRenderDialog);
}
