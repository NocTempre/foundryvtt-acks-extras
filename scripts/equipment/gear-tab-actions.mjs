// @ts-check
/* global foundry, game, ui */
/**
 * What a sheet does with the Equipment tab the gear-tab builder draws
 * (`gear-tab.mjs`): the handlers behind its buttons, the drops on its places,
 * and the bindings no click action reaches. A sheet spreads
 * `GEAR_TAB_ACTIONS` into its actions (each is called with that sheet as
 * `this`), lists `GEAR_TAB_VIEW_ACTIONS` among those a seat that cannot edit
 * keeps, calls `dropOnGearTab` from its `_onDropItem` and `bindGearTab` after
 * each render, builds the tab with `openPilesOf(sheet)` and, as a `WatchMixin`
 * window, lists `gearWatchList` among its watched hooks and calls
 * `notePileReach` after each build.
 */
import { MODULE_ID } from "./constants.mjs";
import { LANG } from "../character-sheet/constants.mjs";
import { libStorage, makeLoc } from "../lib/util.mjs";
import { getPath } from "../lib/dotted-path.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ITEM_TYPE, WIELDED_WEAPON } from "../lib/vocab.mjs";
import { companionSlots, openCompanionPicker, releaseCompanion } from "../abilities/companions.mjs";
import { scatterFrom } from "./caltrops-scatter.mjs";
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
import { rollAction } from "../lib/throw-dialog.mjs";
import { annotateItem } from "./api.mjs";
import { rowsSettled } from "./weapon-rows.mjs";
import { splitOne } from "./item-sheet/stack.mjs";
import { isEquippable, isCurrency, isLocked, joinInTurn } from "../lib/item-model.mjs";
import { promptDivide, promptUse } from "../lib/stack-prompt.mjs";
import { blindTo, fillOf } from "../lib/stack-fill.mjs";
import { consolidate, planConsolidate } from "./consolidate.mjs";
import { dropBundle, landCoin, takeGear } from "../lib/bundles.mjs";
import { actorInFight } from "../lib/actor-read.mjs";
import { setPinnedPlace, pinnedPlaces } from "../location/reach.mjs";
import { setDown } from "../location/ground.mjs";
import { openStashDialog } from "../location/apps/stash-dialog.mjs";
import { getDown, mountOf } from "../lib/mount.mjs";
import { isGroundPile } from "../lib/place.mjs";
import { isCreature, isListed, isOursOrPile, movesForPiles, pileReachKey, seatIsGM, takeFromPile } from "./gear-tab.mjs";

/**
 * A sheet showing the Equipment tab, as these handlers read one.
 * @typedef {object} GearSheet
 * @property {Actor.Stored} actor
 * @property {HTMLElement} element
 * @property {() => unknown} render
 */

/** @typedef {(this: GearSheet, event: Event, target: HTMLElement) => unknown} GearAction */

/** @typedef {{item: {id: string}, index: number, companion: {sheet?: unknown} | null}} CompanionSlot */

/** @typedef {{storedItems(provider: object, opts?: {ownerUuid?: string | null}): {id: string}[], retrieve(provider: object, target: object, spec: {id: string}[]): Promise<unknown>}} PileStorage */

const loc = makeLoc(LANG);

/**
 * Write dotted fields on an item: the document types do not list every system field a row's control reaches.
 * @param {Item.Stored} item
 * @param {Record<string, unknown>} changes
 */
const writeItem = (item, changes) => item.update(/** @type {never} */ (changes));

/**
 * The nearest element at or above `target` that matches `selector`, or null.
 * @param {Element | null | undefined} target
 * @param {string} selector
 * @returns {HTMLElement | null}
 */
const near = (target, selector) => /** @type {HTMLElement | null} */ (target?.closest(selector) ?? null);

/**
 * Open a document's sheet, forced to the front.
 * @param {{sheet?: unknown} | null | undefined} doc
 */
const openSheet = (doc) => {
  /** @type {{render(options: {force: boolean}): unknown} | null | undefined} */ (doc?.sheet)?.render({ force: true });
};

