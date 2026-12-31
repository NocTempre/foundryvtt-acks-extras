// @ts-check
/* global foundry, game, Hooks */
/**
 * A journey as the table counts it (`lib/table-count.mjs`). A party token drawn across a wilderness map stays where it is
 * and asks the table first; then it goes step by step (`travel-route.mjs`) while the hours run. Every step is a move
 * like any other: the journey engine spends its miles, moves the clock and makes the throw a hex owes (`journey.mjs`).
 * The walk stops where something is met, and once where the day's march is over. A way of less than an hour is walked at
 * the drag, as is every move where the table is asked nothing.
 */
import { FLAG_FORMATION_ID, MODULE_ID } from "./constants.mjs";
import { marchIsOver } from "./day-close.mjs";
import { getFormation, isLinkedPartyToken } from "./formation-model.mjs";
import { journeyMeasure, movesSpent, priceSteps } from "./journey.mjs";
import { markMet, metNow } from "./rest-stop.mjs";
import { tableSeats } from "./table-seats.mjs";
import { stepsOf } from "./travel-route.mjs";
import { travelOf } from "./travel-state.mjs";
import { unswitched } from "../lib/automations.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { MOST_HOURS, asksTable, countNow, defineCount, keyOf, pressCount, showCount } from "../lib/table-count.mjs";
import { hoursLeft, inHours, left, passed } from "../lib/table-count-logic.mjs";
import { SECONDS_PER_HOUR } from "../lib/time-unit.mjs";
import { storedPosition } from "../lib/token-centre.mjs";
import { countKey, makeLoc } from "../lib/util.mjs";
import { clockReading, clockReadingAt, clockText } from "../lib/world-time.mjs";

/** @typedef {import("../lib/table-count-logic.mjs").Count} Count */
/** @typedef {import("../lib/token-centre.mjs").Point} Point */
/** @typedef {TokenDocument.Implementation} Token */
/** @typedef {{miles: number, seconds: number, label: string}} Price */
/** @typedef {Point & Price} Step one step still to go: where it ends, and what it takes */
/**
 * What a walk's record holds. `at` is where it left the token. `said` is set where the Judge gave the hours, so no step is priced anew; `over` where the
 * day's march is over already, so it stops the walk no second time until pushing on buys more of it; `spent` where the walk stands because of it.
 * @typedef {{token: string, steps: Step[], walked: number, at: Point, said: boolean, over: boolean, spent: boolean}} Walk
 */
/** @typedef {{origin?: Point, method?: string, passed?: {waypoints: Point[]}, pending?: {waypoints: Point[]}}} Movement what core says of a move before it is made */
/** @typedef {{id: string, clock?: {pausedBy?: string | null}, combat?: {active?: boolean}}} Party */

const TRAVEL_COUNT = "travel";
/** The option a step's move carries: `{pace}`, the miles an hour the Judge's own hours come to. */
const WALK_OPTION = `${MODULE_ID}.tableWalk`;
/** The moves a hand makes. Whatever else moves a party token has its own answer to the hours. */
const BY_HAND = new Set(["dragging", "keyboard"]);

const WORDS_PREFIX = "ACKS-FORMATION.travelCount";
const loc = makeLoc(WORDS_PREFIX);
const worldNow = () => /** @type {{worldTime: number}} */ (/** @type {unknown} */ (game.time)).worldTime;
const hourAt = (/** @type {number} */ at) => clockText(clockReadingAt(at));
const hourLength = () => clockReading()?.secondsPerHour ?? SECONDS_PER_HOUR;
const walkOf = (/** @type {Count} */ count) => /** @type {Walk} */ (/** @type {unknown} */ (count.args));
const lengthOf = (/** @type {Step[]} */ steps) => steps.reduce((sum, { seconds }) => sum + seconds, 0);
const tokenOf = (/** @type {string} */ uuid) => /** @type {Token | null} */ (/** @type {unknown} */ (foundry.utils.fromUuidSync(/** @type {never} */ (uuid))));

/** Whether a token's stored place is this one. */
const isAt = (/** @type {Token} */ token, /** @type {Point} */ { x, y }) => storedPosition(token).x === x && storedPosition(token).y === y;

/** The miles an hour a move of the walk is priced at, or null for the party's own speed. */
export const paceOfWalk = (/** @type {Record<string, unknown> | undefined} */ options) => /** @type {{pace?: number | null} | undefined} */ (options?.[WALK_OPTION])?.pace ?? null;

/**
 * The party a token walks through the wilderness, or null: on a journey whose clock runs, and in no fight.
 * @param {Token | null} token
 */
function travelerOf(token) {
  const id = /** @type {string | undefined} */ (/** @type {{getFlag: (scope: string, key: string) => unknown} | null} */ (/** @type {unknown} */ (token))?.getFlag(MODULE_ID, FLAG_FORMATION_ID));
  const party = id ? /** @type {Party | null} */ (/** @type {unknown} */ (getFormation(id))) : null;
  if (!token || !party || !isLinkedPartyToken(/** @type {never} */ (party), token) || party.combat?.active || party.clock?.pausedBy === "judge") return null;
  return /** @type {{mode: string}} */ (/** @type {unknown} */ (travelOf(party))).mode === "journey" ? party : null;
}

