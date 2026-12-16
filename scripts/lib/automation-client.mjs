// @ts-check
/* global game, foundry, window */
/**
 * This window's part in its seat's election (`automation-client-logic.mjs`):
 * the one answer to "does THIS window run the automation?". Core elects a
 * user, and every window joined on that user hears every hook; this elects
 * one window per user. `util.mjs`'s `isPrimaryGM` composes it with core's
 * choice of user, and `sockets.mjs` joins it at `ready` over the module's
 * channel. Nothing here touches Foundry until it is called, so it is safe to
 * import from anywhere.
 */
import { createSeatElection } from "./automation-client-logic.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {ReturnType<typeof createSeatElection>} SeatElection */

/** The envelope key on the module's channel, beside the broadcast envelope (`broadcast`). */
const SEAT_KEY = "seatElection";

/** @type {SeatElection | null} */
let election = null;
/** @type {(() => void) | null} */
let resolveJoined = null;
/** @type {Promise<void>} */
const joined = new Promise((resolve) => {
  resolveJoined = resolve;
});

/**
 * The game's socket, absent in a context with none.
 * @returns {typeof game.socket | null | undefined}
 */
function gameSocket() {
  return typeof game === "undefined" ? null : game.socket;
}

/** A context with no socket listener is headless (the offline suites), and leads. */
const headless = () => typeof gameSocket()?.on !== "function";

/**
 * Whether this window runs its seat's automation. False while it is still joining.
 * @returns {boolean}
 */
export const isLeadClient = () => (election ? election.isLead() : headless());

/**
 * Resolves once this window knows who leads its seat, at once where headless.
 * Work a local trigger starts (`ready`, `canvasReady`) awaits it; a window
 * that never joins (a view other than the game) never resolves it.
 * @returns {Promise<void>}
 */
export const automationSettled = () => (election || !headless() ? joined : Promise.resolve());

/**
 * This window's view of its seat's election, for a diagnostic read; null before it joined.
 * @returns {ReturnType<SeatElection["census"]> | null}
 */
export const automationCensus = () => election?.census() ?? null;

/**
 * Joins this window to its seat's election, once. Messages go to the seat's
 * own sockets only (`recipients`), which the server delivers to every one of
 * them, this window's included, in its order of handling.
 * @param {{channel: string}} o  the module's socket event name
 */
export function joinSeatElection({ channel }) {
  const socket = gameSocket();
  if (election || !socket || headless() || game.view !== "game") return;
  const selfId = foundry.utils.randomID();
  const own = createSeatElection({
    selfId,
    send: (op) => {
      // socket.io queues an emit made while disconnected and delivers it on
      // reconnecting, on state that is stale by then.
      if (!socket.connected) return false;
      socket.emit(channel, { [SEAT_KEY]: { op, from: selfId } }, { recipients: [game.user.id] });
      return true;
    },
  });
  election = own;
  void own.settled.then(() => resolveJoined?.());
  socket.on(channel, (/** @type {unknown} */ message, /** @type {string} */ senderId) => {
    const seat = isRecord(message) ? message[SEAT_KEY] : null;
    if (isRecord(seat) && senderId === game.user.id) own.receive(/** @type {import("./automation-client-logic.mjs").SeatMessage} */ (seat));
  });
  const leave = () => {
    own.leave();
  };
  socket.on("disconnect", () => {
    own.disconnected();
  });
  socket.on("connect", () => {
    sayByeOnClose(socket, leave);
    own.join();
  });
  // The listener is the path for a socket that does not close on unload.
  window.addEventListener("beforeunload", leave);
  sayByeOnClose(socket, leave);
  own.join();
}

/** @typedef {NonNullable<typeof game.socket>} GameSocket */

/**
 * The connection's engine, which does not exist before the socket first opens.
 * @param {GameSocket} socket
 * @returns {GameSocket["io"]["engine"] | undefined}
 */
function engineOf(socket) {
  return socket.io.engine;
}

/**
 * The connection's transport, absent while the engine has none.
 * @param {GameSocket} socket
 * @returns {GameSocket["io"]["engine"]["transport"] | undefined}
 */
function transportOf(socket) {
  return engineOf(socket)?.transport;
}

/**
 * The transports already wrapped.
 * @type {WeakSet<object>}
 */
const byeOnClose = new WeakSet();

/**
 * Sends the bye from the connection's own `close`. socket.io closes the
 * transport from a `beforeunload` listener its first connection added before
 * any module loaded, and a window runs its listeners in the order they were
 * added, capture phase or not, so a bye sent from a listener of this module's
 * lands in the buffer of a closed transport. Each connection's transport is
 * wrapped as it opens; a transport with no `close` is left alone, and its
 * lead's departure is found by a follower's ping.
 * @param {GameSocket} socket
 * @param {() => void} leave
 */
function sayByeOnClose(socket, leave) {
  const transport = transportOf(socket);
  if (!transport || typeof transport.close !== "function" || byeOnClose.has(transport)) return;
  const original = transport.close;
  transport.close = function close(...args) {
    leave();
    return original.apply(this, args);
  };
  byeOnClose.add(transport);
}
