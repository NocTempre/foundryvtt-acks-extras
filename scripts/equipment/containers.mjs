/* global game, ui, foundry */
/**
 * Containers — nested inventory with a RAW weight roll-up (RR pp. 142–145,
 * 161; equipment RULES.md §1/§3).
 *
 * Contents stay REAL items on the actor, flagged with `containedIn`, so
 * core's computeEncumbrance already counts each item once and the common
 * case needs no correction. Only what genuinely disagrees with a flat sum is
 * corrected, in `encumbranceDelta6`: the adventurer's harness (RR p. 142),
 * the bowquiver assembly (RR p. 142), a weight stated for a bundle, and coin —
 * which core counts in whole stones and the item model weighs to the coin, and
 * the load the character's own effects add (`effectLoad6`), the weight of a
 * shield rated by its variant (JJ pp. 407–408, overlay-gated) among it: the
 * loadout effect stores that correction (`effects.mjs` `buildLoadoutParts`), so
 * this reads no rules table.
 *
 * Capacity is enforced as a warning on the container, not by altering weight.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { isDescriptor } from "../lib/storage-logic.mjs";
import { FLAG_GEAR } from "../lib/constants.mjs";
import { effectLoad6 } from "../lib/capacity.mjs";
import { isHelmet, isShield } from "./profiles.mjs";
// The family's item primitives. `weight6Of` is quantity-aware and returns 0 for
// what has no weight to state — see the notes below on where raw PER-UNIT
// weight is wanted instead (harness heavy-check, shield baseline), which do NOT
// go through it. `isStowable` is where coin's missing cost/weight6 is
// reconciled: coin is goods without being physical, so asking `isPhysical`
// here loses it.
import { weight6Of, coreWeight6Of, sumWeight6, bundleSizeOf, isCurrency, perStoneOf, isStowable, isWorn, isClothing, isAmmoItem, gearOf, capacityOf, capacityStated, holdsGear, reliefOf, STONE, containedIn, contentsOf, contentsWeight6, isLocked, isContainer } from "../lib/item-model.mjs";
import { kindsOf, acceptsKinds, cleanAccepts } from "./item-sheet/accept-kinds.mjs";
import { itemBaseType } from "./variation-items.mjs";
import { isVariationItem } from "../lib/variation-read.mjs";
// Containment READS live in lib now (the capacity primitive needs them, and
// what a lock shuts in is asked by the coin paths); re-exported here so this
// feature's importers keep one door.
export { containedIn, contentsOf, contentsWeight6, isLocked };
import { ITEM_TYPE, PHYSICAL_ITEM_TYPES } from "../lib/vocab.mjs";
import { unset } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/**
 * The container STATE record on an item: `flags.acks-extras.container` —
 * `{locked, opened, concealed, fragile, lockMod, jammed}`. Capacity is NOT here (see
 * docs/equipment/DECISIONS.md, "Capacity lives on the gear flag, not the
 * container record (2026-09-22)").
 */
export function containerOf(item) {
  return item?.getFlag?.(MODULE_ID, ITEM_FLAGS.CONTAINER) ?? null;
}

// Can gear go inside this? One reading, `lib/item-model.mjs`: a declared
// capacity (any gear at all) or a container state record (a lock but no stated
// size), on a document or on plain item data.
export { isContainer };

/** Declared capacity in stone: null where none is stated (no limit), 0 for one that holds weightless things alone. */
export function capacityStone(item) {
  return capacityOf(item);
}

/* -------------------------------------------------------------------------- */
/*  Locks, concealment, and who may look inside                                */
/* -------------------------------------------------------------------------- */

/** A display-only fold. It hides nothing from anyone; it just tidies the list. */
export const isConcealed = (item) => Boolean(containerOf(item)?.concealed);

/** Do the contents break when the container is bashed open? */
export const isFragile = (item) => Boolean(containerOf(item)?.fragile);

