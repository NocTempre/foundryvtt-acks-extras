/* global foundry, CONFIG, game */
import { MODULE_ID } from "./constants.mjs";
import { getPartyToken } from "./formation-model.mjs";
import { truePartyPoint } from "./zones.mjs";
import { behaviorsUnder, regionArea } from "../lib/regions.mjs";
import { LAIR_SAYS } from "../lib/lair-ground.mjs";
import { itemCite } from "../lib/library.mjs";
import { sceneLayer } from "./scene-layer.mjs";
import { DELVE_ZONE_DEFAULTS, GROUND_ZONE_DEFAULTS, TRAVEL_ZONE_DEFAULTS, ZONE_LAYER_KEYS, atHour, composeZones, entryCadence, outwardFrom, sourceLayers, zoneAnswers } from "./zone-layers.mjs";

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
 * has fields of its own: the throws End Day makes inside it and the multiplier
 * on the day's miles (`journeyTravel`). The cadence is every mode's: a zone
 * that states `entry` throws on the party's crossing into it
 * (`zone-entry.mjs`), and a target after dark takes the place of the day's at
 * night in each layer before the layers compose (`atHour`).
 *
 * The point-in-region geometry is shared with every other zone behavior and
 * lives in `lib/regions.mjs`; `zones.mjs` states why these extend `RegionBehaviorType`.
 */

/** The region behavior type id of an encounter zone. */
export const ENCOUNTER_ZONE_TYPE = `${MODULE_ID}.encounterZone`;

/**
 * How a zone paces its throws, besides inheriting (blank): one throw on
 * entering, in every mode, or (on a journey) End Day's own counts in place of
 * the per-unit throws.
 */
export const JOURNEY_CADENCES = Object.freeze(["entry", "periods"]);

/**
 * The cadence as a select. A function, so the labels are localized
 * when the field renders; it falls back to the key rather than throwing,
 * because core validates a stored value against it outside any try.
 */
function journeyCadenceChoices() {
  const say = (key) => game?.i18n?.localize?.(key) ?? key;
  return Object.fromEntries(JOURNEY_CADENCES.map((c) => [c, say(`ACKS-FORMATION.ENCOUNTER_ZONE.CADENCE.${c}`)]));
}

/** What a zone may state of lairs, as a select; labelled as `journeyCadenceChoices` is. */
function lairChoices() {
  /** @type {{i18n?: {localize: (key: string) => string}}} */
  const { i18n } = typeof game === "undefined" ? {} : game;
  return Object.fromEntries(LAIR_SAYS.map((key) => [key, i18n ? i18n.localize(`ACKS-FORMATION.ENCOUNTER_ZONE.LAIR.${key}`) : key]));
}

/** The behavior's data model: the table or the place a hit names, the throw's figures, and the journey's. */
export class EncounterZoneBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
  static LOCALIZATION_PREFIXES = ["ACKS-FORMATION.ENCOUNTER_ZONE"];

  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      tableUuid: new fields.DocumentUUIDField({ type: "RollTable" }),
      // Nothing is thrown inside, whatever a larger zone or the scene says; an empty table says nothing.
      noRoll: new fields.BooleanField({ required: true, initial: false }),
      // Which rows of the table this zone reads, as `writeSaved` of `lib/table-walk.mjs` writes them.
      tableRows: new fields.StringField({ required: true, blank: true, initial: "" }),
      // With no table, a hit names this place and draws nothing. A journey never reads it.
      placeUuid: new fields.DocumentUUIDField({ type: "Actor" }),
      // In dungeon turns; a journey never reads it.
      encounterEvery: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      // No ceiling on the target or the throw counts: the die it is thrown on
      // is imported and a schema cannot read it; a target the die cannot reach
      // never hits.
      encounterTarget: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      // The target after dark; 0 keeps the one above.
      encounterTargetNight: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      // Whether whoever is met or lives inside is in their lair (`lib/lair-ground.mjs`); blank says nothing.
      lair: new fields.StringField({ required: true, blank: true, initial: "", choices: lairChoices }),
      // Which floor this is. Compared against the monster level of the table
      // that named the monster (JJ p. 36); 0 means "do not scale".
      dungeonLevel: new fields.NumberField({ required: true, initial: 0, min: 0, max: 20, integer: true }),
      // Blank inherits; the select's blank option is core's, added for a blank field.
      journeyCadence: new fields.StringField({ required: true, blank: true, initial: "", choices: journeyCadenceChoices }),
      dayThrows: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      nightThrows: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      // The multiplier on the day's miles inside the zone, in the place of the ground's own; 0 states none.
      travelFactor: new fields.NumberField({ required: true, initial: 0, min: 0 }),
      // The multiplier on how far a body is seen and an encounter opens on a journey; 0 states none.
      sightFactor: new fields.NumberField({ required: true, initial: 0, min: 0 }),
      // Whether End day leaves out the throws of a party resting here.
      restSafe: new fields.BooleanField({ required: true, initial: false }),
    };
  }
}

