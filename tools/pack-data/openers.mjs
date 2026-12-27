// @ts-check
/**
 * Compendium documents for the macros that open one of the module's windows
 * and do nothing else, and the folders every macro of the pack is filed in.
 *
 * Contract: export documents ready for tools/build-packs.mjs. Every top-level
 * document needs a 16-alphanumeric `_id` and a matching `_key`; ids and fixed
 * _stats timestamps are preserved so rebuilds stay byte-identical, and an id
 * is never reissued. A window that needs an actor or a place picked first has
 * no macro here; one that needs a party asks which.
 */
const STATS = { coreVersion: "13", createdTime: 1_785_551_134_915, modifiedTime: 1_785_551_134_915 };

const REFUSALS = {
  judge: `if (!game.user.isGM) return ui.notifications.warn("ACKS Extras | only the Judge opens this window.", { console: false });`,
  build: (/** @type {string} */ name) => `ui.notifications.warn("ACKS Extras | ${name} needs a newer build of this module.", { console: false })`,
};

/**
 * A macro of the Judge's.
 * @param {string} id
 * @param {string} name
 * @param {string} img one of Foundry's own drawings
 * @param {string} says what it does, the command's first line
 * @param {string} body
 */
const macro = (id, name, img, says, body) => ({
  _id: id,
  _key: `!macros!${id}`,
  name: `${name} (GM)`,
  type: "script",
  scope: "global",
  img: `icons/svg/${img}.svg`,
  command: `// ${says}\n${REFUSALS.judge}\n${body}`,
  ownership: { default: 0 },
  _stats: STATS,
});

/**
 * One that calls a function of the module's api. A macro in a world outlives the build that shipped it, so it looks first.
 * @param {string} id
 * @param {string} name
 * @param {string} img
 * @param {string} says
 * @param {string} path the function's own
 */
const calls = (id, name, img, says, path) => {
  const steps = path.split(".");
  const last = steps.pop();
  return macro(id, name, img, says, `const at = globalThis.acksExtras?.${steps.join("?.")};
if (typeof at?.${last} !== "function") return ${REFUSALS.build(name)};
await at.${last}();`);
};

/**
 * One that opens a window of the module's settings menu.
 * @param {string} id
 * @param {string} name
 * @param {string} img
 * @param {string} says
 * @param {string} key the menu's
 */
const menus = (id, name, img, says, key) => macro(id, name, img, says, `const menu = game.settings.menus.get("acks-extras.${key}");
if (!menu) return ${REFUSALS.build(name)};
await new menu.type().render(true);`);

/** The macros, in the order of their folders. */
export function buildMacros() {
  return [
    calls("acksOpenFight000", "Wilderness Fight or Skirmish", "combat", "Open a new fight in the wilds. Fight as a skirmish, in its window, plays it out on a map.", "formation.fights.open"),
    calls("acksOpenSearch00", "Search Here", "eye", "Open the scene search where the party stands. The party is the one selected, or on this map, or it asks.", "sceneSearch.searchForParty"),
    calls("acksBringParty00", "Bring the Party Here", "direction", "Stand the party's token in the middle of your view, on the scene you are looking at.", "formation.bringPartyHere"),
    calls("acksOpenDoor0000", "Selected Door", "door-closed", "Open the window of the door selected on the Walls layer.", "formation.doors.openDoorApp"),
    calls("acksOpenGroupGen", "Group Generator", "mystery-man", "Make a group of monsters from a family's organisation.", "monsters.openGroupGenerator"),
    calls("acksOpenRoutes00", "Trade Routes", "coins", "Open the world's trade routes.", "markets.openTradeRoutes"),
    menus("acksOpenParties0", "Market Parties", "chest", "Choose who buys and sells together.", "marketPartiesMenu"),
    menus("acksOpenSources0", "Shop Sources", "item-bag", "Choose what the shops draw their goods from.", "marketCatalogMenu"),
    calls("acksOpenSetup000", "Battlemap Setup", "ruins", "Set up the scene in view.", "battlemap.openAssistant"),
    calls("acksOpenMapModes", "Map Modes", "eye", "Choose what your map draws over its terrain.", "battlemap.mapModes.openMapModes"),
    calls("acksOpenTerrain0", "Terrain Palette", "mountain", "Open the hex map's terrain brush.", "battlemap.terrain.openTerrainPalette"),
    macro("acksOpenScreen00", "Judge's Screen", "shield", "Raise the Judge's screen, or lower it.", `const screen = globalThis.acksExtras?.judgeScreen;
if (!screen) return ${REFUSALS.build("Judge's Screen")};
await (screen.isUp() ? screen.lower() : screen.raise());`),
    calls("acksOpenScreenPl", "Judge's Screen: Players' Side", "paralysis", "Choose the picture the players see while the screen is up.", "judgeScreen.playersSide"),
    calls("acksOpenEdited00", "Edited Rules Tables", "book", "List the rules tables edited in this world.", "location.openEditedTables"),
    menus("acksOpenMissing0", "Missing Rules Tables", "hazard", "List the rules tables this world does not hold yet.", "missingTables"),
    calls("acksOpenStyle000", "Style", "aura", "Open the Style window.", "lib.style.open"),
    calls("acksOpenStatuses", "Token Status Palette", "daze", "Arrange the statuses the token palette offers.", "lib.statusPalette.open"),
    menus("acksOpenAutomate", "Automations", "clockwork", "Choose what the module does by itself.", "automations"),
    menus("acksOpenHomeland", "Homeland Languages", "sound", "Choose the languages of each homeland.", "homelandLanguages"),
  ];
}

/** The pack's folders, in the order they are listed, and the macros of every feature each one holds. */
export const FOLDERS = [
  { id: "acksFldFights000", name: "Adventures and Fights", holds: ["acksfmMacroSheet", "acksBringParty00", "acksOpenSearch00", "acksOpenFight000", "acksOpenGroupGen", "acksOpenDoor0000", "acksLibHpAdjust0"] },
  { id: "acksFldGear00000", name: "Characters and Gear", holds: ["acksCsMacroSheet", "acksEqInspect000", "acksEqConfig0000", "acksEqAnnotate00", "acksEqContainer0", "acksEqRecover000", "acksEqItemLoss00", "acksl378b24ea28e"] },
  { id: "acksFldPeople000", name: "Influence and Hirelings", holds: ["acksInflMacro001", "acksHme55308b20c", "acksHmca2488a416", "acksHm8b1a497b63", "acksHm8d646e9561"] },
  { id: "acksFldTrade0000", name: "Trade and Treasure", holds: ["acksOpenRoutes00", "acksHm24d235ae70", "acksOpenParties0", "acksOpenSources0", "acksldbe29ed5b8f", "acksTreasDeal000", "acksMagItemRoll0"] },
  { id: "acksFldMaps00000", name: "Maps", holds: ["acksOpenSetup000", "acksOpenMapModes", "acksOpenTerrain0"] },
  { id: "acksFldScreen000", name: "Judge's Screen and Rules Tables", holds: ["acksOpenScreen00", "acksOpenScreenPl", "acksOpenEdited00", "acksOpenMissing0"] },
  { id: "acksFldUpkeep000", name: "Settings and Upkeep", holds: ["acksOpenStyle000", "acksOpenStatuses", "acksOpenAutomate", "acksOpenHomeland", "acksLibRepair000", "acksLibRestore00", "acksEqUninstall0", "acksMagicStrip00"] },
];

export const packs = { macros: buildMacros };
