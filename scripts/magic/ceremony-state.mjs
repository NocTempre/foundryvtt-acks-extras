/**
 * What a ceremonial invocation leaves behind, and the implements it wears
 * down: pure functions over plain data, plus thin flag helpers that take the
 * document.
 *
 * Two records, both under `flags["acks-extras"].ceremony`.
 *
 * - The ACTOR's `{stigma: [{castId, at, cause}], corruption: {points, wounds,
 *   log: [{castId, at, points, wounds}]}}`. Stigma belongs to the invoker and not to a tradition: the ledger
 *   is the entry count, and a `castId` already in it is a replay that writes
 *   nothing. Corruption is a running total with the wounds it has made due.
 * - An ITEM's `{implementLevel, damage, log: [{castId, marks}]}`: the
 *   effective level of an implement set is its level less its damage, and the
 *   log holds the marks each cast keyed by a `castId` left, so a replay writes
 *   nothing and a revert takes back exactly that cast's marks.
 *
 * Every figure a book prints (how many marks a failure or a botch leaves, how
 * many points an invocation adds) arrives as an argument. A mutator handed no
 * usable count writes nothing and answers `{written: false, reason:
 * "noFigure"}`; no count is ever assumed here. What ships is procedure: the
 * ledger, the idempotence, and the Wisdom-score multiples that make wounds
 * due.
 *
 * Mutators are pure: they return `{state, written, reason?}` and never alter
 * the state they are given. The `record*` and `mark*` helpers apply one to a
 * document and call `setFlag` only when `written` is true.
 */
import { MODULE_ID } from "./constants.mjs";

/** Flag key under `flags["acks-extras"]` holding the ceremony record, on an actor and on an item. */
export const FLAG_CEREMONY = "ceremony";

/** A count of marks or points a book prints: a positive integer, else null. */
const markCount = (n) => (Number.isInteger(n) && n > 0 ? n : null);

/** A corruption point total a book prints: a positive finite number, else null. */
const pointCount = (n) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);

const NO_FIGURE = Object.freeze({ written: false, reason: "noFigure" });

/** The flag value on a document, from `getFlag` where it has one, else from its plain `flags`. */
function flagOf(doc) {
  const viaGetter = typeof doc?.getFlag === "function" ? doc.getFlag(MODULE_ID, FLAG_CEREMONY) : undefined;
  return viaGetter ?? doc?.flags?.[MODULE_ID]?.[FLAG_CEREMONY] ?? null;
}

/** An actor's ceremony state in full shape, whatever the flag holds. The result shares nothing with the flag. */
export function actorState(raw) {
  const s = raw ?? {};
  const c = s.corruption ?? {};
  return {
    stigma: Array.isArray(s.stigma) ? s.stigma.map((e) => ({ ...e })) : [],
    corruption: {
      points: Number.isFinite(c.points) ? c.points : 0,
      wounds: Number.isFinite(c.wounds) ? c.wounds : 0,
      log: Array.isArray(c.log) ? c.log.map((e) => ({ ...e })) : [],
    },
  };
}

/** An implement's state in full shape: `implementLevel` is null until one is set, `damage` is never negative, `log` holds each cast's marks. */
export function itemState(raw) {
  const s = raw ?? {};
  return {
    implementLevel: Number.isFinite(s.implementLevel) ? s.implementLevel : null,
    damage: Number.isFinite(s.damage) && s.damage > 0 ? s.damage : 0,
    log: Array.isArray(s.log) ? s.log.map((e) => ({ ...e })) : [],
  };
}

/** The stigma marks an invoker carries: the ledger's entry count. */
export function stigmaCount(state) {
  return actorState(state).stigma.length;
}

/**
 * Add `marks` stigma entries for one cast. Idempotent by `castId`: when the
 * ledger already holds the id nothing changes and the answer is `{written:
 * false, reason: "replay"}`. A `marks` that is not a positive integer, or a
 * blank `castId`, writes nothing (`"noFigure"`).
 */
export function addStigma(state, { castId, at, cause, marks } = {}) {
  const s = actorState(state);
  if (!castId || markCount(marks) === null) return { state: s, ...NO_FIGURE };
  if (s.stigma.some((e) => e.castId === castId)) return { state: s, written: false, reason: "replay" };
  for (let i = 0; i < marks; i++) s.stigma.push({ castId, at: at ?? null, cause: cause ?? null });
  return { state: s, written: true };
}

/** Empty the stigma ledger; corruption is not touched. An already empty ledger writes nothing (`"empty"`). */
export function purify(state) {
  const s = actorState(state);
  if (!s.stigma.length) return { state: s, written: false, reason: "empty" };
  s.stigma = [];
  return { state: s, written: true };
}

