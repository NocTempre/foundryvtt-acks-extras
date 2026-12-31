// @ts-check
/**
 * The card a gate posts for goods brought past it unseen (RR 365): what they are, and, for the Judges alone, the
 * button that throws for them. `smuggling.mjs` answers the presses.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { buttonHtml } from "../../lib/roll-card.mjs";
import * as services from "../../lib/services.mjs";
import { storageFlagOf } from "../../lib/storage-logic.mjs";
import { docOf, judgesAndOwners, makeLoc } from "../../lib/util.mjs";
import { marketCard, postCard } from "./receipt.mjs";

/** @typedef {{kind: string, category: string, label: string, count: number, worthGp: number, holdUuid: string, itemId: string, actorUuid: string}} Smuggled one good, `count` its stones or an item's pieces, `actorUuid` whose it is */
/** @typedef {{market: {uuid: string, name: string}, trader: {uuid: string, name: string}, sneaked: boolean, goods: Smuggled[], thrown: boolean}} Attempt what the gate's card holds */
/** @typedef {{key: string, kind: string, category: string, label: string, stones: number, basePriceGp: number}} GateRow */

const SMUGGLE_PREFIX = `${LANG}.smuggling`;
export const loc = makeLoc(SMUGGLE_PREFIX);
export const ATTEMPT_FLAG = "smuggling";
export const THROW_ACTION = "smuggleThrow";
const esc = (/** @type {string} */ text) => foundry.utils.escapeHTML(text);

/** @param {Smuggled[]} goods */
export const goodsText = (goods) => goods.map(({ kind, label, count }) => loc(kind === "item" ? "pieces" : "stones", { label, count })).join("; ");

/**
 * A good as the card keeps it: a load is its owner's by its stamp, and else its holder's.
 * @param {GateRow} row
 * @returns {Smuggled}
 */
function smuggledOf({ key, kind, category, label, stones, basePriceGp }) {
  const [holdUuid = "", itemId = ""] = key.split("|", 2);
  const hold = /** @type {{items?: {get: (id: string) => object | undefined}} | null} */ (/** @type {unknown} */ (docOf(holdUuid)));
  const stamp = /** @type {(item: object | undefined) => {ownerUuid?: string} | null} */ (storageFlagOf)(hold?.items?.get(itemId));
  const owner = stamp?.ownerUuid ?? "";
  return { kind, category, label, count: stones, worthGp: stones * basePriceGp, holdUuid, itemId, actorUuid: owner === "" ? holdUuid : owner };
}

/**
 * The gate's card, with a line for the Judges and one for the trader; each seat is shown its own.
 * @param {Attempt} attempt
 * @returns {string}
 */
export function attemptCard(attempt) {
  const line = loc(attempt.sneaked ? "sneaks" : "smuggles", { name: esc(attempt.trader.name), location: esc(attempt.market.name), goods: esc(goodsText(attempt.goods)) });
  const button = buttonHtml({ action: THROW_ACTION, label: loc("throw"), icon: "fa-solid fa-dice-d20", tooltip: loc(attempt.thrown ? "thrownTip" : "throwTip"), locked: attempt.thrown });
  return marketCard(attempt.market, `<p>${line} <span data-smuggling="judge">${loc("cite")}</span><span data-smuggling="trader">${loc("judgeThrows")}</span></p><footer class="acks-extras-roll-actions" data-smuggling="judge">${button}</footer>`);
}

/**
 * Tell the Judges, and the trader's owners, what goes past the gate unseen. With goods to throw for, the Judges'
 * card throws; with none, or the automation off, it says the attempt is theirs to settle.
 * @param {{uuid: string, name: string}} market
 * @param {Actor.Stored} trader
 * @param {{sneaked: boolean, smuggled: GateRow[]}} gate
 */
export async function postSmuggling(market, trader, { sneaked, smuggled }) {
  if (!sneaked && smuggled.length === 0) return;
  const goods = smuggled.map(smuggledOf);
  if (goods.length === 0 || !automationOn("automateSmuggling") || !services.get("smuggling-throw")) {
    await postCard(market, trader, game.i18n.format(`${LANG}.ventures.${sneaked ? "sneakedLine" : "smuggledLine"}`, {
      name: esc(trader.name), location: esc(market.name), goods: goods.length > 0 ? esc(goodsText(goods)) : game.i18n.localize(`${LANG}.ventures.smuggledNothing`),
    }));
    return;
  }
  /** @type {Attempt} */
  const attempt = { market: { uuid: market.uuid, name: market.name }, trader: { uuid: trader.uuid, name: trader.name }, sneaked, goods, thrown: false };
  await ChatMessage.create({ content: attemptCard(attempt), whisper: judgesAndOwners(trader), speaker: ChatMessage.getSpeaker({ actor: trader }), flags: { [MODULE_ID]: { [ATTEMPT_FLAG]: attempt } } });
}
