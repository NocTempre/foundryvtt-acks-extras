// @ts-check
/* global foundry */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { PARTS, PART_MARKS, behaviorView, effectsAlone, heldBy, rowWords } from "../piece-library.mjs";
import { effectRowView } from "../describe.mjs";
import { effectRowActions } from "../../lib/apps/effect-row-editor.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";
import { cookbookId } from "../../lib/library.mjs";
import { sourceOf, spellMark } from "../../lib/magic-sources.mjs";
import { vocabChoices } from "../../lib/magic-vocab.mjs";
import { stampOf } from "../../lib/source-stamp.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** @typedef {import("../piece-library.mjs").PieceSystem} PieceSystem */
/** @typedef {{system: PieceSystem, update: (change: object) => Promise<unknown>}} Piece */

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
/** @typedef {typeof foundry.applications.sheets.ItemSheetV2} SheetClass */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));

const loc = makeLoc(LANG_PREFIX);

/**
 * The store the shared effect editor edits a piece's own rows through.
 * @param {Item.Stored} item
 */
function pieceEffectStore(item) {
  const { system } = /** @type {Piece} */ (/** @type {unknown} */ (item));
  return {
    key: `${item.uuid}:effects`, label: item.name, domain: "spell",
    editable: () => !item.compendium?.locked && item.isOwner,
    cite: () => stampOf(/** @type {never} */ (item))?.["cite"] ?? "",
    read: () => /** @type {{system: {toObject: () => PieceSystem}}} */ (/** @type {unknown} */ (item)).system.toObject().effects,
    write: async (/** @type {object[]} */ rows) => {
      await item.update(/** @type {never} */ ({ "system.effects": rows }));
      return system.effects;
    },
  };
}

/** The types of spell the book prices, each with its icon. */
const typeOptions = (/** @type {string[]} */ on) => Object.entries(vocabChoices("spellType")).map(([key, label]) => ({ key, label, icon: spellMark({ type: key }, sourceOf(null)).icon, on: String(on.includes(key)) }));

/** Sheet for one piece of a custom spell. Its part and its types are icons, one lit and any number lit. */
export default class SpellPieceSheet extends SheetBase {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--prompt", "acks-extras-least--page"],
    position: { height: /** @type {const} */ ("auto") },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: { ...effectRowActions(pieceEffectStore), piecePart: SpellPieceSheet.#pickPart, pieceType: SpellPieceSheet.#toggleType },
  };

  /** @type {Record<string, foundry.applications.api.HandlebarsApplicationMixin.HandlebarsTemplatePart>} */
  static PARTS = { form: { template: `modules/${MODULE_ID}/templates/magic/spell-piece.hbs` } };

  get #piece() {
    return /** @type {Piece} */ (/** @type {unknown} */ (this.item));
  }

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { isEditable: editable } = this;
    const { system } = this.#piece;
    const { held, ...does } = behaviorView(system);
    const types = typeOptions(system.types);
    const effect = system.part === "effect";
    return Object.assign(context, {
      system, editable, effect, ...does,
      blankPiece: `${LANG_PREFIX}.${effect ? "piece.ownOrTable" : "build.noPiece"}`,
      parts: { label: loc("piece.part"), action: "piecePart", editable, words: loc(`build.part.${system.part}`), options: PARTS.map((key) => ({ key, icon: PART_MARKS[key].icon, label: loc(`build.part.${key}`), on: String(key === system.part) })) },
      types: { label: loc("piece.types"), action: "pieceType", editable, options: types, words: types.filter(({ on }) => on === "true").map(({ label }) => label).join(", ") || loc("piece.everyType") },
      figureLabel: loc(effect && !system.times ? "piece.cost" : "piece.factor"),
      // Rows of its own stand where no ready effect is picked.
      own: effect && !system.piece ? { rows: system.effects.map((row, i) => effectRowView(row, i)), editable } : null,
      writes: rowWords(system, system.types[0] ?? ""),
      cite: stampOf(/** @type {never} */ (this.item))?.["cite"] ?? "",
      held: held ? socketView({ key: "kind", legend: loc(`build.${held.legend}`), uuid: system.kind && (heldBy(system.kind, held.type)?.uuid ?? system.kind), editable }) : null,
    });
  }

  /**
   * The numbers are typed one to a field and kept as the page prints them, a comma between each. A piece turned to effects of its own starts them from what it did.
   * @override
   * @param {SubmitEvent | null} event
   * @param {HTMLFormElement} form
   * @param {foundry.applications.ux.FormDataExtended} formData
   */
  _processFormData(event, form, formData) {
    const data = /** @type {{numbers?: Record<string, string>, system?: Record<string, unknown>}} */ (super._processFormData(event, form, formData));
    const { numbers, ...rest } = data;
    const { system } = this.#piece;
    if (system.part === "effect" && system.piece && rest.system?.["piece"] === "") rest.system["effects"] = effectsAlone(system);
    if (!numbers) return rest;
    const typed = Object.values(numbers).map((one) => one.replaceAll(",", " ").trim());
    return { ...rest, system: { ...rest.system, numbers: typed.some(Boolean) ? typed.join(", ") : "" } };
  }

  /**
   * @override
   * @param {object} context
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(/** @type {never} */ (context), /** @type {never} */ (options));
    const { held } = behaviorView(this.#piece.system);
    if (!held) return;
    const write = async (/** @type {string} */ uuid, /** @type {unknown} */ doc) => {
      await this.submit();
      await this.#piece.update({ "system.kind": [doc ? cookbookId(/** @type {never} */ (doc)) : "", uuid].find(Boolean) });
    };
    bindSockets(this.element, { kind: { takes: held.takes, refusal: loc(`build.${held.refusal}`), write } }, { editable: this.isEditable });
  }

  /**
   * Every part but an effect multiplies, and what a piece does is of its own part.
   * @this {SpellPieceSheet}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #pickPart(_event, target) {
    const part = target.dataset["key"] ?? "";
    await this.submit();
    if (part !== this.#piece.system.part) await this.#piece.update({ system: { part, times: part !== "effect", piece: "", numbers: "", kind: "", effects: [] } });
  }

  /**
   * @this {SpellPieceSheet}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #toggleType(_event, target) {
    const key = target.dataset["key"] ?? "";
    await this.submit();
    const { types } = this.#piece.system;
    await this.#piece.update({ "system.types": types.includes(key) ? types.filter((one) => one !== key) : [...types, key] });
  }
}
