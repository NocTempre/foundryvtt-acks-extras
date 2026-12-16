// @ts-check
/**
 * Which window of a seat automates: the Foundry-free half.
 *
 * Every window joined on one user hears every hook, so a seat with two
 * windows open elects one of them. The windows talk over a channel that
 * delivers each message to every window of the seat, the sender's own
 * included, in the one order the server handles messages in — the order every
 * document event reaches them in too. The lead is the window the LAST claim
 * named, applied by every window in the one handler that reads it, so for any
 * event the server broadcasts the seat's windows agree which claim came
 * before it. No timer decides who leads; timers decide only how soon a
 * missing lead is replaced, and a spurious claim moves the lead without ever
 * making two.
 *
 * Messages are `{op, from}`, `from` the sending window's id:
 * - `hello` — a window joining. The lead answers `here`. Sent by the window
 *   believed to lead, it means that window left the lead (a reconnect), so a
 *   follower claims.
 * - `here` — the lead answering a `hello` or a `ping`. It names the lead to a
 *   window that has heard no claim, and proves the lead alive to a follower
 *   that believes it leads; it never changes a lead already known.
 * - `claim` — the only message that changes the lead.
 * - `ping` — a follower asking whether the lead is alive.
 * - `bye` — the lead's page unloading. It changes nothing by itself: a
 *   follower hearing it claims, and a cancelled unload needs no repair.
 */

/** How long a joining window waits for a lead, and how a follower watches it, in ms. */
export const SEAT_TIMINGS = Object.freeze({ joinWaitMs: 3000, pingEveryMs: 15_000, pingWaitMs: 5000 });

/** The election's message ops. */
export const SEAT_OPS = Object.freeze({ HELLO: "hello", HERE: "here", CLAIM: "claim", PING: "ping", BYE: "bye" });

const { HELLO, HERE, CLAIM, PING, BYE } = SEAT_OPS;

/**
 * A timer a schedule hands back, as `setTimeout` makes one.
 *
 * @typedef {ReturnType<typeof setTimeout>} Timer
 */

/**
 * One election message: the op, and the id of the window that sent it.
 *
 * @typedef {{ op?: string, from?: string }} SeatMessage
 */

/**
 * What a window believes of its seat, for a diagnostic read.
 *
 * @typedef {{ selfId: string, lead: string | null, joined: boolean, isLead: boolean, settled: boolean }} SeatCensus
 */

/**
 * What one window knows of its seat's election.
 *
 * @typedef {object} SeatState
 * @property {boolean} joined
 * @property {string | null} lead
 * @property {boolean} claiming
 * @property {boolean} heard
 * @property {boolean} byeSent
 * @property {Timer | null} joinTimer
 * @property {Timer | null} pingTimer
 * @property {Timer | null} waitTimer
 * @property {boolean} isSettled
 * @property {((led: boolean) => void) | null} resolveSettled
 */

/**
 * One window's election: its state and the means it sends and times with.
 *
 * @typedef {object} Seat
 * @property {string} selfId
 * @property {(op: string) => boolean} send
 * @property {(run: () => void, ms: number) => Timer} schedule
 * @property {(timer: Timer) => void} cancel
 * @property {{joinWaitMs: number, pingEveryMs: number, pingWaitMs: number}} timings
 * @property {SeatState} state
 */

/**
 * Cancel a timer, and answer the null that replaces it.
 *
 * @param {Seat} seat
 * @param {Timer | null} timer
 * @returns {null}
 */
function stop({ cancel }, timer) {
  if (timer !== null) cancel(timer);
  return null;
}

/**
 * Cancel the join, ping and wait timers.
 *
 * @param {Seat} seat
 */
function stopTimers(seat) {
  const { state } = seat;
  state.joinTimer = stop(seat, state.joinTimer);
  state.pingTimer = stop(seat, state.pingTimer);
  state.waitTimer = stop(seat, state.waitTimer);
}

/**
 * Resolve `settled` once, with whether this window leads.
 *
 * @param {Seat} seat
 */
function settle({ state, selfId }) {
  if (state.isSettled) return;
  state.isSettled = true;
  state.resolveSettled?.(state.lead === selfId);
}

/**
 * Ask the seat to name this window its lead.
 *
 * @param {Seat} seat
 */
function claim({ state, send }) {
  if (!state.joined || state.claiming) return;
  state.claiming = send(CLAIM);
}

/**
 * A follower's watch on the lead. The lead runs none: it answers from the
 * message handler, so a timer throttled in a background tab cannot unseat it.
 *
 * @param {Seat} seat
 */
function watch(seat) {
  const { state, send, schedule, timings, selfId } = seat;
  if (state.pingTimer !== null || state.waitTimer !== null) return;
  state.pingTimer = schedule(function tick() {
    state.pingTimer = null;
    if (!state.joined || state.lead === selfId) return;
    const asked = state.lead;
    state.heard = false;
    if (send(PING)) {
      state.waitTimer = schedule(() => {
        state.waitTimer = null;
        if (state.joined && state.lead === asked && !state.heard) claim(seat);
        else watch(seat);
      }, timings.pingWaitMs);
    } else {
      state.pingTimer = schedule(tick, timings.pingEveryMs);
    }
  }, timings.pingEveryMs);
}