/**
 * Add corruption `points` for one cast and work out the wounds now due: one
 * for each multiple of `wisdomScore` the total has reached, never past `cap`
 * (null or absent: no ceiling). The wounds recorded never fall, so a later
 * call with a lower score cannot take one back. Idempotent by `castId` through
 * the log (`"replay"`); points that are not a positive number write nothing
 * (`"noFigure"`). A blank `wisdomScore` still records the points and makes no
 * wound due. The answer carries `woundsDue`, the wounds this call added, and
 * the cast's log entry keeps them as `wounds`, so a revert can take them back.
 */
export function addCorruption(state, { castId, at, points, wisdomScore, cap } = {}) {
  const s = actorState(state);
  const add = pointCount(points);
  if (!castId || add === null) return { state: s, woundsDue: 0, ...NO_FIGURE };
  if (s.corruption.log.some((e) => e.castId === castId)) return { state: s, woundsDue: 0, written: false, reason: "replay" };
  s.corruption.points += add;
  s.corruption.log.push({ castId, at: at ?? null, points: add, wounds: 0 });
  let multiples = 0;
  if (typeof wisdomScore === "number" && Number.isFinite(wisdomScore) && wisdomScore > 0) {
    multiples = Math.floor(s.corruption.points / wisdomScore);
  }
  const ceiling = typeof cap === "number" && Number.isFinite(cap) ? Math.max(0, cap) : Infinity;
  const due = Math.max(s.corruption.wounds, Math.min(multiples, ceiling));
  const woundsDue = due - s.corruption.wounds;
  s.corruption.wounds = due;
  s.corruption.log[s.corruption.log.length - 1].wounds = woundsDue;
  return { state: s, woundsDue, written: true };
}

/** An implement's effective level: its level less its damage, never below 0. An item with no level is 0. */
export function effectiveLevel(item) {
  const s = itemState(flagOf(item));
  if (s.implementLevel === null) return 0;
  return Math.max(0, s.implementLevel - s.damage);
}

/**
 * The implement sets an invoker may pick for a throw needing `needed`: the
 * items that carry an implement level and whose effective level is at least
 * `needed`, lowest effective level first (given order on a tie). The invoker
 * chooses among them; the throw never picks one. Empty when none is high
 * enough or `needed` is not a number.
 */
export function usableSets(items, needed) {
  if (typeof needed !== "number" || !Number.isFinite(needed)) return [];
  return [...(items ?? [])]
    .filter((item) => itemState(flagOf(item)).implementLevel !== null && effectiveLevel(item) >= needed)
    .sort((a, b) => effectiveLevel(a) - effectiveLevel(b));
}

/**
 * Add `marks` damage to an implement's state. A `marks` that is not a positive
 * integer writes nothing (`"noFigure"`). With a `castId` the marks are logged
 * under it, and an id the log already holds is a replay that writes nothing
 * (`"replay"`); with none the damage is added and nothing is logged, so no
 * revert by cast can take it back.
 */
export function markDamage(state, { marks, castId } = {}) {
  const s = itemState(state);
  if (markCount(marks) === null) return { state: s, ...NO_FIGURE };
  if (castId && s.log.some((e) => e.castId === castId)) return { state: s, written: false, reason: "replay" };
  s.damage += marks;
  if (castId) s.log.push({ castId, marks });
  return { state: s, written: true };
}

/** Clear an implement's damage and the log of the casts that made it. An undamaged implement writes nothing (`"empty"`). */
export function resetDamage(state) {
  const s = itemState(state);
  if (s.damage === 0) return { state: s, written: false, reason: "empty" };
  s.damage = 0;
  s.log = [];
  return { state: s, written: true };
}

/**
 * Take back one cast's mark on the actor: its stigma entries leave the ledger
 * and its corruption entry leaves the log, the points falling by the entry's
 * points and the wounds by the wounds it made due (never below 0). A cast that
 * left neither writes nothing (`"nothing"`). The answer carries `removed`,
 * `{stigma, points, wounds}`, what this call took off.
 */
export function unmarkCast(state, { castId } = {}) {
  const s = actorState(state);
  const removed = { stigma: 0, points: 0, wounds: 0 };
  if (!castId) return { state: s, removed, written: false, reason: "nothing" };
  const kept = s.stigma.filter((e) => e.castId !== castId);
  removed.stigma = s.stigma.length - kept.length;
  s.stigma = kept;
  const entry = s.corruption.log.find((e) => e.castId === castId);
  if (entry) {
    const points = Number.isFinite(entry.points) ? entry.points : 0;
    const wounds = Number.isFinite(entry.wounds) ? entry.wounds : 0;
    const before = s.corruption.wounds;
    s.corruption.points = Math.max(0, s.corruption.points - points);
    s.corruption.wounds = Math.max(0, before - wounds);
    s.corruption.log = s.corruption.log.filter((e) => e !== entry);
    removed.points = points;
    removed.wounds = before - s.corruption.wounds;
  }
  if (removed.stigma === 0 && !entry) return { state: s, removed, written: false, reason: "nothing" };
  return { state: s, removed, written: true };
}

