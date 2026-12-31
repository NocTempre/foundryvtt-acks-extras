// @ts-check
/**
 * The whispered card every market act ends in: a trade, an import, a venture.
 * It goes to the Judges and to the other owners of the actor the act was done
 * for, spoken as that actor, and names the market with a button that opens it.
 */
import { LANG } from "../constants.mjs";
import { byHandLine } from "../../lib/greyed.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { judgesAndOwners } from "../../lib/util.mjs";

/**
 * @typedef {{uuid: string, name: string}} Market
 * @typedef {{rendered: boolean, tabGroups: Record<string, string>, render: (options: object) => Promise<unknown>}} MarketSheet
 * @typedef {{system?: {hasMarket?: boolean}, sheet: MarketSheet, testUserPermission: (user: unknown, level: string) => boolean}} MarketPlace
 */

const OPEN = "acksExtrasOpenMarket";
const SELECTOR = `[data-action="${OPEN}"]`;

/**
 * A market card's markup: the market's name, marked where the press went past a rule, the body, and the button to open the market.
 * @param {unknown} market the place the act was done at
 * @param {string} html the card's body
 * @returns {string}
 */
export function marketCard(market, html) {
  const { uuid, name } = /** @type {Market} */ (market);
  const esc = foundry.utils.escapeHTML;
  return `<div class="acks-extras-markets-receipt"><div class="acks-extras-markets-receipt-place"><i class="fas fa-store" aria-hidden="true"></i> ${esc(name)}</div>${byHandLine(uuid)}${html}<button type="button" class="acks-extras-markets-receipt-open" data-action="${OPEN}" data-market="${esc(uuid)}"><i class="fas fa-door-open" aria-hidden="true"></i> ${game.i18n.localize(`${LANG}.receipt.open`)}</button></div>`;
}

/**
 * Whisper `html` as a market receipt to the GM and the owners of `actor` (a
 * location, where the act has no actor, reaches the Judges and its owners).
 * @param {unknown} market the place the act was done at
 * @param {unknown} actor the document the act was done for and speaks it
 * @param {string} html the card's body
 */
export async function postCard(market, actor, html) {
  await ChatMessage.create({
    content: marketCard(market, html),
    whisper: judgesAndOwners(/** @type {Parameters<typeof judgesAndOwners>[0]} */ (actor)),
    speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (actor) }),
  });
}

/**
 * The market a card's button opens, or null where it is gone or this seat may not open it.
 * @param {Element} button
 * @returns {MarketPlace | null}
 */
function marketOf(button) {
  const place = /** @type {MarketPlace | null} */ (/** @type {unknown} */ (fromUuidSync(button.getAttribute("data-market") ?? "", { strict: false })));
  return place?.system?.hasMarket && place.testUserPermission(game.user, "LIMITED") ? place : null;
}

/**
 * Open a market's sheet, on its Trade tab where it is not open yet.
 * @param {Element} button
 */
async function openMarket(button) {
  const place = marketOf(button);
  if (!place) return;
  if (!place.sheet.rendered) place.sheet.tabGroups["primary"] = "trade";
  await place.sheet.render({ force: true });
}

/** Wire the cards' buttons on every seat; a seat that may not open the market has none. Called once, at init. */
export function installMarketCards() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    for (const button of html.querySelectorAll(SELECTOR)) if (!marketOf(button)) button.remove();
    bindCardButtons(html, { [SELECTOR]: openMarket });
  });
}
