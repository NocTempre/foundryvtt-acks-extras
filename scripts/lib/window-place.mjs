// @ts-check
/**
 * Where a window opens beside those already open: the spot nearest its own place, the middle where it names none, that leaves every other
 * window's title bar and its close button in reach, its own under them too, keeps off the scene controls, and lies over as little of the others as the screen allows. Where the screen has no
 * room for that, it stays in reach beside the windows used last. A kind that names a place is
 * used over the map, so it leaves the middle of the screen free first. Numbers only, no page.
 */

/** @typedef {{left: number, top: number, width: number, height: number}} Box */
/** @typedef {Box & {bar: number, buttons?: number}} Standing a window that stands open, with the height of its title bar and the width its buttons take at the bar's end */

/** How much of a title bar must show for a hand to take it, and how much of its end for the close button there, in px. */
const GRIP = 48;
/** How far from the middle of the screen a window used over the map stays, in px. */
const CLEAR = 24;
/** How much wider than a grip the room a window leaves for one is, in px. */
const SLACK = 8;

/** @type {(a: Box, b: Box) => number} The area two boxes share. */
const shared = (a, b) => Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

/**
 * What these others hide of a window's title bar: 1 for the end with its close button, 1 more where too little is left beside its buttons to take it by.
 * @param {Standing} win
 * @param {Box[]} over
 * @returns {number}
 */
function hidden(win, over) {
  const y = win.top + win.bar / 2;
  const right = win.left + win.width;
  const across = over.filter((box) => y >= box.top && y < box.top + box.height && box.left < right && box.left + box.width > win.left).toSorted((a, b) => a.left - b.left);
  const grip = right - (win.buttons ?? 0);
  let free = win.left;
  let most = 0;
  for (const { left, width } of across) {
    most = Math.max(most, Math.min(left, grip) - free);
    free = Math.max(free, left + width);
  }
  const shut = across.some(({ left, width }) => left + width > right - GRIP) ? 1 : 0;
  return shut + (Math.max(most, grip - free) < GRIP ? 1 : 0);
}

/**
 * The spot for a window of this size.
 * @param {{width: number, height: number, bar: number, buttons?: number}} size `bar` and `buttons` its own title bar's
 * @param {{width: number, height: number, across: number, tools?: number | undefined}} screen `tools` is the right edge of the scene controls, which a window used over the map always leaves free and any other where it covers no window's title bar for it, `width` the room left of the sidebar, `across` the whole screen's, whose middle a window opens at
 * @param {Standing[]} others from the one at the back to the one in front
 * @param {{left?: unknown, top?: unknown}} [own] the place its kind opens at, for one used over the map
 * @returns {{left: number, top: number}}
 */
export function spotFor({ width, height, bar, buttons = 0 }, screen, others, own = {}) {
  /** @type {(at: number, most: number, least?: number) => number} */
  const within = (at, most, least = 0) => Math.round(Math.min(Math.max(least, at), Math.max(0, most)));
  const across = screen.width - width;
  const overMap = typeof own.left === "number";
  /** @type {(at: number, least?: number) => number} */
  const aside = (at, least = overMap ? screen.tools : 0) => within(at, across, least);
  const down = screen.height - height;
  /** @type {(px: unknown, otherwise: number) => number} */
  const stated = (px, otherwise) => (typeof px === "number" ? px : otherwise);
  const home = { left: aside(stated(own.left, (screen.across - width) / 2)), top: within(stated(own.top, down / 2), down) };
  const lefts = new Set([home.left, aside(0), aside(0, screen.tools), aside(across), ...others.flatMap((one) => [one.left - width, one.left + one.width, one.left + one.bar, one.left - one.bar, one.left + one.width - width + GRIP + SLACK + buttons, one.left + one.width - width - GRIP - SLACK - (one.buttons ?? 0)].map((at) => aside(at)))]);
  const tops = new Set([home.top, 0, ...others.map((one) => within(one.top + one.bar, down))]);
  const spots = [...lefts].flatMap((left) => [...tops].map((top) => {
    const box = { left, top, width, height, bar, buttons };
    // Any of the windows may be raised over the rest later, so each title bar is looked at under all of them.
    const all = [box, ...others];
    const [mine = 0, ...theirs] = all.map((one) => hidden(one, all.filter((other) => other !== one)));
    const buried = [mine, ...theirs].filter((each) => each > 1).length;
    // Which of the others, from the front one back, leaves this one or itself out of reach once it is raised alone.
    const apart = others.map((one) => (Math.max(hidden(box, [one]), hidden(one, [box])) > 1 ? "1" : "0")).toReversed().join("");
    const lost = theirs.reduce((sum, each) => sum + each, 0);
    const middle = overMap && shared(box, { left: screen.across / 2 - CLEAR, top: screen.height / 2 - CLEAR, width: 2 * CLEAR, height: 2 * CLEAR }) > 0 ? 1 : 0;
    const tools = left < (screen.tools ?? 0) ? 1 : 0;
    return { left, top, lost, tools, middle, buried, apart, own: mine, over: others.reduce((sum, one) => sum + shared(box, one), 0), off: Math.hypot(left - home.left, top - home.top) };
  }));
  const [{ left, top } = home] = spots.toSorted((a, b) => a.buried - b.buried || a.apart.localeCompare(b.apart) || a.lost - b.lost || a.middle - b.middle || a.own - b.own || a.tools - b.tools || a.over - b.over || a.off - b.off);
  return { left, top };
}
