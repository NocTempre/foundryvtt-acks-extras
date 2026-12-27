// @ts-check
/* global foundry, fromUuid */
/**
 * A starting template's window: a core bundle drawn as an inventory. What a
 * character starts wearing stands at the character sheet's own places, what
 * they carry beside it, and the proficiencies and spells after that. Every
 * edit is one write of the whole state (`kitUpdate`).
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { itemChoices, abilityChoices, spellChoices } from "./ref-sockets.mjs";
import { readTemplates, counted, extraToggled, filled, kitOf, kitUpdate, placedAt, takenOff, templateTableOf, withRow } from "./starting-templates.mjs";
import { isTwoHanded, placesOf } from "./template-packages.mjs";
import { askOffer } from "./template-offer.mjs";
import { bandLabel, kitLoad, kitLoad6, kitView, openKit, pathField } from "./template-view.mjs";
import { wearLabel as wearWord } from "../equipment/wear.mjs";
import { VARIATION_TYPE } from "../lib/constants.mjs";
import { pickDocument } from "../lib/document-socket.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { sourcePageOf } from "../lib/source-stamp.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE, SLOT } from "../lib/vocab.mjs";

/** @typedef {import("./starting-templates.mjs").Bundle} Bundle */
/** @typedef {import("./starting-templates.mjs").KitState} KitState */
/** @typedef {import("./starting-templates.mjs").RowDoc} RowDoc */
/** @typedef {import("./starting-templates.mjs").RowKind} RowKind */
/** @typedef {{uuid: string, name: string, system: {templateTable?: string, templatesAssumeIntBonus?: number, paths?: object[]}, sheet?: {render: (force: boolean) => unknown} | null}} ClassDoc */

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
const SheetBase = /** @type {typeof ItemSheetV2} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(/** @type {never} */ (ItemSheetV2))));

const TEMPLATE_PREFIX = `${LANG_PREFIX}.template`;
const loc = /** @type {(key: string, data?: Record<string, string>) => string} */ (makeLoc(TEMPLATE_PREFIX));
const EQUIPMENT_PREFIX = "ACKS-CHARACTER.equipment";
const gearLoc = /** @type {(key: string, data?: Record<string, string>) => string} */ (makeLoc(EQUIPMENT_PREFIX));

const wearLabel = /** @type {(slot: string) => string} */ (wearWord);

/** The goods a template's gear list takes, coin among them. */
const GOODS = new Set(/** @type {string[]} */ ([ITEM_TYPE.weapon, ITEM_TYPE.armor, ITEM_TYPE.item, ITEM_TYPE.money]));
/** Everything a template takes: goods, a kit's own description of one, a proficiency and a spell. */
const TAKES = new Set([...GOODS, VARIATION_TYPE, ITEM_TYPE.ability, ITEM_TYPE.spell]);

/** What each list button offers. */
const CHOICES = Object.freeze({
  gear: { title: "pickGear", choices: () => itemChoices((row) => GOODS.has(row.type ?? "")) },
  coin: { title: "pickGear", choices: () => itemChoices((row) => row.type === ITEM_TYPE.money) },
  ability: { title: "pickAbility", choices: abilityChoices() },
  spell: { title: "pickSpell", choices: spellChoices },
});

/**
 * What the pressed row is: the document it lists, the place it stands at, or its number among those waiting.
 * @param {HTMLElement} target
 */
function rowAt(target) {
  const { itemId = "", at = "", waiting = "" } = /** @type {HTMLElement | null} */ (target.closest("[data-item-id]"))?.dataset ?? {};
  return { uuid: itemId, at, waiting: waiting === "" ? null : Number(waiting) };
}

/** @typedef {RowDoc & {sheet?: {render: (force: boolean) => unknown} | null}} Doc */

/**
 * @param {string} uuid
 * @returns {Promise<Doc | null>}
 */
const documentOf = async (uuid) => (uuid ? /** @type {Promise<Doc | null>} */ (/** @type {unknown} */ (fromUuid(uuid))) : null);

/** A row's document as the equipment readers take it. */
const asItem = (/** @type {unknown} */ doc) => /** @type {Item.Implementation} */ (doc);

