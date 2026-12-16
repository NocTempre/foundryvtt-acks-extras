/* global foundry, game, ui */
/**
 * What a sheet does with the Equipment tab the gear-tab builder draws
 * (`gear-tab.mjs`): the handlers behind its buttons, the drops on its places,
 * and the bindings no click action reaches. A sheet spreads
 * `GEAR_TAB_ACTIONS` into its actions (each is called with that sheet as
 * `this`), lists `GEAR_TAB_VIEW_ACTIONS` among those a seat that cannot edit
 * keeps, calls `dropOnGearTab` from its `_onDropItem` and `bindGearTab` after
 * each render, and builds the tab with `openPilesOf(sheet)`.
 */
import { MODULE_ID } from "./constants.mjs";
import { LANG } from "../character-sheet/constants.mjs";
import { libStorage, makeLoc } from "../lib/util.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { companionSlots, openCompanionPicker, releaseCompanion } from "../abilities/companions.mjs";
import { drawItem, sheatheItem, looseWeapon, wearItem, removeItem, prepareTorch } from "./actions.mjs";
import { placeItem } from "./placement.mjs";
import { wearLabel } from "./wear.mjs";
import { cycleGrip } from "./loadout.mjs";
import { rememberSet, setSlot } from "./weapon-sets.mjs";
import { runSwitch, runPickUp } from "./weapon-set-actions.mjs";
import { cycleStrap } from "./overlays/shield-variants.mjs";
import { declareLightAction } from "./sheet.mjs";
import { takeOut, storeIn, setConcealed, setLocked, setOpened, emptyContainer, containedIn, isContainer } from "./containers.mjs";
import { pickLock, bashOpen, passLock } from "./locks.mjs";
import { annotateItem } from "./api.mjs";
import { splitOne } from "./item-sheet/stack.mjs";
import { isEquippable, isGoods, isCurrency, isLocked, joinInTurn } from "../lib/item-model.mjs";
import { promptDivide, promptUse } from "../lib/stack-prompt.mjs";
import { blindTo, fillOf } from "../lib/stack-fill.mjs";
import { consolidate, planConsolidate } from "./consolidate.mjs";
import { dropBundle, landCoin } from "../lib/bundles.mjs";
import { actorInFight } from "../lib/actor-read.mjs";
import { setPinnedPlace, pinnedPlaces } from "../location/reach.mjs";
import { setDown } from "../location/ground.mjs";
import { openStashDialog } from "../location/apps/stash-dialog.mjs";
import { dismount, mountOf } from "../lib/mount.mjs";
import { takeFromPile } from "./gear-tab.mjs";

const loc = makeLoc(LANG);

/** The piles each sheet has unfolded: sheet-local state that survives the re-render every change causes. */
const OPEN_PILES = new WeakMap();

/** The uuids of the piles this sheet's tab lists unfolded; the set the builder reads and `placeFold` writes. */
export function openPilesOf(sheet) {
  let open = OPEN_PILES.get(sheet);
  if (!open) {
    open = new Set();
    OPEN_PILES.set(sheet, open);
  }
  return open;
}

/** The item of the sheet's actor that the row holding `target` names, or null. */
export function gearItemOf(sheet, target) {
  const id = target?.closest?.("[data-item-id]")?.dataset.itemId;
  return id ? sheet.actor.items.get(id) : null;
}

/** The place a control's row names (`data-place-uuid`), resolved without awaiting, or null. */
function placeOf(target) {
  const uuid = target?.closest?.("[data-place-uuid]")?.dataset.placeUuid;
  return uuid ? libStorage()?.resolveActorSync?.(uuid) ?? null : null;
}

/** The companion slot a row names: its ability and the effect's index. */
function companionSlotOf(sheet, target) {
  const row = target.closest("[data-ability-id]");
  const item = sheet.actor.items.get(row?.dataset.abilityId ?? "");
  return item ? { item, index: Number(row.dataset.slot) } : null;
}

