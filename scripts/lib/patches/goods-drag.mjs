// @ts-check
/* global game, Hooks, foundry */
/**
 * Core patch: the goods rows core leaves un-draggable, and the mint bug that
 * opens once they are.
 *
 * `ActorSheetV2` binds its drag sources with `dragSelector: ".draggable"`, and
 * core's inventory template puts that class on a handle inside each row it
 * makes draggable (the item name), leaving the rest of the row, its quantity
 * input included, free to be clicked and selected. A coin row has no handle at
 * all, so it is never bound as a drag source, silently: no `dragstart` fires
 * and nothing of ours runs to explain why. The system is a read-only
 * reference, so the class is added to that row after render and the sheet's
 * own DragDrop is re-bound — `DragDrop.bind` assigns `ondragstart` element by
 * element, so a class added afterwards stays inert until that pass runs again;
 * binding twice is safe because those handlers are assigned, not stacked.
 *
 * Which rows qualify is read from the DATA, never a type name: a row with no
 * handle of its own (not `.draggable`, no `.draggable` inside it or around it)
 * is a drag source when its `data-item-id` resolves to goods on this actor,
 * via the same `isGoods` storage and containers already gate on.
 *
 * Making coin draggable at all opens two core paths that must not run once it
 * is: `_onDropItem`'s money branch adds one to the row's quantity on a same-
 * actor drop (a re-sort for every other type), and does the same to the
 * receiver on a cross-actor drop without debiting the giver. Both are guarded
 * here, beside the class that opened them: a same-actor money drop is routed
 * to a plain sort, and a cross-actor one to `handOver`, the family's existing
 * transfer. Coin with no actor behind it takes the same road every other
 * arrival does (`deliverDrop`), because core's own credit finds the row by
 * document id and so makes a second row of any coin that has ever travelled.
 *
 * Foundry's own `ActorSheetV2._onDropItem` has the same fault by a shorter
 * road — an item off another actor is created again on this one and the
 * giver's is left alone — and every actor sheet that states no drop handler
 * of its own inherits it. That method is guarded too, so coin is copied by no
 * sheet (`landCoin` is the one statement of where a dropped coin goes). A
 * sheet whose actor lists no goods takes no coin at all: handed over it would
 * leave the giver for an actor no sheet lists goods on. The module's own such
 * sheets — a faction's, a unit's, a party's — refuse every kind of goods in
 * their own drop, ahead of this method; the guard is what a sheet another
 * module registers falls to.
 * See docs/lib/DECISIONS.md, "Goods the system leaves un-draggable are marked
 * — and only those", "Coin made draggable is guarded against minting
 * itself", and "Currency is one stack with one count, weighed by how many
 * make a stone".
 */
import { isCurrency, isGoods } from "../item-model.mjs";
import { MODULE_ID } from "../constants.mjs";
import { deliverDrop, describedPart, landCoin, listsGoods, refuseGoods, takeGear } from "../bundles.mjs";
import { elementOf } from "../util.mjs";
import { isRecord } from "../sheet-rows.mjs";
import { copyVariations } from "../../equipment/variation-items.mjs";

/** @typedef {Item.Stored} DroppedItem */
/** @typedef {{actor: Actor.Stored, _onSortItem?: (event: Event, item: DroppedItem) => unknown}} DropSheet */
/** @typedef {(this: DropSheet, event: Event, item: DroppedItem, ...rest: unknown[]) => Promise<unknown>} DropItem */

/**
 * A stored object's member, or undefined where the value is not an object.
 * @param {unknown} value
 * @param {string} key
 * @returns {unknown}
 */
const memberOf = (value, key) => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined);

/**
 * Whether a value is a sheet's `_onDropItem`, the one method both guards wrap.
 * @param {unknown} value
 * @returns {value is DropItem}
 */
const isDropItem = (value) => typeof value === "function";

/**
 * Whether a value is an Item document, by its `documentName`.
 * @param {unknown} value
 * @returns {value is Item.Stored}
 */
const isItemDoc = (value) => isRecord(value) && value["documentName"] === "Item";

/**
 * Core's application classes, absent in a bare runtime.
 * @returns {{sheets?: {ActorSheetV2?: {prototype?: unknown}}} | undefined}
 */
function applicationClasses() {
  return foundry.applications;
}

/**
 * The game's system, absent in a bare runtime.
 * @returns {{id?: string} | undefined}
 */
function gameSystem() {
  return game.system;
}

/**
 * Mark every goods row that has no drag handle, then re-bind the sheet's
 * DragDrop once if any row changed. A row has a handle of its own when it is
 * `.draggable` itself, holds a `.draggable` descendant (core's item name), or
 * sits inside a `.draggable` ancestor; such a row is left as the sheet drew it.
 * A row that names an effect as well (`data-effect-id`) is that effect's, not goods.
 * Exported for the suite that drives it; the render hook is the one caller.
 * @param {unknown} app
 * @param {Element | ArrayLike<Element> | null | undefined} element
 */
export function markGoodsDraggable(app, element) {
  if (gameSystem()?.id !== "acks") return;
  const actor = memberOf(app, "actor") ?? memberOf(app, "document");
  const items = memberOf(actor, "items");
  const get = memberOf(items, "get");
  if (!memberOf(items, "size") || typeof get !== "function") return;
  const root = elementOf(element);
  if (!root) return;

  let marked = false;
  /** @type {NodeListOf<HTMLElement>} */
  const rows = root.querySelectorAll("[data-item-id]:not(.draggable, [data-effect-id])");
  for (const row of rows) {
    if (row.querySelector(".draggable") || row.closest(".draggable")) continue;
    /** @type {unknown} */
    const item = Reflect.apply(get, items, [row.dataset["itemId"]]);
    if (!item || !isGoods(item)) continue;
    row.classList.add("draggable");
    marked = true;
  }
  // Re-bind only when a row actually changed: bind() re-walks the whole subtree.
  const dragDrop = memberOf(app, "_dragDrop");
  const bind = memberOf(dragDrop, "bind");
  if (marked && typeof bind === "function") Reflect.apply(bind, dragDrop, [root]);
}

