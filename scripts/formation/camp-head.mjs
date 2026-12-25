/**
 * The night's answers, one head at a time (`travel.camp.heads`).
 *
 * An answer is a head's own when the throw or the body that reads it belongs
 * to one character: the hours in the open, the fire, wet, armour, going
 * without sleep, willingness to steal while foraging, and who tends its wounds. What one throw or
 * the hex reads (water at hand, traps managed) stays on `travel.camp` and the
 * day. A head is keyed by `member.actorId`, the id of the row `mouthsOf`
 * draws, so a stack is one head and its summons read one answer.
 *
 * Pure: no document is read. A stored map is normalised by `headsOf`; one
 * head's answers are read with `headOf`, which hands every consumer the same
 * seven fields whether or not the head was ever written.
 */

/** The most hours a day holds, the ceiling of a head's hours in the open. */
export const HEAD_HOURS_MAX = 24;

/** The yes-or-no answers of a head. */
export const HEAD_FLAGS = Object.freeze(["fire", "wet", "armour", "steal", "noSleep"]);

/** The longest `healer` answer: an actor id, or the word that refuses care. */
const HEALER_MAX = 32;

/**
 * A `healer` answer as stored, or null for what is none.
 * @param {unknown} raw
 * @returns {string|null}
 */
const healerOf = (raw) => (typeof raw === "string" && raw.length <= HEALER_MAX ? raw : null);

/** One head with nothing declared. */
const blank = () => ({ hours: 0, fire: false, wet: false, armour: false, steal: false, noSleep: false, healer: "" });

/** A head's hours in the open: a whole number from zero to the day's length. */
const hoursOf = (value) => Math.min(HEAD_HOURS_MAX, Math.max(0, Math.floor(Number(value) || 0)));

/**
 * One head's answers as the seven fields, whatever was stored. `healer` is a
 * member's `actorId`, `NO_HEALER` (`healers.mjs`), or "" for whom the day gives.
 * @param {object|null|undefined} raw
 */
export function headOf(raw) {
  const head = blank();
  if (!raw || typeof raw !== "object") return head;
  head.hours = hoursOf(raw.hours);
  for (const key of HEAD_FLAGS) head[key] = Boolean(raw[key]);
  head.healer = healerOf(raw.healer) ?? "";
  return head;
}

/**
 * A stored map of heads, each normalised. A key whose value is not an object
 * is dropped.
 * @param {object|null|undefined} raw
 * @returns {Record<string, object>}
 */
export function headsOf(raw) {
  const heads = {};
  if (!raw || typeof raw !== "object") return heads;
  for (const [id, head] of Object.entries(raw)) {
    if (head && typeof head === "object") heads[id] = headOf(head);
  }
  return heads;
}

/**
 * The part of a patch that names a head's own answers: the fields it knows,
 * each of the right kind, and nothing else. Null where the patch holds none, so
 * a press carrying only a sender's own keys changes nothing.
 * @param {object|null|undefined} patch
 * @returns {object|null}
 */
export function headPatchOf(patch) {
  if (!patch || typeof patch !== "object") return null;
  const out = {};
  if (typeof patch.hours === "number" && Number.isFinite(patch.hours)) out.hours = hoursOf(patch.hours);
  for (const key of HEAD_FLAGS) if (typeof patch[key] === "boolean") out[key] = patch[key];
  const healer = healerOf(patch.healer);
  if (healer !== null) out.healer = healer;
  return Object.keys(out).length ? out : null;
}

/**
 * The map after a patch is laid over the named heads, with every head that is
 * not in `keep` dropped. The caller's map is never touched.
 * @param {object} heads  a `headsOf` result
 * @param {string[]} ids  the heads the patch is for
 * @param {object} patch  a `headPatchOf` result
 * @param {Iterable<string>} keep  the ids still in the party
 */
export function withHeadPatch(heads, ids, patch, keep) {
  const alive = new Set(keep);
  const next = {};
  for (const [id, head] of Object.entries(heads ?? {})) if (alive.has(id)) next[id] = head;
  for (const id of ids) if (alive.has(id)) next[id] = headOf({ ...(next[id] ?? blank()), ...patch });
  return next;
}

/** The map with every head's going without sleep put away, as End day does. */
export function withNoSleepCleared(heads) {
  const next = {};
  for (const [id, head] of Object.entries(heads ?? {})) next[id] = { ...headOf(head), noSleep: false };
  return next;
}