/**
 * Put a thing at a place, telling the user where it does not go there. What needs both hands empties the other one.
 * @param {KitState} state
 * @param {RowDoc} doc
 * @param {string} slot
 * @returns {Promise<KitState | null>}
 */
async function put(state, doc, slot) {
  const both = await isTwoHanded(asItem(doc));
  if (!(await placesOf(asItem(doc))).includes(slot) || (both && slot === SLOT["offHand"])) {
    notifyGuidance("warn", gearLoc("notWearable", { name: doc.name, slot: wearLabel(slot) }));
    return null;
  }
  const { mainHand = "mainHand", offHand = "offHand" } = SLOT;
  let out = state;
  if (both) out = { ...out, worn: out.worn.filter(({ at }) => at !== offHand) };
  if (slot === offHand) {
    const main = out.worn.find(({ at }) => at === mainHand);
    const held = main ? await documentOf(main.uuid) : null;
    if (main && held && (await isTwoHanded(asItem(held)))) out = takenOff(out, main.uuid, mainHand);
  }
  return placedAt(out, doc.uuid, slot);
}

/** The window. */
export default class StartingTemplateSheet extends SheetBase {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-classes-sheet", "acks-extras-win--wide", "acks-extras-win--tall", "acks-extras-least--wide"],
    tag: "form",
    window: { resizable: true, title: `${TEMPLATE_PREFIX}.title` },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      itemEdit: StartingTemplateSheet.#onOpenRow,
      kitOpen: StartingTemplateSheet.#onOpen,
      kitAdd: StartingTemplateSheet.#onAdd,
      kitPick: StartingTemplateSheet.#onPick,
      kitWear: StartingTemplateSheet.#onWear,
      kitCarry: StartingTemplateSheet.#onCarry,
      kitRemove: StartingTemplateSheet.#onRemove,
      kitDrop: StartingTemplateSheet.#onDropWaiting,
      kitCount: StartingTemplateSheet.#onCount,
      kitExtra: StartingTemplateSheet.#onExtra,
      kitOffer: StartingTemplateSheet.#onOffer,
    },
  };

  /** The picture and the name, then what the template holds. */
  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    form: { template: `modules/${MODULE_ID}/templates/classes/starting-template-sheet.hbs`, templates: [`modules/${MODULE_ID}/templates/equipment/gear-row.hbs`], scrollable: [".acks-extras-frame__list"] },
  };

  /** @returns {Bundle & {update: (changes: object) => Promise<unknown>, apps: Record<string, unknown>}} */
  get #bundle() {
    return /** @type {never} */ (/** @type {unknown} */ (this.item));
  }

  /** @override */
  get title() {
    return loc("title");
  }

  /**
   * @override
   * @param {object} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(/** @type {never} */ (options));
    const bundle = this.#bundle;
    const { classUuid, path } = kitOf(bundle);
    const cls = /** @type {ClassDoc | null} */ (/** @type {unknown} */ (await documentOf(classUuid).catch(() => null)));
    // Read first: an idle compendium's table is an index row with no results.
    if (cls) await readTemplates(cls);
    const table = templateTableOf(cls);
    const result = [...(table?.results ?? [])].find(({ documentUuid }) => documentUuid === bundle.uuid);
    const [rollMin = 1, rollMax = rollMin] = result?.range ?? [];
    const held = await openKit(bundle);
    const editable = this.isEditable;
    return Object.assign(context, {
      item: this.item,
      editable,
      cls: cls ? { uuid: cls.uuid, name: cls.name } : null,
      band: table && result ? { uuid: table.uuid, text: table.formula ? loc("band", { die: table.formula, band: bandLabel({ rollMin, rollMax }) }) : bandLabel({ rollMin, rollMax }) } : null,
      path: pathField(cls, path),
      load: kitLoad(kitLoad6(held)),
      kit: kitView(bundle, held, { editable, assumed: cls?.system.templatesAssumeIntBonus ?? 0 }),
      cite: cls ? sourcePageOf(/** @type {Parameters<typeof sourcePageOf>[0]} */ (/** @type {unknown} */ (cls))) : "",
    });
  }

  /**
   * Write what an edit makes of the state as it stands; null writes nothing.
   * @param {(state: KitState) => KitState | null | Promise<KitState | null>} edit
   */
  async #change(edit) {
    await this.submit();
    const next = await edit(kitOf(this.#bundle));
    if (next) await this.#bundle.update(kitUpdate(next));
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(context, /** @type {never} */ (options));
    if (!this.isEditable) return;
    const Drags = foundry.applications.ux.DragDrop.implementation;
    new Drags({
      dragSelector: "[data-item-id]:not([data-waiting])",
      dropSelector: ".window-content",
      callbacks: {
        dragstart: (/** @type {DragEvent} */ event) => {
          const { uuid, at } = rowAt(/** @type {HTMLElement} */ (event.currentTarget));
          event.dataTransfer?.setData("text/plain", JSON.stringify({ type: "Item", uuid, kit: this.#bundle.uuid, at }));
        },
        drop: (/** @type {DragEvent} */ event) => {
          this.dropped(event).catch(console.error);
        },
      },
    }).bind(this.element);
    for (const zone of /** @type {NodeListOf<HTMLElement>} */ (this.element.querySelectorAll("[data-drop]"))) {
      const light = (/** @type {boolean} */ on) => () => {
        zone.classList.toggle("is-over", on);
      };
      zone.addEventListener("dragover", light(true));
      zone.addEventListener("dragleave", light(false));
      zone.addEventListener("drop", light(false));
    }
  }

  /**
   * What lands on the window: a row of its own moves, and anything else joins it where it was let go.
   * @param {DragEvent} event
   */
  async dropped(event) {
    const data = /** @type {{uuid?: string, kit?: string, at?: string}} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
    const [zone = "", key = ""] = (/** @type {HTMLElement | null} */ (/** @type {HTMLElement | null} */ (event.target)?.closest("[data-drop]"))?.dataset["drop"] ?? "").split(":", 2);
    const doc = await documentOf(data.uuid ?? "");
    if (!doc) return;
    if (!TAKES.has(doc.type)) {
      notifyGuidance("warn", loc("takes"));
      return;
    }
    const own = data.kit === this.#bundle.uuid;
    const goods = GOODS.has(doc.type) || doc.type === VARIATION_TYPE;
    await this.#change(async (state) => {
      if (zone === "waiting" && !own) return filled(state, Number(key), doc);
      if (zone === "slot" && goods) {
        const placed = await put(own ? state : withRow(state, doc), doc, key);
        return placed;
      }
      if (own) return data.at && zone === "loose" ? takenOff(state, doc.uuid, data.at) : null;
      return withRow(state, doc);
    });
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onOpenRow(_event, target) {
    (await documentOf(rowAt(target).uuid))?.sheet?.render(true);
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onOpen(_event, target) {
    (await documentOf(target.dataset["uuid"] ?? ""))?.sheet?.render(true);
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onAdd(_event, target) {
    const doc = await documentOf(await pickOf(/** @type {RowKind} */ (target.dataset["kind"] ?? "gear")));
    if (doc) await this.#change((state) => withRow(state, doc));
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onPick(_event, target) {
    const { waiting } = rowAt(target);
    const row = waiting === null ? null : kitOf(this.#bundle).waiting[waiting];
    const doc = row ? await documentOf(await pickOf(row.kind)) : null;
    if (doc && waiting !== null) await this.#change((state) => filled(state, waiting, doc));
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onWear(_event, target) {
    const doc = await documentOf(rowAt(target).uuid);
    if (!doc) return;
    await this.#change(async (state) => {
      const [first = ""] = await placesOf(asItem(doc));
      const own = state.worn.filter(({ uuid }) => uuid === doc.uuid);
      const { mainHand = "mainHand", offHand = "offHand" } = SLOT;
      return put(state, doc, first === mainHand && own.some(({ at }) => at === mainHand) ? offHand : first);
    });
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onCarry(_event, target) {
    const { uuid, at } = rowAt(target);
    await this.#change((state) => takenOff(state, uuid, at));
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onRemove(_event, target) {
    const { uuid } = rowAt(target);
    // What is worn stays: only the carried ones go.
    await this.#change((state) => counted(state, uuid, state.worn.filter((row) => row.uuid === uuid).length));
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onDropWaiting(_event, target) {
    const { waiting } = rowAt(target);
    if (waiting !== null) await this.#change((state) => ({ ...state, waiting: state.waiting.toSpliced(waiting, 1) }));
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onCount(_event, target) {
    const { uuid, waiting } = rowAt(target);
    const state = kitOf(this.#bundle);
    const now = waiting === null ? state.list.find((row) => row.uuid === uuid)?.quantity : state.waiting[waiting]?.qty;
    const count = await askCount(now ?? 1);
    if (count === null) return;
    await this.#change((held) => (waiting === null ? counted(held, uuid, count) : { ...held, waiting: held.waiting.map((row, i) => (i === waiting ? { ...row, qty: Math.max(1, count) } : row)) }));
  }

  /** @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>} */
  static async #onExtra(_event, target) {
    const { uuid, waiting } = rowAt(target);
    await this.#change((state) => (waiting === null ? extraToggled(state, uuid) : { ...state, waiting: state.waiting.map((row, i) => (i === waiting ? { ...row, extra: !row.extra } : row)) }));
  }

  /**
   * Set what a pick offers, or add a new one from its heading.
   * @type {(this: StartingTemplateSheet, event: PointerEvent, target: HTMLElement) => Promise<void>}
   */
  static async #onOffer(_event, target) {
    const { waiting } = rowAt(target);
    const kind = /** @type {RowKind} */ (target.dataset["kind"] ?? "ability");
    const row = waiting === null ? { kind, name: "", qty: 1, offer: true, choice: { from: kind === "spell" ? "spellList" : "classInventory" } } : kitOf(this.#bundle).waiting[waiting];
    const cls = /** @type {{system?: {casting?: {key: string, label?: string}[]}} | null} */ (/** @type {unknown} */ (await documentOf(kitOf(this.#bundle).classUuid).catch(() => null)));
    const choice = row ? await askOffer(row.choice ?? {}, cls?.system?.casting) : null;
    if (!row || !choice) return;
    await this.#change((state) => ({ ...state, waiting: waiting === null ? [...state.waiting, { ...row, choice }] : state.waiting.map((held, i) => (i === waiting ? { ...held, choice } : held)) }));
  }
}

/**
 * Take one document of a kind from the library's list.
 * @param {RowKind} kind
 */
async function pickOf(kind) {
  const { title, choices } = CHOICES[kind];
  return pickDocument(loc(title), await choices());
}

/**
 * Ask how many; null where the dialog was closed.
 * @param {number} now
 * @returns {Promise<number | null>}
 */
async function askCount(now) {
  const count = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("countTitle"), icon: "fa-solid fa-hashtag" },
    content: `<div class="form-group"><label>${loc("count")}</label><div class="form-fields"><input type="number" name="count" min="1" step="1" value="${now}" autofocus></div></div>`,
    rejectClose: false,
    ok: { callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => Number(new FormData(button.form ?? undefined).get("count")) },
  });
  return typeof count === "number" && count > 0 ? Math.floor(count) : null;
}

/**
 * Open a bundle in this window, whichever sheet it is set to.
 * @param {Item.Stored} bundle
 */
export async function openTemplate(bundle) {
  const { sheet } = bundle;
  const own = sheet instanceof StartingTemplateSheet ? sheet : new StartingTemplateSheet(/** @type {never} */ ({ document: bundle }));
  await own.render({ force: true });
}

/** Register the window for core's bundle; a bundle that is no template keeps core's own sheet. */
export function registerStartingTemplateSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, /** @type {foundry.applications.sheets.ItemSheetV2.AnyConstructor} */ (/** @type {unknown} */ (StartingTemplateSheet)), {
    types: /** @type {never} */ ([ITEM_TYPE.bundle]),
    makeDefault: false,
    label: `${TEMPLATE_PREFIX}.sheetName`,
  });
}
