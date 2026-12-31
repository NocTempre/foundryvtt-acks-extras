// @ts-check
/**
 * Smuggled goods settled from the gate's card (RR 362, 365): the throw, made by the factions' Hijinks through the
 * `smuggling-throw` contract, its board, its result, and the goods of one caught, which leave their carrier only as
 * a Judge presses for it.
 */
import { MODULE_ID } from "../constants.mjs";
import { hirelingsOf } from "../../lib/actor-read.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { pressMoves } from "../../lib/market-queue.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import * as services from "../../lib/services.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { asksBoard, askThrowsUnder } from "../../lib/throw-dialog.mjs";
import { actorAt, elementOf, judgesAndOwners } from "../../lib/util.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { planLoadDraw } from "../rules/arbitrage.mjs";
import { err, pressOf, TRADE } from "./caster-market.mjs";
import { companyOf } from "./caravan-company.mjs";
import { CARGO, seizeCargo } from "./carried-cargo.mjs";
import { drawLost } from "./lost-goods.mjs";
import { partyMembers, partyOf } from "./parties.mjs";
import { ATTEMPT_FLAG, THROW_ACTION, attemptCard, goodsText, loc } from "./smuggling-card.mjs";
import { loadDrawUpdates } from "./manifest.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/** @typedef {import("./smuggling-card.mjs").Attempt} Attempt */
/** @typedef {import("./smuggling-card.mjs").Smuggled} Smuggled */
/** @typedef {typeof import("../../factions/smuggling-throw.mjs").smugglingThrow} Thrower */
/** @typedef {import("../../lib/throw-dialog.mjs").ThrowEdit} ThrowEdit */
/** @typedef {{left: number, extra: number, particular: boolean, hot?: boolean}} Ways */
/** @typedef {{smuggler: Actor.Stored, ways: Ways, edit: ThrowEdit | null}} Made */
/** @typedef {Omit<Awaited<ReturnType<Thrower["throwFor"]>>, "rolls">} Thrown */
/** @typedef {Pick<Attempt, "market" | "trader" | "goods"> & {thrown: Thrown, taken: Smuggled[] | null}} Result what the result's card holds */

const RESULT_FLAG = "smuggled";
const TAKE_ACTION = "smuggleTake";

const throwerNow = () => /** @type {Thrower | null} */ (/** @type {unknown} */ (services.get("smuggling-throw")));

/** @type {<T>(message: ChatMessage, flag: string) => T | null} */
const heldBy = (message, flag) => /** @type {never} */ (/** @type {(scope: string, key: string) => unknown} */ (message.getFlag.bind(message))(MODULE_ID, flag) ?? null);

/* ------------------------- the throw ------------------------- */

/**
 * Who may smuggle for a trader: themselves, the rest of the covenant, those who came in their caravan, and the henchmen of each.
 * @param {Actor.Stored} trader
 * @returns {Actor.Stored[]}
 */
function handsOf(trader) {
  const members = /** @type {Actor.Stored[]} */ (partyMembers(String(partyOf(trader).id)));
  const henchmenOf = (/** @type {Actor.Stored} */ actor) => /** @type {{henchmen: Actor.Stored[]}} */ (hirelingsOf(/** @type {never} */ (actor))).henchmen;
  const company = /** @type {Actor.Stored[]} */ (/** @type {unknown} */ (companyOf(/** @type {never} */ (trader)))).filter(({ type }) => String(type) !== VEHICLE_TYPE);
  return [...new Set([trader, ...members, ...company].flatMap((actor) => [actor, ...henchmenOf(actor)]))];
}

/** @param {unknown} said */
const wholeOf = (said) => Math.max(0, Math.trunc(Number(said) || 0));

/**
 * What the board's fields say.
 * @param {Record<string, unknown>} said
 * @returns {Ways}
 */
const waysOf = (said) => ({ left: wholeOf(said["left"]), extra: wholeOf(said["extra"]), particular: said["particular"] === "1", hot: said["hot"] === "1" });

/**
 * The board of a throw to smuggle.
 * @param {Thrower} thrower
 * @param {Actor.Stored} trader
 * @param {{goods: Smuggled[], extra: number | null}} attempt
 * @returns {Promise<Made | null>} null when nothing is to be thrown
 */