/** @type {WeakMap<object, Set<string>>} The piles each sheet has unfolded: sheet-local state that survives the re-render every change causes. */
const OPEN_PILES = new WeakMap();

/**
 * The uuids of the piles this sheet's tab lists unfolded; the set the builder reads and `placeFold` writes.
 * @param {object} sheet
 * @returns {Set<string>}
 */
export function openPilesOf(sheet) {
  let open = OPEN_PILES.get(sheet);
  if (!open) {
    open = new Set();
    OPEN_PILES.set(sheet, open);
  }
  return open;
}

/** @type {WeakMap<object, string>} The piles each sheet's actor reached at its last render (`pileReachKey`). */
const PILE_REACH = new WeakMap();

/**
 * Record which piles the sheet's actor reaches, at each render the tab is built
 * for, so a later move that changes none of them draws nothing (`gearWatchList`).
 * @param {GearSheet} sheet
 */
export function notePileReach(sheet) {
  PILE_REACH.set(sheet, pileReachKey(sheet.actor));
}

/** @typedef {{documentName?: string, id?: string, parent?: {documentName?: string, id?: string} | null}} WatchedDoc */

/**
 * The hooks a window showing the tab watches (`WatchMixin`): a place or a pile
 * changing, what a place holds, a pile's removal, and a token move, arrival or
 * departure that changes the piles the actor stands at. `related` says which other actors the sheet lists,
 * and defaults to the world's places; a sheet that lists more (a character's
 * hirelings and mount) passes its wider test.
 * @param {GearSheet} sheet
 * @param {{related?: (doc: WatchedDoc | null | undefined) => boolean}} [opts]
 * @returns {import("../lib/watch-mixin.mjs").WatchEntry[]}
 */
export function gearWatchList(sheet, { related: wider } = {}) {
  const places = () => new Set((libStorage()?.providers() ?? []).map((/** @type {{id: string}} */ p) => p.id));
  /** @type {(doc: WatchedDoc | null | undefined) => boolean} */
  const related = wider ?? ((doc) => doc?.documentName === "Actor" && doc.id !== sheet.actor.id && places().has(doc.id ?? ""));
  /** @param {WatchedDoc | null | undefined} doc */
  const watchActor = (doc) => related(doc);
  // A pile that is deleted is already out of `providers()` when the hook
  // fires, so `related` no longer names it; its own flag still says it was one.
  // What a pile holds changing needs no hook of its own: every provider's id is
  // in `related`, so `watchItem` answers.
  /** @param {WatchedDoc | null | undefined} doc */
  const watchPile = (doc) => doc?.documentName === "Actor" && isGroundPile(doc);
  /** @param {WatchedDoc | null | undefined} doc */
  const watchItem = (doc) => related(doc?.parent);
  // A move answers only when it is this actor's or a pile's and changes which
  // piles the actor stands at: the bystander row and its Take come and go with it.
  /**
   * @param {unknown} doc the token updated
   * @param {object} changes
   */
  const watchMove = (doc, changes) => movesForPiles(sheet.actor, /** @type {TokenDocument} */ (doc), changes) && pileReachKey(sheet.actor) !== (PILE_REACH.get(sheet) ?? "");
  // The actor's own token arriving or leaving, or a pile's, changes them as a move does.
  /** @param {unknown} doc the token created or deleted */
  const watchPlaced = (doc) => isOursOrPile(sheet.actor, /** @type {TokenDocument} */ (doc)) && pileReachKey(sheet.actor) !== (PILE_REACH.get(sheet) ?? "");
  return [
    ["updateActor", watchActor], ["deleteActor", watchActor], ["deleteActor", watchPile],
    ["createItem", watchItem], ["updateItem", watchItem], ["deleteItem", watchItem],
    ["updateToken", watchMove], ["createToken", watchPlaced], ["deleteToken", watchPlaced],
  ];
}

/**
 * The item of the sheet's actor that the row holding `target` names, or null.
 * @param {{actor: Actor.Stored}} sheet
 * @param {Element | null | undefined} target
 * @returns {Item.Stored | null}
 */
