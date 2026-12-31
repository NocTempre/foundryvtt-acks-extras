/* global foundry, game, ui, CONFIG */
/**
 * FollowerCardSheet — the compact "Follower Card" as an actor's own sheet.
 *
 * Registered at `ready` in module.mjs: the default sheet for `monster`, and an
 * alternative for `character` that an actor takes only when someone picks it.
 * See docs/lib/DECISIONS.md, "A monster's type
 * default is the Follower Card, met before it is read up on".
 *
 * A quick-roll surface: attacks and proficiencies roll through the system,
 * and each roll target can carry a sticky card-only override in
 * `flags.acks-extras.fcOverrides`, which the main character sheet ignores.
 * **Reset** clears the overrides; **Commit** bakes them into the real base
 * fields. `+Attack` / `+Skill` add minimal items for ad-hocs. See
 * docs/lib/DECISIONS.md, "Card-only overrides bake onto whichever field
 * actually exists, or stay overrides".
 */
import { toNum as num, numOrNull, unset } from "../util.mjs";
import { MODULE_ID } from "../constants.mjs";
import { actorProvides, followerCardContext, shownAttackBonus, shownDamageBonus, FOLLOWER_CARD_TEMPLATE } from "../follower-card.mjs";
import { FRAME_CLASS, openFrameMenu } from "../frame.mjs";
import { ITEM_TYPE } from "../vocab.mjs";
import { isEquippable, isWorn, setWorn, wearableSlotsOf, wearAt } from "../item-model.mjs";
import { skipDialogFor } from "../roll-dialog.mjs";
import { promptDivide } from "../stack-prompt.mjs";
import { showStoredInputs } from "../patches/stored-inputs.mjs";
import { notifyGuidance } from "../notify.mjs";
import { closedOutOfReach } from "../watch-mixin.mjs";

/**
 * What Commit does with the card's per-attack overrides. A row bakes onto the
 * weapon it names (`<itemId>:…`): a label becomes the item's name, a damage
 * formula and an attack bonus land on its fields. A row with no item stays an
 * override. Only the sub-keys that were baked are cleared, as flag-update
 * entries; a field with no base field to bake into (`target`, `damageBonus`)
 * stands, and a row left with nothing is removed whole.
 *
 * @param {object} [attacks]  The `fcOverrides.attacks` map.
 * @param {(itemId: string) => boolean} hasItem  Whether the actor holds that item.
 * @returns {{itemUpdates: object[], cleared: object}}  Embedded-item updates, and
 *   the `fcOverrides`-relative entries (`attacks.<key>.<field>`) to unset.
 */
export function planAttackCommit(attacks, hasItem) {
  const itemUpdates = [];
  const cleared = {};
  for (const [key, o] of Object.entries(attacks ?? {})) {
    const itemId = String(key).split(":", 1)[0];
    if (!hasItem(itemId)) continue;
    const u = { _id: itemId };
    const baked = [];
    if (o.label) { u.name = o.label; baked.push("label"); }
    if (o.damage != null) { u["system.damage.base.formula"] = o.damage; baked.push("damage"); }
    if (o.bonus != null) { u["system.bonus.attack"] = num(o.bonus); baked.push("bonus"); }
    if (!baked.length) continue;
    itemUpdates.push(u);
    const standing = Object.keys(o).filter((f) => !baked.includes(f));
    if (!standing.length) cleared[`attacks.${key}`] = unset();
    else for (const f of baked) cleared[`attacks.${key}.${f}`] = unset();
  }
  return { itemUpdates, cleared };
}

/** The actions that only look, kept live on a seat that cannot edit. */
const VIEW_ACTIONS = new Set(["fcOpenFull", "fcShowItem"]);

/**
 * The full sheet registered for an actor's type, never the Follower Card: the
 * registry's `default` for the type, then this module's own full sheet, then
 * registration order.
 *
 * @param {Actor} actor
 * @returns {{id: string, cls: new (options: {document: Actor}) => ApplicationV2, default?: boolean}|null} null when the type has no full sheet
 */
export function fullSheetOf(actor) {
  const entries = Object.entries(CONFIG.Actor?.sheetClasses?.[actor.type] ?? {})
    .map(([id, e]) => ({ id, ...e }))
    .filter((e) => e.cls && e.cls !== FollowerCardSheet);
  return entries.find((e) => e.default) ?? entries.find((e) => e.id.startsWith(`${MODULE_ID}.`)) ?? entries[0] ?? null;
}

