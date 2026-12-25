// @ts-check
/**
 * The monsters document's tables: the size tables, the training roles, and the
 * grids and prose rows the monster sheet, the group generator and the load rule
 * read. A beastman grid is a `jsonMap`: a result per printed row, its breeds'
 * cells in the value.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "monsters",
  tables: {
    sizeFrontage: { shape: "lines", columns: ["$sizeColumns"] },
    sizeBands: { shape: "lines", columns: ["$sizeColumns"] },
    sizeSquare: { shape: "lines", columns: ["feet:number"] },
    trainingRoles: { shape: "records", columns: ["label:string"] },
    attackThrowByHd: { shape: "lines", columns: ["throw:number"] },
    fighterSaves: { shape: "rows", columns: ["paralysis:number", "death:number", "blast:number", "implements:number", "spells:number", "min:number", "max:number"] },
    leaderLadder: { shape: "lines", columns: ["hd:string"] },
    leaderSteps: { shape: "record", columns: ["rowsChampion:number", "rowsSubChieftain:number", "rowsChieftain:number", "bonusMinHd:number", "bonusFactorChieftain:number", "acChampion:number", "acSubChieftain:number", "acChieftain:number", "damageChampion:number", "damageSubChieftain:number", "damageChieftain:number"] },
    beastmanTroops: { shape: "lines", columns: ["ac:number", "move:number", "morale:number", "hd:string", "damage:string", "wage:number", "note:string", "kind:string", "troop:string"] },
    beastmenByType: { shape: "lines", columns: ["naturalAc:number", "kind:string"] },
    damageDieConversion: { shape: "lines", columns: ["col1:string", "col2:string", "col3:string", "col4:string", "col5:string", "die:string"] },
    loadRule: { shape: "record", columns: ["maxMultiple:number", "speedShare:number"] },
    humanoidLoad: { shape: "record", columns: ["step1Extra:number", "step1Speed:number", "step2Multiple:number", "step2Speed:number", "step3Multiple:number", "step3Speed:number"] },
    defaultScore: { shape: "record", columns: ["score:number"] },
    naturalWeaponDamage: { shape: "lines", columns: ["weapons:json"] },
    bodyForms: { shape: "lines", columns: ["example:string", "label:string"] },
    beastmanVillage: { shape: "jsonMap" },
    beastmanLeaders: { shape: "jsonMap" },
    beastmanSpecialTroops: { shape: "jsonMap" },
    beastmanTraits: { shape: "jsonMap" },
    beastmanTroopRules: { shape: "records", columns: ["label:string", "attack:number", "acReduction:number", "armourBump:number", "xpAbilities:number", "carry:json", "vulnerableAttack:number", "damageDiceTimes:number", "opponentSurprise:number", "targetCondition:string", "targetBand:string", "proficiency:string", "waivesCharge:string", "waivesRun:string", "initiative:number", "avoidSurprise:number", "overrunPenaltyCut:number", "opponentSave:number", "mounts:json", "alongside:json"] },
    beastmanEquipment: { shape: "jsonMap" },
    beastmanLoadouts: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string"] },
    loadoutsPage207: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string"] },
    loadoutsPages217To231: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string"] },
    loadoutsPage244: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string"] },
    loadoutsLeader219: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string", "member:string", "rank:string"] },
    loadoutsLeader221: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string", "member:string", "rank:string"] },
    loadoutsGuard221: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string", "member:string", "rank:string"] },
    loadoutsLeader225: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string", "member:string", "rank:string"] },
    loadoutsLeader231: { shape: "records", columns: ["label:string", "items:string", "page:number", "book:string", "scope:string", "member:string", "rank:string"] },
    beastmanTraitRules: { shape: "records", columns: ["label:string", "naturalDice:json", "outnumber_min:integer", "outnumber_max:integer", "attack:number", "damage:number", "morale:number", "outnumberedMorale:number", "targetCondition:string", "round:number", "strategy:number", "proficiencyRanks:number", "proficiency:string", "treasurePct:number", "beastDice:string", "waivesRun:string", "armourBump:number", "saveKind:string", "immunityTurns:number", "condition:string", "durationTurns:number", "durationMinutes:number", "subjectKinds:string", "whileEngaged:string"], pairs: ["outnumber"] },
    beastmanOrganisation: { shape: "records", columns: ["archerShare:number", "archerRound:string", "warriorShare:number", "warriorRound:string", "specialShare:number", "specialRound:string", "moraleWhileChieftain:number", "commonWarrior:number", "commonLeaderPerHd:number", "wageExtra:number", "wageEvery:number", "wageMin:number", "battleAttack:number", "battleCite:string"] },
    strengthAttack: { shape: "jsonMap" },
  },
};

export default catalog;
