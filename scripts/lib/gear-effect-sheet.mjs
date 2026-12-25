// @ts-check
/**
 * A carried item's effect rows on its item sheet: one group at the end of the
 * Details tab listing `itemRun.rows`, with Add row, and Edit and Delete on a
 * row. The list and its row editor are the ability sheet's Mechanics-tab list
 * put into a sheet this module does not own, the way the monster annotations
 * put a group into a monster's item sheet (`monsters/item-annotations.mjs`).
 *
 * - Every item of type `item` gets the group; it needs no `itemRun` flag, since
 *   Add row is how an item gets its first row.
 * - `item-sheet-group.mjs` places it and rebuilds it on every render.
 * - Add, Edit and Delete are offered when the user may write the item
 *   (Foundry's ownership, `gearEffectStore().editable()`). Any other seat reads
 *   the list with no controls, and an item with no rows shows it nothing.
 * - An item whose effects the registered concealment hides from this user (a
 *   disguise, magic not yet identified) draws no group at all, its owner's
 *   controls included: an edit of the rows would read the hidden ones back.
 * - The controls carry `data-gear-rows`, not `data-action`: neither host sheet
 *   has these actions, so the group wires its own clicks and calls the editor's
 *   `effectRowActions` handlers with the item as their document.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { ITEM_TYPE } from "./vocab.mjs";
import { effectRowActions } from "./apps/effect-row-editor.mjs";
import { gearEffectStore, gearRowsModel } from "./gear-effect-rows.mjs";
import { gearConcealed } from "./gear-concealment.mjs";
import { installItemGroup } from "./item-sheet-group.mjs";
import { makeLoc } from "./util.mjs";

/** @typedef {(this: {document: Item.Stored}, event: Event, control: Element) => unknown} RowHandler an editor handler over the item the sheet shows */

const loc = makeLoc(LANG_PREFIX);

/** The group's class; the template's root carries it. */
export const GEAR_ROWS_CLASS = "acks-extras-gear-rows";

const TEMPLATE = `modules/${MODULE_ID}/templates/lib/gear-effect-rows.hbs`;

/** The editor's add, edit and delete handlers over a carried item's store. */
const ACTIONS = effectRowActions(gearEffectStore);

/** @type {Record<string, RowHandler | undefined>} The handler each control's `data-gear-rows` names. */
const HANDLERS = { add: ACTIONS.effectAdd, edit: ACTIONS.effectEdit, delete: ACTIONS.effectDelete };

/**
 * Wire a built group's controls to the editor's handlers for `item`.
 * @param {Element} group
 * @param {Item.Stored} item
 */
function wire(group, item) {
  /** @type {NodeListOf<HTMLElement>} */
  const controls = group.querySelectorAll("[data-gear-rows]");
  for (const control of controls) {
    control.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const handler = HANDLERS[control.dataset["gearRows"] ?? ""];
      Promise.resolve(handler?.call({ document: item }, event, control)).catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | gear effect rows press failed`, error);
      });
    });
  }
}

let installed = false;

/** Keep the group on every open item sheet of an `item` (`lib/item-sheet-group.mjs`). */
export function installGearEffectSheet() {
  if (installed) return;
  installed = true;
  installItemGroup({
    cls: GEAR_ROWS_CLASS,
    template: TEMPLATE,
    types: [ITEM_TYPE.item],
    model: (item) => {
      if (gearConcealed(item)) return null;
      const model = gearRowsModel(item, { say: loc });
      return model.editable || model.rows.length ? model : null;
    },
    wire,
  });
}