/** What each of these steps takes; nothing where the party's tables did not load. */
const priced = async (/** @type {Token} */ token, /** @type {Party} */ party, /** @type {Point[]} */ steps) => /** @type {Price[]} */ (/** @type {unknown} */ (await priceSteps(/** @type {never} */ (token), party.id, steps) ?? []));
/** Whether a party's march of the day is over. */
const isOverFor = async (/** @type {Party} */ { id }) => Boolean(await marchIsOver(id));

/**
 * The steps of a way from where the token stands, each priced as it will be walked.
 * @param {Token} token
 * @param {Party} party
 * @param {Point[]} way
 * @returns {Promise<Step[]>} empty where nobody can price it
 */
async function planned(token, party, way) {
  const at = storedPosition(token);
  const milesOf = (/** @type {Point} */ a, /** @type {Point} */ b) => journeyMeasure(token.parent, a, b).miles;
  const [far] = way.toSorted((a, b) => milesOf(at, b) - milesOf(at, a));
  if (!far) return [];
  const [first] = await priced(token, party, [far]);
  const hours = (/** @type {Point} */ a, /** @type {Point} */ b) => (first?.seconds ? (milesOf(a, b) * first.seconds) / first.miles / hourLength() : 0);
  const steps = stepsOf(/** @type {never} */ (token), at, way, hours);
  const prices = await priced(token, party, steps);
  return prices.length > 0 && prices.every(({ seconds }) => seconds > 0) ? steps.map((step, n) => ({ ...step, .../** @type {Price} */ (prices[n]) })) : [];
}

/** Whether a way takes the token off the hex it stands in, or off its place where the map has none. */
function leaves(/** @type {Token} */ token, /** @type {Point[]} */ way) {
  return stepsOf(/** @type {never} */ (token), storedPosition(token), way, () => 1).length > 0;
}

/**
 * The way from a walk's present place on. The ground may have changed its price; the Judge's own hours stand while the
 * token is where the walk left it. A token set further along the way goes on from there, and one set off it goes back to it.
 * @param {Walk} walk
 * @returns {Promise<Step[]>}
 */
async function onward(walk) {
  const token = tokenOf(walk.token);
  const party = travelerOf(token);
  if (!token || !party) return walk.steps;
  if (!isAt(token, walk.at)) return planned(token, party, walk.steps.slice(walk.steps.findLastIndex((step) => !leaves(token, [step])) + 1));
  if (walk.said) return walk.steps;
  const prices = await priced(token, party, walk.steps);
  return walk.steps.map((step, n) => {
    const { seconds } = prices[n] ?? step;
    return seconds > 0 ? { ...step, seconds } : step;
  });
}

/**
 * A drawn way as it reaches the Judge's client: the question, or null where the token is moved at once.
 * @param {unknown} what
 * @param {import("../lib/table-count-logic.mjs").Person} user
 * @returns {Promise<import("../lib/table-count.mjs").Asked | null>}
 */
async function open(what, user) {
  const { token: uuid, way } = /** @type {{token?: string, way?: Point[]}} */ (what ?? {});
  const token = tokenOf(String(uuid));
  const party = travelerOf(token);
  const drawn = Array.isArray(way) ? way.filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)).map(({ x, y }) => ({ x, y })) : [];
  const end = drawn.at(-1);
  if (!token || !party || !end || !token.testUserPermission(/** @type {never} */ (user), "OWNER")) return null;
  const steps = await planned(token, party, drawn);
  if (lengthOf(steps) < hourLength() || (steps[0]?.seconds ?? 0) > MOST_HOURS * SECONDS_PER_HOUR) {
    await token.update(/** @type {never} */ ({ x: end.x, y: end.y }));
    return null;
  }
  // The question is for a day's length at most, and the way ends there.
  while (lengthOf(steps) > MOST_HOURS * SECONDS_PER_HOUR) steps.pop();
  /** @type {Walk} */
  const args = { token: String(uuid), steps, walked: 0, at: storedPosition(token), said: false, over: await isOverFor(party), spent: false };
  return { kind: TRAVEL_COUNT, party: party.id, by: keyOf(user), who: user.name ?? "", seconds: lengthOf(steps), args };
}

/** The Judge's cards of encounters this party has met, the newest last. */
const encountersOf = (/** @type {string} */ party) => /** @type {ChatMessage.Implementation[]} */ (/** @type {unknown} */ (game.messages.contents)).filter((card) => {
  const { flags } = /** @type {{flags?: Record<string, {encounter?: {formationId?: string, outcome?: string | null}} | undefined>}} */ (/** @type {unknown} */ (card));
  const met = flags?.[MODULE_ID]?.encounter;
  return met?.formationId === party && ![undefined, null, "none"].includes(met.outcome);
});

