// @ts-check
/**
 * Trading ventures as records in the trade house: who owns one and who runs it,
 * its month worked from the markets' ledgers, and the month closed (RR pp. 423-424).
 * Every write is the Judge's.
 */
import { LANG, MODULE_ID, VENTURE_TYPE } from "../constants.mjs";
import { withXpBonus } from "../../classes/xp-bonus.mjs";
import { readBonuses } from "../../formation/xp-app.mjs";
import { awardXp, shareFor } from "../../formation/xp-shares.mjs";
import { keepsExperienceOnFlag } from "../../lib/experience.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { keyedLanes } from "../../lib/lanes.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { dateLabel, monthStart, nextMonthStart } from "../../lib/world-time.mjs";
import { marketLedger } from "../../location/data/market-log.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { historyRows } from "../rules/ledger.mjs";
import { monthLines, profitShares, shareExperience } from "../rules/venture-month.mjs";
import { profitSplit, xpThreshold } from "./printed-trade.mjs";
import { tradeHouse, tradeHouseSync } from "./trade-objects.mjs";

const VENTURE_PREFIX = `${LANG}.venture`;
const loc = makeLoc(VENTURE_PREFIX);
const lanes = keyedLanes();

/**
 * @typedef {{uuid: string, name: string, type: string, img?: string, isOwner?: boolean, statuses?: Set<string>, system?: {details?: {level?: number}}}} Person
 * @typedef {{uuid: string, ownsPct: number, runs: boolean}} Member
 * @typedef {{label: string, gp: number}} Typed
 * @typedef {Member & {name: string, note: string, shareGp: number, thresholdGp: number | null, xp: number, typed: boolean}} Shared
 * @typedef {{start: number, lines: Typed[], gains: Array<{uuid: string, xp: number}>, closed: boolean, earnedGp: number, account: import("../rules/venture-month.mjs").Line[], shares: Shared[]}} Month
 * @typedef {{id: string, uuid: string, name: string, type: string, isOwner: boolean, system: {members: Member[], months: Month[]}, update: (change: object) => Promise<unknown>, delete: () => Promise<unknown>, sheet: {render: (force: boolean) => unknown} | null}} Venture
 * @typedef {Member & {name: string, note: string, shareGp: number | undefined, thresholdGp: number | null, worked: number | null, typed: number | null}} Row
 * @typedef {{ok?: true, error?: string}} Answer
 */

/** @type {(uuid: string) => Person | null} */
const personOf = (uuid) => /** @type {Person | null} */ (/** @type {unknown} */ (actorOfUuid(uuid)));

/** @returns {Venture[]} every venture on record */
function ventureRecords() {
  /** @type {unknown} */
  const house = tradeHouseSync();
  return [.../** @type {{items: Iterable<Venture>} | null} */ (house)?.items ?? []].filter(({ type }) => type === VENTURE_TYPE);
}

/** @type {(actorUuid: string) => Venture | null} the venture a character is in; nobody is in two */
export const ventureRecordOf = (actorUuid) => ventureRecords().find(({ system }) => system.members.some(({ uuid }) => uuid === actorUuid)) ?? null;

/** @type {(time?: number) => number} */
export const ventureMonth = (time = game.time.worldTime) => monthStart(time) ?? 0;

/** @type {(venture: Venture, start: number) => Month} a month as it is kept, blank where nothing is */
const monthOf = ({ system }, start) => system.months.find((month) => month.start === start) ?? { start, lines: [], gains: [], closed: false, earnedGp: 0, account: [], shares: [] };

/** @type {() => Array<{marketUuid: string, marketName: string, rows: import("../../lib/ledger.mjs").LedgerRow[]}>} */
const ledgers = () => [...game.actors].filter((actor) => Boolean(/** @type {{market?: object | null}} */ (actor.system).market)).map((actor) => ({ marketUuid: actor.uuid, marketName: actor.name, rows: marketLedger(actor) }));