function gearItemOf(sheet, target) {
  const id = near(target, "[data-item-id]")?.dataset["itemId"];
  return id ? (sheet.actor.items.get(id) ?? null) : null;
}

/**
 * The place a control's row names (`data-place-uuid`), resolved without awaiting, or null.
 * @param {Element | null | undefined} target
 */
function placeOf(target) {
  const uuid = near(target, "[data-place-uuid]")?.dataset["placeUuid"];
  return uuid ? libStorage()?.resolveActorSync(uuid) ?? null : null;
}

/**
 * The companion slot a row names: its ability and the effect's index.
 * @param {GearSheet} sheet
 * @param {HTMLElement} target
 */
function companionSlotOf(sheet, target) {
  const row = near(target, "[data-ability-id]");
  const item = sheet.actor.items.get(row?.dataset["abilityId"] ?? "");
  return item && row ? { item, index: Number(row.dataset["slot"]) } : null;
}

/**
 * Pin a place dropped on the sheet to its actor, the tab's way to a first place
 * to keep goods (its empty hint says so); false when the drop is not a place
 * or the viewer does not own the sheet's actor.
 * @param {GearSheet} sheet
 * @param {Actor} dropped
 * @returns {Promise<boolean>}
 */
export async function pinDroppedPlace(sheet, dropped) {
  if (!sheet.actor.isOwner || !libStorage()?.isProvider(dropped)) return false;
  await setPinnedPlace(sheet.actor, dropped.uuid, true);
  ui.notifications.info(game.i18n.format("ACKS-LOCATION.storage.pinned", { name: dropped.name }));
  return true;
}

/**
 * Actions that only LOOK on the Equipment tab: open a sheet, fold a list. They
 * stay live on a sheet the viewer cannot edit.
 */
export const GEAR_TAB_VIEW_ACTIONS = Object.freeze(["placeOpen", "placeFold", "companionOpen", "mountOpen", "itemEdit"]);

