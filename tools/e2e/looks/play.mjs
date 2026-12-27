// @ts-check
/** The windows of play, the map, the Judge's screen, the importer and the module's settings. Every name and figure is the walk's own. */
import * as helpers from "../helpers.mjs";
import { drawn } from "../skirmishes.mjs";
import { planTrip, town } from "../trading.mjs";
import { call, menuRow, pagesOf, partyOf, sheetOpens, sheetRow, toolRow, windowOf } from "./windows.mjs";

/** @typedef {import("./windows.mjs").WindowRow} WindowRow */
/** @typedef {import("./windows.mjs").Ground} Ground */
const { tab, viewScene } = /** @type {{ tab: (win: import("@playwright/test").Locator, id: string) => Promise<void>, viewScene: (page: import("@playwright/test").Page, id: string) => Promise<unknown> }} */ (/** @type {unknown} */ (helpers));

/** @type {(ground: Ground, data?: object) => Promise<{ id: string, uuid: string, name: string }>} A scene of the walk's own, on the Judge's screen. */
async function scene({ judge, ledger, tag }, data = {}) {
  const made = await ledger.create("Scene", { name: `Reed field ${tag}`, width: 2000, height: 1000, tokenVision: false, ...data });
  await viewScene(judge, made.id);
  return made;
}

/** @type {(name: string, shows: string, file: string, opener: string, args: (party: string) => unknown[]) => WindowRow} A window of a party's, its token on a scene. */
const partyRow = (name, shows, file, opener, args) => ({
  name, shows,
  ground: async (ground) => {
    const { uuid } = await scene(ground);
    const { party } = await partyOf(ground, uuid);
    return async () => {
      await call(ground.judge, file, opener, ...args(party.uuid));
      return windowOf(ground.judge, shows);
    };
  },
});
/** @type {(name: string, shows: string, file: string, opener: string, data?: object) => WindowRow} A window of the map's, over a scene. */
const mapRow = (name, shows, file, opener, data = {}) => ({
  name, shows,
  ground: async (ground) => {
    await scene(ground, data);
    return toolRow(name, shows, file, opener).ground(ground);
  },
});
/** @type {(judge: import("@playwright/test").Page, act: "raise" | "lower") => Promise<unknown>} */
const screen = (judge, act) => judge.evaluate((what) => {
  const { acksExtras } = /** @type {{ acksExtras: { judgeScreen: Record<"raise" | "lower", () => Promise<unknown>> } }} */ (/** @type {unknown} */ (globalThis));
  return acksExtras.judgeScreen[what]();
}, act);

