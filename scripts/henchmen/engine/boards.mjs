// @ts-check
/* global game */
/**
 * The hiring boards of a market: one for each player, and those the Judge
 * opened. A lit button is one stored posting; a press here lights it, turns it
 * off at the end of its paid week, or stands it beside the board that already
 * pays for the same search. Each is an act of the market's table
 * (`lib/market-acts.mjs`), which checks whose board it is.
 */
import { actorAt, docOf, makeLoc } from "../../lib/util.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import * as adapter from "../acks-adapter.mjs";
import { henchmenSets } from "../rules.mjs";
import { shownSearchFee } from "../rules/availability.mjs";
import { refusalOf } from "../rules/board-reach.mjs";
import { boardOf, boardUser, isLive, payerOf, searchKey, userBoard } from "../rules/searches.mjs";
import { maxHenchmanLevel } from "../rules/wages.mjs";
import { livedAs } from "./living-expenses.mjs";
import { pressHiring } from "./hiring-press.mjs";
import { listOf, marketChanges, rowChanged } from "./market-lists.mjs";
import { effectiveMarketClass, makePosting } from "./recruitment.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.board";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("../rules/searches.mjs").Spec} Spec */
/** @typedef {import("../rules/searches.mjs").Search & {network: boolean, playersSeeDetails: boolean, presentedLevel: number | null, domainRuler?: boolean, fee?: string, number?: string, segment: string}} Posting */
/** @typedef {{id: string, uuid: string, name: string, ofClass: boolean, classKey: string}} BoardProf */
/** @typedef {{presentedLevel: number | null, domainRuler: boolean, network: boolean, playersSeeDetails: boolean}} Terms */
/** @typedef {Terms & {id: string, name: string, hirerUuid: string, waits: boolean, profs: BoardProf[]}} Board */
/** @typedef {{foundBy?: string, segment: string, privateToUuid?: string, highlightFor?: string, networkFor?: string, status: string, quantity?: number}} Candidate */
/** @typedef {{employerUuid: string, segment: string}} NetworkRoll */
/** @typedef {import("../spec-label.mjs").Market & {boards?: Board[], networkRolls?: NetworkRoll[]}} Market */
/** @typedef {{uuid: string, name: string, isOwner: boolean, system: {hasMarket: boolean, marketClass: number | null, market: Market, postings: Posting[], candidates: Candidate[]}}} Place */
/** @typedef {Partial<Terms> & {commissioned?: boolean, once?: boolean, fee?: string, number?: string, rarityOverride?: string}} Values one search's own terms, over its board's */
/** @typedef {{spec: Spec & {rarityOverride?: string}, values: Values, postingId: string, patch: Partial<Board>, name: string}} Args what the acts take, each its own part */
/** @typedef {{error?: string, passable?: boolean, why?: import("../rules/board-reach.mjs").Refusal, waiting?: boolean, ended?: boolean, posting?: {totalAvailable?: number}}} Answer */

/** @typedef {import("../../lib/market-acts.mjs").Turn} Turn */
/** @typedef {{boardId: string, args?: Partial<Args>, requestUserId?: string | null}} Press what a press on a board sends */

/** @type {(place: Place) => Posting[]} */
const postingsOf = (place) => /** @type {Posting[]} */ (/** @type {unknown} */ (listOf(place, "postings")));
/** @type {(place: Place) => Board[]} the boards stored on a place */
const storedBoards = (place) => /** @type {Board[]} */ (/** @type {unknown} */ (listOf(place, "boards")));

/** Whether a user owns an actor. */
const owns = (/** @type {User.Stored} */ user, /** @type {unknown} */ actor) => /** @type {{testUserPermission: (user: unknown, level: string) => boolean}} */ (actor).testUserPermission(user, "OWNER");

/** The player an actor belongs to: whose own character it is, else the first who owns it; "" for none. */
export function playerOf(/** @type {string} */ uuid) {
  const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (docOf(uuid)));
  const players = game.users.filter((user) => !user.isGM);
  const player = players.find((user) => user.character?.uuid === uuid) ?? players.find((user) => actor !== null && owns(user, actor));
  return player?.id ?? "";
}

/**
 * One board as stored, or as it stands before anything on it was changed.
 * @param {Place} place
 * @param {string} id
 * @returns {Board}
 */
