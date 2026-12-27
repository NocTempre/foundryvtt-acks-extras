/* global game, ui, foundry, Actor, Hooks, CONFIG */
/**
 * The storage manager: merge one place's holdings into another (existing or
 * newly made), reassign whose goods are whose, and turn storage on or off for
 * an actor. Every seat opens it and it works on the places the seat owns.
 *
 * Writes go direct, with no sockets; two seats at once is last-write-wins on
 * distinct items.
 * See docs/location/DECISIONS.md, "The storage manager writes direct and is
 * last-write-wins" and "The storage manager opens on any seat and works on what
 * it owns".
 */
import { makeLoc, libStorage as storage } from "../../lib/util.mjs";
import { MODULE_ID, LANG_PREFIX, LOCATION_TYPE } from "../constants.mjs";
import { vaultFor } from "../vault-sweep.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { PicksMixin } from "../../lib/picks.mjs";
import { pickOne } from "../../lib/ask.mjs";
import { countView } from "../../lib/stack-count.mjs";
import { openSingleton, openWindowOf, raiseOpenSibling } from "../../lib/open-window.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const { DialogV2 } = foundry.applications.api;

const loc = makeLoc(LANG_PREFIX);

/** A character the seat can see: a character is offered as an owner only at LIMITED or better. */
const seesCharacter = (a) => a.type === ACTOR_TYPE.character && a.testUserPermission(game.user, "LIMITED");

/**
 * Turn storage off for a place, after a confirm; refused while it holds anyone's goods.
 * @param {{name: string}} place
 * @returns {Promise<boolean>} whether it was turned off
 */
export async function stopHoldingGoods(place) {
  const api = storage();
  const held = api.storedItems(place).length;
  if (held) {
    notifyGuidance("warn", loc("manager.disableHasGoods", { name: place.name, count: held }));
    return false;
  }
  const ok = await DialogV2.confirm({
    window: { title: loc("manager.disable") },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    content: `<p>${loc("manager.disablePrompt", { name: foundry.utils.escapeHTML(place.name) })}</p>`,
  });
  if (!ok) return false;
  await api.setProvider(place, false);
  ui.notifications.info(loc("manager.disabled", { name: place.name }));
  return true;
}

/**
 * Tool for goods held across the providers the seat owns: which actor holds
 * what, whose it is, and the reassign / release actions for attribution that has
 * gone stale (a deleted owner, goods stored with no owner). A provider the seat
 * does not own is never listed, named, counted or drawn.
 */
export class StorageManager extends PicksMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  static DEFAULT_OPTIONS = {
    id: "acks-location-storage-manager",
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-location-manager", "acks-extras-win--board", "acks-extras-win--tall", "acks-extras-least--sheet"],
    window: { title: `${LANG_PREFIX}.manager.title`, resizable: true, icon: "fas fa-warehouse" },
    actions: {
      selectPlace: StorageManager.#onSelectPlace,
      toggleAll: StorageManager.#onToggleAll,
      move: StorageManager.#onMove,
      reassign: StorageManager.#onReassign,
      returnToOwners: StorageManager.#onReturnToOwners,
      enableStorage: StorageManager.#onEnableStorage,
      disableStorage: StorageManager.#onDisableStorage,
      createVault: StorageManager.#onCreateVault,
      openPlace: StorageManager.#onOpenPlace,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/location/storage-manager.hbs`, scrollable: [".acks-location-manager-goods"] },
  };

  /** uuid of the place being managed. */
  #placeUuid = null;

  /** itemId → quantity (null = whole stack). Survives re-renders; pruned each time. */
  /** @type {Set<string>} */
  #selection = new Set();

  /**
   * How many of a stack to take, by item id, kept as it is typed whether or not the row is ticked yet.
   * @type {Map<string, number>}
   */
  #takes = new Map();

  constructor(options = {}) {
    super(options);
    this.#placeUuid = options.placeUuid ?? null;
  }

