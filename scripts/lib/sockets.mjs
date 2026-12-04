/* global game, Hooks, socketlib, ui */
/**
 * The module's ONE cross-client transport: one socketlib registration, one
 * handler registry that throws on a duplicate name (the collision has no
 * other tripwire), and one native fallback channel. socketlib is a `requires`
 * in module.json, so the fallback is belt-and-suspenders; only fire-and-forget
 * actions can use it — a result-bearing call needs the socketlib path. The
 * channel also carries the seat election (`automation-client.mjs`), which
 * decides which window of the GM's seat answers a relayed request.
 */
import { MODULE_ID } from "./constants.mjs";
import { automationSettled, isLeadClient, joinSeatElection } from "./automation-client.mjs";
import { isPrimaryGM } from "./util.mjs";

const CHANNEL = `module.${MODULE_ID}`;
const handlers = new Map();
const broadcasts = new Set();
let socket = null;

/** The socketlib socket, or null before `socketlib.ready` / without socketlib. */
export function getSocket() {
  return socket;
}

/**
 * Runs a handler for a call another client sent. An object payload's
 * `requestUserId` is replaced with the sender Foundry's server attested: null
 * for a GM, the sender's id for anyone else — the shape a seat's own dispatch
 * passes. A handler authorizes on who sent the call, never on what the payload
 * claims; a call from no known user does not run.
 * @param {Function} fn      The registered handler.
 * @param {string} senderId  The user id the server stamped on the message.
 * @param {Array} args       The call's arguments as sent.
 */
export function runRelayed(fn, senderId, args) {
  const sender = game.users.get(senderId);
  if (!sender) return undefined;
  const [payload, ...rest] = args;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    return fn({ ...payload, requestUserId: sender.isGM ? null : sender.id }, ...rest);
  }
  return fn(...args);
}

/**
 * Does the Judge declare this act? Authority is the declaring user's, never
 * the executing client's: a player's request relayed to a GM's seat carries
 * that player's id (`runRelayed`) and stays a player's, and a GM's own carries
 * none. A surface the Judge acts through passes the answer to the gate it
 * would otherwise meet; a sweep no user declared passes nothing.
 * @param {string|null} [requestUserId]  The relayed sender, as `runRelayed` stamps it.
 */
export const judgeDeclares = (requestUserId = null) => !requestUserId && !!game.user?.isGM;

/**
 * The user a relayed write acts for: the sender `runRelayed` stamped, else this
 * client's own user (a press made here). Undefined for an id no user holds.
 * @param {string|null} [requestUserId]  The relayed sender, as `runRelayed` stamps it.
 */
export const requesterOf = (requestUserId = null) => (requestUserId ? game.users.get(requestUserId) : game.user);

/**
 * Does the user who sent a relayed call own every one of these documents
 * (Foundry's OWNER test; a GM passes it)? A call from a GM's seat carries no
 * sender and passes; a sender no user holds does not.
 * @param {string|null} requestUserId  The relayed sender, as `runRelayed` stamps it.
 * @param {...Document} documents      The documents the call writes; a missing one fails the test.
 */
export function senderOwns(requestUserId, ...documents) {
  if (!requestUserId) return true;
  const user = game.users.get(requestUserId);
  return !!user && documents.every((doc) => doc?.testUserPermission?.(user, "OWNER"));
}

/**
 * What a window that does not lead its seat answers a relayed request with: a
 * promise that never settles, so socketlib sends nothing and the requester
 * takes the lead's answer. Never a throw, which socketlib would send back.
 */
const unanswered = () => new Promise(() => {});

/**
 * socketlib binds `this.socketdata.userId` to the attested sender, locally too.
 * A request another window sent runs on the window its seat elected; one still
 * joining waits to learn whether that is itself. A call this window made, and a
 * broadcast, run here.
 */
const viaSocketlib = (name, fn) =>
  function relayed(...args) {
    const senderId = this?.socketdata?.userId;
    if (broadcasts.has(name) || senderId === game.user?.id) return runRelayed(fn, senderId, args);
    return automationSettled().then(() => (isLeadClient() ? runRelayed(fn, senderId, args) : unanswered()));
  };

/**
 * Register a named handler. Safe at import time (queued until the socket is
 * up). Handler names share one module-wide registry — a duplicate is a
 * programming error and throws rather than silently rebinding. A relayed call
 * reaches the handler through `runRelayed`.
 * @param {string} name  Unique handler name.
 * @param {Function} fn  Handler; its return value reaches socketlib callers.
 * @param {{broadcast?: boolean}} [o]  `broadcast` for a handler sent to every
 *   window (`executeForEveryone` / `executeForOthers`), which every window
 *   runs; a request runs on the GM seat's elected window alone.
 */
export function registerHandler(name, fn, { broadcast = false } = {}) {
  if (handlers.has(name)) {
    throw new Error(`${MODULE_ID} | socket handler "${name}" registered twice — one module, one handler namespace`);
  }
  handlers.set(name, fn);
  if (broadcast) broadcasts.add(name);
  if (socket) socket.register(name, viaSocketlib(name, fn));
}

Hooks.once("socketlib.ready", () => {
  socket = socketlib.registerModule(MODULE_ID);
  for (const [name, fn] of handlers) socket.register(name, viaSocketlib(name, fn));
});

