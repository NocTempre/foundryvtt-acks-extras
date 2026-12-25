// @ts-check
/**
 * A roll table read as a decision tree for one use. At each table the row comes
 * from a throw, from a fixed number read against the row ranges, or from a fact
 * of the place (its terrain, its dungeon level) with a row assigned to each of
 * its values. The assignments belong to whoever holds the table (a scene, a
 * zone, one press), never to the table: nothing here writes to one.
 *
 * It fails safe: a wrong or missing thing ends the walk at that table with a
 * `Fault` that names it, and no row is guessed. Pure; reading a link and
 * throwing for a row are the caller's.
 */
import { MODULE_ID } from "./constants.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {{_id?: string | null, id?: string | null, name?: string, description?: string, range?: number[], documentUuid?: string | null, flags?: unknown}} WalkRow */
/** @typedef {{uuid: string, name: string, results: Iterable<WalkRow>, flags?: unknown}} WalkTable */
/** @typedef {{value: string, id: string, text: string, link: string}} AssignedRow the row a value takes, with what it said when it was assigned */
/** @typedef {{table: string, by: string, fixed?: number | null, rows?: AssignedRow[]}} Assignment how one table's row is picked: `throw`, `fixed`, or a fact's key */
/** @typedef {{rows: Assignment[], bad: boolean}} Saved the assignments a holder keeps; `bad` where what it keeps can't be read */
/** @typedef {{key: string, label: string, match?: string[], family?: string}} FactValue `match` holds the row stamps the value also answers to, nearest first; `family` is the plain name it shares with its kind */
/** @typedef {{label: string, when: string, value: string, thrown?: boolean, values: FactValue[]}} Fact a fact of the place; `when` is the words a value follows, `value` is "" where it is not known, `thrown` puts a throw in its place */
/** @typedef {Record<string, Fact>} Facts */
/** @typedef {{kind: string, table: string, uuid: string, data: Record<string, string>}} Fault */
/** @typedef {{table: WalkTable, by: string, value: string, total: number | null, rows: WalkRow[], roll?: unknown}} Step `roll` is the dice as thrown, for the card */
/** @typedef {{steps: Step[], leaves: WalkRow[], fault: Fault | null}} Walk */
/** @typedef {{load: (uuid: string) => Promise<unknown>, draw: (table: WalkTable) => Promise<{total: number | null, rows: WalkRow[], roll?: unknown}>}} Hands */

/** The two ways to pick a row that no fact names. */
export const BY_THROW = "throw";
export const BY_FIXED = "fixed";

/** The most tables one walk reads: past it, the tables lead back to themselves. */
const MOST_STEPS = 24;

/** A row's id, "" for a row that has none. */
export const idOf = (/** @type {WalkRow} */ row) => row._id ?? row.id ?? "";
/** Whether a link is to a roll table. */
export const isTableLink = (/** @type {string} */ uuid) => /(?:^|\.)RollTable\.[^.]+$/u.test(uuid);
const fold = (/** @type {string} */ text) => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, "");
const ownFlags = (/** @type {{flags?: unknown}} */ doc) => {
  const own = isRecord(doc.flags) ? doc.flags[MODULE_ID] : null;
  return isRecord(own) ? own : {};
};

/** What a row says, without its markup. */
export const rowText = (/** @type {WalkRow} */ row) => {
  const said = (row.description ?? "").replaceAll(/<[^>]*>/gu, " ").replaceAll(/\s+/gu, " ").trim();
  return said || (row.name ?? "").trim();
};

/** The import's key for a row, "" for a row made by hand. */
function stampOf(/** @type {WalkRow} */ row) {
  const { cookbook } = ownFlags(row);
  const part = isRecord(cookbook) ? cookbook["part"] : "";
  return typeof part === "string" ? part : "";
}

const inRange = (/** @type {WalkRow} */ { range = [] }, /** @type {number} */ n) => range.length === 2 && n >= Number(range[0]) && n <= Number(range[1]);

/**
 * The rows a number lands on.
 * @param {WalkTable} table
 * @param {number} n
 */
export const rowsAt = (table, n) => [...table.results].filter((row) => inRange(row, n));

/**
 * A row as an assignment keeps it.
 * @param {string} value
 * @param {WalkRow} row
 * @returns {AssignedRow}
 */