/** Register the behavior subtype (called from the init hook). */
export function registerEncounterZone() {
  CONFIG.RegionBehavior.dataModels[ENCOUNTER_ZONE_TYPE] = EncounterZoneBehavior;
  if (CONFIG.RegionBehavior.typeIcons) CONFIG.RegionBehavior.typeIcons[ENCOUNTER_ZONE_TYPE] = "fa-solid fa-dice-d6";
}

/**
 * Zones as composable layers: `{area, fields, region, behavior}` each, in the
 * order given, `fields` a plain object of the keys a zone states and each
 * layer's target read at the hour (`atHour`).
 */
const asLayers = (/** @type {{region: RegionDocument, behavior: {system?: Record<string, unknown>}}[]} */ hits, /** @type {{night?: boolean, scene?: import("./scene-layer.mjs").SceneHolder | null}} */ { night = false, scene = null } = {}) => /** @type {import("./encounter-use.mjs").Layer[]} */ atHour([...hits.map(({ region, behavior }) => {
  const system = behavior.system ?? {};
  return { area: regionArea(region), fields: Object.fromEntries(ZONE_LAYER_KEYS.map((key) => [key, system[key]])), region, behavior };
}), ...sceneLayer(scene)], { night });

/**
 * The encounter zones under the party token, composed field by field,
 * smallest zone first (`composeZones` over `DELVE_ZONE_DEFAULTS`): what the
 * delve's throw and the city's turn read. A zone that states only some
 * figures takes the rest from the zone around it. `night` reads each zone's
 * target after dark where it states one (`atHour`).
 *
 * @param {object} formation
 * @param {{night?: boolean, token?: TokenDocument|null}} [o] `token` stands in for the party's own
 * @returns {{fields: object, sources: object, layers: object[], regions: RegionDocument[], name: string, cadence: {entry: object|null, only: boolean}}}
 *   `fields` and `sources` are `composeZones`'s; each layer is `{area, fields,
 *   region, behavior}` for one zone the party stands in, in scene order, its
 *   target read at the hour; `cadence` is `entryCadence`'s answer;
 *   `regions` are the distinct regions that supplied the interval or the
 *   target, smallest first, and `name` their names joined, empty with none: the
 *   zones a rhythm is credited to. A party with no token, or standing in no
 *   zone, gets every field at its default.
 */
export function delveZones(formation, { night = false, token = /** @type {TokenDocument|null} */ (/** @type {unknown} */ (getPartyToken(formation))) } = {}) {
  const layers = asLayers(token ? behaviorsUnder(token, ENCOUNTER_ZONE_TYPE) : [], { night, scene: token?.parent });
  const composed = composeZones(layers, DELVE_ZONE_DEFAULTS);
  const rhythm = { sources: { encounterEvery: composed.sources.encounterEvery, encounterTarget: composed.sources.encounterTarget } };
  const regions = sourceLayers(rhythm)
    .sort((a, b) => a.area - b.area || layers.indexOf(a) - layers.indexOf(b))
    .map((layer) => layer.region);
  return { ...composed, layers, regions, name: regions.map((region) => region.name).join(", "), cadence: entryCadence(layers) };
}

/** Every encounter zone in force on one region, which may carry several; none for no region. */
const zonesOf = (/** @type {RegionDocument | undefined} */ region) => Array.from(region?.behaviors ?? []).filter((b) => b.type === ENCOUNTER_ZONE_TYPE && !b.disabled).map((behavior) => ({ region, behavior }));

/**
 * The throw a party's crossing into one zone owes: the zones named by `ids`
 * (the ones over the point it crossed at, `enteredId` among them) composed
 * from the entered zone outward and never from one inside it, each zone's
 * target read at the hour. Null where the zone is gone, is not an enabled
 * encounter zone or does not state the `entry` cadence itself.
 *
 * @param {Scene} scene
 * @param {string[]} ids  region ids on `scene`
 * @param {string} enteredId  the region crossed into
 * @param {{night?: boolean}} [o]
 * @returns {{fields: object, sources: object, layers: object[], regions: RegionDocument[], name: string, cadence: {entry: object, only: false}}|null}
 *   `composeZones`'s answer over the layers from the entered zone outward;
 *   `name` is the entered zone's
 */