/**
 * Does the GM who runs the world's writes sit on another client? True while a
 * GM is connected (Foundry's `game.users.activeGM`) and is not this user. With
 * no GM connected a seat that may write does so here. The one reading of
 * "which Judge window writes"; `executeAsGM` is built on it.
 * @returns {boolean}
 */
export function writerElsewhere() {
  const gm = game.users?.activeGM;
  return !!gm && gm.id !== game.user?.id;
}

/**
 * Run an action on the active GM's client, the one chooser of where a GM-side
 * write runs. A Player's seat sends it to the active GM through socketlib. A GM
 * who is the active GM runs it here. A GM who is not asks the active GM by user
 * (`executeAsUser`), so two Judges' presses write on one window, in order, and
 * the handler sees the second Judge as a GM sender (`runRelayed`: no
 * `requestUserId`); a payload that must name the presser carries it itself. A
 * second Judge's call needs socketlib for the answer: with none, or with the
 * active GM's window not answering, the result is undefined and nothing ran
 * twice.
 * @returns {Promise<*>} the handler result on the socketlib path; resolves on
 * dispatch (without a result) on the native fallback.
 */
export async function executeAsGM(action, payload) {
  if (game.user.isGM) {
    if (writerElsewhere()) return executeAsUser(action, game.users.activeGM.id, payload);
    const handler = handlers.get(action);
    if (handler) return handler(payload);
    return;
  }
  if (!game.users.activeGM) {
    ui.notifications.warn(game.i18n.localize("ACKS-LIB.socket.noGm"));
    return;
  }
  if (socket) return socket.executeAsGM(action, payload);
  game.socket.emit(CHANNEL, { action, payload });
}

/**
 * `executeAsGM` for a press that answers `{ok, reason}`: a GM seat runs `here(payload)`
 * on its own window when one is given, and a relay that came back with no answer
 * (no GM connected, or the active GM's window silent) is the refusal `relay`.
 * @param {string} action   The registered handler's name.
 * @param {*} payload
 * @param {(payload: *) => Promise<*>} [here] The handler's body, for a GM seat to run itself.
 * @returns {Promise<*>}
 */
export async function relayToGM(action, payload, here = null) {
  if (here && game.user.isGM) return here(payload);
  return (await executeAsGM(action, payload)) ?? { ok: false, reason: "relay" };
}

/**
 * `executeAsGM` for a seat that writes what Foundry lets it write and asks the
 * active GM only for the rest: a GM seat never asks, and no GM connected is
 * `none` with no notice, where `executeAsGM` would warn the seat. The caller
 * reads the answer as its own default (a record left listed, a write reported
 * as not made).
 * @param {string} action   The registered handler's name.
 * @param {*} payload
 * @param {*} [none]        What a GM seat, or a world with no GM connected, answers (undefined when omitted).
 * @returns {Promise<*>}
 */
export async function askActiveGM(action, payload, none) {
  if (game.user.isGM || !game.users.activeGM) return none;
  return executeAsGM(action, payload);
}

/**
 * Ask one user's client a question and take its answer: a window that has to
 * reach the person a request came from, not the Judge's seat. Runs locally when
 * the user is this client's own. The call reaches the user's own lead window
 * (`viaSocketlib`: a seat's election is per user, so a player's single window
 * leads its seat, and a second window of theirs stays silent). A user who is
 * not connected, a missing socketlib (the native fallback carries no result), an
 * unregistered handler or a throw in either client all answer undefined, which
 * the caller reads as its default. On the remote path an object payload's
 * `requestUserId` is stamped by `runRelayed`, so a payload never carries it.
 * @param {string} action   The registered handler's name.
 * @param {string} userId   The user whose client answers.
 * @param {*} [payload]
 * @returns {Promise<*>} The handler's result, or undefined.
 */
export async function executeAsUser(action, userId, payload) {
  try {
    if (!userId) return undefined;
    if (userId === game.user?.id) return await handlers.get(action)?.(payload);
    if (!socket || !game.users?.get(userId)?.active) return undefined;
    return await socket.executeAsUser(action, userId, payload);
  } catch (err) {
    console.error(`${MODULE_ID} | socket action ${action} as ${userId} failed`, err);
    return undefined;
  }
}

// This window joins its seat's election on the module's channel. At `ready`,
// not before: the events a page receives while it loads are replayed to it
// just before `ready`, and a window that led before then would answer for
// events the seat's lead already handled.
Hooks.once("ready", () => joinSeatElection({ channel: CHANNEL }));

// Native-channel fallback listener: wired only when socketlib never came up.
// A context with neither socketlib nor a native socket is headless. The
// server passes the sender's id as the second argument.
Hooks.once("ready", () => {
  if (socket || typeof game.socket?.on !== "function") return;
  game.socket.on(CHANNEL, async ({ action, payload } = {}, senderId) => {
    // One window runs a request: the active GM's elected one.
    if (!action) return;
    await automationSettled();
    if (!isPrimaryGM()) return;
    const handler = handlers.get(action);
    if (!handler) return;
    try {
      await runRelayed(handler, senderId, [payload]);
    } catch (err) {
      console.error(`${MODULE_ID} | socket action ${action} failed`, err);
    }
  });
});
