// @ts-check
/* global ChatMessage, foundry, game */
/**
 * A rest as the table counts it (`lib/table-count.mjs`). A rest that runs through a dawn ends the party's day, where its
 * mode has days to end; any other gives back what its sleep earned. The night's encounters are thrown before the hours run,
 * and the count stops at their hour (`rest-stop.mjs`).
 */
import { closeDay } from "./day-close.mjs";
import { getMemberActor, patchFormation, realMembers, vesselOf } from "./formation-model.mjs";
import { headOf } from "./camp-head.mjs";
import { metNow, moveMet, nextMet, nightIsThrown, releaseMet, throwAhead, partyOf } from "./rest-stop.mjs";
import { REST_COUNT, askSheetRest, openSheetRest } from "./rest-ask.mjs";
import { formationSets } from "./rules.mjs";
import { tableSeats } from "./table-seats.mjs";
import { storedTravelOf, travelOf } from "./travel-state.mjs";
import { holdsCastings, restCastings, setRestAsker, sleepNeed } from "../classes/casting.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToTable } from "../lib/roll-audience.mjs";
import { defineCount } from "../lib/table-count.mjs";
import { inHours, left, passed } from "../lib/table-count-logic.mjs";
import { turnSeconds } from "../lib/time-unit.mjs";
import { countKey, makeLoc } from "../lib/util.mjs";
import { isIndoors } from "../lib/vocab.mjs";
import { clockReadingAt, clockText, dawnAfter, untilNextDawn } from "../lib/world-time.mjs";

/** @typedef {import("../lib/table-count-logic.mjs").Count} Count */
/** @typedef {import("../lib/table-count-logic.mjs").Leg} Leg */

const WORDS_PREFIX = "ACKS-FORMATION.restCount";
const loc = makeLoc(WORDS_PREFIX);
const clock = () => /** @type {{worldTime: number, advance: (seconds: number) => Promise<unknown>}} */ (/** @type {unknown} */ (game.time));
const hourAt = (/** @type {number} */ at) => clockText(clockReadingAt(at));

/** @typedef {import("./rest-stop.mjs").Party} Party */
const tripOf = (/** @type {Party} */ party) => /** @type {{mode: string, dayCount: number, day: {nightThrown?: number}, camp: {heads: Record<string, object>}}} */ (/** @type {unknown} */ (travelOf(party)));

/** The character a rest was pressed on, or null. */
const actorOf = (/** @type {Count} */ { args }) => /** @type {Actor.Implementation | null} */ (args["actor"] ? /** @type {unknown} */ (foundry.utils.fromUuidSync(/** @type {never} */ (args["actor"]))) : null);

/** Whether the legs were broken for more than a turn, which stops natural healing for the day (RR p. 301). */
const isBroken = (/** @type {Leg[]} */ legs) => legs.some((leg, n) => n > 0 && leg.from - (legs[n - 1]?.to ?? leg.from) > turnSeconds());

/**
 * The party whose day a rest ends: it runs through a dawn that has ended no day yet, and its mode has days to end.
 * @param {Count} count
 * @param {Leg[]} legs
 * @returns {Party | null}
 */
function endsDayOf({ party, args }, legs) {
  const formation = partyOf(party);
  const first = legs[0];
  const last = legs.at(-1);
  if (!formation || !first || !last) return null;
  const { mode } = tripOf(formation);
  const since = Math.max(first.from, Number(args["closed"] ?? 0));
  return (mode === "journey" || isIndoors(mode)) && since < last.to && dawnAfter(since) <= last.to ? formation : null;
}

/**
 * Those who slept: the party but for whoever goes without sleep, or the one body.
 * @param {Count} count
 */
function sleepersOf(count) {
  const formation = partyOf(count.party);
  if (!formation) return [actorOf(count)].filter((actor) => actor !== null);
  const { heads } = tripOf(formation).camp;
  const members = /** @type {{actorId: string}[]} */ (realMembers(formation)).filter(({ actorId }) => !headOf(heads[actorId]).noSleep);
  const actors = /** @type {(Actor.Implementation | null)[]} */ (members.map(getMemberActor)).filter((actor) => actor !== null);
  return [...new Set(actors)];
}

/** Give back what the sleep earned, and tell the table on one card. */
const wake = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["sleep"]).command(async (/** @type {Count} */ count, /** @type {Leg[]} */ legs) => {
  /** @type {{name: string, total: string, outcome: string, emphasis: "success" | "failure"}[]} */
  const rows = [];
  for (const actor of sleepersOf(count)) {
    if (!(await holdsCastings(actor))) continue;
    const { status } = await restCastings(actor, { by: "bed", slept: legs, rule: sleepNeed() });
    rows.push({ name: actor.name, total: "", outcome: loc(`castings.${status === "restored" ? "back" : "short"}`), emphasis: status === "restored" ? "success" : "failure" });
  }
  await postToTable({
    speaker: ChatMessage.getSpeaker(),
    content: renderRollCard({
      title: loc("card.title"),
      subtitle: partyOf(count.party)?.name ?? actorOf(count)?.name ?? "",
      sections: rows.length > 0 ? [{ rows }] : [],
      lines: [loc(countKey("card.line", inHours(passed({ legs }))), { hours: String(inHours(passed({ legs }))), at: hourAt(clock().worldTime) })],
    }),
  });
});

/** How many days a party has closed, by which a day another hand closes at a dawn is known. */
const daysOf = (/** @type {string | null} */ party) => {
  const formation = partyOf(party);
  return formation ? tripOf(formation).dayCount : null;
};

