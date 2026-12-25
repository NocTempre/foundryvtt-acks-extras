// @ts-check
/** The way each token went in its own turn, for whatever reads it as the turn ends. */

/** @typedef {TokenDocument.Implementation["movementHistory"]} Path */

/**
 * The way each token went in its own turn, kept from its moves because Foundry's
 * own history can be cleared by the time the turn's end is told.
 * @type {WeakMap<object, {turn: string, path: Path}>}
 */
const trodden = new WeakMap();

/** @type {(combat: {id: unknown}, round: unknown) => string} */
const turnKey = (combat, round) => `${String(combat.id)}.${String(round)}`;

/**
 * Keep a move made in the mover's own turn; one undone leaves Foundry's history to answer.
 * @param {TokenDocument.Implementation} token
 * @param {Pick<TokenDocument.MovementOperation, "origin" | "passed" | "history" | "recorded" | "method">} movement
 */
function keepPath(token, { origin, passed, history, recorded, method }) {
  const { combatant } = token;
  const fight = /** @type {Combat.Implementation | null | undefined} */ (combatant?.parent);
  if (method === "undo") trodden.delete(token);
  if (method === "undo" || !recorded || !fight?.started || fight.combatant?.id !== combatant?.id) return;
  const earlier = history.recorded.waypoints;
  const before = earlier.length > 0 ? earlier : [origin];
  const live = token.movementHistory;
  trodden.set(token, { turn: turnKey(fight, fight.round), path: live.length > 0 ? [...live] : /** @type {Path} */ ([...before, ...passed.waypoints]) });
}

/**
 * A copy of the waypoints a combatant's token has moved by this turn.
 * @param {{combat: unknown, combatantId: unknown, round: unknown}} turn
 * @returns {Path}
 */
export function pathOf({ combat, combatantId, round }) {
  const fight = /** @type {Combat.Implementation} */ (combat);
  const token = fight.combatants.get(String(combatantId))?.token;
  if (!token) return [];
  const kept = trodden.get(token);
  return [...(token.movementHistory.length === 0 && kept?.turn === turnKey(fight, round) ? kept.path : token.movementHistory)];
}

/** Keep each token's way as it moves. */
export const registerTurnPaths = () => {
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ ("moveToken")), /** @type {(...args: never[]) => void} */ (keepPath));
};
