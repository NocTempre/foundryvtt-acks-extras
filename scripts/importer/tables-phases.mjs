/**
 * The two halves of a rules-tables import that follow the page read.
 *
 * `assembleReadTables` is store-only: it shapes the raw reads into the
 * engine-shaped tables the rest of the module reads (class pricing among them)
 * and writes the table store through `importDoc`, never a world document.
 * `applyReadTables` is the document half: races, class builds, the armour-limit
 * rows on skills, the language items, then the race-tongue sync. It reads what
 * the store holds, never a page, and calls no `importDoc`.
 *
 * Both take the ids of the documents a read produced and touch only those, so
 * a run that read one document assembles and applies that one document. The
 * split lets the import chain read every table before any importer that needs
 * one and apply the world writes once the abilities and classes they point at
 * exist (getting-started.mjs).
 *
 * The page reads are held in memory, so the finished tables are the only thing
 * written; after an assembly that failed nowhere, the page-read tables an
 * earlier release stored are deleted.
 *
 * A failure in one binding is reported and the rest still run, so a party that
 * can forage does not lose the ability because the flight pages would not
 * parse. The notices a binding raises are this file's; the page read's are
 * module.mjs's.
 */

import { pausePoint } from "./import-run.mjs";
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { applyAssembled } from "./apply-assembled.mjs";
import { BUILDER_DOC_ID, applyBuilderImport } from "./builder-binding.mjs";
import { assembleBuilderImport, applyExtraRaces } from "./importing/builder-values.mjs";
import { applyThiefLimitImport } from "./thief-limit-binding.mjs";
import { TRAVEL_DOC_ID, assembleTravelTables, PRODUCES as TRAVEL_PRODUCES } from "./travel-binding.mjs";
import { WEATHER_DOC_ID, assembleWeatherTables, PRODUCES as WEATHER_PRODUCES } from "./weather-binding.mjs";
import { ENCOUNTERS_DOC_ID, assembleEncounterTables, PRODUCES as ENCOUNTERS_PRODUCES } from "./encounters-binding.mjs";
import { VOYAGES_DOC_ID, assembleVoyageTables, PRODUCES as VOYAGES_PRODUCES } from "./voyages-binding.mjs";
import { assembleTreasureTables, PRODUCES as TREASURE_PRODUCES, SUB_PRODUCES as TREASURE_SUB_PRODUCES } from "./treasure-binding.mjs";
import { TREASURE_DOC_ID, MAGIC_ITEM_DOC_ID } from "../lib/rules/table-ids.mjs";
import { applyMagicItemImport } from "./magic-item-binding.mjs";
import { applyLanguageImport, LANGUAGES_DOC_ID } from "./language-binding.mjs";
import { SURVIVAL_DOC_ID, assembleSurvivalTables, PRODUCES as SURVIVAL_PRODUCES } from "./survival-binding.mjs";
import { CONDITIONS_DOC_ID } from "./conditions-binding.mjs";
import { assembleConditions, PRODUCES as CONDITIONS_PRODUCES } from "./transforms/missed-days.mjs";
import { FORAGING_DOC_ID, assembleForagingTables, PRODUCES as FORAGING_PRODUCES } from "./foraging-binding.mjs";
import { SEARCHING_DOC_ID, assembleSearchingTables, PRODUCES as SEARCHING_PRODUCES } from "./searching-binding.mjs";
import { RUN_ROUNDS_DOC_ID, assembleRunRounds, PRODUCES as RUN_ROUNDS_PRODUCES } from "./transforms/run-rounds.mjs";
import { TERRAIN_FINDS_DOC_ID, assembleTerrainFinds, PRODUCES as TERRAIN_FINDS_PRODUCES } from "./transforms/terrain-finds.mjs";
import { BODIES_DOC_ID, PRODUCES as BODIES_PRODUCES, assembleBodies } from "./transforms/bodies.mjs";
import { TERRAIN_SIGHT_DOC_ID, assembleTerrainSight, PRODUCES as TERRAIN_SIGHT_PRODUCES } from "./transforms/terrain-sight.mjs";
import { SEA_VOYAGE_DOC_ID, assembleSeaVoyage, PRODUCES as SEA_VOYAGE_PRODUCES } from "./transforms/sea-voyage.mjs";
import { WANDERING_DOC_ID, assembleWandering, PRODUCES as WANDERING_PRODUCES } from "./transforms/wandering-monsters.mjs";
import { BED_REST_DOC_ID, assembleBedRest, PRODUCES as BED_REST_PRODUCES } from "./transforms/bed-rest.mjs";
import { DISEASES_DOC_ID, assembleDiseases, PRODUCES as DISEASES_PRODUCES } from "./transforms/diseases.mjs";
import { EARNINGS_DOC_ID, assembleEarnings, PRODUCES as EARNINGS_PRODUCES } from "./transforms/earnings.mjs";
import { HERBS_DOC_ID, assembleHerbs, PRODUCES as HERBS_PRODUCES } from "./transforms/herbs.mjs";
import { RATION_DOC_ID, assembleRation, PRODUCES as RATION_PRODUCES } from "./transforms/ration.mjs";
import { MARCH_DOC_ID, assembleMarch, PRODUCES as MARCH_PRODUCES } from "./transforms/march.mjs";
import { RIVER_DOC_ID, assembleRiver, PRODUCES as RIVER_PRODUCES } from "./transforms/river-depth.mjs";
import { EARSHOT_DOC_ID, assembleEarshot, PRODUCES as EARSHOT_PRODUCES } from "./transforms/earshot.mjs";
import { GEAR_AIDS_DOC_ID, assembleGearAids, PRODUCES as GEAR_AIDS_PRODUCES } from "./transforms/gear-aids.mjs";
import { LIVING_STANDARDS_DOC_ID, assembleLivingStandards, PRODUCES as LIVING_STANDARDS_PRODUCES } from "./transforms/living-standards.mjs";
import { FAVORS_DOC_ID, assembleFavors, PRODUCES as FAVORS_PRODUCES } from "./transforms/favors.mjs";
import { BATTLES_DOC_ID, PRODUCES as BATTLES_PRODUCES, assembleBattles } from "./transforms/battles.mjs";
import { PRODUCES as SIEGES_PRODUCES, SIEGES_DOC_ID, assembleSieges } from "./transforms/sieges.mjs";
import { PRODUCES as SKIRMISH_PRODUCES, SKIRMISH_DOC_ID, assembleSkirmish } from "./transforms/skirmish.mjs";
import { CAMPAIGNS_DOC_ID, PRODUCES as CAMPAIGNS_PRODUCES, assembleCampaigns } from "./transforms/campaigns.mjs";
import { CREATIONS_DOC_ID, EXPERIMENTS_DOC_ID, PRODUCES as CREATIONS_PRODUCES, assembleCreations, assembleExperiments } from "./transforms/creations.mjs";
import { ITEM_DESIGN_DOC_ID, PRODUCES as ITEM_DESIGN_PRODUCES, assembleItemDesign } from "./transforms/item-design.mjs";
import { HIJINKS_DOC_ID, PRODUCES as HIJINKS_PRODUCES, assembleHijinks } from "./transforms/hijinks.mjs";
import { FORTUNES_DOC_ID, PRODUCES as FORTUNES_PRODUCES, assembleFortunes } from "./transforms/fortunes.mjs";
import { SENATE_DOC_ID, PRODUCES as SENATE_PRODUCES, assembleSenate } from "./transforms/senate.mjs";
import { INCURSIONS_DOC_ID, PRODUCES as INCURSIONS_PRODUCES, assembleIncursions } from "./transforms/incursions.mjs";
import { NPCS_DOC_ID, PRODUCES as NPCS_PRODUCES, assembleNpcs } from "./transforms/npcs.mjs";
import { BUILDINGS_DOC_ID, PRODUCES as BUILDINGS_PRODUCES, assembleBuildings } from "./transforms/buildings.mjs";
import { PRODUCES as REALMS_PRODUCES, REALMS_DOC_ID, assembleRealms } from "./transforms/realms.mjs";
import { POWER_DOC_ID, PRODUCES as POWER_PRODUCES, assemblePowerPlaces } from "./transforms/power-places.mjs";
import { PRODUCES as SITES_PRODUCES, SITES_DOC_ID, assembleSites } from "./transforms/sites.mjs";
import { CREATURES_DOC_ID, PRODUCES as CREATURES_PRODUCES, assembleCreatures } from "./transforms/creatures.mjs";
import { PRODUCES as TOWNS_PRODUCES, TOWNS_DOC_ID, assembleTowns } from "./transforms/towns.mjs";
import { STOCKING_DOC_ID, PRODUCES as STOCKING_PRODUCES, assembleStocking } from "./transforms/stocking.mjs";
import { FORAYS_DOC_ID, PRODUCES as FORAYS_PRODUCES, assembleForays } from "./transforms/forays.mjs";
import { PRODUCES as VAGARIES_PRODUCES, VAGARIES_DOC_ID, assembleVagaries } from "./transforms/vagaries.mjs";
import { PEACE_DOC_ID, PRODUCES as PEACE_PRODUCES, assemblePeace } from "./transforms/peace-vagaries.mjs";
import { applySurveyMisreadImport } from "./transforms/survey-misread.mjs";
import { applyShieldVariantsImport } from "./transforms/shield-variants.mjs";
import { applyMonsterStandInsImport } from "./transforms/monster-stand-ins.mjs";
import { CITY_TRAVEL_DOC_ID } from "./city-travel-binding.mjs";
import { PRODUCES as CITY_TRAVEL_PRODUCES, assembleCityTables } from "./transforms/city-perils.mjs";
import { FLIGHT_DOC_ID, assembleFlightTables, PRODUCES as FLIGHT_PRODUCES } from "./flight-binding.mjs";
import { FORMATION_DOC_ID, assembleFormationTables, PRODUCES as FORMATION_PRODUCES } from "./formation-binding.mjs";
import { EXPERIENCE_DOC_ID, assembleExperienceTables, PRODUCES as EXPERIENCE_PRODUCES } from "./experience-binding.mjs";
import { LIGHT_DOC_ID, assembleLightTables, PRODUCES as LIGHT_PRODUCES } from "./light-binding.mjs";
import { DELVE_ENCOUNTER_DOC_ID, assembleDelveEncounterTables, PRODUCES as DELVE_ENCOUNTER_PRODUCES } from "./delve-encounter-binding.mjs";
import { applyWeaponListsImport, WEAPON_PROSE_DOC_ID } from "./weapon-binding.mjs";
import { applyAbilityVocabImport, ABILITY_VOCAB_DOC_ID } from "./ability-vocab-binding.mjs";
import { applyFollowersImport, FOLLOWERS_DOC_ID } from "./followers-binding.mjs";
import { HARVEST_DOC_ID, assembleHarvestTables, PRODUCES as HARVEST_PRODUCES } from "./harvest-binding.mjs";
import { applyCalendarImport, CALENDAR_DOC_ID } from "./calendar-binding.mjs";
import { syncHeldRaceTongues, rowKeys } from "./importing.mjs";
import { mintHumanKits } from "./importing/human-kit-bundles.mjs";
import { ensure, getDoc } from "../lib/tables.mjs";
import { takeStanding, takeUnwritten } from "../lib/table-codecs.mjs";
import * as services from "../lib/services.mjs";
import { RAW_TABLES } from "./raw-tables.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { notice } from "./notice.mjs";
import { EQUIPMENT_DOC_ID } from "../lib/equipment-codecs.mjs";

