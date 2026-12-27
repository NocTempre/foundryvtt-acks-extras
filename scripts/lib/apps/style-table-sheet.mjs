// @ts-check
/* global foundry, RollTable */
/** The sheet of a style's table, which is the Style window: opening the table opens that on the style. */
import { MODULE_ID } from "../constants.mjs";
import { STYLE_PREFIX } from "../style.mjs";
import { openStyle } from "./style-app.mjs";

/**
 * A sheet that draws nothing itself.
 * @augments {foundry.applications.api.DocumentSheetV2<RollTable>}
 */
class StyleTableSheet extends foundry.applications.api.DocumentSheetV2 {
  /** @override */
  render() {
    openStyle(/** @type {{document: {id: string}}} */ (/** @type {unknown} */ (this)).document.id);
    return Promise.resolve(this);
  }
}

/** Register it, never as a default: a table's own flag asks for it. */
export function registerStyleSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(RollTable, MODULE_ID, StyleTableSheet, { makeDefault: false, canBeDefault: false, label: `${STYLE_PREFIX}.title` });
}
