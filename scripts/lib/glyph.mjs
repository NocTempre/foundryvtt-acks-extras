// @ts-check
/**
 * Icon files drawn in the text's colour. `templates/lib/glyph.hbs` marks the
 * element with its file, and every render of a window of this module makes
 * that file the element's mask (styles/lib.css colours it).
 */
import { elementOf } from "./util.mjs";
import { isModuleWindow } from "./window-resize.mjs";

/**
 * Make an icon file an element's mask.
 * @param {HTMLElement} element
 * @param {string} src
 */
export function maskGlyph(element, src) {
  element.style.maskImage = `url("${src}")`;
}

/** Draw the marked icons of every window of this module as it renders. Called once, at `init`. */
export function installGlyphs() {
  Hooks.on("renderApplicationV2", (app, element) => {
    if (!isModuleWindow(app)) return;
    for (const glyph of /** @type {NodeListOf<HTMLElement>} */ (elementOf(element)?.querySelectorAll("[data-glyph]") ?? [])) maskGlyph(glyph, glyph.dataset["glyph"] ?? "");
  });
}
