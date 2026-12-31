/**
 * The GM's one-click import chain.
 *
 * The walkthrough is the first band of the import manager's Books tab
 * (module.mjs); this file holds which importers run, in what order, and keeps a
 * failure in one from silencing the rest. Every step goes through the importer's
 * own api (acksExtras.importer), the surface the shipped macro uses.
 */

import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { acksExtras } from "../namespace.mjs";
import { markingStep, stepOutcomes } from "./progress.mjs";
import { progressBar } from "../lib/progress.mjs";
import { holdingLive } from "./book-handle.mjs";
import { asRun, enterStep, ImportStopped, leaveStep, liveRun, pausePoint, rawApi, refusedByRun, runStands, workBetween } from "./import-run.mjs";
import { noteLost } from "./blank-reads.mjs";
import { savedImport, saveImport } from "../lib/saved-import.mjs";
import * as services from "../lib/services.mjs";
import { ensure } from "../lib/tables.mjs";
import { booksHere, fillOwed } from "./importing/run-owed.mjs";
import { BUILDER_DOC_ID } from "../classes/builder-logic.mjs";
import { holdPageReads } from "./tables-binding.mjs";
import { askHeldTables, noticingOwed, oweTables, restateOwed } from "./importing/read.mjs";
import { restoreWiped, settleWiped } from "./importing/wiped.mjs";
import { forgetLibrary, removeUnfinished } from "./importing/target.mjs";
import { importCommunityClasses } from "./importing/post-classes-run.mjs";
import { importCommunityMonsters } from "./importing/post-monsters-run.mjs";
import { importEditionUpdates } from "./importing/edition-updates-run.mjs";
import { importStartingAge } from "./importing/starting-age.mjs";
import { importHazards } from "./importing/hazards.mjs";
import { importDoorTypes } from "./importing/door-types.mjs";
import { importStructures } from "./importing/structures.mjs";
import { importSpellPieces } from "./importing/spell-pieces.mjs";
import { importSpellBuilds } from "./importing/spell-builds.mjs";
import { importTradeRoutes } from "./importing/trade-routes.mjs";
import { nameSummonRows } from "./importing/variations.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { notice } from "./notice.mjs";

const TEXT_PREFIX = `${LANG_PREFIX}.gs`;
const t = makeLoc(TEXT_PREFIX);

/**
 * The GM chain, in dependency order — every importer the module ships, in the
 * order that lands prerequisites first:
 *
 *  1. rules tables, read — every importer below that reads a table (class
 *                   pricing, the creature kits and ladders, the armour limits)
 *                   finds it already read; this step writes no importer
 *                   document;
 *  2. abilities   — proficiencies, powers and skills; everything below resolves
 *                   its ability tokens against these shared items;
 *  3. equipment   — the shop list, the weapon and armour grids, and the animals;
 *  4. classes     — a class's proficiency awards and starting kit are refs into
 *                   the two above, so a class imported first points at nothing;
 *  5. rules tables, applied — the races, class builds, armour-limit rows and
 *                   languages the tables from 1 build need the abilities and
 *                   classes above, so they are written once those exist;
 *  6. monsters    — resolve their ability tokens against 2;
 *  7. companions  — an ability's companion slot points at a creature, and
 *                   abilities were imported before any creature existed, so the
 *                   link can only be made once 6 has run;
 *  8. journals + roll tables — reference the creatures imported in 6;
 *  9. adventures  — each open adventure book as one Adventure on its line's
 *                   shelf, carrying what every step above made of it.
 *
 * The list groups the single-purpose steps (variations, traps, hazards, vehicles,
 * merchandise, spells, template packages, places, markets, scenes) under the
 * entry they follow. Each step is idempotent and reports through its own
 * notifications; this only sequences them and narrates which one is running.
 *
 * The steps share the world and the run object `runImportEverything` hands
 * each one, which carries the tables read in 1 to their apply in 5. Run alone
 * (no run object), the tables step reads and applies in one go.
 */
