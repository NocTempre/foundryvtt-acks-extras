// @ts-check
/**
 * The Judge's board for one card of goods: what they are, how many, what
 * they are worth and weigh together, and the trade good they are sold as.
 */
import { askBoard } from "../lib/throw-dialog.mjs";
import { numOrNull, escape, makeLoc } from "../lib/util.mjs";
import { LANG } from "./constants.mjs";
import { goodsFigure, goodsTruth, STONE6 } from "./goods-logic.mjs";
import { tradeGoods } from "./trade-goods.mjs";

/** @typedef {import("./goods-logic.mjs").GoodsTruth} GoodsTruth */

const loc = makeLoc(LANG);

/** @type {(label: string, control: string) => string} */
const row = (label, control) => `<div class="form-group"><label>${escape(label)}</label><div class="form-fields">${control}</div></div>`;

/**
 * Ask for a card's goods.
 * @param {GoodsTruth} truth
 * @returns {Promise<GoodsTruth | null>} null when the board was closed
 */
export async function askGoods({ label, valueGp, goods }) {
  const rows = (await tradeGoods()?.goods()) ?? [];
  const opened = { count: String(goods.count), worth: valueGp === null ? "" : String(goodsFigure(valueGp)), weight: String(goodsFigure((goods.count * goods.each6) / STONE6)) };
  const known = rows.some(({ key }) => key === goods.category);
  // A good the world no longer lists stays the card's until another is picked.
  const offered = goods.category && !known ? [...rows, { key: goods.category, label: goods.category, uuid: null }] : rows;
  const options = offered.map(({ key, label: good, uuid }) => `<option value="${escape(key)}"${uuid ? ` data-uuid="${escape(uuid)}"` : ""}${key === goods.category ? " selected" : ""}>${escape(good)}</option>`);
  const number = (/** @type {string} */ name, /** @type {string} */ value, limits = 'min="0" step="any"') => `<input type="number" name="${name}" ${limits} value="${value}">`;
  return askBoard({
    title: loc("goods.edit", { name: label }),
    content: `<p class="hint">${escape(loc("goods.hint"))}</p>${[
      row(loc("goods.name"), `<input type="text" name="name" value="${escape(goods.name)}">`),
      row(loc("goods.count"), number("count", opened.count, 'min="1" step="1"')),
      row(loc("goods.worth"), number("worth", opened.worth)),
      row(loc("goods.weight"), number("weight", opened.weight)),
      row(loc("goods.trade"), `<select name="category" data-socket-pick><option value="">${escape(loc(offered.length > 0 ? "goods.pick" : "goods.none"))}</option>${options.join("")}</select>`),
    ].join("")}`,
    once: { icon: "fa-solid fa-check", label: loc("goods.keep") },
    cancel: true,
    read: (valueOf) => {
      const said = (/** @type {string} */ name) => valueOf(name) ?? "";
      const count = Math.max(1, Math.floor(numOrNull(said("count")) ?? goods.count));
      const worth = numOrNull(said("worth"));
      const weight = numOrNull(said("weight"));
      // A figure left as it stood keeps what the field rounds off.
      const lot6 = weight === null || said("weight") === opened.weight ? goods.count * goods.each6 : Math.max(0, weight) * STONE6;
      return goodsTruth({
        name: said("name").trim() || goods.name,
        count,
        each6: lot6 / count,
        category: said("category"),
        valueGp: worth === null ? null : Math.max(0, worth),
      }, (n) => n.toLocaleString(game.i18n.lang));
    },
  });
}
