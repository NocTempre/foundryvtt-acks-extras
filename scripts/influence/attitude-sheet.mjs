/* global foundry, game */
import { INFLUENCE_TONE, MODULE_ID, attitudeLabels } from "./constants.mjs";
import { attitudeScale } from "./attitude-view.mjs";
import { favorView } from "./favors.mjs";
import { bindTarget, targetSocket } from "./target-socket.mjs";
import { FAVOR_ACTIONS } from "./regard-actions.mjs";
import { BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE } from "../lib/bucket.mjs";
import { seesSecrets } from "../lib/secrets.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/** Minimal sheet for a stored-attitude Item. */
export default class AttitudeSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-influence-attitude-sheet", "acks-extras-win--form", "acks-extras-least--page"],
    position: { height: "auto" },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: FAVOR_ACTIONS,
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/influence/attitude-item.hbs`, templates: [BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE] },
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.system = this.item.system;
    context.editable = this.isEditable;
    // DocumentSheetV2 supplies only `document`/`model`/`source`/`fields` — the
    // notes editor needs the item's uuid, so hand it over under its own name.
    context.item = this.item;
    // Enriched for display only; the raw text is what the editor edits (its
    // `value`). Never reach for the bare `TextEditor` global — v14 serves it
    // from foundry.applications.ux and the global is deprecated.
    context.notesHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      this.item.system.notes ?? "",
      { relativeTo: this.item, secrets: seesSecrets() },
    );
    context.attitude = attitudeScale(this.item.system, { name: "system.attitude", locked: !this.isEditable });
    context.target = targetSocket(this);
    context.nearChoices = Object.fromEntries(attitudeLabels(this.item.system).map((key, index) => [index, key]));
    Object.assign(context, { favors: favorView(this.item), canWrite: this.isEditable, canStrike: true });
    context.tones = [INFLUENCE_TONE.DIPLOMACY, INFLUENCE_TONE.INTIMIDATION, INFLUENCE_TONE.SEDUCTION].map((t) => ({
      key: t,
      label: game.i18n.localize(`ACKS-INFLUENCE.tone.${t}`),
      value: this.item.system.attempts?.[t] ?? 0,
    }));
    return context;
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    bindTarget(this);
  }
}