/** @type {Record<string, GearAction | {handler: GearAction, buttons: number[]}>} The Equipment tab's handlers, keyed by their `data-action` names. Each is invoked by AppV2 with the sheet as `this`. */
export const GEAR_TAB_ACTIONS = {
  itemEdit(_event, target) {
    openSheet(gearItemOf(this, target));
  },

  /** Add a blank item of the button's type and open it. A weapon a creature is given is marked a wielded weapon, so it never reads as a claw of its body. */
  async gearCreate(_event, target) {
    const type = target.dataset["type"];
    if (!type) return;
    const marked = isCreature(this.actor) && type === ITEM_TYPE.weapon;
    const data = { name: loc(`items.new.${type}`), type, ...(marked ? { flags: { [MODULE_ID]: { naturalWeapon: WIELDED_WEAPON } } } : {}) };
    const [created] = await this.actor.createEmbeddedDocuments("Item", [/** @type {never} */ (data)]);
    openSheet(created);
  },

  async itemDelete(_event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    if (!(await confirmDelete({ name: item.name }))) return;
    await item.delete();
  },

  itemShow(_event, target) {
    const item = gearItemOf(this, target);
    const card = getPath(item, "showChatCard");
    if (typeof card === "function") card.call(item);
  },

  async itemFavorite(_event, target) {
    const item = gearItemOf(this, target);
    if (item && "favorite" in item.system) await writeItem(item, { "system.favorite": !getPath(item, "system.favorite") });
  },

  async toggleEquip(_event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    if (item.type === ITEM_TYPE.weapon) await (getPath(item, "system.equipped") ? sheatheItem(item) : drawItem(item));
    else await writeItem(item, { "system.equipped": !getPath(item, "system.equipped") });
  },

  async toggleWear(_event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const worn = Boolean(getPath(item.getFlag(MODULE_ID, "gear"), "wornAt"));
    await (worn ? removeItem(item) : wearItem(item, target.dataset["slot"]));
  },

  async cycleGrip(_event, target) {
    const item = gearItemOf(this, target);
    if (item) await cycleGrip(item);
  },

  /** Save what is in the character's hands as the set the button names. */
  async weaponSetRemember(_event, target) {
    if (!this.actor.isOwner) return;
    await rememberSet(this.actor, /** @type {"melee" | "ranged"} */ (target.dataset["set"]));
  },

  /** Switch to the set the button names, by the gesture it names, and tell the table. */
  async weaponSetSwitch(_event, target) {
    if (!this.actor.isOwner) return;
    await runSwitch(this.actor, /** @type {"melee" | "ranged"} */ (target.dataset["set"]), /** @type {"sheatheDraw" | "dropDraw"} */ (target.dataset["gesture"]));
  },

  /** Pick an away weapon up from its row. */
  async pickUpItem(_event, target) {
    const item = gearItemOf(this, target);
    if (item && this.actor.isOwner) await runPickUp(this.actor, item);
  },

  async cycleStrap(_event, target) {
    const item = gearItemOf(this, target);
    if (item) await cycleStrap(item);
  },

  async lightAction(_event, target) {
    const { light = "", lightId, lightType } = target.dataset;
    const payload = light === "light" ? { lightType, bearerId: this.actor.id } : { lightId };
    await declareLightAction(this.actor, light, payload);
  },

  async readyTorch(_event, target) {
    const item = gearItemOf(this, target);
    if (item) await prepareTorch(this.actor, item);
  },

  async takeOut(_event, target) {
    const item = gearItemOf(this, target);
    if (item) await takeOut(item);
  },

  async splitStack(_event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const created = await splitOne(item);
    if (created) ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.itemSheet.equip.splitDone", { name: created.name }));
  },

  async divideStack(_event, target) {
    await promptDivide(gearItemOf(this, target));
  },

  /** Use… on a row: ask how much and spend it through the stack's own store, in a fight or out of one. */
  async useStack(_event, target) {
    const item = gearItemOf(this, target);
    if (!item || !this.actor.isOwner) return;
    const fill = fillOf(item);
    if (fill?.unseen && !seatIsGM()) return;
    await promptUse(item, { omitCount: blindTo(fill) });
  },

  /**
   * Consolidate on a row. In a fight a player is told it waits and nothing is
   * written; the Judge is warned and it goes ahead, as does a draw from a locked
   * container the seat holds no key to (`passLock`).
   */
  async consolidateStack(_event, target) {
    const item = gearItemOf(this, target);
    if (!item || !this.actor.isOwner) return;
    const plan = planConsolidate(this.actor, item);
    if (!plan.draws.length) return;
    if (actorInFight(this.actor)) {
      const judge = seatIsGM();
      notifyGuidance("warn", game.i18n.format(judge ? "ACKS-EQUIPMENT.consolidate.inFightJudge" : "ACKS-EQUIPMENT.consolidate.inFightPlayer", { name: this.actor.name }));
      if (!judge) return;
    }
    for (const box of plan.bypassed) await passLock(this.actor, box, "consolidate");
    await consolidate(this.actor, item);
  },

  async containerToggle(_event, target) {
    const item = gearItemOf(this, target);
    if (item) await setConcealed(item, !getPath(item.getFlag(MODULE_ID, "container"), "concealed"));
  },

  async containerLock(_event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const locked = isLocked(item);
    if (locked && !(await passLock(this.actor, item, "unlock"))) return;
    await (locked ? setOpened(item, true) : setLocked(item, true));
  },

  async containerPick(_event, target) {
    const item = gearItemOf(this, target);
    if (item) await pickLock(this.actor, item);
  },

  containerBash: rollAction(/** @type {(this: GearSheet, event: Event, target: HTMLElement) => Promise<void>} */ async function containerBash(event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    const fragile = Boolean(getPath(item.getFlag(MODULE_ID, "container"), "fragile"));
    const confirm = () => foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize("ACKS-EQUIPMENT.container.bash") },
      content: `<p>${game.i18n.format(fragile ? "ACKS-EQUIPMENT.container.bashConfirmFragile" : "ACKS-EQUIPMENT.container.bashConfirm", { name: item.name })}</p>`,
    });
    await bashOpen(this.actor, item, { ask: true, event, confirm });
  }),

  async containerEmpty(_event, target) {
    const item = gearItemOf(this, target);
    if (!item) return;
    if (!(await passLock(this.actor, item, "empty"))) return;
    const n = await emptyContainer(this.actor, item);
    if (n) ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.container.emptied", { n: String(n), name: item.name }));
  },

  // `setDown` says how it went itself (a refusal, or the Judge's warning), so
  // nothing is notified here.
  async containerSetDown(_event, target) {
    const item = gearItemOf(this, target);
    if (item) await setDown(this.actor, item);
  },

  caltropsScatter: rollAction(async function scatterCaltrops(event, target) {
    const item = gearItemOf(this, target);
    if (item) await scatterFrom(this.actor, item, event);
  }),

  async annotateAll() {
    await rowsSettled();
    let n = 0;
    for (const item of this.actor.items) {
      if (!isListed(this.actor, item)) continue;
      if (await annotateItem(item)) n++;
    }
    ui.notifications.info(game.i18n.format("ACKS-EQUIPMENT.container.annotated", { n: String(n) }));
  },

  companionOpen(_event, target) {
    const slot = companionSlotOf(this, target);
    const found = slot && /** @type {CompanionSlot[]} */ (companionSlots(this.actor)).find((s) => s.item.id === slot.item.id && s.index === slot.index);
    openSheet(found?.companion);
  },

  async companionChoose(_event, target) {
    const slot = companionSlotOf(this, target);
    if (slot) await openCompanionPicker(this.actor, slot.item, slot.index);
  },

  async companionRelease(_event, target) {
    const slot = companionSlotOf(this, target);
    if (slot) await releaseCompanion(this.actor, slot.item, slot.index);
  },

  placeOpen(_event, target) {
    openSheet(placeOf(target));
  },

  async placeDeposit(_event, target) {
    const place = placeOf(target);
    if (place) await openStashDialog(this.actor, place);
  },

  async placeRetrieveAll(_event, target) {
    const place = placeOf(target);
    const api = /** @type {PileStorage | undefined} */ (libStorage());
    if (!place || !api) return;
    const spec = api.storedItems(place, { ownerUuid: this.actor.uuid }).map((i) => ({ id: i.id }));
    if (spec.length) await api.retrieve(place, this.actor, spec);
  },

  /** Unfold or fold the list of what lies in a pile. */
  placeFold(_event, target) {
    const uuid = near(target, "[data-place-uuid]")?.dataset["placeUuid"];
    if (!uuid) return;
    const open = openPilesOf(this);
    if (open.has(uuid)) open.delete(uuid);
    else open.add(uuid);
    this.render();
  },

  /** Take one line of a pile onto this character, loose (`takeFromPile`). */
  async pileTake(_event, target) {
    const line = near(target, "[data-pile-line]");
    const pile = placeOf(target);
    if (!line || !pile) return;
    await takeFromPile(this.actor, pile, line.dataset["pileLine"] ?? "", line);
  },

  async placePin(_event, target) {
    const place = placeOf(target);
    if (!place) return;
    await setPinnedPlace(this.actor, place.uuid, !pinnedPlaces(this.actor).has(place.uuid));
    this.render();
  },

  mountOpen() {
    openSheet(mountOf(this.actor));
  },

  async mountDismount() {
    await getDown(this.actor);
  },
};