export const GM_STEPS = [
  // Inside the chain the read report waits in `o.run` for the apply step.
  [
    "stepTables",
    async (api, o) => {
      if (!o?.run) return api.cookbookImportTables();
      o.run.tables = (await api.cookbookImportTables(null, { phase: "read" })) ?? { imported: [] };
    },
  ],
  ["stepAbilities", (api) => api.cookbookImportAbilities()],
  ["stepEquipment", (api) => api.importAllEquipment()],
  // Variations go ON the gear imported above, so they follow it. Traps and
  // vehicles depend on nothing.
  ["stepVariations", (api) => api.importVariations()],
  ["stepTraps", (api) => api.importTraps()],
  // The hazards are the module's own list, read from no book; inside the chain they are made only where an earlier step has left an imported item.
  ["stepHazards", (_api, o) => importHazards({ quiet: Boolean(o?.quiet) })],
  ["stepVehicles", (api) => api.importVehicles()],
  // Goods read the RR table and append the JJ demand layers.
  ["stepMerchandise", (api) => api.importMerchandise()],
  // Spells stand on nothing; the template packages resolve their spellbooks
  // against them, so they land first.
  ["stepSpells", (api) => api.importSpells()],
  // `cookbookUpdateClasses` is not a step: it asks through a modal.
  // See docs/importer/DECISIONS.md, "Importing again refreshes what it did not create (2026-09-02)".
  ["stepClasses", (api) => api.importClasses()],
  // Applies exactly what this run read; run alone it reads first.
  // An import resumed after a reload has lost that read, so it reads again.
  [
    "stepTablesApply",
    async (/** @type {{cookbookImportTables: (only?: null, options?: object) => Promise<object|null>}} */ api, /** @type {{run?: Chain}|undefined} */ o) => {
      if (!o?.run) return api.cookbookImportTables();
      o.run.tables ??= o.run.held ? await tablesInHand() : (await api.cookbookImportTables(null, { phase: "read" })) ?? { imported: [] };
      return api.cookbookImportTables(null, { phase: "apply", read: o.run.tables });
    },
  ],
  // Template packages resolve their gear against the equipment and their rows
  // against the classes, so they follow both; they also reach classes a world
  // already holds, which importClasses skips.
  ["stepTemplatePackages", (api) => api.importTemplatePackages()],
  // The door types are the rows of the door grid the tables apply wrote; a book's own doors take their battering from one.
  ["stepDoorTypes", async (/** @type {{importBookDoors: () => Promise<unknown>}} */ api, /** @type {{quiet?: boolean}|undefined} */ o) => {
    await importDoorTypes({ quiet: Boolean(o?.quiet) });
    return api.importBookDoors();
  }],
  // The structures are the rows of the building grids the tables apply wrote.
  ["stepStructures", (/** @type {unknown} */ _api, /** @type {{quiet?: boolean}|undefined} */ o) => importStructures({ quiet: Boolean(o?.quiet) })],
  // The community posts' classes stand on the races the tables apply wrote and on the stored ACKS I classes they sit beside.
  ["stepCommunityClasses", (_api, o) => importCommunityClasses({ quiet: Boolean(o?.quiet) })],
  // The official ACKS I updates add an award to the stored ACKS I classes the classes step made, after every step that writes beside them.
  ["stepEditionUpdates", (_api, o) => importEditionUpdates({ quiet: Boolean(o?.quiet) })],
  // The starting ages (RR 19) land on the stored classes, which the steps above have all written; the table they read was applied after the classes.
  ["stepStartingAge", (_api, o) => importStartingAge({ quiet: Boolean(o?.quiet) })],
  // A book's own items and magic items stand on nothing above them, and a ready-made character carries them by name, so they come before the creatures.
  ["stepAdventureItems", (api) => api.cookbookImportAdventureItems()],
  // The potions and arms the lists only name take their dose from a described potion's page.
  ["stepMagicItems", async (/** @type {Record<"cookbookImportMagicItems" | "importMagicRows", () => Promise<unknown>>} */ api) => {
    const made = await api.cookbookImportMagicItems();
    await api.importMagicRows();
    return made;
  }],
  // Inside the chain the Judge's click on Import Everything is the consent; run alone, the step asks.
  ["stepMonsters", (api, o) => api.cookbookImportMonsters({ confirmed: Boolean(o?.run) })],
  // The community posts' creatures save by the progressions the tables apply wrote and size their tokens by the frontage table.
  ["stepCommunityMonsters", (_api, o) => importCommunityMonsters({ quiet: Boolean(o?.quiet) })],
  // A spell's summon row waits for its creature as an ability's companion slot does.
  ["stepCompanions", async (api) => {
    await nameSummonRows();
    return api.cookbookFillCompanions();
  }],
  // The pieces of a custom spell are the rows of the charts the tables apply wrote; some name a creature or take a figure from a spell, so both come first.
  ["stepSpellPieces", (/** @type {unknown} */ _api, /** @type {{quiet?: boolean}|undefined} */ o) => importSpellPieces({ quiet: Boolean(o?.quiet) })],
  // A spell the charts' own pages print a build for takes it once the charts are in hand, on the shelf and on each character.
  ["stepSpellBuilds", (/** @type {unknown} */ _api, /** @type {{quiet?: boolean}|undefined} */ o) => importSpellBuilds({ quiet: Boolean(o?.quiet) })],
  // The second argument is the chain's `{quiet: true}`: a step with nothing to
  // write says nothing inside the chain, and warns when it is run on its own.
  ["stepJournals", (api, o) => api.cookbookImportJournals(o)],
  // A settlement's keyed places are actors, not pages; they follow the journals.
  ["stepPoi", (api, o) => api.cookbookImportPoiPlaces(o)],
  ["stepFactions", (api) => api.cookbookImportFactions()],
  // Market profiles land on the places above, and translate goods through
  // the merchandise catalogue the goods step built.
  ["stepMarkets", (api) => api.cookbookImportMarketProfiles()],
  // A trade route a page states joins two of those markets.
  ["stepTradeRoutes", (/** @type {unknown} */ _api, /** @type {{quiet?: boolean}|undefined} */ o) => importTradeRoutes({ quiet: Boolean(o?.quiet) })],
  // A domain record stands on the place its market built, and on the person that rules it.
  ["stepDomains", (api) => api.cookbookImportDomains()],
  ["stepRollTables", (api) => api.cookbookImportRollTables()],
  // A book's pictures stand on nothing above them; quiet when no open book has art.
  ["stepBookArt", (api) => api.cookbookImportBookArt()],
  // A map stands on the places, the organisations seated in its quarters and
  // the lists, so it follows all three.
  ["stepScenes", (api, o) => api.cookbookImportScenes(o)],
  // A book's Adventure is a copy of what the world holds of it, so it is last.
  ["stepAdventures", (api) => api.cookbookImportAdventures()],
];

