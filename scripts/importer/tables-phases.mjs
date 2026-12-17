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
 * A failure in one binding is reported and the rest still run, so a party that
 * can forage does not lose the ability because the flight pages would not
 * parse. The notices a binding raises are this file's; the page read's are
 * module.mjs's.
 */

import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { applyAssembled } from "./apply-assembled.mjs";
import { BUILDER_DOC_ID, assembleBuilderImport, applyBuilderImport } from "./builder-binding.mjs";
import { assembleExtraBuilderImport, applyExtraRaces } from "./importing/builder-values.mjs";
import { applyThiefLimitImport } from "./thief-limit-binding.mjs";
import { TRAVEL_DOC_ID, assembleTravelTables, PRODUCES as TRAVEL_PRODUCES } from "./travel-binding.mjs";
import { WEATHER_DOC_ID, assembleWeatherTables, PRODUCES as WEATHER_PRODUCES } from "./weather-binding.mjs";
import { ENCOUNTERS_DOC_ID, assembleEncounterTables, PRODUCES as ENCOUNTERS_PRODUCES } from "./encounters-binding.mjs";
import { VOYAGES_DOC_ID, assembleVoyageTables, PRODUCES as VOYAGES_PRODUCES } from "./voyages-binding.mjs";
import { TREASURE_DOC_ID, assembleTreasureTables, PRODUCES as TREASURE_PRODUCES, SUB_PRODUCES as TREASURE_SUB_PRODUCES } from "./treasure-binding.mjs";
import { applyMagicItemImport, MAGIC_ITEM_DOC_ID } from "./magic-item-binding.mjs";
import { applyLanguageImport, LANGUAGES_DOC_ID } from "./language-binding.mjs";
import { SURVIVAL_DOC_ID, assembleSurvivalTables, PRODUCES as SURVIVAL_PRODUCES } from "./survival-binding.mjs";
import { CONDITIONS_DOC_ID, assembleConditionTables, PRODUCES as CONDITIONS_PRODUCES } from "./conditions-binding.mjs";
import { FORAGING_DOC_ID, assembleForagingTables, PRODUCES as FORAGING_PRODUCES } from "./foraging-binding.mjs";
import { SEARCHING_DOC_ID, assembleSearchingTables, PRODUCES as SEARCHING_PRODUCES } from "./searching-binding.mjs";
import { applySurveyMisreadImport } from "./transforms/survey-misread.mjs";
import { applyShieldVariantsImport, SHIELD_VARIANTS_DOC_ID } from "./transforms/shield-variants.mjs";
import { applyMonsterStandInsImport } from "./transforms/monster-stand-ins.mjs";
import { CITY_TRAVEL_DOC_ID, assembleCityTravelTables, PRODUCES as CITY_TRAVEL_PRODUCES } from "./city-travel-binding.mjs";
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
import { syncHeldRaceTongues, keysByBook } from "./importing.mjs";
import { mintHumanKits } from "./importing/human-kit-bundles.mjs";
import { ensure, getDoc } from "../lib/tables.mjs";
import { pageReadsOf } from "../lib/table-codecs.mjs";
import "./raw-tables.mjs";
import { notifyFault } from "../lib/notify.mjs";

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
  assembling(CONDITIONS_DOC_ID, assembleConditionTables, CONDITIONS_PRODUCES),
  assembling(FORAGING_DOC_ID, assembleForagingTables, FORAGING_PRODUCES),
  assembling(SEARCHING_DOC_ID, assembleSearchingTables, SEARCHING_PRODUCES),
  // The survey's misread edge joins the searching document the binding above assembles.
  { id: SEARCHING_DOC_ID, apply: applySurveyMisreadImport },
  // The shield usage grid (JJ p. 408) joins the equipment document the weapon-switch read fills.
  { id: SHIELD_VARIANTS_DOC_ID, apply: applyShieldVariantsImport },
  // The labels a monster grid's notes explain join the encounters document the binding above assembles.
  { id: ENCOUNTERS_DOC_ID, apply: applyMonsterStandInsImport },
  assembling(CITY_TRAVEL_DOC_ID, assembleCityTravelTables, CITY_TRAVEL_PRODUCES),
  assembling(FLIGHT_DOC_ID, assembleFlightTables, FLIGHT_PRODUCES),
  assembling(FORMATION_DOC_ID, assembleFormationTables, FORMATION_PRODUCES),
  assembling(EXPERIENCE_DOC_ID, assembleExperienceTables, EXPERIENCE_PRODUCES),
  { id: CALENDAR_DOC_ID, apply: applyCalendarImport },
  assembling(LIGHT_DOC_ID, assembleLightTables, LIGHT_PRODUCES),
  assembling(DELVE_ENCOUNTER_DOC_ID, assembleDelveEncounterTables, DELVE_ENCOUNTER_PRODUCES),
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
  { ...assembling(VOYAGES_DOC_ID, assembleVoyageTables, VOYAGES_PRODUCES), label: "voyage", shown: (r) => r.assembled },
  { ...assembling(TREASURE_DOC_ID, assembleTreasureTables, TREASURE_PRODUCES, TREASURE_SUB_PRODUCES), label: "treasure", shown: (r) => r.assembled },
  // A book list that was read and could not place is named: the Journal's list still stands in its place.
  { id: MAGIC_ITEM_DOC_ID, label: "magic-item", apply: () => applyMagicItemImport({ keys: keysByBook() }), shown: (r) => (r.unplaced?.length ? { assembled: r.assembled, unplaced: r.unplaced } : r.assembled) },
]);

