/* global game, Hooks, ui, console, foundry */
/**
 * A book's Adventure's import, steered: an import adds what this world is
 * missing and writes to nothing it holds. Core's own import runs; this only
 * waits for the library before it, narrows what it was handed, and only for
 * an Adventure carrying one of `ADVENTURE_KINDS`: a book's. Every other
 * Adventure imports as core imports it. The arithmetic is
 * `adventure-binding.mjs`; the step that writes the Adventure is
 * `importing/adventure-maps.mjs` (`ensureBookAdventure`).
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { sceneThumb } from "../battlemap/scene-thumb.mjs";
import { mirrorCreatedLinks } from "../location/scene-link.mjs";
import { LIBRARY_TYPES, byCookbookId, cookbookId, libraryActors, libraryCold, loadLibrary } from "../lib/library.mjs";
import {
  ADVENTURE_TYPE, ADVENTURE_KINDS, BOOK_ADVENTURE_KIND, fillPlan, includedKeys, applyFill, refsOf, currentActors,
} from "./adventure-binding.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { wrapDocumentMethod } from "../lib/document-wrap.mjs";

/** The cookbook kind an Adventure carries, or "". */
const kindOf = (adventure) => String(adventure?.flags?.[MODULE_ID]?.cookbook?.kind ?? "");

/** Whether this Adventure is one the importer wrote, of a kind the hooks steer. */
export const isCookbookAdventure = (adventure) => ADVENTURE_KINDS.includes(kindOf(adventure));

/**
 * A directory card with no picture reads as a scene that failed. Core draws
 * one at creation only when a canvas is up, so it is drawn here (`sceneThumb`)
 * and allowed to fail: the picture is already uploaded either way.
 */
export async function ensureSceneThumb(scene) {
  if (!scene || scene.thumb) return;
  const map = /** @type {import("../battlemap/scene-thumb.mjs").SceneLike} */ (scene);
  /** @type {string | null} */
  let thumb = null;
  try {
    thumb = await sceneThumb(map);
  } catch (error) {
    console.warn(`${MODULE_ID} | no preview drawn for ${scene.name}`, error);
  }
  if (thumb) await scene.update({ thumb });
}

/** Each import's fill report, keyed by the options object core hands to both hooks. */
const reports = new WeakMap();

/** The world collections an Adventure's documents are twinned in. */
const TWIN_TYPES = ["Actor", "Scene", "RollTable", "JournalEntry", "Item"];

/**
 * This world, as the fill asks about it. Twins are indexed once per import,
 * by cookbook id, over the collections an Adventure carries; a folder's twin
 * is found by type, name and parent. A library document is looked up
 * synchronously, in a library this import has loaded whole first (`loadLibrary`).
 */
function worldLookups() {
  const twins = new Map();
  for (const type of TWIN_TYPES) {
    for (const doc of game.collections.get(type) ?? []) {
      const id = cookbookId(doc);
      if (!id || doc.flags?.[MODULE_ID]?.templatePart) continue;
      const key = `${type}|${id}`;
      if (!twins.has(key)) twins.set(key, doc.id);
    }
  }
  return {
    has: (type, id) => game.collections.get(type)?.has(id) ?? false,
    twinOf: (type, data, parentId = null) => {
      if (type === "Folder") {
        return game.folders.find((f) => f.type === data.type && f.name === data.name && (f.folder?.id ?? null) === parentId)?.id ?? null;
      }
      return twins.get(`${type}|${cookbookId(data)}`) ?? null;
    },
    shelfOf: (type, data) => byCookbookId(type, cookbookId(data))?.uuid ?? null,
    worldRefs: (type, id) => {
      const doc = game.collections.get(type)?.get(id);
      return doc ? refsOf(type, doc.toObject()) : [];
    },
    regionsOf: (scene, worldId) => {
      const world = game.scenes.get(worldId);
      const out = new Map();
      for (const region of scene.regions ?? []) {
        const place = region.flags?.[MODULE_ID]?.cookbook?.place;
        const twin = place ? world?.regions.find((r) => r.getFlag(MODULE_ID, "cookbook")?.place === place) : null;
        out.set(`Scene.${scene._id}.Region.${region._id}`, twin ? twin.uuid : "");
      }
      return out;
    },
  };
}

