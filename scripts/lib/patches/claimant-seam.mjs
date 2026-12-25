// @ts-check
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

/** @typedef {{register: (owner: string, path: string, wrapper: (...args: never[]) => unknown, kind: "MIXED" | "WRAPPER") => unknown}} LibWrapper */
/** @typedef {(options: object) => unknown} Wrapped */
/** @typedef {(item: Item, options: object) => unknown} Claims */
/** @typedef {(item: Item, options: object, door: () => Promise<boolean>) => unknown} Run */
/** @typedef {{key: string, claims: Claims, run: Run, ready: Claims | null}} StoredClaimant */
/** @typedef {Item & Record<string, unknown>} ItemProto */

/**
 * The libWrapper API, or undefined where the module is not active.
 * @returns {LibWrapper | undefined}
 */
function libWrapperApi() {
  return /** @type {{libWrapper?: LibWrapper}} */ (globalThis).libWrapper;
}

/**
 * Core's config, read for the Item document class, which is absent before the system sets it.
 * @returns {{Item?: {documentClass?: {prototype?: Item}}}}
 */
function itemConfig() {
  return CONFIG;
}

/**
 * The first claimant that claims this call, or null; one that throws is passed over.
 * @param {Iterable<StoredClaimant>} claimants
 * @param {{name: string, noun: string}} seam What the seam is called in logs, and what it takes over.
 * @param {Item} item
 * @param {object} options
 * @returns {StoredClaimant | null}
 */
function claimantFor(claimants, { name, noun }, item, options) {
  for (const claimant of claimants) {
    try {
      if (claimant.claims(item, options) === true) return claimant;
    } catch (error) {
      console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" threw in claims; offering the ${noun} on`, error);
    }
  }
  return null;
}

/**
 * Tell a seam's `ran` step that the system's method ran; one that throws is logged.
 * @param {{name: string, noun: string, step: ((item: Item, options: object, key: string | null) => unknown) | null}} seam
 * @param {Item} item
 * @param {object} options
 * @param {string | null} key
 */
async function tellRan({ name, noun, step }, item, options, key) {
  try {
    await step?.(item, options, key);
  } catch (error) {
    console.error(`${MODULE_ID} | ${name}: the step after a ${noun} threw`, error);
  }
}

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
 * @param {((item: Item, options: object) => unknown) | null} [spec.unclaimed] Awaited when no claimant takes a call,
 *   before the system's method runs; answering `false` stops the call, which then runs nothing. A step that
 *   throws is logged and the call goes on.
 * @param {((item: Item, options: object, key: string | null) => unknown) | null} [spec.ran] Awaited once the system's
 *   method has run, with the key of the claimant that ran it, null for none. One that throws is logged.
 * @param {((this: Item) => void) | null} [spec.settled] Runs, on the item, once the call ends however it ends.
 * @returns {{add: (claimant?: Record<string, unknown>) => void, remove: (key: string) => boolean, install: () => void}}
 *   `add({key, claims, [verb], ready?})` registers (a key already registered is replaced in place, keeping
 *   its position), `remove(key)` returns whether one was registered, and `install()` wraps the method once
 *   per prototype.
 */
