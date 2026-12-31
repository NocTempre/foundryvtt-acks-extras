/**
 * The importer's tally of entries holding a part that did not read where its book prints it.
 *
 * A reader that proves its stated positions against the page and finds one blank leaves the
 * part blank (never filled from the printed word) and calls `noteBlank`. The note is one
 * `console.debug` line per entry and part, so the console at its verbose level names
 * them, and nothing is written at warning level (an NPC's proficiency the library lacks is told apart, by
 * `noteUnfound`). Inside an open tally the entry is also
 * counted, once however many parts or passes note it, and the run's one notice
 * (`ACKS-IMPORTER.ui.blankReads`, raised by `noticingOwed` in `importing/read.mjs`) counts and
 * names them. With no tally open, as when the compile loads a transform in
 * Node, the debug line is all there is.
 *
 * Foundry-free, so a transform imports it without touching the interface.
 */
import { MODULE_ID } from "./constants.mjs";

/**
 * The open tally: the entry ids noted, the `id + detail` lines already written, the ids lost and the ids short of a proficiency; null when none is open.
 * @type {{ids: Set<string>, lines: Set<string>, lost: Set<string>, unfound: Set<string>} | null}
 */
let tally = null;

/** How many `startBlanks` calls stand unmatched; only the outermost opens the tally and only its `takeBlanks` closes it. */
let depth = 0;

/**
 * Note that part `detail` of entry `id` did not read where its book prints it. One debug
 * line per `id` and `detail` inside an open tally (a creature bound twice is noted once);
 * a line each time outside one.
 * @param {string} id the entry's cookbook id, or the table or book the reader names
 * @param {string} detail what did not read and what was done in its place
 */
export function noteBlank(id, detail) {
  if (tally) {
    const line = `${id}\u0000${detail}`;
    tally.ids.add(id);
    if (tally.lines.has(line)) return;
    tally.lines.add(line);
  }
  console.debug(`${MODULE_ID} | ${id}: ${detail}`);
}

/**
 * Note that the importer could not write entry `id`: its transform does not list its book, its page did
 * not answer or its write failed. The caller logs why; outside an open tally nothing is counted.
 * @param {unknown} id the entry's cookbook id
 */
export function noteLost(id) {
  tally?.lost.add(String(id));
}

/**
 * The entries noted lost in the open tally, read before `takeBlanks` closes it.
 * @returns {string[]}
 */
export const lostEntries = () => [...(tally?.lost ?? new Set())];

/**
 * The entries with a blank part in the open tally, read before `takeBlanks` closes it.
 * @returns {string[]}
 */
export const blankEntries = () => [...(tally?.ids ?? [])];

/** @type {(ids: string[]) => void} Warn once on the console of the people in want of a proficiency, by id. */
export const warnUnfound = (ids) => {
  console.warn(`${MODULE_ID} | ${ids.length} imported with a proficiency the library does not hold: ${ids.join(", ")}`);
};

/**
 * Note that the person `id` prints proficiencies the library does not hold: the names in the console's log, and one
 * warning a run for everybody (`warnUnfound`), at once outside an open tally.
 * @param {string} id the entry's cookbook id
 * @param {string[]} names the proficiencies as printed
 */
export function noteUnfound(id, names) {
  console.info(`${MODULE_ID} | ${id}: unresolved proficiencies ${names.join(", ")}`);
  if (tally) tally.unfound.add(id);
  else warnUnfound([id]);
}

/**
 * The people noted in want of a proficiency in the open tally, read before `takeBlanks` closes it.
 * @returns {string[]}
 */
export const unfoundIn = () => [...(tally?.unfound ?? [])];

/** Open a tally; one already open stands, so nested runs count into the outermost. */
export function startBlanks() {
  if (!depth++) tally = { ids: new Set(), lines: new Set(), lost: new Set(), unfound: new Set() };
}

/**
 * End one `startBlanks`; the outermost end closes the tally.
 * @returns {number} how many distinct entries were noted into it when it closes; 0 for an inner end or with none open
 */
export function takeBlanks() {
  if (!depth || --depth) return 0;
  const count = tally?.ids.size ?? 0;
  tally = null;
  return count;
}