/** The library's own document of an actor an Adventure carries: the one it was copied from, else the one of its cookbook id. */
function shelfLookup() {
  /** @typedef {{uuid: string, pack?: string|null, _stats?: {modifiedTime?: number|null}, toObject: () => object}} Shelved */
  const shelved = new Map(/** @type {Shelved[]} */ (/** @type {unknown} */ (libraryActors())).filter((doc) => doc.pack).map((doc) => [doc.uuid, doc]));
  return (/** @type {import("./adventure-binding.mjs").CarriedActor} */ actor) => shelved.get(actor._stats?.compendiumSource ?? "") ?? shelved.get(String(byCookbookId("Actor", cookbookId(actor), { original: true })?.uuid)) ?? null;
}

/**
 * The fill against this world, applied to core's lists in place. Synchronous
 * by necessity: core does not await the hook, so a promise here would leave
 * its lists whole and send the import into its overwrite.
 */
function fillImport(adventure, toCreate, toUpdate, fill = null) {
  const src = adventure.toObject();
  /** @type {Record<string, object[]>} */
  const content = {};
  for (const [field, cls] of Object.entries(foundry.utils.getDocumentClass(ADVENTURE_TYPE).contentFields)) {
    if (src[field]?.length) content[cls.documentName] = src[field];
  }
  const written = Number(src.flags?.[MODULE_ID]?.cookbook?.writtenAt);
  if (content.Actor && written) content.Actor = currentActors(/** @type {import("./adventure-binding.mjs").CarriedActor[]} */ (content.Actor), written, shelfLookup());
  const book = kindOf(adventure) === BOOK_ADVENTURE_KIND;
  // `struck` is the Set of Scene ids a Judge deleted since the fill was asked; an empty roots list stays a narrowed fill.
  const roots = book && Array.isArray(fill?.roots) ? fill.roots.filter((k) => !fill.struck?.has(k.slice("Scene.".length))) : null;
  const plan = fillPlan({
    content, book, roots, followHeld: fill?.followHeld !== false, included: includedKeys(toCreate, toUpdate), ...worldLookups(),
  });
  applyFill(toCreate, toUpdate, plan.create);
  return plan;
}

/**
 * The runs `importFill` waits on, by the token it carries in the import's
 * options: core hands the options to both hooks and returns nothing a caller
 * could read the fill's outcome from, so the outcome travels here.
 */
const runs = new Map();

/** The run an import's options name, or undefined. */
const runOf = (options) => runs.get(options?.[MODULE_ID]?.run);

/** Settle the run an import's options name, once. */
function settleRun(options, outcome) {
  const run = runOf(options);
  if (!run || run.settled) return;
  run.settled = true;
  run.resolve(outcome);
}

/** What a run reports of an import that created nothing. */
const NOTHING = Object.freeze({ added: 0, held: 0, shelved: 0, skipped: 0, scenes: [] });

/**
 * `Adventure#_getSheetClass`, wrapped: a cookbook Adventure's window is core's own ApplicationV2 importer, unless its own
 * sheet was picked by hand. Core makes that window for every import, shown or not, and its default is the deprecated one.
 * @this {Adventure}
 * @param {() => unknown} wrapped
 */
function currentWindow(wrapped) {
  if (!isCookbookAdventure(this) || this.getFlag("core", "sheetClass")) return wrapped();
  return foundry.applications.sheets.AdventureImporterV2 ?? wrapped();
}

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
  const done = new Promise((resolve) => { run.resolve = resolve; });
  runs.set(token, run);
  try {
    await adventure.import({ dialog: false, [MODULE_ID]: { ...fill, run: token } });
    // A hook that refused never reached `importAdventure`.
    if (!run.started) settleRun({ [MODULE_ID]: { run: token } }, { ...NOTHING, refused: "notRun" });
    return await done;
  } finally {
    runs.delete(token);
  }
}