  /** The place being managed, or null when it does not resolve or the seat does not own it. */
  get place() {
    const place = storage().resolveActorSync(this.#placeUuid);
    return place?.isOwner ? place : null;
  }

  /** @override */
  async _prepareContext() {
    const api = storage();
    const all = api.providers().filter((p) => p.isOwner);
    if (!this.place) this.#placeUuid = all[0]?.uuid ?? null;
    const place = this.place;

    // A selection can outlive the item it names (another client retrieved it).
    if (place) {
      this.#forgetGone(new Set(place.items.map((/** @type {{id: string}} */ i) => i.id)));
    }

    const groups = [];
    // The house's goods are the place's own: named as the house, never as a dangling owner.
    const HOUSE = globalThis.acksExtras?.lib?.money?.HOUSE_OWNER;
    if (place) {
      for (const bucket of api.storesByOwner(place).values()) {
        const isHouse = Boolean(HOUSE) && bucket.ownerUuid === HOUSE;
        const owner = isHouse ? null : api.resolveActorSync(bucket.ownerUuid);
        groups.push({
          ownerUuid: bucket.ownerUuid,
          name: isHouse ? loc("storage.house") : owner?.name || bucket.ownerName || loc("storage.unattributed"),
          dangling: !isHouse && !owner,
          coinGC: api.coinTotalGC(bucket.items),
          rows: bucket.items.map((item) => {
            const qty = api.quantityOf(item)?.value ?? null;
            // The count draws on `stack`; the take-how-many field on `stackable`.
            const { stack, countTip } = countView(item);
            const id = String(item._id);
            return {
              id,
              name: item.name,
              img: item.img,
              quantity: qty,
              stack,
              countTip,
              stackable: api.offersCount(item),
              checked: this.#selection.has(id),
              take: this.#takes.get(id) ?? "",
            };
          }),
        });
      }
      groups.sort((a, b) => a.name.localeCompare(b.name));
    }

    return {
      places: all.map((p) => ({
        uuid: p.uuid,
        name: p.name,
        img: p.img,
        isVault: Boolean(api.vaultOwnerUuid(p)),
        active: p.uuid === this.#placeUuid,
        count: api.storedItems(p).length,
      })),
      place: place ? { uuid: place.uuid, name: place.name, isVault: Boolean(api.vaultOwnerUuid(place)) } : null,
      groups,
      empty: !groups.length,
      targets: all.filter((p) => p.uuid !== this.#placeUuid).map((p) => ({ uuid: p.uuid, name: p.name })),
      owners: game.actors.filter(seesCharacter).map((a) => ({ uuid: a.uuid, name: a.name })),
      canCreate: Actor.canUserCreate(game.user),
      selected: this.#selection.size,
    };
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    // The selection lives on the instance, not the DOM, so re-renders keep it.
    for (const box of element.querySelectorAll(".acks-location-manager-goods input[type=checkbox][data-item-id]")) {
      box.addEventListener("change", (event) => {
        const { checked, dataset } = /** @type {HTMLInputElement} */ (event.currentTarget);
        const id = String(dataset.itemId);
        if (checked) this.#selection.add(id);
        else this.#selection.delete(id);
        this.#updateCount();
      });
    }
    for (const input of element.querySelectorAll(".acks-location-manager-goods input[data-quantity-for]")) {
      input.addEventListener("input", (event) => {
        const { value, dataset } = /** @type {HTMLInputElement} */ (event.currentTarget);
        const id = dataset.quantityFor ?? "";
        if (value === "") this.#takes.delete(id);
        else this.#takes.set(id, Number(value));
      });
    }
    element.querySelector("select[data-pick=target]")?.addEventListener("change", () => {
      this.#showNewName();
    });
  }

  /**
   * A restored target fires no change, so the name box is set here as well.
   * @override
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#showNewName();
  }

  /** The name box shows while the target is a new place. */
  #showNewName() {
    const target = this.element.querySelector("select[data-pick=target]");
    if (target) this.element.querySelector(".acks-location-manager-newname")?.classList.toggle("hidden", target.value !== "__new__");
  }

  #updateCount() {
    const el = this.element?.querySelector(".acks-location-manager-count");
    if (el) el.textContent = String(this.#selection.size);
  }

  /**
   * Drop what is ticked or typed for goods no longer here.
   * @param {Set<string>} live
   */
  #forgetGone(live) {
    for (const held of [this.#selection, this.#takes]) {
      for (const id of [...held.keys()]) if (!live.has(id)) held.delete(id);
    }
  }

  /** Untick every row and forget the quantities typed. */
  #dropSelection() {
    this.#selection.clear();
    this.#takes.clear();
  }

  /** The picked rows as a transfer spec. */
  #spec() {
    return [...this.#selection].map((id) => ({ id, quantity: this.#takes.get(id) ?? null }));
  }

  /** Turn to another place, dropping the selection made on the one before. */
  showPlace(uuid) {
    this.#placeUuid = uuid ?? this.#placeUuid;
    this.#dropSelection();
    this.render();
  }

