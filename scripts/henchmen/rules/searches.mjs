// @ts-check
/**
 * The searches on a market's boards, as plain data: what makes two boards'
 * searches the same one, who pays for it, and who takes over when the payer
 * stops. A search costs one fee a week and one throw a month however many
 * boards make it (RR 162, JJ 118). Pure module.
 */

/** @typedef {{kind: string, general?: boolean, level?: number | null, classKey?: string, proficiencyName?: string, proficiencyRanks?: number | null, troopType?: string, specialistType?: string, localId?: string}} Spec */
/** @typedef {{id: string, status: string, employerUuid: string, boardId?: string, spec: Spec, createdTime: number, since?: number | null, monthStartTime: number, commissioned?: boolean, advertVeteran?: boolean, ending?: boolean, totalAvailable?: number, rollDetail?: string, feesPaid: {time: number, gp: number}[]}} Search */

/** A name as two boards' searches compare it. */
const folded = (/** @type {string | undefined} */ text) => (text ?? "").trim().toLowerCase();

/**
 * What a search looks for, the same text for every board that looks for it.
 * @param {Spec} spec
 * @returns {string}
 */
export function searchKey(spec) {
  const at = spec.level === null || spec.level === undefined ? "*" : String(spec.level);
  if (spec.localId) return `local:${spec.localId}`;
  switch (spec.kind) {
    case "henchman": return spec.general ? "henchman:*" : `henchman:${at}`;
    case "mercenary": return `mercenary:${spec.troopType}`;
    case "specialist": return `specialist:${spec.specialistType}`;
    case "henchmanByClass": return `class:${folded(spec.classKey)}:${at}`;
    case "henchmanByProficiency": return `proficiency:${folded(spec.proficiencyName)}:${spec.proficiencyRanks ?? 1}:${at}`;
    default: return `classProficiency:${folded(spec.classKey)}:${folded(spec.proficiencyName)}:${spec.proficiencyRanks ?? 1}`;
  }
}

const GENERIC = new Set(["henchman", "mercenary", "specialist"]);
/**
 * Whether two searches are one: for the same, and thrown alike. One that waits a month is thrown at better odds than
 * one that finds people now (JJ 119), so neither stands in for the other.
 * @param {Pick<Search, "spec" | "commissioned">} a
 * @param {Pick<Search, "spec" | "commissioned">} b
 */
export const sameSearch = (a, b) => searchKey(a.spec) === searchKey(b.spec) && (GENERIC.has(a.spec.kind) || Boolean(a.commissioned) === Boolean(b.commissioned));

/** Whether a search still stands on its board: paid for, or waiting on another's. */
export const isLive = (/** @type {{status: string}} */ { status }) => status === "active" || status === "waiting";

/** When a search began, whoever paid for its first weeks. */
export const beganAt = (/** @type {{since?: number | null, createdTime: number}} */ { since, createdTime }) => since ?? createdTime;

/** Whether a search that waits a month has had no throw yet. */
export const awaitsThrow = (/** @type {Search} */ search) => Boolean(search.commissioned) && search.monthStartTime === beganAt(search);

/**
 * When the weeks paid for are over.
 * @param {Search} search
 * @param {number} week seconds in a week
 */
export const paidUntil = ({ createdTime, feesPaid }, week) => createdTime + Math.max(1, feesPaid.length) * week;

/**
 * The search of this key that pays, the one that began first; null where nobody does. A Judge's search with
 * nobody to charge pays for no other board's.
 * @param {Search[]} searches
 * @param {Pick<Search, "spec" | "commissioned">} wanted
 * @returns {Search | null}
 */
export const payerOf = (searches, wanted) => searches
  .filter((one) => one.status === "active" && Boolean(one.employerUuid) && sameSearch(one, wanted))
  .sort((a, b) => a.createdTime - b.createdTime)[0] ?? null;

/**
 * The board that has waited longest takes over a search whose payer has stopped: it pays from `at`, and the month's
 * throw, the wait of a search that waits a month and what a month's advert is worth go on as they were.
 * @param {Search[]} searches changed in place
 * @param {Search} stopped
 * @param {number} at
 * @returns {Search | null} the search that took over
 */
export function takeOver(searches, stopped, at) {
  if (payerOf(searches, stopped)) return null;
  const [next] = searches.filter((one) => one.status === "waiting" && sameSearch(one, stopped)).sort((a, b) => a.createdTime - b.createdTime);
  if (!next) return null;
  const { monthStartTime, commissioned = false, advertVeteran = false, totalAvailable = 0, rollDetail = "" } = stopped;
  const since = beganAt(stopped);
  return Object.assign(next, { status: "active", since, createdTime: at, feesPaid: [], ending: false, monthStartTime, commissioned, advertVeteran, totalAvailable, rollDetail });
}

/**
 * The board a search stands on. One made before boards goes to the player whose character pays for it, else to
 * the payer's own.
 * @param {{boardId?: string, employerUuid: string}} search
 * @param {(uuid: string) => string} playerOf the user who plays or owns an actor, "" for none
 */
export function boardOf({ boardId = "", employerUuid }, playerOf) {
  if (boardId) return boardId;
  const player = employerUuid ? playerOf(employerUuid) : "";
  return player ? userBoard(player) : `hirer.${employerUuid}`;
}

const USER_BOARD = "user.";
/** The board of one player, here as at every place. */
export const userBoard = (/** @type {string} */ userId) => `${USER_BOARD}${userId}`;
/** The player a board is for, "" for one the Judge opened. */
export const boardUser = (/** @type {string} */ boardId) => (boardId.startsWith(USER_BOARD) ? boardId.slice(USER_BOARD.length) : "");

/**
 * How many people of one search a market holds: all of them, and those one board can still hire.
 * @param {{segment: string, foundBy?: string, privateToUuid?: string, networkFor?: string, status: string, quantity?: number}[]} candidates
 * @param {string} key
 * @param {(uuid: string) => boolean} own whether an employer is this board's
 * @param {boolean} [thrown] whether the board's own search has had its throw, and so shares whom it found
 * @returns {{town: number, party: number}}
 */
export function countHere(candidates, key, own, thrown = true) {
  const here = candidates.filter((c) => c.status === "available" && (c.foundBy === key || c.segment === key || (key === "henchman:*" && c.segment.startsWith("henchman:"))));
  const heads = (/** @type {typeof here} */ rows) => rows.reduce((sum, c) => sum + (c.quantity ?? 1), 0);
  const reached = here.filter((c) => (!c.networkFor || own(c.networkFor)) && (!c.privateToUuid || own(c.privateToUuid) || (thrown && c.foundBy === key)));
  return { town: heads(here.filter((c) => !c.networkFor)), party: heads(reached) };
}
