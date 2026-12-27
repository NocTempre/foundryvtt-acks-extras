// @ts-check
/**
 * Where the Judge's drawer stands: the part of the window's foot its bar takes,
 * and how high its pages are drawn. Sizes are pixels, and a page's height is a
 * share of the window's.
 */

/** @typedef {{left: number, right: number, rise: number}} Taken what stands at the foot of the window: its sides, and how far up it reaches */

/** A page's own shape, width to height. */
const { width, height } = Object.freeze({ width: 792, height: 556 });
const SHAPE = width / height;

/** The least width a panel is given while more than one stands: two of them at 1080p, three at 1440p. */
const PANEL_ROOM = 720;

/** The least and the most of the window's height a page is dragged to. */
export const LEAST_TALL = 0.3;
const MOST_TALL = 0.75;

/** How far a press moves before it is a drag. */
const DRAGS = 4;

/**
 * @param {number} value
 * @param {number} least
 * @param {number} most
 * @returns {number} the value, or the end of the range it is past; the least wins where the two ends cross
 */
export const within = (value, least, most) => Math.max(least, Math.min(value, most));

/**
 * The place along the foot of the window that covers nothing there: the first gap wide enough or, with none, over the lowest thing in the way.
 * @param {number} wide what is to stand there
 * @param {number} room the foot's own width
 * @param {Taken[]} taken
 * @returns {{left: number, lift: number}} `lift` is how far above the foot it stands
 */
export function clearPlace(wide, room, taken) {
  const starts = [0, ...taken.map(({ right }) => right).filter((left) => left > 0 && left + wide <= room)];
  const places = starts.map((left) => ({ left, lift: Math.max(0, ...taken.filter((one) => one.left < left + wide && one.right > left).map(({ rise }) => rise)) }));
  return places.toSorted((one, other) => one.lift - other.lift || one.left - other.left)[0] ?? { left: 0, lift: 0 };
}

/**
 * @param {number} room the drawer's width
 * @param {number} view the window's height
 * @returns {number} the highest a page can be drawn there, as a share: a wider one would not fit
 */
export const mostTall = (room, view) => within(room / SHAPE / view, LEAST_TALL, MOST_TALL);

/**
 * @param {number} room the drawer's width
 * @param {number} tall a page's height in pixels, 0 for the drawer's own
 * @returns {number} how many panels stand at once
 */
export const panelsIn = (room, tall) => Math.max(1, Math.floor(room / Math.max(PANEL_ROOM, tall * SHAPE)));

/**
 * Follow a press until it is let go. One that never moves is left alone; one that does is a drag, and its release is no click.
 * @param {HTMLElement} root what outlives a redraw of the part pressed
 * @param {PointerEvent} press
 * @param {{move: (x: number, y: number) => void, end: () => void}} drag told how far the pointer is from the press
 */
export function followDrag(root, press, { move, end }) {
  const doc = root.ownerDocument;
  const drag = new AbortController();
  const { signal } = drag;
  let isMoved = false;
  doc.addEventListener("pointermove", (event) => {
    if (event.pointerId !== press.pointerId) return;
    const [x, y] = [event.clientX - press.clientX, event.clientY - press.clientY];
    if (!isMoved) {
      if (Math.hypot(x, y) < DRAGS) return;
      isMoved = true;
      root.setPointerCapture(press.pointerId);
    }
    move(x, y);
  }, { signal });
  const letGo = (/** @type {PointerEvent} */ event) => {
    if (event.pointerId !== press.pointerId) return;
    drag.abort();
    if (!isMoved) return;
    const release = new AbortController();
    doc.addEventListener("click", (click) => {
      click.stopImmediatePropagation();
      click.preventDefault();
    }, { capture: true, signal: release.signal });
    setTimeout(() => {
      release.abort();
    }, 0);
    end();
  };
  doc.addEventListener("pointerup", letGo, { signal });
  doc.addEventListener("pointercancel", letGo, { signal });
}