/**
 * May this user see what is inside? Visibility is inherited from ownership,
 * gated by the lock: own it and it is open, and you see inside; own it and
 * it is locked, and you do not, until the lock is defeated. The GM always
 * sees inside.
 *
 * A UI rule, not a security boundary.
 */
export function canSeeInside(item, user = game.user) {
  if (!item) return false;
  if (user?.isGM) return true;
  if (!isLocked(item)) return true;
  return false;
}

/** Every uuid an item answers to: its own and the three links a copy keeps to what it was made from. */
const keyIdentities = (item) => [item?.uuid, item?._stats?.compendiumSource, item?._stats?.duplicateSource, item?.flags?.core?.sourceId].filter(Boolean);

/** The origin a dropped key is recorded with: the link it carries to what it was made from, or null for a document made from nothing. */
export const keySourceOf = (item) => item?._stats?.compendiumSource ?? item?._stats?.duplicateSource ?? item?.flags?.core?.sourceId ?? null;

/**
 * Is this item the key a lock's record lists? A listed key is
 * `{uuid, name, source}`, and an item is that key when any uuid it answers to
 * (its own, or a link to what it was made from) is the entry's `uuid` or its
 * `source`. The name never decides here: this is what stops one key dropped
 * twice from being listed twice, and a copy of it is the key it was made from.
 */
export function sameKey(entry, item) {
  const ours = new Set([entry?.uuid, entry?.source].filter(Boolean));
  return keyIdentities(item).some((u) => ours.has(u));
}

/**
 * Does the actor carry one of the listed keys? A key is the document dropped on
 * the lock (`{uuid, name, source}` in the record), and a carried item holds it
 * when `sameKey` says so. A copy made from a world item keeps no link, so a world
 * key is also told by its name; a key whose `uuid` or `source` is a compendium
 * uuid is not, since a copy of a compendium key always carries that link and a
 * name alone could only pass an unrelated item. A key listed before `source` was
 * recorded has none and is tested by its `uuid`. The one reading of a key list,
 * for a container's record and a door's.
 * @param {Actor} actor
 * @param {Array<{uuid: string, name: string, source: string|null}>} keys
 * @param {object} [opts]
 * @param {string} [opts.except] An item id the actor's own item list leaves out (a container is never its own key).
 */
export function carriesListedKey(actor, keys, { except = null } = {}) {
  if (!Array.isArray(keys) || !keys.length) return false;
  const named = (s) => String(s ?? "").trim().toLowerCase();
  const fromCompendium = (k) => [k?.uuid, k?.source].some((u) => typeof u === "string" && u.startsWith("Compendium."));
  const names = new Set(keys.filter((k) => !fromCompendium(k)).map((k) => named(k?.name)).filter(Boolean));
  const held = (i) => keys.some((k) => sameKey(k, i)) || names.has(named(i.name));
  return Boolean(actor?.items?.some?.((i) => i.id !== except && held(i)));
}

/** Does the actor carry one of this container's keys? The container is never its own key. */
export function holdsKey(actor, container) {
  return carriesListedKey(actor, containerOf(container)?.keys, { except: container.id });
}

/**
 * Who may open a locked container without beating its lock: an owner holding
 * its key, which is the lock's own answer. With no key a Player is blocked and
 * a Judge goes ahead with a warning, so `warn` says the automation would have
 * refused. Whether the viewer owns the actor is the caller's (Foundry's)
 * test; this answers only for the lock.
 * @returns {{allowed: boolean, warn: boolean}}
 */
export function lockBypass(actor, container, user = game.user) {
  if (!isLocked(container) || holdsKey(actor, container)) return { allowed: true, warn: false };
  return user?.isGM ? { allowed: true, warn: true } : { allowed: false, warn: false };
}

/**
 * Lock or unlock a container. Locking a container that was opened shuts it
 * again — the lock is still the same lock.
 */
export async function setLocked(item, locked = true) {
  const c = { ...containerOf(item) };
  c.locked = Boolean(locked);
  if (locked) c.opened = false;
  await item.setFlag(MODULE_ID, ITEM_FLAGS.CONTAINER, c);
  return true;
}

