// @ts-check
/* global game */
/**
 * Who engages whom on the map (RR p. 291), and what the viewing user may know
 * of a token that does. The bodies and their arcs are `facing.mjs`; the
 * conditions that end an engagement are `aura-reach-logic.mjs`.
 */
import { attackSide, isAdjacent } from "./facing.mjs";
import { engagementHolds } from "./aura-reach-logic.mjs";
import { areEnemies } from "./actor-read.mjs";
import { conditionSet } from "./conditions.mjs";
import { bodyDown } from "./hp-logic.mjs";
import { isMarkerActor } from "./place.mjs";
import { settled } from "./token-centre.mjs";

/** @typedef {TokenDocument.Implementation} Token */

/** @typedef {{x: number, y: number, w: number, h: number}} Body  a token in cells */

/**
 * The grid of a scene by its core type: `"hex"` for every hexagonal type, null where the type is not a number.
 * @param {number} type `scene.grid.type`
 * @returns {"gridless" | "square" | "hex" | null}
 */
export function gridKindOf(type) {
  if (!Number.isFinite(type)) return null;
  const { GRIDLESS, SQUARE } = /** @type {{CONST?: typeof CONST}} */ (globalThis).CONST?.GRID_TYPES ?? { GRIDLESS: 0, SQUARE: 1 };
  if (type === GRIDLESS) return "gridless";
  return type === SQUARE ? "square" : "hex";
}

/**
 * A token as a body in cells: its stored pixel corner over the grid's cell size and
 * its width and height in grid units. Null where any figure is not a finite
 * number or the grid has no cell size.
 * @param {Pick<Token, "x" | "y" | "width" | "height">} token
 * @param {{size?: number, sizeX?: number, sizeY?: number}} grid the scene's grid
 * @returns {Body | null}
 */
export function bodyOf(token, grid) {
  const sizeX = grid.sizeX ?? grid.size ?? 0;
  const sizeY = grid.sizeY ?? grid.size ?? 0;
  if (sizeX <= 0 || sizeY <= 0) return null;
  const { x, y } = settled(token);
  const body = { x: x / sizeX, y: y / sizeY, w: token.width, h: token.height };
  return Object.values(body).every(Number.isFinite) ? body : null;
}

/**
 * The condition ids an actor holds, implied ones included.
 * @param {object} actor
 * @returns {Iterable<string>}
 */
const heldBy = (actor) => conditionSet(/** @type {{statuses?: Iterable<string>}} */ (actor).statuses);

/**
 * Whether one body engages an enemy: next to it, with it in the bearer's own
 * front arc, and neither hidden nor the bearer helpless. False on a grid whose
 * arcs are not read, and for sides the map does not say.
 * @param {Token} bearer
 * @param {Token} subject
 * @param {(actor: object) => Iterable<string>} [conditionsOf]  the condition ids an actor holds, implied ones included
 * @returns {boolean}
 */
export function engages(bearer, subject, conditionsOf = heldBy) {
  const grid = subject.parent?.grid;
  const kind = grid && gridKindOf(grid.type);
  if (!grid || !kind || kind === "hex" || areEnemies(bearer, subject) !== true) return false;
  const mine = bodyOf(bearer, grid);
  const theirs = bodyOf(subject, grid);
  return isAdjacent({ attacker: mine, target: theirs })
    && attackSide({ attacker: theirs, target: mine, rotation: settled(bearer).rotation, grid: kind }) === "front"
    && engagementHolds({ token: bearer, actor: bearer.actor ?? {} }, { token: subject, actor: subject.actor ?? {} }, { conditionsOf });
}

/**
 * The bodies standing on a scene that the viewing user may know of: no place
 * or party marker, no token without an actor, nobody down, and a hidden token on a Judge's seat alone.
 * @param {Scene.Implementation} scene
 * @returns {Token[]}
 */
export const standingOn = (scene) =>
  /** @type {Token[]} */ (/** @type {unknown} */ ([...scene.tokens])).filter((token) => token.actor && (game.user.isGM || !token.hidden) && !isMarkerActor(token.actor) && !bodyDown(/** @type {Parameters<typeof bodyDown>[0]} */ (token)));

/**
 * The name of a token as core shows it to a viewer, or null where core shows
 * none: a secret token has no name, `NONE` shows none, and the two owner modes
 * show it to an owner alone. Every other mode names the token. `modes` is
 * `CONST.TOKEN_DISPLAY_MODES`.
 *
 * @param {{name: string, displayName: number, isOwner: boolean, isSecret?: boolean}} token
 * @param {{NONE: number, OWNER_HOVER: number, OWNER: number}} modes
 * @returns {string|null}
 */
export function shownTokenName({ name, displayName, isOwner, isSecret = false }, modes) {
  if (isSecret || displayName === modes.NONE) return null;
  if (displayName === modes.OWNER || displayName === modes.OWNER_HOVER) return isOwner ? name : null;
  return name;
}

/**
 * The name of a token as the viewer may see it, or null.
 * @param {Token} token
 * @returns {string | null}
 */
export const nameSeen = (token) =>
  shownTokenName({ name: token.name, displayName: token.displayName, isOwner: token.isOwner, isSecret: token.isSecret }, CONST.TOKEN_DISPLAY_MODES);
