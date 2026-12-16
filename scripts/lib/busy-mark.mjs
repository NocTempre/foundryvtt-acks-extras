// @ts-check
/**
 * The busy mark: a pressed control that starts a wait the seat would otherwise
 * stare at. A press registers under a key (`beginBusy`); once `BUSY_DELAY_MS`
 * pass with nothing ended, the control's icon is swapped for a spinner and the
 * control takes `aria-busy` and `aria-disabled`. Whoever knows the wait is over
 * calls `endBusy` with the same key, and the icon and attributes go back as they
 * were. While a key stands, `beginBusy` answers false, so a second press of the
 * same thing is the caller's to ignore.
 *
 * A key is a registry entry, not a node: a sheet that re-renders while the wait
 * stands replaces the control with a fresh one, the held node is dropped on
 * release, and nothing on the new node can be left marked. A wait that never
 * reports is ended by `BUSY_LIMIT_MS` so a control is never refused for good.
 * The spinner is drawn with no motion query of its own: under reduced motion
 * the glyph stays and Font Awesome stills it. A press with no control calls
 * nothing here and shows nothing. Foundry-free; module-internal.
 */

/** Milliseconds a wait stands before the mark shows; a wait shorter than this is never marked. */
export const BUSY_DELAY_MS = 200;

/** Milliseconds after which a wait that never reported is ended anyway. */
export const BUSY_LIMIT_MS = 30000;

/** The classes a marked control's icon carries in place of its own. */
export const BUSY_ICON = "fa-solid fa-spinner fa-spin";

/**
 * One wait standing: the control it marks, what the mark replaced, and its two timers.
 *
 * @typedef {object} Flight
 * @property {HTMLElement | null} control
 * @property {Element | null} icon
 * @property {string | null} was  The icon's own classes, while the spinner stands in for them.
 * @property {ChildNode[] | null} kept  The children a glyph-less control held, while the spinner stands in for them.
 * @property {string} minWidth
 * @property {string} minHeight
 * @property {string | null} label
 * @property {boolean} shown
 * @property {ReturnType<typeof setTimeout> | null} timer
 * @property {ReturnType<typeof setTimeout> | null} limit
 */

/**
 * Waits standing, by key.
 *
 * @type {Map<string, Flight>}
 */
const flights = new Map();

/**
 * Swap the held control's icon for the spinner, if the control is still on the page.
 *
 * @param {Flight} flight
 */
function showMark(flight) {
  flight.timer = null;
  const control = flight.control;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-boolean-literal-compare -- only a control that reports it is off the page stops the mark
  if (!control || control.isConnected === false) return;
  let icon = control.querySelector("i");
  if (icon) {
    flight.icon = icon;
    flight.was = icon.className;
    icon.className = BUSY_ICON;
  } else {
    // A control with no glyph of its own (a picture, a text label) holds the spinner in place of its children, and keeps its width.
    icon = control.ownerDocument.createElement("i");
    icon.className = BUSY_ICON;
    icon.setAttribute("aria-hidden", "true");
    flight.icon = icon;
    flight.kept = [...control.childNodes];
    flight.minWidth = control.style.minWidth;
    flight.minHeight = control.style.minHeight;
    flight.label = control.getAttribute("aria-label");
    if (control.offsetWidth) control.style.minWidth = `${control.offsetWidth}px`;
    if (control.offsetHeight) control.style.minHeight = `${control.offsetHeight}px`;
    const text = control.textContent.trim();
    if (flight.label === null && text) control.setAttribute("aria-label", text);
    control.replaceChildren(icon);
  }
  control.setAttribute("aria-busy", "true");
  control.setAttribute("aria-disabled", "true");
  flight.shown = true;
}

/**
 * Register a press's wait. Answers false, and registers nothing, while a wait
 * under the key stands: the press is a second one and is ignored.
 * @param {string} key  what the press acts on (an item's uuid); a falsy key is never busy
 * @param {HTMLElement|null} control  the pressed control; null marks nothing but the wait still stands
 * @param {{delay?: number, limit?: number}} [times]  `BUSY_DELAY_MS` and `BUSY_LIMIT_MS` by default
 * @returns {boolean} whether the press may go on
 */
export function beginBusy(key, control, { delay = BUSY_DELAY_MS, limit = BUSY_LIMIT_MS } = {}) {
  if (!key) return true;
  if (flights.has(key)) return false;
  /** @type {Flight} */
  const flight = { control, icon: null, was: null, kept: null, minWidth: "", minHeight: "", label: null, shown: false, timer: null, limit: null };
  flight.timer = setTimeout(() => {
    showMark(flight);
  }, delay);
  flight.limit = setTimeout(() => {
    endBusy(key);
  }, limit);
  flights.set(key, flight);
  return true;
}

/**
 * End the wait under a key: the mark, if shown, is taken off and the icon put
 * back. Ending a key with no wait standing does nothing, so every end of a cast
 * may call it.
 * @param {string} key
 * @returns {boolean} whether a wait stood
 */
export function endBusy(key) {
  const flight = key ? flights.get(key) : null;
  if (!flight) return false;
  flights.delete(key);
  if (flight.timer !== null) clearTimeout(flight.timer);
  if (flight.limit !== null) clearTimeout(flight.limit);
  const { control } = flight;
  if (flight.shown && control) {
    if (flight.kept) {
      control.replaceChildren(...flight.kept);
      control.style.minWidth = flight.minWidth;
      control.style.minHeight = flight.minHeight;
      if (flight.label === null) control.removeAttribute("aria-label");
    } else if (flight.icon) {
      flight.icon.className = flight.was ?? "";
    }
    control.removeAttribute("aria-busy");
    control.removeAttribute("aria-disabled");
  }
  return true;
}

/**
 * Press an item's use from a control, with the busy mark. A second press while
 * the item's first stands is ignored and answers null. Otherwise the wait is
 * registered, `item.use(options)` runs, and a use that throws or rejects ends
 * the wait before the failure reaches the caller; the cast's own end and its
 * window end it otherwise (`patches/spell-use.mjs`, the cast dialog).
 * @param {{ uuid: string, use: (options: object) => unknown }} item  an item with `uuid` and `use`
 * @param {HTMLElement|null} control  the pressed control
 * @param {object} [options]  passed to `item.use`
 * @returns {Promise<unknown>|null} the use's promise, or null where the press was ignored
 */
export function useWithBusy(item, control, options = {}) {
  if (!beginBusy(item.uuid, control)) return null;
  try {
    return Promise.resolve(item.use(options)).catch((/** @type {unknown} */ err) => {
      endBusy(item.uuid);
      throw err;
    });
  } catch (err) {
    endBusy(item.uuid);
    throw err;
  }
}

/**
 * Whether a wait stands under the key.
 *
 * @param {string | null | undefined} key
 * @returns {boolean}
 */
export const isBusy = (key) => (key ? flights.has(key) : false);