/** Record that the lock has been defeated (picked, bashed, or a key used). */
export async function setOpened(item, opened = true) {
  const c = { ...containerOf(item) };
  c.opened = Boolean(opened);
  await item.setFlag(MODULE_ID, ITEM_FLAGS.CONTAINER, c);
  return true;
}

/** Record that a pick broke in the lock (or, with false, that the Judge cleared it): a jammed lock is not picked again. */
export async function setJammed(item, jammed = true) {
  const c = { ...containerOf(item) };
  c.jammed = Boolean(jammed);
  await item.setFlag(MODULE_ID, ITEM_FLAGS.CONTAINER, c);
  return true;
}

/** Fold or unfold the container's row. Display only. */
export async function setConcealed(item, concealed = true) {
  const c = { ...containerOf(item) };
  c.concealed = Boolean(concealed);
  await item.setFlag(MODULE_ID, ITEM_FLAGS.CONTAINER, c);
  return true;
}

/**
 * Merge fields into the container record — the lock's quality, the keys that
 * open it, the kinds it accepts and the refusal it gives. One writer, so the
 * record is never replaced wholesale by a caller that knew only its own field.
 */
export async function setContainerRecord(item, patch = {}) {
  await item.setFlag(MODULE_ID, ITEM_FLAGS.CONTAINER, { ...containerOf(item), ...patch });
  return true;
}

/**
 * Why a container refuses a candidate by KIND, or null when it takes it. The
 * container's own wording rides the answer so the warning quotes it.
 * @returns {{reason:"refused", message:string}|null}
 */
export function kindRefusal(container, item) {
  const rec = containerOf(container);
  const accepts = cleanAccepts(rec?.accepts);
  if (!accepts.length) return null;
  const kinds = kindsOf({
    type: item?.type,
    name: item?.name,
    baseType: itemBaseType(item),
    clothing: isClothing(item),
    ammo: isAmmoItem(item),
    chart: Boolean(item?.getFlag?.(MODULE_ID, "chart")?.sceneUuid),
  });
  if (acceptsKinds(accepts, kinds)) return null;
  return { reason: "refused", message: rec?.refusal || "" };
}

/** Items carried loose — not inside anything (containers themselves included). */
export function looseItems(actor) {
  return actor.items.filter((i) => isStowable(i) && !containedIn(i));
}

/**
 * The chain of containers an item sits inside, outermost last.
 * Bounded by the item count so a pre-existing cycle in data cannot hang.
 */
export function containerChain(actor, item) {
  const chain = [];
  let cursor = containedIn(item);
  for (let guard = actor.items.size; cursor && guard > 0; guard--) {
    const next = actor.items.get(cursor);
    if (!next || chain.includes(next)) break;
    chain.push(next);
    cursor = containedIn(next);
  }
  return chain;
}

/**
 * Can `item` legally go into `container`? Capacity is deliberately NOT a
 * blocker — RAW capacity is a warning (see the header), so overfilling is
 * allowed and merely flagged. Structural impossibilities are blocked.
 * @returns {{ok:boolean, reason?:string}}
 */
export function canStore(actor, item, container) {
  if (!item || !container) return { ok: false, reason: "missing" };
  if (!isContainer(container)) return { ok: false, reason: "notAContainer" };
  if (item.id === container.id) return { ok: false, reason: "selfContained" };
  if (!isStowable(item)) return { ok: false, reason: "notStowable" };
  // A shut lock is a real obstacle, unlike capacity: you cannot put the sword
  // in the chest without opening the chest. Blocked for everyone including the
  // GM, because silently succeeding would make the lock decorative.
  if (isLocked(container)) return { ok: false, reason: "locked" };
  // A container may go inside another, but never inside itself transitively.
  if (isContainer(item) && containerChain(actor, container).some((c) => c.id === item.id)) {
    return { ok: false, reason: "cycle" };
  }
  // A container that names what it takes refuses the rest with its own words.
  const refusal = kindRefusal(container, item);
  if (refusal) return { ok: false, ...refusal };
  return { ok: true };
}

