// @ts-check
/* global Hooks */
/**
 * What a combatant's own move in its own turn marks it with. A move past its
 * combat speed is Running (RR p. 293). One that leaves every enemy that engaged
 * it where it began is Withdrawing within the imported share of the combat speed,
 * and Retreating past it (RR pp. 293-294); with no share imported only a move past the
 * combat speed is told, as Retreating. Each mark is made once, by the seat that
 * moved the token, so one taken off by hand stays off, and `conditions.mjs`
 * lifts it at the combatant's next initiative. No move is stopped.
 */
import { LANG_PREFIX, MODULE_ID, STATUS_RUNNING } from "./constants.mjs";
import { fightOf } from "./actor-read.mjs";
import { speedsOf } from "./capacity.mjs";
import { feetPerUnit } from "./distance-units.mjs";
import { engages, standingOn } from "./engagement.mjs";
import { notifyGuidance } from "./notify.mjs";
import { ensure, optTable } from "./tables.mjs";
import { makeLoc, numOrNull } from "./util.mjs";

const LEFT_PREFIX = `${LANG_PREFIX}.leftEngagement`;
const loc = makeLoc(LEFT_PREFIX);

/** The rules table of the share of its combat speed a combatant withdraws at. */
const WITHDRAW_TABLE = Object.freeze({ doc: "equipment", table: "withdrawal" });

const RETREATING = "retreating";
const WITHDRAWING = "withdrawing";

/** The states that already say how the combatant is moving. */
const OTHER_MOVES = Object.freeze(["charging", "countercharging", RETREATING, STATUS_RUNNING]);

/** The movement actions that are not a run: a token placed elsewhere, or not on its feet. */
const NOT_A_RUN = new Set(["displace", "blink", "fly", "swim", "burrow", "climb", "crawl", "jump"]);

/**
 * Whether a move takes the feet covered this turn past the combat speed.
 * @param {{before: number, moved: number, combat: number | null}} move  in feet
 * @returns {boolean}
 */
const startsRun = ({ before, moved, combat }) => combat !== null && before <= combat && before + moved > combat;

/** @typedef {Pick<TokenDocument.MovementOperation, "origin" | "passed" | "history" | "recorded" | "method">} Movement */

/**
 * Whether a move took the token away from every enemy that engaged it where the move began, and one did.
 * @param {TokenDocument.Implementation} token
 * @param {Movement["origin"]} origin
 * @returns {boolean}
 */
function leftEngagement(token, origin) {
  if (!token.parent) return false;
  const { id, parent, actor, disposition } = token;
  const before = /** @type {TokenDocument.Implementation} */ (/** @type {unknown} */ ({ id, parent, actor, disposition, x: origin.x, y: origin.y, width: origin.width, height: origin.height }));
  const held = standingOn(token.parent).filter((enemy) => enemy.id !== id && engages(enemy, before));
  return held.length > 0 && held.every((enemy) => !engages(enemy, token));
}

/**
 * Mark a combatant that left an engagement, or that moved on past what a withdrawal allows.
 * @param {Actor.Implementation} actor
 * @param {{total: number, combat: number | null}} move  the turn's movement and the combat speed in feet
 */
async function markLeaving(actor, { total, combat }) {
  await ensure(WITHDRAW_TABLE.doc, [WITHDRAW_TABLE.table]);
  const share = numOrNull(/** @type {{share?: unknown} | null} */ (optTable(WITHDRAW_TABLE.doc, WITHDRAW_TABLE.table) ?? null)?.share);
  const most = combat === null || share === null ? null : combat * share;
  const isRetreat = combat !== null && total > (most ?? combat);
  if (!isRetreat && most === null) return;
  const mark = isRetreat ? RETREATING : WITHDRAWING;
  if (actor.statuses.has(mark)) return;
  if (actor.statuses.has(WITHDRAWING)) await actor.toggleStatusEffect(WITHDRAWING, { active: false });
  await actor.toggleStatusEffect(mark, { active: true });
  notifyGuidance("info", loc(mark, { name: actor.name, moved: Math.round(total), most: Math.round(most ?? combat ?? 0) }));
}

/**
 * @param {TokenDocument.Implementation} token
 * @param {Movement} movement
 * @param {unknown} _operation
 * @param {User.Implementation} user
 */
function onMoveToken(token, movement, _operation, user) {
  const { actor } = token;
  if (!user.isSelf || !actor || !movement.recorded || movement.method === "undo") return;
  const { combat: fight, combatant } = fightOf(token) ?? {};
  if (typeof combatant?.initiative !== "number" || fight?.current.combatantId !== combatant.id) return;
  if (OTHER_MOVES.some((id) => actor.statuses.has(id)) || movement.passed.waypoints.some(({ action }) => NOT_A_RUN.has(action))) return;
  const feet = feetPerUnit(token.parent?.grid.units);
  const { combat } = speedsOf(actor);
  const before = movement.history.distance * feet;
  const moved = movement.passed.distance * feet;
  const isLeaving = actor.statuses.has(WITHDRAWING) || leftEngagement(token, movement.origin);
  if (!isLeaving && !startsRun({ before, moved, combat })) return;
  (isLeaving ? markLeaving(actor, { total: before + moved, combat }) : actor.toggleStatusEffect(STATUS_RUNNING, { active: true })).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | ${actor.name} could not be marked by its move`, error);
  });
}

/** Listen for the moves that make a run, a withdrawal or a retreat. */
export function installRunMark() {
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ ("moveToken")), /** @type {(...args: never[]) => void} */ (onMoveToken));
}
