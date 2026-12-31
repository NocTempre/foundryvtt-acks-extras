// @ts-check
/**
 * Registers the handlers a cast's writes are relayed to, and what the Judge's client writes
 * of a card for another seat.
 */
import { holdOnce } from "../lib/hold-once.mjs";
import { takesTargets } from "./cast-kinds.mjs";
import {
  CAST_APPLY_HANDLER,
  CAST_UNDO_HANDLER,
  CAST_WRITE_HANDLER,
  checkRevertRequest,
  checkTargetsRequest,
  checkThrowRequest,
  entryId,
  inFlight,
  magicCastRelay,
  magicCastUndo,
  storedInstances,
  worldFor,
  WRITE_OPS,
} from "./cast-apply.mjs";

/**
 * One instance as a throw leaves it, only the fields a throw writes: the sender's word is never carried further than that.
 * @param {*} i
 */
function instanceOfThrow(i) {
  if (i?.state === "throw") return { state: "throw" };
  const figures = { total: Number(i?.throw?.total), target: Number(i?.throw?.target), hit: i?.throw?.hit === true, critical: i?.throw?.critical === true };
  if (i?.state === "missed") return { state: "missed", throw: figures };
  return { state: "pending", rolled: Number(i?.rolled), critical: i?.critical === true, throw: figures };
}

/**
 * The damage figures a throw adds to the card's row: the three it writes, of the type it writes them as.
 * @param {*} row
 */
function rowOfThrow(row) {
  const out = {};
  if (typeof row?.formula === "string") out.formula = row.formula;
  if (Number.isFinite(row?.total)) out.total = row.total;
  if (typeof row?.detail === "string") out.detail = row.detail;
  return out;
}

/**
 * The write relay's Throw, on the GM's client: check, then write what the
 * throw left. The caster, the row and the gate come from the documents, and the
 * sender's word is only the throw's instances and the damage roll it made. An
 * existing target keeps every instance already resolved as the card holds it.
 * @param {*} payload
 * @param {*} message
 */
async function writeThrow(payload, message) {
  const world = await worldFor(payload, message);
  const doc = !payload.targetKey && typeof payload.tokenUuid === "string" ? await fromUuid(payload.tokenUuid) : null;
  /** @type {*} */
  const token = doc?.documentName === "Token" ? doc : null;
  /** @type {*} */
  const verdict = checkThrowRequest(payload, { ...world, token: /** @type {*} */ (token), newGateOf: token?.actor ? (row) => world.inputs.gate(token.actor, row) : null });
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  const stored = payload.targetKey ? storedInstances(world.card.entries?.[entryId(payload.targetKey, payload.rowKey)]) : [];
  const instances = payload.instances.map((/** @type {*} */ i, /** @type {*} */ n) => (stored[n] && stored[n].state !== "throw" ? stored[n] : instanceOfThrow(i)));
  const { writeThrown } = await import("./cast-targets.mjs");
  const wrote = await writeThrown(message, { targetKey: payload.targetKey || null, rowKey: payload.rowKey, token: /** @type {*} */ (token), instances, row: rowOfThrow(payload.row) });
  return { ok: true, targetKey: wrote.targetKey };
}

/**
 * The write relay's "Apply to my targets", on the GM's client: check, then build the card's targets from the presser's tokens and apply what is pending.
 * @param {*} payload
 * @param {*} message
 */
async function writeTargets(payload, message) {
  const world = await worldFor(payload, message);
  const uuids = Array.isArray(payload.tokenUuids) ? payload.tokenUuids : [];
  const tokens = await Promise.all(uuids.map(async (/** @type {unknown} */ uuid) => {
    const doc = typeof uuid === "string" ? await fromUuid(uuid) : null;
    return doc?.documentName === "Token" ? doc : null;
  }));
  // The count the press judged (`pressApplyTargets`): the same figure and the same rows. A Judge's request is warned on its own seat, never refused here.
  const byJudge = game.users.get(payload.requestUserId)?.isGM === true;
  const targetCap = byJudge || !takesTargets(world.rows) ? null : world.inputs.itemCap;
  /** @type {*} */
  const verdict = checkTargetsRequest(payload, { ...world, tokens, targetCap });
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  const { applyTargetsFrom } = await import("./cast-targets.mjs");
  return applyTargetsFrom(message, tokens);
}

/**
 * The write relay's Revert stamp, on the GM's client: check, then mark the card reverted.
 * @param {*} payload
 * @param {*} message
 */
async function writeRevert(payload, message) {
  const world = await worldFor(payload, message);
  /** @type {*} */
  const verdict = checkRevertRequest(payload, world);
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  const { markReverted } = await import("./cast-card.mjs");
  await markReverted(message);
  return { ok: true };
}

/** @type {*} */
const WRITERS = { [WRITE_OPS.throw]: writeThrow, [WRITE_OPS.targets]: writeTargets, [WRITE_OPS.revert]: writeRevert };

/**
 * The write relay's handler, on the GM's client: the card writes a seat that
 * owns the caster but cannot edit the card asks for (`WRITE_OPS`). The op's
 * claim is taken before anything is read, so a second request for the same
 * entry, or the same card, passes while the first is under way. Answers `{ok}`
 * or `{ok: false, reason}`; a throw's answer carries the entry's `targetKey`.
 * @param {object} payload  `{requestUserId, op, messageId, ...the op's fields}`
 */
export async function magicCastWrite(payload = {}) {
  const writer = Object.hasOwn(WRITERS, /** @type {*} */ (payload).op) ? WRITERS[/** @type {*} */ (payload).op] : null;
  if (!writer) return { ok: false, reason: "badOp" };
  const key = /** @type {*} */ (payload).op === WRITE_OPS.throw ? `throw:${/** @type {*} */ (payload).messageId}:${/** @type {*} */ (payload).targetKey ? entryId(/** @type {*} */ (payload).targetKey, /** @type {*} */ (payload).rowKey) : /** @type {*} */ (payload).rowKey}` : `${/** @type {*} */ (payload).op}:${/** @type {*} */ (payload).messageId}`;
  return holdOnce(inFlight, key, { ok: false, reason: "inFlight" }, () => writer(payload, game.messages.get(/** @type {*} */ (payload).messageId)));
}

let registered = false;

/** Register the relay's handlers on lib's socket transport. Once, at `init`. */
export async function registerCastRelay() {
  if (registered) return;
  registered = true;
  const { registerHandler } = await import("../lib/sockets.mjs");
  registerHandler(CAST_APPLY_HANDLER, magicCastRelay);
  registerHandler(CAST_UNDO_HANDLER, magicCastUndo);
  registerHandler(CAST_WRITE_HANDLER, magicCastWrite);
}