/**
 * Put an item into a container.
 *
 * Worn or wielded gear is not "stowed" — RAW you must take it off first — so an
 * equipped item is unequipped as part of being stored. That update flows through
 * the module's normal preUpdateItem/updateItem enforcement, so the loadout, the
 * managed effect, and any Paper Doll slot all follow on their own.
 *
 * @returns {Promise<boolean>} whether the item moved
 */
export async function storeIn(actor, item, container) {
  const check = canStore(actor, item, container);
  if (!check.ok) {
    if (check.reason !== "missing") {
      warn(`storeFailed.${check.reason}`, {
        item: item?.name,
        container: container?.name,
        message: check.message || game.i18n.localize("ACKS-EQUIPMENT.itemSheet.options.refusalDefault"),
      });
    }
    return false;
  }
  if (containedIn(item) === container.id) return false; // already there
  const updates = { [`flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`]: container.id };
  // Both worn stores are cleared, because either can be the one holding it.
  if (item.system?.equipped) updates["system.equipped"] = false;
  if (gearOf(item).wornAt) updates[`flags.${MODULE_ID}.${FLAG_GEAR}.wornAt`] = "";
  await item.update(updates);
  if (overCapacity(actor, container)) {
    warn("overCapacity", { container: container.name, capacity: capacityStone(container) });
  }
  return true;
}

/**
 * Gear that is put to use comes out of the container holding it — the other
 * half of `storeIn`; a thing is either in the pack or in the hand, never
 * both (see docs/equipment/DECISIONS.md, "Putting gear to use takes it out
 * of the pack (2026-08-30)").
 *
 * The seam is the UPDATE, not the control, so every caller is covered by one
 * rule: this module's Draw and Wear controls, core's own equip toggle sitting
 * on the same row, and a macro. The pending update is patched rather than
 * followed by a second write, so the gear leaves the container and enters use
 * in one document write and no render shows the halfway state.
 *
 * A lock is not consulted: whether the contents can be reached at all is
 * decided before this.
 *
 * @param {Item} item the document about to be updated
 * @param {object} changes the pending update, expanded, mutated in place
 * @returns {boolean} whether the containment was cleared
 */
export function unstowOnUse(item, changes) {
  if (!containedIn(item)) return false;
  const equipping = foundry.utils.getProperty(changes, "system.equipped") === true;
  const wornAt = foundry.utils.getProperty(changes, `flags.${MODULE_ID}.${FLAG_GEAR}.wornAt`);
  if (!equipping && !wornAt) return false;
  foundry.utils.setProperty(changes, `flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`, unset());
  return true;
}

/** Take an item out of whatever container holds it. */
export async function takeOut(item) {
  if (!containedIn(item)) return false;
  await item.unsetFlag(MODULE_ID, ITEM_FLAGS.CONTAINED_IN);
  return true;
}

/**
 * What a container carries: its contents less the variations that say what the container itself is.
 * @param {unknown} actor
 * @param {unknown} id
 * @returns {Item.Stored[]}
 */
export const goodsIn = (actor, id) => contentsOf(actor, id).filter((i) => !isVariationItem(i));

/**
 * After a container is deleted, its direct contents move to the container's
 * own holder, or come out loose when it had none; the printed description of a
 * kit item goes with the item. Run by the deleting client.
 * @param {Item} container the deleted document
 * @returns {Promise<number>} how many items moved
 */
export async function releaseContents(container) {
  const actor = container?.parent;
  if (actor?.documentName !== "Actor" || !container.id) return 0;
  const held = contentsOf(actor, container.id);
  const told = held.filter(isDescriptor);
  if (told.length) await actor.deleteEmbeddedDocuments("Item", told.map((i) => i.id));
  const contents = held.filter((i) => !isDescriptor(i));
  if (!contents.length) return 0;
  const outer = containedIn(container);
  const path = `flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`;
  await actor.updateEmbeddedDocuments(
    "Item",
    contents.map((i) => ({ _id: i.id, [path]: outer && actor.items.get(outer) ? outer : unset() })),
  );
  return contents.length;
}

