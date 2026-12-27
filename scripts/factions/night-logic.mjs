// @ts-check
/**
 * One night of carousing, which turns each side's deeds over once however many
 * carouse: what the hidden standing moved by since the night's first roll, so
 * that everybody of the night rolls on the same figure. Foundry-free.
 */
import { matchesSubject } from "../lib/subject-logic.mjs";

/** @typedef {import("./ledger.mjs").Subject} Subject */
/** @typedef {{subject: Subject, at: number, moved: number, who: string[]}} Night one subject's night: when it began, what its hidden standing moved by since, and who has rolled */

/** @type {(subject: Subject) => string} */
export const subjectKey = ({ scope, uuid }) => `${scope} ${uuid}`;

/**
 * The nights still going on for a side. A dawn ends one, and so does somebody rolling a second time, which a clock nobody moves cannot tell.
 * @param {Night[]} nights
 * @param {{subjects: object, who: string, now: number, dawnAfter: (at: number) => number}} asked `who` is the carouser, by the menu they take from
 * @returns {Night[]}
 */
export function nightsOf(nights, { subjects, who, now, dawnAfter }) {
  const open = nights.filter(({ subject, at }) => matchesSubject(subject, subjects) && at <= now && now < dawnAfter(at));
  return open.some((night) => night.who.includes(who)) ? [] : open;
}

/** @type {(nights: Night[]) => number} What a side's hidden standing moved by since the night's first roll. */
export const movedOf = (nights) => nights.reduce((sum, { moved }) => sum + moved, 0);
