/* global game, foundry, Hooks */
/**
 * The one queue every write of goods and coin waits in, across every client.
 *
 * Coin and stack writes are absolute quantities planned from the rows as they
 * stand, so two that overlap on one document each plan from the same rows and
 * the second overwrites the first: coin is lost or made twice. The documents a
 * payment writes are known only after it plans (the pay order, a vault, a
 * place's stores, the change from the payee's stores, a till's mint), so the
 * queue is not one per actor, and a payment that writes two documents needs no
 * ordering between them. Each entry reads the documents when its turn comes,
 * so a plan made inside a turn sees every write before it.
 *
 * Each window has a local lane, and while the keeper answers the lane spans
 * every client. The keeper is the lead window (`isLeadClient`) of the
 * connected user Foundry designates (`getDesignatedUser`): the active GM's
 * lead window while a GM is connected, one player's with none. Another window
 * asks it for a turn over the module's channel and writes when it hears `turn`;
 * each write is made by the window that made it, and only the order travels.
 * The server broadcasts a write before the holder's `done` is sent, and both
 * reach the next holder in that order, so its read sees the write before it.
 * A holder that goes quiet loses its turn after `leaseMs`; a keeper that stays
 * silent for `heardMs` is skipped for `deafMs`, a keeper that disconnects
 * (`userConnected`) ends every wait on it at once, and a window with no Query
 * Users permission, or none joined (`joinGoodsTurns`), writes unordered, as
 * the local lane alone orders it.
 *
 * The wait for a turn comes before `run`. A turn never awaits a socket, a
 * dialog or another queue, and never enters the queue again: the entry points
 * name where it is taken (`landGoods`, a transfer, `consolidateMoney`,
 * `creditCoin`, a payment's write), and everything they call inside is the
 * unqueued half (`landInTurn`). A payment is still relayed to the one active
 * GM's seat (`money.mjs`), which carries authority as well as order. A count
 * typed into a sheet is written as typed, outside any turn. Module-internal:
 * not on the lib api.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { notifyGuidance } from "./notify.mjs";
import { planStackMerge } from "./storage-logic.mjs";
import { serialLane } from "./lanes.mjs";
import { automationSettled, isLeadClient } from "./automation-client.mjs";

/** The envelope key on the module's channel, beside the broadcast and election envelopes. */
const TURN_KEY = "goodsTurn";
const ASK = "ask";
const HEARD = "heard";
const TURN = "turn";
const DONE = "done";

/**
 * How long each party waits, in ms. `heardMs`: an asker's wait for the keeper
 * to answer at all. `turnMs`: its wait for the turn once heard, about two
 * leases. `leaseMs`: the keeper's wait on a holder, which outlasts the slowest
 * honest turn. `deafMs`: how long a keeper that did not answer is skipped.
 */
export const TURN_TIMINGS = Object.freeze({ heardMs: 3000, turnMs: 30_000, leaseMs: 15_000, deafMs: 30_000 });