/**
 * Emptying a container leaves its contents loose on the actor rather than
 * deleting them — nothing is destroyed by a UI action.
 */
export async function emptyContainer(actor, container) {
  const contents = goodsIn(actor, container.id);
  if (!contents.length) return 0;
  await actor.updateEmbeddedDocuments(
    "Item",
    contents.map((i) => ({ _id: i.id, [`flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`]: unset() })),
  );
  return contents.length;
}

/** Localised notification helper; falls back to the key when unlocalised. */
function warn(key, data = {}) {
  const full = `ACKS-EQUIPMENT.container.${key}`;
  const msg = game.i18n?.has?.(full) ? game.i18n.format(full, data) : full;
  notifyGuidance("warn", msg);
}

/** Is a container carrying more than its RAW capacity? */
export function overCapacity(actor, container) {
  const cap = capacityStone(container);
  if (cap === null) return false;
  return contentsWeight6(actor, container.id) > cap * STONE;
}

/** Every container on the actor, with its capacity, load, lock state and, where visible, its contents. */
export function containerReport(actor) {
  return actor.items
    .filter(isContainer)
    .map((c) => {
      const load6 = contentsWeight6(actor, c.id);
      const cap = capacityStone(c);
      const visible = canSeeInside(c);
      return {
        item: c,
        capacityStone: cap,
        // A container that declares it holds gear and states no size: it has
        // no limit, and its surface shows the load with no capacity.
        capacityUnimported: holdsGear(c) && !capacityStated(c),
        load6,
        loadStone: load6 / STONE,
        over: cap !== null && load6 > cap * STONE,
        locked: isLocked(c),
        concealed: isConcealed(c),
        fragile: isFragile(c),
        visible,
        // Weight is not a secret.
        contents: visible ? goodsIn(actor, c.id) : [],
      };
    });
}

/**
 * Ordinary gear the harness is able to secure (RR p. 142): not the harness
 * itself (it is the securing device, not secured equipment), not clothing, not
 * heavy items, and not coins — `money` is its own item type, so it is excluded
 * by the type filter. A weapon light enough to hang from a sheath or strap
 * qualifies like any other item; a large one fails the heavy test, and armour
 * never passes it, so neither is listed. The heavy line is `STONE` — the unit
 * the books weigh everything in, and where they draw it.
 */
function harnessEligible6(actor, harnessId) {
  return actor.items
    .filter((i) => i.id !== harnessId)
    .filter((i) => (i.type === ITEM_TYPE.item || i.type === ITEM_TYPE.weapon) && !isClothing(i))
    // A thrown weapon has left the body; its weight comes off below, and the
    // harness cannot secure what it no longer holds.
    .filter((i) => !i.getFlag?.(MODULE_ID, ITEM_FLAGS.THROWN_STATE))
    // Per-UNIT heavy check stays RAW (not weight6Of): a stack of light items can
    // sum past a stone while no single one is heavy, so quantity must NOT
    // enter here. The reduce below sums the bundle-aware weight of each row.
    .filter((i) => Number(i.system?.weight6 ?? 0) < STONE)
    .reduce((sum, i) => sum + weight6Of(i), 0);
}

/** The category of the body armour an actor wears, "unarmored" for none. */
export function wornArmourType(actor) {
  const worn = actor.items.find((i) => i.type === ITEM_TYPE.armor && isWorn(i) && !isShield(i) && !isHelmet(i));
  return worn?.system?.type ?? "unarmored";
}

/**
 * Correction (in weight6) to core's flat encumbrance sum. Negative = lighter.
 * Returns 0 when nothing RAW-specific applies — the common case.
 */