/**
 * A dawn that goes by while the table is still asked ends the party's day, with its food and water, unless another hand has
 * closed it. Hours slept before the question are the night's: short of the sleep castings need, it is a night without sleep. Nobody heals.
 * @param {Count} count
 */
function missedDawn(count) {
  const { party, legs, from } = count;
  const at = clock().worldTime;
  const formation = endsDayOf(count, [{ from, to: at }]);
  const days = daysOf(party);
  if (!formation || days === null || days !== count.args["days"]) return { args: { ...count.args, days } };
  const nightDone = nightIsThrown(tripOf(formation).day, from);
  return {
    args: { ...count.args, days: days + 1, closed: at },
    async act() {
      await /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["sleep"]).load();
      const slept = legs.filter(({ to }) => to > Number(count.args["closed"] ?? 0));
      const hours = passed({ legs: slept });
      await closeDay(formation, { clock: false, slept, awake: hours === 0 || hours < (sleepNeed()?.need ?? 0), broken: true, nightDone });
    },
  };
}

/** Register the rest's kind, and let the sheets' Rest ask the table. */
export function registerRestCount() {
  setRestAsker(askSheetRest);
  defineCount(REST_COUNT, {
    seats: (count) => tableSeats(count.party, count.party ? null : actorOf(count)),
    words(count) {
      const hours = String(inHours(left(count)));
      const until = hourAt(clock().worldTime + left(count));
      const known = left(count) > 0;
      const camps = Number(count.args["sleep"] ?? 0) > count.from;
      const line = count.legs.length > 0 ? "lineMore" : "line";
      // End day aboard a ship is a day's sailing, not a night's sleep.
      const isSailing = Boolean(count.args["dawn"] && vesselOf(partyOf(count.party)));
      const more = inHours(restOf(count));
      const say = (/** @type {string} */ key, data = {}) => loc(isSailing ? `sea.${key}` : key, data);
      return {
        ask: known ? say(countKey("ask", Number(hours)), { hours }) : loc("askBlank"),
        line: known ? say(line, { who: count.who, now: hourAt(clock().worldTime), until }) : loc(game.user.isGM ? "lineSay" : "lineBlank", { who: count.who }),
        running: say("running"),
        runs: camps ? loc("sleepsAt", { at: hourAt(Number(count.args["sleep"])) }) : "",
        stopped: say("stopped"),
        tally: say("tally", { done: String(inHours(passed(count))), of: String(inHours(count.seconds)) }),
        end: say("end"),
        after: say("after", { now: hourAt(count.from) }),
        more: isSailing ? loc(countKey("sea.more", more), { hours: String(more) }) : loc("more", { hours: String(more) }),
      };
    },
    open: openSheetRest,
    passes: true,
    hours: ({ args, legs }, seconds) => ({ left: seconds, args: { ...args, typed: passed({ legs }) + seconds } }),
    // Hours the Judge typed are the Judge's: they stay as they are whatever the clock does.
    anew: ({ args, seconds }) => (args["dawn"] && args["typed"] !== seconds ? untilNextDawn() : null),
    put: ({ party }) => ({ days: daysOf(party) }),
    missed: missedDawn,
    begin: (count) => throwAhead(count.party, left(count)),
    stopsAt: ({ party }) => nextMet(party),
    moveStop: ({ party }, at) => moveMet(party, at),
    card: ({ party }) => metNow(party),
    async stopped({ party, from, legs }) {
      const leg = legs.at(-1);
      if (!party) return;
      await releaseMet(party, from);
      if (leg?.to === from) await spendOfDay(party, leg.to - leg.from);
    },
    rest: restOf,
    async finish(count, leg) {
      const { said } = /** @type {{said?: {edits?: import("../lib/throw-dialog.mjs").ThrowEdits, sea?: object}}} */ (count.args);
      // Hours the Judge ended early are no restful sleep, so nothing comes of them; a dawn they ran through still ends the day.
      const legs = leg > 0 ? [...count.legs, { from: count.from, to: count.from + leg }] : count.legs;
      const isWhole = leg >= left(count);
      const formation = endsDayOf(count, legs);
      if (formation) {
        const { day } = tripOf(formation);
        await closeDay(formation, { ...said, clock: leg > 0 ? count.from + leg : false, slept: isWhole ? legs : [], broken: isBroken(legs), nightDone: nightIsThrown(day, legs[0]?.from) });
        return;
      }
      if (!isWhole) return;
      const ahead = count.from + leg - clock().worldTime;
      if (leg > 0 && ahead > 0) await clock().advance(ahead);
      if (count.party) {
        await spendOfDay(count.party, leg);
        await releaseMet(count.party, clock().worldTime);
      }
      await wake(count, legs);
    },
  });
}

/**
 * What is still to rest after a stop: to dawn, or the sleep that is left.
 * @param {Count} count
 */
function restOf(count) {
  return count.args["dawn"] ? untilNextDawn() ?? left(count) : left(count);
}

/** The hours a stopped rest took are the day's own, as a march's are (`endDay`). */
const spendOfDay = (/** @type {string} */ party, /** @type {number} */ seconds) => patchFormation(party, (/** @type {object} */ record) => {
  const t = /** @type {{day: {secondsAdvanced?: number}}} */ (/** @type {unknown} */ (storedTravelOf(record)));
  /** @type {{travel?: unknown}} */ (record).travel = { ...t, day: { ...t.day, secondsAdvanced: (t.day.secondsAdvanced ?? 0) + seconds } };
});
