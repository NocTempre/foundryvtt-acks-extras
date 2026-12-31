// @ts-check
/* global foundry, game, Hooks */
/**
 * One question to everybody who plays, and the hours that run once they agree. There is one at a time, since the world
 * has one clock. It is a world setting only the Judge's client writes, and each client draws its window from that record
 * (`apps/table-count-app.mjs`), so a seat that joins late or reloads finds it too.
 *
 * While the hours run nothing is written: each screen counts them from the server's time, and the world's clock is
 * written once, when the count ends or stops. A kind that goes by stages, as a journey does by hexes, writes it at the end
 * of each. A feature gives its kind here (`defineCount`): who is asked, what is thrown
 * before the hours run, where they have to stop, and what they do at their end. Where they have to stop is never in the
 * record, which every client holds: the Judge's client alone asks its kind.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { automationSettled, isLeadClient } from "./automation-client.mjs";
import { automationOn, unswitched } from "./automations.mjs";
import { serialLane } from "./lanes.mjs";
import { notifyGuidance } from "./notify.mjs";
import { executeAsGM, registerHandler } from "./sockets.mjs";
import { numOrNull } from "./util.mjs";
import { SECONDS_PER_HOUR } from "./time-unit.mjs";
import { clockReading, mayAdvanceWorldTime } from "./world-time.mjs";
import { JUDGE, PACE, agreed, askedKeys, left, passed, reachedAt, shownSeconds } from "./table-count-logic.mjs";

/** @typedef {import("./table-count-logic.mjs").Count} Count */
/** @typedef {import("./table-count-logic.mjs").Seats} Seats */
/** @typedef {import("./table-count-logic.mjs").Person} Person */
/**
 * What a feature gives its kind of count. Everything but `seats` and `words` runs on the Judge's client alone.
 * @typedef {object} CountKind
 * @property {(count: Count) => Seats} seats
 * @property {(count: Count) => {ask: string, line: string, running: string, runs?: string, stopped: string, tally: string, end: string, after: string, more: string, locked?: string}} words what the window says, in this client's language
 * @property {(what: unknown, user: Person) => Promise<Asked | null>} open a press from a client turned into a question; null refuses it
 * @property {(count: Count) => Promise<Partial<Way> | void>} begin what is owed before the hours run; a kind that goes by stages says its way anew
 * @property {(count: Count) => number | null} stopsAt the world's time the count has to stop at, if it has one
 * @property {(count: Count, at: number) => Promise<unknown>} moveStop the Judge moves that moment
 * @property {(count: Count) => ChatMessage.Implementation | null} card the Judge's card of what is met at this moment
 * @property {(count: Count) => Promise<unknown>} stopped the clock is written and the count stands
 * @property {(count: Count) => number} rest the seconds to ask for after a stop
 * @property {(count: Count) => number} [stage] a kind that goes by stages: the seconds to the end of this one
 * @property {(count: Count) => Promise<Way & {done?: boolean, stops?: boolean}>} [reach] the stage's hours are over: the feature moves the clock itself, and says what is left
 * @property {boolean} [passes] hours another hand moves the world's clock by are hours of the count, as they are for whoever sleeps through them; left out, they carry the count along
 * @property {(count: Count, seconds: number) => Way} [hours] the Judge's own word on the hours that are left
 * @property {(count: Count) => number | null} [anew] the clock moved under an open question: the seconds to ask for from here, or null where the question stands as it was
 * @property {(count: Asked) => Record<string, unknown>} [put] what the feature notes with a question as it is put, or put again
 * @property {(count: Count) => {args: Record<string, unknown>, act?: () => Promise<unknown>}} [missed] the clock moved on from `count.from` under an open question: what the feature notes of it, and what it does once that is written
 * @property {(count: Count, leg: number) => Promise<unknown>} finish the last `leg` seconds are still to be written to the clock; fewer than are left where the Judge ended it
 */
/** @typedef {{left: number, args: Record<string, unknown>}} Way the seconds that are left, and the feature's own record of them */
/** @typedef {{kind: string, party: string | null, by: string, who: string, seconds: number, args?: Record<string, unknown>}} Asked */