export function boardAt(place, id) {
  const held = storedBoards(place).find((board) => board.id === id);
  const user = game.users.get(boardUser(id));
  const own = user && (user.character ?? game.actors.find((actor) => actor.type === "character" && owns(user, actor)));
  const hirerUuid = own?.uuid ?? (id.startsWith("hirer.") ? id.slice("hirer.".length) : "");
  return held ?? { id, name: "", hirerUuid, waits: false, presentedLevel: null, domainRuler: false, network: true, playersSeeDetails: true, profs: [] };
}

/** A board's title: whose it is. */
export function boardName(/** @type {Board} */ { id, name, hirerUuid }) {
  const owner = [name, game.users.get(boardUser(id))?.name, /** @type {{name?: string} | null} */ (docOf(hirerUuid))?.name].find(Boolean);
  return owner ? loc("of", { name: owner }) : loc("nobodys");
}

/**
 * Every board of a place: the players', the stored ones, and one for each standing search no other holds.
 * @param {Place} place
 * @returns {Board[]}
 */
export function boardsOf(place) {
  const ids = [
    ...game.users.filter((user) => !user.isGM).map((user) => userBoard(user.id)),
    ...(place.system.market.boards ?? []).map((board) => board.id),
    ...place.system.postings.filter(isLive).map((posting) => boardOf(posting, playerOf)),
  ];
  return [...new Set(ids)].map((id) => boardAt(place, id));
}

/**
 * The searches standing on one board.
 * @param {Place} place
 * @param {string} boardId
 */
export const searchesOf = (place, boardId) => postingsOf(place).filter((posting) => isLive(posting) && boardOf(posting, playerOf) === boardId);

/**
 * Whether a user may change a board: the Judge any, a player their own and one whose hirer they own.
 * @param {Board} board
 * @param {string | null} [userId] null is a Judge's seat
 */
export function mayUse(board, userId = game.user.isGM ? null : game.user.id) {
  if (!userId) return true;
  const user = game.users.get(userId);
  if (!user || (boardUser(board.id) && boardUser(board.id) !== userId)) return false;
  const hirer = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (docOf(board.hirerUuid)));
  return boardUser(board.id) === userId || (hirer !== null && owns(user, hirer));
}

/**
 * How far a board reaches: the class it reads the market at and the highest level its hirer may hire.
 * @param {Place} place
 * @param {Board} board
 * @param {Values} [values]
 */
export function reachOf(place, board, values = {}) {
  const terms = { ...board, ...values };
  const hirer = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (docOf(board.hirerUuid)));
  const level = hirer ? (terms.presentedLevel ?? livedAs(hirer) ?? adapter.getLevel(hirer)) : null;
  return {
    market: place.system.market, waits: values.commissioned ?? board.waits,
    marketClass: hirer ? /** @type {number | null} */ (effectiveMarketClass(/** @type {never} */ (place), hirer, { network: terms.network })) : place.system.marketClass,
    cap: level === null ? null : /** @type {number | null} */ (maxHenchmanLevel(level, terms.domainRuler)),
  };
}

/**
 * What a hand may set on one search; the fee, the number and the rarity are the Judge's.
 * @param {Values} values
 * @param {boolean} judge
 */
function searchFields({ presentedLevel, domainRuler, network, playersSeeDetails, fee, number }, judge) {
  const all = { presentedLevel, domainRuler, network, playersSeeDetails, ...(judge ? { fee, number } : {}) };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined));
}

/** The search of a kind that stands on a board, and whether it waits with nobody left to pay for it. */
function standingOn(/** @type {Place} */ place, /** @type {Board} */ board, /** @type {Spec} */ spec) {
  const key = searchKey(spec);
  const standing = searchesOf(place, board.id).find((one) => searchKey(one.spec) === key);
  return { standing, unpaid: standing?.status === "waiting" && !payerOf(postingsOf(place), standing) };
}

/**
 * The rule against lighting a search on a board, null where the press would not begin one.
 * @param {Place} place
 * @param {Press} press
 * @returns {{error: string, [detail: string]: unknown} | null}
 */
