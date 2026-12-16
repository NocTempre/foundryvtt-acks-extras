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
import { isLocation } from "../lib/place.mjs";
import { expectTables } from "../lib/tables.mjs";
import { whenInHand } from "../lib/rules/rule-set.mjs";
import { vehicleSets } from "./rules.mjs";
import { TRAVEL_DOC, VOYAGES_DOC } from "./vehicle-speed.mjs";

Hooks.once("init", () => {
  CONFIG.Actor.dataModels[VEHICLE_TYPE] = VehicleData;
  registerVehicleSheet();
  // A burst's hand-on lands on a vessel's structure through this writer.
  registerStructureDamage(writeStructureDamage);
  // What this feature will READ from the registry, declared so the import UX
  // can name what a world is missing. The values themselves never ship.
  expectTables(TRAVEL_DOC, ["terrainMultipliers", "roads", "draftEquivalents"]);
  expectTables(VOYAGES_DOC, [
    "windStrength",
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
  apiVersion: 5,
  VEHICLE_TYPE,
  ...speed,
  // The land speed's readers answer what is held, and start the load, where the travel tables are not in hand.
  travelMultiplier: whenInHand(vehicleSets.travel, speed.travelMultiplier),
  draftEquivalent: whenInHand(vehicleSets.travel, speed.draftEquivalent),
  draftPull: whenInHand(vehicleSets.travel, speed.draftPull),
  landSpeed: whenInHand(vehicleSets.travel, speed.landSpeed),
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
  // The voyage readers answer null, and start the load, where the voyage tables are not in hand; its commands load them and then run.
  masterMarinerRank: whenInHand(vehicleSets.sea, speed.masterMarinerRank),
  isMasterMariner: whenInHand(vehicleSets.sea, speed.isMasterMariner),
  windSpec: whenInHand(vehicleSets.sea, speed.windSpec),
  windFor: whenInHand(vehicleSets.sea, speed.windFor),
  conditionMultiplier: whenInHand(vehicleSets.sea, speed.conditionMultiplier),
  stowedMastFeet: whenInHand(vehicleSets.sea, speed.stowedMastFeet),
  seaSpeeds: whenInHand(vehicleSets.sea, speed.seaSpeeds),
  cargoRemaining: whenInHand(vehicleSets.sea, speed.cargoRemaining),
  spellAreaFactor: whenInHand(vehicleSets.sea, damage.spellAreaFactor),
  damageToVessel: whenInHand(vehicleSets.sea, damage.damageToVessel),
  sinkFormula: whenInHand(vehicleSets.sea, damage.sinkFormula),
  repairPlan: whenInHand(vehicleSets.sea, damage.repairPlan),
  roundVoyage: whenInHand(vehicleSets.sea, damage.roundVoyage),
  roundCombat: whenInHand(vehicleSets.sea, damage.roundCombat),
  navigationThrow: whenInHand(vehicleSets.sea, navigation.navigationThrow),
  reducedSpeed: whenInHand(vehicleSets.sea, navigation.reducedSpeed),
  hazardThrow: whenInHand(vehicleSets.sea, navigation.hazardThrow),
  hazardSpec: whenInHand(vehicleSets.sea, navigation.hazardSpec),
  kelpHours: whenInHand(vehicleSets.sea, navigation.kelpHours),
  lightenChance: whenInHand(vehicleSets.sea, navigation.lightenChance),
  voyageHours: whenInHand(vehicleSets.sea, voyage.voyageHours),
  milesPerHour: whenInHand(vehicleSets.sea, voyage.milesPerHour),
  voyageDay: whenInHand(vehicleSets.sea, voyage.voyageDay),
  compareToMarch: whenInHand(vehicleSets.sea, voyage.compareToMarch),
  berthStone: whenInHand(vehicleSets.sea, berths.berthStone),
  crewTradeCredit: whenInHand(vehicleSets.sea, berths.crewTradeCredit),
  seatQualification: whenInHand(vehicleSets.sea, occupants.seatQualification),
  derivedSkills: whenInHand(vehicleSets.sea, occupants.derivedSkills),
  occupantsOf: whenInHand(vehicleSets.sea, occupants.occupantsOf),
  unproficientHand: whenInHand(vehicleSets.sea, stations.unproficientHand),
  handsOf: whenInHand(vehicleSets.sea, stations.handsOf),
  effectiveCrewRoles: whenInHand(vehicleSets.sea, stations.effectiveCrewRoles),
  stationsFor: whenInHand(vehicleSets.sea, stations.stationsFor),
  holdFrom: whenInHand(vehicleSets.sea, hold.holdFrom),
  holdOf: whenInHand(vehicleSets.sea, hold.holdOf),
  openNavigationDialog: vehicleSets.sea.command(seaThrows.openNavigationDialog),
  openHazardDialog: vehicleSets.sea.command(seaThrows.openHazardDialog),
  startSinkingClock: vehicleSets.sea.command(seaThrows.startSinkingClock),
  tickSinkingClock: vehicleSets.sea.command(seaThrows.tickSinkingClock),
};