/**
 * A binding whose write half is `applyAssembled`: the document it answers
 * for, with the `apply` that assembles that document from the assembler and
 * the `PRODUCES` map the binding module exports and, where the binding cites a
 * table's lists one by one, its `SUB_PRODUCES`.
 */
const assembling = (id, assemble, produces, subProduces) => ({ id, apply: () => applyAssembled(id, assemble, produces, subProduces) });

/** The id of the document the Human Troops rows and the common gear are read into. */
const WAGES_DOC_ID = "wages";

/**
 * The single-document bindings, each with the assembler that turns its raw
 * page reads into the engine tables acks-extras declares. They differ only in
 * which document they answer for, so one loop runs them all.
 */
export const SIMPLE_BINDINGS = Object.freeze([
  assembling(SURVIVAL_DOC_ID, assembleSurvivalTables, SURVIVAL_PRODUCES),
  assembling(CONDITIONS_DOC_ID, assembleConditions, CONDITIONS_PRODUCES),
  assembling(FORAGING_DOC_ID, assembleForagingTables, FORAGING_PRODUCES),
  assembling(SEARCHING_DOC_ID, assembleSearchingTables, SEARCHING_PRODUCES),
  // The survey's misread edge joins the searching document the binding above assembles.
  { id: SEARCHING_DOC_ID, apply: applySurveyMisreadImport },
  // The shield usage grid (JJ p. 408) joins the equipment document the weapon-switch read fills.
  { id: EQUIPMENT_DOC_ID, apply: applyShieldVariantsImport },
  // The labels a monster grid's notes explain join the encounters document the binding above assembles.
  { id: ENCOUNTERS_DOC_ID, apply: applyMonsterStandInsImport },
  // How long the wounded keep to bed (RR p. 518) joins the wounds document, whose other tables are stored as read.
  assembling(BED_REST_DOC_ID, assembleBedRest, BED_REST_PRODUCES),
  assembling(CITY_TRAVEL_DOC_ID, assembleCityTables, CITY_TRAVEL_PRODUCES),
  assembling(FLIGHT_DOC_ID, assembleFlightTables, FLIGHT_PRODUCES),
  assembling(FORMATION_DOC_ID, assembleFormationTables, FORMATION_PRODUCES),
  // The rounds a character may run (RR p. 263) join the formation document the binding above assembles.
  assembling(RUN_ROUNDS_DOC_ID, assembleRunRounds, RUN_ROUNDS_PRODUCES),
  assembling(EXPERIENCE_DOC_ID, assembleExperienceTables, EXPERIENCE_PRODUCES),
  { id: CALENDAR_DOC_ID, apply: applyCalendarImport },
  assembling(LIGHT_DOC_ID, assembleLightTables, LIGHT_PRODUCES),
  assembling(DELVE_ENCOUNTER_DOC_ID, assembleDelveEncounterTables, DELVE_ENCOUNTER_PRODUCES),
  // The wandering monsters by dungeon level (JJ pp. 36-37) join the document the binding above assembles.
  assembling(WANDERING_DOC_ID, assembleWandering, WANDERING_PRODUCES),
  // A vessel's day at sea (RR pp. 318-322) joins the document the voyages binding assembles.
  assembling(SEA_VOYAGE_DOC_ID, assembleSeaVoyage, SEA_VOYAGE_PRODUCES),
  // Answers for the raw prose document; the lists it assembles are the
  // `weaponLists` document.
  { id: WEAPON_PROSE_DOC_ID, apply: applyWeaponListsImport },
  // Answers for the raw lists document; the vocabularies it assembles are the
  // `acks.selectionVocab` document.
  { id: ABILITY_VOCAB_DOC_ID, apply: applyAbilityVocabImport },
  // Answers for the followers document, whose raw reads and the four tables it assembles share one id.
  { id: FOLLOWERS_DOC_ID, apply: applyFollowersImport },
  // Answers for the harvest document, whose raw reads and the six tables it assembles share one id.
  assembling(HARVEST_DOC_ID, assembleHarvestTables, HARVEST_PRODUCES),
  // What a body's hide, horns, feathers and meat are worth (MM pp. 366-370) joins the document the binding above assembles.
  assembling(BODIES_DOC_ID, assembleBodies, BODIES_PRODUCES),
]);

