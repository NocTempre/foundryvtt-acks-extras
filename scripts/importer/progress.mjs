/**
 * Progress bars for the jobs that take long enough to look hung.
 *
 * A whole-book import runs for minutes, and Foundry's progress notification
 * (one line, non-modal) is the shape for "N of M". Its raw API leaves a bar
 * never taken to pct 1 on screen for the session, and `update()` on a
 * dismissed notification throws. Callers get this wrapper instead:
 *   • it counts: pass the total once, then step;
 *   • every call is failure-tolerant, so no progress bar breaks an import;
 *   • finish() is idempotent and belongs in a `finally`, so an import that
 *     throws still clears its bar;
 *   • the bar is not echoed to the console; a run logs its start and finish at
 *     debug.
 *
 * Every running bar is also on one list, outermost first, that a window follows
 * with `onProgress`.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";

/** @typedef {{label: string, total: number, n: number, detail: string, started: number}} ProgressJob */
/** @typedef {{step: (detail?: string) => number, note: (detail?: string) => void, finish: (message?: string) => void}} ProgressBar */

/** @type {ProgressJob[]} */
const jobs = [];
/** @type {Set<(running: readonly ProgressJob[]) => void>} */
const listeners = new Set();

/** Hands every listener the running jobs; one that throws is logged and never stops an import. */
export function publishProgress() {
  for (const fn of listeners) {
    try {
      fn(jobs);
    } catch (error) {
      console.warn(`${MODULE_ID} | a progress listener failed`, error);
    }
  }
}

/**
 * Follows the running jobs, outermost first; returns the call that stops it.
 * @param {(running: readonly ProgressJob[]) => void} fn
 * @returns {() => void}
 */
export function onProgress(fn) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * How each step of the import chain last went on this seat, by step key.
 * @type {Map<string, {state: "running"|"done"|"failed", message: string}>}
 */
export const stepOutcomes = new Map();

/**
 * What the run left unread, as said to the Judge, for the line a finished run leaves in the window.
 * @type {string[]}
 */
export const runNotes = [];

/**
 * The entries the run could not write, by cookbook id, for the count a finished run gives.
 * @type {Set<string>}
 */
export const runLost = new Set();

/**
 * Runs one step of the chain, marking it running, then done or failed; a throw is passed on.
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function markingStep(key, fn) {
  /**
   * @param {"running"|"done"|"failed"} state
   * @param {string} [message]
   * @returns {void}
   */
  const mark = (state, message = "") => {
    stepOutcomes.set(key, { state, message });
    publishProgress();
  };
  mark("running");
  try {
    const result = await fn();
    mark("done");
    return result;
  } catch (error) {
    mark("failed", error instanceof Error ? error.message : String(error));
    throw error;
  }
}

/**
 * Starts a progress bar for one job and returns its `step`, `note` and `finish` controls.
 * @param {string} label   localized job name, shown for the whole run
 * @param {number} [total] units of work; 0 means "unknown", and the bar then
 *                         reports activity without a fraction it cannot honour
 * @param {{toast?: boolean}} [opts] `toast: false` lists the job for the window and raises no notification
 * @returns {ProgressBar}
 */
export function progressBar(label, total = 0, { toast = true } = {}) {
  let bar = null;
  try {
    if (toast) bar = ui.notifications?.info?.(label, { progress: true, console: false }) ?? null;
  } catch (error) {
    console.warn(`${MODULE_ID} | progress bar unavailable — the job still runs`, error);
  }
  let n = 0;
  let finished = false;
  const job = { label, total, n: 0, detail: "", started: Date.now() };
  jobs.push(job);
  publishProgress();
  /**
   * @param {string} [detail]
   * @returns {void}
   */
  const tell = (detail) => {
    if (finished) return;
    Object.assign(job, { n: total ? Math.min(n, total) : n, detail: detail ?? "" });
    publishProgress();
  };
  console.debug(`${MODULE_ID} | ${label}: started${total ? ` (${total})` : ""}`);

  const paint = (message, pct) => {
    if (!bar?.update) return;
    try {
      bar.update({ pct, message });
    } catch (error) {
      // Dismissed mid-run (or a core that dislikes the update): stop trying.
      bar = null;
      console.warn(`${MODULE_ID} | progress bar closed early — the job still runs`, error);
    }
  };
  const line = (detail) => `${label}${total ? ` ${Math.min(n, total)}/${total}` : ""}${detail ? ` — ${detail}` : ""}`;
  const fraction = () => (total ? Math.min(1, n / total) : 0);

  return {
    /** Advance one unit; `detail` names the entry it covers. */
    step(detail) {
      n++;
      paint(line(detail), fraction());
      tell(detail);
      return n;
    },
    /** Repaint without advancing — for a long stage before the count starts. */
    note(detail) {
      paint(line(detail), fraction());
      tell(detail);
    },
    /** Take the bar to 100% so it clears. Safe to call twice. */
    finish(message) {
      paint(message ?? label, 1);
      if (finished) return;
      finished = true;
      jobs.splice(jobs.indexOf(job), 1);
      publishProgress();
      console.debug(`${MODULE_ID} | ${label}: finished${total ? ` ${Math.min(n, total)}/${total}` : ` after ${n}`}`);
    },
  };
}

/**
 * Yields `[id, entry]` rows under a progress bar that names each one as it is
 * reached. The bar clears when the loop ends, breaks or throws; no rows, no bar.
 * @template {[string, {name?: string} | null | undefined]} T
 * @param {string} what  the kind of thing, for "Importing {what}…"
 * @param {Iterable<T>} rows
 * @returns {Generator<T>}
 * @yields {T}
 */
export function* counted(what, rows) {
  const list = [...rows];
  if (!list.length) return;
  const bar = progressBar(game.i18n.format(`${LANG_PREFIX}.ui.progressEntries`, { what }), list.length);
  try {
    for (const row of list) {
      bar.step(row[1]?.name ?? row[0]);
      yield row;
    }
  } finally {
    bar.finish();
  }
}

/**
 * `counted` over documents, each named as it is reached.
 * @template {{uuid: string, name?: string}} T
 * @param {string} what
 * @param {T[]} docs
 * @returns {Generator<T>}
 * @yields {T}
 */
export function* countedDocs(what, docs) {
  for (const [, doc] of counted(what, docs.map((d) => /** @type {[string, T]} */ ([d.uuid, d])))) yield doc;
}
