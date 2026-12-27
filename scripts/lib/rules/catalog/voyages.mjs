// @ts-check
/**
 * The voyages document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "voyages",
  tables: {
    windStrength: { shape: "ladder", columns: ["key:string", "min:number", "max:number", "sail:number", "oar:number", "nextDay:number"], optional: ["min", "sail", "oar", "nextDay"] },
    windDirection: { shape: "ladder", columns: ["key:string", "min:number", "max:number"] },
    windRolls: { shape: "record", columns: ["strength:string", "direction:string", "winter:number"] },
    pointsOfSail: { shape: "record", columns: ["beam:number", "broad:number", "madeGood:number", "strongTack:number", "masterPoints:number"] },
    gale: { shape: "record", columns: ["hour:string", "damage:string"] },
    seaWeather: { shape: "record", columns: ["fogSpeed:number", "snowSpeed:number", "fogNavigation:number", "rainNavigation:number"] },
    fishing: { shape: "record", columns: ["target:number", "survival:number", "feeds:number"] },
    scurvy: { shape: "record", columns: ["months:number", "loss:number", "recover:number"] },
    tacking: { shape: "record", columns: ["multiplier:number"] },
    berth: { shape: "record", columns: ["stone:number"] },
    crew: { shape: "record", columns: ["unproficientMissing:number"] },
    sailCrew: { shape: "record", columns: ["sailDayCrew:number"] },
    masterMariner: { shape: "record", columns: ["rank:number"] },
    seatRanks: { shape: "record", columns: ["captain:number", "navigator:number"] },
    hunger: { shape: "record", columns: ["underfed:number", "starving:number"] },
    mast: { shape: "record", columns: ["stowedFeet:number"] },
    day: { shape: "record", columns: ["hours:number"] },
    hazardThrow: { shape: "record", columns: ["captain:number", "masterMariner:number", "halfSpeed:number", "shallowDraft:number", "speedShare:number", "damageShare:number"] },
    river: { shape: "record", columns: ["safeFeet:number"] },
    repair: { shape: "record", columns: ["crewPerPoint:number", "seaFraction:number"] },
    rounding: { shape: "record", columns: ["voyageMiles:number", "combatFeet:number"] },
    damageShares: { shape: "record", columns: ["lightBallista:number", "heavyThird:number", "spells:number", "aoeDivisor:number", "sinkDice:string"] },
    navigation: { shape: "record", columns: ["targets:json", "oneArt:number", "bothArts:number"] },
    hazards: { shape: "jsonMap" },
  },
};

export default catalog;