/** @type {NonNullable<import("../lib/table-count.mjs").CountKind["reach"]>} Take the next step, and say what is left of the way. */
async function reach(count) {
  const walk = walkOf(count);
  const [next, ...rest] = walk.steps;
  const token = tokenOf(walk.token);
  const party = travelerOf(token);
  if (!next) return { left: 0, args: count.args, done: true };
  if (!token || !party) return { left: left(count), args: count.args, stops: true };
  if (!isAt(token, walk.at)) {
    const steps = await onward(walk);
    return { left: lengthOf(steps), args: { ...walk, steps, at: storedPosition(token) }, done: steps.length === 0, stops: true };
  }
  const before = encountersOf(party.id).length;
  await token.update(/** @type {never} */ ({ x: next.x, y: next.y }), /** @type {never} */ ({ [WALK_OPTION]: { pace: walk.said ? next.miles / (next.seconds / hourLength()) : null } }));
  await movesSpent(party.id);
  const met = encountersOf(party.id).slice(before).at(-1);
  if (met) await markMet(met);
  const arrived = isAt(token, next);
  const isOver = await isOverFor(party);
  const spent = isOver && !walk.over;
  const on = { ...walk, steps: arrived ? rest : walk.steps, walked: walk.walked + (arrived ? 1 : 0), at: arrived ? { x: next.x, y: next.y } : walk.at, over: isOver, spent };
  const steps = await onward(on);
  return { left: lengthOf(steps), args: { ...on, steps }, done: steps.length === 0, stops: Boolean(met) || !arrived || spent || !travelerOf(token) };
}

/** The hours a Judge gives the way, shared out over its steps as they were priced. */
function said(/** @type {Count} */ count, /** @type {number} */ seconds) {
  const walk = walkOf(count);
  const share = seconds / lengthOf(walk.steps);
  return { left: seconds, args: { ...walk, steps: walk.steps.map((step) => ({ ...step, seconds: step.seconds * share })), said: true } };
}

/**
 * A hand moves a party's token: the way goes to the table, and the token stays.
 * @param {Token} token
 * @param {Movement} movement
 * @returns {boolean} false holds the move back
 */
function onHandMove(token, { method = "", passed: walked, pending }) {
  if (!BY_HAND.has(method) || !asksTable() || !game.users.activeGM) return true;
  const party = travelerOf(token);
  const way = [...walked?.waypoints ?? [], ...pending?.waypoints ?? []].map(({ x, y }) => ({ x, y }));
  if (!party || !leaves(token, way)) return true;
  const now = countNow();
  if (now && now.phase !== "stopped") {
    notifyGuidance("info", game.i18n.localize("ACKS-LIB.tableCount.stands"));
    showCount();
  } else void pressCount({ op: "ask", kind: TRAVEL_COUNT, what: { token: token.uuid, way } });
  return false;
}

/** Register the journey's kind, and hold a drawn way back until the table agrees. At `init`. */
export function registerTravelCount() {
  defineCount(TRAVEL_COUNT, {
    seats: (count) => tableSeats(count.party),
    words(count) {
      const { steps, walked, spent } = walkOf(count);
      const hours = String(hoursLeft(count));
      const to = steps.at(-1)?.label ?? "";
      const now = hourAt(worldNow());
      const runs = loc(to ? "hexes" : "steps", { done: String(walked), of: String(walked + steps.length) });
      return {
        ask: loc(countKey(to ? "askTo" : "ask", Number(hours)), { hours, to }),
        line: loc(count.legs.length > 0 ? "lineMore" : "line", { who: count.who, now, until: hourAt(worldNow() + left(count)) }),
        running: to ? loc("runningTo", { to }) : loc("running"),
        runs,
        stopped: loc("stopped"),
        tally: loc("tally", { done: String(inHours(passed(count))), of: String(inHours(count.seconds)) }),
        end: loc("end"),
        after: [loc("after", { now: hourAt(count.from) }), runs, spent ? loc("spent") : ""].filter(Boolean).join(" "),
        locked: loc("locked"),
        more: loc("more", { hours }),
      };
    },
    open,
    async begin(count) {
      const walk = walkOf(count);
      const steps = await onward(walk);
      const token = tokenOf(walk.token);
      const party = travelerOf(token);
      return { left: lengthOf(steps), args: { ...walk, steps, at: token ? storedPosition(token) : walk.at, over: party ? await isOverFor(party) : walk.over, spent: false } };
    },
    stage: (count) => walkOf(count).steps[0]?.seconds ?? 0,
    reach,
    hours: said,
    stopsAt: () => null,
    moveStop: () => Promise.resolve(),
    card: ({ party }) => metNow(party),
    stopped: () => Promise.resolve(),
    rest: left,
    finish: () => Promise.resolve(),
  });
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ ("preMoveToken")), /** @type {(...args: never[]) => void} */ (unswitched(onHandMove)));
}
