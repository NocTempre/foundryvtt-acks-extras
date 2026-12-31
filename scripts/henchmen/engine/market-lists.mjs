// @ts-check
/* global foundry */
/**
 * A place's hiring lists: the hand edits, and what a queue or a hire takes from
 * them, worked out from the rows as they stand and written whole. What a sheet edits by hand is an act of the market's
 * table, asked for with `writePlaceList`; what a hire changes is worked out here and
 * written by the hire's own act.
 */
import { defineActs } from "../../lib/market-acts.mjs";
import { actorAt, seededId } from "../../lib/util.mjs";
import { nextMonthStart } from "../../lib/world-time.mjs";
import { patchedRows } from "../rules/candidate-patch.mjs";
import { now } from "../time.mjs";
import { pressHiring } from "./hiring-press.mjs";
import { OFFER_EDITS } from "./offer-ops.mjs";

/**
 * @typedef {import("../../lib/market-acts.mjs").MarketPlace} MarketPlace
 * @typedef {{id: string, status?: string, [field: string]: unknown}} Row
 * @typedef {Record<string, unknown>} Changes an update of the place
 * @typedef {"slander" | "demographics" | "classShifts"} RowList
 */

/** @type {(location: unknown) => MarketPlace} */
const placeOf = (location) => /** @type {MarketPlace} */ (location);

/**
 * One of a market's lists as plain copies.
 * @param {unknown} location
 * @param {string} key
 * @returns {Row[]}
 */
export function listOf(location, key) {
  const system = /** @type {{market?: Record<string, unknown> | null} & Record<string, unknown>} */ (/** @type {unknown} */ (placeOf(location).system));
  const rows = /** @type {(Row & {toObject?: () => Row})[]} */ (system.market?.[key] ?? system[key] ?? []);
  return [...rows].map((row) => row.toObject?.() ?? foundry.utils.deepClone(row));
}

/** @type {(lists: Record<string, unknown>) => Changes} the update that replaces these lists of a market whole */
export const marketChanges = (lists) => Object.fromEntries(Object.entries(lists).map(([key, rows]) => [`system.market.${key}`, rows]));

const newId = () => foundry.utils.randomID();

/** @type {Readonly<Record<RowList, {fields: string[], blank: () => object}>>} the lists a sheet edits row by row: the fields a form may set, and a blank row */
const ROW_LISTS = Object.freeze({
  slander: { fields: ["subject", "npcName", "npcUuid", "note"], blank: () => ({ subject: { scope: "all", uuid: "" }, npcName: "", npcUuid: "", time: now(), note: "" }) },
  demographics: { fields: ["culture", "weight"], blank: () => ({ culture: "", weight: 1 }) },
  classShifts: { fields: ["steps", "months", "note"], blank: () => ({ steps: 0, months: 1, since: now(), note: "" }) },
});
const isRowList = (/** @type {string} */ list) => Object.hasOwn(ROW_LISTS, list);

/**
 * A market list's rows as plain copies, each with an `id`. A row with no stored
 * id takes one derived from list and index: every seat reading one state
 * derives the same, so a form drawn before ids were stored still names its own
 * rows. Every writer of a whole list spreads these rows, so the first write
 * stores the ids the open forms show.
 * @param {unknown} location
 * @param {RowList} list
 * @returns {Row[]}
 */
export function marketRows(location, list) {
  const seen = new Set();
  return listOf(location, list).map((row, index) => {
    let id = row.id || seededId(`${list}|${index}`);
    if (seen.has(id)) id = seededId(`${id}|${index}`);
    seen.add(id);
    return { ...row, id };
  });
}

/** @type {(list: RowList, row: object) => object} */
const rowFields = (list, row) => Object.fromEntries(Object.entries(row).filter(([key]) => ROW_LISTS[list].fields.includes(key)));
/** @type {(list: RowList, row: object) => Row} */
const newRow = (list, row) => ({ ...ROW_LISTS[list].blank(), ...rowFields(list, row), id: newId() });

/**
 * The form's rows of one list that differ from those held, as `{ id, ...the
 * fields that differ }`. A row whose id the place does not hold is dropped.
 * @param {unknown} location
 * @param {RowList} list
 * @param {object | null | undefined} rows
 * @returns {Row[]}
 */
export function changedMarketRows(location, list, rows) {
  const held = new Map(marketRows(location, list).map((row) => [row.id, row]));
  return /** @type {Row[]} */ (Object.values(rows ?? {})).flatMap((row) => {
    const was = held.get(row.id);
    if (!was) return [];
    const changed = ROW_LISTS[list].fields.filter((field) => field in row && !foundry.utils.equals(/** @type {never} */ (row[field]), was[field]));
    return changed.length ? [{ id: row.id, ...Object.fromEntries(changed.map((field) => [field, row[field]])) }] : [];
  });
}