/**
 * Open the full sheet for an actor's type (`fullSheetOf`). Raises an already-open window rather than
 * rendering a second one. See docs/lib/DECISIONS.md, '2026-09-22 — "Full
 * sheet" opens the sheet the world chose' and '2026-09-19 — "Full sheet"
 * raises the window it already opened'.
 *
 * @param {Actor} actor
 * @returns {Promise<ApplicationV2|null>} the sheet once it has rendered, or null when the type has no full sheet
 */
export async function openFullSheet(actor) {
  const full = fullSheetOf(actor)?.cls ?? null;
  if (!full) {
    notifyGuidance("warn", game.i18n.localize("ACKS-LIB.followerCard.noFullSheet"));
    return null;
  }
  const open = Object.values(actor.apps ?? {}).find((app) => app.constructor === full);
  if (open) {
    await open.render(true);
    open.bringToFront?.();
    return open;
  }
  const sheet = new full({ document: actor });
  await sheet.render(true);
  return sheet;
}

/** The compact Follower Card, as an actor's own sheet. */
export class FollowerCardSheet extends foundry.applications.api.HandlebarsApplicationMixin(
  foundry.applications.sheets.ActorSheetV2,
) {
  static DEFAULT_OPTIONS = {
    // `acks-extras` publishes the type ratio every calc() size reads; without
    // it the band's name field and the score inputs collapse to their
    // intrinsic width. The frame's root class draws the band in the window
    // header; the card's own class narrows the frame's floor
    // (styles/lib-follower-card.css).
    classes: ["acks-ui", "acks", "acks-extras", "acks-lib-follower-card-sheet", "acks-extras-scroll", FRAME_CLASS, "acks-extras-win--board", "acks-extras-least--page"],
    // Size to content (grow with the card), not a fixed height that leaves an
    // empty window-content bar below a short card. The card part scrolls if it
    // outgrows the viewport.
    position: { height: "auto" },
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      fcStar: FollowerCardSheet.#onStar,
      fcToggleEquip: FollowerCardSheet.#onToggleEquip,
      fcRollProficiency: FollowerCardSheet.#onRollProficiency,
      fcRollAttack: FollowerCardSheet.#onRollAttack,
      fcRollAdventuring: FollowerCardSheet.#onRollAdventuring,
      fcRollAppearing: FollowerCardSheet.#onRollAppearing,
      fcResetSheet: FollowerCardSheet.#onResetSheet,
      fcCommit: FollowerCardSheet.#onCommit,
      fcAddAttack: FollowerCardSheet.#onAddAttack,
      fcAddSkill: FollowerCardSheet.#onAddSkill,
      fcToggleAttackEdit: FollowerCardSheet.#onToggleAttackEdit,
      fcOpenFull: FollowerCardSheet.#onOpenFull,
      fcShowItem: FollowerCardSheet.#onShowItem,
      fcDivide: FollowerCardSheet.#onDivide,
      fcBandChip: FollowerCardSheet.#onBandChip,
    },
  };

  /** Divide a stack on the card: the lib's one prompt. */
  static async #onDivide(event, target) {
    await promptDivide(this.actor.items.get(target.dataset.stackId));
  }

  /**
   * Post a power or spell to chat via the system's own card, which obeys
   * the seat's roll mode.
   */
  static #onShowItem(event, target) {
    this.actor.items.get(target.dataset.itemId)?.showChatCard?.();
  }

  static async #onOpenFull() {
    await openFullSheet(this.actor);
  }

  /** Roll number appearing for the side the button names, through the system's own roll. */
  static async #onRollAppearing(event, target) {
    await this.actor.rollAppearing?.({ event, check: target.dataset.check === "wilderness" ? "wilderness" : "dungeon" });
  }

  static PARTS = {
    band: { template: `modules/${MODULE_ID}/templates/lib/frame/band.hbs` },
    card: { template: FOLLOWER_CARD_TEMPLATE, scrollable: [""] },
  };

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _canRender(options) {
    return closedOutOfReach(this, options) ? false : super._canRender(options);
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const card = await followerCardContext(this.actor, { editable: this.isEditable, interactive: true });
    return { ...context, ...card, band: this.#band(card) };
  }

  /** The chips features added through `ctx.bandChips` on the last context, found again by id when one is pressed. */
  #featureChips = [];

  /** The menu open under a feature chip, or null. */
  #chipMenu = null;

  /**
   * Run the feature chip pressed. A chip with an `onPress` has no menu and
   * runs it. Otherwise open its menu under it, over the card: the header the
   * chip sits in clips what overflows it, so the menu hangs from the window
   * root. A pick runs the chip's own `onPick`.
   */
  static async #onBandChip(event, target) {
    const chip = this.#featureChips.find((c) => c.id === target.dataset.chip);
    this.#closeChipMenu();
    if (chip?.onPress) {
      Promise.resolve()
        .then(() => chip.onPress(event))
        .catch((error) => console.error(`${MODULE_ID} | the ${chip.id} chip failed`, error));
      return;
    }
    const items = (await chip?.menu?.()) ?? [];
    if (!items.length) return;
    this.#closeChipMenu();
    const open = openFrameMenu(target, items, (pick, ev) => chip.onPick(pick, ev), {
      placement: "under",
      host: this.element,
      onClose: () => {
        if (this.#chipMenu === open) this.#chipMenu = null;
      },
    });
    this.#chipMenu = open;
    open.el.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
  }

  /** Close the feature chip's menu, if one is open. */
  #closeChipMenu() {
    this.#chipMenu?.close();
  }

  /**
   * The band: the portrait as the glyph, the rank under the name's line, the
   * name field, and the card's tools as chips — the two ad-hoc additions, the
   * two override controls (lit while an override stands), the chips features
   * added through `ctx.bandChips` and the way out to the full sheet.
   */
  #band(card) {
    const L = (k) => game.i18n.localize(`ACKS-LIB.followerCard.${k}`);
    const chips = this.isEditable
      ? [
          { action: "fcAddAttack", icon: "fa-solid fa-plus", label: L("addAttackShort"), title: L("addAttack") },
          { action: "fcAddSkill", icon: "fa-solid fa-plus", label: L("addSkillShort"), title: L("addSkill") },
          { action: "fcCommit", icon: "fa-solid fa-check", label: L("commitShort"), title: L("commit"), tone: card.hasOverrides ? "gold" : null, attrs: card.hasOverrides ? "" : "disabled" },
          { action: "fcResetSheet", icon: "fa-solid fa-rotate-left", label: L("resetShort"), title: L("resetSheet"), attrs: card.hasOverrides ? "" : "disabled" },
        ]
      : [];
    this.#featureChips = this.isEditable ? (card.bandChips ?? []) : [];
    for (const c of this.#featureChips) {
      chips.push({ action: "fcBandChip", attrs: `data-chip="${foundry.utils.escapeHTML(String(c.id))}"${c.attrs ? ` ${c.attrs}` : ""}`, icon: c.icon, label: c.label, title: c.title, tone: c.tone ?? null });
    }
    chips.push({ action: "fcOpenFull", icon: "fa-solid fa-up-right-from-square", label: L("fullSheet"), title: L("expand") });
    return {
      glyph: { img: this.actor.img, action: "fcOpenFull", attrs: "", title: L("expand") },
      rank: card.rank,
      rankTitle: card.rank,
      name: this.actor.name,
      editable: this.isEditable,
      folded: false,
      chips,
    };
  }

  /** Toggle a power's own favourite, the one the Abilities tab star writes; the employer's compact card lists the favourites. */
  static async #onStar(_event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item && "favorite" in (item.system ?? {})) await item.update({ "system.favorite": !item.system.favorite });
  }

  /** @override — the band into the header, the override inputs and the view-only actions. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    // The band the menu hung from is replaced by this render.
    this.#closeChipMenu();
    // The card renders the figures in force and submits on change: a field an
    // effect changes shows its stored value, or each save compounds the effect.
    showStoredInputs(this.actor, this.element);

    // DocumentSheetV2 disables every control on a seat that cannot edit; the
    // ones that only look stay live.
    if (!this.isEditable) {
      for (const button of this.element.querySelectorAll("button[data-action]")) {
        if (VIEW_ACTIONS.has(button.dataset.action)) button.disabled = false;
      }
    }

    // `position.height: "auto"` only applies to the first render; a resize
    // pins a pixel height, so ask for auto again on every render.
    try {
      this.setPosition({ height: "auto" });
    } catch {
      /* position not settable yet — harmless */
    }
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    // Roll-target inputs write CARD-ONLY overrides (a flag the main sheet ignores),
    // not the base fields. They carry no name=, so they don't ride the form submit.
    element.querySelector("input[data-fc-ac]")?.addEventListener("change", (ev) => this.#onAcInput(ev));
    element.querySelector("input[data-fc-speed]")?.addEventListener("change", (ev) => this.#onSpeedInput(ev));
    element.querySelector("input[data-fc-enc]")?.addEventListener("change", (ev) => this.#onEncInput(ev));
    for (const inp of element.querySelectorAll("input[data-fc-adv]")) {
      inp.addEventListener("change", (ev) => this.#onAdvInput(ev));
    }
    for (const inp of element.querySelectorAll("input[data-fc-atk]")) {
      inp.addEventListener("change", (ev) => this.#onAttackInput(ev));
    }
  }

  /** @override A closed window keeps no menu open. */
  _onClose(options) {
    super._onClose(options);
    this.#closeChipMenu();
  }

  /** @override — the way out to the full sheet, beside Close; its tooltip is the label. */
  _getFrameButtons(options) {
    const buttons = super._getFrameButtons(options);
    buttons.push({ icon: "fa-solid fa-up-right-from-square", label: "ACKS-LIB.followerCard.expand", action: "fcOpenFull" });
    return buttons;
  }

  /* -------------------------------------------- */
  /*  Card-only overrides                         */
  /* -------------------------------------------- */

  #overrides() {
    return foundry.utils.deepClone(this.actor.getFlag(MODULE_ID, "fcOverrides") ?? {});
  }

  async #setOverride(patch) {
    await this.actor.setFlag(MODULE_ID, "fcOverrides", foundry.utils.mergeObject(this.#overrides(), patch));
  }

  async #onAcInput(ev) {
    ev.stopPropagation();
    const v = Math.round(Number(ev.target.value));
    if (Number.isFinite(v)) await this.#setOverride({ ac: v });
  }

  async #onSpeedInput(ev) {
    ev.stopPropagation();
    const v = Math.round(Number(ev.target.value));
    if (Number.isFinite(v)) await this.#setOverride({ speed: v });
  }

  async #onEncInput(ev) {
    ev.stopPropagation();
    const v = Math.round(Number(ev.target.value));
    if (Number.isFinite(v)) await this.#setOverride({ enc: v });
  }

  async #onAdvInput(ev) {
    ev.stopPropagation();
    const key = ev.target.dataset.fcAdv;
    const v = Math.round(Number(ev.target.value));
    if (key && Number.isFinite(v)) await this.#setOverride({ adventuring: { [key]: v } });
  }

  /** Per-attack quick edit: name / throw / bonus / damage / damage bonus. */
  async #onAttackInput(ev) {
    ev.stopPropagation();
    const field = ev.target.dataset.fcAtk;
    const key = ev.target.closest("[data-attack-key]")?.dataset.attackKey;
    if (!field || !key) return;
    const raw = ev.target.value;
    const value = field === "label" || field === "damage" ? String(raw) : Math.round(Number(raw));
    if (typeof value === "number" && !Number.isFinite(value)) return;
    await this.#setOverride({ attacks: { [key]: { [field]: value } } });
  }

  /** Reveal/hide one attack's edit line (view state only — nothing is stored). */
  static #onToggleAttackEdit(_event, target) {
    target.closest(".acks-lib-follower-card__attack")?.classList.toggle("is-editing");
  }

  /** Reset: drop all card-only overrides, back to the sheet's own values. */
  static async #onResetSheet() {
    await this.actor.unsetFlag(MODULE_ID, "fcOverrides");
  }

  /** Commit: bake the card-only overrides into the real base fields, then clear. */
  static async #onCommit() {
    const ov = this.actor.getFlag(MODULE_ID, "fcOverrides") ?? {};
    const upd = {};
    if (ov.ac != null) {
      // Core recomputes `ac.value` on a body with ability scores, so the
      // difference goes into `ac.mod` instead; a scoreless model stores it as typed.
      if (actorProvides(this.actor, "scores")) {
        const sys = this.actor.system;
        const base = num(sys.ac?.value) - num(sys.ac?.mod);
        upd["system.ac.mod"] = num(ov.ac) - base;
      } else {
        // An effect on the field (a worn item's bonus) lands on top of what is stored, so it is taken out of the figure written.
        const moved = num(this.actor.system?.ac?.value) - num(this.actor._source?.system?.ac?.value, num(this.actor.system?.ac?.value));
        upd["system.ac.value"] = num(ov.ac) - moved;
      }
    }
    // Speed bakes onto whichever rate the model declares. `enc` has no base
    // field to bake into and stays an override until Reset.
    if (ov.speed != null) {
      if (actorProvides(this.actor, "movementacks.combat")) upd["system.movementacks.combat"] = num(ov.speed);
      else if (actorProvides(this.actor, "movement.base")) upd["system.movement.base"] = num(ov.speed);
    }
    for (const [k, v] of Object.entries(ov.adventuring ?? {})) upd[`system.adventuring.${k}`] = num(v);
    if (Object.keys(upd).length) await this.actor.update(upd);

    // Attack edits bake onto the weapon they came from; a row with no item
    // (unarmed, improvised) has nothing to write to and stays an override.
    const { itemUpdates, cleared: attackClears } = planAttackCommit(ov.attacks, (id) => Boolean(this.actor.items.get(id)));
    if (itemUpdates.length) await this.actor.updateEmbeddedDocuments("Item", itemUpdates);

    // Clear only what was baked; a whole-flag unset would drop overrides that
    // have no base field to bake into. Deletion is spelled per key
    // (`unset()`) — a smaller object would deep-merge and remove nothing.
    const cleared = { ...attackClears };
    if (ov.ac != null) cleared.ac = unset();
    if (ov.speed != null && (actorProvides(this.actor, "movementacks.combat") || actorProvides(this.actor, "movement.base"))) {
      cleared.speed = unset();
    }
    if (ov.adventuring) cleared.adventuring = unset();
    if (Object.keys(cleared).length) {
      await this.actor.update({ [`flags.${MODULE_ID}.fcOverrides`]: cleared });
    }
  }

  /* -------------------------------------------- */
  /*  Rolls                                       */
  /* -------------------------------------------- */

  /**
   * Toggle a wearable item's worn state: core's `equipped` field where the
   * type has one, else the lib's worn store at the item's first place, read
   * through `wearableSlotsOf` so gear nobody annotated wears where its name
   * puts it.
   */
  static async #onToggleEquip(_event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (!item) return;
    if (isEquippable(item)) return void (await item.update({ "system.equipped": !item.system.equipped }));
    if (isWorn(item)) return void (await setWorn(item, null));
    const slot = wearableSlotsOf(item)[0];
    if (slot) await wearAt(item, slot);
  }

  /** Roll a proficiency/power the way the system does (formula, else its card). */
  static #onRollProficiency(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (!item) return;
    if (item.system?.roll) item.rollFormula?.({ event });
    else item.showChatCard?.();
  }

  /**
   * Roll one attack option through the system's attack throw. A row backed by
   * an equipped weapon rolls THAT weapon (so its damage die and bonus ride
   * along); unarmed / improvised / a monster's natural attack roll bare, as
   * the system does with no item. A card-only override travels as labelled
   * modifiers on the throw (`acksLib.terms`), so the card the system posts
   * shows the override as a row rather than a changed base.
   */
  static #onRollAttack(event, target) {
    // Core builds the target from the actor's own throw; with none, nothing to roll against.
    if (numOrNull(this.actor.system?.attack?.throw) == null) {
      notifyGuidance("warn", game.i18n.localize("ACKS-LIB.followerCard.noAttackThrow"));
      return;
    }
    const side = target.dataset.attack === "missile" ? "missile" : "melee";
    const key = target.closest("[data-attack-key]")?.dataset.attackKey;
    const ov = key ? ((this.actor.getFlag(MODULE_ID, "fcOverrides") ?? {}).attacks ?? {})[key] : null;
    const stored = target.dataset.itemId ? this.actor.items.get(target.dataset.itemId) : null;
    const item = this.#attackItem(stored, ov, side, target.dataset.label ?? target.textContent.trim());
    // A bare row rolls as the row says; a weapon rolls the kind it offers on
    // that side (a hurled hand axe is the system's "thrown").
    const types = item ? (item.system?.getAttackTypes?.() ?? []) : [side];
    const attackType
      = side === "missile"
        ? (types.includes("missile") ? "missile" : types.includes("thrown") ? "thrown" : undefined)
        : (types.includes("melee") ? "melee" : undefined);
    // The mode the shown die is dealt in: the grip's, or the base for a
    // hand-set die, which the copy carries as its base formula.
    const damageMode = stored && attackType === "melee" ? (ov?.damage != null ? "base" : target.dataset.damageMode) : null;
    this.actor.makeAttackThrow?.({
      item,
      attackType,
      skipDialog: skipDialogFor(event),
      acksLib: { ...this.#overrideRows(ov, side, stored, target.dataset.damageMode || null), ...(damageMode ? { damageMode } : {}) },
    });
  }

  /**
   * The item the throw rolls: the stored weapon as it is; a copy of it with
   * the override's name or damage die; an unsaved weapon for a row with no
   * item that carries an override die; nothing for a bare row.
   */
  #attackItem(stored, ov, side, fallbackName) {
    const patch = {};
    if (ov?.label) patch.name = ov.label;
    if (ov?.damage != null) patch["system.damage.base.formula"] = String(ov.damage);
    // The copy keeps the stored weapon's id, so what hangs off the attack
    // having happened (ammunition spent) still finds the real item.
    if (stored) return Object.keys(patch).length ? stored.clone(patch, { keepId: true }) : stored;
    if (!patch["system.damage.base.formula"]) return null;
    return new CONFIG.Item.documentClass(
      {
        name: patch.name ?? fallbackName,
        type: ITEM_TYPE.weapon,
        system: { damage: { base: { formula: patch["system.damage.base.formula"] } }, melee: side === "melee", missile: side === "missile" },
      },
      { parent: this.actor },
    );
  }

  /**
   * An override's target, bonus and damage bonus as modifier rows against what
   * the card shows: a lower target is so much more on the die, a replaced
   * bonus is its difference from the shown one. `stored` is the weapon the row
   * rolls, whose own damage bonus is part of the shown figure.
   */
  #overrideRows(ov, side, stored = null, damageMode = null) {
    if (!ov) return undefined;
    const label = game.i18n.localize("ACKS-LIB.attack.override");
    const terms = [];
    const damageTerms = [];
    // A typed target is measured against the throw the actor holds; with none
    // there is nothing to measure it against and no row.
    const held = numOrNull(this.actor.system?.attack?.throw);
    if (ov.target != null && held != null) terms.push({ label, value: held - num(ov.target) });
    if (ov.bonus != null) terms.push({ label, value: num(ov.bonus) - shownAttackBonus(this.actor, side, { item: stored, damageMode }) });
    if (ov.damageBonus != null) damageTerms.push({ label, value: num(ov.damageBonus) - shownDamageBonus(this.actor, side, stored) });
    return { terms, damageTerms };
  }

  /**
   * Roll an adventuring throw through the system's own method. A figure set on
   * the card is passed as the target, which the method's wrapper holds on the
   * stored field with the creature's conditions applied; the actor is not
   * written. A secret key is posted blind there, as every secret throw is.
   */
  static #onRollAdventuring(event, target) {
    const key = target.dataset.skill;
    if (!key) return;
    const ov = (this.actor.getFlag(MODULE_ID, "fcOverrides") ?? {}).adventuring ?? {};
    this.actor.rollAdventuring?.(key, ov[key] == null ? { event } : { event, target: num(ov[key]) });
  }

  /* -------------------------------------------- */
  /*  Ad-hoc additions (real, minimal items)      */
  /* -------------------------------------------- */

  static async #onAddAttack() {
    await this.actor.createEmbeddedDocuments("Item", [
      {
        name: game.i18n.localize("ACKS-LIB.followerCard.newAttack"),
        type: ITEM_TYPE.weapon,
        // No die is invented: the formula stays blank until the first attack asks for one.
        system: { equipped: true, damage: { base: { formula: "" } }, melee: true },
      },
    ]);
  }

  /** A skill added here is classified a skill, so it never reads as an unknown ability. */
  static async #onAddSkill() {
    await this.actor.createEmbeddedDocuments("Item", [
      {
        name: game.i18n.localize("ACKS-LIB.followerCard.newSkill"),
        type: "ability",
        system: { roll: "1d20" },
        flags: { [MODULE_ID]: { extras: { category: "skill" } } },
      },
    ]);
  }
}
