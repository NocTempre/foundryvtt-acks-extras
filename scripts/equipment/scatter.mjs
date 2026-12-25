// @ts-check
/* global Roll, canvas */
/**
 * Where a thrown flask or an artillery shot that missed comes down (RR p. 298):
 * so many feet from what it was aimed at, by the hours of a clock whose twelve
 * is straight on past it.
 */
import { MODULE_ID } from "./constants.mjs";
import { feetToUnits } from "../lib/distance-units.mjs";
import { ATTACK_APPLY_FLAG } from "../lib/patches/attack-throw.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";

/** @typedef {{x: number, y: number}} Point */

/** The hours of the clock a scatter is read on. */
const CLOCK_HOURS = 12;

/**
 * Where a shot lands, turned from the thrower's line by the hour.
 * @param {{from: Point | null, to: Point, hour: number, pixels: number}} fall
 * @returns {Point}
 */
function landing({ from, to, hour, pixels }) {
  const line = from ? { x: to.x - from.x, y: to.y - from.y } : { x: 0, y: -1 };
  const length = Math.hypot(line.x, line.y);
  const unit = length > 0 ? { x: line.x / length, y: line.y / length } : { x: 0, y: -1 };
  const turn = (hour / CLOCK_HOURS) * 2 * Math.PI;
  return {
    x: Math.round(to.x + pixels * (unit.x * Math.cos(turn) - unit.y * Math.sin(turn))),
    y: Math.round(to.y + pixels * (unit.x * Math.sin(turn) + unit.y * Math.cos(turn))),
  };
}

/**
 * Roll where a miss comes down, and show it on the map in view.
 * @param {Scene.Implementation} scene
 * @param {{from: Point | null, to: Point, formula: string}} miss  `formula` the feet
 * @returns {Promise<{spot: Point, hour: number, feet: number, rolls: Roll.Evaluated<Roll>[]}>}
 */
export async function rollScatter(scene, { from, to, formula }) {
  const clock = await new Roll(`1d${CLOCK_HOURS}`).evaluate();
  const feet = await new Roll(formula).evaluate();
  const pixels = feetToUnits(feet.total, scene.grid.units) * scene.dimensions.distancePixels;
  const spot = landing({ from, to, hour: clock.total, pixels });
  if (canvas.scene?.id === scene.id) void canvas.ping(spot);
  return { spot, hour: clock.total, feet: feet.total, rolls: [clock, feet] };
}

/**
 * Roll what something hit takes, on a card of its own whose Apply writes it.
 * @param {string} name  who it speaks for
 * @param {string} flavor
 * @param {string} formula
 * @param {object} stamp  the hit's stamp but its figure: `targetUuid`, `types` and what else the Apply reads
 */
export async function postHit(name, flavor, formula, stamp) {
  const roll = await new Roll(formula).evaluate();
  /** @type {unknown} */
  const data = { flavor, speaker: { alias: name }, flags: { [MODULE_ID]: { [ATTACK_APPLY_FLAG]: { ...stamp, rolled: roll.total } } } };
  await roll.toMessage(/** @type {Parameters<typeof roll.toMessage>[0]} */ (data));
}

/**
 * Say what a shot did, with the dice that said so.
 * @param {string} name  who it speaks for
 * @param {string} text
 * @param {Roll.Evaluated<Roll>[]} [rolls]
 */
export async function tellShot(name, text, rolls = []) {
  await postInChatMode(/** @type {ChatMessage.CreateData} */ ({ content: `<p>${text}</p>`, speaker: { alias: name }, ...(rolls.length > 0 ? { rolls } : {}) }));
}
