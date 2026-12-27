// @ts-check
/**
 * The pure half of a record that lasts turns: which edges of a turn a change of
 * the tracker crosses, and what one such edge does to a record's `turnLife`
 * flag. The tracker's half (`status-effects.mjs`) reads the flag off each
 * combatant's effects, applies the answer and fires the turn hooks.
 *
 * A `turnLife` flag is `{combatId, combatantId, edge, count, seen}`: it counts
 * `combatantId`'s turns in the fight `combatId`. Each of that combatant's turn
 * starts adds one to `seen`. `edge` is the moment the record ends once `seen`
 * has reached `count`: `start`, at the turn start that reaches it, `end`, at
 * the end of a turn that began after the record was written and so counted, or
 * `round`, at the end of the round that turn was in.
 * Foundry-free.
 */
import { numOrNull } from "./util.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {"start"|"end"|"round"} TurnEdge */

/** @typedef {{combatId: string, combatantId: string, edge: TurnEdge, count: number, seen: number}} TurnLife A well-formed `turnLife` record. */

/** @typedef {{round: number, turn: number, combatantId?: string|null}} TurnPosition A tracker's place. */

/** The moments a record can end at: a turn's two, and the end of its round. */
export const TURN_LIFE_EDGES = Object.freeze(/** @type {TurnEdge[]} */ (["start", "end", "round"]));

/**
 * @param {unknown} value
 * @returns {value is TurnEdge}
 */
const isEdge = (value) => value === "start" || value === "end" || value === "round";

/**
 * A stored `turnLife` flag as a well-formed record, or null when it is not one:
 * a fight and a combatant named, an edge, and a whole count of one or more.
 * `seen` is a whole number of turns begun, none when never written.
 *
 * @param {unknown} [raw]
 * @returns {TurnLife|null}
 */
export function readTurnLife(raw) {
  if (!isRecord(raw)) return null;
  const { combatId, combatantId, edge } = raw;
  if (typeof combatId !== "string" || !combatId || typeof combatantId !== "string" || !combatantId) return null;
  if (!isEdge(edge)) return null;
  const count = Math.floor(numOrNull(raw["count"]) ?? 0);
  if (count < 1) return null;
  const seen = Math.max(0, Math.floor(numOrNull(raw["seen"]) ?? 0));
  return { combatId, combatantId, edge, count, seen };
}

/**
 * What one turn event does to a record: the `seen` it holds afterwards and
 * whether it ends there. The record's own combatant and fight only: another's
 * event, and a flag that is not a record, leave `seen` as it was and lift
 * nothing. A turn that begins adds one to `seen`, and a `start` record is lifted
 * when that reaches `count`, so no write to `seen` accompanies it. An `end`
 * record is lifted when its combatant's turn ends with `seen` at `count` or
 * more: a turn that was already running when the record was written never began
 * after it, so it does not count. A `round` record is lifted by its fight's
 * round ending, whoever acted last, with `seen` at `count` or more. Pure.
 *
 * @param {unknown} life  the stored flag
 * @param {{kind: string, combatId: string, combatantId: string}|null|undefined} event  `kind` is `began`, `ended` or `roundEnded`, which names no combatant
 * @returns {{seen: number, lift: boolean}}
 */
export function turnLifeStep(life, event) {
  const record = readTurnLife(life);
  if (!record) return { seen: Math.max(0, Math.floor(numOrNull(isRecord(life) ? life["seen"] : null) ?? 0)), lift: false };
  if (event?.kind === "roundEnded") return { seen: record.seen, lift: event.combatId === record.combatId && record.edge === "round" && record.seen >= record.count };
  if (event?.combatId !== record.combatId || event.combatantId !== record.combatantId) return { seen: record.seen, lift: false };
  if (event.kind === "began") {
    const seen = record.seen + 1;
    return { seen, lift: record.edge === "start" && seen >= record.count };
  }
  if (event.kind === "ended") return { seen: record.seen, lift: record.edge === "end" && record.seen >= record.count };
  return { seen: record.seen, lift: false };
}

/**
 * The turn edges a change of the tracker crosses: `ended`, the id of the
 * combatant whose turn it left, or null, and `began`, whether the tracker is on
 * a turn that begins. A round advance and a turn moving forward to another
 * combatant cross both. The same combatant's place in the order moving, a
 * combatant ahead of the current turn taking it over, and a move backward are
 * the tracker re-sorting after an initiative roll or the Judge stepping back,
 * and cross neither. A position in a round that opened before its initiative
 * was rolled (`unrolled`, that round's number) never began, so leaving it ends
 * no turn. A step from no current combatant (a round opened with no one on the
 * tracker) to a combatant begins the turn it lands on, whatever that turn's
 * number, and ends none. Pure.
 *
 * @param {TurnPosition|null|undefined} prior
 * @param {TurnPosition|null|undefined} current
 * @param {{unrolled?: number|null}} [state]  the round, if any, that is open and unrolled
 * @returns {{ended: string|null, began: boolean}}
 */
export function turnEdges(prior, current, { unrolled = null } = {}) {
  if (!prior || !current) return { ended: null, began: false };
  const priorRound = numOrNull(prior.round) ?? 0;
  const advancedRound = current.round > priorRound;
  // `0 > null` is false: a step off an empty tracker is forward whatever the number it lands on.
  const fromNone = !prior.combatantId && Boolean(current.combatantId);
  const advancedTurn = current.round === priorRound && (current.turn > prior.turn || fromNone) && current.combatantId !== prior.combatantId;
  if (!advancedRound && !advancedTurn) return { ended: null, began: false };
  const leaves = prior.combatantId && !(unrolled != null && unrolled === priorRound) ? prior.combatantId : null;
  return { ended: leaves, began: true };
}

/**
 * Whether a record carrying a turn mark (a condition written outside a fight)
 * is lifted by a turn event: its subject's own turn beginning, the first in any
 * fight. A mark that is not `{edge: "start"}`, another combatant's turn and an
 * end lift nothing. Pure.
 *
 * @param {unknown} mark  the stored flag
 * @param {{kind: string}|null|undefined} event  `kind` is `began` or `ended`
 * @param {boolean} ownTurn  whether the turn is the record's subject's own
 * @returns {boolean}
 */
export function markLifts(mark, event, ownTurn) {
  return isRecord(mark) && mark["edge"] === "start" && event?.kind === "began" && ownTurn;
}
