// @ts-check
/**
 * Where a window opens beside those already open: the spot nearest its own place, the middle where it names none, that leaves every other
 * window's title bar and its close button in reach, its own under them too, and lies over as little of them as the screen allows. Where the screen has no
 * room for that, it stays in reach beside the windows used last. A kind that names a place is
 * used over the map, so it leaves the middle of the screen free first. Numbers only, no page.
 */

/** @typedef {{left: number, top: number, width: number, height: number}} Box */
/** @typedef {Box & {bar: number}} Standing a window that stands open, with the height of its title bar */

/** How much of a title bar must show for a hand to take it, and how much of its end for the close button there, in px. */
const GRIP = 48;
/** How far from the middle of the screen a window used over the map stays, in px. */
const CLEAR = 24;
/** How far apart the points of a title bar are looked at, in px. */
const STRIDE = 8;

/** @type {(box: Box, x: number, y: number) => boolean} */
const holds = ({ left, top, width, height }, x, y) => x >= left && x < left + width && y >= top && y < top + height;

/** @type {(a: Box, b: Box) => number} The area two boxes share. */
const shared = (a, b) => Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

/**
 * What these others hide of a window's title bar: 1 for the end with its close button, 1 more where too little is left to take it by.
 * @param {Box & {bar: number}} win
 * @param {Box[]} over
 * @returns {number}
 */
function hidden(win, over) {
  const y = win.top + win.bar / 2;
  const right = win.left + win.width;
  let run = 0;
  let most = 0;
  let shut = 0;
  for (let x = win.left; x < right; x += STRIDE) {
    const covered = over.some((box) => holds(box, x, y));
    run = covered ? 0 : run + STRIDE;
    most = Math.max(most, run);
    if (covered && x >= right - GRIP) shut = 1;
  }
  return shut + (most < GRIP ? 1 : 0);
}

/**
 * The spot for a window of this size.
 * @param {{width: number, height: number, bar: number}} size `bar` its own title bar's height
 * @param {{width: number, height: number, across: number, tools?: number | undefined}} screen `tools` is the right edge of the scene controls, which a window used over the map leaves free, `width` the room left of the sidebar, `across` the whole screen's, whose middle a window opens at
 * @param {Standing[]} others from the one at the back to the one in front
 * @param {{left?: unknown, top?: unknown}} [own] the place its kind opens at, for one used over the map
 * @returns {{left: number, top: number}}
 */
export function spotFor({ width, height, bar }, screen, others, own = {}) {
  /** @type {(at: number, most: number, least?: number) => number} */
  const within = (at, most, least = 0) => Math.round(Math.min(Math.max(least, at), Math.max(0, most)));
  const across = screen.width - width;
  const overMap = typeof own.left === "number";
  /** @type {(at: number) => number} */
  const aside = (at) => within(at, across, overMap ? screen.tools : 0);
  const down = screen.height - height;
  /** @type {(px: unknown, otherwise: number) => number} */
  const stated = (px, otherwise) => (typeof px === "number" ? px : otherwise);
  const home = { left: aside(stated(own.left, (screen.across - width) / 2)), top: within(stated(own.top, down / 2), down) };
  const lefts = new Set([home.left, aside(0), aside(across), ...others.flatMap((one) => [one.left - width, one.left + one.width, one.left + one.bar, one.left - one.bar, one.left + one.width - width + GRIP + STRIDE].map(aside))]);
  const tops = new Set([home.top, 0, ...others.map((one) => within(one.top + one.bar, down))]);
  const spots = [...lefts].flatMap((left) => [...tops].map((top) => {
    const box = { left, top, width, height };
    // Any of the windows may be raised over the rest later, so each title bar is looked at under all of them.
    const all = [{ ...box, bar }, ...others];
    const [mine = 0, ...theirs] = all.map((one) => hidden(one, all.filter((other) => other !== one)));
    const buried = [mine, ...theirs].filter((each) => each > 1).length;
    // Which of the others, from the front one back, leaves this one or itself out of reach once it is raised alone.
    const apart = others.map((one) => (Math.max(hidden({ ...box, bar }, [one]), hidden(one, [box])) > 1 ? "1" : "0")).toReversed().join("");
    const lost = theirs.reduce((sum, each) => sum + each, 0);
    const middle = overMap && shared(box, { left: screen.across / 2 - CLEAR, top: screen.height / 2 - CLEAR, width: 2 * CLEAR, height: 2 * CLEAR }) > 0 ? 1 : 0;
    return { left, top, lost, middle, buried, apart, own: mine, over: others.reduce((sum, one) => sum + shared(box, one), 0), off: Math.hypot(left - home.left, top - home.top) };
  }));
  const [{ left, top } = home] = spots.toSorted((a, b) => a.buried - b.buried || a.apart.localeCompare(b.apart) || a.lost - b.lost || a.middle - b.middle || a.own - b.own || a.over - b.over || a.off - b.off);
  return { left, top };
}
