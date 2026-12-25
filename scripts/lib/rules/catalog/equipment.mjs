// @ts-check
/**
 * The equipment document's figure tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "equipment",
  tables: {
    weaponFinesse: { shape: "record", columns: ["sizes:json"] },
    unarmedStrike: { shape: "record", columns: ["damage:string"] },
    nonProficientUse: { shape: "record", columns: ["zeroLevelPenalty:integer"] },
    zeroLevelAttackThrow: { shape: "record", columns: ["attackThrow:integer"] },
    dualWeaponStyle: { shape: "record", columns: ["attack:integer"] },
    heavyHelm: { shape: "record", columns: ["surprise:integer", "listening:integer", "mortalWounds:integer"] },
    itemLoss: { shape: "record", columns: ["threshold:integer", "step:integer", "clothingStones:integer", "lightMax:integer", "heavyMin:integer", "acPerStone:integer"] },
    maneuverClamber: { shape: "record", columns: ["clamber:integer"] },
    maneuverDisarm: { shape: "record", columns: ["disarm:integer", "twoHandedSave:integer"] },
    maneuverPenalties: { shape: "record", columns: ["forceBack:integer", "incapacitate:integer", "knockDown:integer", "overrun:integer", "sunderShaft:integer", "sunder:integer", "wrestling:integer"] },
    combatTrickery: { shape: "record", columns: ["reduction:integer", "saveMod:integer", "noSaveReduction:integer"] },
    maneuverQualities: { shape: "record", columns: ["entangling:integer", "flexible:integer", "incapacitating:integer"] },
    hookedWeapon: { shape: "record", columns: ["reduction:integer", "saveMod:integer"] },
    scavengedCaps: { shape: "record", columns: ["penalty:integer"] },
    spellBookPages: { shape: "record", columns: ["pages:integer"] },
    spellBookBlank: { shape: "record", columns: ["value:number"] },
    spellBookScribing: { shape: "record", columns: ["perLevel:number"] },
    poisonUse: { shape: "record", columns: ["missiles:integer", "darts:integer", "secondSave:integer", "secondShare:number", "thirdSave:integer"] },
    shotNearMelee: { shape: "record", columns: ["past:integer", "engaged:integer", "eachRank:integer", "coverIgnored:integer"] },
    splashThrow: { shape: "record", columns: ["splash:string", "radiusFt:integer", "engaged:integer", "short:string", "medium:string", "long:string"] },
    sweepCleave: { shape: "record", columns: ["share:number"] },
    withdrawal: { shape: "record", columns: ["share:number"] },
    forcedBack: { shape: "record", columns: ["damage:string", "per:integer"] },
    mountedFall: { shape: "record", columns: ["damage:string"] },
    vehicleCover: { shape: "records", columns: ["ac:integer", "blast:integer"] },
    droppedBait: { shape: "record", columns: ["save:integer"] },
    caltrops: { shape: "record", columns: ["safeShare:number", "target:integer", "mountThrows:integer", "extraBag:integer", "combat:integer", "running:string", "fall:string"] },
    brokenShaft: { shape: "record", columns: ["attack:integer", "repairGp:number"] },
    brawlingKick: { shape: "record", columns: ["die:string", "attack:integer"] },
    nonlethalRecovery: { shape: "record", columns: ["perHour:integer"] },
    herbs: { shape: "gridRows", keyField: "herb", columns: ["herb:string", "heals:string", "bonus:integer", "helps:choice"], choices: { helps: ["poison", "disease", "injury"] }, nullKeys: ["heals", "bonus", "helps"] },
    gearAids: { shape: "gridRows", keyField: "gear", columns: ["gear:string", "helps:choice", "bonus:integer"], choices: { helps: ["theology", "performance", "injury"] } },
    mirrorAim: { shape: "record", columns: ["attack:integer"] },
    wolfsbaneStrike: { shape: "record", columns: ["save:choice", "rounds:integer"], choices: { save: ["death", "implements", "paralysis", "blast", "spell"] } },
    garlicWard: { shape: "record", columns: ["attack:integer"] },
    weaponSwitch: { shape: "record", columns: ["sheatheDraw:choice", "sheathe:choice", "drop:choice", "pickUp:choice", "readyShield:choice"], choices: { sheatheDraw: "$accessCosts", sheathe: "$accessCosts", drop: "$accessCosts", pickUp: "$accessCosts", readyShield: "$accessCosts" } },
  },
};

export default catalog;
