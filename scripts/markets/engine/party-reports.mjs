// @ts-check
/**
 * The market reports a trader may read: their own and every other their party holds, and what those say of a good
 * in the markets they are not in.
 */
import { beliefsFor, groupByMarket, heldByParty } from "../rules/reports.mjs";
import { partyMembers, partyOf } from "./parties.mjs";
import { allReports, objectsOf, plainReport } from "./trade-objects.mjs";

/** @typedef {{partyId: string, memberUuids: string[]}} Who */
/** @typedef {ReturnType<typeof plainReport>} Report */
/** @typedef {{market: string, dm: number, time: number, uuid: string}} Wanted the market that wants a good, and the report that says so */

/**
 * @param {Actor.Stored} actor
 * @returns {{who: Who, items: Item[]}}
 */
export function reportsOf(actor) {
  const partyId = String(partyOf(actor).id);
  const who = { partyId, memberUuids: [...partyMembers(partyId).map((a) => String(a.uuid)), actor.uuid] };
  const own = /** @type {Item[]} */ (objectsOf(actor.uuid));
  const mine = new Map(own.map((item) => [item.uuid, item]));
  for (const item of /** @type {Item[]} */ (allReports())) if (!mine.has(item.uuid) && heldByParty(plainReport(item), who)) mine.set(item.uuid, item);
  return { who, items: [...mine.values()] };
}

/**
 * For each good, the other market a trader's reports say wants it most, where that beats what they know of this one.
 * @param {Actor.Stored} actor
 * @param {string} hereUuid
 * @param {Map<string, number> | null} [shown] this market's demand where the trader is shown it; null reads their reports
 * @returns {Map<string, Wanted>}
 */
export function wantedElsewhere(actor, hereUuid, shown = null) {
  const { who, items } = reportsOf(actor);
  const reports = items.map((item) => plainReport(item));
  const here = shown ?? new Map(beliefsFor(reports, { ...who, marketUuid: hereUuid }).map(({ category, dm }) => [category, dm]));
  /** @type {Map<string, Wanted>} */
  const best = new Map();
  for (const { marketUuid, marketName } of groupByMarket(reports)) {
    if (!marketUuid || marketUuid === hereUuid) continue;
    for (const { category, dm, time, reportId } of beliefsFor(reports, { ...who, marketUuid })) {
      if (dm <= Math.max(0, here.get(category) ?? 0, best.get(category)?.dm ?? 0)) continue;
      best.set(category, { market: marketName, dm, time, uuid: reports.find(({ id }) => id === reportId)?.uuid ?? "" });
    }
  }
  return best;
}
