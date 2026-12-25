// @ts-check
/* global CONFIG */
/**
 * The weapon a piece of artillery shoots with: an unsaved missile weapon in the
 * hands of the crew member whose throw it is, known by identity, so that the
 * attack throw, its window and its card run as any other's. What it deals is
 * asked afresh, since the window can change what it is loaded with.
 */
import { carrierData } from "../lib/patches/attack-throw.mjs";

/** @typedef {TokenDocument.Implementation} Token */

/** @typedef {"sound" | "crude" | "pitch"} Load  what it is loaded with */

/**
 * One shot as it is made. `load` and `movedFt` are the window's to change.
 * @typedef {object} EngineShot
 * @property {Actor.Implementation} engine
 * @property {Token} token  the engine's own
 * @property {import("../vehicles/engine.mjs").EngineFigures} figures
 * @property {import("../vehicles/engine.mjs").EngineFamily | null} family
 * @property {boolean} trained  whether an artillerist serves it
 * @property {{x: number, y: number} | null} spot  the point it is aimed at, where it is aimed at no token
 * @property {Load} load
 * @property {number} movedFt  how far the target went in its last turn
 */

/** The damage type of burning pitch. */
const FIRE = "fire";

/** @type {WeakMap<object, EngineShot>} */
const shots = new WeakMap();

/**
 * What a shot deals: its dice, their type, and whether they are extraordinary, as every shot's are but fire's.
 * @param {EngineShot} shot
 * @returns {{formula: string, type: string, extraordinary: boolean}}
 */
export function shotDamage({ load, figures }) {
  const type = load === "pitch" ? FIRE : figures.damageType;
  return { formula: load === "pitch" ? figures.pitchDamage : figures.damage, type, extraordinary: type !== FIRE };
}

/**
 * The weapon of a shot, in a crew member's hands.
 * @param {Actor.Implementation} shooter
 * @param {EngineShot} shot
 * @returns {Item.Implementation}
 */
export function engineCarrier(shooter, shot) {
  const { formula, type, extraordinary } = shotDamage(shot);
  const { name, img } = shot.engine;
  const data = carrierData({ roll: formula, damage: [type], extraordinary }, /** @type {never} */ ({ spell: { name, img }, delivery: "missile" }));
  const Weapon = /** @type {new (data: object, context: object) => Item.Implementation} */ (/** @type {unknown} */ (CONFIG.Item.documentClass));
  const item = new Weapon(data, { parent: shooter });
  shots.set(item, shot);
  return item;
}

/**
 * The shot a weapon is, null for any other weapon.
 * @param {object | null | undefined} item
 * @returns {EngineShot | null}
 */
export const engineShotOf = (item) => (item ? shots.get(item) ?? null : null);