/**
 * What some traders did in one month, across the markets, newest first.
 * @param {string[]} actorUuids
 * @param {number} start
 * @returns {ReturnType<typeof historyRows>}
 */
export function monthRows(actorUuids, start) {
  const end = nextMonthStart(start) ?? Infinity;
  return historyRows(ledgers(), { actorUuids, limit: Infinity }).filter(({ time }) => time >= start && time < end);
}

/**
 * A venture's month as it stands: its account, what it earned, and each member's part of it. A closed month is what was kept.
 * @param {Venture} venture
 * @param {number} start
 * @returns {{month: Month, lines: import("../rules/venture-month.mjs").Line[], typed: Typed[], earnedGp: number, rows: Row[], split: ReturnType<typeof profitSplit>}}
 */
export function monthAccount(venture, start) {
  const month = monthOf(venture, start);
  const split = profitSplit();
  if (month.closed) {
    const rows = month.shares.map((share) => ({ ...share, worked: share.xp, typed: share.typed ? share.xp : null }));
    return { month, lines: month.account, typed: month.lines, earnedGp: month.earnedGp, rows, split };
  }
  const { members } = venture.system;
  const lines = monthLines(monthRows(members.map(({ uuid }) => uuid), start));
  const earnedGp = [...lines, ...month.lines].reduce((sum, { gp }) => sum + Math.round(gp * 100), 0) / 100;
  const people = members.map((member) => ({ ...member, person: personOf(member.uuid) }));
  const weighed = people.map(({ uuid, ownsPct, runs, person }) => {
    // The dead take no operator's share, whoever else survived the month.
    const { share } = runs && person && !person.statuses?.has("dead") ? shareFor(/** @type {never} */ (person)) : { share: 0 };
    return { uuid, ownsPct, weight: share ?? 0 };
  });
  const shares = profitShares(earnedGp, weighed, split);
  const rows = people.map(({ uuid, ownsPct, runs, person }, index) => {
    const shareGp = earnedGp > 0 ? shares.get(uuid) : 0;
    const thresholdGp = xpThreshold(Number(person?.system?.details?.level) || 0);
    return {
      uuid, ownsPct, runs, name: person?.name ?? loc("gone"), shareGp, thresholdGp,
      note: runs ? loc("shareOf", { n: weighed[index]?.weight ?? 0 }) : "",
      worked: shareExperience(shareGp, thresholdGp),
      typed: month.gains.find((gain) => gain.uuid === uuid)?.xp ?? null,
    };
  });
  return { month, lines, typed: month.lines, earnedGp, rows, split };
}

/**
 * Begin a venture: its first member owns all of it, and everyone named runs it.
 * @param {string} name
 * @param {string[]} actorUuids
 * @returns {Promise<Answer>}
 */
export async function beginVenture(name, actorUuids) {
  if (!game.user.isGM) return { error: "gmOnly" };
  const free = actorUuids.filter((uuid) => !ventureRecordOf(uuid));
  const house = /** @type {{createEmbeddedDocuments: (kind: string, data: object[]) => Promise<unknown>} | null} */ (/** @type {unknown} */ (await tradeHouse({ create: true })));
  if (!house) return { error: "noHouse" };
  const members = free.map((uuid, index) => ({ uuid, ownsPct: index === 0 ? 100 : 0, runs: true }));
  await house.createEmbeddedDocuments("Item", [{ name: name || loc("unnamed"), type: VENTURE_TYPE, img: "icons/svg/ship.svg", system: { members } }]);
  return { ok: true };
}

/**
 * Change who is in a venture.
 * @param {Venture} venture
 * @param {(members: Member[]) => Member[]} change
 */
export const changeMembers = (venture, change) => lanes(venture.uuid, () => venture.update({ "system.members": change(venture.system.members.map((member) => ({ ...member }))) }));

/**
 * Change an open month: what is typed into its account, or over a member's experience.
 * @param {Venture} venture
 * @param {number} start
 * @param {(month: Month) => Partial<Month>} change
 */
