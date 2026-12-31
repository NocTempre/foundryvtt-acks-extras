// @ts-check
/**
 * What an adventure's import fills in while it runs, by the adventure it runs for.
 */
import { MODULE_ID } from "./constants.mjs";

/**
 * The runs `importFill` waits on, by the token it carries in the import's
 * options: core hands the options to both hooks and returns nothing a caller
 * could read the fill's outcome from, so the outcome travels here.
 */
const runs = new Map();

/** The run an import's options name, or undefined. */
export const runOf = (/** @type {*} */ options) => runs.get(options?.[MODULE_ID]?.run);

/**
 * Settle the run an import's options name, once.
 * @param {*} options
 * @param {*} outcome
 */
export function settleRun(options, outcome) {
  const run = runOf(options);
  if (!run || run.settled) return;
  run.settled = true;
  run.resolve(outcome);
}

/** What a run reports of an import that created nothing. */
export const NOTHING = Object.freeze({ added: 0, held: 0, shelved: 0, skipped: 0, scenes: [] });

/**
 * One import of a book's Adventure, narrowed (`fill`: `roots`, `followHeld`;
 * see `fillPlan`), run through core's own `Adventure#import` and the hooks
 * above. Resolves once the mirrors, thumbnails, link pass and controls pass of
 * what it made have run, and always resolves: a fill the hook refuses or
 * cancels settles it with `refused`.
 * @param {Adventure} adventure a book's Adventure on its shelf
 * @param {{roots?: string[], followHeld?: boolean}} fill
 * @returns {Promise<{added: number, held: number, shelved: number, skipped: number, scenes: string[], refused?: string}>}
 *   `scenes` are the world ids of the maps the fill made or found held
 */
export async function importFill(adventure, fill) {
  const token = foundry.utils.randomID();
  const run = { settled: false, started: false, resolve: null };
  const done = new Promise((resolve) => { run.resolve = /** @type {*} */ (resolve); });
  runs.set(token, run);
  try {
    await adventure.import(/** @type {*} */ ({ dialog: false, [MODULE_ID]: { ...fill, run: token } }));
    // A hook that refused never reached `importAdventure`.
    if (!run.started) settleRun({ [MODULE_ID]: { run: token } }, { ...NOTHING, refused: "notRun" });
    return await done;
  } finally {
    runs.delete(token);
  }
}
