// @ts-check
/** What a dungeon gives the caster who rules it, and what a congregation and divine power do, read from the `devotion` document (RR 386-388, 421-422). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "devotion",
  tables: {
    enticeProse: { shape: "record", columns: ["lairTimes:number"] },
    attuneProse: { shape: "record", columns: ["fullShare:string", "walkFeet:integer", "attuneFeet:integer"] },
    drawProse: { shape: "record", columns: ["aweTarget:integer", "arcanePct:integer"] },
    flockProse: { shape: "record", columns: ["flockPer:integer", "flockFamilies:integer", "flockGp:integer", "callGp:integer", "callDice:string", "strayDice:string", "strayPer:integer"] },
    altarProse: { shape: "record", columns: ["altarDayGp:integer", "altarFeet:integer", "altarGp:integer"] },
    blessingProse: { shape: "record", columns: ["fieldFamilies:integer", "fieldGp:integer"] },
    sacredProse: { shape: "record", columns: ["fieldLandGp:integer", "awryFace:integer", "rulerDays:integer", "rulerLevel:integer", "rulerMonths:integer", "rulerMorale:integer"] },
  },
};

export default catalog;