/** The world setting that holds the record. */
export const SETTING_TABLE_COUNT = "tableCount";
const HANDLER = "tableCount";
/** Where a Judge's browser keeps how far the count was, for a reload. */
const MARK = `${MODULE_ID}.${SETTING_TABLE_COUNT}`;
/** The longest a count may be, in hours: a day holds all the sleep that counts, whatever has to pass before it. */
export const MOST_HOURS = 24;

/** @type {Map<string, CountKind>} */
const kinds = new Map();
const lane = serialLane();
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

const store = () => /** @type {{get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>, register: (scope: string, key: string, data: object) => void}} */ (/** @type {unknown} */ (game.settings));
const time = () => /** @type {{worldTime: number, serverTime: number, advance: (seconds: number) => Promise<unknown>}} */ (/** @type {unknown} */ (game.time));

/**
 * Give a kind of count its feature.
 * @param {string} name
 * @param {CountKind} kind
 */
export function defineCount(name, kind) {
  kinds.set(name, kind);
}

/** The kind of a count. */
export const kindOf = (/** @type {Count} */ count) => /** @type {CountKind} */ (kinds.get(count.kind));

/**
 * What is asked or counted now, or null.
 * @returns {Count | null}
 */
export function countNow() {
  const count = /** @type {Partial<Count> | null} */ (store().get(MODULE_ID, SETTING_TABLE_COUNT));
  return count?.id && kinds.has(count.kind ?? "") ? /** @type {Count} */ (count) : null;
}

/** Whether the table is asked before time passes: the switch is on, the module may move the clock, and the clock has hours to show. */
export const asksTable = () => automationOn("automateTableTime") && mayAdvanceWorldTime() && clockReading() !== null;

/** Whether this client keeps the count: the one window that writes for the Judges. */
const keeps = () => game.user.isGM && game.users.activeGM?.id === game.user.id && isLeadClient();

/** How long a returned Judge's client may take to set the count going again before the screens go on by themselves, in milliseconds. */
const BACK_BY = 20_000;
/** Where this screen's count stood when the last Judge left, and when one was back. */
const held = { startedAt: 0, at: 0, back: 0 };

/**
 * How far the running count is on this screen, in seconds of the world. It stands still while no Judge is connected, and
 * goes on once the returned one has set it going.
 * @param {Count} count
 */
export function runSeconds(count) {
  if (count.phase !== "running") return 0;
  const now = time().serverTime;
  if (held.startedAt !== count.startedAt) Object.assign(held, { startedAt: count.startedAt, at: 0, back: 0 });
  if (!game.users.activeGM) Object.assign(held, { at: held.at || now, back: 0 });
  else if (held.at) held.back ||= now;
  if (held.back && now - held.back > BACK_BY) held.at = 0;
  return Math.min(shownSeconds(count, held.at || now), kindOf(count).stage?.(count) ?? Infinity);
}

/** This page has loaded: a press that comes sooner waits behind the count's own return. */
const loaded = /** @type {PromiseWithResolvers<null>} */ (Promise.withResolvers());

/** Whether the clock moves by the count's own hand. */
let moving = false;

/**
 * Write a stop to the world's clock.
 * @param {number} seconds
 */
async function advance(seconds) {
  moving = true;
  try {
    await time().advance(seconds);
  } finally {
    moving = false;
  }
}

/** @param {Count | null} count */
const write = (count) => store().set(MODULE_ID, SETTING_TABLE_COUNT, count ?? {});

/** The key a user answers under. */
export const keyOf = (/** @type {Person | null} */ user) => (user?.isGM ? JUDGE : user?.id ?? "");

/**
 * Put a question to the table, on the Judge's client. A question that already stands is shown again; a count that
 * stopped is over once another party, or another kind of rest, asks.
 * @param {Asked} asked
 * @returns {Promise<boolean>} false where a question or a count stands in the way
 */
