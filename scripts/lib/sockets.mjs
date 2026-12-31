// @ts-check
/* global game, Hooks, CONFIG */
/**
 * The module's ONE cross-client transport. A request to a GM's seat or to one
 * user is a Foundry user query (`User#query`): each handler registered here is
 * its own `CONFIG.queries` entry, named `acks-extras.<handler name>` because
 * core reserves the unprefixed names. A broadcast travels as a plain event on
 * the module's channel. One handler registry throws on a duplicate name (the
 * collision has no other tripwire). The channel also carries the seat election
 * (`automation-client.mjs`), which decides which window of a user's seat answers
 * a query.
 */
import { MODULE_ID } from "./constants.mjs";
import { automationSettled, isLeadClient, joinSeatElection } from "./automation-client.mjs";
import { joinGoodsTurns } from "./goods-turn.mjs";
import { notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";

/**
 * A registered handler. Declared as a method so a handler typed for its own
 * payload is accepted, and the wire calls it with what arrived.
 * @typedef {{ handle(payload?: unknown, ...rest: unknown[]): unknown }["handle"]} SocketHandler
 */

/** @typedef {(data: unknown, context: {user: {id: string}}) => Promise<unknown>} QueryEntry  A `CONFIG.queries` entry: the call's data and the sender Foundry attested. */

/** @typedef {{query(name: string, data: {payload: unknown}): Promise<unknown>}} AskableUser  A user's `query`, whose name Foundry's types limit to core's own two entries. */

/** @typedef {{testUserPermission?(user: User.Stored, permission: "OWNER"): boolean} | null | undefined} OwnableDoc  A document that can tell whether a user owns it. */

const CHANNEL = `module.${MODULE_ID}`;
/** @type {Map<string, SocketHandler>} */
const handlers = new Map();
/** @type {Set<string>} */
const broadcasts = new Set();
/** @type {Set<string>} */
const queryNames = new Set();

/**
 * The game as far as it is built: a part is absent in a headless context.
 * @returns {Partial<typeof game>}
 */
const gameParts = () => game;

/**
 * The `CONFIG.queries` key for a handler: its name under the module's prefix, once.
 * @param {string} name
 */
const queryName = (name) => (name.startsWith(`${MODULE_ID}.`) ? name : `${MODULE_ID}.${name}`);

/**
 * The `CONFIG.queries` registry, absent where Foundry is not loaded (offline tooling imports this file).
 * @returns {Record<string, QueryEntry> | undefined}
 */
function queryRegistry() {
  return typeof CONFIG === "undefined" ? undefined : /** @type {Record<string, QueryEntry> | undefined} */ (CONFIG.queries);
}

/**
 * The players whose requests this window is working on, one entry a request.
 * @type {string[]}
 */
const serving = [];

/**
 * The players a request of whose is being worked on here: a card made meanwhile
 * may be a player's own act and not this seat's.
 * @returns {readonly string[]}
 */
export const servedPlayers = () => serving;

/**
 * Run a player's request with the player listed (`servedPlayers`) until it settles.
 * @param {string} userId
 * @param {() => unknown} run
 * @returns {unknown}
 */
function serve(userId, run) {
  serving.push(userId);
  const done = () => {
    serving.splice(serving.indexOf(userId), 1);
  };
  try {
    const answer = run();
    if (answer instanceof Promise) return answer.finally(done);
    done();
    return answer;
  } catch (error) {
    done();
    throw error;
  }
}

/**
 * Runs a handler for a call another client sent. An object payload's
 * `requestUserId` is replaced with the sender Foundry's server attested: null
 * for a GM, the sender's id for anyone else — the shape a seat's own dispatch
 * passes. A handler authorizes on who sent the call, never on what the payload
 * claims; a call from no known user does not run.
 * @param {SocketHandler} fn      The registered handler.
 * @param {string} senderId  The user id the server stamped on the message.
 * @param {readonly unknown[]} args       The call's arguments as sent.
 * @returns {unknown}
 */
export function runRelayed(fn, senderId, args) {
  const sender = game.users.get(senderId);
  if (!sender) return undefined;
  const [payload, ...rest] = args;
  const stamped = isRecord(payload) ? [{ ...payload, requestUserId: sender.isGM ? null : sender.id }, ...rest] : args;
  return sender.isGM ? fn(...stamped) : serve(sender.id, () => fn(...stamped));
}

/**
 * Does the Judge declare this act? Authority is the declaring user's, never
 * the executing client's: a player's request relayed to a GM's seat carries
 * that player's id (`runRelayed`) and stays a player's, and a GM's own carries
 * none. A surface the Judge acts through passes the answer to the gate it
 * would otherwise meet; a sweep no user declared passes nothing.
 * @param {string|null} [requestUserId]  The relayed sender, as `runRelayed` stamps it.
 * @returns {boolean}
 */
export const judgeDeclares = (requestUserId = null) => !requestUserId && gameParts().user?.isGM === true;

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
 * @param {...OwnableDoc} documents      The documents the call writes; a missing one fails the test.
 * @returns {boolean}
 */
export function senderOwns(requestUserId, ...documents) {
  if (!requestUserId) return true;
  const user = game.users.get(requestUserId);
  if (!user) return false;
  return documents.every((doc) => doc?.testUserPermission?.(user, "OWNER"));
}

/**
 * What a window that does not lead its seat answers a query with: a promise
 * that never settles. The server hands a query to every socket of the user and
 * keeps the first answer, so any answer from a follower, a throw included,
 * would beat the lead's.
 * @returns {Promise<unknown>}
 */

const unanswered = () => new Promise(() => {});

/**
 * The `CONFIG.queries` entry for a handler. The query runs on the window its
 * seat elected; one still joining waits to learn whether that is itself. Foundry
 * hands the entry the sender it attested (`user`), and `runRelayed` stamps it.
 * Foundry sends back only a thrown error's message, so the error is logged here
 * with its stack before it is rethrown.
 * @param {string} name
 * @param {SocketHandler} fn
 * @returns {QueryEntry}
 */
const queryEntry = (name, fn) =>
  async function relayed(data, { user }) {
    await automationSettled();
    if (!isLeadClient()) return unanswered();
    try {
      return await runRelayed(fn, user.id, [isRecord(data) ? data["payload"] : undefined]);
    } catch (error) {
      console.error(`${MODULE_ID} | socket action ${name} failed`, error);
      throw error;
    }
  };

/**
 * Register a named handler. Safe at import time. Handler names share one
 * module-wide registry — a duplicate, in the name or in the query name derived
 * from it, is a programming error and throws rather than silently rebinding. A
 * relayed call reaches the handler through `runRelayed`.
 * @param {string} name  Unique handler name.
 * @param {SocketHandler} fn  Handler; its return value reaches the asking client.
 * @param {{broadcast?: boolean}} [o]  `broadcast` for a handler sent to every
 *   window (`executeForEveryone` / `executeForOthers`), which every window
 *   runs; a request runs on the asked user's elected window alone.
 * @returns {void}
 */
export function registerHandler(name, fn, { broadcast = false } = {}) {
  const query = queryName(name);
  if (handlers.has(name) || queryNames.has(query)) {
    throw new Error(`${MODULE_ID} | socket handler "${name}" registered twice — one module, one handler namespace`);
  }
  handlers.set(name, fn);
  queryNames.add(query);
  if (broadcast) {
    broadcasts.add(name);
    return;
  }
  const queries = queryRegistry();
  if (queries) queries[query] = queryEntry(name, fn);
}

/**
 * The connected GM when it is another user, else null.
 * @returns {User.Stored | null}
 */
function otherGM() {
  const gm = gameParts().users?.activeGM;
  return gm && gm.id !== gameParts().user?.id ? gm : null;
}

/**
 * Does the GM who runs the world's writes sit on another client? True while a
 * GM is connected (Foundry's `game.users.activeGM`) and is not this user. With
 * no GM connected a seat that may write does so here. The one reading of
 * "which Judge window writes"; `executeAsGM` is built on it.
 * @returns {boolean}
 */
export function writerElsewhere() {
  return otherGM() !== null;
}

/**
 * Put a registered handler's query to one user's client and take its answer.
 * Answers undefined when this seat may not query users (one line of warning
 * says why), when the user is not connected, when the user leaves before
 * answering (Foundry never answers a query its recipient's connection dropped,
 * so the `userConnected` hook ends the wait), and, where `timeout` is given,
 * when no answer came in that many milliseconds; only a caller whose late
 * answer is harmless gives one. A throw in the handler rejects.
 * @param {User.Stored | undefined} user  The user whose client answers.
 * @param {string} action   The registered handler's name.
 * @param {unknown} payload
 * @param {{timeout?: number | undefined}} [o]
 * @returns {Promise<unknown>}
 */
async function ask(user, action, payload, { timeout } = {}) {
  if (!user?.active) return undefined;
  if (!game.user.hasPermission("QUERY_USER")) {
    notifyGuidance("warn", game.i18n.format("ACKS-LIB.socket.noQuery", { permission: game.i18n.localize("PERMISSION.QueryUser") }));
    return undefined;
  }
  /** @type {PromiseWithResolvers<undefined>} */
  const { promise: gone, resolve } = Promise.withResolvers();
  /**
   * @param {User.Stored | undefined} who
   * @param {boolean} connected
   */
  const leave = (who, connected) => {
    if (who?.id === user.id && !connected) resolve(undefined);
  };
  Hooks.on("userConnected", leave);
  const timer = timeout ? setTimeout(resolve, timeout) : undefined;
  try {
    return await Promise.race([/** @type {AskableUser} */ (user).query(queryName(action), { payload }), gone]);
  } finally {
    Hooks.off("userConnected", leave);
    clearTimeout(timer);
  }
}

/**
 * Run an action on the active GM's client, the one chooser of where a GM-side
 * write runs. A Player's seat asks the active GM's window by user query. A GM
 * who is the active GM runs it here. A GM who is not asks the active GM by user
 * (`executeAsUser`), so two Judges' presses write on one window, in order, and
 * the handler sees the second Judge as a GM sender (`runRelayed`: no
 * `requestUserId`); a payload that must name the presser carries it itself. A
 * seat that may not query users, a world with no GM connected, and an active
 * GM who leaves before answering answer undefined, with nothing run twice; a
 * Player's call rethrows a throw in the handler.
 * @param {string} action   The registered handler's name.
 * @param {unknown} payload
 * @param {{timeout?: number | undefined}} [o] Milliseconds to wait before answering undefined; none by default.
 * @returns {Promise<unknown>} the handler's result, or undefined.
 */
export async function executeAsGM(action, payload, { timeout } = {}) {
  if (game.user.isGM) {
    const other = otherGM();
    if (other) return executeAsUser(action, other.id, payload, { timeout });
    const handler = handlers.get(action);
    if (handler) return handler(payload);
    return undefined;
  }
  const gm = game.users.activeGM;
  if (!gm) {
    notifyGuidance("warn", game.i18n.localize("ACKS-LIB.socket.noGm"));
    return undefined;
  }
  return ask(gm, action, payload, { timeout });
}

/**
 * `executeAsGM` for a press that answers `{ok, reason}`: a GM seat runs `here(payload)`
 * on its own window when one is given, and a relay that came back with no answer
 * (no GM connected, or the active GM's window silent) is the refusal `relay`.
 * @param {string} action   The registered handler's name.
 * @param {unknown} payload
 * @param {SocketHandler | null} [here] The handler's body, for a GM seat to run itself.
 * @returns {Promise<unknown>}
 */
export async function relayToGM(action, payload, here = null) {
  if (here && game.user.isGM) return here(payload);
  return (await executeAsGM(action, payload)) ?? { ok: false, reason: "relay" };
}

/**
 * Is a GM connected to take this seat's write, and may this seat ask it? True
 * for a GM. With none connected, or for a seat without Foundry's Query Users
 * permission (which `ask` refuses), the transport's own notice says so and the
 * answer is false, so a press asks before it spends a throw or a revert whose
 * write could not follow.
 * @returns {boolean}
 */
export function gmReachable() {
  if (game.user.isGM) return true;
  if (!game.users.activeGM) {
    notifyGuidance("warn", game.i18n.localize("ACKS-LIB.socket.noGm"));
    return false;
  }
  if (!game.user.hasPermission("QUERY_USER")) {
    notifyGuidance("warn", game.i18n.format("ACKS-LIB.socket.noQuery", { permission: game.i18n.localize("PERMISSION.QueryUser") }));
    return false;
  }
  return true;
}

/**
 * `executeAsGM` for a seat that writes what Foundry lets it write and asks the
 * active GM only for the rest: a GM seat never asks, and no GM connected is
 * `none` with no notice, where `executeAsGM` would warn the seat. The caller
 * reads the answer as its own default (a record left listed, a write reported
 * as not made).
 * @param {string} action   The registered handler's name.
 * @param {unknown} payload
 * @param {unknown} [none]        What a GM seat, or a world with no GM connected, answers (undefined when omitted).
 * @returns {Promise<unknown>}
 */
export async function askActiveGM(action, payload, none) {
  if (game.user.isGM || !game.users.activeGM) return none;
  return executeAsGM(action, payload);
}

/**
 * Ask one user's client a question and take its answer: a window that has to
 * reach the person a request came from, not the Judge's seat. Runs locally when
 * the user is this client's own. The query reaches the user's own lead window
 * (`queryEntry`: a seat's election is per user, so a player's single window
 * leads its seat, and a second window of theirs stays silent). A user who is
 * not connected or leaves before answering, a seat that may not query users, an
 * unregistered handler, a `timeout` that runs out, or a throw in either client
 * all answer undefined, which the caller reads as its default. On the remote
 * path an object payload's `requestUserId` is stamped by `runRelayed`, so a
 * payload never carries it.
 * @param {string} action   The registered handler's name.
 * @param {string | null | undefined} userId   The user whose client answers.
 * @param {unknown} [payload]
 * @param {{timeout?: number | undefined}} [o]  Milliseconds to wait before answering undefined; none by default.
 * @returns {Promise<unknown>} The handler's result, or undefined.
 */
export async function executeAsUser(action, userId, payload, { timeout } = {}) {
  try {
    if (!userId) return undefined;
    if (userId === gameParts().user?.id) return await handlers.get(action)?.(payload);
    return await ask(gameParts().users?.get(userId), action, payload, { timeout });
  } catch (error) {
    console.error(`${MODULE_ID} | socket action ${action} as ${userId} failed`, error);
    return undefined;
  }
}

/**
 * Run a broadcast handler on this window and on every other client's, each
 * with the sender Foundry attested (`runRelayed`). The others are told through
 * the module's channel; a window that does not run the game never hears it.
 * @param {string} name  A handler registered with `broadcast: true`.
 * @param {unknown} [payload]
 * @returns {Promise<void>}
 */
export async function executeForEveryone(name, payload) {
  executeForOthers(name, payload);
  const fn = handlers.get(name);
  if (fn) await runRelayed(fn, game.user.id, [payload]);
}

/**
 * Run a broadcast handler on every client but this one.
 * @param {string} name  A handler registered with `broadcast: true`.
 * @param {unknown} [payload]
 * @returns {void}
 */
export function executeForOthers(name, payload) {
  gameParts().socket?.emit(CHANNEL, { broadcast: { name, payload } });
}

// This window joins its seat's election on the module's channel. At `ready`,
// not before: the events a page receives while it loads are replayed to it
// just before `ready`, and a window that led before then would answer for
// events the seat's lead already handled.
Hooks.once("ready", () => {
  joinSeatElection({ channel: CHANNEL });
});

// The goods turn rides the same channel and asks the keeper, which is a seat's
// lead window (`goods-turn.mjs`).
Hooks.once("ready", () => {
  joinGoodsTurns({ channel: CHANNEL });
});

// Every window runs a broadcast, the sender's id being the server's. Only a
// name registered as a broadcast runs; a context with no native socket is
// headless.
Hooks.once("ready", () => {
  const socket = gameParts().socket;
  if (typeof socket?.on !== "function") return;
  socket.on(CHANNEL, async (/** @type {unknown} */ message, /** @type {string} */ senderId) => {
    const broadcast = isRecord(message) ? message["broadcast"] : undefined;
    const name = isRecord(broadcast) ? broadcast["name"] : undefined;
    const fn = typeof name === "string" && broadcasts.has(name) ? handlers.get(name) : null;
    if (!fn || !isRecord(broadcast)) return;
    try {
      await runRelayed(fn, senderId, [broadcast["payload"]]);
    } catch (error) {
      console.error(`${MODULE_ID} | socket broadcast ${String(name)} failed`, error);
    }
  });
});
