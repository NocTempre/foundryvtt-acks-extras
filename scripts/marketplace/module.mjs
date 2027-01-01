// @ts-check
/**
 * The marketplace: a second way to draw and run a market's ventures, over the
 * markets feature's own engine. Imported after markets. Every part but the
 * party clocks waits on a world setting, and the clocks on being started.
 */
import { MODULE_ID } from "./constants.mjs";
import { onWorkTimeChanged, registerDayEnds } from "./day-ends.mjs";
import { registerMarketCards } from "./market-cards.mjs";
import { registerMonthBookmarks } from "./month-bookmarks.mjs";
import { registerPartyClocks } from "./party-clocks.mjs";
import { SWITCHES, getSetting, registerSettings } from "./settings.mjs";
import { registerTreasureGoods } from "./treasure-goods.mjs";
import { registerVenturesTab } from "./ventures-tab.mjs";

Hooks.once("init", () => {
  registerSettings({ onWorkTime: onWorkTimeChanged });
  // The standalone module this came from does the same work: while a world still runs it, it has the field.
  if (game.modules.get("acks-marketplace")?.active) {
    console.info(`${MODULE_ID} | marketplace: left to the acks-marketplace module`);
    return;
  }
  registerMarketCards();
  registerTreasureGoods();
  if (getSetting(SWITCHES.floor)) registerVenturesTab();
  // The bookmarks' world-time listener runs ahead of the markets' own, which is registered at ready, and the day ends' behind it.
  registerPartyClocks();
  registerMonthBookmarks();
  registerDayEnds();
});
