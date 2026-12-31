// @ts-check
/** The windows of play, the map, the Judge's screen, the importer and the module's settings. Every name and figure is the walk's own. */
import { expect } from "@playwright/test";
import { blocked } from "../env.mjs";
import * as helpers from "../helpers.mjs";
import { rulesTable } from "../places.mjs";
import * as play from "../play.mjs";
import { drawn } from "../skirmishes.mjs";
import { planTrip, town } from "../trading.mjs";
import { call, closeAll, menuRow, pagesOf, partyOf, sheetOpens, sheetRow, toolRow, windowOf } from "./windows.mjs";

/** @typedef {import("./windows.mjs").WindowRow} WindowRow */
/** @typedef {import("./windows.mjs").Ground} Ground */
/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/**
 * @typedef {object} Helpers
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, id: string) => Promise<unknown>} viewScene
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(sheet: Locator, mode: string) => Promise<void>} travelMode
 * @property {(page: Page, hour: number) => Promise<unknown>} advanceToHour
 * @property {(page: Page, scope: string, key: string) => { toMatchObject: (told: object) => Promise<void> }} storedSetting
 */
const { tab, viewScene, openSheet, shut, travelMode, advanceToHour, storedSetting } = /** @type {Helpers} */ (/** @type {unknown} */ (helpers));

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

/** @type {(judge: Page, party: string) => Promise<number>} Spend turns in a dungeon until the party is due a rest and the module asks for one, and answer the turn it is. It closes the question on a party that is due none. */
async function dueARest(judge, party) {
  const table = await rulesTable(judge, "formation.restInterval");
  if (!table) return blocked("needs import: the dungeon's turns between rests (RR p. 271)");
  const turns = Number(table.data.results[0]?.flags?.["acks-extras"]?.row?.["value"]);
  expect(turns, "the imported turns between rests").toBeGreaterThan(0);
  const sheet = await openSheet(judge, party);
  await travelMode(sheet, "delve");
  const id = String(await play.worked(judge, party, "flags.acks-extras.formationId"));
  for (let turn = 1; turn <= turns; turn += 1) {
    await sheet.locator('[data-action="advanceTurn"]:visible').first().click();
    await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [id]: { clock: { turnsTotal: turn, turnsSinceRest: turn } } });
  }
  await windowOf(judge, "RestPromptApp");
  await closeAll(judge);
  return turns;
}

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
  {
    name: "rest", shows: "RestPromptApp",
    ground: async (ground) => {
      const { uuid } = await scene(ground);
      const { party } = await partyOf(ground, uuid);
      const turn = await dueARest(ground.judge, party.uuid);
      return async () => {
        await call(ground.judge, "formation/rest-prompt.mjs", "new RestPromptApp", { formationId: { partyId: party.uuid }, key: "looks", turn });
        return windowOf(ground.judge, "RestPromptApp");
      };
    },
  },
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
  toolRow("import manager", "ImportManagerApp", "importer-stub/api.mjs", "openImportManager", {}),
  {
    name: "clear unused", shows: "ClearUnusedApp",
    ground: ({ judge }) => Promise.resolve(async () => {
      await call(judge, "importer-stub/api.mjs", "openImportManager", {});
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

/** An hour just past dawn, so that a rest to the next one asks for nearly a whole day: the most hours the window draws. */
const PAST_DAWN = 7;
/** @type {(page: Page) => Locator} The table's question, and the hours that run after it. */
const count = (page) => page.locator("#acks-extras-table-count");

/** @type {(judge: Page) => Promise<void>} Take back what is asked, or stop the hours that run and end them there. */
async function endCount(judge) {
  const [win, stop, end] = [count(judge), count(judge).locator('[data-action="stop"]'), count(judge).locator('[data-action="end"]')];
  if (await stop.isVisible()) {
    await stop.click();
    await expect(end).toBeVisible();
  }
  await (await end.isVisible() ? end.click() : shut(win));
  await expect(win).toHaveCount(0);
}

/** How the Judge's window is brought to each of its three states, from the question. */
const STATES = {
  /** @type {(win: Locator) => Promise<unknown>} */
  asked: (win) => expect(win.locator('[data-action="start"]')).toBeEnabled(),
  /** @type {(win: Locator) => Promise<void>} */
  running: async (win) => {
    await win.locator('[data-action="start"]').click();
    await expect(win.locator('[data-action="stop"]')).toBeEnabled();
  },
  /** @type {(win: Locator) => Promise<void>} */
  stopped: async (win) => {
    await STATES.running(win);
    await expect(win.locator('[data-hour="passed"]').first()).toBeVisible();
    await win.locator('[data-action="stop"]').click();
    await expect(win.locator('[data-action="end"]')).toBeEnabled();
  },
};

/** @type {(name: string, state: keyof typeof STATES, seat?: "player") => WindowRow} The table's question in one of its states: End day pressed on a party whose two characters a connected player plays. */
const countRow = (name, state, seat) => ({
  name, shows: "TableCountApp", ...(seat ? { seat } : {}),
  ground: async ({ judge, player, ledger, tag }) => {
    if (!player) throw new Error("the table is asked only while a player is connected");
    const people = [await play.person(ledger, `Reed sleeper ${tag}`), await play.person(ledger, `Moss sleeper ${tag}`)];
    const { sheet, uuid } = await play.party(judge, ledger, `Reed camp ${tag}`, people);
    await travelMode(sheet, "together");
    await shut(sheet);
    return async () => {
      await advanceToHour(judge, PAST_DAWN);
      const party = await openSheet(judge, uuid);
      await tab(party, "mode");
      await party.locator('[data-action="travelEndDay"]:visible').first().click();
      await expect(count(judge)).toBeVisible();
      await shut(party);
      await STATES[state](count(judge));
      const page = seat ? player : judge;
      if (state === "stopped") await expect(count(page).locator('[data-action="end"]')).toBeVisible();
      return windowOf(page, "TableCountApp");
    };
  },
  after: endCount,
});

/** @type {WindowRow[]} The windows that open only while a player is connected. */
export const TABLE = [
  countRow("question to the table", "asked"),
  countRow("question to the table, a player's", "asked", "player"),
  countRow("hours that run", "running"),
  countRow("hours that stopped", "stopped"),
  countRow("hours that stopped, a player's", "stopped", "player"),
];
