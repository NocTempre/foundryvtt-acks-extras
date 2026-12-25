// @ts-check
/**
 * The morale document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "morale",
  tables: {
    monsterMorale: { shape: "record", columns: ["bands:json", "hpLost1:number", "hpLost1Label:string", "hpLost2:number", "hpLost2Label:string", "outnumber1:number", "outnumber1Label:string", "outnumber2:number", "outnumber2Label:string", "groupLost1:number", "groupLost1Label:string", "groupLost2:number", "groupLost2Label:string", "noRetreat:number", "noRetreatLabel:string"] },
    moraleChecks: { shape: "record", columns: ["groupDue:number", "creatureDue:number", "hpLost1Top:integer", "hpLost1Of:integer", "hpLost2Top:integer", "hpLost2Of:integer", "groupLost1Top:integer", "groupLost1Of:integer", "groupLost2Top:integer", "groupLost2Of:integer", "outnumber2:integer"] },
    hirelingObedience: { shape: "record", columns: ["bands:json", "company1:number", "company1Label:string", "company2:number", "company2Label:string", "company3:number", "company3Label:string", "company4:number", "company4Label:string", "customary:number", "customaryLabel:string", "casualties:number", "casualtiesLabel:string", "risk1:number", "risk1Label:string", "risk2:number", "risk2Label:string", "risk3:number", "risk3Label:string", "risk4:number", "risk4Label:string", "mercenary:number", "mercenaryLabel:string", "insistPenalty:number", "begrudgingLoyalty:number", "begrudgingTask:number", "begrudgingTurns:number"] },
    hirelingObedienceText: { shape: "record", columns: ["refuses:string", "begrudging:string", "compliant:string"] },
  },
};

export default catalog;
