// @ts-check
/** What befalls a ruler raising troops, an army on campaign and heroes in a foray, read from the `vagaries` document (JJ 111-117), and a ruler at peace (VOP 1-9). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "vagaries",
  tables: {
    recruitment: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "text:string", "does:string", "classSteps:integer", "classMonths:string"] },
    war: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "text:string", "does:string"] },
    battle: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "text:string", "does:string"] },
    peace: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "text:string", "detail:string", "does:string"] },
    peaceFigures: {
      shape: "record",
      columns: [
        "plagueNear:number", "plagueOpen:number", "plagueFew:number", "plagueBase:number", "emigrationDice:string", "emigrationPer:number", "emigrationBase:number",
        "pretenderBelow:number", "catastropheDice:string", "catastrophePer:number", "catastropheLossDice:string", "catastropheLossGp:number",
        "catastropheMonths:string", "assassinChance:number", "assassinDice:string", "assassinLess:number", "assassinLeast:number", "ruinGp:number",
        "cropFailureLand:number", "cropFailureDice:string", "cropFailurePer:number", "cropFailureNext:number", "armyPassesGp:number", "armyPassesBr:number",
        "hysteriaChance:number", "hysteriaHd:number", "hysteriaPer:number", "hysteriaRoll:number", "hysteriaScapegoats:number", "hysteriaWorse:number",
        "hysteriaReturns:string", "hysteriaSoon:number", "vanishingDays:string", "vanishingWeeks:string", "vanishingRansom:number", "thiefGp:number",
        "vassalStrifeFavored:number", "vassalStrifeSpurned:number", "courtSpyLevel:number", "courtSpyMonths:string", "feudMen:number", "feudPer:number",
        "feudWillDice:string", "feudWillPlus:number", "feudOtherDice:string", "factionsHijinks:number", "tradeSlowsMonths:string", "tradeSlowsSteps:number",
        "tributeLateWeeks:string", "strongholdDice:string", "strongholdTimes:number", "strongholdStoneDice:string", "strongholdStoneTimes:number",
        "censureChance:number", "censureDice:string", "censureNext:number", "idleTroopsMorale:number", "scandalRoll:number", "scandalMonths:string",
        "briberyShare:number", "briberyBlind:number", "malcontentsDice:string", "malcontentsLevel:number", "malcontentsNext:number", "syndicateChance:number",
        "popularNext:number", "ambitionLoyalty:number", "censusBase:number", "censusDice:string", "censusLess:number", "censusStep:number", "censusUp:number",
        "censusDown:number", "petLoyalty:number", "visitorBelow:number", "greatVisitorAbove:string", "letterDice:string", "letterGp:number", "charterHexes:string",
        "soldierLevel:number", "soldierDice:string", "soldierDrop:number", "petitionDice:string", "petitionPlus:number", "petitionLoyalty:number", "cultBelow:number",
        "cultLeast:number", "heroAge:number", "heroAgeDice:string", "heroWoundDice:string", "heroWoundLess:number", "heroMarksDice:string", "heroMarksLess:number",
        "partyBarony:number", "partyViscounty:number", "partyCounty:number", "partyDuchy:number", "partyPrincipality:number", "partyKingdom:number",
        "partyEmpire:number", "envoyBelow:number", "sageGp:number", "artisanChance:number", "artisanGp:number", "artisanShare:number", "artisanFine:number",
        "artisanFinest:number", "artisanCourt:number", "innovationBarony:number", "innovationViscounty:number", "innovationCounty:number", "innovationDuchy:number",
        "innovationPrincipality:number", "innovationKingdom:number", "innovationEmpire:number", "tradeBoomsMonths:string", "tradeBoomsSteps:number",
        "foreignSettlersDice:string", "foreignSettlersPer:number", "foreignSettlersBase:number", "foreignSettlersMonths:string", "caravanDice:string",
        "caravanWagons:number", "caravanBarges:number", "caravanLeader:number", "caravanCargoDice:string", "caravanCargo:number", "caravanGp:number",
        "youthBest:number", "youthDice:string", "youthAge:number", "youthAgeDice:string", "colonyPer:number", "architectBarony:number", "architectViscounty:number",
        "architectCounty:number", "architectDuchy:number", "architectPrincipality:number", "architectKingdom:number", "architectEmpire:number", "architectPct:number",
        "giftGp:number", "hoardNext:number", "harvestLand:number", "harvestNext:number", "settlersDice:string", "settlersPer:number", "settlersMonths:string",
        "blessedBase:number", "blessedLost:number", "blessedNext:number", "courtiers:string",
      ],
    },
    diseases: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "bonus:integer", "lasts:string", "unit:string", "diesBy:integer"] },
    figures: {
      shape: "record",
      columns: [
        "allyGp:number", "biddingDice:string", "biddingStep:number", "biddingMonths:string", "captainLoyalty:number", "crusaderChance:number", "mageChance:number",
        "casterCounty:string", "casterDuchy:string", "casterKingdom:string", "foreignLoyalty:number", "veteranChance:number", "soldierBelow:number", "stoutTimes:number",
        "cropTimes:number", "cropPeriods:number", "tributeGp:number", "profitPct:number", "profitSeasons:string", "monthsOut:number", "footDuchy:number",
        "horseDuchy:number", "footKingdom:number", "horseKingdom:number", "footCounty:number", "horseCounty:number", "magazineDice:string", "magazineDays:string",
        "raidSupplyPct:number", "raidRecon:number", "lieutenantCounty:number", "captainCounty:number", "lieutenantDuchy:number", "captainDuchy:number",
        "lieutenantKingdom:number", "captainKingdom:number", "campSpeed:number", "campSpies:number", "peasantRecon:number", "goodOmenMorale:number",
        "goodOmenRoll:number", "illOmenMorale:number", "illOmenRoll:number", "legendMorale:number", "guideSpeedPct:number", "ministerDice:string",
        "ministerLevel:string", "ministerMorale:number", "crewedLevel:number", "spyFacts:string", "stormWeeks:string", "boonClass:number", "shortHp:number",
        "shortAttack:number", "falseSpeedPct:number", "falseRecon:number", "forayDice:string", "ambushSurprise:number", "ambushDistance:number", "standardStake:number",
        "standardMorale:number", "stoneRound:string", "stoneTarget:number", "stoneDamage:string", "trapWalk:number", "trapRun:number", "trapDie:number",
        "trapFall:string", "trapSpikes:string", "trapSpikeDamage:string", "culminationRounds:number", "culminationHd:number", "debrisDamage:string", "coverHide:number",
        "deserterRound:string", "deserterHd:number", "fireDamage:string", "fireSight:number", "fogSight:number", "heightAttack:number", "marauderRound:string",
        "marauderHd:number", "monsterRound:string", "monsterHd:number", "pilesMorale:number", "bodyDice:string", "bodyStep:number", "bodyMorale:number",
        "reliefRound:string", "reliefHd:number", "arrowRound:string", "arrowTarget:number", "arrowDamage:string",
      ],
    },
  },
};

export default catalog;
