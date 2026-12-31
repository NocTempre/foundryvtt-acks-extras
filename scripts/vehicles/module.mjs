/* global CONFIG, Hooks, foundry, fromUuidSync */
/**
 * Vehicles: carts, wagons, galleys and sailing ships as documents.
 *
 * This feature owns the `acks-extras.vehicle` Actor sub-type and registers its
 * model and sheet HERE and only here. The registration is unconditional — a
 * sub-type whose model fails to register leaves every vehicle in the world as
 * an unreadable actor, which is a worse failure than any capability check
 * could be guarding against.
 */
import { VEHICLE_TYPE } from "./constants.mjs";
import VehicleData from "./vehicle-data.mjs";
import { registerVehicleSheet } from "./vehicle-sheet.mjs";
import { speed, boarding, damage, navigation, voyage, berths, occupants, stations, seaThrows, hold, deploy } from "./published.mjs";
import { writeStructureDamage } from "./structure-damage.mjs";
import { registerStructureDamage } from "../lib/item-run.mjs";
import { acksExtras } from "../namespace.mjs";
import { handOver } from "../lib/storage.mjs";
import { isPrimaryGM } from "../lib/util.mjs";
import { listsGoods, refuseGoods } from "../lib/bundles.mjs";
import { isCurrency } from "../lib/item-model.mjs";
import { isLocation } from "../lib/place-kind.mjs";
import { expectTables } from "../lib/tables.mjs";
import { vehicleSets } from "./rules.mjs";
import { ENGINE_DOC } from "./engine.mjs";
import { TRAVEL_DOC, VOYAGES_DOC } from "./vehicle-speed.mjs";

Hooks.once("init", () => {
  CONFIG.Actor.dataModels[VEHICLE_TYPE] = VehicleData;
  registerVehicleSheet();
  // A burst's hand-on lands on a vessel's structure through this writer.
  registerStructureDamage(writeStructureDamage);
  // What this feature will READ from the registry, declared so the import UX
  // can name what a world is missing. The values themselves never ship.
  expectTables(TRAVEL_DOC, ["terrainMultipliers", "roads", "roadLimits", "draftEquivalents"]);
  expectTables(ENGINE_DOC, ["artilleryRatings", "artilleryNotes", "artilleryScatter", "artilleryAim", "fireSiphon"]);
  expectTables(VOYAGES_DOC, [
    "windStrength",
    "windDirection",
    "windRolls",
    "pointsOfSail",
    "gale",
    "fishing",
    "scurvy",
    "seaWeather",
    "tacking",
    "navigation",
    "hazardThrow",
    "hazards",
    "damageShares",
    "repair",
    "rounding",
    "berth",
    "crew",
    "masterMariner",
    "seatRanks",
    "hunger",
    "mast",
    "day",
  ]);
});

/**
 * Freight dragged OUT of a vehicle onto another actor's sheet is moved, not
 * copied. Core's cross-actor item drop creates a copy and leaves the original
 * where it was, which on a wagon doubles the load; this hands it over through
 * the family's one transfer instead, which also refuses a seat that does not
 * control both ends. A vehicle's own sheet reaches this hook like any actor
 * sheet, and freight dragged between two vehicles is moved here; a location is
 * left to its own, which stores the goods under whose they are rather than
 * handing them over.
 * Coin is left to the sheet it lands on: every sheet hands coin over or
 * refuses it by one rule (the lib's `landCoin`), and that rule moves it too.
 * A target whose sheet lists no goods is refused the freight, neither moved
 * nor copied. A faction's, a party's and a group's sheet reach this hook, so a
 * hold's goods dropped on a group are refused in the same words
 * (`refuseGoods`) before the group's kit drop sees them; a unit's binds its
 * own drop and refuses there.
 */
Hooks.on("dropActorSheetData", (target, _sheet, data) => {
  if (data?.type !== "Item" || !data.uuid) return;
  const item = fromUuidSync(data.uuid);
  const source = item?.parent;
  if (source?.documentName !== "Actor" || source.type !== VEHICLE_TYPE) return;
  if (!target || source.uuid === target.uuid || isLocation(target) || isCurrency(item)) return;
  if (target.type !== VEHICLE_TYPE && !listsGoods(target)) {
    refuseGoods(target);
    return false;
  }
  void handOver(source, target, [{ id: item.id }]);
  return false;
});