/**
 * Actions that only LOOK on the Equipment tab: open a sheet, fold a list. They
 * stay live on a sheet the viewer cannot edit.
 */
export const GEAR_TAB_VIEW_ACTIONS = Object.freeze(["placeOpen", "placeFold", "companionOpen", "mountOpen", "itemEdit"]);

/** The Equipment tab's handlers, keyed by their `data-action` names. Each is invoked by AppV2 with the sheet as `this`. */
export const GEAR_TAB_ACTIONS = {
  itemEdit(event, target) {
    gearItemOf(this, target)?.sheet?.render(true);
  },

  async itemDelete(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    if (!(await confirmDelete({ name: item.name }))) return;
    await item.delete();
  },

  itemShow(event, target) {
    gearItemOf(this, target)?.showChatCard?.();
  },

  async itemFavorite(event, target) {
    const item = gearItemOf(this, target);
    if (item && "favorite" in (item.system ?? {})) await item.update({ "system.favorite": !item.system.favorite });
  },

  async toggleEquip(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    if (item.type === ITEM_TYPE.weapon) await (item.system?.equipped ? sheatheItem(item) : drawItem(item));
    else await item.update({ "system.equipped": !item.system?.equipped });
  },

  async toggleWear(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const worn = Boolean(item.getFlag(MODULE_ID, "gear")?.wornAt);
    await (worn ? removeItem(item) : wearItem(item, target.dataset.slot));
  },

  async cycleGrip(event, target) {
    const item = gearItemOf(this, target);
    if (item) await cycleGrip(item);
  },

  /** Save what is in the character's hands as the set the button names. */
  async weaponSetRemember(event, target) {
    if (!this.actor.isOwner) return;
    await rememberSet(this.actor, target.dataset.set);
  },

  /** Switch to the set the button names, by the gesture it names, and tell the table. */
  async weaponSetSwitch(event, target) {
    if (!this.actor.isOwner) return;
    await runSwitch(this.actor, target.dataset.set, target.dataset.gesture);
  },

  /** Pick an away weapon up from its row. */
  async pickUpItem(event, target) {
    const item = gearItemOf(this, target);
    if (item && this.actor.isOwner) await runPickUp(this.actor, item);
  },

  async cycleStrap(event, target) {
    const item = gearItemOf(this, target);
    if (item) await cycleStrap(item);
  },

  async lightAction(event, target) {
    const { light, lightId, lightType } = target.dataset;
    const payload = light === "light" ? { lightType, bearerId: this.actor.id } : { lightId };
    await declareLightAction(this.actor, light, payload);
  },

  async readyTorch(event, target) {
    const item = gearItemOf(this, target);
    if (item) await prepareTorch(this.actor, item);
  },

  async takeOut(event, target) {
    const item = gearItemOf(this, target);
    if (item) await takeOut(item);
  },

  async splitStack(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const created = await splitOne(item);
    if (created) ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.itemSheet.equip.splitDone", { name: created.name }));
  },

  async divideStack(event, target) {
    await promptDivide(gearItemOf(this, target));
  },

  /** Use… on a row: ask how much and spend it through the stack's own store, in a fight or out of one. */
  async useStack(event, target) {
    const item = gearItemOf(this, target);
    if (!item || !this.actor.isOwner) return;
    const fill = fillOf(item);
    if (fill?.unseen && !game.user?.isGM) return;
    await promptUse(item, { omitCount: blindTo(fill) });
  },

  /**
   * Consolidate on a row. In a fight a player is told it waits and nothing is
   * written; the Judge is warned and it goes ahead, as does a draw from a locked
   * container the seat holds no key to (`passLock`).
   */
  async consolidateStack(event, target) {
    const item = gearItemOf(this, target);
    if (!item || !this.actor.isOwner) return;
    const plan = planConsolidate(this.actor, item);
    if (!plan.draws.length) return;
    if (actorInFight(this.actor)) {
      const judge = Boolean(game.user?.isGM);
      notifyGuidance("warn", game.i18n.format(judge ? "ACKS-EQUIPMENT.consolidate.inFightJudge" : "ACKS-EQUIPMENT.consolidate.inFightPlayer", { name: this.actor.name }));
      if (!judge) return;
    }
    for (const box of plan.bypassed) await passLock(this.actor, box, "consolidate");
    await consolidate(this.actor, item);
  },

  async containerToggle(event, target) {
    const item = gearItemOf(this, target);
    if (item) await setConcealed(item, !item.getFlag(MODULE_ID, "container")?.concealed);
  },

  async containerLock(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const locked = isLocked(item);
    if (locked && !(await passLock(this.actor, item, "unlock"))) return;
    await (locked ? setOpened(item, true) : setLocked(item, true));
  },

  async containerPick(event, target) {
    const item = gearItemOf(this, target);
    if (item) await pickLock(this.actor, item);
  },

  async containerBash(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const fragile = Boolean(item.getFlag(MODULE_ID, "container")?.fragile);
    const ok = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize("ACKS-EQUIPMENT.container.bash") },
      content: `<p>${game.i18n.format(fragile ? "ACKS-EQUIPMENT.container.bashConfirmFragile" : "ACKS-EQUIPMENT.container.bashConfirm", { name: item.name })}</p>`,
    });
    if (ok) await bashOpen(this.actor, item);
  },

  async containerEmpty(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    if (!(await passLock(this.actor, item, "empty"))) return;
    const n = await emptyContainer(this.actor, item);
    if (n) ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.container.emptied", { n, name: item.name }));
  },

  // `setDown` says how it went itself (a refusal, or the Judge's warning), so
  // nothing is notified here.
  async containerSetDown(event, target) {
    const item = gearItemOf(this, target);
    if (item) await setDown(this.actor, item);
  },

  async annotateAll() {
    let n = 0;
    for (const item of this.actor.items) {
      if (!isGoods(item)) continue;
      if (await annotateItem(item)) n++;
    }
    ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.container.annotated", { n }));
  },

  companionOpen(event, target) {
    const slot = companionSlotOf(this, target);
    const found = slot && companionSlots(this.actor).find((s) => s.item.id === slot.item.id && s.index === slot.index);
    found?.companion?.sheet?.render(true);
  },

  async companionChoose(event, target) {
    const slot = companionSlotOf(this, target);
    if (slot) await openCompanionPicker(this.actor, slot.item, slot.index);
  },

  async companionRelease(event, target) {
    const slot = companionSlotOf(this, target);
    if (slot) await releaseCompanion(this.actor, slot.item, slot.index);
  },

  placeOpen(event, target) {
    placeOf(target)?.sheet?.render(true);
  },

  async placeDeposit(event, target) {
    const place = placeOf(target);
    if (place) await openStashDialog(this.actor, place);
  },

  async placeRetrieveAll(event, target) {
    const place = placeOf(target);
    const api = libStorage();
    if (!place || !api) return;
    const spec = api.storedItems(place, { ownerUuid: this.actor.uuid }).map((i) => ({ id: i.id }));
    if (spec.length) await api.retrieve(place, this.actor, spec);
  },

  /** Unfold or fold the list of what lies in a pile. */
  placeFold(event, target) {
    const uuid = target.closest("[data-place-uuid]")?.dataset.placeUuid;
    if (!uuid) return;
    const open = openPilesOf(this);
    if (open.has(uuid)) open.delete(uuid);
    else open.add(uuid);
    this.render();
  },

  /** Take one line of a pile onto this character, loose (`takeFromPile`). */
  async pileTake(event, target) {
    const line = target.closest("[data-pile-line]");
    const pile = placeOf(target);
    if (!line || !pile) return;
    await takeFromPile(this.actor, pile, line.dataset.pileLine, line);
  },

  async placePin(event, target) {
    const place = placeOf(target);
    if (!place) return;
    await setPinnedPlace(this.actor, place.uuid, !pinnedPlaces(this.actor).has(place.uuid));
    this.render();
  },

  mountOpen() {
    mountOf(this.actor)?.sheet?.render(true);
  },

  async mountDismount() {
    await dismount(this.actor);
  },
};

