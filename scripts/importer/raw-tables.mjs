/**
 * The raw tables: the page reads an import assembles its finished tables from.
 * They are held for the session and never stored (`RAW_TABLES`). Every other
 * extraction with no codec written by hand is finished, and its codec is
 * derived here.
 *
 * A binding's `PRODUCES` maps each engine table to the raw table(s) it is
 * assembled from, so a raw table is a source of that map which no hand codec
 * stores. A new binding with page reads is listed in `BINDINGS`.
 *
 * Each finished table's sources are declared here too (`declareSources`): the
 * raw tables its `PRODUCES` entry names, and the books of a table gathered from
 * several.
 */
import { PRODUCES as TREASURE_PRODUCES } from "./treasure-binding.mjs";
import { PRODUCES as MAGIC_ITEM_PRODUCES } from "./magic-item-binding.mjs";
import { PRODUCES as HARVEST_PRODUCES } from "./harvest-binding.mjs";
import { ABILITY_VOCAB_DOC_ID, PRODUCES as ABILITY_VOCAB_PRODUCES } from "./ability-vocab-binding.mjs";
import { PRODUCES as BOOK_ART_PRODUCES } from "./book-art-binding.mjs";
import { BUILDER_DOC_ID, PRODUCES as BUILDER_PRODUCES } from "./builder-binding.mjs";
import { PRODUCES as CALENDAR_PRODUCES } from "./calendar-binding.mjs";
import { PRODUCES as CITY_TRAVEL_PRODUCES } from "./transforms/city-perils.mjs";
import { PRODUCES as CONDITIONS_PRODUCES } from "./transforms/missed-days.mjs";
import { PRODUCES as DELVE_ENCOUNTER_PRODUCES } from "./delve-encounter-binding.mjs";
import { PRODUCES as ENCOUNTERS_PRODUCES } from "./encounters-binding.mjs";
import { PRODUCES as EXPERIENCE_PRODUCES } from "./experience-binding.mjs";
import { PRODUCES as FLIGHT_PRODUCES } from "./flight-binding.mjs";
import { PRODUCES as FOLLOWERS_PRODUCES } from "./followers-binding.mjs";
import { PRODUCES as FORAGING_PRODUCES } from "./foraging-binding.mjs";
import { PRODUCES as FORMATION_PRODUCES } from "./formation-binding.mjs";
import { PRODUCES as LIGHT_PRODUCES } from "./light-binding.mjs";
import { PRODUCES as SEARCHING_PRODUCES } from "./searching-binding.mjs";
import { PRODUCES as SURVIVAL_PRODUCES } from "./survival-binding.mjs";
import { PRODUCES as TRAVEL_PRODUCES } from "./travel-binding.mjs";
import { PRODUCES as VOYAGES_PRODUCES } from "./voyages-binding.mjs";
import { PRODUCES as WEAPON_PRODUCES, WEAPON_PROSE_DOC_ID } from "./weapon-binding.mjs";
import { PRODUCES as WEATHER_PRODUCES } from "./weather-binding.mjs";
import { PRODUCES as BUILDER_VALUES_PRODUCES } from "./importing/builder-values.mjs";
import { PRODUCES as BED_REST_PRODUCES } from "./transforms/bed-rest.mjs";
import { PRODUCES as DISEASES_PRODUCES } from "./transforms/diseases.mjs";
import { PRODUCES as EARNINGS_PRODUCES } from "./transforms/earnings.mjs";
import { PRODUCES as RIVER_PRODUCES } from "./transforms/river-depth.mjs";
import { PRODUCES as EARSHOT_PRODUCES } from "./transforms/earshot.mjs";
import { PRODUCES as GEAR_AIDS_PRODUCES } from "./transforms/gear-aids.mjs";
import { PRODUCES as LIVING_STANDARDS_PRODUCES } from "./transforms/living-standards.mjs";
import { PRODUCES as HERBS_PRODUCES } from "./transforms/herbs.mjs";
import { PRODUCES as FAVORS_PRODUCES } from "./transforms/favors.mjs";
import { PRODUCES as BATTLES_PRODUCES } from "./transforms/battles.mjs";
import { PRODUCES as SIEGES_PRODUCES } from "./transforms/sieges.mjs";
import { PRODUCES as CAMPAIGNS_PRODUCES } from "./transforms/campaigns.mjs";
import { PRODUCES as CREATIONS_PRODUCES } from "./transforms/creations.mjs";
import { PRODUCES as CREATURES_PRODUCES } from "./transforms/creatures.mjs";
import { PRODUCES as ITEM_DESIGN_PRODUCES } from "./transforms/item-design.mjs";
import { PRODUCES as FORAYS_PRODUCES } from "./transforms/forays.mjs";
import { PRODUCES as NPCS_PRODUCES } from "./transforms/npcs.mjs";
import { PRODUCES as STOCKING_PRODUCES } from "./transforms/stocking.mjs";
import { PRODUCES as BUILDINGS_PRODUCES } from "./transforms/buildings.mjs";
import { PRODUCES as REALMS_PRODUCES } from "./transforms/realms.mjs";
import { PRODUCES as POWER_PRODUCES } from "./transforms/power-places.mjs";
import { PRODUCES as SITES_PRODUCES } from "./transforms/sites.mjs";
import { PRODUCES as BODIES_PRODUCES } from "./transforms/bodies.mjs";
import { PRODUCES as TOWNS_PRODUCES } from "./transforms/towns.mjs";
import { PRODUCES as HIJINKS_PRODUCES } from "./transforms/hijinks.mjs";
import { PRODUCES as FORTUNES_PRODUCES } from "./transforms/fortunes.mjs";
import { PRODUCES as SENATE_PRODUCES } from "./transforms/senate.mjs";
import { PRODUCES as INCURSIONS_PRODUCES } from "./transforms/incursions.mjs";
import { PRODUCES as VAGARIES_PRODUCES } from "./transforms/vagaries.mjs";
import { PRODUCES as PEACE_PRODUCES } from "./transforms/peace-vagaries.mjs";
import { PRODUCES as MONSTER_STAND_INS_PRODUCES } from "./transforms/monster-stand-ins.mjs";
import { PRODUCES as RUN_ROUNDS_PRODUCES } from "./transforms/run-rounds.mjs";
import { PRODUCES as SHIELD_VARIANTS_PRODUCES } from "./transforms/shield-variants.mjs";
import { PRODUCES as SURVEY_MISREAD_PRODUCES } from "./transforms/survey-misread.mjs";
import { PRODUCES as TERRAIN_FINDS_PRODUCES } from "./transforms/terrain-finds.mjs";
import { PRODUCES as TERRAIN_SIGHT_PRODUCES } from "./transforms/terrain-sight.mjs";
import { PRODUCES as WANDERING_PRODUCES } from "./transforms/wandering-monsters.mjs";
import { PRODUCES as MARCH_PRODUCES } from "./transforms/march.mjs";
import { PRODUCES as SEA_VOYAGE_PRODUCES } from "./transforms/sea-voyage.mjs";
// Every codec, so that which tables have one is known below.
import "../lib/rules/catalog.mjs";
import "../lib/wound-codecs.mjs";
import "../lib/encounter-codecs.mjs";
import "../lib/people-codecs.mjs";
import "../lib/treasure-codecs.mjs";
import "../lib/harvest-codecs.mjs";
import "../lib/calendar-codecs.mjs";
import "../lib/equipment-codecs.mjs";
import "../lib/henchmen-codecs.mjs";
import "../lib/magic-item-codecs.mjs";
import { EXTRACTION_BOOKS } from "./table-extractions.mjs";
import { codecFor, declareRawTables, declareSources, isDerivedCodec } from "../lib/table-codecs.mjs";