export function encumbranceDelta6(actor) {
  let delta = 0;

  // 1. Adventurer's harness: relieves the wearer of the weight its own text
  //    states (`gear.relief`, in stone); unstated relieves nothing. Tests
  //    WORN, never `system.equipped` (see docs/equipment/DECISIONS.md, "A
  //    worn-check gated on `system.equipped` never fires (2026-09-22)").
  const harness = actor.items.find((i) => i.getFlag?.(MODULE_ID, ITEM_FLAGS.HARNESS) && isWorn(i));
  const relief = harness ? reliefOf(harness) : null;
  if (harness && relief !== null && wornArmourType(actor) !== "heavy") {
    delta -= Math.min(relief * STONE, harnessEligible6(actor, harness.id));
  }

  // 2. Bowquiver: a loaded assembly counts as the figure its own text states
  //    (`gear.loaded6`, in sixths of a stone; RR p. 142), rather than
  //    quiver + bow + arrows summed. An empty one is its own weight, and one
  //    whose text states no figure stays the plain sum.
  for (const q of actor.items.filter((i) => i.getFlag?.(MODULE_ID, ITEM_FLAGS.BOWQUIVER))) {
    const loaded6 = gearOf(q).loaded6;
    if (!Number.isFinite(loaded6) || !goodsIn(actor, q.id).length) continue;
    delta += loaded6 - (weight6Of(q) + contentsWeight6(actor, q.id));
  }

  // 3. Thrown-away weapons: a weapon that has been thrown has left the
  //    wielder's hands and no longer weighs on them until it is recovered
  //    (ammo.mjs marks it; the Recover action clears it). The row's whole
  //    weight, quantity and bundle included, comes off — step 4 brings core's
  //    count of it to `weight6Of`, so the two cancel.
  for (const w of actor.items.filter((i) => i.getFlag?.(MODULE_ID, ITEM_FLAGS.THROWN_STATE))) {
    delta -= weight6Of(w);
  }

  // 4. Goods whose stated weight covers a BUNDLE. Core's loop multiplies
  //    `weight6` by the whole quantity and cannot be changed, so the difference
  //    between what it counted and what the bundle actually weighs is corrected
  //    here — this is the ONLY place the two sums are reconciled, and without
  //    it the item sheet and the character sheet print different numbers for
  //    the same quiver.
  //
  //    Restricted to what core's loop counts: a Physical Item (gear, weapon or
  //    armour, each with a quantity) that is not clothing. Clothing is no part
  //    of core's sum, so it needs no correction; coin is step 5.
  for (const i of actor.items) {
    if (!PHYSICAL_ITEM_TYPES.includes(i.type) || isClothing(i)) continue;
    if (bundleSizeOf(i) <= 1) continue;
    delta += weight6Of(i) - coreWeight6Of(i);
  }

  // 5. Coin. Core lumps every coin on the actor into one purse and counts it
  //    in WHOLE stones, dropping the remainder; that figure cannot be changed,
  //    so it is taken back out here and what the purse weighs put in its place
  //    — each row's count over how many of that coin make a stone, part-stones
  //    kept. Where a row has no rate to weigh by, core's figure stands whole.
  const coins = actor.items.filter(isCurrency);
  if (coins.length && coins.every((c) => perStoneOf(c))) delta += sumWeight6(coins) - coreCoin6(actor);

  // 6. Load the character's own effects add (a recorded wound's, and the
  //    correction that rates an equipped shield by its variant, stored on the
  //    loadout effect). Core rebuilds
  //    `system.encumbrance` after effects apply, dropping a figure an effect put
  //    on it, so the net of the changes is added to the rebuilt sum here, once.
  delta += effectLoad6(actor);

  return delta;
}

/** What core's own encumbrance sum added for the actor's coin, in weight6. */
function coreCoin6(actor) {
  const stone = Number(actor.getTotalMoneyEncumbrance?.()?.stone);
  return Number.isFinite(stone) ? stone * STONE : 0;
}
