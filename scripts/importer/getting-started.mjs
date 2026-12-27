/**
 * The GM's one-click import chain, and the per-seat first-run flag.
 *
 * The walkthrough is the first band of the import manager's Books tab
 * (module.mjs); this file holds which importers run, in what order, and keeps a
 * failure in one from silencing the rest. Every step goes through the importer's
 * own api (acksExtras.importer), the surface the shipped macro uses.
 */

import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { acksExtras } from "../namespace.mjs";
import { progressBar, markingStep, stepOutcomes } from "./progress.mjs";
import { holdingLive } from "./book-handle.mjs";
import { noticingOwed } from "./importing/read.mjs";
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

/** The client setting key holding whether this seat dismissed the first-run band. */
export const SETTING_DISMISSED = "gettingStartedDismissed";

const TEXT_PREFIX = `${LANG_PREFIX}.gs`;
const t = makeLoc(TEXT_PREFIX);

/** Registers the per-seat (client) dismissal flag at init; it is togglable in settings. */
export function registerGettingStartedSettings() {
  game.settings.register(MODULE_ID, SETTING_DISMISSED, {
    name: `${LANG_PREFIX}.gs.settingName`,
    hint: `${LANG_PREFIX}.gs.settingHint`,
    scope: "client",
    config: true,
    type: Boolean,
    default: false,
  });
}

/** Whether this seat has asked not to be shown the first-run band. */
export const gettingStartedDismissed = () => Boolean(game.settings.get(MODULE_ID, SETTING_DISMISSED));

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
  // Import creates and steps over existing documents; the update pass is the
  // only path that rewrites an existing description or reaches an ability
  // embedded on an actor.
  // See docs/importer/DECISIONS.md, "Importing again refreshes what it did not create (2026-09-02)".
  [
    "stepAbilities",
    async (api) => {
      await api.cookbookImportAbilities();
      await api.cookbookUpdateAbilities();
    },
  ],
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
  [
    "stepTablesApply",
    (api, o) =>
      o?.run
        ? api.cookbookImportTables(null, { phase: "apply", read: o.run.tables })
        : api.cookbookImportTables(),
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
  ["stepMagicItems", (api) => api.cookbookImportMagicItems()],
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

/**
 * Runs one step of `GM_STEPS` by its key, as the import manager's step list
 * does, and resolves to the step's own result. An unknown key throws.
 */
export async function runImportStep(key) {
  const api = acksExtras.importer;
  if (!api) return notifyGuidance("warn", notice("notReady"));
  const step = GM_STEPS.find(([k]) => k === key);
  if (!step) throw new Error(`${MODULE_ID} | no import step "${key}"`);
  return /** @type {Promise<unknown>} */ (noticingOwed(() => markingStep(String(key), /** @type {() => Promise<unknown>} */ (() => step[1](api)))));
}

/**
 * The steps no repair writes in place, in the chain's order: each makes what the
 * world lacks and passes over what it holds, so a repair of everything runs them
 * at its end.
 */
const REPAIR_CLOSING_STEPS = new Set([
  "stepHazards", "stepDoorTypes", "stepTemplatePackages", "stepCommunityClasses", "stepEditionUpdates", "stepStartingAge", "stepCommunityMonsters", "stepCompanions",
  "stepSpellPieces", "stepSpellBuilds", "stepTradeRoutes", "stepBookArt",
]);

/**
 * Runs the chain's steps a repair does not reach. A failed step is reported and the rest run.
 * @returns {Promise<void>}
 */
export async function runRepairClosingSteps() {
  const api = /** @type {unknown} */ (acksExtras.importer);
  for (const [key, run] of /** @type {[string, (importer: unknown, opts: object) => Promise<unknown>][]} */ (GM_STEPS)) {
    if (!REPAIR_CLOSING_STEPS.has(key)) continue;
    try {
      await markingStep(key, () => run(api, { quiet: true }));
    } catch (error) {
      console.error(`${MODULE_ID} | repair everything: ${key}`, error);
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
 * narrate into.
 */
export async function runImportEverything(root = null) {
  const api = acksExtras.importer;
  if (!api) return notifyGuidance("warn", notice("notReady"));
  const status = root?.querySelector("[data-gs-import-status]") ?? null;
  const button = root?.querySelector("[data-gs-import]") ?? null;
  if (button) button.disabled = true;
  // One bar for the whole chain, counted in steps; `finish` is idempotent and
  // clears it from the `finally`.
  // See docs/importer/DECISIONS.md, "The whole chain gets one bar, and it counts steps (2026-09-02)".
  const overall = progressBar(t("importOverall"), GM_STEPS.length);
  const chain = {};
  stepOutcomes.clear();
  try {
    // Every book the steps read stays open for the whole chain: one fetch each, however many steps read it.
    // What the chain owes for want of a PDF, and the entries left blank, are each said once at its end.
    await noticingOwed(() => holdingLive(async () => {
      for (const [key, run] of GM_STEPS) {
        if (status) status.textContent = t(key);
        // Names the step about to run against the count already finished.
        overall.note(t(key));
        // One failed step must not silence the rest: each covers a different
        // document type.
        try {
          await markingStep(String(key), /** @type {() => Promise<unknown>} */ (() => run(api, { quiet: true, run: chain })));
        } catch (error) {
          console.error(`${MODULE_ID} | getting started: ${key}`, error);
          notifyFault("error", `${MODULE_ID} | ${t(key)}: ${error.message}`);
        }
        // Counted whether it succeeded or threw.
        overall.step();
      }
    }));
    if (status) status.textContent = t("importDone");
  } finally {
    overall.finish(t("importDone"));
    if (button) button.disabled = false;
  }
}
