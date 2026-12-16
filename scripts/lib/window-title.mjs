// @ts-check
/* global game, foundry */
/**
 * A window title its header cuts short, shown whole on a hover.
 */

/**
 * The class the game's tooltip manager is an instance of, which carries the
 * delay and the directions.
 * @returns {typeof foundry.helpers.interaction.TooltipManager}
 */
function tooltipClass() {
  return /** @type {typeof foundry.helpers.interaction.TooltipManager} */ (game.tooltip.constructor);
}

/** The dress classes that make an application root an ACKS surface. */
const SURFACE = ".acks-ui, .acks-palette";

/**
 * Titles already watched: a window's frame outlives its renders.
 * @type {WeakSet<HTMLElement>}
 */
const watched = new WeakSet();

/**
 * Whether a one-line element's text runs past its box. The second reading is
 * in fractions of a pixel: `scrollWidth` and `clientWidth` are whole numbers,
 * and read equal while the text overflows by under half a pixel, which the
 * browser already ends in an ellipsis.
 * @param {HTMLElement} el
 * @returns {boolean}
 */
function overflows(el) {
  if (el.scrollWidth > el.clientWidth) return true;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect().width > el.getBoundingClientRect().width;
}

/**
 * The text a title's header is hiding, or null when the title shows whole or
 * its window is not wearing the ACKS dress.
 *
 * @param {HTMLElement | null | undefined} title a window's `.window-title`
 * @returns {string|null}
 */
export function clippedTitle(title) {
  if (!title?.isConnected || !title.closest(".application")?.matches(SURFACE)) return null;
  if (!overflows(title)) return null;
  return title.textContent.trim() || null;
}

/**
 * Watch one window's title: a hover held for the tooltip manager's own delay,
 * on a title that is cut short at that moment, shows the whole text in
 * Foundry's tooltip, above the title or below it where the viewport's top
 * leaves no room. Idempotent per window. A press cancels a pending tooltip and
 * dismisses a showing one, since the title is the window's drag handle.
 *
 * @param {{querySelector?: HTMLElement["querySelector"]} | null | undefined} root an application's root element
 */
export function watchWindowTitle(root) {
  /** @type {HTMLElement | null | undefined} */
  const title = root?.querySelector?.(":scope > .window-header .window-title");
  if (!title || watched.has(title)) return;
  watched.add(title);

  /** @type {ReturnType<typeof setTimeout> | null} */
  let pending = null;
  const cancel = () => {
    if (pending !== null) clearTimeout(pending);
    pending = null;
  };
  const show = () => {
    pending = null;
    // The manager's one tooltip element carries a tour's step while one runs.
    if (foundry.nue.Tour.tourInProgress) return;
    const text = clippedTitle(title);
    if (!text) return;
    const { UP, DOWN } = tooltipClass().TOOLTIP_DIRECTIONS;
    game.tooltip.activate(title, { text, direction: UP });
    // With no room above, the manager pins the tooltip inside the viewport,
    // over the title: it goes below instead.
    if (game.tooltip.tooltip.getBoundingClientRect().bottom > title.getBoundingClientRect().top) {
      game.tooltip.activate(title, { text, direction: DOWN });
    }
    // The tooltip repeats the heading's own text, so it describes nothing.
    title.removeAttribute("aria-describedby");
  };

  title.addEventListener("pointerenter", () => {
    cancel();
    // At once from a tooltip already showing, as the manager does for its own.
    if (game.tooltip.element) show();
    else pending = setTimeout(show, tooltipClass().TOOLTIP_ACTIVATION_MS);
  });
  title.addEventListener("pointerleave", cancel);
  title.addEventListener("pointerdown", () => {
    cancel();
    if (game.tooltip.element === title) game.tooltip.deactivate();
  });
}