export function createClaimantSeam({ name, addName, method, noun, verb, door, withReady = false, unclaimed = null, ran: afterRun = null, settled = null }) {
  const target = `CONFIG.Item.documentClass.prototype.${method}`;
  /** @type {Map<string, StoredClaimant>} Registered claimants by key; a Map iterates in insertion order. */
  const claimants = new Map();
  /** @type {WeakSet<object>} The prototypes already wrapped, so a second install adds no second layer. */
  const installed = new WeakSet();

  /** @param {Record<string, unknown>} [claimant] */
  function add(claimant = {}) {
    const { key, claims, ready } = claimant;
    const run = claimant[verb];
    if (typeof key !== "string" || !key) throw new TypeError(`${addName}: a claimant needs a key`);
    if (typeof claims !== "function" || typeof run !== "function") {
      throw new TypeError(`${addName}: claimant "${key}" needs claims and ${verb} functions`);
    }
    claimants.set(key, {
      key,
      claims: /** @type {Claims} */ (claims),
      run: /** @type {Run} */ (run),
      ready: withReady && typeof ready === "function" ? /** @type {Claims} */ (ready) : null,
    });
  }

  /** @param {string} key */
  function remove(key) {
    return claimants.delete(key);
  }

  /**
   * Resolves once every claimant that declares `ready` says its `claims` can answer.
   * @param {Item} item
   * @param {object} options
   */
  async function claimantsReady(item, options) {
    await Promise.all(
      [...claimants.values()].map(async (claimant) => {
        if (!claimant.ready) return;
        try {
          await claimant.ready(item, options);
        } catch (error) {
          console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" failed to get ready; the ${noun} does not wait for it`, error);
        }
      }),
    );
  }

  /**
   * MIXED form: a claimant's run replaces the system's, which runs only through the door.
   * @this {Item}
   * @param {Wrapped} wrapped
   * @param {object} [options]
   * @returns {Promise<unknown>}
   */
  async function dispatch(wrapped, options = {}) {
    if (withReady) await claimantsReady(this, options);
    const claimant = claimantFor(claimants.values(), { name, noun }, this, options);
    if (!claimant) {
      if (unclaimed) {
        try {
          if ((await unclaimed(this, options)) === false) return undefined;
        } catch (error) {
          console.error(`${MODULE_ID} | ${name} gate for an unclaimed ${noun} threw; the ${noun} goes on`, error);
        }
      }
      const answer = await wrapped(options);
      await tellRan({ name, noun, step: afterRun }, this, options, null);
      return answer;
    }
    // The door and the catch below read these after `claimant.run` has changed them, which flow analysis cannot see.
    let ran = /** @type {Promise<boolean> | null} */ (null);
    let closed = /** @type {boolean} */ (false);
    /** @returns {Promise<boolean>} */
    const gate = () => {
      if (closed) {
        console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" called ${door} after its ${verb} returned; nothing ran`);
        return Promise.resolve(false);
      }
      ran ??= (async () => {
        await wrapped(options);
        await tellRan({ name, noun, step: afterRun }, this, options, claimant.key);
        return true;
      })();
      return ran;
    };
    try {
      await claimant.run(this, options, gate);
      // A door call the claimant started and did not await still settles inside this call.
      if (ran) await ran;
    } catch (error) {
      console.error(`${MODULE_ID} | ${name} claimant "${claimant.key}" threw in ${verb}; the system's method ${ran ? "had already run" : "did not run"}`, error);
    } finally {
      // libWrapper invalidates the chained call once this promise settles.
      closed = true;
    }
    return undefined;
  }

  /**
   * `dispatch`, then the seam's `settled` step on the item whichever way the call ends.
   * @this {Item}
   * @param {Wrapped} wrapped
   * @param {object} options
   * @returns {Promise<unknown>}
   */
  async function dispatchThenSettle(wrapped, options) {
    try {
      return await dispatch.call(this, wrapped, options);
    } finally {
      settled?.call(this);
    }
  }

  const onCall = settled ? dispatchThenSettle : dispatch;

  function install() {
    const proto = /** @type {ItemProto | undefined} */ (itemConfig().Item?.documentClass?.prototype);
    if (typeof proto?.[method] !== "function") {
      console.warn(`${MODULE_ID} | no Item#${method} to wrap; a feature that takes the ${noun} over cannot.`);
      return;
    }
    if (installed.has(proto)) return;
    installed.add(proto);
    const lib = libWrapperApi();
    if (lib?.register) {
      lib.register(MODULE_ID, target, onCall, "MIXED");
      return;
    }
    const original = /** @type {Wrapped} */ (proto[method]);
    /**
     * @this {Item}
     * @param {object} options
     * @returns {Promise<unknown>}
     */
    proto[method] = function wrappedMethod(options) {
      return onCall.call(this, (o) => original.call(this, o), options);
    };
  }

  return { add, remove, install };
}
