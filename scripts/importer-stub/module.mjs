// @ts-check
/* global foundry, game, Hooks, fromUuid, console */
/**
 * What stands for the importer until something asks for it: its settings and
 * menu, its buttons, the links to a book's pages, and the answers play needs
 * from the documents it made. Each of them loads the importer when pressed.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { resolveAbilityNames } from "../lib/ability-names.mjs";
import { listenForCites, onMissingBook } from "../lib/book-links.mjs";
import { cookbookItemsProvider, importedItemUuids } from "../lib/imported-items.mjs";
import { installPageLinks } from "../lib/page-links.mjs";
import { abilityIds } from "../lib/play-lookups.mjs";
import { wirePdfjs } from "../lib/pdf.mjs";
import { registerRepairCheck } from "../lib/repair.mjs";
import { dismissGettingStarted, gettingStartedDismissed, registerSeatBookSettings, rememberedBooks, startSeatBooks } from "../lib/seat-books.mjs";
import * as services from "../lib/services.mjs";
import { bookReadable, holdsBook } from "../lib/shelf-records.mjs";
import { importHolder, registerSavedImport, savedImport } from "../lib/saved-import.mjs";
import { makeLoc } from "../lib/util.mjs";
import { acksExtras } from "../namespace.mjs";
import { guardAdventures } from "./adventures.mjs";
import { openImportManager, standIn } from "./api.mjs";
import { registerAbilityDirectoryButtons } from "./ability-buttons.mjs";
import { importerHere, loadMarksRepair } from "./loader.mjs";
import { addRegionButton } from "./region-button.mjs";

const loc = makeLoc("ACKS-IMPORTER");

/** This module's global, as the importer's two apis stand in it. */
const shared = /** @type {{importer: {importAbility: (id: string) => Promise<Item | null>}}} */ (acksExtras);

/** The settings menu's window: the import manager's, once it is loaded. */
export class ImporterMenu extends foundry.applications.api.ApplicationV2 {
  /** @override */
  async render() {
    await openImportManager();
    return this;
  }
}

/** Whether this Judge's seat could import one definition now: the world or this browser has a book. */
const hasBooks = async () => Boolean(importerHere()) || standIn.openBookIds().length > 0 || (await rememberedBooks()).length > 0;

/**
 * `ability-provider` (docs/lib/API.md): the world's imported items by printed
 * name. A definition not yet imported is imported on a Judge's seat with books.
 * @param {Iterable<unknown>} tokens
 */
async function resolveAbilities(tokens) {
  const held = await importedItemUuids();
  /** @type {(id: string) => Promise<Item | null>} */
  const itemOf = async (id) => {
    const uuid = held.get(id);
    if (uuid) return /** @type {Item | null} */ (await fromUuid(uuid));
    return game.user.isGM && (await hasBooks()) ? shared.importer.importAbility(id) : null;
  };
  return resolveAbilityNames(tokens, { index: await abilityIds(), present: held, itemOf });
}

/** Asks a Judge of a world with no book, once a join until they say not to, whether to bring theirs in. */
async function askForBooks() {
  if (!game.user.isGM || gettingStartedDismissed() || (await rememberedBooks()).length) return;
  if (holdsBook()) return;
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: loc("gs.title") },
    classes: ["acks-ui", "acks-extras", "acks-extras-win--form"],
    content: `<p>${loc("gs.intro")}</p>`,
    buttons: [
      { action: "open", label: loc("manager.menuLabel"), icon: "fa-solid fa-sign-hanging", default: true },
      { action: "dismiss", label: loc("gs.dismiss"), icon: "fa-solid fa-xmark" },
    ],
    rejectClose: false,
  });
  if (answer === "open") await openImportManager({ tab: "books", firstRun: true });
  if (answer === "dismiss") await dismissGettingStarted();
}

Hooks.once("init", () => {
  registerRepairCheck({
    id: "importer.marks",
    label: "ACKS-IMPORTER.repair.check.marks.label",
    hint: "ACKS-IMPORTER.repair.check.marks.hint",
    order: 10,
    scan: async () => (await loadMarksRepair()).scanMarks(),
    recheck: async (keys) => (await loadMarksRepair()).recheckMarks(keys),
    fix: async (findings) => (await loadMarksRepair()).fixMarks(findings),
  });
  registerSeatBookSettings();
  registerSavedImport();
  // The Judge's way in from settings to every import control.
  game.settings.registerMenu(MODULE_ID, "importManager", {
    name: "ACKS-IMPORTER.manager.menuName",
    label: "ACKS-IMPORTER.manager.menuLabel",
    hint: "ACKS-IMPORTER.manager.menuHint",
    icon: "fa-solid fa-sign-hanging",
    type: ImporterMenu,
    restricted: true,
  });
  guardAdventures();
  addRegionButton();
  wirePdfjs();
});

/** Puts the stand-in up, and with it what play asks of the importer. */
async function standReady() {
  registerAbilityDirectoryButtons();
  shared.importer = /** @type {typeof shared.importer} */ (/** @type {unknown} */ (standIn));
  // The ability-resolution contract, through which a hireling is given proficiencies.
  services.register("ability-provider", { resolve: resolveAbilities });
  services.register("cookbook-items", cookbookItemsProvider);
  onMissingBook((notice) => openImportManager({ tab: "books", notice }).catch(() => null));
  listenForCites();
  Hooks.on("openDetachedWindow", listenForCites);
  // A Judge with no PDF of the book is taken to the Books tab, to add it.
  installPageLinks((book) => game.user.isGM || bookReadable(book));
  // Before anything reads bytes: empty the bridge unless this load is a reload inside its window.
  await startSeatBooks();
  const unfinished = game.user.isGM ? savedImport() : null;
  // The Judge whose import was cut off is shown it, paused; another finds it in the import window.
  if (unfinished && importHolder(unfinished).own) await openImportManager({ tab: "import" });
  else await askForBooks();
}

Hooks.once("ready", () => {
  standReady().catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the importer's stand-in could not be put up`, error);
  });
});