/**
 * The bindings with page reads, each a `PRODUCES` map (`{docId: {engineTable: rawTable|rawTable[]|null}}`).
 * @type {readonly Record<string, Record<string, string|string[]|null>>[]}
 */
const BINDINGS = Object.freeze([BATTLES_PRODUCES, SIEGES_PRODUCES, TREASURE_PRODUCES, MAGIC_ITEM_PRODUCES, HARVEST_PRODUCES, BODIES_PRODUCES, ABILITY_VOCAB_PRODUCES, BOOK_ART_PRODUCES, BUILDER_PRODUCES, CALENDAR_PRODUCES, CITY_TRAVEL_PRODUCES, CONDITIONS_PRODUCES, CREATIONS_PRODUCES, CREATURES_PRODUCES, ITEM_DESIGN_PRODUCES, DELVE_ENCOUNTER_PRODUCES, ENCOUNTERS_PRODUCES, EXPERIENCE_PRODUCES, FLIGHT_PRODUCES, FOLLOWERS_PRODUCES, FORAGING_PRODUCES, FORMATION_PRODUCES, LIGHT_PRODUCES, SEARCHING_PRODUCES, SURVIVAL_PRODUCES, TRAVEL_PRODUCES, VOYAGES_PRODUCES, WEAPON_PRODUCES, WEATHER_PRODUCES, BUILDER_VALUES_PRODUCES, MONSTER_STAND_INS_PRODUCES, RUN_ROUNDS_PRODUCES, SHIELD_VARIANTS_PRODUCES, SURVEY_MISREAD_PRODUCES, TERRAIN_FINDS_PRODUCES, TERRAIN_SIGHT_PRODUCES, WANDERING_PRODUCES, SEA_VOYAGE_PRODUCES, MARCH_PRODUCES, BED_REST_PRODUCES, DISEASES_PRODUCES, EARNINGS_PRODUCES, HERBS_PRODUCES, EARSHOT_PRODUCES, RIVER_PRODUCES, FAVORS_PRODUCES, HIJINKS_PRODUCES, SENATE_PRODUCES, FORTUNES_PRODUCES, INCURSIONS_PRODUCES, VAGARIES_PRODUCES, PEACE_PRODUCES, CAMPAIGNS_PRODUCES, NPCS_PRODUCES, STOCKING_PRODUCES, BUILDINGS_PRODUCES, REALMS_PRODUCES, SITES_PRODUCES, POWER_PRODUCES, TOWNS_PRODUCES, FORAYS_PRODUCES, GEAR_AIDS_PRODUCES, LIVING_STANDARDS_PRODUCES]);

