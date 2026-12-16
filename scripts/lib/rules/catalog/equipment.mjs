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
    maneuverDisarm: { shape: "record", columns: ["disarm:integer", "twoHandedSave:integer"] },
    maneuverPenalties: { shape: "record", columns: ["forceBack:integer", "incapacitate:integer", "knockDown:integer", "overrun:integer", "sunderShaft:integer", "sunder:integer", "wrestling:integer"] },
    combatTrickery: { shape: "record", columns: ["reduction:integer", "saveMod:integer", "noSaveReduction:integer"] },
    maneuverQualities: { shape: "record", columns: ["entangling:integer", "flexible:integer", "incapacitating:integer"] },
    hookedWeapon: { shape: "record", columns: ["reduction:integer", "saveMod:integer"] },
    scavengedCaps: { shape: "record", columns: ["penalty:integer"] },
    spellBookPages: { shape: "record", columns: ["pages:integer"] },
    spellBookBlank: { shape: "record", columns: ["value:number"] },
    spellBookScribing: { shape: "record", columns: ["perLevel:number"] },
    weaponSwitch: { shape: "record", columns: ["sheatheDraw:choice", "sheathe:choice", "drop:choice", "pickUp:choice", "readyShield:choice"], choices: { sheatheDraw: "$accessCosts", sheathe: "$accessCosts", drop: "$accessCosts", pickUp: "$accessCosts", readyShield: "$accessCosts" } },
  },
};

export default catalog;
