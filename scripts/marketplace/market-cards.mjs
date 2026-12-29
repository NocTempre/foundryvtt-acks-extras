// @ts-check
/**
 * Market cards for the whole table.
 *
 * The module ends every market act (a purchase, a sale, an import, a search,
 * entering a market, a smuggling attempt, a merchandise trade) in a receipt it
 * whispers to the Judge and the trader's owners. This module catches each
 * receipt as it is created, without changing the module:
 *
 * - it goes to everyone (world setting), but for what the module keeps from
 *   the table: the scarce-goods roll notes, a market's own news, and a report's
 *   true demand stay with whoever it whispered them to;
 * - it remembers which market it happened at and who acted;
 * - it renders with the market's name and buttons: open the market, open the
 *   trader, and for the Judge, resolve what is due at that market now, and rule
 *   on a smuggling attempt (the ruling is posted for the table).
 */
import { automated } from "../lib/automations.mjs";
import { drawHtml } from "./draw.mjs";
import { LANG, LOCATION_TYPE, MODULE_ID } from "./constants.mjs";
import { SWITCHES, getSetting } from "./settings.mjs";
import { isMarket } from "./places.mjs";
import { processLocation } from "../henchmen/engine/recruitment.mjs";
import { processImports } from "../markets/engine/imports.mjs";
import { htmlToText, isMarketCard, isTableReceipt, locationFromWrites, locationNamedIn, templateTail, SMUGGLING_RULINGS } from "./market-cards-logic.mjs";

const FLAG = "marketCard";

/** Recent market writes on this client, for cards whose text names no market. */
/** @type {any} */
const recentWrites = [];

function noteMarketWrite(/** @type {any} */ actor, /** @type {any} */ changes) {
  if (actor?.type !== LOCATION_TYPE || !changes?.system?.market) return;
  const now = Date.now();
  recentWrites.push({ uuid: actor.uuid, at: now, text: JSON.stringify(changes) });
  while (recentWrites.length > 30 || (recentWrites.length && now - recentWrites[0].at > 15_000)) recentWrites.shift();
}

/** The Judge-only notes the module posts beside a receipt (the scarce-goods roll record). */
function isJudgeNote(/** @type {any} */ content) {
  const label = game.i18n.localize("ACKS-MARKETS.trade.existence");
  return Boolean(label) && label !== "ACKS-MARKETS.trade.existence" && String(content).includes(label);
}

/** The fixed words that end a smuggling notice, in this world's language. */
function smugglingTails() {
  return ["ACKS-MARKETS.ventures.smuggledLine", "ACKS-MARKETS.ventures.sneakedLine"]
    .map((key) => templateTail(game.i18n.localize(key)).slice(0, 40))
    .filter((tail) => tail.length > 10);
}

function onPreCreate(/** @type {any} */ message, /** @type {any} */ _data, /** @type {any} */ _options, /** @type {any} */ userId) {
  const audience = getSetting(SWITCHES.cards);
  if (audience === "off" || userId !== game.user.id) return;
  const content = message.content ?? "";
  if (!isMarketCard(content) || isJudgeNote(content)) return;

  const text = htmlToText(content);
  /** @type {any} */
  const speaker = ChatMessage.getSpeakerActor(message.speaker);
  const trader = speaker && speaker.type !== LOCATION_TYPE ? speaker : null;
  const locations = game.actors.filter((/** @type {any} */ a) => a.type === LOCATION_TYPE).map((/** @type {any} */ a) => ({ uuid: a.uuid, name: a.name }));
  const receipt = new DOMParser().parseFromString(content, "text/html");
  const nativeMarket = /** @type {HTMLElement | null} */ (receipt.querySelector('[data-action="acksExtrasOpenMarket"]'))?.dataset["market"];
  const locationUuid
    = (speaker?.type === LOCATION_TYPE ? speaker.uuid : null)
      ?? locations.find((place) => place.uuid === nativeMarket)?.uuid
      ?? locationNamedIn(text, locations)
      ?? locationFromWrites(recentWrites, { traderUuid: trader?.uuid ?? null });
  const smuggling = smugglingTails().some((tail) => text.includes(tail));

  const everyone = audience === "everyone" && isTableReceipt(content, { spokenByMarket: speaker?.type === LOCATION_TYPE });
  message.updateSource({
    ...(everyone ? { whisper: [], blind: false } : {}),
    [`flags.${MODULE_ID}.${FLAG}`]: { locationUuid, traderUuid: trader?.uuid ?? null, smuggling, ruling: null },
  });
}

