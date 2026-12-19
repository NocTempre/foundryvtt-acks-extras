/**
 * Consolidating part-used stacks: rows of one thing, each holding some of what a
 * bundle holds, poured together so the character carries fewer, fuller rows.
 *
 * A row is another's twin when its merge identity (`stackSignature`, by owner)
 * is equal once the fields that say how much is left and where the row stands
 * are set aside: the count, the days eaten and the water left, the container
 * pointer, the declared-to-fire mark, and the marks of use (equipped, worn
 * place). Only a store that pools (`canPool`, `lib/stack-fill.mjs`) consolidates,
 * so water never does. The pressed row keeps its id and its place:
 *
 * - at rest, every twin standing in its own place pours into it whole and is
 *   deleted;
 * - in use (the quiver at the belt), it is topped up to a full bundle from twins
 *   anywhere on the actor, the smallest first; a twin emptied by it is deleted,
 *   one left partial stays.
 *
 * Nobody's twin: a row in use is never drawn from, nor a thrown-away row, a row
 * holding anything but the same printed description, a row with effects of its own, or one
 * kept for another owner. A twin inside a locked container is drawn from only
 * where `lockBypass` lets the seat (a key, or the Judge, who is warned).
 *
 * The plan reads and writes nothing; `consolidate` re-plans inside the goods turn
 * and writes: the pressed row is raised before a twin is lowered or deleted, so a
 * write cut short leaves a duplicate and never a loss.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { containedIn, contentsIn, deleteDescribed, oneAtATime, sameDescription } from "../lib/item-model.mjs";
import { inGoodsTurn } from "../lib/goods-turn.mjs";
import { isDescriptor, isInUse, isStackable, stackSignature } from "../lib/storage-logic.mjs";
import { canPool, fillOf, poolInto, spendFrom } from "../lib/stack-fill.mjs";
import { isThrownAway } from "./ammo.mjs";
import { isLocked, lockBypass } from "./containers.mjs";

/** The width inside which a twin's draw counts as all it holds. */
const DUST = 1e-9;

/**
 * The merge identity two twins share: the document's `stackSignature` by owner
 * with how much is left and where the row stands set aside. Null for a row that
 * keeps its own row (a container, one with no quantity or with effects).
 * @param {object} item a document or plain item data
 * @returns {string|null}
 */
export function twinIdentity(item) {
  const plain = typeof item?.toObject === "function" ? item.toObject() : structuredClone(item);
  if (plain.system && "equipped" in plain.system) plain.system.equipped = false;
  const own = plain.flags?.[MODULE_ID];
  if (own) {
    delete own.uses;
    delete own.containedIn;
    delete own[ITEM_FLAGS.NOCKED];
    if (own.gear) delete own.gear.wornAt;
    if (own.provision) {
      delete own.provision.left;
      if (!Object.keys(own.provision).length) delete own.provision;
    }
  }
  return stackSignature(plain, { byOwner: true });
}

/**
 * A memoised `twinIdentity` for one pass over an actor's rows, so a sheet that
 * asks about several rows clones each item once. Not kept between renders: the
 * identity of a row changes as it is written.
 * @returns {(item: object) => string|null}
 */
export function identityIndex() {
  const seen = new Map();
  return (item) => {
    if (!seen.has(item.id)) seen.set(item.id, twinIdentity(item));
    return seen.get(item.id);
  };
}

/** Does this row stand in a place of its own: neither equipped, worn nor thrown away? */
const atRest = (item) => !isInUse(item);

/**
 * Can a row be somebody's twin at all: a stack with something left, nothing but a printed description in it, and not away?
 * @param {Item.Stored} item
 * @returns {boolean}
 */
const mayBeTwin = (item) => isStackable(item) && !isThrownAway(item) && contentsIn(item).every(isDescriptor);

