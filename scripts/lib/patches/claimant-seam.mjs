/* global CONFIG */
/**
 * The shared half of the two claimant seams on the system's Item class
 * (`patches/item-use.mjs` over `use`, `patches/spell-use.mjs` over
 * `_useSpell`): a registry of features that take a call over, one MIXED
 * wrapper that offers each call to the claimants in registration order, and
 * the once-only door through which a claimant runs the system's own method.
 *
 * `createClaimantSeam` builds one seam. Each seam owns its own registry and
 * its own installed-prototype set, so two seams wrapping the same prototype
 * stay independent. A claimant's `claims` is a synchronous test (the first to
 * answer exactly `true` wins; any other answer, a promise included, declines)
 * and its run function, named by the seam's `verb`, replaces the system's
 * method, which then runs only through the door. The door is libWrapper's
 * chained call, valid only until the run settles; a later call is a logged
 * no-op that resolves false and never throws. A claimant that throws is
 * contained: `claims` is logged and passed over, the run is logged. A seam may
 * also name an `unclaimed` step, asked of a call no claimant takes.
 */
import { MODULE_ID } from "../constants.mjs";

/**
 * Build a claimant seam over one method of the system's Item class.
 * @param {object} spec
 * @param {string} spec.name Names the seam in logs and errors, e.g. "item-use".
 * @param {string} spec.addName The registering function's public name, for its errors.
 * @param {string} spec.method The wrapped method of `CONFIG.Item.documentClass.prototype`.
 * @param {string} spec.noun What a claimant takes over ("use", "cast"), for logs.
 * @param {string} spec.verb The claimant's run function's key ("run", "cast").
 * @param {string} spec.door The name of the once-only door its run function receives ("system", "spend").
 * @param {boolean} [spec.withReady] Whether a claimant may declare `ready`: a promise-returning
 *   wait for what its `claims` reads synchronously, awaited for every claimant before any `claims`
 *   runs. A wait that throws is logged and does not hold the call.
 * @param {(item: Item, options: object) => unknown} [spec.unclaimed] Awaited when no claimant takes a call,
 *   before the system's method runs; answering `false` stops the call, which then runs nothing. A step that
 *   throws is logged and the call goes on.
 * @param {(this: Item) => void} [spec.settled] Runs, on the item, once the call ends however it ends.
 * @returns {{add: Function, remove: Function, install: Function}} `add({key, claims, [verb], ready?})`
 *   registers (a key already registered is replaced in place, keeping its position), `remove(key)`
 *   returns whether one was registered, and `install()` wraps the method once per prototype.
 */
export function createClaimantSeam({ name, addName, method, noun, verb, door, withReady = false, unclaimed = null, settled = null }) {
  const target = `CONFIG.Item.documentClass.prototype.${method}`;
  /** Registered claimants by key; a Map iterates in insertion order. */
  const claimants = new Map();
  /** The prototypes already wrapped, so a second install adds no second layer. */
  const installed = new WeakSet();

  function add(claimant = {}) {
    const { key, claims, ready } = claimant;
    const run = claimant[verb];
    if (typeof key !== "string" || !key) throw new TypeError(`${addName}: a claimant needs a key`);
    if (typeof claims !== "function" || typeof run !== "function") {
      throw new TypeError(`${addName}: claimant "${key}" needs claims and ${verb} functions`);
    }
    claimants.set(key, { key, claims, run, ready: withReady && typeof ready === "function" ? ready : null });
  }

  function remove(key) {
    return claimants.delete(key);
  }

  /** Resolves once every claimant that declares `ready` says its `claims` can answer. */
  async function claimantsReady(item, options) {
    await Promise.all(
      [...claimants.values()].map(async (claimant) => {
        if (!claimant.ready) return;
        try {
          await claimant.ready(item, options);
        } catch (err) {
          console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" failed to get ready; the ${noun} does not wait for it`, err);
        }
      }),
    );
  }

  /** The first claimant that claims this call, or null; one that throws is passed over. */
  function claimantFor(item, options) {
    for (const claimant of claimants.values()) {
      try {
        if (claimant.claims(item, options) === true) return claimant;
      } catch (err) {
        console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" threw in claims; offering the ${noun} on`, err);
      }
    }
    return null;
  }

  /** MIXED form: a claimant's run replaces the system's, which runs only through the door. */
  async function dispatch(wrapped, options = {}) {
    if (withReady) await claimantsReady(this, options);
    const claimant = claimantFor(this, options);
    if (!claimant) {
      if (unclaimed) {
        try {
          if ((await unclaimed(this, options)) === false) return undefined;
        } catch (err) {
          console.error(`${MODULE_ID} | ${name} gate for an unclaimed ${noun} threw; the ${noun} goes on`, err);
        }
      }
      return wrapped(options);
    }
    let ran = null;
    let closed = false;
    const gate = () => {
      if (closed) {
        console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" called ${door} after its ${verb} returned; nothing ran`);
        return Promise.resolve(false);
      }
      return (ran ??= (async () => { await wrapped(options); return true; })());
    };
    try {
      await claimant.run(this, options, gate);
      // A door call the claimant started and did not await still settles inside this call.
      if (ran) await ran;
    } catch (err) {
      console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" threw in ${verb}; the system's method ${ran ? "had already run" : "did not run"}`, err);
    } finally {
      // libWrapper invalidates the chained call once this promise settles.
      closed = true;
    }
  }

  const onCall = settled
    ? async function (wrapped, options) {
        try {
          return await dispatch.call(this, wrapped, options);
        } finally {
          settled.call(this);
        }
      }
    : dispatch;

  function install() {
    const proto = CONFIG?.Item?.documentClass?.prototype;
    if (typeof proto?.[method] !== "function") {
      console.warn(`${MODULE_ID} | no Item#${method} to wrap; a feature that takes the ${noun} over cannot.`);
      return;
    }
    if (installed.has(proto)) return;
    installed.add(proto);
    if (globalThis.libWrapper?.register) {
      globalThis.libWrapper.register(MODULE_ID, target, onCall, "MIXED");
      return;
    }
    const original = proto[method];
    proto[method] = function (options) {
      return onCall.call(this, (o) => original.call(this, o), options);
    };
  }

  return { add, remove, install };
}
