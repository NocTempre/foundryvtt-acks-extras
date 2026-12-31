// @ts-check
/* global Roll */
/**
 * Treasure found under a city that taxes it, as it is sold (AX3 p. 57): the
 * price a fence pays, the running total an official's chance grows on, and the
 * official. That one asks, and what the throw came to, is the Judges' to know;
 * the city's share is taken only as a Judge presses for it.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { spendGold } from "../../lib/spend-gold.mjs";
import { now } from "../../henchmen/time.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { fieldHtml, traceLine } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { actorAt, elementOf, makeLoc, numOrNull } from "../../lib/util.mjs";
import { TREASURE_ROUTES, askChance, recentSales, shareOf } from "../rules/treasure-tax.mjs";
import { partyOf } from "./parties.mjs";
import { fenceTerms, monthSeconds, soldHere, taxTerms, treasureGoods } from "./treasure-terms.mjs";

/** @typedef {{uuid: string, name: string}} Named */
/** @typedef {{unitCp: number, exactCp?: number, bandValueGp: number, breakdown: {label: string, cp: number}[], missing: string | null}} Plan */
/** @typedef {{route: string, partyId: string, sold: number}} Treasure a sale of found treasure: how it is sold, whose party, and what that party sold before it */
/** @typedef {{market: string, sellerUuid: string, seller: string, goods: string, valueGp: number, sold: number, chance: number, target: number | null, steps: number, step: number, share: number | null, taxGp: number | null, rolled: number | null, trace: string, taken: number | null, cite: string}} Asked what the Judges' card holds */

const TREASURE_PREFIX = `${LANG}.treasure`;
const loc = makeLoc(TREASURE_PREFIX);
const FLAG = "treasureTax";
const ACTIONS = Object.freeze({ roll: "treasureAsk", take: "treasureTake" });
const DIE = "1d100";

/** @type {(payload: unknown, key: string) => unknown} */
const said = (payload, key) => (payload !== null && typeof payload === "object" ? Reflect.get(payload, key) : undefined);

/**
 * What a sale is as treasure, or null where the seller did not say it is or the market taxes none.
 * @param {unknown} location
 * @param {unknown} seller
 * @param {unknown} payload the sale's request
 * @returns {Treasure | null}
 */
export function treasureOf(location, seller, payload) {
  if (said(payload, "found") !== true || !taxTerms(location).on) return null;
  const partyId = String(partyOf(seller).id);
  return { route: said(payload, "route") === TREASURE_ROUTES.fence ? TREASURE_ROUTES.fence : TREASURE_ROUTES.open, partyId, sold: soldHere(location, partyId) };
}

/**
 * A sale's price on the route it takes: a fence pays its share of the value whatever the market does.
 * @template {Plan} Priced
 * @param {Priced} plan
 * @param {unknown} location
 * @param {Treasure | null} treasure
 * @returns {Priced}
 */
export function routePrice(plan, location, treasure) {
  if (treasure?.route !== TREASURE_ROUTES.fence) return plan;
  const { pays } = fenceTerms(location, treasure.partyId);
  const cp = Math.round((shareOf(plan.bandValueGp, pays) ?? 0) * 100);
  return { ...plan, unitCp: cp, exactCp: cp, missing: null, breakdown: [{ label: "fence", cp }] };
}

/**
 * A market's treasure sales with one more, those over a month old dropped.
 * @param {unknown} location
 * @param {string} partyId
 * @param {number} gp
 */
export const salesWith = (location, partyId, gp) => [...recentSales(treasureGoods(location).treasureSales, now(), monthSeconds()), { partyId, time: now(), gp }];

/**
 * An official's chance to ask about an open sale: thrown at once and told to the Judges, or with the automation off left to their press.
 * @param {{location: Named, seller: Named, treasure: Treasure, goods: string, valueGp: number}} sale
 */
export async function officialAsks({ location, seller, treasure, goods, valueGp }) {
  if (treasure.route !== TREASURE_ROUTES.open) return;
  const terms = taxTerms(location);
  const asking = askChance(terms, treasure.sold);
  /** @type {Asked} */
  const asked = {
    market: location.name, sellerUuid: seller.uuid, seller: seller.name, goods, valueGp, sold: treasure.sold,
    chance: terms.chance ?? 0, target: asking?.chance ?? null, steps: asking?.steps ?? 0, step: terms.step ?? 0,
    share: terms.share, taxGp: shareOf(valueGp, terms.share), rolled: null, trace: "", taken: null, cite: terms.cite,
  };
  const { state, rolls } = asked.target !== null && automationOn("automateTreasureTax") ? await thrown(asked) : { state: asked, rolls: [] };
  await postToJudges({ content: cardOf(state), rolls, blind: true, flags: { [MODULE_ID]: { [FLAG]: state } } });
}

