// @ts-check
/**
 * Tells the Judge what giving a kit did.
 */
import { countKey, makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const say = makeLoc("ACKS-MONSTERS");

/**
 * The words a batch of results is told in, as the Kits window and a drop on the sheet both say them:
 * a warning for each stack that was off-suit or could not take the kit (the held ones are named),
 * and the returned line for how many took it.
 * A batch that reached nested groups adds one clause for the stacks it held and one for the
 * nested groups the seat does not own, which are counted and not warned of one by one.
 * @param {{label: string, result?: object, state?: string, nested?: boolean, skippedGroup?: boolean}[]} results `giveKit`'s, `drawKits`' or `takeKitOff`'s answer
 * @param {Item|null} [bundle] the kit given by hand, none for a draw
 * @returns {string}
 */
export function tellResults(results, bundle = null) {
  let given = 0;
  for (const { label, result, state, skippedGroup } of results) {
    if (state === "hand" || state === "none" || skippedGroup) continue;
    if (/** @type {*} */ (result)?.ok) {
      given++;
      if (/** @type {*} */ (result).off) notifyGuidance("warn", say("kits.result.off", { label, kit: /** @type {*} */ (result).name }));
      if (/** @type {*} */ (result).missing?.length) notifyGuidance("warn", say("kits.result.missing", { kit: /** @type {*} */ (result).name ?? bundle?.name ?? "", words: /** @type {*} */ (result).missing.join(", ") }));
    } else if (result) notifyGuidance("warn", say(`kits.refused.${/** @type {*} */ (result).reason}`, { label }));
  }
  const rest = results.filter((r) => !r.skippedGroup).length - given;
  const tail = nestedClauses(results);
  if (!given) return `${say("kits.result.nothing")}${tail}`;
  if (bundle) return `${given === 1 ? say("kits.result.given", { kit: bundle.name, label: results.find((r) => /** @type {*} */ (r.result)?.ok)?.label ?? "" }) : say("kits.result.givenMany", { kit: bundle.name, n: given })}${tail}`;
  return `${say(countKey("kits.result.drawn", given), { n: given })} ${say(countKey("kits.result.left", rest), { rest })}${tail}`;
}

/**
 * What a batch that spanned nested groups adds to its one line: how many stacks were held (bodies on
 * the map, no creature, or a creature this seat may not change) and how many nested groups this seat does not own. Empty for a batch
 * inside one group, and for a clause that counts none.
 * @param {{result?: object, nested?: boolean, skippedGroup?: boolean}[]} results
 * @returns {string}
 */
export function nestedClauses(results) {
  if (results.every((r) => !r.nested)) return "";
  const held = results.filter((r) => !r.skippedGroup && !(/** @type {*} */ (r.result)?.ok) && ["out", "label", "base"].includes(/** @type {*} */ (r.result)?.reason)).length;
  const skipped = results.filter((r) => r.skippedGroup).length;
  return [held ? say(countKey("kits.result.held", held), { n: held }) : "", skipped ? say(countKey("kits.result.skipped", skipped), { n: skipped }) : ""].filter(Boolean).map((c) => ` ${c}`).join("");
}