function pressRefusal(place, { boardId, args: { spec, values = {} } = {}, requestUserId = null }) {
  const board = boardAt(place, boardId);
  if (!spec) return { error: "criteria-required" };
  if (!mayUse(board, requestUserId)) return { error: "not-yours" };
  const { standing, unpaid } = standingOn(place, board, spec);
  if ((standing && !unpaid) || (requestUserId && !docOf(board.hirerUuid))) return null;
  const why = refusalOf(spec, reachOf(place, board, values));
  return why && { error: "refused", why };
}

/**
 * Begin a search, or say why it cannot be made.
 * @param {Turn} turn
 * @param {Place} place
 * @param {Board} board
 * @param {{plainSpec: Args["spec"], rarityOverride: string, said: Values, standing: Posting | undefined}} asked
 * @param {string | null} userId
 * @returns {Promise<Answer>}
 */
async function begin(turn, place, board, { plainSpec, rarityOverride, said, standing }, userId) {
  const hirer = await actorAt(board.hirerUuid);
  if (!hirer && userId) return { error: "no-hirer" };
  const reach = reachOf(place, board, said);
  if (!said.fee && !shownSearchFee(reach.marketClass)) return { error: "tables-missing" };
  const terms = { ...board, ...searchFields(said, !userId) };
  const spec = { ...plainSpec, rarityOverride: userId ? "" : rarityOverride, commissioned: reach.waits, presentedLevel: terms.presentedLevel ?? (hirer ? livedAs(hirer) : null) };
  const made = await makePosting(turn, /** @type {never} */ (spec), /** @type {never} */ (hirer), {
    boardId: board.id, closing: standing?.id ?? "", network: terms.network && Boolean(hirer), playersSeeDetails: terms.playersSeeDetails,
    values: { ...said, domainRuler: terms.domainRuler },
  });
  return "error" in made ? made : { waiting: made.waiting, posting: { totalAvailable: made.posting.totalAvailable } };
}

/** @type {Record<string, (turn: Turn, place: Place, board: Board, args: Args, userId: string | null) => Promise<Answer>>} */
const ACTS = {
  /** Light a search, turn a lit one off at the end of its paid week, or keep one that was about to stop. */
  async press(turn, place, board, { spec: plainSpec, values }, userId) {
    const { rarityOverride = "", ...said } = values;
    const { standing, unpaid } = standingOn(place, board, plainSpec);
    if (standing?.ending && !board.hirerUuid && userId) return { error: "no-hirer" };
    if (standing && !said.once && !unpaid) {
      const off = standing.status === "waiting" ? { status: "closed" } : { ending: !standing.ending };
      await turn.save(rowChanged(place, "postings", standing.id, off));
      return { ended: Boolean(off.status ?? off.ending) };
    }
    if (standing && !unpaid) return { error: "duplicate-segment" };
    return begin(turn, place, board, { plainSpec, rarityOverride, said, standing }, userId);
  },

  /** Set one search's own terms. */
  async keep({ save }, place, board, { postingId, values }, userId) {
    const held = searchesOf(place, board.id).find((one) => one.id === postingId);
    if (!held) return { error: "no-posting" };
    const { rarityOverride } = values;
    const spec = rarityOverride === undefined || userId ? held.spec : { ...held.spec, rarityOverride };
    await save(rowChanged(place, "postings", held.id, { ...searchFields(values, !userId), spec }));
    return {};
  },

  /** Set a board's hirer, its terms, how it posts and the proficiencies it lists. */
  async set({ save }, place, board, { patch }, userId) {
    /** @type {Partial<Board>} */
    const change = Object.fromEntries(Object.entries(patch).filter(([key]) => key in board && key !== "id"));
    if (change.hirerUuid && userId) {
      const hirer = await actorAt(change.hirerUuid);
      const user = game.users.get(userId);
      if (!hirer || !user || !owns(user, hirer)) return { error: "not-yours" };
    }
    const next = { ...board, ...change };
    const boards = storedBoards(place);
    const at = boards.findIndex((one) => one.id === board.id);
    const lists = { boards: at === -1 ? [...boards, next] : boards.with(at, next) };
    await save(marketChanges(next.hirerUuid === board.hirerUuid ? lists : { ...lists, ...newHirer(place, board, next) }));
    return {};
  },

  /** Open a board for somebody else. The Judge's alone. */
  async open({ save }, place, board, { name }, userId) {
    if (userId) return { error: "not-yours" };
    await save(marketChanges({ boards: [...storedBoards(place), { ...board, name }] }));
    return {};
  },

  /** Take a board down that looks for nobody. The Judge's alone. */
  async close({ save }, place, board, _args, userId) {
    if (userId) return { error: "not-yours" };
    if (searchesOf(place, board.id).length) return { error: "still-looking" };
    await save(marketChanges({ boards: storedBoards(place).filter((one) => one.id !== board.id) }));
    return {};
  },
};

