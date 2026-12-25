// @ts-check
/* global CONST, Hooks, foundry */
/**
 * What an evil door does by itself (RR p. 267): it opens for a monster, and left open swings shut once
 * whoever went by it is gone. The second is judged as a move ends, on the one client that writes for the table: the move came within a map cell of the door, and no token stands within one now.
 */
import { MODULE_ID } from "./constants.mjs";
import { DOOR_FLAG, isDoor } from "./doors.mjs";
import { getFormationForActor } from "./formation-model.mjs";
import { stepFinished } from "./scene-sync.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { centreOffset, tokenCentre } from "../lib/token-centre.mjs";
import { isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { pointSegmentDistance, segmentDistance } from "../lib/wall-geometry.mjs";
import { FLAG_SEALED_BY, readStamp } from "../magic/cast-seal.mjs";

const LANG_PREFIX = "ACKS-FORMATION.doors";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {{x: number, y: number}} Point */

/** @typedef {[number, number, number, number]} Segment */
/** @typedef {{c: Segment, ds: number, flags?: Record<string, Record<string, unknown> | undefined>, update: (data: object) => Promise<unknown>}} Door */

/** @typedef {Parameters<typeof tokenCentre>[0] & {parent: {grid: {size: number}, walls: Iterable<Door>, tokens: Iterable<Mover>} | null}} Mover */

/** Core's open door, by the number a wall stores. */
const OPEN = 1;

/**
 * Whether nothing holds an evil door where it is.
 * @param {Door} wall
 * @returns {boolean}
 */
function isUnheld(wall) {
  const { evil, spikes, wedged } = /** @type {{evil?: boolean, spikes?: number, wedged?: boolean}} */ (wall.flags?.[MODULE_ID]?.[DOOR_FLAG] ?? {});
  return isDoor(wall) && Boolean(evil) && !spikes && !wedged;
}

/**
 * Whether a door opens for a creature with no throw: an evil one, neither held nor sealed, for a monster no party keeps.
 * @param {unknown} door a wall document
 * @param {unknown} creature an actor
 * @returns {boolean}
 */
export function opensFreely(door, creature) {
  const wall = /** @type {Door} */ (door);
  const actor = /** @type {Actor.Implementation | null} */ (creature);
  return actor?.type === ACTOR_TYPE.monster && isUnheld(wall) && !readStamp(wall.flags?.[MODULE_ID]?.[FLAG_SEALED_BY]) && !getFormationForActor(actor.id);
}

/**
 * Open the door for the creature, and say so to the Judges.
 * @param {unknown} door a wall document
 * @param {unknown} creature an actor
 */
export async function openFreely(door, creature) {
  const { name } = /** @type {Actor.Implementation} */ (creature);
  await /** @type {Door} */ (door).update({ ds: CONST.WALL_DOOR_STATES.OPEN });
  await postToJudges({ content: `<p>${loc("opensFor", { name: foundry.utils.escapeHTML(name) })}</p>` });
}

/**
 * How far a token's edge stands from its centre.
 * @param {Mover} token
 */
const edgeOf = (token) => {
  const { dx, dy } = centreOffset(token);
  return Math.max(dx, dy);
};

/**
 * The evil doors a finished move left with nobody by them.
 * @param {Mover} token
 * @param {Point[]} path the corners the move stood on, first to last
 * @returns {Door[]}
 */
function doorsLeft(token, path) {
  const scene = token.parent;
  const cell = scene?.grid.size ?? 0;
  if (!scene || !cell) return [];
  const centres = path.map((at) => tokenCentre(token, scene, at));
  const steps = centres.slice(1).map((to, i) => /** @type {Segment} */ ([centres[i]?.x ?? to.x, centres[i]?.y ?? to.y, to.x, to.y]));
  const reach = edgeOf(token) + cell;
  return [...scene.walls].filter((wall) => wall.ds === OPEN && isUnheld(wall)
    && steps.some((step) => segmentDistance(step, wall.c) <= reach)
    && ![...scene.tokens].some((one) => {
      const { x, y } = tokenCentre(one, scene);
      return pointSegmentDistance(x, y, wall.c) <= edgeOf(one) + cell;
    }));
}

/**
 * Shut each door the move left, and say so to the Judges.
 * @param {Mover} token
 * @param {Point[]} path
 */
async function shutBehind(token, path) {
  await stepFinished(token);
  for (const wall of doorsLeft(token, path)) {
    await wall.update({ ds: CONST.WALL_DOOR_STATES.CLOSED });
    await postToJudges({ content: `<p>${loc("swung")}</p>` });
  }
}

/** Listen for the moves that leave a door behind. */
export function installDoorSwing() {
  const onMove = (/** @type {Mover} */ token, /** @type {{origin: Point, passed: {waypoints: Point[]}, method: string}} */ movement) => {
    if (!isPrimaryGM() || movement.method === "undo") return;
    shutBehind(token, [movement.origin, ...movement.passed.waypoints]).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a door could not swing shut`, error);
    });
  };
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ ("moveToken")), /** @type {(...args: never[]) => void} */ (onMove));
}