/**
 * What consolidating `item` would move, read and not written.
 * @param {Actor.Stored} actor the holder of the rows
 * @param {Item.Stored} item the pressed row
 * @param {object} [opts]
 * @param {(item: object) => string|null} [opts.identity] the twin identity reader, `identityIndex()` for a pass
 * @param {(container: Item.Stored) => {allowed: boolean, warn: boolean}} [opts.bypass] whether the seat may draw
 *   from a locked container; `lockBypass` for the viewing user by default
 * @returns {{mode: "pour"|"topUp"|null, draws: {item: Item.Stored, take: number, whole: boolean, container: Item.Stored|null}[],
 *   total: number, bypassed: Item.Stored[]}} `mode` is how the row is consolidated (null where it is not at all),
 *   each draw the amount taken from one twin (`whole` where it empties it and the twin is deleted),
 *   `total` the sum and `bypassed` the locked containers only the Judge's seat draws from
 */
export function planConsolidate(actor, item, { identity = twinIdentity, bypass = (container) => lockBypass(actor, container) } = {}) {
  const none = { mode: null, draws: [], total: 0, bypassed: [] };
  const fill = fillOf(item);
  if (!fill || !canPool(item) || !mayBeTwin(item)) return none;
  const ours = identity(item);
  if (ours === null) return none;
  const inUse = !atRest(item);
  const rows = [...(actor?.items ?? [])];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const here = containedIn(item) ?? null;

  const bypassed = new Set();
  /** Whether the seat may draw from where the twin stands; a locked container on the way is noted for the Judge's warning. */
  const reachable = (twin) => {
    const seen = new Set();
    let id = containedIn(twin);
    const found = [];
    while (id && !seen.has(id)) {
      seen.add(id);
      const box = byId.get(id);
      if (!box) break;
      if (isLocked(box)) {
        const { allowed, warn } = bypass(box);
        if (!allowed) return false;
        if (warn) found.push(box);
      }
      id = containedIn(box);
    }
    found.forEach((box) => bypassed.add(box));
    return true;
  };

  const twins = rows
    .filter((row) => row.id !== item.id && atRest(row) && mayBeTwin(row) && (inUse || (containedIn(row) ?? null) === here))
    .filter((row) => identity(row) === ours && sameDescription(row, item) && (fillOf(row)?.left ?? 0) > 0)
    .map((row, order) => ({ row, left: fillOf(row).left, order }))
    .sort((a, b) => a.left - b.left || a.order - b.order);

  const draws = [];
  let room = inUse ? Math.max(0, fill.of - fill.left) : Infinity;
  for (const { row, left } of twins) {
    if (!(room > DUST)) break;
    if (!reachable(row)) continue;
    const take = Math.min(room, left);
    const whole = take >= left - DUST;
    draws.push({ item: row, take: whole ? left : take, whole, container: byId.get(containedIn(row)) ?? null });
    room -= take;
  }
  const total = Math.round(draws.reduce((sum, d) => sum + d.take, 0) * 1e9) / 1e9;
  return { mode: draws.length ? (inUse ? "topUp" : "pour") : null, draws, total, bypassed: [...bypassed] };
}

/**
 * Consolidate `item`: re-plan in the holder's turn and the goods turn, then raise
 * the pressed row by each draw and lower or delete the twin it came from. A twin
 * is lowered with `moved` set, so food moved between rows counts as no meal.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item the pressed row
 * @param {object} [opts] as `planConsolidate`
 * @returns {Promise<ReturnType<typeof planConsolidate>|null>} the plan written, or null where the row is gone
 */
export function consolidate(actor, item, opts = {}) {
  return oneAtATime(actor, () => inGoodsTurn(async () => {
    const target = actor.items.get?.(item.id);
    if (!target) return null;
    const plan = planConsolidate(actor, target, opts);
    for (const draw of plan.draws) {
      const twin = actor.items.get?.(draw.item.id);
      if (!twin) continue;
      await poolInto(target, draw.take);
      if (draw.whole) await deleteDescribed(twin);
      else await spendFrom(twin, draw.take, { moved: true });
    }
    return plan;
  }));
}
