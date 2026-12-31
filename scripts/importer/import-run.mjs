// @ts-check
/* global console, foundry, game */
/**
 * The import under way on this seat, and what pauses, stops and saves it. An
 * import waits only between entries (`pausePoint`), so nothing is half made
 * when it stands still; what a closed browser leaves half made carries a mark
 * (`unfinished`) until its last write.
 */
import { makeLoc, unset } from "../lib/util.mjs";
import { publishProgress, showBars } from "../lib/progress.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { importHolder, savedImport, saveImport } from "../lib/saved-import.mjs";
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { lostEntries } from "./blank-reads.mjs";

/** @typedef {import("../lib/saved-import.mjs").SavedImport} SavedImport */
/** @typedef {import("../lib/saved-import.mjs").OwedRow} OwedRow */
/** @typedef {{id: string, pack: string|null, documentName: string, flags: Record<string, {cookbook?: {unfinished?: boolean|string}}|undefined>}} Marked */
/** @typedef {{saved: SavedImport, state: "running"|"pausing"|"paused"|"stopping", workers: number, waiting: number, since: number, dirty: boolean, savedAt: number, gate: Promise<void>, open: () => void, claiming: boolean, taken: boolean}} Live */

const loc = makeLoc(LANG_PREFIX);

/** The least time between two saves made for what is owed alone, in milliseconds. */
const SAVE_EVERY = 5000;

/** How long a window that takes an import over waits for the one it takes it from to finish the entries in hand, in milliseconds. */
const TAKE_OVER = 1500;

let seatId = "";

/** This open window, told apart from a second tab of the same Judge. */
const seat = () => (seatId ||= foundry.utils.randomID());

/** How many finished documents lose their mark in one write. */
const CLEAR_CHUNK = 50;

/** The flag of a document whose last write has not landed. */
export const UNFINISHED = `flags.${MODULE_ID}.cookbook.unfinished`;

/** Thrown at a pause point once the Judge stops the import; every loop lets it through. */
export class ImportStopped extends Error {
  constructor() {
    super("the import was stopped");
    this.name = "ImportStopped";
  }
}

/** @type {Live | null} */
let live = null;

/**
 * The documents made in this run whose mark still stands, by uuid or id.
 * @type {Set<Marked>}
 */
const inHand = new Set();

/**
 * The finished documents whose mark goes with the next clearing write.
 * @type {Set<Marked>}
 */
const finishedDocs = new Set();

/** The saved form of the import under way on this seat, or null. */
export const liveRun = () => live?.saved ?? null;

/** Whether an import runs or waits on this seat. */
export const runStands = () => live !== null;

/** The import this seat may not start another beside: its own, or the one the world holds. */
export const standingRun = () => live?.saved ?? savedImport();

/**
 * A row of what the import owes as one key, so it is held once.
 * @type {(row: OwedRow) => string}
 */
const owedKey = ({ what, id, book, step, field = "", creature = "" }) => [what, book, id || step, field, creature].join("|");

/**
 * What was noted as owed since `notingOwed`, by key.
 * @type {Set<string>}
 */
const noted = new Set();

/** Writes the import under way as it stands. A run another Judge took over is theirs to write. */
async function save() {
  if (!live || live.taken) return;
  live.dirty = false;
  live.savedAt = Date.now();
  live.saved.lost = [...new Set([...live.saved.lost, ...lostEntries()])];
  await saveImport({ ...live.saved, ran: ranFor(live) });
}

/** @type {(run: Live) => number} */
const ranFor = (run) => run.saved.ran + (run.since ? Date.now() - run.since : 0);

/**
 * Gives a run a new gate its waiting loops stand at.
 * @type {(run: Live) => void}
 */
function shutGate(run) {
  run.gate = new Promise((resolve) => {
    run.open = () => {
      resolve();
    };
  });
}

/**
 * Takes the mark off the documents that got their last write.
 * @returns {Promise<void>}
 */
async function clearFinished() {
  /** @type {Map<string, Marked[]>} */
  const shelves = new Map();
  for (const doc of finishedDocs) {
    const key = `${doc.documentName}|${doc.pack ?? ""}`;
    shelves.set(key, [...(shelves.get(key) ?? []), doc]);
  }
  finishedDocs.clear();
  for (const docs of shelves.values()) {
    const [{ documentName, pack }] = /** @type {[Marked, ...Marked[]]} */ (docs);
    const cls = /** @type {{updateDocuments: (rows: object[], options: object) => Promise<unknown>}} */ (/** @type {unknown} */ (foundry.utils.getDocumentClass(/** @type {"Actor"} */ (documentName))));
    await cls.updateDocuments(docs.map(({ id }) => ({ _id: id, [UNFINISHED]: unset() })), pack ? { pack } : {}).catch((/** @type {unknown} */ error) => {
      console.warn(`${MODULE_ID} | the unfinished mark could not be taken off ${docs.length} document(s)`, error);
    });
  }
}