/**
 * The raw names a `PRODUCES` map lists under `docId`: every source that is not itself one of its engine tables.
 * @param {Record<string, string|string[]|null>} map `{engineTable: rawTable|rawTable[]|null}`
 * @returns {string[]}
 */
const rawNames = (map) => Object.values(map).flatMap((from) => [from ?? []].flat()).filter((raw) => !(raw in map));

/**
 * Every extraction of `docId` that no hand codec stores, as keys: a derived codec is written for what this leaves.
 * @param {string} docId
 * @param {Iterable<string>} [ids] the extractions asked about; all of them by default
 * @returns {string[]}
 */
const unstored = (docId, ids = Object.keys(EXTRACTION_BOOKS[docId] ?? {})) =>
  [...ids].filter((id) => EXTRACTION_BOOKS[docId]?.[id] && (!codecFor(`${docId}.${id}`) || isDerivedCodec(`${docId}.${id}`))).map((id) => `${docId}.${id}`);

/**
 * `<docId>.<tableId>` of every raw table.
 * @type {ReadonlySet<string>}
 */
export const RAW_TABLES = new Set([
  ...BINDINGS.flatMap((produces) => Object.entries(produces).flatMap(([docId, map]) => unstored(docId, rawNames(map)))),
  // Inputs only world documents take, and documents that only feed another: no map names them under their own id.
  ...[BUILDER_DOC_ID, WEAPON_PROSE_DOC_ID, ABILITY_VOCAB_DOC_ID].flatMap((docId) => unstored(docId)),
  // Two reads with no stored form.
  "treasure.typeClassicRaw",
  "followers.classGrid",
]);
declareRawTables(RAW_TABLES);

/**
 * The sources one extraction gives the table assembled from it.
 * @param {string} docId the document that extracts it
 * @param {string} tableId
 * @returns {import("../lib/table-codecs.mjs").TableSource[]}
 */
const sourcesFrom = (docId, tableId) => EXTRACTION_BOOKS[docId][tableId].books.map((book) => ({ docId, tableId, book }));

/**
 * The sources of raw table `raw` as an engine document names it: extracted by that document, else by the first that does; none where no extraction has it.
 * @param {string} docId
 * @param {string} raw
 * @returns {import("../lib/table-codecs.mjs").TableSource[]}
 */
function rawSources(docId, raw) {
  const reader = [docId, ...Object.keys(EXTRACTION_BOOKS)].find((id) => EXTRACTION_BOOKS[id]?.[raw]);
  return reader ? sourcesFrom(reader, raw) : [];
}

for (const produces of BINDINGS) {
  for (const [docId, map] of Object.entries(produces)) {
    for (const [engine, from] of Object.entries(map)) declareSources(docId, engine, [from ?? []].flat().flatMap((raw) => rawSources(docId, raw)));
  }
}

// A table gathered from several books is read straight into the finished table, so no map names it.
for (const [docId, tables] of Object.entries(EXTRACTION_BOOKS)) {
  for (const [tableId, { gathered }] of Object.entries(tables)) {
    if (gathered) declareSources(docId, tableId, sourcesFrom(docId, tableId));
  }
}