/**
 * The move a drop on one of the tab's zones makes to an item the actor holds:
 * into a container, onto a wear slot, or off the body or out of its box.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} own the dropped item
 * @param {string} zone the zone's `data-drop`, `<kind>:<key>`
 */
async function moveOwn(actor, own, zone) {
  const [kind, key = ""] = zone.split(":", 2);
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
    else if (isEquippable(own) && getPath(own, "system.equipped")) await writeItem(own, { "system.equipped": false });
    else await removeItem(own);
  }
}

/**
 * An item of the sheet's actor dropped on a zone moves it: onto a place it is
 * worn there, onto a container it is stored, onto the loose column it is
 * taken off or out. A stack dropped on another row of the same thing joins
 * it (`joinInTurn`). A bundle arrives as the goods it lists (`dropBundle`),
 * never as a bundle this sheet cannot show. Coin is never copied: off
 * another actor it is handed over, as gear is (`takeGear`), and from nobody it lands on the row of
 * its own kind (`landCoin`). A weapon a creature is given arrives marked a
 * wielded weapon, as its Add button marks one. Anything else is the ordinary arrival.
 * @param {GearSheet} sheet
 * @param {DragEvent} event
 * @param {Item.Stored} item the dropped item
 * @returns {Promise<{result: unknown}|null>} what the sheet's drop answers, or null where the drop is not the tab's and goes on to core
 */