/** @type {WindowRow[]} */
export const PLAY = [
  sheetRow("wilderness fight", "FightSheet", "Item", { type: "acks-extras.fight" }),
  {
    name: "orders", shows: "OrdersBoard",
    ground: async ({ judge, ledger }) => {
      const { fight } = await drawn({ judge, ledger });
      return async () => {
        await call(judge, "formation/skirmish-orders.mjs", "openOrders", { doc: fight.uuid }, "ours");
        return windowOf(judge, "OrdersBoard");
      };
    },
  },
  {
    name: "party", shows: "PartySheet",
    ground: async (ground) => {
      const { party } = await partyOf(ground);
      return sheetOpens(ground.judge, party.uuid, "PartySheet");
    },
  },
  partyRow("rest", "RestPromptApp", "formation/rest-prompt.mjs", "new RestPromptApp", (party) => [{ formationId: { partyId: party }, key: "looks", turn: 0 }]),
  partyRow("rewards", "RewardsApp", "formation/rewards-app.mjs", "openRewards", (party) => [{ party }]),
  partyRow("skill audit", "SkillAuditApp", "formation/skill-audit.mjs", "new default", (party) => [{ formationId: { partyId: party } }]),
  partyRow("sludge", "SludgeWindow", "formation/sludge-window.mjs", "openSludgeOf", (party) => [{ party }]),
  partyRow("trapbreaking", "TrapbreakApp", "formation/trapbreak-app.mjs", "openTrapbreakApp", (party) => [{ partyId: party }]),
  partyRow("scene search", "SceneSearchScreen", "scene-search/screen.mjs", "openSceneScreen", (party) => [{ partyId: party }]),
  {
    name: "door", shows: "DoorApp",
    ground: async (ground) => {
      const { uuid } = await scene(ground);
      const wall = await ground.ledger.create("Wall", { c: [900, 300, 900, 500], door: 1 }, { parent: uuid });
      return async () => {
        await call(ground.judge, "formation/door-app.mjs", "openDoorApp", { doc: wall.uuid });
        return windowOf(ground.judge, "DoorApp");
      };
    },
  },
  mapRow("map setup", "BattlemapAssistant", "battlemap/assistant-app.mjs", "openAssistant"),
  mapRow("map modes", "MapModesApp", "battlemap/map-modes.mjs", "openMapModes", { grid: { type: 2, size: 100 } }),
  mapRow("terrain palette", "TerrainPaletteApp", "battlemap/terrain-paint.mjs", "openTerrainPalette", { grid: { type: 2, size: 100 } }),
  {
    name: "Judge's screen", shows: "JudgeScreen",
    ground: ({ judge }) => Promise.resolve(async () => {
      await screen(judge, "raise");
      return windowOf(judge, "JudgeScreen");
    }),
    after: (judge) => screen(judge, "lower"),
  },
  toolRow("Judge's screen table", "TableWindow", "judge-screen/table-window.mjs", "openTable", "p3b4"),
  {
    // A route's pages open once one is picked, and a trip's once it has a caravan.
    name: "trade routes", shows: "RoutesWindow",
    ground: async (ground) => {
      const { judge, ledger, tag } = ground;
      const route = `looks${tag}`;
      const harbor = await ledger.create("Actor", town(`Reed harbor ${tag}`, 5));
      await ledger.create("Actor", town(`Reed ford ${tag}`, 3, {}, { goods: { tradeRoutes: [{ id: route, marketUuid: harbor.uuid, miles: 30, typed: true }] } }));
      const { party } = await partyOf(ground);
      const opens = async () => {
        await call(judge, "markets/apps/routes-window.mjs", "openTradeRoutes", { page: "demand", route });
        return windowOf(judge, "RoutesWindow");
      };
      await opens();
      await planTrip(judge, party.uuid);
      return opens;
    },
  },
  toolRow("import manager", "ImportManagerApp", "importer/apps/import-manager.mjs", "openImportManager", {}),
  {
    name: "clear unused", shows: "ClearUnusedApp",
    ground: ({ judge }) => Promise.resolve(async () => {
      await call(judge, "importer/apps/import-manager.mjs", "openImportManager", {});
      const manager = await windowOf(judge, "ImportManagerApp");
      const button = manager.locator('[data-action="clearUnused"]');
      // The page the button stands on is the last a Judge needs.
      for (const page of await pagesOf(manager)) if (!(await button.isVisible())) await tab(manager, page);
      await button.click();
      return windowOf(judge, "ClearUnusedApp");
    }),
  },
  toolRow("missing rules tables", "MissingTables", "location/apps/blank-tables.mjs", "openMissingTables"),
  toolRow("repair", "RepairApp", "lib/apps/repair-app.mjs", "openRepairTool"),
  toolRow("status palette", "StatusPaletteApp", "lib/apps/status-palette-app.mjs", "openStatusPalette"),
  menuRow("market parties", "PartyConfigApp", "marketPartiesMenu"),
  menuRow("shop sources", "CatalogSourcesApp", "marketCatalogMenu"),
  menuRow("automations", "AutomationsMenu", "automations"),
  toolRow("style", "StyleApp", "lib/apps/style-app.mjs", "openStyle"),
];
