/**
 * What an import run says of itself while it goes: how each step went, what it
 * left unread and could not write, and its rows counted under a progress bar
 * (`lib/progress.mjs`), which clears when the loop ends however it ends.
 */
import { progressBar, publishProgress } from "../lib/progress.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { ImportStopped, pausePoint } from "./import-run.mjs";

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
    if (error instanceof ImportStopped) stepOutcomes.delete(key);
    else mark("failed", error instanceof Error ? error.message : String(error));
    throw error;
  }
}

/**
 * Yields `[id, entry]` rows under a progress bar that names each one as it is
 * reached, an import waiting between them where it is paused. The bar clears
 * when the loop ends, breaks or throws; no rows, no bar.
 * @template {[string, {name?: string} | null | undefined]} T
 * @param {string} what  the kind of thing, for "Importing {what}…"
 * @param {Iterable<T>} rows
 * @param {() => Promise<unknown>} [before] as `pausePoint` takes it
 * @returns {AsyncGenerator<T>}
 * @yields {T}
 */
export async function* counted(what, rows, before) {
  const list = [...rows];
  if (!list.length) return;
  const bar = progressBar(game.i18n.format(`${LANG_PREFIX}.ui.progressEntries`, { what }), list.length);
  try {
    for (const row of list) {
      await pausePoint(before);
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
 * @returns {AsyncGenerator<T>}
 * @yields {T}
 */
export async function* countedDocs(what, docs) {
  for await (const [, doc] of counted(what, docs.map((d) => /** @type {[string, T]} */ ([d.uuid, d])))) yield doc;
}
