// @ts-check
/** What the answers to an offer of service come to on a market's rows, worked out and never written here. */
import { HOOKS } from "../constants.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { escape as esc } from "../../lib/util.mjs";
import { splitBulkRow, takeFromRow, tallyOutcomes } from "../rules/bulk-offer.mjs";
import { optResultText } from "../rules/tables.mjs";
import { now } from "../time.mjs";

/**
 * @typedef {import("./market-lists.mjs").Row} Row
 * @typedef {{uuid: string | null, name: string}} Offerer the employer who made the offer
 * @typedef {{lines: object[], tally: Record<string, number>}} Spoken the slander lines the answers add, and how many gave each answer
 * @typedef {{id: string, elan: boolean, quantity: number}} Won a row to hire
 */

const newId = () => foundry.utils.randomID();
/** @type {(row: Row) => number} */
const headsOn = (row) => Math.max(1, Number(row["quantity"]) || 1);

/** @type {(employer: Offerer) => {scope: string, uuid: string | null}} The subject a refuse-and-slander names: the employer who made the offer. */
const slanderSubject = (employer) => ({ scope: "character", uuid: employer.uuid });

/**
 * One refuse-and-slander recorded against the employer who made the offer.
 * @param {Offerer} employer
 * @param {object} speaker the row of the NPC who refused
 */
export function slanderEntry(employer, speaker) {
  const { name: npcName = "", actorUuid: npcUuid = "" } = /** @type {{name?: string, actorUuid?: string}} */ (speaker);
  return { id: newId(), subject: slanderSubject(employer), npcName, npcUuid, time: now(), note: game.i18n.localize("ACKS-HENCHMEN.recruit.slanderNote") };
}

/**
 * The market's rows and slander as heads' answers leave them: each row on offer splits by its own
 * (`splitBulkRow`), and each head that refused and slandered speaks against the employer as one NPC does.
 * @param {Row[]} rows the market's rows, plain
 * @param {Offerer} employer
 * @param {Map<string, (string | null)[]>} answers the outcomes given, by row
 * @param {string | undefined} key the press's own, kept on the rows that answered
 * @returns {Spoken & {rows: Row[], hires: Won[]}}
 */
export function answerRows(rows, employer, answers, key = "") {
  /** @type {object[]} */
  const lines = [];
  /** @type {Won[]} */
  const hires = [];
  const left = rows.flatMap((row) => {
    const given = (answers.get(row.id) ?? []).slice(0, headsOn(row));
    if (!given.length || !["available", "slandered"].includes(String(row.status))) return [row];
    const split = splitBulkRow({ ...row, lastResolutionId: key }, tallyOutcomes(given), { employerUuid: employer.uuid ?? "", time: now(), newId });
    for (let n = 0; n < split.slandered; n++) lines.push(slanderEntry(employer, row));
    hires.push(...split.hires);
    return /** @type {Row[]} */ (split.rows);
  });
  return { rows: left, lines, tally: tallyOutcomes([...answers.values()].flat()), hires };
}

/**
 * Take the hired heads of a press off their rows.
 * @param {Row[]} rows
 * @param {{id: string, count: number}[]} takes
 * @param {string} status what marks the heads taken
 * @returns {{rows: Row[], taken: (string | null)[]}} `taken` the row each take now stands on
 */
export function takeHeads(rows, takes, status) {
  let left = rows;
  const taken = takes.map(({ id, count }) => {
    const row = left.find((one) => one.id === id);
    if (!row) return null;
    const { rows: parts, takenId } = takeFromRow(row, count, newId, status);
    left = left.flatMap((one) => (one === row ? /** @type {Row[]} */ (parts) : [one]));
    return takenId;
  });
  return { rows: left, taken };
}

/**
 * What follows answers once they are written: the slander's hook, and where one
 * said Try again a chat line, with the words the book prints for that result under
 * it where the Judge imported them (the name and page alone where not).
 * @param {unknown} location
 * @param {Offerer} employer
 * @param {Spoken} spoken
 */
export function afterAnswers(location, employer, { lines, tally }) {
  if (tally["tryAgain"]) {
    const line = game.i18n.format("ACKS-HENCHMEN.recruit.tryAgainChat", { employer: employer.name });
    const words = /** @type {string | null} */ (optResultText("reactionToHiring", "tryAgain"));
    void ChatMessage.create({
      content: noticeCard("tryAgain", `<p>${line}</p>${words ? `<p>${esc(words)}</p>` : ""}`),
      speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (employer) }),
    });
  }
  if (lines.length) Hooks.callAll(/** @type {"acksExtras.slanderChanged"} */ (HOOKS.SLANDER_CHANGED), { location, subject: slanderSubject(employer) });
}