export const assign = (value, row) => ({ value, id: idOf(row), text: rowText(row), link: row.documentUuid ?? "" });

const isAssigned = (/** @type {unknown} */ row) => isRecord(row) && ["value", "id", "text", "link"].every((key) => typeof row[key] === "string");
const isAssignment = (/** @type {unknown} */ held) =>
  isRecord(held) && typeof held["table"] === "string" && typeof held["by"] === "string" && held["by"] !== ""
  && (held["by"] !== BY_FIXED || Number.isInteger(held["fixed"]))
  && (held["rows"] === undefined || (Array.isArray(held["rows"]) && held["rows"].every(isAssigned)));

/**
 * Whether a value is a whole list of assignments.
 * @param {unknown} held
 * @returns {held is Assignment[]}
 */
function isAssignments(held) {
  return Array.isArray(held) && held.every(isAssignment);
}

/**
 * The assignments a holder keeps as JSON. Anything but a whole, well-formed list reads as `bad`, never as a part of one.
 * @param {unknown} text
 * @returns {Saved}
 */
export function readSaved(text) {
  if (text === undefined || text === null || text === "") return { rows: [], bad: false };
  try {
    /** @type {unknown} */
    const held = typeof text === "string" ? JSON.parse(text) : null;
    if (isAssignments(held)) return { rows: held, bad: false };
  } catch {
    // Not JSON at all: answered as `bad`, which the walk reports.
  }
  return { rows: [], bad: true };
}

/** The JSON a holder keeps, "" for none. */
export const writeSaved = (/** @type {Assignment[]} */ rows) => (rows.length > 0 ? JSON.stringify(rows) : "");

/** The assignments with one table's put in, in place of the one it had. */
export const withAssignment = (/** @type {Assignment[]} */ rows, /** @type {Assignment} */ one) => [...rows.filter(({ table }) => table !== one.table), one];

/**
 * The row a fact's value starts on: the one stamped with it, else the only one
 * that says its name, else the only one that says its family's, else the only
 * one whose range holds it as a number.
 * @param {WalkRow[]} rows
 * @param {FactValue} value
 */
function startingRow(rows, { key, label, match = [], family = "" }) {
  for (const stamp of [key, ...match]) {
    const stamped = rows.find((row) => stampOf(row) === stamp);
    if (stamped) return stamped;
  }
  const saying = (/** @type {string[]} */ ...names) => rows.filter((row) => names.map(fold).includes(fold(rowText(row))));
  const named = saying(key, label);
  const said = named.length === 0 && family ? saying(family) : named;
  const held = said.length === 0 && /^\d+$/u.test(key) ? rows.filter((row) => inRange(row, Number(key))) : said;
  return held.length === 1 ? held[0] : undefined;
}

/**
 * The rows a table starts with when a fact is chosen for it; a value no row plainly answers is left out.
 * @param {WalkTable} table
 * @param {Fact} fact
 * @returns {AssignedRow[]}
 */
export function startingRows(table, { values }) {
  const rows = [...table.results];
  return values.flatMap((value) => {
    const row = startingRow(rows, value);
    return row ? [assign(value.key, row)] : [];
  });
}

/**
 * How a table's row is picked where nobody has said: an imported index is read
 * by the fact its rows are stamped with, and every other table is thrown on.
 * @param {WalkTable} table
 * @param {Facts} facts
 * @returns {Assignment}
 */
function startingAssignment(table, facts) {
  const stamps = [...table.results].map(stampOf);
  if (ownFlags(table)["rolled"] === false && stamps.length > 0) {
    for (const [by, fact] of Object.entries(facts)) {
      const known = new Set(fact.values.flatMap(({ key, match = [] }) => [key, ...match]));
      if (stamps.every((stamp) => known.has(stamp))) return { table: table.uuid, by, rows: startingRows(table, fact) };
    }
  }
  return { table: table.uuid, by: BY_THROW };
}

/**
 * How one use picks a table's row.
 * @param {WalkTable} table
 * @param {Assignment[]} saved
 * @param {Facts} facts
 */
export const assignmentFor = (table, saved, facts) => saved.find((held) => held.table === table.uuid) ?? startingAssignment(table, facts);

