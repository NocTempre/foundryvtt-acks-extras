// @ts-check
/* global Hooks, foundry, fromUuidSync, game */
/**
 * The area of a use that acts once, drawn on its scene as a core Region while
 * its card is open. A card's `area` is what its bodies were tested against
 * (`card-area-logic.mjs`), and the Region is made of the same data, so the one
 * seen is the one that acted. It carries no behavior: it acts no second time.
 *
 * The primary GM's window alone draws and deletes, one write after another for
 * each card. A Region names its card, so one whose card is gone or settled is
 * found and deleted when a Judge's window opens or another one takes over. A
 * Region deleted by hand takes the `area` off its card and is not drawn again.
 */
import { FLAG_ITEM_RUN_CARD, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { areaRegionData, cardOfArea, isCardSettled } from "./card-area-logic.mjs";
import { automated, automationOn, unswitched } from "./automations.mjs";
import { bindCardButtons } from "./card-buttons.mjs";
import { patchCard, serialized } from "./item-run.mjs";
import { keyedLanes } from "./lanes.mjs";
import { el, isPrimaryGM, makeLoc } from "./util.mjs";

/** @typedef {import("./card-area-logic.mjs").Card} Card */
/** @typedef {ChatMessage.Stored | ChatMessage.Implementation} Message */
/** @typedef {RegionDocument.Stored} AreaRegion */

const CARD_PREFIX = `${LANG_PREFIX}.itemRun.card`;
const loc = makeLoc(CARD_PREFIX);
const SWITCH = "automateShownAreas";
/** How long an area stays once its card is settled, so one that acts at once is seen. */
const LINGER_MS = 6000;
/** The option that marks a delete as this file's own. */
const OWN_DELETE = "acksExtrasCardArea";

const lanes = keyedLanes();
/** @type {Map<string, ReturnType<typeof setTimeout>>} The settled cards whose area is about to go, by message id. */
const leaving = new Map();

/**
 * @param {Message | null | undefined} message
 * @returns {Card | null}
 */
const cardIn = (message) => /** @type {Card | undefined} */ (/** @type {unknown} */ (message?.flags[MODULE_ID]?.[FLAG_ITEM_RUN_CARD])) ?? null;
const stands = (/** @type {string} */ uuid) => Boolean(fromUuidSync(uuid));
/** @param {Card} card */
const isSettled = (card) => isCardSettled(card, stands);

/**
 * The Regions drawn for a card, or for any.
 * @param {string} [messageId]
 * @returns {AreaRegion[]}
 */
const areasOf = (messageId) => [...game.scenes].flatMap((scene) => [...scene.regions].filter((region) => (messageId ? cardOfArea(region) === messageId : cardOfArea(region) !== null)));

/** @param {string} messageId */
function stay(messageId) {
  clearTimeout(leaving.get(messageId));
  leaving.delete(messageId);
}

/** @param {string} messageId */
async function erase(messageId) {
  stay(messageId);
  for (const region of areasOf(messageId)) await region.delete(/** @type {object} */ ({ [OWN_DELETE]: true }));
}

/**
 * Bring a card's Region to what the card says now. `fresh` where its area is
 * new: that one is drawn even where nothing is owed, and then goes.
 * @param {string} messageId
 * @param {{fresh?: boolean}} [opts]
 */
async function follow(messageId, { fresh = false } = {}) {
  const card = cardIn(game.messages.get(messageId));
  const area = card?.area;
  const scene = area && automationOn(SWITCH) ? game.scenes.get(area.sceneId) : null;
  if (!card || !area || !scene) {
    await erase(messageId);
    return;
  }
  const settled = isSettled(card);
  if (areasOf(messageId).length === 0 && (fresh || !settled)) {
    await scene.createEmbeddedDocuments("Region", /** @type {RegionDocument.CreateData[]} */ (/** @type {unknown} */ ([areaRegionData(area, { name: card.title ?? "", messageId, harms: card.kind !== "once" })])));
  }
  if (settled) leave(messageId);
  else stay(messageId);
}

/** @param {string} messageId */
function leave(messageId) {
  if (leaving.has(messageId)) return;
  leaving.set(messageId, setTimeout(() => {
    leaving.delete(messageId);
    const now = cardIn(game.messages.get(messageId));
    if (!now || isSettled(now)) queue(messageId, erase);
  }, LINGER_MS));
}

/**
 * Run a card's next write once those before it are done.
 * @param {string | null} messageId
 * @param {(messageId: string) => Promise<void>} write
 */
function queue(messageId, write) {
  if (!messageId || !isPrimaryGM()) return;
  lanes(messageId, () => write(messageId)).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the area of a card could not be drawn or cleared`, error);
  });
}

/** Delete every Region whose card is gone, settled or not to be drawn. */
function sweep() {
  if (!isPrimaryGM()) return;
  for (const region of areasOf()) {
    const card = cardIn(game.messages.get(cardOfArea(region) ?? ""));
    if (!card?.area || isSettled(card) || !automationOn(SWITCH)) queue(cardOfArea(region), erase);
  }
}

/**
 * Take a card's area off the map before the card is settled.
 * @param {Message} message
 * @returns {Promise<void>}
 */
const clearArea = (message) => serialized(message.id, async () => {
  await patchCard(message, { area: null });
});

/**
 * Give the Judge's card a press that takes its area off the map while rows are open.
 * @param {Message} message
 * @param {HTMLElement} html
 */
function offerClear(message, html) {
  const card = cardIn(message);
  if (!game.user.isGM || !card?.area || isSettled(card)) return;
  const button = /** @type {HTMLButtonElement} */ (el("button", "acks-btn acks-btn--secondary acks-btn--sm", loc("clearArea")));
  button.type = "button";
  button.dataset["action"] = "itemRun.clearArea";
  button.dataset["tooltipText"] = loc("clearAreaTip");
  const row = el("footer", "acks-extras-roll-actions");
  row.append(button);
  html.querySelector(".acks-chat-body")?.append(row);
  bindCardButtons(html, { "[data-action='itemRun.clearArea']": () => clearArea(message) }, { failed: "an area could not be taken off the map" });
}

let installed = false;

/** Follow the cards, the Regions and who the primary Judge is, once, at `ready`. */
export function installCardAreas() {
  if (installed) return;
  installed = true;
  Hooks.on("createChatMessage", automated(SWITCH, (/** @type {Message} */ message) => {
    if (cardIn(message)?.area) queue(message.id, (id) => follow(id, { fresh: true }));
  }));
  Hooks.on("updateChatMessage", unswitched((/** @type {Message} */ message, /** @type {object} */ change) => {
    const patch = /** @type {Card | undefined} */ (foundry.utils.getProperty(change, `flags.${MODULE_ID}.${FLAG_ITEM_RUN_CARD}`));
    if (patch && cardIn(message)?.area !== undefined) queue(message.id, (id) => follow(id, { fresh: Boolean(patch.area) }));
  }));
  Hooks.on("deleteChatMessage", unswitched((/** @type {Message} */ message) => {
    if (cardIn(message)?.area) queue(message.id, erase);
  }));
  Hooks.on("deleteRegion", unswitched((/** @type {RegionDocument.Implementation} */ region, /** @type {object} */ options) => {
    const message = game.messages.get(cardOfArea(region) ?? "");
    if (!message || !isPrimaryGM() || Reflect.get(options, OWN_DELETE) || !cardIn(message)?.area) return;
    clearArea(message).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a card could not forget its area`, error);
    });
  }));
  // A body taken off the map is owed nothing.
  Hooks.on("deleteToken", unswitched((/** @type {TokenDocument.Implementation} */ token) => {
    for (const region of token.parent?.regions ?? []) queue(cardOfArea(region), follow);
  }));
  Hooks.on("renderChatMessageHTML", unswitched(offerClear));
  Hooks.on("userConnected", unswitched(sweep));
  for (const name of /** @type {const} */ (["createSetting", "updateSetting"])) {
    Hooks.on(name, unswitched((/** @type {{key: string}} */ setting) => {
      if (setting.key === `${MODULE_ID}.${SWITCH}`) sweep();
    }));
  }
  sweep();
}