export async function dropOnGearTab(sheet, event, item) {
  const actor = sheet.actor;
  const zone = near(/** @type {Element | null} */ (event.target), "[data-drop]")?.dataset["drop"] ?? null;
  if (actor.uuid === item.parent?.uuid) {
    const own = actor.items.get(item.id);
    if (!own || !zone) return { result: null };
    try {
      await moveOwn(actor, own, zone);
      // A stack let go on another row of the same thing joins it, once the
      // move above has put the two in the same place. The move may have
      // queued a fold of the same two rows, so the join takes its turn after it.
      const onto = gearItemOf(sheet, /** @type {Element | null} */ (event.target));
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
  const taken = await takeGear(actor, item);
  if (taken) {
    if (taken.landed && isCreature(actor) && item.type === ITEM_TYPE.weapon) await taken.landed.setFlag(MODULE_ID, "naturalWeapon", WIELDED_WEAPON);
    return { result: taken.landed };
  }
  if (isCreature(actor) && item.type === ITEM_TYPE.weapon) {
    const data = item.toObject();
    const flags = { ...data.flags, [MODULE_ID]: { ...data.flags[MODULE_ID], naturalWeapon: WIELDED_WEAPON } };
    const [created] = await actor.createEmbeddedDocuments("Item", [/** @type {never} */ ({ ...data, flags })]);
    return { result: created };
  }
  return null;
}

/**
 * Wire what a click action cannot reach, after each render: the drop zones'
 * highlight and a Weapon sets select, which records its choice on the set
 * (`setSlot`), not on the form. A choice the set refuses leaves the select as
 * it was: the redraw restores the stored value. Each is wired once
 * (`data-wired`), so a band-only render, which keeps them, adds no second listener.
 * @param {GearSheet} sheet the sheet, after a render
 */
export function bindGearTab(sheet) {
  for (const zone of /** @type {NodeListOf<HTMLElement>} */ (sheet.element.querySelectorAll("[data-drop]"))) {
    if (zone.dataset["wired"]) continue;
    zone.dataset["wired"] = "1";
    zone.addEventListener("dragenter", () => {
      zone.classList.add("is-over");
    });
    zone.addEventListener("dragleave", () => {
      zone.classList.remove("is-over");
    });
    zone.addEventListener("drop", () => {
      zone.classList.remove("is-over");
    });
  }
  for (const select of /** @type {NodeListOf<HTMLSelectElement>} */ (sheet.element.querySelectorAll("select[data-weapon-set-slot]"))) {
    if (select.dataset["wired"]) continue;
    select.dataset["wired"] = "1";
    select.addEventListener("change", (ev) => {
      ev.stopImmediatePropagation();
      const { set, slot } = select.dataset;
      setSlot(sheet.actor, /** @type {"melee" | "ranged"} */ (set), /** @type {"main" | "off" | "grip"} */ (slot), select.value || null)
        .then((result) => {
          if (!result.ok) sheet.render();
        })
        .catch((/** @type {unknown} */ error) => {
          console.error(`${MODULE_ID} | weapon set choice failed`, error);
        });
    });
  }
}
