// @ts-check
/** What an assessment that asks for expertise reads off the assessor's trades (RR p. 373), and what it leaves to the Judge. */
import { LANG } from "../constants.mjs";
import { rankOf } from "../../lib/capabilities.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { namesGood, tradeNamed } from "../rules/reports.mjs";

const EXPERT_PREFIX = `${LANG}.ventures.assessed`;
const loc = makeLoc(EXPERT_PREFIX);

/** @typedef {{key: string, label: string}} Named */
/** @typedef {import("../../lib/capabilities.mjs").AbilityItem & {name: string, type: string}} Ability */
/** @typedef {{name: string, items: Iterable<Ability>}} Assessor */

/**
 * The goods the assessor's abilities at the ranks name, and the card's line on the trades and the report the Judge adds other goods on.
 * @param {Assessor} actor
 * @param {Named[]} catalog the goods they may trade
 * @param {number} ranks
 * @returns {{found: Named[], line: (report: string) => string}}
 */
export function expertiseOf(actor, catalog, ranks) {
  const names = [...actor.items].filter((item) => item.type === ITEM_TYPE.ability && rankOf(/** @type {never} */ (actor), item) >= ranks).map(({ name }) => name);
  const found = catalog.filter(({ label }) => names.some((name) => namesGood(name, label)));
  const trades = names.map(tradeNamed).filter(Boolean).join(", ");
  const told = found.length ? "expertMore" : "expertNone";
  const { escapeHTML } = foundry.utils;
  return { found, line: (report) => loc(trades ? told : "expertNoTrade", { name: escapeHTML(actor.name), trades: escapeHTML(trades), report }) };
}
