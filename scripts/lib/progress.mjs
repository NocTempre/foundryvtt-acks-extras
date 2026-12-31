// @ts-check
/**
 * Progress bars for the jobs that take long enough to look hung, over
 * Foundry's progress notification. No bar breaks the job it counts, `finish`
 * belongs in a `finally`, and every running bar is on one list a window
 * follows with `onProgress`.
 */
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{label: string, total: number, n: number, detail: string, started: number, chain: boolean}} ProgressJob */
/** @typedef {{step: (detail?: string) => number, note: (detail?: string) => void, finish: (message?: string) => void}} ProgressBar */

/** @type {ProgressJob[]} */
const jobs = [];

/** @type {Set<(running: readonly ProgressJob[]) => void>} */
const listeners = new Set();

/**
 * The running bars' own say over their notice: taken down while an import waits, and put up again.
 * @type {Set<(shown: boolean) => void>}
 */
const bars = new Set();

/**
 * Shows or takes down the notices of every running bar; the jobs stay listed.
 * @param {boolean} shown
 * @returns {void}
 */
export function showBars(shown) {
  for (const show of bars) show(shown);
}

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

/** Foundry's notifications, absent before the interface is drawn. */
const notices = () => /** @type {{info?: (message: string, options: object) => {update?: (change: {pct: number, message: string}) => void}|undefined, remove?: (notice: object) => void}|undefined} */ (ui.notifications);

/**
 * Starts a progress bar for one job and returns its `step`, `note` and `finish` controls.
 * @param {string} label   localized job name, shown for the whole run
 * @param {number} [total] units of work; 0 means "unknown", and the bar then
 *                         reports activity without a fraction it cannot honour
 * @param {{toast?: boolean, chain?: boolean}} [opts] `toast: false` lists the job for the window and raises no notification;
 *   `chain` marks the job that counts the steps of a whole import
 * @returns {ProgressBar}
 */
export function progressBar(label, total = 0, { toast = true, chain = false } = {}) {
  /** @type {{update?: (change: {pct: number, message: string}) => void}|null} */
  let bar = null;
  const show = (/** @type {boolean} */ shown) => {
    try {
      if (!shown) {
        if (bar) notices()?.remove?.(bar);
        bar = null;
      } else if (toast) bar ??= notices()?.info?.(label, { progress: true, console: false }) ?? null;
    } catch (error) {
      console.warn(`${MODULE_ID} | progress bar unavailable — the job still runs`, error);
    }
  };
  show(true);
  bars.add(show);
  let n = 0;
  let finished = false;
  const job = { label, total, n: 0, detail: "", started: Date.now(), chain };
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

  /** @type {(message: string, pct: number) => void} */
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
  /** @type {(detail?: string) => string} */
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
      bars.delete(show);
      jobs.splice(jobs.indexOf(job), 1);
      publishProgress();
      console.debug(`${MODULE_ID} | ${label}: finished${total ? ` ${Math.min(n, total)}/${total}` : ` after ${n}`}`);
    },
  };
}
