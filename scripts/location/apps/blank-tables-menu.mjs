// @ts-check
/**
 * The settings-menu entry of the "Missing Rules Tables" window.
 */
import { openWindowOf } from "../../lib/open-window.mjs";
import { MissingTables } from "./blank-tables.mjs";

/** @typedef {NonNullable<Parameters<MissingTables["render"]>[1]>} RenderArg The render options Foundry's `render` takes. */

/** Foundry builds its own instance for a menu, which defers to an open window. */
export class MissingTablesMenu extends MissingTables {
  /**
   * @override
   * @param {boolean | RenderArg} [options]
   * @param {RenderArg} [_options]
   * @returns {Promise<this>}
   */
  async render(options, _options) {
    const open = openWindowOf(MissingTables);
    if (open && open !== this) {
      open.bringToFront();
      return this;
    }
    return super.render(typeof options === "boolean" ? { ..._options, force: options } : options);
  }
}