/**
 * The market's lists once another character hires on a board: its searches keep their paid weeks and throws and
 * are the new hirer's from the next fee on, with whom they found; those above the new hirer's level run out, and
 * all of them where nobody is left to pay.
 * @param {Place} place
 * @param {Board} was
 * @param {Board} next
 */
function newHirer(place, was, next) {
  const [from, to] = [was.hirerUuid, next.hirerUuid];
  const mine = new Set(searchesOf(place, was.id).map((one) => one.id));
  const reach = reachOf(place, next);
  const postings = postingsOf(place);
  const keys = new Set(postings.filter((one) => mine.has(one.id)).map((one) => searchKey(one.spec)));
  for (const one of postings.filter((row) => mine.has(row.id))) {
    Object.assign(one, { employerUuid: to, boardId: was.id, presentedLevel: next.presentedLevel });
    if ((from && !to) || refusalOf(one.spec, { ...reach, market: null })?.why === "cap") one.ending = true;
  }
  const pass = (/** @type {string | undefined} */ uuid) => (from && uuid === from ? to : uuid);
  const reached = (/** @type {string} */ segment) => keys.has(segment) || (keys.has("henchman:*") && segment.startsWith("henchman:"));
  const candidates = /** @type {Candidate[]} */ (/** @type {unknown} */ (listOf(place, "candidates"))).map((c) => ({
    ...c,
    ...(c.foundBy && keys.has(c.foundBy) ? { privateToUuid: pass(c.privateToUuid), highlightFor: pass(c.highlightFor) } : {}),
    ...(c.networkFor && reached(c.segment) ? { networkFor: pass(c.networkFor) } : {}),
  }));
  const networkRolls = /** @type {NetworkRoll[]} */ (/** @type {unknown} */ (listOf(place, "networkRolls"))).map((roll) => (reached(roll.segment) ? { ...roll, employerUuid: pass(roll.employerUuid) } : roll));
  return { postings, candidates, networkRolls };
}

/** What each act states besides its run: those that read the rules, and the one that pays. */
const STATES = {
  press: {
    rules: henchmenSets["recruit"], steps: ["coin", "market"], refuses: pressRefusal,
    writes: async (/** @type {Place} */ place, /** @type {Press} */ { boardId }) => [await actorAt(boardAt(place, boardId).hirerUuid)],
    // A board of one's own is turned off whoever hires on it; `makePosting` asks who pays.
    yours: () => Promise.resolve([]),
  },
  set: { rules: henchmenSets["recruit"] },
};

defineActs(/** @type {Record<string, import("../../lib/market-acts.mjs").Act>} */ (Object.fromEntries(Object.entries(ACTS).map(([name, act]) => [`hiring.board.${name}`, {
  .../** @type {Record<string, object>} */ (STATES)[name],
  run: async (/** @type {Turn} */ turn) => {
    const place = /** @type {Place} */ (/** @type {unknown} */ (turn.location));
    const { boardId, args = {}, requestUserId = null } = /** @type {Press} */ (/** @type {unknown} */ (turn.request));
    const board = boardAt(place, boardId);
    if (!mayUse(board, requestUserId)) return { error: "not-yours" };
    const answer = await act(turn, place, board, /** @type {Args} */ ({ ...args, values: args.values ?? {} }), requestUserId);
    return answer.error ? answer : { ok: true, ...answer };
  },
}]))));

/**
 * Do something on a board, from any seat.
 * @param {Place} place
 * @param {"press" | "keep" | "set" | "open" | "close"} act
 * @param {string} boardId
 * @param {object} [args]
 * @param {boolean} [passes] whether it is the Judge's right click, which goes past a rule
 * @returns {Promise<Answer>}
 */
export const onBoard = (place, act, boardId, args = {}, passes = false) => pressHiring(`board.${act}`, place, { boardId, args, ...(passes ? { passes } : {}) });
