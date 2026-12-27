// @ts-check
/** The windows about things: items, magic, tables, vehicles and what holds treasure. Every name and figure is the walk's own. */
import * as helpers from "../helpers.mjs";
import { call, pressed, sheetOpens, sheetRow, windowOf } from "./windows.mjs";

/** @typedef {import("./windows.mjs").WindowRow} WindowRow */
const { openSheet, tab, shut } = /** @type {{ openSheet: (page: import("@playwright/test").Page, uuid: string) => Promise<import("@playwright/test").Locator>, tab: (win: import("@playwright/test").Locator, id: string) => Promise<void>, shut: (win: import("@playwright/test").Locator) => Promise<void> }} */ (/** @type {unknown} */ (helpers));

/** @type {(name: string, shows: string, type: string) => WindowRow} */
const own = (name, shows, type) => sheetRow(name, shows, "Item", { type: `acks-extras.${type}` });

/** @type {WindowRow[]} */
export const THINGS = [
  sheetRow("weapon", "AcksItemSheet", "Item", { type: "weapon", system: { damage: { base: { formula: "1d6" } } } }),
  sheetRow("armor", "AcksItemSheet", "Item", { type: "armor" }),
  sheetRow("plain item", "AcksItemSheet", "Item", { type: "item" }),
  sheetRow("spell", "AcksSpellSheet", "Item", { type: "spell", system: { lvl: 1 } }),
  own("spell piece", "SpellPieceSheet", "spellPiece"),
  sheetRow("ability", "AcksAbilitySheet", "Item", { type: "ability", system: { rollTarget: 11, rollType: "above" } }),
  {
    name: "ability throw", shows: "AbilityRollEditor",
    ground: async ({ judge, ledger, tag }) => {
      const { uuid } = await ledger.create("Item", { name: `Reed Sense ${tag}`, type: "ability" });
      const sheet = await openSheet(judge, uuid);
      await tab(sheet, "rolls");
      await sheet.locator('[data-action="addRoll"]').click();
      await shut(await windowOf(judge, "AbilityRollEditor"));
      return () => pressed(judge, uuid, { page: "rolls", control: '[data-action="editRoll"]', shows: "AbilityRollEditor" });
    },
  },
  {
    name: "effect row", shows: "EffectRowEditor",
    ground: async ({ judge, ledger, tag }) => {
      const { uuid } = await ledger.create("Item", { name: `Still water ${tag}`, type: "spell", system: { lvl: 1 } });
      const sheet = await openSheet(judge, uuid);
      await tab(sheet, "mechanics");
      await sheet.locator('[data-action="effectAdd"]').first().click();
      await shut(await windowOf(judge, "EffectRowEditor"));
      return () => pressed(judge, uuid, { page: "mechanics", control: '[data-action="effectEdit"]', shows: "EffectRowEditor" });
    },
  },
  own("variation", "VariationSheet", "variation"),
  own("trap", "TrapSheet", "trap"),
  own("hazard", "HazardSheet", "hazard"),
  own("door type", "DoorSheet", "door"),
  own("structure", "StructureSheet", "structure"),
  own("merchandise", "MerchandiseSheet", "merchandise"),
  own("market report", "ReportSheet", "marketReport"),
  own("trade route", "RouteSheet", "tradeRoute"),
  own("venture", "VentureSheet", "venture"),
  sheetRow("vehicle", "VehicleSheet", "Actor", { type: "acks-extras.vehicle" }),
  sheetRow("rule table", "AcksRuleTableSheet", "RollTable", { formula: "1d2", replacement: true, results: [{ type: "text", range: [1, 1], name: "Mist", description: "It thickens." }, { type: "text", range: [2, 2], name: "Rain", description: "It stops." }], flags: { core: { sheetClass: "acks-extras.AcksRuleTableSheet" } } }),
  {
    name: "ledger page", shows: "LedgerPageSheet",
    ground: async ({ judge, ledger, tag }) => {
      const book = await ledger.create("JournalEntry", { name: `Reed ledger ${tag}`, pages: [{ name: "First month", type: "acks-extras.ledger", system: { kind: "xp", start: 0, rows: [] } }] });
      return async () => {
        await judge.evaluate(async (uuid) => {
          const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ pages: { contents: { sheet: { render: (options: object) => Promise<unknown> } }[] } }> }} */ (/** @type {unknown} */ (globalThis));
          await (await fromUuid(uuid)).pages.contents[0]?.sheet.render({ force: true });
        }, book.uuid);
        return windowOf(judge, "LedgerPageSheet");
      };
    },
  },
  {
    name: "treasure pot", shows: "PotSheet",
    ground: async ({ judge, ledger }) => {
      await call(judge, "treasure/pot.mjs", "newPot");
      const win = await windowOf(judge, "PotSheet");
      const uuid = `Cards.${(await win.getAttribute("id"))?.split("-").at(-1) ?? ""}`;
      await ledger.track(uuid, "Cards");
      await shut(win);
      return sheetOpens(judge, uuid, "PotSheet");
    },
  },
];
