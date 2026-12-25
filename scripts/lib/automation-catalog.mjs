// @ts-check
/**
 * Every switch on the Automations form, by area, in the form's order. `OWN`
 * are the ones this table makes: a world setting of the same key, on by
 * default, worded in `lang/en.json` under the key. `FEATURE` are world
 * settings a feature registers itself. Data only: ESLint and the settings
 * reference read it too.
 */

/** The switches registered from this table. */
export const OWN = Object.freeze({
  fights: /** @type {const} */ ([
    "automateCharges",
    "automateCleaves",
    "automateShotsNearMelee",
    "automateLongWeapons",
    "automateClambering",
    "automateStructureHits",
    "automateVehicleFights",
    "automateMonsterStrength",
    "automateConditionalAbilities",
    "automateDamagePrompt",
    "automateSplash",
    "automateNonlethal",
    "automateDelayedDamage",
    "automateZeroHp",
    "automateTurnStartAttacks",
    "automateCaltrops",
    "automateRunning",
    "automateCrossingTurns",
    "automateBait",
    "automateFearInFight",
    "automateGroupsInFights",
    "automateGrog",
    "automateSearchFallen",
  ]),
  magic: /** @type {const} */ ([
    "automateSpellBuild",
  ]),
  delves: /** @type {const} */ ([
    "colorFactionWalls",
  ]),
  games: /** @type {const} */ (["automateBouts", "automateBets", "automateRecords", "automateSchool"]),
});

/** The switches a feature's own settings are. */
export const FEATURE = Object.freeze({
  fights: /** @type {const} */ ([
    "attackSide",
    "rollAutomation",
    "proficiencyEnforcement",
    "ammoTracking",
    "overlayManeuvers",
    "overlayMounted",
    "surpriseCard",
    "initiativeCard",
    "moraleReminder",
    "moralePage",
  ]),
  delves: /** @type {const} */ ([
    "restRequired",
    "lightItemEnforcement",
    "mapperNeedsLight",
    "manageFog",
    "fuzzMeasurement",
    "ownXpDealing",
  ]),
  journeys: /** @type {const} */ ([
    "travelEncounters",
    "settlementStraggling",
    "advanceWorldTime",
  ]),
  people: /** @type {const} */ ([
    "enforceHenchmanLimit",
    "autoRollCalamity",
    "wageReminders",
  ]),
  markets: /** @type {const} */ ([
    "marketsEnforceCaps",
    "marketsRandomTariff",
    "marketsContinueVisits",
  ]),
  magic: /** @type {const} */ ([]),
  tokens: /** @type {const} */ ([
    "manageVision",
    "syncTokenLight",
  ]),
  optional: /** @type {const} */ ([
    "useErrata",
    "chargenBonusDice",
    "chargenArrangeScores",
    "chargenTradePoints",
    "chargenWithoutPackage",
    "firstLevelHitPoints",
    "staticInitiative",
    "largeAttackers",
    "unitCleaves",
    "overlayShieldVariants",
    "overlayItemLoss",
    "overlayNamed",
    "overlayScavenged",
    "overlayEnclosingHelm",
    "livingExpenses",
    "enableBtaCaste",
  ]),
  games: /** @type {const} */ ([]),
  upkeep: /** @type {const} */ ([
    "autoRepairReferences",
    "pruneEmptyLocations",
  ]),
});

/** @typedef {(typeof OWN)[keyof typeof OWN][number] | (typeof FEATURE)[keyof typeof FEATURE][number]} AutomationKey */