/**
 * Loads the tables the two phases read: each document's page reads by name, then the document whole.
 * @param {string[]} docIds
 * @returns {Promise<void>}
 */
async function loadReadTables(docIds) {
  for (const docId of docIds) {
    const reads = pageReadsOf(docId);
    if (reads.length) await ensure(docId, reads);
    await ensure(docId);
  }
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
  await loadReadTables(docIds);
  if (named.has(BUILDER_DOC_ID)) {
    try {
      const assembled = await assembleBuilderImport();
      console.log(`${MODULE_ID} | class-builder tables assembled`, assembled);
      // The magic values and races the JJ does not print, assembled over its own.
      await ensure(BUILDER_DOC_ID);
      console.log(`${MODULE_ID} | class-builder extra values assembled`, await assembleExtraBuilderImport());
    } catch (error) {
      console.error(`${MODULE_ID} | class-builder assembly failed`, error);
      notifyFault("warn", `${MODULE_ID} | class builder: ${error.message}`);
    }
  }
  for (const { id, label, apply, shown } of ASSEMBLED) {
    if (!named.has(id)) continue;
    try {
      const result = await apply();
      if (result.assembled.length) console.log(`${MODULE_ID} | ${label} tables assembled`, shown(result));
    } catch (error) {
      console.error(`${MODULE_ID} | ${label} table binding failed`, error);
      notifyFault("warn", `${MODULE_ID} | ${label} tables: ${error.message}`);
    }
  }
  for (const { id, apply } of SIMPLE_BINDINGS) {
    if (!named.has(id)) continue;
    try {
      const result = await apply();
      if (result.assembled.length) console.log(`${MODULE_ID} | ${id} tables assembled`, result.assembled);
    } catch (error) {
      console.error(`${MODULE_ID} | ${id} table binding failed`, error);
      notifyFault("warn", `${MODULE_ID} | ${id} tables: ${error.message}`);
    }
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
      notifyFault("warn", `${MODULE_ID} | class builder: ${error.message}`);
    }
    // The races the JJ does not print, from the same document's raw tables.
    try {
      console.log(`${MODULE_ID} | class-builder extra races`, await applyExtraRaces({ repair }));
    } catch (error) {
      console.error(`${MODULE_ID} | class-builder extra races failed`, error);
      notifyFault("warn", `${MODULE_ID} | class builder races: ${error.message}`);
    }
    // The same document's armour limits on abilities, stamped after the builder
    // write so a failure in either leaves the other standing.
    try {
      const limited = await applyThiefLimitImport();
      console.log(`${MODULE_ID} | armour-limit binding`, limited);
    } catch (error) {
      console.error(`${MODULE_ID} | armour-limit binding failed`, error);
      notifyFault("warn", `${MODULE_ID} | armour limits: ${error.message}`);
    }
  }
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
      notifyFault("warn", `${MODULE_ID} | languages: ${error.message}`);
    }
  }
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
      notifyFault("warn", `${MODULE_ID} | troop kits: ${error.message}`);
    }
  }
  // A race Item this apply wrote takes its tongues from the classes already
  // held, so a race that lands after its classes is not left empty.
  if (named.has(BUILDER_DOC_ID) || named.has(LANGUAGES_DOC_ID)) {
    try {
      await syncHeldRaceTongues();
    } catch (error) {
      console.error(`${MODULE_ID} | race tongue sync failed`, error);
      notifyFault("warn", `${MODULE_ID} | race tongues: ${error.message}`);
    }
  }
}