export const askTable = (asked) => lane(async () => {
  const now = countNow();
  if (now?.phase === "asking" || now?.phase === "running") return false;
  if (now?.phase === "stopped") await kindOf(now).finish(now, 0);
  /** @type {Count} */
  const count = {
    ...asked, id: foundry.utils.randomID(), phase: "asking", startedAt: 0, from: time().worldTime, putAt: time().worldTime, legs: [], args: noted(asked), answers: { [asked.by]: "yes" },
  };
  await write(count);
  await startIfAgreed(count);
  return true;
});

/** What a feature holds of a question, with what it notes as the question is put. */
const noted = (/** @type {Asked} */ asked) => ({ ...asked.args, ...kinds.get(asked.kind)?.put?.(asked) });

/** @param {Count} count */
async function startIfAgreed(count) {
  if (count.phase === "asking" && agreed(count, kindOf(count).seats(count))) await start(count);
}

/** The count with what its feature says is left of it. */
const onItsWay = (/** @type {Count} */ count, /** @type {Partial<Way> | void} */ way) => (way?.args ? { ...count, args: way.args, seconds: passed(count) + (way.left ?? left(count)) } : count);

/**
 * What a count owes before it runs is done.
 * @param {Count} count
 */
async function begun(count) {
  try {
    return onItsWay(count, await kindOf(count).begin(count));
  } catch (error) {
    console.error(`${MODULE_ID} | what a count owes before it runs failed; the hours run`, error);
    return count;
  }
}

/** The count with the time the clock has moved since it was written, or up to a moment, as a leg of its own. */
const caughtUp = (/** @type {Count} */ count, to = time().worldTime) => {
  return to > count.from ? { ...count, legs: [...count.legs, { from: count.from, to }], from: to } : count;
};

/**
 * The count from where the world's clock stands now: hours another hand moved it by are the count's own where its kind says so, as far as it has any left.
 * @param {Count} count
 */
function movedAlong(count) {
  const now = time().worldTime;
  return { ...(kindOf(count).passes ? caughtUp(count, Math.min(now, count.from + left(count))) : count), from: now };
}

/**
 * An open question from where the world's clock stands now. Where its feature asks for other hours from here it is another
 * question once they end at another moment, or an hour has gone by since it was put: nobody has answered it, and a press for the old one does not count.
 * @param {Count} count
 * @returns {Count}
 */
function askedFromNow(count) {
  const now = time().worldTime;
  const next = { ...count, from: now };
  const anew = kindOf(count).anew?.(next) ?? null;
  if (anew === null) return next;
  const isSame = now + anew === count.from + left(count) && Math.abs(now - (count.putAt ?? count.from)) < SECONDS_PER_HOUR;
  return { ...next, seconds: passed(count) + anew, ...(isSame ? {} : { id: foundry.utils.randomID(), putAt: now, answers: {} }) };
}

/**
 * The record as it stands, once it has followed the world's clock.
 * @returns {Promise<Count | null>}
 */
