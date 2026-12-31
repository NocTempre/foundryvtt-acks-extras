// @ts-check
/**
 * The smuggling hijink thrown by one person with no syndicate behind them (RR 362, 365), for a market's gate.
 * The provider of the `smuggling-throw` contract (docs/lib/API.md).
 */
import { crewOf, hijinksSet, partsText, rollCharge, tablesNow, throwSkill } from "./hijinks.mjs";
import { crewParts, earningLevel, isCaught, totalOf } from "./hijinks-logic.mjs";
import { hitDiceOrLevel } from "../lib/actor-read.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";

/** @typedef {{left: number, extra: number, particular: boolean, hot?: boolean}} Ways the days of planning left undone, the shares over the smuggler's limit, whether one kind of good was chosen, and whether the smuggler never lay low */

const KIND = "smuggling";

const kindNow = () => /** @type {import("./hijinks-logic.mjs").Kind} */ (tablesNow().kinds.find((row) => row.id === KIND));

/**
 * The smuggler as a crew of one, with every part of their throw.
 * @param {Actor.Stored} actor
 * @param {Ways} ways
 */
function throwerOf(actor, { left, extra, particular }) {
  const hijink = /** @type {import("./hijinks-logic.mjs").Hijink} */ (/** @type {unknown} */ ({
    kind: KIND, crew: [{ uuid: actor.uuid, name: actor.name, level: hitDiceOrLevel(actor), target: null }], victimLevel: null, particular, extra, modifier: 0,
  }));
  const [own] = crewOf(kindNow(), hijink);
  if (!own) throw new Error(`no smuggler: ${actor.uuid}`);
  return { ...own, parts: [...own.parts, ...crewParts(kindNow(), hijink, { left, slots: null, figures: tablesNow().figures })] };
}

/** @param {{source: string, parts: import("./hijinks-logic.mjs").Part[]}} thrower */
const detailOf = ({ source, parts }) => [source, partsText(parts)].filter(Boolean).join(". ");

/**
 * What the throw is made from.
 * @param {Actor.Stored} actor
 * @param {Ways} ways
 * @returns {import("../lib/throw-dialog.mjs").ThrowRow}
 */
function rowOf(actor, ways) {
  const thrower = throwerOf(actor, ways);
  return { key: actor.uuid, name: thrower.name, source: detailOf(thrower), modifier: totalOf(thrower.parts), target: thrower.target, blank: true, holder: actor, id: `hijink-${KIND}` };
}

/**
 * How many shares goods of a worth are over what the smuggler's level moves; null where the page of it is not imported.
 * @param {Actor.Stored} actor
 * @param {number} worthGp
 * @returns {number | null}
 */
function sharesOver(actor, worthGp) {
  const { payGp } = kindNow();
  return payGp ? Math.max(0, Math.ceil(worthGp / payGp) - earningLevel(hitDiceOrLevel(actor), null)) : null;
}

/**
 * Throw for the goods.
 * @param {Actor.Stored} actor
 * @param {Ways} ways
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit | null} edit
 */
async function throwFor(actor, ways, edit) {
  /** @type {Roll.Evaluated<Roll<Record<string, unknown>>>[]} */
  const rolls = [];
  const thrower = throwerOf(actor, ways);
  const { roll, natural, total, target, changed, success } = await throwSkill(KIND, thrower, edit, rolls);
  const caught = isCaught({ natural, total, target, success }, ways.hot === true, tablesNow().figures);
  const charge = caught ? (await rollCharge(kindNow(), rolls))?.name ?? "" : "";
  return { name: thrower.name, detail: detailOf(thrower), trace: traceLine(roll), total, target, changed, success, caught, charge, rolls };
}

/** The contract's implementation. */
export const smugglingThrow = { ready: () => hijinksSet.load(), rowOf, sharesOver, throwFor };
