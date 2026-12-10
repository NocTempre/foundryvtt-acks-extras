/**
 * The old-age schedule of one character (RR p. 19), as plain data and
 * Foundry-free: what is kept in `flags["acks-extras"].oldAge`, how a change of
 * age moves it, and what it says is next. `old-age.mjs` is the Foundry half
 * that rolls the windows, posts the cards and writes the flag.
 *
 * The state is `{seen, stamps, saves, dead}`:
 * - `seen` is the watermark, the last age the schedule looked at. A raise is
 *   the years between it and the age now, so a year is never counted twice and
 *   a character first seen with an age owes nothing for the years behind it;
 * - `stamps` is the CON stamped on entering the Old and the Ancient category,
 *   the figure each category's save is dated by (`lib/aging.mjs`);
 * - `saves` holds one entry per owed save, by `<key>-<age>`: `{key, age,
 *   months, rolledAt, dueAt, state, activationId, dueSet}`, `state` `owed`
 *   (scheduled), `posted` (its card is in chat) or `pressed` (its Save was
 *   rolled); `dueSet` is the Judge's own date for the save, `{at, was}`, which
 *   replaces `dueAt` (`dueOf`) until the save resolves and is then dropped;
 * - `dead` is the Judge's mark, `{at, key, age}`, after which nothing is owed.
 *
 * Every year, band and CON here is the Judge's import passed in; nothing
 * printed is stated.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { oldAgeSavesOwed, oldAgeThresholds } from "../lib/aging.mjs";

/** The flag under `flags["acks-extras"]` that holds a character's old-age schedule. */
export const OLD_AGE_FLAG = "oldAge";

/** The states of a scheduled save. */
export const SAVE_STATE = Object.freeze({ owed: "owed", posted: "posted", pressed: "pressed" });

/** The world time a save falls due: the Judge's own date where one is set (`dueSet`), else the one derived from its window (`dueAt`); null where it has neither. */
export function dueOf(save) {
  return finite(save?.dueSet?.at) ?? finite(save?.dueAt);
}

/** The categories whose first year plus a stamped CON dates a save. */
const STAMPED = Object.freeze(["old", "ancient"]);

/** The id of the save a key and an age name. */
export const saveId = (key, age) => `${key}-${age}`;

/**
 * The update paths that move a character's watermark to `age` in the same
 * write that sets the age, so that age owes no old-age save: chargen's roll
 * writes them with its age, and a client with no Judge seated to settle the
 * age is still told it was a roll.
 * @param {number} age
 * @returns {Record<string, number>}
 */
export const watermarkUpdate = (age) => ({ [`flags.${MODULE_ID}.${OLD_AGE_FLAG}.seen`]: Math.floor(Number(age)) });

const finite = (n) => (n === null || n === undefined || n === "" ? null : Number.isFinite(Number(n)) ? Number(n) : null);

/** A category's first year in a race's row, null where the race has none. */
const firstYear = (row, key) => (Array.isArray(row?.[key]) ? finite(row[key][0]) : null);

/**
 * A stored schedule read as a whole state: every field present, a malformed
 * one dropped.
 * @param {object|null|undefined} raw the flag's value
 * @returns {{seen: number|null, stamps: Record<string, number>, saves: Record<string, object>, dead: object|null}}
 */
export function readState(raw) {
  const stamps = {};
  for (const key of STAMPED) {
    const n = finite(raw?.stamps?.[key]);
    if (n !== null) stamps[key] = n;
  }
  const saves = {};
  for (const [id, entry] of Object.entries(raw?.saves ?? {})) {
    if (entry && typeof entry === "object" && Object.values(SAVE_STATE).includes(entry.state) && finite(entry.age) !== null) saves[id] = { ...entry };
  }
  const dead = raw?.dead && typeof raw.dead === "object" ? { ...raw.dead } : null;
  return { seen: finite(raw?.seen), stamps, saves, dead };
}

/**
 * Move a schedule to an age. The age is compared with the watermark: with none
 * the age only sets it, a raise owes what `oldAgeSavesOwed` says for the years
 * between, and a lowered age moves the watermark down. Whatever the age, a
 * category's stamp is taken for each category the age has reached and none is
 * held for (`conFor`), a stamp of a category the age is below is dropped, and a
 * scheduled save whose card is not yet posted and which lies above the age is
 * dropped. A save already held is never made again.
 * @param {object} p
 * @param {Record<string, [number, number]|null>} p.row the race's `characterAging` row
 * @param {object} p.state the schedule as `readState` gives it
 * @param {number} p.age the character's age now
 * @param {(key: "old"|"ancient") => number|null} p.conFor the CON on entering a category, read where it is needed
 * @returns {{state: object, fresh: {id: string, key: "old"|"ancient"|"last", age: number}[]}} `fresh` the saves newly owed, in order of age
 */
export function planOldAge({ row, state, age, conFor }) {
  const next = { seen: state.seen, stamps: { ...state.stamps }, saves: { ...state.saves }, dead: state.dead };
  const now = Math.floor(Number(age));
  if (!row || !(now > 0)) return { state: next, fresh: [] };
  for (const [id, save] of Object.entries(next.saves)) {
    if (save.state === SAVE_STATE.owed && save.age > now) delete next.saves[id];
  }
  for (const key of STAMPED) {
    const first = firstYear(row, key);
    if (first === null || first > now) {
      delete next.stamps[key];
    } else if (!Number.isFinite(next.stamps[key])) {
      const con = finite(conFor(key));
      if (con !== null) next.stamps[key] = con;
    }
  }
  let fresh = [];
  if (next.seen !== null && now > next.seen) {
    fresh = oldAgeSavesOwed(row, next.stamps, next.seen, now)
      .map((save) => ({ ...save, id: saveId(save.key, save.age) }))
      .filter((save) => !next.saves[save.id]);
  }
  next.seen = now;
  return { state: next, fresh };
}