/**
 * What an assigned row is now: `gone` from its table, `changed` in what it says or leads to, or still itself.
 * @param {WalkTable} table
 * @param {AssignedRow} held
 * @returns {{row: WalkRow | null, state: "ok" | "gone" | "changed"}}
 */
export function assignedNow(table, held) {
  const row = [...table.results].find((each) => idOf(each) === held.id);
  if (!row) return { row: null, state: "gone" };
  return rowText(row) === held.text && (row.documentUuid ?? "") === held.link ? { row, state: "ok" } : { row: null, state: "changed" };
}

/** @typedef {{text: string, state: "gone" | "changed", values: FactValue[]}} LostRow a row values were assigned that is not the row it was */

/**
 * A table's rows in the order of their numbers, each with the values it is
 * assigned; the lost rows with theirs; and the values that have no row.
 * @param {WalkTable} table
 * @param {Assignment} how
 * @param {FactValue[]} values the values on offer; an assigned one that is not among them is kept and named by its key
 * @returns {{rows: {row: WalkRow, values: FactValue[]}[], lost: LostRow[], open: FactValue[]}}
 */
export function placedRows(table, how, values) {
  const rows = [...table.results].sort((a, b) => Number(a.range?.[0]) - Number(b.range?.[0])).map((row) => ({ row, values: /** @type {FactValue[]} */ ([]) }));
  const lost = /** @type {Map<string, LostRow>} */ (new Map());
  const held = how.rows ?? [];
  const known = new Set(values.map(({ key }) => key));
  const strays = held.filter(({ value }) => !known.has(value)).map(({ value }) => ({ key: value, label: value }));
  const open = [...values, ...strays].filter((value) => {
    const one = held.find((each) => each.value === value.key);
    if (!one) return true;
    const { row, state } = assignedNow(table, one);
    const at = rows.find((each) => each.row === row);
    if (at) at.values.push(value);
    else if (state !== "ok") {
      const key = JSON.stringify([one.id, one.text, one.link]);
      const gone = lost.get(key) ?? { text: one.text, state, values: [] };
      gone.values.push(value);
      lost.set(key, gone);
    }
    return false;
  });
  return { rows, lost: [...lost.values()], open };
}

/**
 * The assignment with one value put on a row, off the row it had. A row the
 * table no longer has changes nothing, so the value keeps what it had.
 * @param {WalkTable} table
 * @param {Assignment} how
 * @param {string} value
 * @param {string} id the row's, "" to take the value off its row
 * @returns {Assignment}
 */
export function placeValue(table, how, value, id) {
  const row = id ? [...table.results].find((each) => idOf(each) === id) : null;
  if (row === undefined) return how;
  const others = (how.rows ?? []).filter((each) => each.value !== value);
  return { ...how, rows: row ? [...others, assign(value, row)] : others };
}

/** Ends a walk where it stands. */
class Stop extends Error {
  /**
   * @param {string} kind
   * @param {WalkTable} table
   * @param {Record<string, string>} [data]
   */
  constructor(kind, table, data = {}) {
    super(kind);
    /** @type {Fault} */
    this.fault = { kind, table: table.name, uuid: table.uuid, data };
  }
}

/**
 * The row the place picks.
 * @param {WalkTable} table
 * @param {Assignment} how
 * @param {Fact} fact
 * @returns {Step}
 */
function byFact(table, how, fact) {
  const label = fact.values.find(({ key }) => key === fact.value)?.label ?? fact.value;
  if (!fact.value) throw new Stop("noValue", table, { fact: fact.label });
  const held = how.rows?.find(({ value }) => value === fact.value);
  if (!held) throw new Stop("noRow", table, { fact: fact.label, value: label });
  const { row, state } = assignedNow(table, held);
  if (!row) throw new Stop(state === "gone" ? "rowGone" : "rowChanged", table, { row: held.text, value: label });
  return { table, by: how.by, value: label, total: null, rows: [row] };
}

/**
 * One table's step.
 * @param {WalkTable} table
 * @param {{saved: Assignment[], facts: Facts, draw: Hands["draw"]}} use
 * @returns {Promise<Step>}
 */