export function entryZones(scene, ids, enteredId, { night = false } = {}) {
  const hits = [...new Set([enteredId, ...ids])]
    .map((id) => scene?.regions?.get?.(id))
    .filter((region) => region && !region.hidden)
    .flatMap(zonesOf);
  const layers = asLayers(hits, { night, scene });
  const entry = layers.find((layer) => layer.region.id === enteredId && layer.fields.journeyCadence === "entry");
  if (!entry) return null;
  const outward = outwardFrom(layers, entry);
  if (zoneAnswers(outward)?.noRoll) return null;
  return { ...composeZones(outward, DELVE_ZONE_DEFAULTS), layers: outward, regions: [entry.region], name: entry.region.name ?? "", cadence: { entry, only: false } };
}

/**
 * The encounter zones under a journeying party's TRUE position (the footprint
 * of the token `truePartyPoint` names), composed field by field, smallest zone
 * first (`composeZones`), each zone's target read at the hour (`night`).
 *
 * @param {object} formation
 * @param {{night?: boolean}} [o]
 * @returns {{fields: object, sources: object, layers: object[], regions: RegionDocument[]}}
 *   `fields` and `sources` are `composeZones`'s; each layer is `{area, fields,
 *   region, behavior}` for one zone the party stands in, in scene order;
 *   `regions` are the distinct regions that supplied a field. A party with no
 *   token, or standing in no zone, gets every field at its default and empty
 *   lists.
 */
export function journeyZones(formation, { night = false } = {}) {
  const at = truePartyPoint(formation);
  const layers = asLayers(at ? behaviorsUnder(at.token, ENCOUNTER_ZONE_TYPE) : [], { night, scene: at?.token.parent });
  const composed = composeZones(layers);
  return { ...composed, layers, regions: sourceLayers(composed).map((layer) => layer.region) };
}

/**
 * The multiplier on the day's miles that the encounter zones a journeying
 * party stands in state: the smallest zone that states one rules
 * (`composeZones` over `TRAVEL_ZONE_DEFAULTS`), read apart from the throws'
 * fields so a factor-only zone is credited with nothing else. `zoneIds` names
 * the zones to read in place of those under the party's token now: the regions
 * the party stood in after its last spend (`clock.zoneIds`), which is the end of
 * a leg the ground's own multiplier is read at, so a step is priced by one
 * end and one factor.
 *
 * @param {object} formation
 * @param {object} [o]
 * @param {string[]|null} [o.zoneIds] region ids on the party's scene, instead of the zones under its token
 * @returns {{factor: number, name: string, cite: string}|null} the factor, the
 *   zone that states it and the page its row cites (blank for a hand-made
 *   zone); null where no zone states one
 */
export function journeyTravel(formation, { zoneIds = null } = {}) {
  const at = truePartyPoint(formation);
  if (!at) return null;
  const hits = Array.isArray(zoneIds)
    ? zoneIds
        .map((id) => at.token.parent?.regions?.get?.(id))
        .flatMap(zonesOf)
    : behaviorsUnder(at.token, ENCOUNTER_ZONE_TYPE);
  const composed = composeZones(asLayers(hits), TRAVEL_ZONE_DEFAULTS);
  const layer = composed.sources.travelFactor;
  if (!layer) return null;
  return { factor: composed.fields.travelFactor, name: layer.region.name ?? "", cite: itemCite(layer.region) };
}

/**
 * What the ground a journeying party stands on does to its encounters: the
 * multiplier on sight, 1 where no zone states one, and the zone that hides it
 * while it rests, blank where none does. The smallest zone that states each rules.
 *
 * @param {object} formation
 * @returns {{sight: number, sightName: string, haven: string}}
 */
export function journeyGround(formation) {
  const at = truePartyPoint(formation);
  /** @type {unknown} */
  const composed = composeZones(asLayers(at ? behaviorsUnder(at.token, ENCOUNTER_ZONE_TYPE) : []), GROUND_ZONE_DEFAULTS);
  const { fields: { sightFactor }, sources } = /** @type {{fields: {sightFactor: number}, sources: Record<string, {region: {name: string}} | null>}} */ (composed);
  return { sight: sightFactor > 0 ? sightFactor : 1, sightName: sources["sightFactor"]?.region.name ?? "", haven: sources["restSafe"]?.region.name ?? "" };
}