async function followed() {
  const count = countNow();
  if (!count || count.from === time().worldTime || (count.phase !== "asking" && count.phase !== "running")) return count;
  if (count.phase === "running") {
    const next = movedAlong(count);
    await write(next);
    return next;
  }
  const late = kindOf(count).missed?.(count);
  const next = askedFromNow(late ? { ...count, args: late.args } : count);
  await write(next);
  await late?.act?.().catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | what a clock moved under the question owes failed; the question stands`, error);
  });
  return next;
}

/**
 * The hours of a stage are over: the feature takes it, and the next begins, unless something stops it here.
 * @param {Count} count
 */
async function reachStage(count) {
  const kind = kindOf(count);
  /** @type {Awaited<ReturnType<NonNullable<CountKind["reach"]>>>} */
  let way = { left: left(count), args: count.args, stops: true };
  moving = true;
  try {
    way = await kind.reach?.(count) ?? way;
  } catch (error) {
    console.error(`${MODULE_ID} | a stage of the count failed; it stops here`, error);
  } finally {
    moving = false;
  }
  const next = onItsWay(caughtUp(count), way);
  if (way.done) {
    await write(null);
    await kind.finish(next, 0);
  } else if (way.stops) {
    await write({ ...next, phase: "stopped", halted: "" });
    await kind.stopped(next);
  } else await write({ ...next, startedAt: time().serverTime });
}

/**
 * Throw what is owed, then let the hours run.
 * @param {Count} count
 */
async function start(count) {
  const ready = await begun(count);
  await write({ ...movedAlong(ready), phase: "running", startedAt: time().serverTime });
}

/**
 * Bring a running count to its end, or to a stop part of the way.
 * @param {Count} count
 * @param {number} seconds how much of it has passed
 * @param {string} [halted] the player who stopped it
 */
async function halt(count, seconds, halted = "") {
  if (seconds >= left(count)) {
    await write({ ...count, phase: "ending" });
    try {
      await kindOf(count).finish(count, left(count));
    } finally {
      if (countNow()) await write(null);
    }
    return;
  }
  const whole = Math.floor(seconds);
  const legs = whole > 0 ? [...count.legs, { from: count.from, to: count.from + whole }] : count.legs;
  const stood = { ...count, phase: /** @type {const} */ ("stopped"), legs, from: count.from + whole, halted };
  if (whole > 0) await advance(whole);
  await write(stood);
  await kindOf(stood).stopped(stood);
}

/**
 * How far a running count may be stopped at now: whole hours, and never past the moment it has to stop at. A stage is
 * passed whole or not at all.
 * @param {Count} count
 */
function stopSeconds(count) {
  if (kindOf(count).stage) return 0;
  const shown = shownSeconds(count, time().serverTime);
  const at = kindOf(count).stopsAt(count);
  const most = at === null ? Infinity : Math.max(0, at - count.from);
  return shown >= Math.min(most, left(count)) ? Math.min(most, left(count)) : Math.floor(shown / SECONDS_PER_HOUR) * SECONDS_PER_HOUR;
}

/** Stop the count if one runs, on the Judge's client. */
const stopNow = () => lane(async () => {
  const count = await followed();
  if (count?.phase === "running") await halt(count, stopSeconds(count));
});

/** Keep in this browser that the count was seen running now. */
const mark = (/** @type {Count} */ { id, legs }) => {
  localStorage.setItem(MARK, JSON.stringify({ id, legs: legs.length, at: time().serverTime }));
};

/** Whether another Judge is connected, whose client has kept the count while this one was away. */
const isKeptByAnother = () => [...game.users].some((user) => user.isGM && user.active && user.id !== game.user.id);

/** The server's time a count was last seen running at: this moment where another Judge keeps it, else what this browser holds. */
function lastSeen(/** @type {Count} */ count) {
  if (isKeptByAnother()) return time().serverTime;
  /** @type {unknown} */
  const kept = JSON.parse(localStorage.getItem(MARK) ?? "{}");
  const { id, legs, at } = /** @type {{id?: string, legs?: number, at?: number}} */ (kept);
  return id === count.id && legs === count.legs.length ? at ?? count.startedAt : count.startedAt;
}

/** A Judge's window that does not keep the count looks again each hour whether it has to: the one that did may close, or lose its connection. */
function watch(/** @type {Count} */ count) {
  if (game.users.activeGM && game.users.activeGM.id !== game.user.id) mark(count);
  timer = setTimeout(() => {
    if (keeps()) void resume();
    else plan();
  }, PACE);
}

/** The server's time a running count ends at, has to stop at, or is through its stage at. */
function endsAt(/** @type {Count} */ count) {
  const { stage, stopsAt } = kindOf(count);
  return Math.min(reachedAt(count, Math.max(stopsAt(count) ?? Infinity, count.from)), reachedAt(count, count.from + (stage?.(count) ?? left(count))));
}

/** Wake at the next hour, or at the moment the count ends or has to stop. */
function plan() {
  clearTimeout(timer);
  const count = countNow();
  if (count?.phase !== "running" || !game.user.isGM) return;
  if (!keeps()) {
    watch(count);
    return;
  }
  const now = time().serverTime;
  mark(count);
  timer = setTimeout(() => {
    void lane(async () => {
      const running = keeps() ? await followed() : countNow();
      if (running?.phase !== "running" || running.id !== count.id) return;
      if (!keeps() || time().serverTime < endsAt(running)) plan();
      else if (kindOf(running).stage) await reachStage(running);
      else await halt(running, stopSeconds(running));
    });
  }, Math.max(0, Math.min(PACE, endsAt(count) - now)));
}

/**
 * A Judge is back to a count that ran without one: it goes on from the hour it was at.
 * @param {boolean} [fresh] the Judge's page has just loaded: which of the seat's windows keeps the count is settled first,
 *   and every press waits behind that, so none reads the hours the page was away as passed
 */
const resume = (fresh = false) => lane(async () => {
  if (fresh) await automationSettled();
  held.at = 0;
  const count = countNow();
  // Whoever was writing the end is gone: in this lane it would be over.
  if (count?.phase === "ending" && keeps()) await write(null);
  if (count?.phase !== "running" || !keeps()) {
    plan();
    return;
  }
  const known = lastSeen(count);
  const now = time().serverTime;
  if (fresh && time().worldTime > count.from) await write({ ...await begun(kindOf(count).passes ? movedAlong(count) : caughtUp(count)), startedAt: now });
  else if (fresh || now - known > PACE * 2) await write({ ...count, startedAt: count.startedAt + now - known });
  else plan();
});

/** A Judge's page has loaded: its screen stands at the hour the count was at, until the count is set going again. */
function comeBack() {
  const count = countNow();
  if (count?.phase === "running" && game.user.isGM) Object.assign(held, { startedAt: count.startedAt, at: lastSeen(count), back: 0 });
  pane.draw?.(count);
  if (game.user.isGM) void resume(true);
}

/**
 * What a client asks of the count: `op`, and for a question what the feature needs.
 * @typedef {{op?: string, id?: string, kind?: string, what?: unknown, hours?: unknown, at?: unknown, requestUserId?: string | null}} Press
 */

/**
 * Presses only a Judge makes.
 * @type {Record<string, (count: Count, press: Press) => Promise<unknown>>}
 */
const JUDGE_PRESSES = {
  async hours(count, { hours }) {
    const said = numOrNull(hours);
    if (count.phase === "asking" && said !== null && said > 0 && said <= MOST_HOURS) {
      const seconds = Math.round(said * SECONDS_PER_HOUR);
      await write({ ...onItsWay({ ...count, seconds: passed(count) + seconds }, kindOf(count).hours?.(count, seconds)), putAt: time().worldTime, answers: {} });
    }
  },
  async start(count) {
    if (count.phase === "asking" && left(count) > 0) await start(count);
  },
  async moveStop(count, { at }) {
    const said = numOrNull(at);
    if (count.phase === "running" && said !== null) await kindOf(count).moveStop(count, said);
    plan();
  },
  async end(count) {
    if (count.phase !== "stopped") return;
    await write(null);
    await kindOf(count).finish(count, 0);
  },
};

/**
 * Presses anybody who was asked makes.
 * @type {Record<string, (count: Count, key: string) => Promise<unknown>>}
 */
const PRESSES = {
  async yes(count, key) {
    if (count.phase !== "asking") return;
    const next = { ...count, answers: { ...count.answers, [key]: /** @type {const} */ ("yes") } };
    await write(next);
    await startIfAgreed(next);
  },
  async no(count, key) {
    if (count.phase === "asking") await write({ ...count, answers: { ...count.answers, [key]: "no" } });
  },
  /** The question is taken back by whoever put it, or by a Judge; hours that have passed stay as a stop. */
  async withdraw(count, key) {
    if (count.phase !== "asking" || (key !== JUDGE && key !== count.by)) return;
    await write(count.legs.length > 0 ? { ...count, phase: "stopped" } : null);
  },
  async stop(count, key) {
    if (count.phase === "running") await halt(count, stopSeconds(count), key === JUDGE ? "" : game.users.get(key)?.name ?? "");
  },
  async more(count, key) {
    if (count.phase !== "stopped") return;
    const next = { ...count, phase: /** @type {const} */ ("asking"), by: key, who: "", seconds: passed(count) + kindOf(count).rest(count), from: time().worldTime, putAt: time().worldTime, args: noted(count), answers: { [key]: /** @type {const} */ ("yes") } };
    await write(next);
    await startIfAgreed(next);
  },
};

/**
 * One press, on the Judge's client. A press for a count that is over does nothing.
 * @param {Press} press
 */
async function onPress(press) {
  const user = /** @type {Person | undefined} */ (/** @type {unknown} */ (press.requestUserId ? game.users.get(press.requestUserId) : game.user));
  if (!user || !game.user.isGM) return false;
  if (/** @type {{ready?: boolean}} */ (game).ready === false) await loaded.promise;
  if (press.op === "ask") {
    const asked = await kinds.get(press.kind ?? "")?.open(press.what, user);
    return asked && asked.seconds <= MOST_HOURS * SECONDS_PER_HOUR ? askTable(asked) : false;
  }
  return lane(async () => {
    const met = countNow()?.id;
    const count = await followed();
    const op = press.op ?? "";
    // What only the Judge says holds for a question the clock changed under the press; an answer does not.
    if (!count || press.id !== (Object.hasOwn(JUDGE_PRESSES, op) ? met : count.id)) return false;
    const key = keyOf(user);
    if (Object.hasOwn(JUDGE_PRESSES, op)) {
      if (user.isGM) await JUDGE_PRESSES[op]?.(count, press);
    } else if (Object.hasOwn(PRESSES, op) && (user.isGM || askedKeys(kindOf(count).seats(count), count.by).includes(key))) await PRESSES[op]?.(count, key);
    return true;
  });
}

/**
 * Send a press to the Judge's client.
 * @param {Press} press
 */
export const pressCount = (press) => executeAsGM(HANDLER, press);

/** Whether a count stands, said to whoever asks for another; a stopped one of the same kind and party is shown again instead. */
export function countInTheWay(/** @type {string | null} */ party, /** @type {string} */ kind) {
  const count = countNow();
  if (!count || (count.phase === "stopped" && (count.kind !== kind || count.party !== party || time().worldTime !== count.from))) return null;
  notifyGuidance("info", game.i18n.localize(`${LANG_PREFIX}.tableCount.stands`));
  return count;
}

/**
 * This client's window (`apps/table-count-app.mjs`), handed over as the record is registered.
 * @type {{draw?: (count: Count | null) => void, show?: () => void}}
 */
const pane = {};

/** Show the window again on a client that put it away. */
export const showCount = () => {
  pane.show?.();
};

/**
 * Register the record. At `init`.
 * @param {typeof pane} its the window: drawn anew from the record, or shown again
 */
export function registerTableCount(its) {
  Object.assign(pane, its);
  store().register(MODULE_ID, SETTING_TABLE_COUNT, {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => {
      plan();
      pane.draw?.(countNow());
    },
  });
  registerHandler(HANDLER, (press) => onPress(/** @type {Press} */ (press ?? {})));
  Hooks.once("ready", unswitched(() => {
    comeBack();
    loaded.resolve(null);
  }));
  Hooks.on("userConnected", unswitched(() => {
    pane.draw?.(countNow());
    if (!keeps()) return;
    void lane(async () => {
      const count = await followed();
      if (count) await startIfAgreed(count);
    });
    void resume();
  }));
  Hooks.on("updateWorldTime", unswitched(() => {
    if (moving || !keeps()) return;
    // The end's own move: the windows go with it, not once every card of the end is written.
    if (countNow()?.phase === "ending") void write(null);
    else void lane(followed);
  }));
  Hooks.on("pauseGame", unswitched((/** @type {boolean} */ paused) => {
    if (paused && keeps()) void stopNow();
  }));
  Hooks.on("updateCombat", unswitched((/** @type {Combat.Implementation} */ _combat, /** @type {object} */ changes) => {
    if (/** @type {{round?: number}} */ (changes).round === 1 && keeps()) void stopNow();
  }));
}
