/**
 * Which tables of an imported document are the importer's page reads, and
 * which tables the engine reads from them. A binding's `PRODUCES` maps each
 * engine table to the raw table(s) it is assembled from, so the raw tables are
 * that map's values and the answer for one of them is the keys that name it.
 * The Ruledata Browser asks through `acksExtras.importer.rawTablesOf`, so it
 * lists a page read apart and refuses to edit what nothing reads.
 *
 * Only the bindings listed in `BINDINGS` are answered for; any other document
 * has no page reads marked. A page read whose codec was derived from its
 * extraction is read by the importer alone: it is marked (`markPageReads`), so a
 * whole-document load leaves it out and a phase loads it by name.
 */
import { PRODUCES as TREASURE_PRODUCES } from "./treasure-binding.mjs";
import { PRODUCES as MAGIC_ITEM_PRODUCES } from "./magic-item-binding.mjs";
import { PRODUCES as HARVEST_PRODUCES } from "./harvest-binding.mjs";
import { PRODUCES as ABILITY_VOCAB_PRODUCES } from "./ability-vocab-binding.mjs";
import { PRODUCES as BOOK_ART_PRODUCES } from "./book-art-binding.mjs";
import { PRODUCES as BUILDER_PRODUCES } from "./builder-binding.mjs";
import { PRODUCES as CALENDAR_PRODUCES } from "./calendar-binding.mjs";
import { PRODUCES as CITY_TRAVEL_PRODUCES } from "./city-travel-binding.mjs";
import { PRODUCES as CONDITIONS_PRODUCES } from "./conditions-binding.mjs";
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
import { PRODUCES as WEAPON_PRODUCES } from "./weapon-binding.mjs";
import { PRODUCES as WEATHER_PRODUCES } from "./weather-binding.mjs";
import { PRODUCES as BUILDER_VALUES_PRODUCES } from "./importing/builder-values.mjs";
import { PRODUCES as MONSTER_STAND_INS_PRODUCES } from "./transforms/monster-stand-ins.mjs";
import { PRODUCES as SHIELD_VARIANTS_PRODUCES } from "./transforms/shield-variants.mjs";
import { PRODUCES as SURVEY_MISREAD_PRODUCES } from "./transforms/survey-misread.mjs";
import "./table-extractions.mjs";
import { isDerivedCodec, markPageReads } from "../lib/table-codecs.mjs";

/** The bindings whose page reads the browser sets apart, each a `PRODUCES` map (`{docId: {engineTable: rawTable|rawTable[]|null}}`). */
const BINDINGS = Object.freeze([TREASURE_PRODUCES, MAGIC_ITEM_PRODUCES, HARVEST_PRODUCES, ABILITY_VOCAB_PRODUCES, BOOK_ART_PRODUCES, BUILDER_PRODUCES, CALENDAR_PRODUCES, CITY_TRAVEL_PRODUCES, CONDITIONS_PRODUCES, DELVE_ENCOUNTER_PRODUCES, ENCOUNTERS_PRODUCES, EXPERIENCE_PRODUCES, FLIGHT_PRODUCES, FOLLOWERS_PRODUCES, FORAGING_PRODUCES, FORMATION_PRODUCES, LIGHT_PRODUCES, SEARCHING_PRODUCES, SURVIVAL_PRODUCES, TRAVEL_PRODUCES, VOYAGES_PRODUCES, WEAPON_PRODUCES, WEATHER_PRODUCES, BUILDER_VALUES_PRODUCES, MONSTER_STAND_INS_PRODUCES, SHIELD_VARIANTS_PRODUCES, SURVEY_MISREAD_PRODUCES]);

/** Append `engine` to the list `raw` keeps in `out`, once. */
function addTo(out, raw, engine) {
  const list = (out[raw] ??= []);
  if (!list.includes(engine)) list.push(engine);
}

/**
 * The page reads of one document in a `PRODUCES` map: `{rawTable: [engineTable, …]}`,
 * each engine table in the map's order. A source of null names no raw table,
 * and a table that is itself an engine table of the document is never a page read.
 *
 * @param {Record<string, Record<string, string|string[]|null>>} produces
 * @param {string} docId
 * @returns {Record<string, string[]>}
 */
export function rawTablesFrom(produces, docId) {
  const map = produces?.[docId];
  if (!map) return {};
  const out = {};
  for (const [engine, from] of Object.entries(map)) {
    for (const raw of [].concat(from ?? [])) {
      if (typeof raw !== "string" || raw in map) continue;
      addTo(out, raw, engine);
    }
  }
  return out;
}

/**
 * The page reads of one imported document, `{rawTable: [engineTable, …]}`; empty
 * for a document no binding here assembles.
 * @param {string} docId
 * @returns {Record<string, string[]>}
 */
export function rawTablesOf(docId) {
  const out = {};
  for (const produces of BINDINGS) {
    for (const [raw, engines] of Object.entries(rawTablesFrom(produces, docId))) {
      for (const engine of engines) addTo(out, raw, engine);
    }
  }
  return out;
}

for (const produces of BINDINGS) {
  for (const docId of Object.keys(produces)) {
    markPageReads(docId, Object.keys(rawTablesOf(docId)).filter((raw) => isDerivedCodec(`${docId}.${raw}`)));
  }
}
