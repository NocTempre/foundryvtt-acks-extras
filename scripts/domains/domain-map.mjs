/* global game, foundry, Hooks */
/**
 * Domains on the map: the DOMAIN layer a scene's Regions say, the Domains map mode,
 * and a domain's territory rows read off the map. The one file of this
 * feature that touches battlemap, which names no feature: both registries are
 * battlemap's, and everything registered here reads the world's domain actors.
 *
 * A hex is a domain's where a Region that names the domain's uuid holds it
 * (`flags["acks-extras"].domain`). The layer
 * derives the hex's territory — the domain's class — which a territory painted
 * on the hex overrides. A domain deleted leaves regions naming a uuid nothing
 * answers to: such a hex derives nothing, and the mode draws it in one neutral
 * colour so the Judge can find the Region.
 */
import { DOMAIN_TYPE, LANG_PREFIX } from "./constants.mjs";
import { allDomains, isDomain } from "./domains.mjs";
import {
  borderTier, domainColors, domainRecord, hexCountOf, realmChain, realmOrder, territoryRows,
} from "./domain-logic.mjs";
import { indexPlaces } from "../lib/place-logic.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";
import { actorSocket } from "../lib/actor-socket.mjs";
import { makeLoc } from "../lib/util.mjs";
import {
  hexLabelFromOffset, isHexScene, layerCellsOf, paintLayerChanged, registerPaintLayer,
} from "../battlemap/terrain-paint.mjs";
import { layerPlan, registerMapMode } from "../battlemap/map-modes.mjs";

const loc = makeLoc(LANG_PREFIX);

/** The layer's key, which is also the map mode's and the `source` a derived territory names. */
export const DOMAIN_LAYER = "domain";

/** Region flag holding the painted value: the domain's uuid. */
export const DOMAIN_FLAG = "domain";

/** The colour of a hex painted into a domain no longer in the world. */
export const ORPHAN_COLOR = "#8a8a8a";

/**
 * A border's weight by how high in the realm it runs (`borderTier`): a realm's
 * edge, then the line between a sovereign's vassals, then anything deeper.
 */
const TIER_WEIGHTS = Object.freeze([1.75, 1, 0.6]);

/** The world's domains as realm records, their index and their colours, read fresh on every ask. */
function realm() {
  const records = allDomains().map(domainRecord);
  return { records, index: indexPlaces(records), colors: domainColors(records) };
}

const domainAt = (uuid) => (uuid ? allDomains().find((d) => d.uuid === uuid) ?? null : null);

/** A painted value's name: its domain's, or what a hex of a domain no longer in the world reads as. */
const labelOf = (uuid) => domainAt(uuid)?.name || loc("map.unknownDomain");

registerPaintLayer({
  key: DOMAIN_LAYER,
  flag: DOMAIN_FLAG,
  regionsOnly: true,
  title: `${LANG_PREFIX}.map.layer`,
  values: () => realmOrder(realm().records),
  label: labelOf,
  color: (uuid) => realm().colors.get(uuid) ?? ORPHAN_COLOR,
  socket: (write) => actorSocket({ write, takes: isDomain, refusal: loc("sheet.notADomain"), types: [DOMAIN_TYPE] }),
  // A hex's class is its domain's (RR §VIII.3); a domain not yet classified, or gone, implies none.
  derives: { key: "territory", of: (uuid) => domainAt(uuid)?.system?.classification || null },
});

/**
 * The Domains mode's legend: each domain painted on the scene in its colour,
 * in realm order, a vassal named under its liege, and one row for hexes of a
 * domain no longer in the world. A hex with no border holds no domain.
 * @returns {{rows: Array<{color: string, label: string}>, unpainted: null, stripes: null}}
 */
export function domainLegend(scene) {
  const { records, index, colors } = realm();
  const present = new Set(layerPlan(scene, DOMAIN_LAYER).map((h) => h.value));
  const rows = realmOrder(records).filter((uuid) => present.has(uuid)).map((uuid) => {
    const chain = realmChain(uuid, index);
    const name = index.get(uuid)?.name || loc("sheet.unnamed");
    const liege = chain.length > 1 ? (index.get(chain.at(-2))?.name || loc("sheet.unnamed")) : null;
    return { color: colors.get(uuid), label: liege ? loc("map.under", { name, liege }) : name };
  });
  if ([...present].some((uuid) => !index.has(uuid))) rows.push({ color: ORPHAN_COLOR, label: loc("map.unknownDomain") });
  return { rows, unpainted: null, stripes: null };
}

/** The weight of a side between two painted values, from where their realm chains part. */
export function domainWeights() {
  const { index } = realm();
  return (uuid, across) => TIER_WEIGHTS[Math.min(borderTier(uuid, across, index), TIER_WEIGHTS.length - 1)];
}

registerMapMode({
  key: DOMAIN_LAYER,
  label: `${LANG_PREFIX}.map.mode`,
  plan: (scene) => layerPlan(scene, DOMAIN_LAYER),
  legend: domainLegend,
  weights: domainWeights,
});

/**
 * Every hex painted into a domain, on every hex scene of the world:
 * `[{sceneUuid, sceneName, key, label}]`, `key` the offset key and `label` the
 * hex's name on the map.
 */
export function paintedHexesOf(domain) {
  const uuid = domain?.uuid;
  if (!uuid) return [];
  // A hex two domains' Regions hold counts for the one that answers there alone.
  return [...(game.scenes ?? [])].filter(isHexScene).flatMap((scene) => layerCellsOf(scene, DOMAIN_LAYER)
    .filter((cell) => cell.value === uuid)
    .map(({ key }) => {
      const [i, j] = key.split(":").map(Number);
      return { sceneUuid: scene.uuid, sceneName: scene.name ?? "", key, label: hexLabelFromOffset({ i, j }) };
    }));
}

/** A domain's territory with the map read in (`territoryRows`): its stored rows, then a row per painted hex none names. */
export function territoryOf(domain) {
  return territoryRows(rowsOf(domain?.system?.territory), paintedHexesOf(domain));
}

/** The hexes a domain covers, its painted ones included (`hexCountOf` over `territoryOf`). */
export function hexCountFor(domain) {
  return hexCountOf(territoryOf(domain));
}

/** The domain fields the map draws from: its name labels the legend, its liege places its colour and border, its class is the hex's. */
const DRAWN_FIELDS = Object.freeze(["name", "system.parentUuid", "system.classification"]);

/**
 * Redraw the map when a domain it draws changes with no
 * region written: one is made or deleted, or renamed, given another liege or
 * another class. Called once, at init.
 */
export function installDomainMap() {
  const changed = () => paintLayerChanged(DOMAIN_LAYER);
  Hooks.on("createActor", (actor) => {
    if (isDomain(actor)) changed();
  });
  Hooks.on("deleteActor", (actor) => {
    if (isDomain(actor)) changed();
  });
  Hooks.on("updateActor", (actor, change) => {
    if (isDomain(actor) && DRAWN_FIELDS.some((path) => foundry.utils.hasProperty(change, path))) changed();
  });
}