/**
 * An item of the sheet's actor dropped on a zone moves it: onto a place it is
 * worn there, onto a container it is stored, onto the loose column it is
 * taken off or out. A stack dropped on another row of the same thing joins
 * it (`joinInTurn`). A bundle arrives as the goods it lists (`dropBundle`),
 * never as a bundle this sheet cannot show. Coin is never copied: off
 * another actor it is handed over, and from nobody it lands on the row of
 * its own kind (`landCoin`). Anything else is the ordinary arrival.
 * @returns {Promise<{result: *}|null>} what the sheet's drop answers, or null where the drop is not the tab's and goes on to core
 */
export async function dropOnGearTab(sheet, event, item) {
  const actor = sheet.actor;
  const zone = event.target?.closest?.("[data-drop]")?.dataset.drop ?? null;
  if (actor.uuid === item.parent?.uuid) {
    const own = actor.items.get(item.id);
    if (!own || !zone) return { result: null };
    const [kind, key] = zone.split(":", 2);
    try {
      if (kind === "container") {
        const box = actor.items.get(key);
        if (box && box.id !== own.id && isContainer(box)) await storeIn(actor, own, box);
      } else if (kind === "slot") {
        // The spanning row is keyed by the main hand and draws there. A
        // refused wear says so: the model declines gear that declares no
        // place, or not this one, and a drop that bounces in silence reads as
        // a sheet that ignored it.
        if (!(await placeItem(actor, own, key))) notifyGuidance("warn", loc("equipment.notWearable", { name: own.name, slot: wearLabel(key) }));
      } else if (kind === "loose") {
        if (containedIn(own)) await takeOut(own);
        else if (own.type === ITEM_TYPE.weapon) await looseWeapon(own);
        else if (isEquippable(own) && own.system?.equipped) await own.update({ "system.equipped": false });
        else await removeItem(own);
      }
      // A stack let go on another row of the same thing joins it, once the
      // move above has put the two in the same place. The move may have
      // queued a fold of the same two rows, so the join takes its turn after it.
      const onto = gearItemOf(sheet, event.target);
      if (onto && onto.id !== own.id) await joinInTurn(own, onto);
    } catch (error) {
      console.error(`${MODULE_ID} | drop move failed`, error);
    }
    return { result: own };
  }
  if (item.type === ITEM_TYPE.bundle) return { result: await dropBundle(actor, item) };
  if (isCurrency(item)) {
    await landCoin(actor, item);
    return { result: null };
  }
  return null;
}

