/**
 * The hoard generator's Foundry side: deal a treasure letter from the imported
 * `treasure` registry document as the pot's truths. The tables, their cites
 * and the mapping between them and the engine are `hoard-map.mjs`; the dice
 * and the procedure are `hoard-logic.mjs`. This file reads the registry, rolls
 * on core's dice, and names the world's coin for each denomination dealt.
 *
 * With nothing imported it deals nothing and says so: no figure stands in for
 * a table (`ip-doctrine.md`). It wires to no control: the pot window's deal
 * (`deal.mjs`) and the scene search's haul (`scene-search/haul.mjs`) call it.
 */

import { citeOf, getDoc, hasDoc } from "../lib/tables.mjs";
import { coinTemplate } from "../lib/money.mjs";
import { weight6Of } from "../lib/item-model.mjs";
import { TREASURE_DOC_ID } from "../lib/rules/table-ids.mjs";
import { rollerFrom, dealHoard as dealEngine } from "./hoard-logic.mjs";
import { STYLE_TABLE, mapHoardArgs, truthsFromCards, typeKeysOf } from "./hoard-map.mjs";
import { COIN_NAME_KEY } from "./constants.mjs";
import { withTradeGoods } from "./trade-goods.mjs";
import { TABLES_UNLOADED, refuseNull, treasureSets } from "./rules.mjs";

/**
 * The world's coin for each denomination a deal produced, as the pure mapping
 * wants it: `{name, cv, weight6(count)}` read from the world's own coin item
 * of that name, or absent where the world has none.
 * @param {Set<string>} keys
 * @returns {Promise<Record<string, import("./hoard-map.mjs").Coin>>}
 */
async function worldCoins(keys) {
  /** @type {Record<string, import("./hoard-map.mjs").Coin>} */
  const coins = {};
  for (const key of keys) {
    const name = COIN_NAME_KEY[key] && game.i18n.localize(COIN_NAME_KEY[key]);
    const data = name ? await coinTemplate({ name }) : null;
    const cv = Number(data?.system?.coppervalue);
    if (!data || !(cv > 0)) continue;
    coins[key] = { name: data.name, cv, weight6: (count) => weight6Of({ ...data, system: { ...data.system, quantity: count } }) };
  }
  return coins;
}

/**
 * An amount of gold as the pot's truths, in the world's own gold coin; none where the world has no such coin.
 * @param {number} count
 * @returns {Promise<object[]>}
 */
export async function goldTruths(count) {
  if (count <= 0) return [];
  const { gp = null } = await worldCoins(new Set(["gp"]));
  return truthsFromCards([{ pool: "coins", coin: { key: "gp", count }, label: "", cite: null }], { coinOf: () => gp, format: (n) => n.toLocaleString(game.i18n.lang) }).truths;
}

/**
 * The page the imported table of one style was read from, or null while that table is not imported.
 * @param {"classic"|"heroic"|"gritty"} style
 * @returns {string|null}
 */
export const styleCite = (style) => citeOf(TREASURE_DOC_ID, STYLE_TABLE[style]);

/**
 * The treasure types the world's imported table of one style holds, in the table's order; empty while that table is not imported.
 * @param {"classic"|"heroic"|"gritty"} style
 * @returns {string[]}
 */
export const hoardTypes = (style) => (hasDoc(TREASURE_DOC_ID) ? typeKeysOf(getDoc(TREASURE_DOC_ID).tables, style) : []);

/**
 * Deal one treasure type, in one style, from the imported tables.
 *
 * `toggles.noCoin`, `noValuables` and `noMagic` leave their columns of the type
 * out of the deal; `edits` changes figures of its clauses for this deal, and `changes` answers what they changed;
 * `toggles.forceCursed` is not read here (the pot applies it when it opens)
 * and is returned as it came. A magic truth is a placeholder carrying the
 * `tableRef` the magic-item roll resolves. `special` throws each lot of coin,
 * each gem and each piece of jewelry on its special list; it is off unless a
 * caller asks.
 *
 * @param {object} args
 * @param {string} args.letter the treasure type
 * @param {"classic"|"heroic"|"gritty"} [args.style]
 * @param {{noMagic?: boolean, noCoin?: boolean, noValuables?: boolean, forceCursed?: boolean}} [args.toggles]
 * @param {import("./deal-terms.mjs").DealEdit[]} [args.edits]
 * @param {boolean} [args.special]
 * @param {import("./hoard-logic.mjs").Roller} [args.roll] a roller; core's dice by default
 * @returns {Promise<{truths: import("./hoard-map.mjs").Truth[], errors: import("./hoard-logic.mjs").Problem[], cite: string|null, toggles: object, audit: import("./hoard-logic.mjs").AuditRow[], changes?: import("./deal-terms.mjs").Change[]}>}
 *   `errors` are typed `{code, ...}`; the rest of a hoard is dealt around one.
 *   The deal loads the `hoard` set at its entry and answers the error `tables-unloaded` where it did not load.
 */
export async function dealHoard({ letter, style = "classic", toggles = {}, edits = [], special = false, roll = rollerFrom(() => CONFIG.Dice.randomUniform()) } = {}) {
  const dealt = await dealLoaded({ letter, style, toggles, edits, special, roll });
  return dealt ?? idleDeal(toggles, { code: TABLES_UNLOADED, table: TREASURE_DOC_ID });
}

/** A deal that dealt nothing and says why, in the shape `dealHoard` answers. */
const idleDeal = (toggles, error) => ({ truths: [], errors: [error], cite: null, toggles, audit: [] });

/**
 * @typedef {{letter: string, style: "classic"|"heroic"|"gritty", toggles: Record<string, boolean | undefined>, edits: import("./deal-terms.mjs").DealEdit[],
 *   special: boolean, roll: import("./hoard-logic.mjs").Roller}} Asked
 */

/** One deal with the hoard tables in hand; `null` where they did not load, which `dealHoard` words as the deal's error. */
const dealLoaded = treasureSets.hoard.command(async (/** @type {Asked} */ { letter, style, toggles, edits, special, roll }) => {
  const idle = (error) => idleDeal(toggles, error);
  if (!hasDoc(TREASURE_DOC_ID)) return idle({ code: "not-imported", table: TREASURE_DOC_ID });
  const mapped = mapHoardArgs({ tables: getDoc(TREASURE_DOC_ID).tables, letter, style, toggles, edits, special, cite: (id) => citeOf(TREASURE_DOC_ID, id) });
  if (mapped.error) return idle(mapped.error);

  const dealt = dealEngine({ ...mapped.args, roll });
  const keys = new Set(dealt.cards.flatMap((c) => {
    if (c.pool === "coins") return [c.coin.key];
    return c.pool === "special" && c.coin ? [c.coin, "gp"] : [];
  }));
  const coins = await worldCoins(keys);
  const made = truthsFromCards(dealt.cards, { coinOf: (key) => coins[key] ?? null, format: (n) => n.toLocaleString(game.i18n.lang) });
  return { truths: await withTradeGoods(made.truths), errors: [...mapped.errors, ...dealt.errors, ...made.errors].map((e) => ({ style, ...e })), cite: mapped.cite, toggles, audit: dealt.audit, changes: mapped.changes };
}, { refuse: refuseNull });
