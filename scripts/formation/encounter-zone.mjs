/* global foundry, CONFIG, game */
import { MODULE_ID } from "./constants.mjs";
import { getPartyToken } from "./formation-model.mjs";
import { regionArea, truePartyPoint, zonesUnder } from "./zones.mjs";
import { DELVE_ZONE_DEFAULTS, composeZones, sourceLayers } from "./zone-layers.mjs";

/**
 * "Encounter Zone" scene-region behavior: draw a Region over part of a map and
 * attach this behavior to key wandering-monster encounters to that zone — a
 * custom RollTable and, optionally, overrides for the throw cadence and target
 * value (0 = inherit the module settings). When the party token stands inside
 * the region, the zone's configuration wins over the formation's default table
 * and the world settings.
 *
 * The delve and the city read EVERY zone under the party token and compose
 * them field by field, smallest first (`delveZones`, `zone-layers.mjs`). A
 * journey does the same under the party's true position (`journeyZones`) and
 * has fields of its own: the cadence a zone imposes and the throws End Day
 * makes inside it.
 *
 * The point-in-region geometry is shared with every other zone behavior and
 * lives in `zones.mjs`, which also states why these extend `RegionBehaviorType`.
 */

/** The region behavior type id of an encounter zone. */
export const ENCOUNTER_ZONE_TYPE =`${MODULE_ID}.encounterZone`;

/**
 * How a zone paces a journey's throws, besides inheriting (blank): one throw
 * on entering, or End Day's own counts in place of the per-unit throws.
 */
export const JOURNEY_CADENCES = Object.freeze(["entry", "periods"]);

/**
 * The journey cadence as a select. A function, so the labels are localized
 * when the field renders; it falls back to the key rather than throwing,
 * because core validates a stored value against it outside any try.
 */
function journeyCadenceChoices() {
  const say = (key) => game?.i18n?.localize?.(key) ?? key;
  return Object.fromEntries(JOURNEY_CADENCES.map((c) => [c, say(`ACKS-FORMATION.ENCOUNTER_ZONE.CADENCE.${c}`)]));
}

/** The behavior's data model: the table, the delve's overrides, and the journey's. */
export class EncounterZoneBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
  static LOCALIZATION_PREFIXES = ["ACKS-FORMATION.ENCOUNTER_ZONE"];

  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      tableUuid: new fields.DocumentUUIDField({ type: "RollTable" }),
      // In dungeon turns; a journey never reads it.
      encounterEvery: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      // No ceiling on the target or the throw counts: the die it is thrown on
      // is imported and a schema cannot read it; a target the die cannot reach
      // never hits.
      encounterTarget: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      // Which floor this is. Compared against the monster level of the table
      // that named the monster (JJ p. 36); 0 means "do not scale".
      dungeonLevel: new fields.NumberField({ required: true, initial: 0, min: 0, max: 20, integer: true }),
      // Blank inherits; the select's blank option is core's, added for a blank field.
      journeyCadence: new fields.StringField({ required: true, blank: true, initial: "", choices: journeyCadenceChoices }),
      dayThrows: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      nightThrows: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
    };
  }
}

/** Register the behavior subtype (called from the init hook). */
export function registerEncounterZone() {
  CONFIG.RegionBehavior.dataModels[ENCOUNTER_ZONE_TYPE] = EncounterZoneBehavior;
  if (CONFIG.RegionBehavior.typeIcons) CONFIG.RegionBehavior.typeIcons[ENCOUNTER_ZONE_TYPE] = "fa-solid fa-dice-d6";
}

/** Zones as composable layers: `{area, fields, region, behavior}` each, in the order given. */
const asLayers = (hits) => hits.map(({ region, behavior }) => ({ area: regionArea(region), fields: behavior.system ?? {}, region, behavior }));

/**
 * The encounter zones under the party token, composed field by field,
 * smallest zone first (`composeZones` over `DELVE_ZONE_DEFAULTS`): what the
 * delve's throw and the city's turn read. A zone that states only some
 * figures takes the rest from the zone around it.
 *
 * @returns {{fields: object, sources: object, layers: object[], regions: RegionDocument[], name: string}}
 *   `fields` and `sources` are `composeZones`'s; each layer is `{area, fields,
 *   region, behavior}` for one zone the party stands in, in scene order;
 *   `regions` are the distinct regions that supplied the interval or the
 *   target, smallest first, and `name` their names joined, empty with none: the
 *   zones a rhythm is credited to. A party with no token, or standing in no
 *   zone, gets every field at its default.
 */
export function delveZones(formation) {
  const token = getPartyToken(formation);
  const layers = asLayers(token ? zonesUnder(token, ENCOUNTER_ZONE_TYPE) : []);
  const composed = composeZones(layers, DELVE_ZONE_DEFAULTS);
  const rhythm = { sources: { encounterEvery: composed.sources.encounterEvery, encounterTarget: composed.sources.encounterTarget } };
  const regions = sourceLayers(rhythm)
    .sort((a, b) => a.area - b.area || layers.indexOf(a) - layers.indexOf(b))
    .map((layer) => layer.region);
  return { ...composed, layers, regions, name: regions.map((region) => region.name).join(", ") };
}

/**
 * The encounter zones under a journeying party's TRUE position (the footprint
 * of the token `truePartyPoint` names), composed field by field, smallest zone
 * first (`composeZones`).
 *
 * @returns {{fields: object, sources: object, layers: object[], regions: RegionDocument[]}}
 *   `fields` and `sources` are `composeZones`'s; each layer is `{area, fields,
 *   region, behavior}` for one zone the party stands in, in scene order;
 *   `regions` are the distinct regions that supplied a field. A party with no
 *   token, or standing in no zone, gets every field at its default and empty
 *   lists.
 */
export function journeyZones(formation) {
  const at = truePartyPoint(formation);
  const layers = asLayers(at ? zonesUnder(at.token, ENCOUNTER_ZONE_TYPE) : []);
  const composed = composeZones(layers);
  return { ...composed, layers, regions: sourceLayers(composed).map((layer) => layer.region) };
}
