// @ts-check
/**
 * Rumormongering (RR p. 41): a day a venturer spends among old contacts in a
 * settlement they have dealt in before, once in a market month. The day waits
 * in the trader's one queue; what the rumors are is the Judge's to tell.
 */
import { LANG } from "../constants.mjs";
import { now } from "../../henchmen/time.mjs";
import { abilitiesNamed } from "../../lib/capabilities.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { asMarket, err } from "./caster-market.mjs";
import { marketKnownTo } from "./known-market.mjs";
import { rumorDice } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";
import { marketMonthStart } from "./trade.mjs";
import { marketLedger } from "../../location/data/market-log.mjs";

/** @typedef {import("./caster-market.mjs").Person} Person */

const RUMOR_PREFIX = `${LANG}.rumors`;
const loc = makeLoc(RUMOR_PREFIX);

/** The cookbook id of the class power. */
const RUMOR_POWER = "Rumormongering";

/**
 * Whether the character has the power.
 * @param {unknown} actor
 * @returns {boolean}
 */
export const mayRumor = (actor) => abilitiesNamed(/** @type {Actor.Implementation} */ (actor), RUMOR_POWER).length > 0;

/**
 * Why a day of rumors may not be posted, or null; the Judge is held to none of it.
 * @param {unknown} place
 * @param {Person} actor
 * @param {boolean} judge
 * @returns {import("./caster-market.mjs").Answer | null}
 */
export function rumorDayRefusal(place, actor, judge) {
  if (judge) return null;
  if (!mayRumor(actor)) return err("noRumorPower", { name: actor.name });
  if (!marketKnownTo(/** @type {never} */ (place), /** @type {never} */ (actor))) return err("rumorsUnknown", { name: actor.name });
  const since = marketMonthStart(now());
  const heard = marketLedger(asMarket(place)).some(({ type, actorUuid, time }) => type === "rumors" && actorUuid === actor.uuid && time >= since);
  return heard ? err("rumorsHeard", { name: actor.name }) : null;
}

/**
 * End a day of rumors.
 * @param {unknown} place
 * @param {Person} actor
 * @param {number} t
 * @returns {Promise<import("./caster-market.mjs").LogRow | null>} the ledger's row, or null where the page is not imported
 */
export async function resolveRumorDay(place, actor, t) {
  const formula = rumorDice();
  if (!formula) return null;
  const { total } = await new Roll(formula).evaluate();
  await postCard(asMarket(place), actor, `<strong>${loc("heard", { name: foundry.utils.escapeHTML(actor.name), n: total })}</strong><br>${loc("how", { roll: `${formula} = ${total}` })}`);
  return { time: t, type: "rumors", note: `${actor.name}: ${total} rumors`, actorUuid: actor.uuid, gp: 0 };
}