/**
 * Take back one cast's damage on an implement: the damage falls by the marks
 * the log holds for it (never below 0) and the entry leaves the log. A cast
 * the log does not hold writes nothing (`"nothing"`). The answer carries
 * `removed`, the marks taken off.
 */
export function unmarkDamage(state, { castId } = {}) {
  const s = itemState(state);
  const entry = castId ? s.log.find((e) => e.castId === castId) : null;
  if (!entry) return { state: s, removed: 0, written: false, reason: "nothing" };
  const marks = Number.isFinite(entry.marks) ? entry.marks : 0;
  const before = s.damage;
  s.damage = Math.max(0, before - marks);
  s.log = s.log.filter((e) => e !== entry);
  return { state: s, removed: before - s.damage, written: true };
}

/** The id prefix of an entry a seat wrote by hand, so no cast's id is ever one of them. */
const HAND = "hand:";

/**
 * A `hand:` id `taken` does not hold: `hand:<unique>` where the caller gives a
 * `unique` string (a press's random id, so an id is never reused after a purify
 * empties the ledger), else the first `hand:<n>` free counting from `start`.
 */
function freshHandId(taken, start, unique) {
  if (typeof unique === "string" && unique && !taken.has(`${HAND}${unique}`)) return `${HAND}${unique}`;
  let n = start;
  while (taken.has(`${HAND}${n}`)) n++;
  return `${HAND}${n}`;
}

/**
 * One by-hand step on the stigma ledger. `by: 1` adds one entry under a fresh
 * `hand:` id (so a repeated press is never a replay); `by: -1` takes the newest
 * entry off, whatever cast wrote it, and an empty ledger writes nothing
 * (`"empty"`). Any other `by` writes nothing (`"noFigure"`). `unique` is a
 * string that makes the new id unique for the actor's life.
 */
export function stepStigma(state, { by, at, unique } = {}) {
  const s = actorState(state);
  if (by === 1) {
    s.stigma.push({ castId: freshHandId(new Set(s.stigma.map((e) => e.castId)), s.stigma.length + 1, unique), at: at ?? null, cause: "hand" });
    return { state: s, written: true };
  }
  if (by === -1) {
    if (!s.stigma.length) return { state: s, written: false, reason: "empty" };
    s.stigma.pop();
    return { state: s, written: true };
  }
  return { state: s, ...NO_FIGURE };
}

/**
 * One by-hand step on corruption. `by: 1` adds one point through `addCorruption`
 * under a fresh `hand:` id, so the wounds it makes due follow the same rule as a
 * cast's (`wisdomScore`, `cap`); the answer carries its `woundsDue`. `by: -1`
 * takes one point off. Where the newest log entry is a step up, it is taken
 * back whole with the wounds it made due, so a step down undoes a step up; else
 * a `hand:` entry of one point less is logged and the wounds stand, since
 * recorded wounds never fall but by a cast's revert. No points writes nothing
 * (`"empty"`). The answer then carries `removed`, `{points, wounds}`.
 */
export function stepCorruption(state, { by, at, wisdomScore, cap, unique } = {}) {
  const s = actorState(state);
  if (by === 1) {
    const castId = freshHandId(new Set(s.corruption.log.map((e) => e.castId)), s.corruption.log.length + 1, unique);
    return addCorruption(s, { castId, at, points: 1, wisdomScore, cap });
  }
  if (by === -1) {
    if (!(s.corruption.points > 0)) return { state: s, removed: { points: 0, wounds: 0 }, written: false, reason: "empty" };
    const entry = s.corruption.log[s.corruption.log.length - 1];
    if (typeof entry?.castId === "string" && entry.castId.startsWith(HAND) && entry.points > 0) {
      const wounds = Number.isFinite(entry.wounds) ? entry.wounds : 0;
      s.corruption.points = Math.max(0, s.corruption.points - entry.points);
      s.corruption.wounds = Math.max(0, s.corruption.wounds - wounds);
      s.corruption.log.pop();
      return { state: s, removed: { points: entry.points, wounds }, written: true };
    }
    const castId = freshHandId(new Set(s.corruption.log.map((e) => e.castId)), s.corruption.log.length + 1, unique);
    s.corruption.points -= 1;
    s.corruption.log.push({ castId, at: at ?? null, points: -1, wounds: 0 });
    return { state: s, removed: { points: 1, wounds: 0 }, written: true };
  }
  return { state: s, woundsDue: 0, ...NO_FIGURE };
}