async function askSmuggling(thrower, trader, { goods, extra }) {
  const hands = handsOf(trader);
  const smugglerOf = (/** @type {Record<string, unknown>} */ said) => hands.find(({ uuid }) => uuid === said["who"]) ?? trader;
  const made = await askThrowsUnder({
    title: loc("boardTitle", { goods: goodsText(goods) }),
    fields: [
      { name: "who", label: loc("who"), kind: "select", value: trader.uuid, options: hands.map(({ uuid, name }) => ({ value: uuid, label: name })) },
      { name: "left", label: loc("left"), value: "" },
      { name: "extra", label: loc("extra"), value: extra ?? "" },
      { name: "particular", label: loc("particular"), kind: "checkbox" },
      { name: "hot", label: loc("hot"), kind: "checkbox" },
    ],
    rows: (said) => [thrower.rowOf(smugglerOf(said), waysOf(said))],
    foot: loc("boardCite"),
  });
  if (!made) return null;
  const smuggler = smugglerOf(made.said);
  return { smuggler, ways: waysOf(made.said), edit: made.edits[smuggler.uuid] ?? null };
}

/**
 * Throw for a gate's smuggled goods: a click with what the module works out, a right click after the board. A second
 * throw for the same goods is the right click's alone.
 * @param {ChatMessage} message
 * @param {Event} event
 */
async function pressThrow(message, event) {
  const held = /** @type {Attempt | null} */ (heldBy(message, ATTEMPT_FLAG));
  const thrower = throwerNow();
  if (!game.user.isGM || !held || !thrower || (held.thrown && !asksBoard(event))) return;
  await thrower.ready();
  const trader = /** @type {Actor.Stored | null} */ (await actorAt(held.trader.uuid));
  if (!trader) {
    notifyGuidance("warn", loc("gone", { name: held.trader.name }));
    return;
  }
  // Nobody told the module what a load carried for others is worth: its share is the Judge's to type.
  const unpriced = held.goods.some(({ kind }) => kind === CARGO);
  const extra = unpriced ? null : thrower.sharesOver(trader, held.goods.reduce((sum, { worthGp }) => sum + worthGp, 0));
  const ways = { left: 0, extra: extra ?? 0, particular: false };
  const plain = !asksBoard(event) && !unpriced && typeof thrower.rowOf(trader, ways).target === "number";
  const made = plain ? { smuggler: trader, ways, edit: null } : await askSmuggling(thrower, trader, { goods: held.goods, extra });
  if (!made) return;
  if (made.edit?.target === undefined && typeof thrower.rowOf(made.smuggler, made.ways).target !== "number") {
    notifyGuidance("warn", loc("noTarget", { name: made.smuggler.name }));
    return;
  }
  const { rolls, ...thrown } = await thrower.throwFor(made.smuggler, made.ways, made.edit);
  /** @type {Result} */
  const result = { market: held.market, trader: held.trader, goods: held.goods, thrown, taken: null };
  await postToJudges({ content: resultCard(result), rolls, speaker: ChatMessage.getSpeaker({ actor: trader }), alsoTo: judgesAndOwners(trader), flags: { [MODULE_ID]: { [RESULT_FLAG]: result } } });
  const next = { ...held, thrown: true };
  await message.update(/** @type {never} */ ({ content: attemptCard(next), flags: { [MODULE_ID]: { [ATTEMPT_FLAG]: next } } }));
}

/* ------------------------- its result ------------------------- */

/** How each end of the throw is drawn. */
const ENDS = Object.freeze({
  through: { emphasis: /** @type {const} */ ("success"), icon: "" },
  stuck: { emphasis: /** @type {const} */ ("neutral"), icon: "fa-solid fa-triangle-exclamation" },
  caught: { emphasis: /** @type {const} */ ("failure"), icon: "fa-solid fa-burst" },
});

/** @type {(thrown: Thrown) => keyof typeof ENDS} */
function endOf({ success, caught }) {
  if (caught) return "caught";
  return success ? "through" : "stuck";
}

/**
 * The card of the throw, for the Judges and the trader.
 * @param {Result} result
 * @returns {string}
 */
function resultCard({ market, goods, thrown, taken }) {
  const end = endOf(thrown);
  const what = goodsText(goods);
  const { emphasis, icon } = ENDS[end];
  return renderRollCard({
    title: loc("title"),
    subtitle: market.name,
    sections: [{ rows: [{
      name: thrown.name, detail: thrown.detail, trace: thrown.trace, changed: thrown.changed, total: thrown.total,
      ...(thrown.target === null ? {} : { target: thrown.target }), outcome: loc(`end.${end}`), emphasis, outcomeIcon: icon,
    }] }],
    lines: [
      taken === null ? loc(`line.${end}`, { goods: what }) : loc(taken.length > 0 ? "taken" : "takenNone", { goods: goodsText(taken) }),
      thrown.caught ? loc(thrown.charge ? "charged" : "chargedBlank", { name: thrown.name, crime: thrown.charge.toLowerCase() }) : "",
      loc("cite"),
    ].filter(Boolean),
    buttons: thrown.caught ? [{ action: TAKE_ACTION, label: loc("take"), icon: "fa-solid fa-burst", harm: true, tooltip: loc(taken === null ? "takeTip" : "takenTip"), locked: taken !== null }] : [],
  });
}