/**
 * The documents with an assembler of their own, each under its log label.
 * `shown` is what the log carries: the tables, or their count where the list
 * is long.
 */
const ASSEMBLED = Object.freeze([
  { ...assembling(TRAVEL_DOC_ID, assembleTravelTables, TRAVEL_PRODUCES), label: "travel", shown: (r) => r.assembled },
  { ...assembling(WEATHER_DOC_ID, assembleWeatherTables, WEATHER_PRODUCES), label: "weather", shown: (r) => r.assembled },
  { ...assembling(ENCOUNTERS_DOC_ID, assembleEncounterTables, ENCOUNTERS_PRODUCES), label: "encounter", shown: (r) => r.assembled.length },
  // What a terrain find is worth (JJ pp. 63, 66) joins the encounters document the binding above assembles.
  { ...assembling(TERRAIN_FINDS_DOC_ID, assembleTerrainFinds, TERRAIN_FINDS_PRODUCES), label: "terrain find", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(TERRAIN_SIGHT_DOC_ID, assembleTerrainSight, TERRAIN_SIGHT_PRODUCES), label: "terrain sight", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(DISEASES_DOC_ID, assembleDiseases, DISEASES_PRODUCES), label: "disease", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(EARNINGS_DOC_ID, assembleEarnings, EARNINGS_PRODUCES), label: "earnings", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(FAVORS_DOC_ID, assembleFavors, FAVORS_PRODUCES), label: "favor", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(HIJINKS_DOC_ID, assembleHijinks, HIJINKS_PRODUCES), label: "hijink", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(SENATE_DOC_ID, assembleSenate, SENATE_PRODUCES), label: "senate", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(FORTUNES_DOC_ID, assembleFortunes, FORTUNES_PRODUCES), label: "fortune", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(INCURSIONS_DOC_ID, assembleIncursions, INCURSIONS_PRODUCES), label: "incursion", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(VAGARIES_DOC_ID, assembleVagaries, VAGARIES_PRODUCES), label: "vagary", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  // The vagaries of peace, an article of their own, join the document the binding above assembles.
  { ...assembling(PEACE_DOC_ID, assemblePeace, PEACE_PRODUCES), label: "peace vagary", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(CREATIONS_DOC_ID, assembleCreations, CREATIONS_PRODUCES), label: "creation", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(EXPERIMENTS_DOC_ID, assembleExperiments, CREATIONS_PRODUCES), label: "experiment", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(ITEM_DESIGN_DOC_ID, assembleItemDesign, ITEM_DESIGN_PRODUCES), label: "item design", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(NPCS_DOC_ID, assembleNpcs, NPCS_PRODUCES), label: "npc", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(BUILDINGS_DOC_ID, assembleBuildings, BUILDINGS_PRODUCES), label: "buildings", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(REALMS_DOC_ID, assembleRealms, REALMS_PRODUCES), label: "realms", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(SITES_DOC_ID, assembleSites, SITES_PRODUCES), label: "construction site", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(CREATURES_DOC_ID, assembleCreatures, CREATURES_PRODUCES), label: "creatures", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(TOWNS_DOC_ID, assembleTowns, TOWNS_PRODUCES), label: "towns", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(POWER_DOC_ID, assemblePowerPlaces, POWER_PRODUCES), label: "places of power", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(STOCKING_DOC_ID, assembleStocking, STOCKING_PRODUCES), label: "stocking", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(FORAYS_DOC_ID, assembleForays, FORAYS_PRODUCES), label: "foray", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(BATTLES_DOC_ID, assembleBattles, BATTLES_PRODUCES), label: "battle", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(SIEGES_DOC_ID, assembleSieges, SIEGES_PRODUCES), label: "siege", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(SKIRMISH_DOC_ID, assembleSkirmish, SKIRMISH_PRODUCES), label: "skirmish", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(CAMPAIGNS_DOC_ID, assembleCampaigns, CAMPAIGNS_PRODUCES), label: "campaign", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(HERBS_DOC_ID, assembleHerbs, HERBS_PRODUCES), label: "herb", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(MARCH_DOC_ID, assembleMarch, MARCH_PRODUCES), label: "march", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(RATION_DOC_ID, assembleRation, RATION_PRODUCES), label: "ration", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(EARSHOT_DOC_ID, assembleEarshot, EARSHOT_PRODUCES), label: "earshot", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(GEAR_AIDS_DOC_ID, assembleGearAids, GEAR_AIDS_PRODUCES), label: "gear aid", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(LIVING_STANDARDS_DOC_ID, assembleLivingStandards, LIVING_STANDARDS_PRODUCES), label: "living standard", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(VOYAGES_DOC_ID, assembleVoyageTables, VOYAGES_PRODUCES), label: "voyage", shown: (r) => r.assembled },
  { ...assembling(RIVER_DOC_ID, assembleRiver, RIVER_PRODUCES), label: "river", shown: (/** @type {{assembled: string[]}} */ r) => r.assembled.length },
  { ...assembling(TREASURE_DOC_ID, assembleTreasureTables, TREASURE_PRODUCES, TREASURE_SUB_PRODUCES), label: "treasure", shown: (r) => r.assembled },
  // A book list that was read and could not place is named: the Journal's list still stands in its place.
  { id: MAGIC_ITEM_DOC_ID, label: "magic-item", apply: () => applyMagicItemImport({ keys: rowKeys() }), shown: (r) => (r.unplaced?.length ? { assembled: r.assembled, unplaced: r.unplaced } : r.assembled) },
]);

/**
 * Loads the finished tables of each document the two phases read; its page reads are already held.
 * @param {string[]} docIds
 * @returns {Promise<void>}
 */
async function loadReadTables(docIds) {
  for (const docId of docIds) await ensure(docId);
}

/**
 * Assemble the engine tables of every document in `docIds` and register them.
 * Store only: no world document is created or updated, and no page is read.
 *
 * @param {string[]} docIds the ids of the documents a read produced
 * @returns {Promise<void>}
 */
export async function assembleReadTables(docIds) {
  const named = new Set(docIds);
  let failed = false;
  await loadReadTables(docIds);
  if (named.has(BUILDER_DOC_ID)) {
    try {
      const assembled = await assembleBuilderImport();
      console.log(`${MODULE_ID} | class-builder tables assembled`, assembled);
    } catch (error) {
      failed = true;
      console.error(`${MODULE_ID} | class-builder assembly failed`, error);
      notifyFault("warn", notice("failedClassBuilder", { error: error.message }));
    }
  }
  for (const { id, label, apply, shown } of ASSEMBLED) {
    if (!named.has(id)) continue;
    try {
      const result = await apply();
      if (result.assembled.length) console.log(`${MODULE_ID} | ${label} tables assembled`, shown(result));
    } catch (error) {
      failed = true;
      console.error(`${MODULE_ID} | ${label} table binding failed`, error);
      notifyFault("warn", notice("failedTables", { book: label, error: error.message }));
    }
  }
  for (const { id, apply } of SIMPLE_BINDINGS) {
    if (!named.has(id)) continue;
    try {
      const result = await apply();
      if (result.assembled.length) console.log(`${MODULE_ID} | ${id} tables assembled`, result.assembled);
    } catch (error) {
      failed = true;
      console.error(`${MODULE_ID} | ${id} table binding failed`, error);
      notifyFault("warn", notice("failedTables", { book: id, error: error.message }));
    }
  }
  // Every write since the last assembly, the page read's own included.
  const left = takeStanding();
  if (left.length) {
    notifyFault("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.tables.leftStanding`, { n: left.length, tables: left.join(", ") })}`);
  }
  // Only once the finished tables were written from this run's reads; a table that failed to write keeps the old ones.
  const unwritten = takeUnwritten();
  if (!named.size || failed || unwritten.length) return;
  try {
    const provider = /** @type {{removePageReads?: (keys: ReadonlySet<string>) => Promise<number>} | null | undefined} */ (services.get("ruledata-import"));
    const removed = await provider?.removePageReads?.(RAW_TABLES);
    if (removed) console.info(`${MODULE_ID} | ${removed} page-read table(s) deleted`);
  } catch (error) {
    console.error(`${MODULE_ID} | deleting the page-read tables failed`, error);
    notifyFault("warn", notice("failedPageTables", { error: error.message }));
  }
}

/**
 * Write the world documents the tables in `docIds` build: the races and class
 * builds, the armour-limit rows on skills, the language items, and the race
 * tongues the new races take from the classes the world holds, and the kit
 * bundles of the hired human troops' stored gear. Reads the store only. A call
 * whose ids name none of these documents writes nothing.
 *
 * @param {string[]} docIds the ids of the documents a read produced
 * @param {{repair?: object|null}} [opts] `repair`, a tally (`repairTally`), counts the
 *        language and race items written over in place.
 * @returns {Promise<void>}
 */
export async function applyReadTables(docIds, { repair = null } = {}) {
  const named = new Set(docIds);
  await loadReadTables(docIds);
  // The class-builder tables carry world writes of their own: race Items and
  // builder state on the imported classes.
  if (named.has(BUILDER_DOC_ID)) {
    try {
      const built = await applyBuilderImport({ repair });
      if (built.races.length || built.builds.length) {
        ui.notifications.info(
          `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.tables.builderApplied`, {
            races: built.races.length,
            builds: built.builds.length,
          })}`,
        );
      }
      console.log(`${MODULE_ID} | class-builder binding`, built);
    } catch (error) {
      console.error(`${MODULE_ID} | class-builder binding failed`, error);
      notifyFault("warn", notice("failedClassBuilder", { error: error.message }));
    }
    await pausePoint();
    // The races the JJ does not print, from the same document's raw tables.
    try {
      console.log(`${MODULE_ID} | class-builder extra races`, await applyExtraRaces({ repair }));
    } catch (error) {
      console.error(`${MODULE_ID} | class-builder extra races failed`, error);
      notifyFault("warn", notice("failedBuilderRaces", { error: error.message }));
    }
    await pausePoint();
    // The same document's armour limits on abilities, stamped after the builder
    // write so a failure in either leaves the other standing.
    try {
      const limited = await applyThiefLimitImport();
      console.log(`${MODULE_ID} | armour-limit binding`, limited);
    } catch (error) {
      console.error(`${MODULE_ID} | armour-limit binding failed`, error);
      notifyFault("warn", notice("failedArmourLimits", { error: error.message }));
    }
  }
  await pausePoint();
  // The taxonomy is read, not shipped, so the items exist only once a seat has
  // imported it from their own book.
  if (named.has(LANGUAGES_DOC_ID)) {
    try {
      const table = getDoc(LANGUAGES_DOC_ID)?.tables?.tree;
      const made = table ? await applyLanguageImport(table, { repair }) : { created: 0, present: 0, adopted: 0 };
      // An adopted tongue counts as work landed, though nothing was created.
      const landed = made.created + made.adopted;
      if (landed) {
        ui.notifications.info(`${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.tables.languagesApplied`, { created: landed })}`);
      }
      console.log(`${MODULE_ID} | language binding`, made);
    } catch (error) {
      console.error(`${MODULE_ID} | language binding failed`, error);
      notifyFault("warn", notice("failedLanguages", { error: error.message }));
    }
  }
  await pausePoint();
  // The troops' gear is stored with the wages; the bundles link items that the equipment step has already made.
  if (named.has(WAGES_DOC_ID)) {
    try {
      const made = await mintHumanKits({ rewrite: Boolean(repair) });
      const rows = Object.keys(made.unmatched);
      if (rows.length) {
        const clauses = rows.reduce((n, key) => n + made.unmatched[key], 0);
        notifyFault("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.tables.humanKitsUnmatched`, { clauses, rows: rows.length, keys: rows.join(", ") })}`);
      }
      console.log(`${MODULE_ID} | human troop kits`, made);
    } catch (error) {
      console.error(`${MODULE_ID} | human troop kits failed`, error);
      notifyFault("warn", notice("failedTroopKits", { error: error.message }));
    }
  }
  await pausePoint();
  // A race Item this apply wrote takes its tongues from the classes already
  // held, so a race that lands after its classes is not left empty.
  if (named.has(BUILDER_DOC_ID) || named.has(LANGUAGES_DOC_ID)) {
    try {
      await syncHeldRaceTongues();
    } catch (error) {
      console.error(`${MODULE_ID} | race tongue sync failed`, error);
      notifyFault("warn", notice("failedRaceTongues", { error: error.message }));
    }
  }
}