/**
 * Put back the stigma entries a purify took off, `entries` being what it removed.
 * The entries join the ledger as it stands now, ahead of any newer one, and an
 * entry the ledger already holds (same `castId`, `at` and `cause`) is not added
 * twice, so a second undo of one purify writes nothing (`"replay"`). No entries
 * writes nothing (`"empty"`).
 */
export function unpurify(state, { entries } = {}) {
  const s = actorState(state);
  const wanted = Array.isArray(entries) ? entries.filter((e) => e && typeof e === "object") : [];
  if (!wanted.length) return { state: s, written: false, reason: "empty" };
  const same = (a, b) => a.castId === b.castId && (a.at ?? null) === (b.at ?? null) && (a.cause ?? null) === (b.cause ?? null);
  const held = [...s.stigma];
  const restore = [];
  for (const entry of wanted) {
    const at = held.findIndex((h) => same(h, entry));
    if (at >= 0) held.splice(at, 1);
    else restore.push({ castId: entry.castId, at: entry.at ?? null, cause: entry.cause ?? null });
  }
  if (!restore.length) return { state: s, written: false, reason: "replay" };
  s.stigma = [...restore, ...s.stigma];
  return { state: s, written: true };
}

/**
 * Set an implement's level. A level that is not a whole number from 1 up writes
 * nothing (`"noFigure"`) and one equal to the stored level writes nothing
 * (`"unchanged"`); the damage and the log are kept.
 */
export function setImplementLevel(state, { level } = {}) {
  const s = itemState(state);
  if (markCount(level) === null) return { state: s, ...NO_FIGURE };
  if (s.implementLevel === level) return { state: s, written: false, reason: "unchanged" };
  s.implementLevel = level;
  return { state: s, written: true };
}

/**
 * Whether a seat may press the ceremony's controls on `doc`: Foundry's own
 * ownership of the document the press writes (`isOwner`, true for a GM), and no
 * role. The stigma and corruption steps, Purify and its Undo write the actor; the
 * level, Reset damage and Make an implement set write the item. Every draw and
 * every press asks here, so a ruling that changes who may act changes this line.
 */
export function mayWriteCeremony(doc) {
  return doc?.isOwner === true;
}

/** The actor's ceremony state, in full shape. */
export function readActorState(actor) {
  return actorState(flagOf(actor));
}

/** The item's ceremony state, in full shape. */
export function readItemState(item) {
  return itemState(flagOf(item));
}

/** Apply a mutator's answer to a document: one `setFlag` when it wrote, none otherwise. Returns the answer. */
async function apply(doc, answer) {
  if (answer.written) await doc.setFlag(MODULE_ID, FLAG_CEREMONY, answer.state);
  return answer;
}

/** `addStigma` on an actor's flag; see there for the arguments and the answer. */
export function recordStigma(actor, args) {
  return apply(actor, addStigma(flagOf(actor), args));
}

/** `purify` on an actor's flag. The answer carries `removed`, the stigma entries it took off, for an undo. */
export function purifyActor(actor) {
  const before = flagOf(actor);
  return apply(actor, { ...purify(before), removed: actorState(before).stigma });
}

/** `addCorruption` on an actor's flag; see there for the arguments and the answer. */
export function recordCorruption(actor, args) {
  return apply(actor, addCorruption(flagOf(actor), args));
}

/** `markDamage` on an item's flag. */
export function markItemDamage(item, args) {
  return apply(item, markDamage(flagOf(item), args));
}

/** `unmarkCast` on an actor's flag; see there for the arguments and the answer. */
export function unrecordCast(actor, args) {
  return apply(actor, unmarkCast(flagOf(actor), args));
}

/** `unmarkDamage` on an item's flag; see there for the arguments and the answer. */
export function unmarkItemDamage(item, args) {
  return apply(item, unmarkDamage(flagOf(item), args));
}

/** `resetDamage` on an item's flag. */
export function resetItemDamage(item) {
  return apply(item, resetDamage(flagOf(item)));
}

/** `stepStigma` on an actor's flag; see there for the arguments and the answer. */
export function stepActorStigma(actor, args) {
  return apply(actor, stepStigma(flagOf(actor), args));
}

/** `stepCorruption` on an actor's flag; see there for the arguments and the answer. */
export function stepActorCorruption(actor, args) {
  return apply(actor, stepCorruption(flagOf(actor), args));
}

/** `unpurify` on an actor's flag; see there for the arguments and the answer. */
export function unpurifyActor(actor, args) {
  return apply(actor, unpurify(flagOf(actor), args));
}

/** `setImplementLevel` on an item's flag; see there for the arguments and the answer. */
export function setItemImplementLevel(item, args) {
  return apply(item, setImplementLevel(flagOf(item), args));
}