/**
 * The saves whose card is due: scheduled, dated, with their date reached and
 * no card posted, in order of age.
 * @param {object} state the schedule
 * @param {number} now the world clock
 * @returns {object[]} the entries, each with its `id`
 */
export function dueSaves(state, now) {
  return Object.entries(state.saves)
    .filter(([, s]) => s.state === SAVE_STATE.owed && !s.activationId && dueOf(s) !== null && dueOf(s) <= now)
    .map(([id, s]) => ({ ...s, id }))
    .sort((a, b) => a.age - b.age);
}

/**
 * The save a Judge may set the date of: the earliest scheduled save whose card
 * is not posted, or null.
 * @param {object} state the schedule
 * @returns {(object & {id: string})|null}
 */
export function scheduledSave(state) {
  const held = Object.entries(state.saves)
    .filter(([, s]) => s.state === SAVE_STATE.owed && !s.activationId)
    .map(([id, s]) => ({ ...s, id }))
    .sort((a, b) => a.age - b.age);
  return held[0] ?? null;
}

/** The scheduled saves with a months figure and no date yet (the clock had no calendar when they were rolled), in order of age. */
export function undatedSaves(state) {
  return Object.entries(state.saves)
    .filter(([, s]) => s.state === SAVE_STATE.owed && finite(s.dueAt) === null && finite(s.months) !== null)
    .map(([id, s]) => ({ ...s, id }))
    .sort((a, b) => a.age - b.age);
}

/**
 * The save the age tag marks with its hourglass: the earliest scheduled save
 * whose Save has not been pressed (its card may not be posted yet), or null.
 * @param {object} state the schedule
 * @returns {object|null}
 */
export function owedSave(state) {
  const held = Object.entries(state.saves)
    .filter(([, s]) => s.state !== SAVE_STATE.pressed)
    .map(([id, s]) => ({ ...s, id }))
    .sort((a, b) => a.age - b.age);
  return held[0] ?? null;
}

/**
 * The next old-age save after a point: after an age (`{age}`) the first that
 * lies above it, after a save already owed (`{after: key}`) the next in the
 * row's order. Old and Ancient are named by their first year; their date is
 * known once the category is entered and a CON stamped (`age`, `con`), else
 * both are null; a category already entered with no stamp (no CON to read) is
 * passed over. The last listed age is named by its year, and after it each
 * birthday is the next year. Null where the row lists nothing further.
 * @param {Record<string, [number, number]|null>} row
 * @param {Record<string, number>} stamps
 * @param {{age?: number, after?: "old"|"ancient"|"last", at?: number}} from `after` with `at`, the age that save fell due at
 * @returns {{key: "old"|"ancient"|"last", first: number|null, con: number|null, age: number|null}|null}
 */
export function nextOldAge(row, stamps, { age = null, after = null, at = null } = {}) {
  const order = ["old", "ancient", "last"];
  if (after === "last") return { key: "last", first: null, con: null, age: Number(at) + 1 };
  const skip = after ? order.indexOf(after) + 1 : 0;
  const listed = oldAgeThresholds(row, stamps ?? {});
  for (const t of listed.filter((l) => order.indexOf(l.key) >= skip)) {
    if (t.key === "last") {
      if (age === null || t.age > Math.floor(age)) return { key: "last", first: null, con: null, age: t.age };
      return { key: "last", first: null, con: null, age: Math.floor(age) + 1 };
    }
    const first = firstYear(row, t.key);
    const con = finite(stamps?.[t.key]);
    if (age !== null && first <= Math.floor(age) && (con === null || first + con <= Math.floor(age))) continue;
    return { key: t.key, first, con, age: t.age };
  }
  return null;
}

/**
 * The update paths that turn a stored schedule into another: each changed
 * leaf written, a dropped save or stamp written as `gone`, nothing for what is
 * the same. `base` is the path of the flag.
 * @param {string} base
 * @param {object} prev a stored schedule as `readState` gives it
 * @param {object} next the schedule to store
 * @param {*} gone the value an update deletes a key with (`unset()`, passed in to keep this file Foundry-free)
 * @returns {Record<string, *>}
 */
export function stateUpdate(base, prev, next, gone = null) {
  const out = {};
  if (next.seen !== prev.seen) out[`${base}.seen`] = next.seen;
  for (const key of STAMPED) {
    if (next.stamps[key] !== prev.stamps[key]) out[`${base}.stamps.${key}`] = next.stamps[key] === undefined ? gone : next.stamps[key];
  }
  for (const id of Object.keys(prev.saves)) if (!next.saves[id]) out[`${base}.saves.${id}`] = gone;
  for (const [id, save] of Object.entries(next.saves)) {
    if (JSON.stringify(save) !== JSON.stringify(prev.saves[id])) out[`${base}.saves.${id}`] = save;
    // An update merges objects, so a date the save no longer carries is deleted by its own path.
    if (prev.saves[id]?.dueSet && !save.dueSet) out[`${base}.saves.${id}.dueSet`] = gone;
  }
  if (JSON.stringify(next.dead) !== JSON.stringify(prev.dead) && next.dead) out[`${base}.dead`] = next.dead;
  return out;
}