async function stepOn(table, { saved, facts, draw }) {
  if ([...table.results].length === 0) throw new Stop("empty", table);
  const how = assignmentFor(table, saved, facts);
  if (how.by === BY_FIXED) {
    const total = how.fixed ?? 0;
    const rows = rowsAt(table, total);
    if (rows.length === 0) throw new Stop("fixedOutside", table, { number: String(total) });
    return { table, by: BY_FIXED, value: String(total), total, rows };
  }
  const fact = Object.hasOwn(facts, how.by) ? facts[how.by] : undefined;
  if (how.by !== BY_THROW && !fact) throw new Stop("unknownFact", table);
  if (fact && !fact.thrown) return byFact(table, how, fact);
  const { total, rows, roll } = await draw(table);
  if (rows.length === 0) throw new Stop("noResult", table);
  return { table, by: BY_THROW, value: "", total, rows, roll };
}

/**
 * The table a row leads to, null where it ends there.
 * @param {WalkTable} table
 * @param {WalkRow} row
 * @param {Hands["load"]} load
 * @returns {Promise<WalkTable | null>}
 */
async function nextOf(table, row, load) {
  const link = row.documentUuid ?? "";
  if (!isTableLink(link)) return null;
  const next = await load(link);
  if (!next) throw new Stop("linkGone", table, { row: rowText(row) });
  return /** @type {WalkTable} */ (next);
}

/**
 * Walk a table to the rows it ends on. Never throws: what went wrong is `fault`,
 * with the steps made before it kept and no row answered, and an unexpected error is logged as well.
 * @param {WalkTable} root
 * @param {{saved?: Saved, facts?: Facts} & Hands} use
 * @returns {Promise<Walk>}
 */
export async function walkTable(root, { saved = { rows: [], bad: false }, facts = {}, load, draw }) {
  /** @type {Walk} */
  const walk = { steps: [], leaves: [], fault: null };
  const open = [root];
  let at = root;
  try {
    if (saved.bad) throw new Stop("badSaved", root);
    for (let table = open.shift(); table; table = open.shift()) {
      at = table;
      if (walk.steps.length >= MOST_STEPS) throw new Stop("loop", table);
      const step = await stepOn(table, { saved: saved.rows, facts, draw });
      walk.steps.push(step);
      for (const row of step.rows) {
        const next = await nextOf(table, row, load);
        if (next) open.push(next);
        else walk.leaves.push(row);
      }
    }
  } catch (error) {
    if (!(error instanceof Stop)) console.error(`${MODULE_ID} | a table could not be read`, error);
    walk.leaves = [];
    walk.fault = error instanceof Stop ? error.fault : new Stop("error", at, { reason: error instanceof Error ? error.message : String(error) }).fault;
  }
  return walk;
}

/**
 * The tables a use can reach from its first, each once, nearest first. A table
 * read by a known fact is followed along its one row, any other along all of them.
 * @param {WalkTable} root
 * @param {{saved: Saved, facts: Facts, load: Hands["load"]}} use
 * @returns {Promise<{table: WalkTable, by: string}[]>}
 */
export async function tablesReached(root, { saved, facts, load }) {
  const seen = new Set([root.uuid]);
  /** @type {{table: WalkTable, by: string}[]} */
  const out = [];
  const open = [root];
  for (let table = open.shift(); table && out.length < MOST_STEPS; table = open.shift()) {
    const how = assignmentFor(table, saved.rows, facts);
    out.push({ table, by: how.by });
    for (const link of linksFrom(table, how, facts[how.by])) {
      if (seen.has(link)) continue;
      seen.add(link);
      const next = await load(link).catch(() => null);
      if (next) open.push(/** @type {WalkTable} */ (next));
    }
  }
  return out;
}

/**
 * The tables a table's rows can lead to under one use.
 * @param {WalkTable} table
 * @param {Assignment} how
 * @param {Fact | undefined} fact
 */
function linksFrom(table, how, fact) {
  const known = fact?.value && !fact.thrown ? how.rows?.filter(({ value }) => value === fact.value).map(({ link }) => link) : null;
  const fixed = how.by === BY_FIXED ? rowsAt(table, how.fixed ?? 0) : [...table.results];
  return (known ?? fixed.map((row) => row.documentUuid ?? "")).filter(isTableLink);
}
