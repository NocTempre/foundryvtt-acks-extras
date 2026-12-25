// @ts-check
/**
 * Core seam: the one wrapper on the system's `Item#_useSpell`, which the
 * system's and this module's cast buttons and macros end in, and the registry
 * of features that take a cast over.
 *
 * Core's `_useSpell` raises the spell's cast count and posts its chat card, and
 * every cast door (the system's sheet button and hotbar macro, the Magic tab
 * button, the monster sheet) reaches it through `item.use()`. A hand edit of a
 * Cast count field writes the count directly and is no cast. A feature
 * registers a claimant with `addSpellUseClaimant`; the wrapper first awaits
 * every claimant's `ready`, then offers the cast to the claimants in
 * registration order, and the first whose `claims` answers true runs it. With
 * no claimant the system's method runs untouched.
 *
 * A claimant's `cast(item, options, spend)` decides whether the cast happens.
 * `spend` is the system's own `_useSpell(options)` behind a once-only door, and
 * resolves true when it ran the system's method. A claimant that is refused or
 * cancelled never calls it, so the spell is not spent. It is libWrapper's
 * chained call, valid only until `cast` settles; a later `spend` is a logged
 * no-op that resolves false and never throws.
 *
 * The system's `use()` does not await `_useSpell`, so a caller of `item.use()`
 * cannot wait for a claimant's cast; a feature that must await it calls
 * `item._useSpell(options)`. A claimant that throws is contained: `claims` is
 * logged and passed over, `cast` is logged and the spell is spent only if
 * `spend` already ran. Whatever way the cast ends, a sheet control that is
 * showing its busy mark gets its icon back (`lib/busy-mark.mjs`).
 *
 * A cast no claimant takes is first offered to one gate (`setUnclaimedCastGate`),
 * which may stop it before the system's method runs.
 *
 * The registry, the wrapper and the door are `patches/claimant-seam.mjs`'s.
 * This is the method's one wrapper; a later cast engine registers a claimant.
 * See docs/lib/DECISIONS.md, "One owner of the cast seam: lib".
 */
import { endBusy } from "../busy-mark.mjs";
import { notifyGuidance } from "../notify.mjs";
import { asksBoard } from "../throw-dialog.mjs";
import { createClaimantSeam } from "./claimant-seam.mjs";

/** @typedef {(item: Item, options: object) => boolean | void | Promise<boolean | void>} CastGate */

/**
 * The one gate on a cast no claimant takes, or null.
 *
 * @type {CastGate | null}
 */
let unclaimedGate = null;

/**
 * Whether a cast with no board was pressed for one: a right click, which must not
 * spend the spell. The presser is told a click casts it.
 * @param {unknown} options  the cast's options; `event` is the press
 * @returns {boolean}
 */
export function refusesBoard(options) {
  if (options === null || typeof options !== "object" || !asksBoard(Reflect.get(options, "event"))) return false;
  notifyGuidance("info", game.i18n.localize("ACKS-LIB.throwDialog.noBoard"));
  return true;
}

/** @typedef {(item: Item, options: {tradition?: string | null} | undefined, key: string | null) => unknown} SpentListener */

/**
 * What is told of every spent cast, or null.
 *
 * @type {SpentListener | null}
 */
let spentListener = null;

const seam = createClaimantSeam({
  name: "spell-use",
  addName: "addSpellUseClaimant",
  method: "_useSpell",
  noun: "cast",
  verb: "cast",
  door: "spend",
  withReady: true,
  unclaimed: (item, options) => (refusesBoard(options) ? false : unclaimedGate?.(item, options)),
  ran: (item, options, key) => spentListener?.(item, options, key),
  settled() {
    if (this.uuid) endBusy(this.uuid);
  },
});

/**
 * Register a feature that takes a spell's cast over.
 *
 * A key already registered is replaced in place, keeping its position in the
 * order. The registry outlives a window or a sheet: register once, at `init`.
 * @param {object} claimant
 * @param {string} claimant.key Names the claimant; unique per feature.
 * @param {(item: Item, options: object) => boolean} claimant.claims Synchronous
 *   test of whether this claimant takes this cast. The first to answer exactly
 *   `true` wins and the rest are not asked; any other answer, a promise
 *   included, declines.
 * @param {(item: Item, options: object, spend: () => Promise<boolean>) => unknown} claimant.cast
 *   Runs the cast, awaited. Calls `spend()` before it returns when the cast is
 *   to count; never calling it spends nothing. `spend()` resolves true when the
 *   system's method ran and false when it was called too late to run it.
 * @param {(item: Item, options: object) => Promise<unknown>} [claimant.ready]
 *   Resolves once what `claims` reads synchronously (a library twin, a bound
 *   class) is held. Awaited for every claimant before any `claims` runs; a wait
 *   that throws is logged and does not hold the cast.
 */
export const addSpellUseClaimant = seam.add;

/**
 * Set the gate on a cast no claimant takes: awaited before the system's
 * `_useSpell` runs, and answering `false` leaves the spell uncast and unspent.
 * One gate; a later call replaces it, and a non-function removes it. A gate that
 * throws is logged and the cast goes on.
 * @param {CastGate | null} gate
 */
export function setUnclaimedCastGate(gate) {
  unclaimedGate = typeof gate === "function" ? gate : null;
}

/**
 * Set what is told once the system's `_useSpell` has run for a cast, with the key
 * of the claimant that spent it (null for none). One listener; a later call replaces it.
 * @param {SpentListener | null} listener
 */
export function setSpentListener(listener) {
  spentListener = listener;
}

/**
 * Remove a registered claimant.
 * @param {string} key
 * @returns {boolean} whether one was registered under the key
 */
export const removeSpellUseClaimant = seam.remove;

/**
 * Install at `init`, once the system's Item class is final. Unconditional and
 * settingless: with no claimant registered the wrapper only calls through. The
 * only owner of the wrapped method.
 */
export const installSpellUsePatch = seam.install;