/** @type {(key: string, data?: any) => string} */
const loc = (key, data) => (data ? game.i18n.format(`${LANG}.cards.${key}`, data) : game.i18n.localize(`${LANG}.cards.${key}`));

function button(/** @type {any} */ action, /** @type {any} */ icon, /** @type {any} */ label) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset["marketAction"] = action;
  drawHtml(b, `<i class="fas ${icon}"></i> ${foundry.utils.escapeHTML(label)}`);
  return b;
}

function onRender(/** @type {any} */ message, /** @type {any} */ html) {
  const card = message.getFlag(MODULE_ID, FLAG);
  if (!card) return;
  const content = html.querySelector(".message-content");
  if (!content) return;
  html.classList.add("acks-marketplace-card");

  const location = card.locationUuid ? fromUuidSync(card.locationUuid) : null;
  const trader = card.traderUuid ? fromUuidSync(card.traderUuid) : null;

  const head = document.createElement("header");
  head.className = "acks-marketplace-card-head";
  drawHtml(head, `<i class="fas fa-store"></i> <span>${foundry.utils.escapeHTML(String(location?.name ?? loc("market")))}</span>`);
  if (!content.querySelector(".acks-extras-markets-receipt-place")) content.prepend(head);

  if (card.ruling) {
    const ruled = document.createElement("p");
    ruled.className = `acks-marketplace-card-ruling ${card.ruling}`;
    drawHtml(ruled, `<i class="fas fa-gavel"></i> ${foundry.utils.escapeHTML(loc(`ruling.${card.ruling}`))}`);
    content.append(ruled);
  }

  const bar = document.createElement("footer");
  bar.className = "acks-marketplace-card-actions";
  if (/** @type {any} */ (location)?.testUserPermission(game.user, "LIMITED") && !content.querySelector('[data-action="acksExtrasOpenMarket"]')) bar.append(button("openMarket", "fa-store", loc("openMarket")));
  if (/** @type {any} */ (trader)?.testUserPermission(game.user, "OBSERVER")) bar.append(button("openTrader", "fa-user", loc("openTrader", { name: trader?.name })));
  if (game.user.isGM && location) bar.append(button("resolveDue", "fa-hourglass-end", loc("resolveDue")));
  if (game.user.isGM && card.smuggling && !card.ruling) {
    for (const outcome of SMUGGLING_RULINGS) bar.append(button(`rule-${outcome}`, outcome === "caught" ? "fa-handcuffs" : "fa-mask", loc(`rule.${outcome}`)));
  }
  if (!bar.childElementCount) return;
  content.append(bar);
  bar.addEventListener("click", (event) => {
    const action = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (event.target).closest("[data-market-action]"))?.dataset["marketAction"];
    if (action) runAction(message, card, action, { location, trader });
  });
}

/** Open a place's sheet, a market's on its Trade tab where it is not open yet. */
async function openMarket(/** @type {any} */ location) {
  if (!location) return;
  if (isMarket(location) && !location.sheet.rendered) location.sheet.tabGroups.primary = "trade";
  await location.sheet.render({ force: true });
}

async function runAction(/** @type {any} */ message, /** @type {any} */ card, /** @type {any} */ action, /** @type {any} */ { location, trader }) {
  if (action === "openMarket") return openMarket(location);
  if (action === "openTrader") return trader?.sheet?.render(true);
  if (!game.user.isGM) return;
  if (action === "resolveDue") {
    if (!location) return;
    await processLocation(location);
    const result = await processImports(location);
    ui.notifications.info(loc("resolved", { n: result?.resolved ?? 0, location: location.name }));
    return;
  }
  const outcome = action.startsWith("rule-") ? action.slice(5) : null;
  if (!SMUGGLING_RULINGS.includes(outcome)) return;
  await message.setFlag(MODULE_ID, FLAG, { ...card, ruling: outcome });
  await ChatMessage.create({
    content: `<div class="acks-marketplace-ruling ${outcome}"><i class="fas fa-gavel"></i> ${foundry.utils.escapeHTML(
      loc(`rulingLine.${outcome}`, { name: trader?.name ?? loc("someone"), location: location?.name ?? loc("market") }),
    )}</div>`,
    speaker: { alias: loc("judge") },
    flags: { [MODULE_ID]: { ruling: { messageId: message.id, outcome } } },
  });
}

/**
 *
 */
export function registerMarketCards() {
  Hooks.on("updateActor", automated("marketplaceCards", noteMarketWrite));
  Hooks.on("preCreateChatMessage", automated("marketplaceCards", onPreCreate));
  Hooks.on("renderChatMessageHTML", onRender);
}
