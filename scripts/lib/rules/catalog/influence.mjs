// @ts-check
/**
 * The influence document: the three throws' modifier, reaction and attitude figures, the hiring, loyalty and offer tables, the bribe and aging figures, and the printed lines each outcome reads.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "influence",
  tables: {
    diplomacyModifiers: { shape: "record", columns: ["alignMatch:number", "alignMismatch:number", "lairChar:number", "lairTarget:number", "diplomacyProf:number", "mysticAura:number", "brandishing:number", "believesHarmed:number", "evidenceHarmed:number", "personallyHarmed:number"] },
    intimidationModifiers: {
      shape: "record",
      columns: [
        "outnumberYou1:number", "outnumberYou1Label:string", "outnumberYou2:number", "outnumberYou2Label:string", "outnumberYou3:number", "outnumberYou3Label:string",
        "outnumberTarget1:number", "outnumberTarget1Label:string", "outnumberTarget2:number", "outnumberTarget2Label:string", "outnumberTarget3:number", "outnumberTarget3Label:string",
        "lairChar:number", "lairTarget:number", "weaponChar:number", "weaponTarget:number", "magicChar:number", "magicTarget:number", "levelGapChar:number", "levelGapTarget:number",
        "levelGapMin:json", "intimidationProf:number", "mysticAura:number", "sawFriendsHurt:number",
      ],
    },
    seductionModifiers: { shape: "record", columns: ["agePerCategory:number", "socialPerRank:number", "levelGapHigh:number", "levelGapLow:number", "levelGapMin:json", "alone:number", "friendsPresent:number", "mysticAura:number", "seductionProf:number", "performanceArt:number", "tookAdvantageFriends:number", "tookAdvantageTarget:number"] },
    apparentLevel: { shape: "record", columns: ["perLevel:number"] },
    hiringOffer: { shape: "record", columns: ["bands:json", "slanderPenalty:number", "refusalPenalty:number"] },
    diplomacyReaction: { shape: "record", columns: ["bands:json", "shift1:number", "shift2:number", "shift3:number", "shift4:number", "shift5:number"] },
    intimidationReaction: { shape: "record", columns: ["bands:json", "shift1:number", "shift2:number", "shift3:number", "shift4:number", "shift5:number"] },
    seductionReaction: { shape: "record", columns: ["bands:json", "shift1:number", "shift2:number", "shift3:number", "shift4:number", "shift5:number"] },
    diplomacyAttitude: { shape: "record", columns: ["attitude0:number", "attitude1:number", "attitude3:number", "attitude4:number"] },
    intimidationAttitude: { shape: "record", columns: ["attitude0:number", "attitude1:number", "attitude3:number"] },
    seductionAttitude: { shape: "record", columns: ["attitude0:number", "attitude1:number", "attitude3:number", "attitude4:number"] },
    hirelingLoyalty: { shape: "record", columns: ["bands:json"] },
    loyaltyChanges: { shape: "record", columns: ["fanatic:number", "grudging:number", "elan:number", "forcedServitude:number", "start:number", "levelGain:number", "calamity:number", "critical:number", "grievous:number", "mortal:number", "tamperingModerate:number", "tamperingMajor:number", "comrade:number"] },
    irrefusableOffer: { shape: "record", columns: ["oppositeAlignment:number", "bands:json", "hesitateLoyalty:number", "acceptLoyalty:number", "elanLoyalty:number"] },
    mysticAura: { shape: "record", columns: ["at:number"] },
    bribeTiers: { shape: "record", columns: ["tier1:number", "tier2:number", "tier3:number"] },
    bribeCrime: { shape: "record", columns: ["natural:number"] },
    characterAging: { shape: "jsonMap" },
    diplomacyResultText: { shape: "lines", columns: ["text:string"] },
    intimidationResultText: { shape: "lines", columns: ["text:string"] },
    seductionResultText: { shape: "lines", columns: ["text:string"] },
    intimidationNotes: { shape: "record", columns: ["intimidated:string", "overawed:string"] },
    irrefusableOfferText: { shape: "record", columns: ["betrayal:string", "escape:string", "hesitate:string", "accept:string", "acceptElan:string"] },
    attemptTime: { shape: "rows", columns: ["count:number", "unit:string", "time:string"] },
    bribeCost: { shape: "jsonMap" },
    ageAdjustments: { shape: "lines", columns: ["progressive:string"] },
    agingRule: { shape: "record", columns: ["floor:number", "window:string"] },
    hiringOfferText: { shape: "record", columns: ["refuseSlander:string", "refuse:string", "tryAgain:string", "accept:string", "acceptElan:string"] },
    hirelingLoyaltyText: { shape: "record", columns: ["hostility:string", "resignation:string", "grudging:string", "loyal:string", "fanatic:string"] },
  },
};

export default catalog;