/** Takes the mark off every document of the step just ended: one whose build threw stands as that build left it. */
export async function settleStep() {
  for (const doc of inHand) finishedDocs.add(doc);
  inHand.clear();
  await clearFinished();
}

/**
 * The entries whose next document takes later writes.
 * @type {Set<unknown>}
 */
const written = new Set();

/**
 * Says the next document made of entry `id` takes later writes, where its maker does not say so itself.
 * @param {unknown} id
 */
export function takesLaterWrites(id) {
  if (live) written.add(id);
}

/**
 * The creation data of a document that takes later writes, marked until `finished`; as it came outside a run. A
 * document marked `true` is made again when its making was cut off; one marked with a word is whole but for the part
 * its own step fills by that word.
 * @template {object} T
 * @param {T} data
 * @param {boolean|string} mark
 * @returns {T}
 */
export function markedUnfinished(data, mark) {
  if (!live) return data;
  const flags = /** @type {{flags?: Record<string, {cookbook?: {id?: string}}>}} */ (data).flags ?? {};
  const own = flags[MODULE_ID] ?? {};
  const unfinished = mark || written.delete(own.cookbook?.id);
  return own.cookbook && unfinished ? { ...data, flags: { ...flags, [MODULE_ID]: { ...own, cookbook: { ...own.cookbook, unfinished } } } } : data;
}

/**
 * Holds a marked document as this run's own, and returns it.
 * @template T
 * @param {T} doc
 * @returns {T}
 */
export function heldUnfinished(doc) {
  const made = /** @type {Marked | null} */ (/** @type {unknown} */ (doc));
  if (made && isUnfinished(made) === true) inHand.add(made);
  return doc;
}

/**
 * The mark of a document that still waits for its last write, else false.
 * @param {unknown} doc
 */
export const isUnfinished = (doc) => /** @type {Marked | null} */ (doc)?.flags?.[MODULE_ID]?.cookbook?.unfinished ?? false;

/**
 * What the last write of a marked document adds to its change; nothing for any other.
 * @param {unknown} doc
 */
export function finishingPatch(doc) {
  if (!isUnfinished(doc)) return {};
  inHand.delete(/** @type {Marked} */ (doc));
  return { [UNFINISHED]: unset() };
}

/**
 * Says a document got its last write, and returns it; the mark goes with the next clearing write, or here where enough wait.
 * @template T
 * @param {T} doc
 * @returns {Promise<T>}
 */
export async function finished(doc) {
  const made = /** @type {Marked} */ (/** @type {unknown} */ (doc));
  if (isUnfinished(made)) {
    inHand.delete(made);
    finishedDocs.add(made);
    if (finishedDocs.size >= CLEAR_CHUNK) await clearFinished();
  }
  return doc;
}

/** @type {(run: Live) => boolean} */
const pausing = (run) => run === live && run.state === "pausing";

/**
 * Says a run stands still, once every loop of it waits.
 * @param {Live} run
 */
async function standStill(run) {
  if (!pausing(run) || run.waiting < run.workers) return;
  run.saved.ran = ranFor(run);
  run.since = 0;
  run.saved.state = "paused";
  await clearFinished();
  await save();
  if (!pausing(run)) return;
  run.state = "paused";
  showBars(false);
  publishProgress();
}

/**
 * Where an import may wait: awaited between entries, outside whatever catches one entry's failure. Returns at once
 * outside a run and in one nobody paused; throws `ImportStopped` once the Judge stops it.
 * @param {() => Promise<unknown>} [before] what the loop holds unwritten, written before it waits or ends
 * @returns {Promise<void>}
 */
export async function pausePoint(before) {
  const run = live;
  if (!run) return;
  if (run.state === "running") {
    if (run.dirty && Date.now() - run.savedAt > SAVE_EVERY) await save();
    return;
  }
  await before?.();
  if (run.state === "pausing" || run.state === "paused") {
    run.waiting++;
    await standStill(run);
    await run.gate;
    run.waiting--;
  }
  if (run.state === "stopping") throw new ImportStopped();
}

