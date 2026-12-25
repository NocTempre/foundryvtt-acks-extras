// @ts-check
/* global Hooks */
/**
 * A fight from a land vehicle (RR p. 309): the row of the system's attack
 * window that says whether the vehicle charged, the bar on an attack its driver,
 * a passenger or a transporter does not have, the cover the vehicle gives those
 * riding in it (RR pp. 151-152), and everyone thrown off a wrecked one.
 *
 * An attack out of turn is still made: the window and the card say so. The
 * cover is a row on the throw against an occupant and one on the occupant's own
 * Blast save. What an occupant squeezed in suffers is the Judge's to add.
 */
import { automated } from "../lib/automations.mjs";
import { LANG, MODULE_ID } from "./constants.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { askSeatSave } from "./mounted-seat.mjs";
import { vehicleTransportersMayAct } from "./overlays/mounted.mjs";
import { overlayEnabled } from "./overlays/mounted-setting.mjs";
import { attachedTo } from "../lib/attachment.mjs";
import { addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { registerRollModSource } from "../lib/roll-mods.mjs";
import { peeking } from "../lib/tables.mjs";
import { el, isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { aboardOf, coverOf, coverReady, ridingIn } from "../vehicles/aboard.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";

/** @typedef {import("../vehicles/aboard.mjs").Aboard} Aboard */

/** @typedef {"driver" | "passenger" | "transporter" | "melee"} VehicleBar  whose attack is out of turn; `melee` a transporter's that is not one */

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {Actor.Implementation | null} targetActor
 * @property {string | null} type
 * @property {() => {value: string} | null} [directionPick]
 * @property {boolean} [vehicleCharged]  the window's choice
 */

const ROW_CLASS = "acks-extras-vehicle-fight";
const VEHICLE_PREFIX = `${LANG}.vehicleFight`;
const loc = makeLoc(VEHICLE_PREFIX);
const CHARGING = "charging";

/**
 * Whether the vehicle charged: the window's choice, else the condition a charge
 * marks it, or anyone who rides in it or moves it, with.
 * @param {AttackCtx} ctx
 * @param {Aboard} seat
 * @returns {boolean}
 */
const chargedNow = (ctx, { vehicle }) => ctx.vehicleCharged ?? [vehicle, ...attachedTo(vehicle)].some((actor) => actor.statuses.has(CHARGING));

/**
 * What leaves an attacker aboard without this attack, or null.
 * @param {Aboard} seat
 * @param {boolean} charged
 * @param {string | null} type
 * @returns {VehicleBar | null}
 */
function vehicleBar({ part, carriage }, charged, type) {
  const barred = part === "transporter" ? !vehicleTransportersMayAct({ carriage, charged }) : charged && part === "driver";
  if (barred) return part;
  if (!charged || type === null || type === "melee") return null;
  return part === "transporter" ? "melee" : "passenger";
}

/**
 * The bar on the attack in flight, with the vehicle it comes from; null where there is none.
 * @param {AttackCtx} ctx
 * @param {string | null} type
 * @returns {{bar: VehicleBar, vehicle: string} | null}
 */
function barOn(ctx, type) {
  const seat = overlayEnabled() ? aboardOf(ctx.actor) : null;
  const bar = seat && vehicleBar(seat, chargedNow(ctx, seat), type);
  return bar && { bar, vehicle: seat.vehicle.name };
}

/**
 * The cover on an attack at someone riding in a vehicle, from outside it; 0 for none.
 * @param {AttackCtx} ctx
 * @returns {{value: number, vehicle: string}}
 */
function coverAgainst(ctx) {
  const seat = aboardOf(ctx.targetActor);
  const none = { value: 0, vehicle: "" };
  if (!seat || seat.part === "transporter" || aboardOf(ctx.actor)?.vehicle.uuid === seat.vehicle.uuid) return none;
  const { ac, sides } = coverOf(seat.vehicle);
  return sides === "front" && ctx.directionPick?.()?.value === "rear" ? none : { value: ac, vehicle: seat.vehicle.name };
}

const contributor = Object.freeze({
  carriers: Object.freeze(["attack"]),
  ready: coverReady,
  /**
   * @param {AttackCtx} ctx
   * @param {string | null} _type
   * @param {{label: string, value: number | string}[]} rows
   * @returns {{label: string, value: number | string}[]}
   */
  attack(ctx, _type, rows) {
    const { value, vehicle } = coverAgainst(ctx);
    return value ? [...rows, { label: loc("cover", { vehicle }), value: -value }] : rows;
  },
  /**
   * @param {AttackCtx} ctx
   * @param {string | null} type
   * @param {object[]} lines
   * @returns {object[]}
   */
  cardBars(ctx, type, lines) {
    const barred = barOn(ctx, type);
    return barred ? [...lines, { key: "vehicle", conditions: [barred.bar], target: barred.vehicle }] : lines;
  },
});

/**
 * What a vehicle's cover puts on an occupant's own Blast save, as `rollModsOf` lists a part.
 * @param {Actor.Implementation} actor
 * @returns {object[]}
 */
function blastCover(actor) {
  const seat = aboardOf(actor);
  if (!seat || seat.part === "transporter") return [];
  const { blast } = peeking(() => coverOf(seat.vehicle));
  if (!blast) return [];
  return [{ effect: null, id: "vehicleCover", label: loc("cover", { vehicle: seat.vehicle.name }), cite: "", sourceAlignment: null, part: { key: "vehicleCover", on: "save", saves: ["blast"], value: blast } }];
}

/**
 * Write the row above the direction in the window's options.
 * @param {HTMLElement} element
 * @param {AttackCtx} ctx
 */
function writeRow(element, ctx) {
  const direction = placeAbove(element, ROW_CLASS);
  const seat = aboardOf(ctx.actor);
  if (!direction || !seat) return;
  const block = el("div", ROW_CLASS);
  const { row, picked } = segmentedRow({
    name: "acksExtrasVehicle",
    label: loc("label"),
    tip: loc("tip"),
    options: ["steady", CHARGING].map((value) => ({ value, label: loc(`state.${value}`) })),
    value: chargedNow(ctx, seat) ? CHARGING : "steady",
  });
  const facts = el("p", `${ROW_CLASS}__facts`);
  const tell = () => {
    const barred = barOn(ctx, ctx.type);
    facts.replaceChildren(barred ? loc(`bar.${barred.bar}`, { vehicle: barred.vehicle }) : "");
  };
  tell();
  block.append(row, facts);
  // Heard here before the window's own change handler, which then builds the throw again from the attack's context.
  block.addEventListener("change", () => {
    ctx.vehicleCharged = picked() === CHARGING;
    tell();
  });
  direction.before(block);
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!overlayEnabled() || !app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  /** @type {unknown} */
  const flight = attackInFlight(context.actor);
  if (flight) writeRow(element, /** @type {AttackCtx} */ (flight));
}

/**
 * A land vehicle out of structural hit points: the card that takes everyone riding in it off.
 * @param {Actor.Implementation} vehicle
 * @param {{system?: {shp?: {value?: number | null}}}} changes
 */
function onWreck(vehicle, changes) {
  const left = changes.system?.shp?.value;
  if (typeof left !== "number" || left > 0 || /** @type {string} */ (vehicle.type) !== VEHICLE_TYPE || !isPrimaryGM() || !overlayEnabled()) return;
  const seated = ridingIn(vehicle);
  if (seated.length === 0) return;
  askSeatSave({ speaker: vehicle, mount: vehicle, seated, reason: "wrecked" }).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the card for a wrecked vehicle could not be posted`, error);
  });
}

/** Listen for a wreck, and put the cover on the saves of those riding in a vehicle. */
export function registerVehicleFight() {
  registerRollModSource(blastCover);
  Hooks.on(/** @type {Hooks.HookName} */ ("updateActor"), /** @type {(...args: never[]) => void} */ (automated("automateVehicleFights", onWreck)));
}

/** Take the vehicle fight's seat at the attack throw and in its window. */
export function installVehicleFight() {
  addAttackContributor(contributor, "automateVehicleFights");
  Hooks.on("renderApplicationV2", automated("automateVehicleFights", onRenderDialog));
}
