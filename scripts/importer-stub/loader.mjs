// @ts-check
/* global game, console */
/**
 * Loads the importer, its code and its data, the first time something asks for
 * it. The one file that may name it: a browser that opens no import surface and
 * runs no repair fetches neither.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { progressBar } from "../lib/progress.mjs";

/** @typedef {Record<string, (...args: unknown[]) => unknown>} ImporterApi */
/** @typedef {{api: ImporterApi, pending: string[], module: typeof import("../importer/module.mjs")}} Importer `pending` are the books this seat remembers and could not reopen by itself, emptied once a Judge is shown them */

/** @type {Promise<Importer> | null} */
let loading = null;

/** @type {Importer | null} */
let started = null;

/** The importer, or null while nothing has asked for it. */
export const importerHere = () => started;

/** @returns {Promise<Importer>} */
async function start() {
  const bar = progressBar(game.i18n.localize("ACKS-IMPORTER.ui.starting"), 1);
  try {
    const module = await import("../importer/module.mjs");
    const { api, pending } = await module.startImporter();
    const importer = { module, pending, api: /** @type {ImporterApi} */ (/** @type {unknown} */ (api)) };
    started = importer;
    return importer;
  } finally {
    bar.finish();
  }
}

/**
 * The importer, loaded and started once. A load that fails is told, and tried
 * again by the next ask.
 * @returns {Promise<Importer>}
 */
export function loadImporter() {
  loading ??= start().catch((/** @type {unknown} */ error) => {
    loading = null;
    console.error(`${MODULE_ID} | the importer could not be loaded`, error);
    notifyFault("error", `${MODULE_ID} | ${game.i18n.localize("ACKS-IMPORTER.ui.startFailed")}`);
    throw error;
  });
  return loading;
}

/** The repair of old list marks, which needs none of the importer's data. */
export const loadMarksRepair = () => import("../importer/marks-repair.mjs");
