// @ts-check
/* global game */
/**
 * The Judge's form for the treasure terms of a market: the city's, the
 * fence's, and what each party sold lately. A field left as it opened stays
 * the imported figure; one typed over stands in its place, and a blank gives
 * the imported one back.
 */
import { LANG } from "../constants.mjs";
import { now } from "../../henchmen/time.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { DEFAULT_PARTY_ID, partiesConfig } from "../engine/parties.mjs";
import { fenceTerms, monthSeconds, soldHere, taxTerms, treasureGoods } from "../engine/treasure-terms.mjs";
import { recentSales } from "../rules/treasure-tax.mjs";

/** @typedef {{id: string, name: string, update: (data: object) => Promise<unknown>}} Market */
/** @typedef {(name: string) => string | null} ValueOf */

const TREASURE_PREFIX = `${LANG}.treasure`;
const loc = makeLoc(TREASURE_PREFIX);
const TAX = /** @type {const} */ (["chance", "step", "stepGp", "share"]);
const FENCE = /** @type {const} */ (["share", "friendShare"]);

/** Every party that may sell, the whole table's own first. */
const parties = () => [{ id: DEFAULT_PARTY_ID, name: loc("wholeParty") }, .../** @type {{id: string, name?: string}[]} */ (partiesConfig()).map(({ id, name }) => ({ id, name: name ?? id }))];

/**
 * A figure as the form says it: the stored one where the field still holds what it opened on.
 * @param {ValueOf} valueOf
 * @param {string} name
 * @param {number | null} opened
 * @param {number | null} stored
 */
function figureIn(valueOf, name, opened, stored) {
  const typed = numOrNull(valueOf(name));
  return typed === opened ? stored : typed;
}

/**
 * Open the form and keep what it says.
 * @param {Market} market
 */
async function askTreasureTerms(market) {
  if (!game.user.isGM) return;
  const tax = taxTerms(market);
  const fence = fenceTerms(market, DEFAULT_PARTY_ID);
  const held = treasureGoods(market);
  const who = parties();
  const number = (/** @type {string} */ group, /** @type {string} */ key, /** @type {number | null} */ value) => fieldHtml({ name: `${group}.${key}`, label: loc(`${group}.${key}`), value: value ?? "" });
  const rows = who.map(({ id, name }, at) => `<tr><th scope="row">${esc(name)}</th><td><input type="number" step="any" min="0" name="sold.${at}" value="${soldHere(market, id)}" aria-label="${esc(loc("soldBy", { name }))}"></td><td><input type="checkbox" name="friend.${at}" value="1"${held.treasureFence.friends.includes(id) ? " checked" : ""} aria-label="${esc(loc("friendOf", { name }))}"></td></tr>`);
  const said = /** @type {object | null} */ (await askBoard({
    title: loc("termsTitle", { name: market.name }),
    content: `<div class="acks-extras-sale-form"><fieldset><legend>${esc(loc("taxHead"))}</legend>${TAX.map((key) => number("tax", key, tax[key])).join("")}<div class="form-group"><label>${esc(loc("picture"))}</label><div class="form-fields"><file-picker name="picture" type="image" value="${esc(tax.picture)}"></file-picker></div></div></fieldset><fieldset><legend>${esc(loc("fenceHead"))}</legend>${FENCE.map((key) => number("fence", key, fence[key])).join("")}${fieldHtml({ name: "refusesLawful", kind: "checkbox", label: loc("refusesLawful"), value: fence.refusesLawful })}</fieldset></div><table class="acks-table acks-table--compact"><thead><tr><th scope="col">${esc(loc("party"))}</th><th scope="col">${esc(loc("soldHead"))}</th><th scope="col">${esc(loc("friend"))}</th></tr></thead><tbody>${rows.join("")}</tbody></table><p class="hint">${esc(loc("termsHint"))}</p>`,
    read: (valueOf) => {
      const time = now();
      const corrections = who.flatMap(({ id }, at) => {
        const by = Math.max(0, numOrNull(valueOf(`sold.${at}`)) ?? 0) - soldHere(market, id);
        return by === 0 ? [] : [{ partyId: id, time, gp: by }];
      });
      return {
        treasureTax: { ...Object.fromEntries(TAX.map((key) => [key, figureIn(valueOf, `tax.${key}`, tax[key], held.treasureTax[key])])), picture: valueOf("picture") ?? "" },
        treasureFence: {
          ...Object.fromEntries(FENCE.map((key) => [key, figureIn(valueOf, `fence.${key}`, fence[key], held.treasureFence[key])])),
          refusesLawful: Boolean(valueOf("refusesLawful")),
          friends: who.filter((_party, at) => valueOf(`friend.${at}`)).map(({ id }) => id),
        },
        treasureSales: [...recentSales(treasureGoods(market).treasureSales, time, monthSeconds()), ...corrections],
      };
    },
    once: { icon: "fa-solid fa-floppy-disk", label: loc("keep") },
    cancel: true,
  }));
  if (said) await market.update({ system: { market: { goods: said } } });
}

/** The place sheet's presses; the sheet calls each with itself as `this`. */
export const TREASURE_ACTIONS = {
  /** @this {{actor: Market}} */
  async toggleTreasureTax() {
    if (game.user.isGM) await this.actor.update({ "system.market.goods.treasureTax.on": !taxTerms(this.actor).on });
  },
  /** @this {{actor: Market}} */
  async treasureTerms() {
    await askTreasureTerms(this.actor);
  },
};