/* ------------------------- the goods of one caught ------------------------- */

/**
 * Take an item brought to sell from who carries it, no more than they still have.
 * @param {Smuggled} good
 * @returns {Promise<number>} the pieces taken
 */
async function takeItem({ holdUuid, itemId, count }) {
  const hold = /** @type {Actor.Stored | null} */ (await actorAt(holdUuid));
  let taken = 0;
  await inGoodsTurn(async () => {
    const item = hold?.items.get(itemId);
    if (!hold || !item) return;
    const held = stackCountOf(/** @type {never} */ (item)) ?? 1;
    taken = Math.min(held, count);
    const { updates, deletes } = planLoadDraw([{ id: itemId, qty: held }], taken);
    if (updates.length > 0) await hold.updateEmbeddedDocuments("Item", /** @type {(items: object[], rows: object[]) => never} */ (loadDrawUpdates)([item], updates));
    if (deletes.length > 0) await hold.deleteEmbeddedDocuments("Item", deletes);
  });
  return taken;
}

/** @type {Record<string, (good: Smuggled) => Promise<number>>} how each kind of good is taken out of its carrier */
const TAKERS = { item: takeItem, load: (good) => drawLost(good, good.count), [CARGO]: seizeCargo };

/**
 * Take the goods of one caught out of their carriers, and write it in the market's ledger. The Judge's word.
 * @param {MarketTurn<{goods: Smuggled[], trader: {uuid: string, name: string}, requestUserId?: string | null}>} turn
 * @returns {Promise<import("./caster-market.mjs").Answer>}
 */
async function writeTake({ location, request: { goods, trader, requestUserId = null }, save }) {
  if (!judgeDeclares(requestUserId)) return err("notYours");
  const taken = [];
  await pressMoves(location, "goods", trader.name);
  for (const good of goods) {
    const count = await TAKERS[good.kind]?.(good) ?? 0;
    if (count > 0) taken.push({ ...good, count });
  }
  if (taken.length > 0) await save({}, [{ type: "goodsLost", note: `${trader.name}: caught smuggling, ${goodsText(taken)} confiscated`, actorUuid: trader.uuid, gp: 0 }]);
  return { ok: true, taken };
}

defineActs({
  "marketsSmuggling.take": { rules: TRADE, run: writeTake },
});

const performTake = pressOf("marketsSmuggling");

/**
 * Take a caught smuggler's goods from the card, once.
 * @param {ChatMessage} message
 */
async function pressTake(message) {
  const held = /** @type {Result | null} */ (heldBy(message, RESULT_FLAG));
  if (!game.user.isGM || held?.taken !== null) return;
  const place = await actorAt(held.market.uuid);
  const answer = place ? await performTake(place, "take", { goods: held.goods, trader: held.trader }) : null;
  const taken = /** @type {Smuggled[] | undefined} */ (/** @type {{taken?: unknown} | null | undefined} */ (answer)?.taken);
  if (!taken) {
    if (!place) notifyGuidance("warn", loc("gone", { name: held.market.name }));
    return;
  }
  const next = { ...held, taken };
  await message.update(/** @type {never} */ ({ content: resultCard(next), flags: { [MODULE_ID]: { [RESULT_FLAG]: next } } }));
}

/** Show each seat its own half of the cards and bind the Judges' buttons. Once, at `init`. */
export function installSmuggling() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (heldBy(message, ATTEMPT_FLAG) === null && heldBy(message, RESULT_FLAG) === null) return;
    const root = elementOf(html);
    for (const other of root?.querySelectorAll(`[data-smuggling="${game.user.isGM ? "trader" : "judge"}"]`) ?? []) other.remove();
    if (!game.user.isGM) {
      root?.querySelector(`[data-action="${TAKE_ACTION}"]`)?.closest("footer")?.remove();
      return;
    }
    bindCardButtons(root, {
      [`[data-action="${THROW_ACTION}"]`]: { run: (_button, event) => pressThrow(message, event), board: true },
      [`[data-action="${TAKE_ACTION}"]`]: () => pressTake(message),
    }, { failed: "smuggled goods could not be settled" });
  });
}