/**
 * Follow the lead a `here` named.
 *
 * @param {Seat} seat
 * @param {string} id
 */
function follow(seat, id) {
  const { state } = seat;
  state.lead = id;
  state.joinTimer = stop(seat, state.joinTimer);
  watch(seat);
  settle(seat);
}

/**
 * Take a claim as the lead: this window's own ends its claiming, another's starts a watch.
 *
 * @param {Seat} seat
 * @param {string} from
 */
function applyClaim(seat, from) {
  const { state, selfId } = seat;
  state.lead = from;
  state.joinTimer = stop(seat, state.joinTimer);
  if (from === selfId) {
    state.claiming = false;
    state.byeSent = false;
    state.pingTimer = stop(seat, state.pingTimer);
    state.waitTimer = stop(seat, state.waitTimer);
  } else {
    watch(seat);
  }
  settle(seat);
}

/**
 * A window joining: the lead answers `here`, and a follower claims when the lead itself rejoins.
 *
 * @param {Seat} seat
 * @param {string} from
 */
function onHello(seat, from) {
  const { state, selfId, send } = seat;
  if (from === selfId) return;
  if (state.lead === selfId) {
    send(HERE);
  } else if (from === state.lead) {
    state.lead = null;
    claim(seat);
  }
}

/**
 * Apply one message from a window of this seat (this window's own included).
 *
 * @param {Seat} seat
 * @param {SeatMessage} message
 */
function receive(seat, { op, from }) {
  const { state, selfId, send } = seat;
  if (!state.joined || typeof from !== "string" || !from) return;
  switch (op) {
    case CLAIM:
      applyClaim(seat, from);
      return;
    case HELLO:
      onHello(seat, from);
      return;
    case PING:
      if (from !== selfId && state.lead === selfId) send(HERE);
      return;
    case HERE:
      if (from === selfId) return;
      if (from === state.lead) state.heard = true;
      else if (state.lead === null && !state.claiming) follow(seat, from);
      return;
    case BYE:
      if (from !== selfId && from === state.lead) claim(seat);
      break;
    default:
      break;
  }
}

/**
 * One window's part in its seat's election. Nothing happens until `join`.
 *
 * @param {object} o
 * @param {string} o.selfId  this window's id, unique to the page load
 * @param {(op: string) => boolean} o.send  sends `{op, from: selfId}` to every
 *   window of the seat, this one included; false when nothing could be sent
 * @param {(run: () => void, ms: number) => Timer} [o.schedule]  `setTimeout`'s shape
 * @param {(timer: Timer) => void} [o.cancel]  `clearTimeout`'s shape
 * @param {{joinWaitMs: number, pingEveryMs: number, pingWaitMs: number}} [o.timings]
 * @returns {{join: () => void, receive: (message?: SeatMessage) => void, disconnected: () => void, leave: () => void,
 *   isLead: () => boolean, census: () => SeatCensus, settled: Promise<boolean>}}
 *   `settled` resolves once, with whether this window led when it first knew
 *   who leads.
 */
export function createSeatElection({ selfId, send, schedule = setTimeout, cancel = clearTimeout, timings = SEAT_TIMINGS }) {
  /** @type {SeatState} */
  const state = { joined: false, lead: null, claiming: false, heard: false, byeSent: false, joinTimer: null, pingTimer: null, waitTimer: null, isSettled: false, resolveSettled: null };
  /** @type {Seat} */
  const seat = { selfId, send, schedule, cancel, timings, state };
  /** @type {Promise<boolean>} */
  const settled = new Promise((resolve) => {
    state.resolveSettled = resolve;
  });

  return {
    settled,

    /** Joins (or rejoins) the seat: no lead is known until a claim or an answer names one. */
    join() {
      stopTimers(seat);
      state.joined = true;
      state.lead = null;
      state.claiming = false;
      if (!send(HELLO)) return;
      state.joinTimer = schedule(() => {
        state.joinTimer = null;
        if (state.joined && state.lead === null) claim(seat);
      }, timings.joinWaitMs);
    },

    /** One message from a window of this seat (this window's own included). */
    receive(message = {}) {
      receive(seat, message);
    },

    /** The connection dropped: this window leads no longer and waits to rejoin. */
    disconnected() {
      stopTimers(seat);
      state.joined = false;
      state.lead = null;
      state.claiming = false;
    },

    /** The page is unloading: the lead says so, once, and changes nothing else. */
    leave() {
      if (!state.joined || state.lead !== selfId || state.byeSent) return;
      state.byeSent = send(BYE);
    },

    /** Whether this window is the one its seat elected. */
    isLead: () => state.joined && state.lead === selfId,

    /** What this window believes, for a diagnostic read. */
    census: () => ({ selfId, lead: state.lead, joined: state.joined, isLead: state.joined && state.lead === selfId, settled: state.isSettled }),
  };
}