  static #onSelectPlace(_event, target) {
    this.showPlace(target.closest("[data-place-uuid]")?.dataset.placeUuid);
  }

  static #onOpenPlace() {
    this.place?.sheet?.render(true);
  }

  static #onToggleAll(_event, target) {
    const ownerUuid = target.closest("[data-owner-uuid]")?.dataset.ownerUuid;
    const rows = storage().storedItems(this.place, { ownerUuid });
    const allPicked = rows.every((i) => this.#selection.has(i.id));
    for (const item of rows) {
      if (allPicked) this.#selection.delete(item.id);
      else this.#selection.add(item.id);
    }
    this.render();
  }

  /**
   * Merge the picked goods into another place — attribution comes along. The
   * target is a place the seat owns, or a new one for a seat that may create an
   * actor.
   */
  static async #onMove() {
    const spec = this.#spec();
    if (!spec.length) {
      notifyGuidance("warn", loc("manager.nothingPicked"));
      return;
    }
    const source = this.place;
    if (!source) return;
    const root = this.element;
    const choice = root.querySelector("select[data-pick=target]")?.value;
    if (!choice) {
      notifyGuidance("warn", loc("manager.noTarget"));
      return;
    }

    let target;
    if (choice === "__new__") {
      if (!Actor.canUserCreate(game.user)) return;
      const nameBox = root.querySelector("input[data-pick=newName]");
      const name = nameBox?.value?.trim();
      if (!name) {
        notifyGuidance("warn", loc("manager.noName"));
        return;
      }
      // The name is spent before the create redraws the window.
      nameBox.value = "";
      target = await Actor.create({
        name,
        type: LOCATION_TYPE,
        img: "icons/svg/village.svg",
        flags: { [MODULE_ID]: { storage: { provider: true } } },
      });
    } else {
      const picked = storage().resolveActorSync(choice);
      target = picked?.isOwner ? picked : null;
    }
    if (!target) return;

    const result = await storage().moveStored(source, target, spec);
    if (result?.ok) {
      ui.notifications.info(loc("manager.moved", { count: result.manifest.length, place: target.name }));
      this.#dropSelection();
    }
    this.render();
  }

  /** Give the picked goods to a different character — the cure for a dangling owner. */
  static async #onReassign() {
    const spec = this.#spec();
    if (!spec.length) {
      notifyGuidance("warn", loc("manager.nothingPicked"));
      return;
    }
    const place = this.place;
    const owners = game.actors.filter(seesCharacter);
    if (!place || !owners.length) return;

    const uuid = await pickOne({
      title: loc("manager.reassign"),
      lead: loc("manager.reassignPrompt", { count: spec.length }),
      name: "owner",
      okLabel: loc("manager.reassign"),
      selectAttrs: { style: "width:100%" },
      options: owners.map((a) => ({ value: a.uuid, label: a.name })),
    });
    if (!uuid) return;

    const owner = storage().resolveActorSync(uuid);
    if (!owner || !seesCharacter(owner)) return;
    await place.updateEmbeddedDocuments(
      "Item",
      spec.map(({ id }) => ({
        "_id": id,
        "flags.acks-extras.storage": { ownerUuid: owner.uuid, ownerName: owner.name },
      })),
    );
    // Reassigning can leave the same character holding two rows of one coin.
    await storage().consolidateMoney(place, owner.uuid);
    ui.notifications.info(loc("manager.reassigned", { count: spec.length, name: owner.name }));
    this.#dropSelection();
    this.render();
  }

  /** Hand the picked goods back to whoever they belong to. */
  static async #onReturnToOwners() {
    const spec = this.#spec();
    if (!spec.length) {
      notifyGuidance("warn", loc("manager.nothingPicked"));
      return;
    }
    const api = storage();
    const place = this.place;
    if (!place) return;
    const byOwner = new Map();
    for (const { id, quantity } of spec) {
      const uuid = api.ownerOf(place.items.get(id))?.uuid;
      const owner = api.resolveActorSync(uuid);
      if (!owner) continue;
      if (!byOwner.has(uuid)) byOwner.set(uuid, { owner, spec: [] });
      byOwner.get(uuid).spec.push({ id, quantity });
    }
    if (!byOwner.size) {
      notifyGuidance("warn", loc("manager.noLivingOwners"));
      return;
    }
    let returned = 0;
    for (const { owner, spec: theirs } of byOwner.values()) if ((await api.retrieve(place, owner, theirs))?.ok) returned++;
    if (returned) {
      ui.notifications.info(loc("manager.returned", { count: returned }));
      this.#dropSelection();
    }
    this.render();
  }

  /** Add a place: turn storage on for any actor the seat owns that is not a character — a location, a wagon, a stronghold — and open it. */
  static async #onEnableStorage() {
    const api = storage();
    const candidates = game.actors
      .filter((a) => a.isOwner && !api.isProvider(a) && a.type !== ACTOR_TYPE.character)
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!candidates.length) {
      notifyGuidance("warn", loc("manager.nothingToEnable"));
      return;
    }
    const typeLabel = (a) => game.i18n.localize(CONFIG.Actor.typeLabels?.[a.type] ?? a.type);
    const uuid = await pickOne({
      title: loc("manager.enable"),
      lead: loc("manager.enablePrompt"),
      name: "actor",
      okLabel: loc("manager.enable"),
      selectAttrs: { style: "width:100%" },
      options: candidates.map((a) => ({ value: a.uuid, label: `${a.name} (${typeLabel(a)})` })),
    });
    if (!uuid) return;
    const actor = api.resolveActorSync(uuid);
    if (!actor) return;
    await api.setProvider(actor, true);
    ui.notifications.info(loc("manager.enabledOn", { name: actor.name }));
    this.#placeUuid = actor.uuid;
    this.#dropSelection();
    this.render();
  }

  /**
   * Stop an actor being a place that holds goods: the counterpart to
   * #onEnableStorage and the one caller that passes `false` to `setProvider`.
   * Held goods block it (clearing the flag moves nothing and would strand
   * them), so it refuses until the shelves are bare.
   * See docs/location/DECISIONS.md, "Storage can be turned off again (2026-08-11)".
   */
  static async #onDisableStorage() {
    const { place } = this;
    if (!place || !(await stopHoldingGoods(place))) return;
    this.#placeUuid = null;
    void this.render();
  }

  /**
   * Give a character the seat owns a personal vault, which makes an actor and so
   * needs the seat's create right. `#onEnableStorage` excludes characters
   * and makes a shared place, which is not a vault bound to its owner.
   * See docs/location/DECISIONS.md, "A vault can be asked for, not only earned (2026-08-05)".
   */
  static async #onCreateVault() {
    if (!Actor.canUserCreate(game.user)) return;
    const api = storage();
    const candidates = game.actors.filter((a) => a.type === ACTOR_TYPE.character && a.isOwner && !api.findVaultOf(a.uuid));
    if (!candidates.length) {
      notifyGuidance("warn", loc("manager.everyoneHasVault"));
      return;
    }
    const uuid = await pickOne({
      title: loc("manager.createVault"),
      lead: loc("manager.createVaultPrompt"),
      name: "actor",
      okLabel: loc("manager.createVault"),
      selectAttrs: { style: "width:100%" },
      options: candidates.map((a) => ({ value: a.uuid, label: a.name })),
    });
    if (!uuid) return;
    const character = api.resolveActorSync(uuid);
    if (!character) return;

    const vault = await vaultFor(character);
    if (!vault) {
      notifyFault("error", loc("manager.vaultFailed", { name: character.name }));
      return;
    }
    ui.notifications.info(loc("manager.vaultCreated", { name: character.name, place: vault.name }));
    this.#placeUuid = vault.uuid;
    this.render();
  }
}

/** Open the manager, focused on a place if one is given; an open one turns to that place. */
export function openStorageManager(place = null) {
  return openSingleton(StorageManager, { placeUuid: place?.uuid ?? null }, (open) => {
    if (place) open.showPlace(place.uuid);
  });
}

/**
 * Settings-menu entry point. Foundry builds its own instance for a menu, so this
 * hands off to (or becomes) the singleton — one manager per world, however it
 * was opened.
 */
export class StorageManagerMenu extends StorageManager {
  async render(...args) {
    if (raiseOpenSibling(this)) return this;
    return super.render(...args);
  }
}

/** Keep an open manager honest when goods move underneath it. */
export function installManagerRefresh() {
  const hooks = storage()?.STORAGE_HOOKS ?? {};
  for (const name of [hooks.STASHED, hooks.RETRIEVED, hooks.MOVED, hooks.PROVIDER_CHANGED]) {
    if (name) Hooks.on(name, () => openWindowOf(StorageManager)?.render(false));
  }
}
