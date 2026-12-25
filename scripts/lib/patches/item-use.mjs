// @ts-check
/**
 * Core seam: the one wrapper on the system's `Item#use`, which every door that
 * uses an item ends in (the system's sheets and hotbar macro, the monster
 * sheet's rolls, the character sheet's spell cast), and the registry of
 * features that take an item's use over.
 *
 * Core's `use()` shows an `item`'s chat card and runs a weapon, a spell or a
 * proficiency through their own methods. A feature registers a claimant with
 * `addItemUseClaimant`; the wrapper offers each use to the claimants in
 * registration order, and the first whose `claims` answers exactly `true` runs
 * it. With no claimant the system's method runs untouched. A claimant must
 * decline every spell: `use()` reaches `_useSpell` for one, where
 * `patches/spell-use.mjs` is the cast's one owner.
 *
 * A claimant's `run(item, options, system)` decides what the use does. `system`
 * is the system's own `use(options)` behind a once-only door, and resolves true
 * when it ran; a claimant that wants the item's card shown calls it. It is
 * libWrapper's chained call, valid only until `run` settles; a later `system` is
 * a logged no-op that resolves false and never throws. A claimant that throws is
 * contained: `claims` is logged and passed over, `run` is logged.
 *
 * The registry, the wrapper and the door are `patches/claimant-seam.mjs`'s.
 * Nobody else wraps `use`. See docs/lib/DECISIONS.md, "A reach is a core
 * Region, and an item that acts runs through a carrier beside the cast engine".
 */
import { createClaimantSeam } from "./claimant-seam.mjs";

const seam = createClaimantSeam({
  name: "item-use",
  addName: "addItemUseClaimant",
  method: "use",
  noun: "use",
  verb: "run",
  door: "system",
  withReady: true,
});

/**
 * Register a feature that takes an item's use over. A key already registered is
 * replaced in place, keeping its position. Register once, at `init`.
 * @param {object} claimant
 * @param {string} claimant.key Names the claimant; unique per feature.
 * @param {(item: Item, options: object) => boolean} claimant.claims Synchronous
 *   test; the first to answer exactly `true` wins, any other answer declines.
 * @param {(item: Item, options: object) => unknown} [claimant.ready] Awaited before any
 *   `claims` is asked, for the tables this one reads.
 * @param {(item: Item, options: object, system: () => Promise<boolean>) => unknown} claimant.run
 *   Runs the use, awaited. `system()` runs the system's own use once.
 */
export const addItemUseClaimant = seam.add;

/**
 * Remove a registered claimant.
 * @param {string} key
 * @returns {boolean} whether one was registered under the key
 */
export const removeItemUseClaimant = seam.remove;

/**
 * Install at `init`, once the system's Item class is final. Unconditional and
 * settingless: with no claimant registered the wrapper only calls through. The
 * only owner of the wrapped method.
 */
export const installItemUsePatch = seam.install;