/** @type {(location: unknown, list: RowList, row?: object) => Changes} a row added to one of the row lists */
export const rowAdded = (location, list, row = {}) => marketChanges({ [list]: [...marketRows(location, list), newRow(list, row)] });

/** @type {(location: unknown, list: RowList, ids: string[]) => Changes} rows taken off one of the row lists */
export const rowsRemoved = (location, list, ids) => marketChanges({ [list]: marketRows(location, list).filter(({ id }) => !ids.includes(id)) });

/** @type {(location: unknown, key: string, id: string) => Changes} */
const without = (location, key, id) => marketChanges({ [key]: listOf(location, key).filter((row) => row.id !== id) });

/**
 * One row of a list with changes merged in: an object, or a function of the row as it stands that returns one.
 * @typedef {object | ((row: Row) => object)} RowChange
 * @type {(location: unknown, key: string, id: string, changes: RowChange) => Changes}
 */
export const rowChanged = (location, key, id, changes) => marketChanges({ [key]: listOf(location, key).map((row) => (row.id === id ? /** @type {Row} */ (foundry.utils.mergeObject(row, typeof changes === "function" ? changes(row) : changes)) : row)) });

/** The fields of a special hire a sheet's edit may set: its decision time limit and its note. */
const SPECIAL_FIELDS = new Set(["expiresTime", "notes"]);

/**
 * What a place's sheet edits by hand: each works out the place's update from the
 * rows as they stand, or null where nothing changes. A row edit is ignored for a
 * list `ROW_LISTS` does not hold.
 * @typedef {Record<string, (location: MarketPlace, args: never) => Changes | null>} ListEdits
 * @type {ListEdits}
 */
const LIST_EDITS = {
  removeSpecial: (location, /** @type {{id: string}} */ { id }) => without(location, "specialHires", id),
  patchSpecial: (location, /** @type {{id: string, changes?: object}} */ { id, changes = {} }) =>
    rowChanged(location, "specialHires", id, Object.fromEntries(Object.entries(changes).filter(([key]) => SPECIAL_FIELDS.has(key)))),
  removeCandidate: (location, /** @type {{id: string}} */ { id }) => without(location, "candidates", id),
  patchCandidate: (location, /** @type {{id: string, changes?: Record<string, unknown>}} */ { id, changes }) => marketChanges({ candidates: patchedRows(listOf(location, "candidates"), id, changes) }),
  addCandidate: (location, /** @type {{row: object}} */ { row }) => marketChanges({ candidates: [...listOf(location, "candidates"), { id: newId(), ...row }] }),
  addRow: (location, /** @type {{list: RowList, row?: object}} */ { list, row }) => (isRowList(list) ? rowAdded(location, list, row) : null),
  removeRow: (location, /** @type {{list: RowList, id: string}} */ { list, id }) => (isRowList(list) ? rowsRemoved(location, list, [id]) : null),
  /** A form's changed rows of one list, `[{ id, ...fields }]`, over the rows as they stand: a row not sent stays, and an id no longer held is ignored. */
  patchRows: (location, /** @type {{list: RowList, rows?: object}} */ { list, rows }) => {
    if (!isRowList(list)) return null;
    const edits = new Map(/** @type {Row[]} */ (Object.values(rows ?? {})).map((row) => [row.id, row]));
    const held = marketRows(location, list);
    if (held.every(({ id }) => !edits.has(id))) return null;
    return marketChanges({ [list]: held.map((row) => ({ ...row, ...rowFields(list, edits.get(row.id) ?? {}) })) });
  },
  /** One list replaced by `rows`, each a new row of the fields it names (a dropped table). */
  setRows: (_location, /** @type {{list: RowList, rows?: object}} */ { list, rows }) => (isRowList(list) ? marketChanges({ [list]: /** @type {object[]} */ (Object.values(rows ?? {})).map((row) => newRow(list, row)) }) : null),
  /** One of the two bows is lit, which puts out the other, or the lit one is put out. */
  pickBow: (location, /** @type {{key: string, bow: string, off: boolean}} */ { key, bow, off }) => ({
    ...OFFER_EDITS.setOffer(/** @type {never} */ (location), { key, change: { off } }),
    ...(off ? {} : { "system.market.compositeVariant": bow }),
  }),
  .../** @type {ListEdits} */ (/** @type {unknown} */ (OFFER_EDITS)),
};

defineActs(Object.fromEntries(Object.entries(LIST_EDITS).map(([name, edit]) => [`hiring.list.${name}`, {
  yours: (location) => Promise.resolve([location]),
  run: async ({ location, request, save }) => {
    const changes = edit(location, /** @type {never} */ (request["args"]));
    if (changes) await save(changes);
    return { ok: true };
  },
}])));