/** `preImportAdventure`: narrow the import to the fill, or cancel it. Never async. */
function steerImport(adventure, options, toCreate, toUpdate) {
  if (!isCookbookAdventure(adventure)) return;
  const say = (key, data = {}) => `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.adventure.${key}`, { name: adventure.name, ...data })}`;
  // A cold shelf answers the library lookups with nothing, which would read
  // every library document as missing and create a world twin of each.
  // `warmBeforePrepare` has waited for the library, so a shelf still cold
  // here is one that would not load.
  if (libraryCold(LIBRARY_TYPES)) {
    loadLibrary(LIBRARY_TYPES);
    notifyGuidance("warn", say("libraryLoading"));
    settleRun(options, { ...NOTHING, refused: "libraryLoading" });
    return false;
  }
  try {
    const report = fillImport(adventure, toCreate, toUpdate, options?.[MODULE_ID]);
    if (!report.added) {
      // A run's presser says what its fill came to; core's own import says it here.
      if (!runOf(options)) ui.notifications.info(say("nothingToAdd"));
      settleRun(options, { ...NOTHING, held: report.held, shelved: report.shelved, skipped: report.skipped, refused: "nothingToAdd" });
      return false;
    }
    reports.set(options, report);
    // The progress bar's denominator is what core counted before the fill;
    // the caller's own array is left alone.
    options.preImport = [...(options.preImport ?? []), (importData) => { importData.documentCount = report.added; }];
  } catch (error) {
    // Falling through would hand core's overwrite the whole Adventure.
    console.error(`${MODULE_ID} | ${adventure.name}: import fill failed`, error);
    notifyFault("error", say("fillFailed"));
    settleRun(options, { ...NOTHING, refused: "fillFailed" });
    return false;
  }
}

/**
 * `importAdventure`: the mirrors and thumbnail of every map the import made,
 * and of a map it found held (a part-failed earlier import never reached
 * this hook), then the link pass, then the counts. A run waiting on the
 * import is settled when all of it is done, or has failed.
 */
function afterImport(adventure, options, created) {
  const report = reports.get(options);
  if (!report) return;
  reports.delete(options);
  const run = runOf(options);
  if (run) run.started = true;
  const scenes = [];
  (async () => {
    scenes.push(...(created?.Scene ?? []));
    for (const id of report.heldScenes) {
      const scene = game.scenes.get(id);
      if (scene) scenes.push(scene);
    }
    for (const scene of scenes) {
      await mirrorCreatedLinks(scene);
      await ensureSceneThumb(scene);
    }
    // The import makes maps without the link pass, and a map the world held
    // still leads to the Regions its ends named before; the pass joins both.
    if (scenes.length) {
      const { cookbookImportLinks } = await import("./importing.mjs");
      await cookbookImportLinks({ quiet: true });
    }
    if (!run) {
      ui.notifications.info(
        `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.adventure.filled`, {
          name: adventure.name, added: report.added, held: report.held, shelved: report.shelved, skipped: report.skipped,
        })}`,
      );
    }
  })()
    .catch((error) => console.error(`${MODULE_ID} | ${adventure.name}: links after import`, error))
    .finally(() => {
      const { added, held, shelved, skipped } = report;
      settleRun(options, { added, held, shelved, skipped, scenes: scenes.map((s) => s.id) });
    });
}

/** How many warms an import waits through before it leaves a cold shelf to the hook's refusal. */
const WARM_TRIES = 3;

/**
 * `Adventure#prepareImport`, wrapped: a cookbook Adventure's import waits for
 * the library before core lists what it would create, so the fill core runs
 * next, in a hook it does not await, reads every shelf whole. Core empties an
 * idle shelf, so this
 * is the common case and not a startup one. Each warm reads only the shelves
 * cold when it starts, so one emptied during it is warmed by the next; a
 * shelf that never loads is left to `steerImport`, which refuses.
 */
async function warmBeforePrepare(wrapped, ...args) {
  if (isCookbookAdventure(this) && libraryCold(LIBRARY_TYPES)) {
    ui.notifications.info(`${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.adventure.libraryWarming`, { name: this.name })}`);
    for (let n = 0; n < WARM_TRIES && libraryCold(LIBRARY_TYPES); n++) await loadLibrary(LIBRARY_TYPES);
  }
  return wrapped(...args);
}

/** Register both import hooks, the wait before them and the window; called once, at `init`. */
export function registerBookAdventureHooks() {
  Hooks.on("preImportAdventure", steerImport);
  Hooks.on("importAdventure", afterImport);
  // Without this one, a book Adventure's import refuses while the library is cold.
  wrapDocumentMethod("Adventure", "prepareImport", warmBeforePrepare);
  wrapDocumentMethod("Adventure", "_getSheetClass", currentWindow, "MIXED");
}
