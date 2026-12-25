// @ts-check
/**
 * What a month brings an investment (RR pp. 384-386): the roll, the row of the
 * imported table it comes to at the investment's risk, and what that row does,
 * its dice rolled, for the Judge to read over and write.
 */
import { LANG } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { optTable } from "../../lib/tables.mjs";
import { marketSets } from "../rules.mjs";

/**
 * @typedef {{name: string, returnPct?: number, worthDice?: string, worthEach?: number, factorPct?: number, months?: string, idle?: string, closed?: boolean} & Partial<Record<string, unknown>>} FortuneRow
 * @typedef {import("../rules/investments.mjs").Fortune} Fortune
 * @typedef {{rolled: string, fortune: Fortune}} Month
 */

const INVEST_PREFIX = `${LANG}.invest`;
const loc = makeLoc(INVEST_PREFIX);

/** The risks as the table's columns name them, the safest first. */
const RISKS = Object.freeze(["safe", "cautious", "balanced", "risky", "perilous"]);

/** @returns {Fortune} a month with nothing out of the ordinary */
export const plainMonth = () => ({ note: "", returnPct: 0, worthPct: 0, factorPct: 100, factorMonths: 0, idleMonths: 0, closed: false });

/**
 * The row a total comes to: the last whose lowest roll it reaches, and the lowest row for a total under them all.
 * @param {{kind: string, risk: number}} held
 * @param {number} total
 * @returns {FortuneRow | null}
 */
function rowAt({ kind, risk }, total) {
  const read = /** @type {{rows?: FortuneRow[]} | null} */ (optTable("fortunes", kind));
  const column = RISKS[risk - 1] ?? "";
  const rows = (read?.rows ?? []).filter((row) => typeof row[column] === "number").toSorted((a, b) => Number(a[column]) - Number(b[column]));
  return rows.findLast((row) => Number(row[column]) <= total) ?? rows[0] ?? null;
}

/** @type {(formula: string | undefined, blank: number) => Promise<number>} */
const thrown = async (formula, blank) => (formula ? (await new Roll(formula).evaluate()).total : blank);

/**
 * What a row does, its dice rolled. A share that lowers the rate counts on top of one still running.
 * @param {FortuneRow} row
 * @param {{factorPct: number, factorMonths: number}} held
 * @returns {Promise<Fortune>}
 */
async function fortuneOf({ name, returnPct = 0, worthDice, worthEach = 0, factorPct, months, idle, closed = false }, held) {
  const running = held.factorMonths > 0 && held.factorPct < 100 ? held.factorPct / 100 : 1;
  const share = factorPct === undefined ? {} : { factorPct: factorPct < 100 ? factorPct * running : factorPct, factorMonths: await thrown(months, 1) };
  return { ...plainMonth(), note: name, returnPct, worthPct: worthEach * (await thrown(worthDice, 1)), ...share, idleMonths: await thrown(idle, 0), closed };
}

/**
 * Roll a month's fortune and what it does; with the table not imported the Judge looks the roll up.
 * @type {(held: {kind: string, risk: number, factorPct: number, factorMonths: number}, modifier: number) => Promise<Month>}
 */
export const rollFortune = /** @type {never} */ (/** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["fortunes"]).command(
  /** @type {(held: {kind: string, risk: number, factorPct: number, factorMonths: number}, modifier: number) => Promise<Month>} */
  (async (held, modifier) => {
    const roll = await new Roll(modifier ? `1d100 + ${modifier}` : "1d100").evaluate();
    const row = rowAt(held, roll.total);
    return { rolled: loc("rolled", { roll: `${roll.formula} = ${roll.total}` }), fortune: row ? await fortuneOf(row, held) : plainMonth() };
  }),
));
