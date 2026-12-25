// @ts-check
/**
 * A sheet's edit mode: closed when it opens, it shows what play uses; the switch in the title bar
 * (`templates/lib/edit-switch.hbs`) brings what sets the document up, as Foundry's own table sheet does.
 */

/** @typedef {import("./frame.mjs").SheetBase} SheetBase */

/**
 * The switch as a window head draws it.
 * @param {boolean} editing
 * @param {string} [action]
 * @returns {{action: string, on: boolean}}
 */
export function editSwitch(editing, action = "editMode") {
  return { action, on: editing };
}

/**
 * Give a sheet an `editing` state of its own window, its switch, and the switch's action.
 * @template {SheetBase} TBase
 * @param {TBase} Base
 */
export function EditModeMixin(Base) {
  return class EditModeSheet extends Base {
    static DEFAULT_OPTIONS = { actions: { editMode: EditModeSheet.#onEditMode } };

    #editing = false;

    /**
     * Whether the window shows what sets its document up.
     * @returns {boolean}
     */
    get editing() {
      return this.isEditable && this.#editing;
    }

    /**
     * The switch for the title bar, or null on a sheet that takes no edits.
     * @returns {ReturnType<typeof editSwitch> | null}
     */
    get editSwitch() {
      return this.isEditable ? editSwitch(this.#editing) : null;
    }

    /** @this {EditModeSheet} */
    static #onEditMode() {
      this.#editing = !this.#editing;
      void this.render();
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    _onClose(options) {
      super._onClose(options);
      this.#editing = false;
    }
  };
}
