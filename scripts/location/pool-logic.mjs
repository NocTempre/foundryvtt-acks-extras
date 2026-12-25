// @ts-check
/**
 * The Foundry-free half of a draw without putting back. A pool is a roll table
 * read as a count of bodies, a row for each kind (`countOf`). What a
 * room took stands on the place that holds the pool, never on the table, and what
 * is left of a row is its count less what was taken of it.
 */

/** @typedef {{id: string, row: string, name: string, room: string, uuid: string, note: string}} Taken one body drawn: the row it came off, the room that drew it and the creature it is, "" for none */
/** @typedef {{tableUuid: string, taken: Taken[], draws: number, night: boolean, entered: boolean}} Pool a place's `system.pool`: the table and the bodies out of it on the place that holds one, and on a room how many it draws, whether only at night, and whether the party's entry has drawn them */
/** @typedef {{id: string | null, name: string, description?: string, weight: number, range?: number[], documentUuid?: string | null}} PoolResult a table's row, as far as a pool reads it */
/** @typedef {{id: string, name: string, uuid: string, note: string, count: number, left: number}} PoolRow */
/** @typedef {{uuid: string, notes: string, quantity: number}} Line a roster line, as far as a draw reads it */

const plain = (/** @type {string} */ html) => html.replaceAll(/<[^>]*>/gu, " ").replaceAll(/\s+/gu, " ").trim();

/**
 * How many bodies a row stands for: its weight, or the width of its range where
 * the weight is still the 1 a new row has, as on a table typed as ranges alone.
 */
function countOf(/** @type {PoolResult} */ { weight, range: [from = 0, to = from] = [] }) {
  return weight === 1 ? Math.max(1, to - from + 1) : Math.max(0, Math.floor(weight));
}

/**
 * The rows of a pool, each with how many it started with and how many are left.
 * A row the Judge cut to fewer than were taken has none left.
 * @param {Iterable<PoolResult>} results
 * @param {Taken[]} taken
 * @returns {PoolRow[]}
 */
export function poolRows(results, taken) {
  return [...results].map((row) => {
    const id = row.id ?? "";
    const uuid = row.documentUuid ?? "";
    const note = plain(row.description ?? "");
    const count = countOf(row);
    const out = taken.filter((one) => one.row === id).length;
    return { id, uuid, name: row.name || note, note: row.name ? note : "", count, left: Math.max(0, count - out) };
  });
}

/** How many bodies are left in all. */
export const leftIn = (/** @type {PoolRow[]} */ rows) => rows.reduce((n, row) => n + row.left, 0);

/**
 * The row the nth body left stands in, counting from one down the rows; null past the last.
 * @param {PoolRow[]} rows
 * @param {number} n
 */
export function rowAt(rows, n) {
  let past = 0;
  for (const row of rows) {
    past += row.left;
    if (n >= 1 && n <= past) return row;
  }
  return null;
}

/** The rows with one body fewer in the row named. */
export const less = (/** @type {PoolRow[]} */ rows, /** @type {string} */ id) => rows.map((row) => (row.id === id ? { ...row, left: row.left - 1 } : row));

/**
 * Take what the Judge picked by hand off the rows: the picks in the rows' order, or
 * the first row asked for more bodies than it has, or that the table no longer has.
 * @param {PoolRow[]} rows
 * @param {Record<string, number>} byHand how many of each row, by its id
 * @returns {{picks: PoolRow[], rows: PoolRow[], short: PoolRow | null, gone: boolean}}
 */
export function takeByHand(rows, byHand) {
  const asked = Object.entries(byHand).filter(([, n]) => n > 0);
  const gone = asked.some(([id]) => rows.every((row) => row.id !== id));
  const short = rows.find((row) => (byHand[row.id] ?? 0) > row.left) ?? null;
  if (gone || short) return { picks: [], rows, short, gone };
  const picks = rows.flatMap((row) => Array.from({ length: byHand[row.id] ?? 0 }, () => row));
  return { picks, rows: rows.map((row) => ({ ...row, left: row.left - (byHand[row.id] ?? 0) })), short, gone };
}

/** Whether a line is the one a body drawn stands on. */
const holds = (/** @type {Line} */ line, /** @type {{uuid: string, note: string}} */ one) => line.uuid === one.uuid && line.notes === one.note;

/**
 * A roster with one body more: on the line of its creature and note, else on a new one `make` answers.
 * @template {Line} L
 * @param {L[]} roster
 * @param {{uuid: string, note: string}} one
 * @param {() => L} make
 * @returns {L[]}
 */
export function withBody(roster, one, make) {
  const at = roster.findIndex((line) => holds(line, one));
  return at === -1 ? [...roster, make()] : roster.map((line, i) => (i === at ? { ...line, quantity: line.quantity + 1 } : line));
}

/**
 * A roster with one body fewer, its line gone with the last. A body the Judge already took off is no longer there to take.
 * @template {Line} L
 * @param {L[]} roster
 * @param {{uuid: string, note: string}} one
 * @returns {L[]}
 */
export function withoutBody(roster, one) {
  const at = one.uuid ? roster.findIndex((line) => holds(line, one)) : -1;
  return roster.flatMap((line, i) => {
    if (i !== at) return [line];
    return line.quantity > 1 ? [{ ...line, quantity: line.quantity - 1 }] : [];
  });
}

/**
 * The bodies drawn, each with whether it still stands in its room. One that is
 * dead, or was taken off by hand, does not; where a room has fewer of a line
 * than it drew, the ones drawn last are the ones gone.
 * @param {Taken[]} taken
 * @param {(room: string) => Line[]} rosterOf the lines of a room, none for a room that is gone
 * @returns {(Taken & {stands: boolean})[]}
 */
export function standing(taken, rosterOf) {
  const seen = /** @type {Map<string, number>} */ (new Map());
  return taken.map((one) => {
    const key = JSON.stringify([one.room, one.uuid, one.note]);
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    const line = one.uuid ? rosterOf(one.room).find((each) => holds(each, one)) : null;
    return { ...one, stands: !one.uuid || nth <= (line?.quantity ?? 0) };
  });
}
