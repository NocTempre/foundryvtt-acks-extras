/**
 * Importing runtime — the Foundry side of docs/importer/BINDING-FOUNDRY.md.
 *
 * Loads the shipped cookbook database (cookbook/registers.json +
 * cookbook/<book>.json), executes entries through the DUMB executor against
 * the seat's own connected book, and binds executor output to acks documents:
 *   - GM import dialog: pick monsters -> Actors (stats, weapons with
 *     damage type + extraordinary-from-printed-color, abilities, spoils, art);
 *   - prose: the entry's own paragraphs are written into the document at
 *     import, page reference last (scripts/prose.mjs), and the world holds
 *     them from then on.
 *
 * The cookbook is read-only data; all judgment happened in the offline
 * pipeline. This file is the public import path: it holds no code and
 * re-exports each public name, by name, from the file under cookbook/ that
 * declares it.
 */

export {
  UNLINED_LINE, lineOf, bookOfCookbookId, isContentId, lineOfClaim, initCookbook, loadCookbook, cookbookContentFile,
  cookbookRegisters, cookbookPostRows, cookbookSessionDoc, cookbookBookFile, cookbookEntry, cookbookCite, cookbookCount, cookbookScenePages, cookbookWalledScenes, offeredHere, isAbilityEntry,
  classEntries, vehicleEntries, merchandiseEntries, variationEntries, trapEntries, spellEntries, abilityEntries,
  cookbookAbilityIds, cookbookEquipmentIds,
} from "./importing/state.mjs";
export {
  packOptsFor, withRewrite, isRewriting, writeRowBlock, keepsJudgeFigure, keepsJudgeProse, writeJournalPage,
  wasRewritten, createDoc, itemIds, WRITE_CHUNK, createDocs, claimActorImport, forgetImportedIndex, importedItemFor,
  importedActorFor, importedDocs, holdingLibrary, importedItemsByName, ensureItemFolder,
} from "./importing/target.mjs";
export { abilityIcon, bindAbility, languageGrantPatch, refForPrintedName, preferredId } from "./importing/abilities.mjs";
export {
  buildExtras, bindStatsScalars, proficiencyPools, proficiencyResolver, bindProficiency, bindMonster, templateOption,
  refillMonster, bindLegacyMonster, bindNpc,
} from "./importing/monster.mjs";
export {
  abilitySurfaceIndex, tokenizeProfs, nameForms, parseEquipment, liftBookSpells, liftCompanions, classGainsFor,
  proseGainSchedule, buildXp, gridLadders, laddersForEntry, laddersFromSpec,
  bindClass, classRepertoireFor, classInvocationsFor, keyedTitleIndex, readTraining, parseCombatTraining, parseTrainingProse, readTrainingCells, buildPaths,
  parseTongues, parseBonusLanguages, syncHeldRaceTongues, importClasses, importTemplatePackages, cookbookUpdateClasses,
} from "./importing/classes.mjs";
export { importCommunityClasses, cookbookUpdateCommunityClasses } from "./importing/post-classes-run.mjs";
export {
  bindVehicleRow, rowClaimKey, importVehicles, equipmentTypeOf, locatedValues, bindEquipment, trainingFromName,
  animalSpecies, mountableSpecies, loadsFromText, speedFromText, loadedAnimalEntries, bindAnimal, importEquipment,
  importAllEquipment, importWeapons, pricedDoc, withCapacity, withDays, withVessel, vesselFigures, importPricedGear, importArmor,
} from "./importing/equipment.mjs";
export {
  importMerchandise, bindVariation, importVariations, splitTrapTiers, bindTrap, importTraps, bindSpell, importSpells,
} from "./importing/variations.mjs";
export {
  cookbookImportJournals, cookbookImportPoiPlaces, regionSiteClaim, siteBindPatch, marketTakes,
  cookbookImportMarketProfiles, cookbookImportFactions,
} from "./importing/adventure-places.mjs";
export {
  cookbookImportRollTables, rewriteTable, cookbookImportAdventureItems, adventureItemData, cookbookImportScenes,
  gridScenePlan, mapCreateData, repairHeldMap, cookbookImportLinks, cookbookImportAdventures, bookCensus, adventureShelf, placeMap, takeOutMaps, restoreMissing,
} from "./importing/adventure-maps.mjs";
export { cookbookImportDomains } from "./importing/domains.mjs";
export { clearUnused } from "./importing/clear-unused.mjs";
export { cookbookImportMagicItems, magicItemData, magicItemEntries, keysByBook, cookbookItemsProvider } from "./importing/magic-items.mjs";
export { cookbookImportBookArt, BOOK_ART_SOURCE } from "./importing/book-art.mjs";
export { bindPatch as bindMagicItemPatch, magicItemPairs, pairStep, takeoverPatch as takeoverMagicItemPatch } from "./magic-item-pair.mjs";
export { importAbility, cookbookFillCompanions, resolveAbilities, rebracket } from "./importing/actor-import.mjs";
export {
  cookbookImportAbilitiesDialog, cookbookImportAbilities, cookbookUpdateAbilities, danglingAbilities,
  cookbookPruneAbilities, registerAbilityDirectoryButtons,
} from "./importing/abilities-import.mjs";
export {
  REPAIR_RUNS, TABLE_BOOKS, recreateUnderId, keepUnderNewId, repairPregens, SHELF_REFILL, reimportableShelves,
  cookbookReimportShelf, rebuildOptions, runRebuildPick, cookbookReimportEverything, reimportableBooks,
  cookbookReimportBook, adventureBooks, placeBlockRows, cookbookReimportAdventure, ENTRY_SOURCES, IMPORT_KINDS,
  cookbookRunSet, cookbookReimportEntries, cookbookRemoveImports,
} from "./importing/rebuild.mjs";
export {
  lastAudit, cookbookAudit, cookbookDebug, cookbookImportIds, cookbookImport, cookbookImportMonsters,
} from "./importing/import-dialog.mjs";