/** @typedef {import("./import-run.mjs").SavedImport} SavedImport */
/** @typedef {{tables?: object, held?: boolean}} Chain what one step of the chain hands a later one; `held` where the rules tables stand as the world holds them */

/** The importer's own calls, or null with a notice before it stands. */
function importerApi() {
  const api = rawApi(acksExtras.importer);
  if (!api) notifyGuidance("warn", notice("notReady"));
  return api ?? null;
}

/**
 * An import as it starts: its steps and the books it has.
 * @param {string[]} steps
 * @param {boolean} whole
 * @returns {Promise<SavedImport>}
 */
async function newImport(steps, whole) {
  const books = await booksHere();
  return {
    id: foundry.utils.randomID(), state: "running", user: game.user.id, books, steps, whole,
    step: "", done: [], failed: {}, lost: [], owed: [], heldAsked: false, ran: 0,
  };
}

/** What a read of the rules tables would report of those the world holds, for the step that applies them. */
function heldTables() {
  const provider = /** @type {{listDocs?: () => string[]}|null|undefined} */ (services.get("ruledata-import"));
  return { imported: (provider?.listDocs?.() ?? []).map((docId) => ({ docId, tables: [] })) };
}

/** The documents whose page reads the apply step builds from: races and class builds are made of nothing else. */
const BUILT_FROM_READS = [BUILDER_DOC_ID];