/** @param {Asked} asked */
async function thrown(asked) {
  const roll = await new Roll(DIE).evaluate();
  return { state: { ...asked, rolled: roll.total, trace: traceLine(roll) }, rolls: [roll] };
}

/** @param {Asked} asked */
const asks = ({ rolled, target }) => rolled !== null && target !== null && rolled <= target;

/** @param {Asked} asked */
function buttonsOf(asked) {
  if (asked.taken !== null) return [];
  if (asked.rolled === null) return [{ action: ACTIONS.roll, label: loc("roll"), icon: "fa-solid fa-dice", tooltip: loc("boardTip") }];
  return asks(asked) ? [{ action: ACTIONS.take, label: asked.taxGp === null ? loc("takeSome") : loc("take", { gp: gpLabel(asked.taxGp) }), icon: "fa-solid fa-coins", tooltip: loc("boardTip") }] : [];
}

/**
 * The Judges' card: the chance by its parts, the throw, and what the city asks.
 * @param {Asked} asked
 * @returns {string}
 */
function cardOf(asked) {
  const { target, chance, steps, step, sold, valueGp, share, taxGp, taken, rolled, trace } = asked;
  const found = asks(asked);
  return renderRollCard({
    title: loc(found ? "asksTitle" : "title"),
    subtitle: asked.market,
    note: loc("sale", { name: asked.seller, goods: asked.goods, gp: gpLabel(valueGp) }),
    sections: rolled === null ? [] : [{ rows: [{ name: loc("official"), total: rolled, target: target ?? 0, targetSuffix: "-", trace, outcome: loc(found ? "asks" : "passes"), emphasis: found ? "failure" : "neutral" }] }],
    empty: loc(target === null ? "noChance" : "waiting"),
    lines: [
      target === null ? "" : loc("chanceLine", { chance, steps, step, target, gp: gpLabel(sold) }),
      taxGp === null ? "" : loc("shareLine", { share: share ?? 0, gp: gpLabel(taxGp) }),
      taken === null ? "" : loc("taken", { gp: gpLabel(taken) }),
      asked.cite,
    ].filter(Boolean),
    buttons: buttonsOf(asked),
  });
}

/**
 * @param {ChatMessage} message
 * @returns {Asked | null}
 */
const heldBy = (message) => /** @type {Asked | null} */ (message.getFlag(MODULE_ID, FLAG) ?? null);

/**
 * @param {ChatMessage} message
 * @param {Asked} state
 */
async function redraw(message, state) {
  await message.update({ content: cardOf(state), flags: { [MODULE_ID]: { [FLAG]: state } } });
}

/**
 * Throw for the official from the card; a right click sets the chance first.
 * @param {ChatMessage} message
 * @param {Event} event
 */
async function pressRoll(message, event) {
  const held = heldBy(message);
  if (!game.user.isGM || held?.rolled !== null) return;
  let { target } = held;
  if (target === null || asksBoard(event)) {
    target = await askBoard({ title: loc("title"), content: fieldHtml({ name: "chance", label: loc("chance"), value: target ?? "", hint: loc("chanceHint") }), read: (valueOf) => numOrNull(valueOf("chance")) });
    if (target === null) return;
  }
  const { state } = await thrown({ ...held, target });
  await redraw(message, state);
}

/**
 * Take the city's share from the seller; a right click sets the sum first.
 * @param {ChatMessage} message
 * @param {Event} event
 */
async function pressTake(message, event) {
  const held = heldBy(message);
  if (!game.user.isGM || held?.taken !== null) return;
  let gp = held.taxGp;
  if (gp === null || asksBoard(event)) {
    gp = await askBoard({
      title: loc("takeSome"),
      content: `<p>${loc("worth", { gp: gpLabel(held.valueGp) })}</p>${fieldHtml({ name: "gp", label: loc("sum"), value: gp ?? "" })}`,
      read: (valueOf) => numOrNull(valueOf("gp")),
      once: { icon: "fa-solid fa-coins", label: loc("takeSome") },
      cancel: true,
    });
    if (gp === null || gp <= 0) return;
  }
  const seller = /** @type {Actor.Implementation | null} */ (await actorAt(held.sellerUuid));
  if (!seller || !(await spendGold(seller, gp, loc("reason", { market: held.market }), { gate: false, judge: true }))) return;
  await redraw(message, { ...held, taken: gp });
}

/** Bind the card's buttons, for the Judges alone. Once, at `init`. */
export function installTreasureTax() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!game.user.isGM || heldBy(message) === null) return;
    bindCardButtons(elementOf(html), {
      [`[data-action="${ACTIONS.roll}"]`]: (_button, event) => pressRoll(message, event),
      [`[data-action="${ACTIONS.take}"]`]: (_button, event) => pressTake(message, event),
    }, { board: true, failed: "the tax on a treasure failed" });
  });
}