/**
 * Change one of a place's lists from any seat that owns the place.
 * @param {unknown} place
 * @param {string} edit a key of `LIST_EDITS`
 * @param {object} [args]
 * @returns {Promise<import("./hiring-press.mjs").HiringAnswer>}
 */
export const writePlaceList = (place, edit, args = {}) => pressHiring(`list.${edit}`, place, { args });

/** @typedef {{uuid: string, name: string, img: string, isOwner: boolean}} Offered */
/** @typedef {{origin?: string, expiresTime?: number | null, notes?: string}} SpecialTerms */

defineActs({
  "hiring.special": {
    yours: async (location, /** @type {{actorUuid: string}} */ { actorUuid }) => [location, /** @type {Offered | null} */ (await actorAt(actorUuid))],
    run: async ({ location, request, save }) => {
      const { actorUuid, origin = "gm", expiresTime = null, notes = "", requestUserId } = /** @type {SpecialTerms & {actorUuid: string, requestUserId?: string | null}} */ (request);
      const actor = /** @type {Offered | null} */ (await actorAt(actorUuid));
      if (!actor) return { error: "no-candidate" };
      const found = origin === "found";
      const entry = {
        id: newId(), actorUuid, name: actor.name, img: actor.img, addedTime: now(),
        expiresTime: expiresTime ?? (found ? (nextMonthStart(now()) ?? 0) : 0),
        // Only the Judge's own seat places a "gm" entry; a player's is the owner's.
        origin: requestUserId && !found ? "owner" : origin,
        status: "available", refusals: [], notes,
      };
      await save(marketChanges({ specialHires: [...listOf(location, "specialHires"), entry] }));
      return { ok: true, entry };
    },
  },
});

/**
 * Put a real actor up for hire at a place, from a seat that owns both. A Judge's
 * entry has no time limit unless one is set; a found recruit's is the end of the
 * calendar month, none where the calendar has no month.
 * @param {unknown} place
 * @param {{uuid: string}} actor
 * @param {SpecialTerms} [terms]
 * @returns {Promise<import("./hiring-press.mjs").HiringAnswer & {entry?: Row}>}
 */
export const offerSpecialHire = (place, actor, terms = {}) => /** @type {Promise<{entry?: Row}>} */ (pressHiring("special", place, { ...terms, actorUuid: actor.uuid }));

/**
 * `offerSpecialHire` for a macro: the entry, or null where it was refused.
 * @param {unknown} place
 * @param {{uuid: string}} actor
 * @param {SpecialTerms} [terms]
 */
export const addSpecialHire = async (place, actor, terms) => (await offerSpecialHire(place, actor, terms)).entry ?? null;

/* ------------------------- what a hire works out inside its act ------------------------- */

/**
 * The update that queues accepted hires for the next Judge, over the rows as the
 * press leaves them, and its ledger row.
 * @param {unknown} location
 * @param {Actor} employer
 * @param {object[]} entries
 * @returns {{changes: Changes, row: {type: string, note: string, actorUuid: string}}}
 */
export const queued = (location, employer, entries) => ({
  changes: marketChanges({ pendingHires: [...listOf(location, "pendingHires"), ...entries] }),
  row: { type: "reserve", note: `queued hire for ${employer.name}`, actorUuid: employer.uuid ?? "" },
});

/** @type {(rows: Row[], held: (string | null | undefined)[]) => Row[]} the rows with those named held for a queued hire */
export const reserved = (rows, held) => rows.map((row) => (held.includes(row.id) ? { ...row, status: "reserved" } : row));

/**
 * Settled hires taken off the queue as it stands now, the rows still held for a dropped one back on offer.
 * @param {unknown} location
 * @param {string[]} settled the entries' ids
 * @param {string[]} released the rows' ids
 * @returns {Changes}
 */
export const queueSettled = (location, settled, released) => marketChanges({
  pendingHires: listOf(location, "pendingHires").filter(({ id }) => !settled.includes(id)),
  ...(released.length ? { candidates: listOf(location, "candidates").map((row) => (released.includes(row.id) && row.status === "reserved" ? { ...row, status: "available" } : row)) } : {}),
});

/** @type {(location: unknown, lines: object[]) => Changes} refuse-and-slander lines added; none changes nothing */
export const slandered = (location, lines) => (lines.length ? marketChanges({ slander: [...marketRows(location, "slander"), ...lines] }) : {});

/**
 * Whether a market row already took this press's answer: what refuses a repeat of a press that hired nobody, which leaves no ledger row.
 * @param {unknown} location
 * @param {string | undefined} key
 * @returns {boolean}
 */
export const tookAnswer = (location, key) => Boolean(key) && [...listOf(location, "candidates"), ...listOf(location, "specialHires")].some((row) => row["lastResolutionId"] === key);