/**
 * A hull put back above zero retires its sinking countdown, so a later
 * sinking starts a fresh one. Written by the lead Judge's client only, so one
 * edit is one write however many seats watch it.
 */
Hooks.on("updateActor", (actor, changes) => {
  if (actor.type !== VEHICLE_TYPE || !isPrimaryGM()) return;
  if (!foundry.utils.hasProperty(changes ?? {}, "system.shp.value")) return;
  void seaThrows.clearSinkingClockIfAfloat(actor);
});

/**
 * Published because `landSpeed`/`seaSpeeds` are what another module (a
 * caravan cost, a wagon train's day) wants rather than its own reading of
 * the tables. Trap to note: `voyageDay` counts a vessel's day where a
 * marching party counts a dedicated march's — compare
 * through `compareToMarch`, never by setting the two day-figures side by side.
 */
// apiVersion: bumped on additive changes; a removal is a new major. See
// docs/vehicles/DECISIONS.md, "The sea's numbers come off the page too
// (Path B completes)."
acksExtras.vehicles = {
  apiVersion: 6,
  VEHICLE_TYPE,
  ...speed,
  // The land speed's readers load the travel tables, then answer a promise, null where they did not load.
  ...vehicleSets.travel.api({ travelMultiplier: speed.travelMultiplier, draftEquivalent: speed.draftEquivalent, draftPull: speed.draftPull, landSpeed: speed.landSpeed }),
  ...boarding,
  ...damage,
  ...navigation,
  ...voyage,
  ...berths,
  ...occupants,
  ...stations,
  ...seaThrows,
  ...hold,
  // Deploying as a place: `deployVehicle`, `strikeVehicle`, `deploymentOf`,
  // `deploySite`.
  ...deploy,
  // The voyage readers load the voyage tables and answer null where they did not load; its commands load them and then run.
  ...vehicleSets.sea.api({
    masterMarinerRank: speed.masterMarinerRank,
    isMasterMariner: speed.isMasterMariner,
    windSpec: speed.windSpec,
    windFor: speed.windFor,
    conditionMultiplier: speed.conditionMultiplier,
    stowedMastFeet: speed.stowedMastFeet,
    seaSpeeds: speed.seaSpeeds,
    cargoRemaining: speed.cargoRemaining,
    spellAreaFactor: damage.spellAreaFactor,
    damageToVessel: damage.damageToVessel,
    sinkFormula: damage.sinkFormula,
    repairPlan: damage.repairPlan,
    roundVoyage: damage.roundVoyage,
    roundCombat: damage.roundCombat,
    navigationThrow: navigation.navigationThrow,
    reducedSpeed: navigation.reducedSpeed,
    hazardThrow: navigation.hazardThrow,
    hazardSpec: navigation.hazardSpec,
    kelpHours: navigation.kelpHours,
    lightenChance: navigation.lightenChance,
    voyageHours: voyage.voyageHours,
    milesPerHour: voyage.milesPerHour,
    voyageDay: voyage.voyageDay,
    berthStone: berths.berthStone,
    crewTradeCredit: berths.crewTradeCredit,
    seatQualification: occupants.seatQualification,
    derivedSkills: occupants.derivedSkills,
    occupantsOf: occupants.occupantsOf,
    unproficientHand: stations.unproficientHand,
    handsOf: stations.handsOf,
    effectiveCrewRoles: stations.effectiveCrewRoles,
    stationsFor: stations.stationsFor,
    holdFrom: hold.holdFrom,
    holdOf: hold.holdOf,
  }),
  ...vehicleSets.both.api({ compareToMarch: voyage.compareToMarch }),
  openNavigationDialog: vehicleSets.sea.command(seaThrows.openNavigationDialog),
  openHazardDialog: vehicleSets.sea.command(seaThrows.openHazardDialog),
  startSinkingClock: vehicleSets.sea.command(seaThrows.startSinkingClock),
  tickSinkingClock: vehicleSets.sea.command(seaThrows.tickSinkingClock),
};