/**
 * `heldTables` for an import that reads no rules table: the page reads the apply step builds from, which a reload lets
 * go of, are read again first.
 * @returns {Promise<{imported: {docId: string, tables: never[]}[]}>}
 */
export async function tablesInHand() {
  oweTables(await holdPageReads(BUILT_FROM_READS));
  return heldTables();
}

/** Loads every rules table the world holds: a reload lets go of what the tables step had in hand, and creatures and gear read them unasked. */
async function loadHeldTables() {
  await Promise.all(heldTables().imported.map(({ docId }) => ensure(docId)));
}

/**
 * Runs what an import has left of its steps, saving at each, and fills what it owed. A failed step is reported and the
 * rest run; the one step of a single-step import throws. A stop throws `ImportStopped`.
 * @param {SavedImport} saved
 * @param {{resumed?: boolean, onStep?: (key: string) => void}} [opts]
 * @returns {Promise<unknown>} a single step's own result
 */
async function runSteps(saved, { resumed = false, onStep } = {}) {
  const api = importerApi();
  if (!api) return null;
  const { whole } = saved;
  const chain = /** @type {Chain} */ ({});
  const opts = whole ? { quiet: true, run: chain } : undefined;
  if (whole) stepOutcomes.clear();
  for (const key of saved.done) {
    stepOutcomes.set(key, key in saved.failed ? { state: "failed", message: saved.failed[key] } : { state: "done", message: "" });
  }
  // One bar for the whole chain, counted in steps; `finish` is idempotent and
  // clears it from the `finally`.
  // See docs/importer/DECISIONS.md, "The whole chain gets one bar, and it counts steps (2026-09-02)".
  const overall = whole ? progressBar(t("importOverall"), saved.steps.length, { chain: true }) : null;
  for (const key of saved.done) overall?.step(t(key));
  /** @type {unknown} */
  let result;
  const runOne = async (/** @type {string} */ key) => {
    const step = GM_STEPS.find(([k]) => k === key);
    if (!step) return;
    onStep?.(key);
    // Names the step about to run against the count already finished.
    overall?.note(t(key));
    await enterStep(key);
    // One failed step must not silence the rest: each covers a different
    // document type.
    try {
      await pausePoint();
      result = await markingStep(key, () => step[1](api, opts));
      await leaveStep(key);
    } catch (error) {
      if (error instanceof ImportStopped || !whole) throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${MODULE_ID} | getting started: ${key}`, error);
      notifyFault("error", `${MODULE_ID} | ${t(key)}: ${message}`);
      await leaveStep(key, message);
    }
  };
  // Every book the steps read stays open for the whole chain: one fetch each, however many steps read it.
  // What the chain owes for want of a PDF, and the entries left blank, are each said once at its end.
  try {
    await noticingOwed(() => holdingLive(async () => {
      if (resumed) {
        // The library may have changed since, and holds what a closed browser left half made.
        forgetLibrary();
        await removeUnfinished();
        restoreWiped();
        await loadHeldTables();
        for (const id of saved.lost) noteLost(id);
      }
      // ratchet-ok: a step's own key
      if (whole && !saved.steps.includes("stepTables")) {
        await loadHeldTables();
        chain.held = true;
      }
      let filled = false;
      const fill = async () => {
        if (filled) return;
        filled = true;
        if ((await fillOwed(runOne)) || resumed) restateOwed();
      };
      for (const key of saved.steps) {
        if (liveRun()?.done.includes(key)) continue;
        // A book's Adventure is a copy of what the world holds, so what was owed is filled before it is written.
        if (key === "stepAdventures") await fill();
        await runOne(key);
        // Counted whether it succeeded or threw.
        overall?.step();
        if (whole && key === "stepTables") void askHeldTables();
        // ratchet-ok: a step's own key
        if (key === "stepTablesApply" || liveRun()?.done.includes("stepTablesApply")) await workBetween();
      }
      await fill();
      await settleWiped();
    }));
  } finally {
    overall?.finish(t("importDone"));
  }
  return result;
}

/**
 * Runs one step of `GM_STEPS` by its key, as the import manager's step list
 * does, and resolves to the step's own result. An unknown key throws, and a
 * step that is stopped throws `ImportStopped`.
 */
export async function runImportStep(key) {
  if (!importerApi() || refusedByRun()) return null;
  if (GM_STEPS.every(([k]) => k !== key)) throw new Error(`${MODULE_ID} | no import step "${key}"`);
  const saved = await newImport([String(key)], false);
  return asRun(saved, () => runSteps(saved));
}

/**
 * Goes on with the import the world holds unfinished, on this seat. The step in hand starts again and passes over what stands.
 * @returns {Promise<unknown>}
 */
export async function resumeImport() {
  const saved = savedImport();
  if (!saved || runStands() || !importerApi()) return null;
  return asRun(saved, () => runSteps(saved, { resumed: true }));
}

/**
 * Ends the import the world holds unfinished where none runs on this seat: what it made stays, but for what was half made.
 * @returns {Promise<void>}
 */
export async function endSavedImport() {
  if (runStands()) return;
  forgetLibrary();
  await removeUnfinished();
  await saveImport(null);
}

/** The steps that finish what others made, in the chain's order: each makes what the world lacks and passes over what it holds. */
const CLOSING_STEPS = new Set([
  "stepHazards", "stepDoorTypes", "stepTemplatePackages", "stepCommunityClasses", "stepEditionUpdates", "stepStartingAge", "stepCommunityMonsters", "stepCompanions",
  "stepSpellPieces", "stepSpellBuilds", "stepTradeRoutes", "stepBookArt",
]);

/**
 * Runs the closing steps after an import of single entries. A failed step is reported and the rest run.
 * @returns {Promise<void>}
 */
export async function runClosingSteps() {
  const api = rawApi(acksExtras.importer);
  for (const [key, run] of /** @type {[string, (importer: unknown, opts: object) => Promise<unknown>][]} */ (GM_STEPS)) {
    if (!CLOSING_STEPS.has(key)) continue;
    try {
      await markingStep(key, () => run(api, { quiet: true }));
    } catch (error) {
      console.error(`${MODULE_ID} | after the ticked entries: ${key}`, error);
      notifyFault("error", `${MODULE_ID} | ${t(key)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/**
 * Runs every importer in order, narrating the step as it goes.
 *
 * `root` is the element holding `[data-gs-import]` (the button to disable while
 * the chain runs) and `[data-gs-import-status]`; the Getting Started band passes
 * it. It is optional because the "Import Everything" macro has no window to
 * narrate into. An import that is stopped throws `ImportStopped`.
 * @param {HTMLElement|null} [root]
 * @param {{first?: (() => Promise<unknown>)|null, last?: (() => Promise<unknown>)|null, tables?: boolean}} [opts]
 *   `first` is done as the import starts, a repair's delete, and `last` as it
 *   ends; without `tables` the rules tables stand as they are
 */
export async function runImportEverything(root = null, { first = null, last = null, tables = true } = {}) {
  if (!importerApi() || refusedByRun()) return null;
  const status = root?.querySelector("[data-gs-import-status]") ?? null;
  const button = root?.querySelector("[data-gs-import]") ?? null;
  if (button) button.disabled = true;
  try {
    // ratchet-ok: a step's own key
    const saved = await newImport(GM_STEPS.map(([key]) => String(key)).filter((key) => tables || key !== "stepTables"), true);
    await asRun(saved, async () => {
      await first?.();
      await runSteps(saved, {
        onStep: (key) => {
          if (status) status.textContent = t(key);
        },
      });
      await last?.();
    });
    if (status) status.textContent = t("importDone");
  } finally {
    if (button) button.disabled = false;
  }
}
