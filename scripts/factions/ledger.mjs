// @ts-check
/* global game, fromUuidSync, Hooks */
/**
 * The writers of a faction's standing ledger. Each asks Foundry's ownership
 * check first and writes against the STORED list, so a hidden row a seat cannot
 * read is kept as it stands: setting, changing and striking one is a Judge's.
 */
import { HOOKS, TURNING_SOURCES } from "./constants.mjs";
import { concealed, isJudge, mayCurate } from "./standing.mjs";
import { rowsFor } from "./standing-logic.mjs";

/** @typedef {{scope: string, uuid: string, name?: string}} Subject */
/** @typedef {{subject: Subject, value: number, reason: string, time: number, source: string, hidden: boolean}} StandingRow */
/** @typedef {{subject?: Subject, value?: number | string, reason?: string, time?: number, source?: string, hidden?: boolean}} StatedRow */
/** @typedef {{value: number, text: string}} Deed */
/** @typedef {{uuid: string, name: string, system: {standing: StandingRow[], deeds: Deed[]}, toObject: () => {system: {standing: StandingRow[], deeds: Deed[]}}, update: (changes: object) => Promise<unknown>}} Ledger a faction, as its ledger's writers use it */

/**
 * A row as it is stored, from one a caller states. The subject's name is read
 * once, so the row still says whom it was about after the actor is gone.
 * @param {StatedRow} row
 * @returns {StandingRow}
 */
function stored({ subject, value, reason = "", time = game.time.worldTime, source = "manual", hidden = false }) {
  const scope = subject?.scope ?? "party";
  const uuid = scope === "all" ? "" : (subject?.uuid ?? "");
  const live = uuid ? /** @type {{name?: string} | null} */ (fromUuidSync(uuid)) : null;
  return {
    subject: { scope, uuid, name: [subject?.name, live?.name].find(Boolean) ?? "" },
    value: Math.trunc(Number(value)) || 0,
    reason,
    time,
    source,
    hidden: hidden && isJudge(),
  };
}

/**
 * Write the ledger and say so.
 * @param {Ledger} faction
 * @param {StandingRow[]} rows
 * @param {{row?: StandingRow, removed?: StandingRow}} change
 * @returns {Promise<boolean>}
 */
async function write(faction, rows, change) {
  await faction.update({ "system.standing": rows });
  /** @type {{callAll: (name: string, ...args: unknown[]) => boolean}} */ (Hooks).callAll(HOOKS.STANDING_CHANGED, { faction: faction.uuid, ...change });
  return true;
}

/**
 * The stored rows, where this seat may write the one at `index`.
 * @param {Ledger} faction
 * @param {number} index its place in the stored list
 * @returns {{rows: StandingRow[], row: StandingRow} | null}
 */
function writable(faction, index) {
  if (!mayCurate(faction)) return null;
  const rows = faction.toObject().system.standing;
  const row = rows[index];
  return row && !concealed(row) ? { rows, row } : null;
}

/**
 * Write one row onto a faction's ledger, at the world clock's time unless stated.
 * @param {Ledger} faction
 * @param {StatedRow} row
 * @returns {Promise<boolean>} whether a row was written
 */
export async function addStanding(faction, row) {
  if (!mayCurate(faction)) return false;
  const next = stored(row);
  return write(faction, [...faction.toObject().system.standing, next], { row: next });
}

/**
 * Change one row by its index in the stored list; what is not stated is kept.
 * @param {Ledger} faction
 * @param {number} index
 * @param {StatedRow} changes
 * @returns {Promise<boolean>} whether the row was written
 */
export async function editStanding(faction, index, changes) {
  const found = writable(faction, index);
  if (!found) return false;
  const next = stored({ ...found.row, ...changes });
  return write(faction, found.rows.with(index, next), { row: next });
}

/**
 * Take a row off the ledger by its index in the stored list.
 * @param {Ledger} faction
 * @param {number} index
 * @returns {Promise<boolean>} whether a row was struck
 */
export async function removeStanding(faction, index) {
  const found = writable(faction, index);
  return found ? write(faction, found.rows.toSpliced(index, 1), { removed: found.row }) : false;
}

/**
 * Turn a side's deeds over: for each subject they name, one more hidden row
 * that makes its sum the negative, so a row about one character stays theirs.
 * @param {Ledger} faction
 * @param {{subjects: object, reason: string}} side the side's subject set
 * @returns {Promise<number>} what the deeds came to before, 0 where nothing was written
 */
export async function turnStanding(faction, { subjects, reason }) {
  if (!mayCurate(faction)) return 0;
  const rows = faction.toObject().system.standing;
  /** @type {unknown} */
  const named = rowsFor(rows, subjects);
  const deeds = /** @type {StandingRow[]} */ (named).filter((row) => TURNING_SOURCES.includes(row.source));
  const sides = Map.groupBy(deeds, ({ subject }) => `${subject.scope} ${subject.uuid}`);
  const turned = [...sides.values()].flatMap((side) => {
    const sum = side.reduce((total, row) => total + row.value, 0);
    return side[0] && sum ? [stored({ subject: side[0].subject, value: -(sum + sum), reason, source: "turned", hidden: true })] : [];
  });
  const [row] = turned;
  if (!row) return 0;
  await write(faction, [...rows, ...turned], { row });
  return deeds.reduce((total, deed) => total + deed.value, 0);
}

/**
 * Write the Judge's list of deeds to watch for.
 * @param {Ledger} faction
 * @param {(deeds: Deed[]) => Deed[]} change the list after it
 * @returns {Promise<void>}
 */
export async function writeDeeds(faction, change) {
  if (isJudge()) await faction.update({ "system.deeds": change(faction.toObject().system.deeds) });
}