export const changeMonth = (venture, start, change) => lanes(venture.uuid, async () => {
  const month = monthOf(venture, start);
  if (month.closed) return;
  await venture.update({ "system.months": [...venture.system.months.filter((held) => held.start !== start), { ...month, ...change(month) }].sort((a, b) => a.start - b.start) });
});

/** @type {(row: Row & {xp: number, bonus: number}) => string} what moved a member's experience off what the share comes to */
function noteOf({ typed, bonus, xp }) {
  if (typed !== null) return loc("byHand");
  return bonus && xp ? loc("bonusNote", { n: bonus }) : "";
}

/**
 * The card of a closed month: what it earned, and what each member had of it.
 * @param {Venture} venture
 * @param {number} start
 * @param {number} earnedGp
 * @param {Array<Row & {xp: number, bonus: number}>} rows
 */
function monthCard({ name }, start, earnedGp, rows) {
  return renderRollCard({
    title: loc("cardTitle", { name }),
    subtitle: dateLabel(start),
    labels: { name: loc("who"), aside: loc("share"), total: loc("threshold"), target: loc("xp") },
    sections: [{
      rows: rows.map((row) => ({
        name: row.name, aside: row.shareGp === undefined ? "" : gpLabel(row.shareGp), total: row.thresholdGp === null ? "" : gpLabel(row.thresholdGp), targetText: String(row.xp),
        note: noteOf(row),
      })),
    }],
    lines: [loc("cardLine", { gp: gpLabel(earnedGp) }), citeOf("mercantile", "ventureProfitProse") ?? ""].filter(Boolean),
  });
}

/**
 * Close a month: each member is given the experience their part of it earns, or the figure typed, and the account is kept as it stood.
 * @param {Venture} venture
 * @param {number} start
 * @returns {Promise<Answer>}
 */
export const closeMonth = /** @type {(venture: Venture, start: number) => Promise<Answer>} */ (/** @type {unknown} */ (/** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["venture"]).command(async (/** @type {Venture} */ venture, /** @type {number} */ start) => {
  if (!game.user.isGM) return { error: "gmOnly" };
  return lanes(venture.uuid, async () => {
    const { month, lines, rows, earnedGp } = monthAccount(venture, start);
    if (month.closed) return { error: "duplicate" };
    const people = rows.map((row) => ({ ...row, actor: personOf(row.uuid) }));
    const bonuses = /** @type {Map<Person, {bonus: number, source: string | null}>} */ (await readBonuses(people.flatMap(({ actor }) => (actor ? [actor] : []))));
    const given = people.map((row) => {
      const { bonus = 0, source = null } = (row.actor && bonuses.get(row.actor)) ?? {};
      return { ...row, bonus, bonusSource: source, xp: row.typed ?? withXpBonus(row.worked ?? 0, bonus), onRecord: keepsExperienceOnFlag(/** @type {never} */ (row.actor)) };
    });
    const shares = given.map(({ uuid, name, note, ownsPct, runs, shareGp, thresholdGp, xp, typed }) => ({ uuid, name, note, ownsPct, runs, shareGp: shareGp ?? 0, thresholdGp, xp, typed: typed !== null }));
    const kept = { ...month, closed: true, earnedGp, account: lines, shares };
    // Closed before anything is given, so a second press can never give it twice.
    await venture.update({ "system.months": [...venture.system.months.filter((held) => held.start !== start), kept].sort((a, b) => a.start - b.start) });
    await awardXp(/** @type {never} */ ({ rows: given.filter(({ actor }) => actor) }));
    await postToJudges({ content: monthCard(venture, start, earnedGp, given) });
    return { ok: true };
  });
}, { refuse: refuseAnswer })));

/** The module id a control's failure is logged under. */
export const logFailure = (/** @type {unknown} */ error) => {
  console.error(`${MODULE_ID} | a venture's record could not be written`, error);
};