/** A task of its own, not a timer, which a hidden tab holds back. */
const nextTask = () => new Promise((resolve) => {
  const { port1, port2 } = new globalThis.MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

/**
 * The turn protocol over an injected wire, so a suite can drive many windows.
 * `lane` is the window's own queue; `keeper()` answers the user id to ask, or
 * null where this window writes unordered; `send(userId, message)` delivers to
 * every window of that user, this one included.
 * @param {{lane: Function, newId: () => string, keeper: () => *, send: Function,
 *   schedule?: Function, cancel?: Function, clock?: () => number, timings?: object}} o
 * @returns {{run: <T>(run: () => Promise<T>) => Promise<T>, gone: (userId: string) => void,
 *   receive: (message: object, senderId: string, leads: boolean) => void}}
 */
export function createGoodsTurns({ lane, newId, keeper, send, schedule = setTimeout, cancel = clearTimeout, clock = Date.now, timings = TURN_TIMINGS }) {
  const waiting = new Map(); // id -> handler: turns this window asked for
  const parting = new Map(); // id -> {keeperId, leave()}: asks still waiting for their turn
  const asked = new Map(); // id -> end(): turns this window keeps for others
  const deaf = { id: null, until: 0 };

  /** Ask the keeper for a turn; resolves the release to call once the write is made. */
  function ask(keeperId) {
    const id = newId();
    return new Promise((resolve) => {
      let timer = null;
      const done = () => send(keeperId, { op: DONE, id });
      const giveUp = (unheard) => {
        waiting.delete(id);
        parting.delete(id);
        if (unheard) Object.assign(deaf, { id: keeperId, until: clock() + timings.deafMs });
        done();
        resolve(() => {}); // the write goes ahead here, unordered
      };
      // The keeper left: give up now, as its silence would after the wait.
      parting.set(id, { keeperId, leave: () => { cancel(timer); giveUp(false); } });
      waiting.set(id, (op) => {
        cancel(timer);
        if (op === HEARD) timer = schedule(() => giveUp(false), timings.turnMs);
        else {
          waiting.delete(id);
          parting.delete(id);
          nextTask().then(() => resolve(done));
        }
      });
      timer = schedule(() => giveUp(true), timings.heardMs);
      send(keeperId, { op: ASK, id });
    });
  }

  /** Keep a turn for another window: hold this lane until it is done or its lease ends. */
  function keep(id, userId) {
    let end;
    const ended = new Promise((resolve) => (end = resolve));
    asked.set(id, end);
    send(userId, { op: HEARD, id });
    lane(async () => {
      if (!asked.has(id)) return; // given up while queued
      send(userId, { op: TURN, id });
      const lease = schedule(end, timings.leaseMs); // a holder that dies
      await ended;
      cancel(lease);
      asked.delete(id);
      await nextTask();
    }).catch(() => {});
  }

  return {
    run: (run) => lane(async () => {
      const keeperId = await keeper();
      if (keeperId == null || (deaf.id === keeperId && clock() < deaf.until)) return run();
      const release = await ask(keeperId);
      try {
        return await run();
      } finally {
        release();
      }
    }),
    /** The user left: every ask of theirs still waiting gives up now, and the next write asks the new keeper. */
    gone(userId) {
      for (const { keeperId, leave } of [...parting.values()]) if (keeperId === userId) leave();
    },
    receive({ op, id } = {}, senderId, leads) {
      if (op === ASK) {
        if (leads) keep(id, senderId);
      } else if (op === DONE) {
        asked.get(id)?.();
        asked.delete(id);
      } else waiting.get(id)?.(op); // ids are random: no other window holds one
    },
  };
}

/** Null until joined, and headless: the local lane alone. */
let wire = null;
const turns = createGoodsTurns({
  lane: serialLane(),
  newId: () => foundry.utils.randomID(),
  keeper: () => wire?.keeper() ?? null,
  send: (userId, message) => wire?.send(userId, message),
});

/**
 * Run `run` after every write of goods or coin in flight on every client that
 * answers the keeper. A read that decides a write belongs inside `run`. A write
 * that throws leaves the queue running for the next.
 * @template T
 * @param {() => Promise<T>} run
 * @returns {Promise<T>} what `run` answered
 */
export function inGoodsTurn(run) {
  return turns.run(run);
}

/**
 * Joins this window to the goods turn over the module's channel, once, at
 * `ready`. Without Foundry's Query Users permission a seat asks for no turn.
 * @param {{channel: string}} o  the module's socket event name
 */
export function joinGoodsTurns({ channel }) {
  if (wire || typeof game.socket?.on !== "function" || game.view !== "game") return;
  const socket = game.socket;
  wire = {
    keeper: async () => {
      if (!socket.connected || !game.user.hasPermission("QUERY_USER")) return null;
      const user = game.users.getDesignatedUser((u) => u.active);
      if (!user?.isSelf) return user?.id ?? null;
      await automationSettled(); // isLeadClient() is false until the election settles
      return isLeadClient() ? null : user.id;
    },
    // socket.io delivers an emit made while disconnected later, on stale state
    send: (userId, message) => {
      if (socket.connected) socket.emit(channel, { [TURN_KEY]: message }, { recipients: [userId] });
    },
  };
  socket.on(channel, (message, senderId) => {
    const turn = message?.[TURN_KEY];
    if (turn) turns.receive(turn, senderId, isLeadClient());
  });
  // A keeper that closes after answering never sends its goodbye on the channel.
  Hooks.on("userConnected", (user, connected) => {
    if (!connected && user?.id) turns.gone(user.id);
  });
}

/**
 * Say that one end of a move or a payment is not in this window, and answer its refusal.
 * @returns {{ok: false, reason: "missing"}}
 */
export function refuseMissing() {
  notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.storage.missing`));
  return { ok: false, reason: "missing" };
}

/**
 * Stop, and say so, where nobody is there to land coin or goods on. It throws, so no caller goes on to report them landed.
 * @param {unknown} holder
 * @throws {Error} when there is no holder
 */
export function needHolder(holder) {
  if (holder) return;
  refuseMissing();
  throw new Error("nobody is there to receive the coin or goods; nothing was written");
}

/**
 * Land goods on an actor from inside a turn: each stackable folds into the
 * identical stack already there and the rest are created (`planStackMerge`).
 * Creates go before updates; either order lands the same rows. Only a caller
 * that already holds a turn calls this; every other caller goes through
 * `storage.landGoods`.
 *
 * @param {Actor.Stored} actor
 * @param {object[]} arrivals plain item data
 * @param {{byOwner?: boolean, coinInto?: string|null, keepId?: boolean}} [opts]
 *   `byOwner` where the actor keeps goods for owners; `coinInto` the container
 *   arriving coin is put inside; `keepId` where the arrivals carry ids that
 *   other arrivals point at
 * @returns {Promise<{created: Item[], updated: Item[]}>}
 */
export async function landInTurn(actor, arrivals, { byOwner = false, coinInto = null, keepId = false } = {}) {
  needHolder(actor);
  const plan = planStackMerge(arrivals, actor.items.map((i) => i.toObject()), { byOwner, coinInto });
  const created = plan.creates.length ? ((await actor.createEmbeddedDocuments("Item", plan.creates, keepId ? { keepId: true } : {})) ?? []) : [];
  const updated = plan.targetUpdates.length ? ((await actor.updateEmbeddedDocuments("Item", plan.targetUpdates)) ?? []) : [];
  return { created, updated };
}