/**
 * Says `n` loops share the work, so the run stands still only when each waits. Returns the call each makes as it ends.
 * @param {number} n
 * @returns {() => void}
 */
export function sharedBy(n) {
  const run = live;
  if (!run) return () => undefined;
  run.workers = n;
  let left = n;
  return () => {
    left--;
    run.workers = Math.max(1, left);
    if (left > 0) void standStill(run);
  };
}

/**
 * Asks the import to wait at its next pause points.
 * @returns {void}
 */
export function pauseRun() {
  if (live?.state !== "running") return;
  live.state = "pausing";
  shutGate(live);
  publishProgress();
}

/**
 * Lets a run that waits on this seat go on from its next entry.
 * @returns {Promise<void>}
 */
export async function resumeLive() {
  if (live?.state !== "paused") return;
  live.state = "running";
  live.since = Date.now();
  live.saved.state = "running";
  showBars(true);
  const run = live;
  await save();
  run.open();
  publishProgress();
}

/** Ends a run that waits on this seat; what it made stays. */
export function stopLive() {
  if (live?.state !== "paused") return;
  live.state = "stopping";
  live.open();
  publishProgress();
}

/**
 * Lets go of a run the world says another window holds, or that was ended elsewhere: its loops end, and nothing is saved.
 * @returns {void}
 */
export function followSavedRun() {
  if (!live || live.taken || live.claiming) return;
  const saved = savedImport();
  if (saved?.id === live.saved.id && saved.seat === seat()) return;
  if (!live.savedAt) return;
  live.taken = true;
  live.state = "stopping";
  live.open();
}

/**
 * Takes the import another Judge runs, and holds it paused as this Judge's own; theirs ends at its next entry.
 * @returns {Promise<void>}
 */
export async function pauseElsewhere() {
  const saved = savedImport();
  if (live || !saved) return;
  await saveImport({ ...saved, state: "paused", user: game.user.id, seat: "" });
}

/**
 * Waits until the window an import is taken from has let go. Of two that take it at once, the one the world names last keeps it.
 * @param {Live} run
 * @returns {Promise<void>}
 */
async function claim(run) {
  run.claiming = true;
  await save();
  await new Promise((resolve) => {
    setTimeout(resolve, TAKE_OVER);
  });
  run.claiming = false;
  followSavedRun();
  if (run.taken) throw new ImportStopped();
}

/**
 * Lets go of a run that ended, and empties the saved import where it is still this seat's.
 * @param {Live} run
 * @returns {Promise<void>}
 */
async function end(run) {
  live = null;
  showBars(true);
  ended = ranFor(run);
  if (!run.taken) await saveImport(null);
  publishProgress();
  await workBetween();
}

/**
 * Runs `work` as this seat's one import. The saved import is emptied when it ends, by itself or by a stop, and stands
 * where another Judge took it over.
 * @template T
 * @param {SavedImport} saved
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function asRun(saved, work) {
  if (live) throw new Error(`${MODULE_ID} | an import already runs`);
  const run = /** @type {Live} */ ({ saved: { ...saved, state: "running", user: game.user.id, seat: seat() }, state: "running", workers: 1, waiting: 0, since: Date.now(), dirty: false, savedAt: 0, claiming: false, taken: false, gate: Promise.resolve(), open: () => undefined });
  live = run;
  try {
    await (saved.seat === undefined || saved.seat === seat() ? save() : claim(run));
    return await work();
  } finally {
    await settleStep();
    await end(run);
  }
}

/**
 * Notes the step the import goes into, and saves.
 * @param {string} key
 * @returns {Promise<void>}
 */
export async function enterStep(key) {
  if (!live) return;
  live.saved.step = key;
  await save();
}

/**
 * Notes a step as gone through, with its message where it failed.
 * @param {string} key
 * @param {string} [failure]
 * @returns {Promise<void>}
 */
export async function leaveStep(key, failure) {
  await settleStep();
  if (!live) return;
  const { saved } = live;
  if (!saved.done.includes(key)) saved.done.push(key);
  const failed = Object.entries(saved.failed).filter(([other]) => other !== key);
  saved.failed = Object.fromEntries(failure === undefined ? failed : [...failed, [key, failure]]);
}

/**
 * Notes something the import could not write, for the resumed import to fill; nothing outside a run.
 * @param {Omit<OwedRow, "step">} row
 * @returns {void}
 */
export function noteOwed(row) {
  if (!live) return;
  const { saved } = live;
  const owing = { ...row, step: saved.step };
  noted.add(owedKey(owing));
  if (saved.owed.some((held) => owedKey(held) === owedKey(owing))) return;
  saved.owed.push(owing);
  live.dirty = true;
}

