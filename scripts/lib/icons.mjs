// @ts-check
/**
 * The one reader of whether the optional `game-icons-net` module draws this
 * world's module icons. Where it is active an icon is that module's file,
 * referenced by path and never copied; where it is not, the icon falls back to
 * Foundry core's `icons/svg` or a Font Awesome glyph. Every surface asks
 * `iconFor`, so they all switch together and none tests for the module itself.
 * Reads `game` lazily; Foundry-free where `game` is absent (icons are then
 * the fallback). Module-internal.
 */

/** The optional icon module's id. */
const ICON_MODULE = "game-icons-net";

/** Where the icon module keeps its files. */
const ICON_DIR = `modules/${ICON_MODULE}/blacktransparent`;

/**
 * The game-icons file path for one icon's name (`"wooden-door"`).
 *
 * @param {string} name
 * @returns {string}
 */
const gameIconPath = (name) => `${ICON_DIR}/${name}.svg`;

/** Whether the icon module is active in this world. The one test for it. */
const gameIconsActive = () => typeof game !== "undefined" && game.modules.get(ICON_MODULE)?.active === true;

/**
 * What to draw for an icon in this world: `{src}` (an image path) or `{fa}` (a
 * Font Awesome class). With the icon module active, the game-icons file named
 * by `name`; otherwise `fallback`, read as an image path when it holds a `/`
 * (a core `icons/svg` path) and as a Font Awesome class otherwise. With no
 * fallback and the module inactive, null: nothing is drawn.
 *
 * @param {string} name  the game-icons file's name without folder or extension
 * @param {string|null} [fallback]  a core `icons/svg` path or a Font Awesome class
 * @returns {{src: string}|{fa: string}|null}
 */
export function iconFor(name, fallback = null) {
  if (gameIconsActive()) return { src: gameIconPath(name) };
  if (!fallback) return null;
  return fallback.includes("/") ? { src: fallback } : { fa: fallback };
}

/** The icon of trapbreaking, as the classes after its Font Awesome style. */
export const TRAP_ICON = "fa-hammer acks-extras-gi--wolf-trap";

/** Mark the page where the icon module is active, so styles/lib-icons.css draws its files. Called once, at `init`. */
export function markGameIcons() {
  document.body.classList.toggle("acks-extras-game-icons", gameIconsActive());
}
