// @ts-check
/**
 * The month's limit on magic items a market buys, on the place's Sales page:
 * by rarity what the market buys, what every covenant sold there and what the
 * trader's own did. Whoever owns the place throws a chance with a click and
 * types over any figure on its board.
 */
import { LANG } from "../constants.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { actorOfUuid, escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { percentOf, performMagicSales, rarityName, rollText, salesRows, salesStandings } from "../engine/magic-sales.mjs";
import { partiesConfig, partyOf } from "../engine/parties.mjs";
import { report } from "./carriage-desk.mjs";
import { askFigures, typedOver } from "./figures-form.mjs";

const SALES_PREFIX = `${LANG}.magicSales`;
const loc = makeLoc(SALES_PREFIX);

/**
 * @typedef {{uuid: string, isOwner: boolean, system: {market: {goods: {salesDivisor: number | null, magicStock: {divisor: number | null}}}}, update: (changes: object) => Promise<unknown>}} Place
 * @typedef {{actor: Place, isEditable: boolean, editing: boolean, render: () => unknown}} Sheet
 * @typedef {NonNullable<ReturnType<typeof salesStandings>>[number]} Standing
 * @typedef {{name: string, value: number | string, hint: string, max?: number, step?: number}} Field
 * @typedef {{typed: number | null, sold: number | null, rolled: number | null}} Said
 */

/** @type {(target: HTMLElement) => unknown} the trader the page was drawn for */
const traderOf = (target) => actorOfUuid(/** @type {HTMLElement | null} */ (target.closest("[data-sales-trader]"))?.dataset["salesTrader"] ?? "");

/** @type {(whole: number, chance: number) => string} so many, and the chance of one more */
const withChance = (whole, chance) => (whole > 0 ? `${whole} + ${percentOf(chance)}%` : `${percentOf(chance)}%`);

/** @type {(row: Standing["row"]) => string} the prices a rarity covers */
const pricesOf = ({ minCost, maxCost }) => (maxCost === null ? loc("priceFrom", { from: gpLabel(minCost) }) : loc("priceTo", { from: gpLabel(minCost), to: gpLabel(maxCost) }));

/** @type {(goods: Place["system"]["market"]["goods"]) => number} one part in this many of the market counts for sales */
const shareOf = ({ salesDivisor, magicStock }) => salesDivisor ?? magicStock.divisor ?? 1;

/** @type {(at: Standing, share: number) => string} how a limit came to be, for whoever owns the place */
function howText({ typed, roll, chance }, share) {
  if (typed !== null) return loc("how.typed");
  const parts = [loc("how.printed"), ...(share > 1 ? [loc("share", { n: share })] : []), ...(roll !== null && chance > 0 ? [loc("how.rolled", { roll: rollText(roll, chance) })] : [])];
  return parts.join(". ");
}

/** @type {(at: Standing) => {limit: string, left: string}} what the market buys and what is left of it, a chance not thrown yet as its percent */
const figuresOf = ({ limit, worked, chance, pending, room, sold }) => (pending
  ? { limit: withChance(worked, chance), left: sold <= worked ? withChance(room, chance) : "0" }
  : { limit: String(limit), left: String(room) });

/**
 * What the page draws. Null where the month's limit does not count here;
 * `missing` where its table is not imported, said to whoever sets the place up.
 * @param {Sheet} sheet
 * @param {unknown} trader
 * @param {string} covenant the trader's covenant by name
 * @returns {object | null}
 */
export function salesDesk(sheet, trader, covenant) {
  const { actor: place, isEditable, editing } = sheet;
  // Only a Judge's window of a place has an edit switch; another owner always sees what sets it up.
  const sets = isEditable && (editing || !game.user.isGM);
  const standings = salesStandings(place, trader);
  if (!standings) return automationOn("marketsMagicSales") && !salesRows() ? { missing: true, sets } : null;
  const share = shareOf(place.system.market.goods);
  return {
    sets,
    trader: /** @type {{uuid: string} | null} */ (trader)?.uuid ?? "",
    cite: citeOf("magicItems", "transactionsByRarity") ?? "",
    share: share > 1 ? loc("share", { n: share }) : "",
    // With one covenant at the table its sales are the market's.
    own: trader && partiesConfig().length > 0 ? loc("own", { name: covenant }) : "",
    rows: standings.map((at) => ({
      ...figuresOf(at),
      rarity: at.rarity,
      label: rarityName(at.rarity),
      prices: pricesOf(at.row),
      byHand: at.typed !== null,
      how: isEditable ? howText(at, share) : "",
      rolls: isEditable && at.typed === null && at.chance > 0,
      rolled: at.roll === null ? "" : `(${percentOf(at.chance)}%)`,
      sold: at.sold,
      own: at.own,
    })),
  };
}