/**
 * Wire what a click action cannot reach, after each render: the drop zones'
 * highlight and a Weapon sets select, which records its choice on the set
 * (`setSlot`), not on the form. A choice the set refuses leaves the select as
 * it was: the redraw restores the stored value. Each is wired once
 * (`data-wired`), so a band-only render, which keeps them, adds no second listener.
 */
export function bindGearTab(sheet) {
  for (const zone of sheet.element.querySelectorAll("[data-drop]")) {
    if (zone.dataset.wired) continue;
    zone.dataset.wired = "1";
    zone.addEventListener("dragenter", () => zone.classList.add("is-over"));
    zone.addEventListener("dragleave", () => zone.classList.remove("is-over"));
    zone.addEventListener("drop", () => zone.classList.remove("is-over"));
  }
  for (const select of sheet.element.querySelectorAll("select[data-weapon-set-slot]")) {
    if (select.dataset.wired) continue;
    select.dataset.wired = "1";
    select.addEventListener("change", (ev) => {
      ev.stopImmediatePropagation();
      const { set, slot } = select.dataset;
      setSlot(sheet.actor, set, slot, select.value || null)
        .then((result) => {
          if (!result.ok) sheet.render();
        })
        .catch((error) => console.error(`${MODULE_ID} | weapon set choice failed`, error));
    });
  }
}