let dropGuarded = false;

/**
 * Close the self-drop credit on the sheet class the rendered app inherits from.
 *
 * The system's sheet classes are module-private — there is no global path for
 * libWrapper to name — so the prototype is reached through a live instance. It
 * is found by asking WHO OWNS `_onDropItemMoney`, never by walking a fixed
 * number of links: the character and monster sheets both subclass the shared
 * base, and the depth is the system's business, not ours.
 * @param {object} app
 */
function guardMoneySelfDrop(app) {
  if (dropGuarded) return;
  /** @type {object | null} */
  let proto = Reflect.getPrototypeOf(app);
  while (proto && !Object.hasOwn(proto, "_onDropItemMoney")) proto = Reflect.getPrototypeOf(proto);
  const found = memberOf(proto, "_onDropItem");
  if (!proto || !isDropItem(found)) return;
  const inner = found;

  /**
   * @this {DropSheet}
   * @param {Event} event
   * @param {DroppedItem} item
   * @param {...unknown} rest
   * @returns {Promise<unknown>}
   */
  async function onDropItem(event, item, ...rest) {
    if (isCurrency(item)) {
      const source = item.parent;
      if (source?.uuid === this.actor.uuid) {
        // Exactly what the Foundry base class does for every other type: the
        // drop reorders the row and writes nothing to quantity.
        await this._onSortItem?.(event, item);
        return item;
      }
      await landCoin(this.actor, item);
      return null;
    }
    const taken = await takeGear(this.actor, item);
    if (taken) return taken.landed;
    return inner.call(this, event, item, ...rest);
  }
  Reflect.set(proto, "_onDropItem", onDropItem);
  dropGuarded = true;
}

/**
 * Close the copy on every sheet that takes Foundry's own drop: the follower
 * card and any sheet another module registers. Gear off another actor is handed
 * over (`takeGear`). Coin from
 * elsewhere goes where `landCoin` sends it when the sheet's actor lists the
 * goods it carries (`listsGoods`), and is refused with a warning — neither
 * moved nor copied — when it does not (`refuseGoods`). A drop within one
 * actor is the base class's own re-sort, which writes no count. An item copied
 * onto an actor takes the variations it holds with it (`copyVariations`), and a
 * kit description lands as the item it stands for (`deliverDrop`). Wrapped
 * through libWrapper where it is loaded, so another module's wrapper on the
 * same method composes with this one.
 */
function guardBaseCoinDrop() {
  /** @type {unknown} */
  const base = applicationClasses()?.sheets?.ActorSheetV2?.prototype;
  const found = memberOf(base, "_onDropItem");
  if (!isRecord(base) || !isDropItem(found)) return;
  const inner = found;
  /**
   * @this {DropSheet}
   * @param {(event: Event, item: DroppedItem, ...rest: unknown[]) => Promise<unknown>} wrapped
   * @param {Event} event
   * @param {DroppedItem} item
   * @param {...unknown} rest
   * @returns {Promise<unknown>}
   */
  async function guard(wrapped, event, item, ...rest) {
    if (isCurrency(item) && item.parent?.uuid !== this.actor.uuid) {
      if (listsGoods(this.actor)) await landCoin(this.actor, item);
      else refuseGoods(this.actor);
      return null;
    }
    if (describedPart(item) && item.parent?.documentName !== "Actor") {
      if (!listsGoods(this.actor)) refuseGoods(this.actor);
      else if (this.actor.isOwner) await deliverDrop(this.actor, item);
      return null;
    }
    const taken = await takeGear(this.actor, item);
    if (taken) return taken.landed;
    const made = await wrapped(event, item, ...rest);
    // An item copied onto another actor arrives without the variation
    // documents beside it, which its own data does not carry.
    if (item.parent?.uuid !== this.actor.uuid) {
      for (const copy of [made].flat()) if (isItemDoc(copy) && copy.parent?.uuid === this.actor.uuid) await copyVariations(item, copy);
    }
    return made;
  }
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, "foundry.applications.sheets.ActorSheetV2.prototype._onDropItem", guard, "MIXED");
    return;
  }
  /**
   * @this {DropSheet}
   * @param {Event} event
   * @param {DroppedItem} item
   * @param {...unknown} rest
   * @returns {Promise<unknown>}
   */
  function onDropItem(event, item, ...rest) {
    return guard.call(this, inner.bind(this), event, item, ...rest);
  }
  base["_onDropItem"] = onDropItem;
}

/**
 * The system's id, or undefined before it is known.
 * @returns {string | undefined}
 */
const systemId = () => gameSystem()?.id;

/** Install the patch. Every actor sheet render is checked; only goods are touched. */
export function installGoodsDrag() {
  try {
    guardBaseCoinDrop();
  } catch (error) {
    console.error(`${MODULE_ID} | coin drop guard failed`, error);
  }
  Hooks.on("renderActorSheetV2", (app, element) => {
    try {
      if (systemId() === "acks") guardMoneySelfDrop(app);
      markGoodsDraggable(app, element);
    } catch (error) {
      console.error(`${MODULE_ID} | goods drag patch failed`, error);
    }
  });
}