/**
 * Starts a count of what is noted as owed from here on.
 * @returns {(row: OwedRow) => boolean} whether a row was noted since
 */
export function notingOwed() {
  noted.clear();
  return (row) => noted.has(owedKey(row));
}

/**
 * Takes rows off what the import owes.
 * @param {OwedRow[]} rows
 */
export function dropOwed(rows) {
  if (!live) return;
  const gone = new Set(rows.map((row) => owedKey(row)));
  live.saved.owed = live.saved.owed.filter((row) => !gone.has(owedKey(row)));
  live.dirty = true;
}

/**
 * What was asked for while the import worked, done where no step does.
 * @type {(() => Promise<unknown>)[]}
 */
const between = [];

/**
 * Does a piece of work of the Judge's asking between two steps of the import, or now where none stands.
 * @param {() => Promise<unknown>} job
 * @returns {Promise<unknown>}
 */
export async function betweenSteps(job) {
  if (!live) return job();
  between.push(job);
  return null;
}

/** Does what `betweenSteps` kept, in the order it came. */
export async function workBetween() {
  for (const job of between.splice(0)) await job();
}

/** Notes the question about edited rules tables as answered. */
export function heldTablesAnswered() {
  if (!live) return;
  live.saved.heldAsked = true;
  live.dirty = true;
}

/**
 * What the window shows of the import that stands: this seat's own, or the one the world holds.
 * @returns {{state: "running"|"pausing"|"paused"|"stopping"|"elsewhere", own: boolean, here: boolean, who: string, step: string, at: number, total: number, ran: number}|null}
 */
export function runView() {
  const saved = standingRun();
  if (!saved) return null;
  const { own, online, name } = importHolder(saved);
  const step = saved.steps.includes(saved.step) ? saved.step : saved.steps[0] ?? "";
  const here = live !== null;
  // A run saved as running on a seat that runs nothing was cut off by a reload.
  const cutOff = own || !online ? "paused" : "elsewhere";
  const state = live?.state ?? cutOff;
  return {
    state, own, here, who: name, step,
    at: saved.steps.indexOf(step) + 1, total: saved.steps.length, ran: live ? ranFor(live) : saved.ran,
  };
}

/**
 * How long the last import of this seat ran, pauses left out, in milliseconds.
 * @type {number | null}
 */
let ended = null;

/** How long the import that just ended ran, asked once; null where none did. */
export function takeRan() {
  const ran = ended;
  ended = null;
  return ran;
}

/**
 * A call as a macro makes it: an import that is stopped ends it quietly.
 * @template T
 * @param {() => Promise<T>} run
 * @returns {Promise<T | null>}
 */
export async function untilStopped(run) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ImportStopped) return null;
    throw error;
  }
}

/** The importer's own api, by the guarded one that stands for it. */
const unguarded = /** @type {WeakMap<object, object>} */ (new WeakMap());

/**
 * The importer's own calls, as a run makes them.
 * @param {unknown} api
 */
export const rawApi = (api) => unguarded.get(/** @type {object} */ (api)) ?? api;

/** The calls that write the library, none of which may run beside an import. */
// ratchet-ok: the names of the importer's own calls, no words of a book
const WRITES = /^(?:import(?!Ability$)|cookbook(?:Import|Update|Reimport|Fill|Prune|Remove)|reimportEverything$|runRebuildPick$|clearUnused$|applyStats$|restoreMissing$)/u;

/**
 * Whether an import stands in the way of another; the Judge is told where.
 * @returns {boolean}
 */
export function refusedByRun() {
  const view = runView();
  if (!view) return false;
  const key = view.state === "elsewhere" ? "run.refusedElsewhere" : "run.refused";
  notifyGuidance("warn", `${MODULE_ID} | ${loc(key, { who: view.who })}`);
  return true;
}

/**
 * Puts a guard before every call of the importer's api that writes the library: it is refused while an import stands.
 * @template {object} T
 * @param {T} api
 * @returns {T} the same api
 */
export function guardedApi(api) {
  unguarded.set(api, { ...api });
  const calls = /** @type {[string, (...given: unknown[]) => unknown][]} */ (Object.entries(api).filter(([name, fn]) => typeof fn === "function" && WRITES.test(name)));
  return Object.assign(api, Object.fromEntries(calls.map(([name, fn]) => [name, (/** @type {unknown[]} */ ...args) => (refusedByRun() ? Promise.resolve(null) : fn(...args))])));
}