/** @type {(field: Field) => string} */
const fieldHtml = ({ name, value, hint, max, step = 1 }) => `<div class="form-group"><label for="magic-sales-${name}">${esc(loc(`field.${name}`))}</label>
  <input type="number" id="magic-sales-${name}" name="${name}" min="${name === "rolled" ? step : 0}" step="${step}"${max === undefined ? "" : ` max="${max}"`} value="${esc(String(value))}">
  <p class="hint">${esc(hint)}</p></div>`;

/**
 * Open one rarity's figures. With a chance in them "Roll once" throws it anew, with the dice typed where they are.
 * @param {Sheet} sheet
 * @param {Standing} at
 * @param {unknown} trader
 */
async function openFigures(sheet, at, trader) {
  const { actor: place } = sheet;
  const { rarity } = at;
  const party = trader ? /** @type {{id: string, name: string}} */ (partyOf(trader)) : null;
  /** @type {(said: Said) => Promise<void>} */
  const keep = async ({ typed, sold }) => {
    await report(/** @type {never} */ (sheet), performMagicSales(place, "figures", { rarity, typed, partyId: party?.id ?? "", sold }));
  };
  const throws = at.chance > 0;
  const fields = [
    { name: "typed", value: at.typed ?? "", hint: loc("fieldHint.typed", { limit: throws && at.roll === null ? withChance(at.worked, at.chance) : at.worked }) },
    ...(party ? [{ name: "sold", value: at.own, hint: loc("fieldHint.sold", { name: party.name === "" ? loc("everyone") : party.name }) }] : []),
    ...(throws ? [{ name: "rolled", value: "", max: 100, hint: loc("fieldHint.rolled", { chance: `${percentOf(at.chance)}%` }), ...(Number.isInteger(at.chance) ? {} : { step: 0.01 }) }] : []),
  ];
  const said = await /** @type {(opts: Parameters<typeof askBoard<Said>>[0]) => Promise<Said | null>} */ (askBoard)({
    title: loc("boardTitle", { rarity: rarityName(rarity) }),
    content: `<p class="hint">${esc(loc(throws ? "boardHintRoll" : "boardHint"))}</p>${fields.map(fieldHtml).join("")}`,
    read: (valueOf) => ({ typed: numOrNull(valueOf("typed")), sold: party ? numOrNull(valueOf("sold")) : null, rolled: throws ? numOrNull(valueOf("rolled")) : null }),
    ...(throws ? { save: keep } : { once: { icon: "fa-solid fa-floppy-disk", label: game.i18n.localize("ACKS-LIB.throwDialog.save") }, cancel: true }),
  });
  if (!said) return;
  await (throws ? report(/** @type {never} */ (sheet), performMagicSales(place, "roll", { rarity, rolled: said.rolled, again: true })) : keep(said));
}

/** The presses on the page: a rarity's figures, and the share of the market that is counted. */
export const MAGIC_SALES_ACTIONS = {
  magicSalesLimit: rollAction(/** @type {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */ (async function magicSalesLimit(event, target) {
    const trader = traderOf(target);
    const at = salesStandings(this.actor, trader)?.find(({ rarity }) => rarity === target.dataset["rarity"]);
    if (!at) return;
    const throwsNow = at.chance > 0 && at.typed === null && !asksBoard(event);
    await (throwsNow ? report(/** @type {never} */ (this), performMagicSales(this.actor, "roll", { rarity: at.rarity })) : openFigures(this, at, trader));
  })),
  magicSalesShare: /** @type {(this: Sheet) => Promise<void>} */ (async function magicSalesShare() {
    const { salesDivisor, magicStock } = this.actor.system.market.goods;
    const said = await askFigures({
      title: loc("shareTitle"), hint: loc("shareHint", { n: magicStock.divisor ?? 1 }), label: game.i18n.localize("ACKS-LIB.throwDialog.save"), icon: "fas fa-floppy-disk",
      fields: [{ name: "divisor", label: game.i18n.localize(`${LANG}.magicStock.divisor`), type: "number", min: 1, value: salesDivisor ?? "" }],
    });
    if (!said) return;
    const typed = typedOver(said["divisor"]);
    await this.actor.update({ "system.market.goods.salesDivisor": typed === null ? null : Math.max(1, Math.floor(typed)) });
  }),
};
