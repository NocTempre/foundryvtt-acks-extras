/**
 * The Foundry-free half of a place's occupants on the map: which picks of its roster
 * are stale, what a roster row turns into when it is placed (a stack of the place's
 * group, or a person's own token), how the roster reads after, what a stack has out
 * and fallen, and where the bodies stand (a flood fill over the grid's neighbours,
 * held by walls, a Region and the tokens already underfoot). `occupants.mjs` reads
 * the documents, hands these functions plain facts and writes what they answer.
 *
 * A grid is a plain object `{key(cell), neighbours(cell), footprint(cell, size)}`
 * over whatever a cell is: an offset on a square or hex grid, a point on a gridless
 * one. Nothing here knows which.
 */
import { FLAG_OCCUPANTS_OF } from "../lib/constants.mjs";
import { movementWalls, segmentTouchesRect, stepCrosses } from "../lib/wall-geometry.mjs";

/** The flag on a place's occupants group naming the place it holds the bodies of. */
export const OCCUPANTS_FLAG = FLAG_OCCUPANTS_OF;

/** The flag on a person's token naming the place it was placed for. */
export const PERSON_FLAG = "occupantOf";

/** The most squares a flood fill gathers. Past it tokens share squares. */
export const SQUARE_BOUND = 200;

/** The side a placement takes when the Judge leaves the prototype tokens' own. */
export const SIDE_OWN = "own";

/** The anchor kinds `anchorKey` names. */
export const ANCHOR = Object.freeze({ pin: "pin", region: "region", map: "map", view: "view" });

/** An anchor's key: `pin:<token id>`, `region`, `map` or `view`. */
export const anchorKey = (kind, id = "") => (kind === ANCHOR.pin ? `${kind}:${id}` : kind);

/** An anchor key read back: `{kind, id}`; an unknown key reads as the view's. */
export function parseAnchor(key) {
  const [kind, ...rest] = String(key ?? "").split(":");
  return Object.hasOwn(ANCHOR, kind) ? { kind, id: rest.join(":") } : { kind: ANCHOR.view, id: "" };
}

/**
 * The hit points a text field holds: every whole figure of one or above, in order
 * ("5, 6, 7"). A blank field holds none, which means hit dice.
 * @param {string} text
 * @returns {number[]}
 */
export const hpFigures = (text) => String(text ?? "").split(/[^0-9]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1);

/**
 * Check a window's picks against the roster as it stands now. A pick naming a stored
 * row carries the row's index and the uuid it read there; the roster may have moved
 * since the window drew it, and a pick whose index no longer holds that uuid, or one
 * index picked twice, stales the whole press.
 * @param {object[]} stored the roster's rows
 * @param {object[]} picks `{row, uuid, ...}` for a roster row, `{group, stack, ...}` for a stack
 * @returns {{ok: true, picks: object[]}|{ok: false, reason: "stale"}} each pick gains `stored`, its row or null
 */
export function checkPicks(stored, picks) {
  const seen = new Set();
  const out = [];
  for (const pick of picks ?? []) {
    if (pick?.row == null) {
      out.push({ ...pick, stored: null });
      continue;
    }
    const row = stored[pick.row];
    if (!row || row.uuid !== pick.uuid || seen.has(pick.row)) return { ok: false, reason: "stale" };
    seen.add(pick.row);
    out.push({ ...pick, stored: row });
  }
  return { ok: true, picks: out };
}

/**
 * What a roster row is for placing: a row whose actor is gone, a group (placed per
 * stack), a person (a character, or a creature whose prototype token is linked: its
 * own token), or a creature (a stack of the place's group).
 * @param {{missing?: boolean, isGroup?: boolean, person?: boolean}} facts
 * @returns {"missing"|"group"|"person"|"creature"}
 */
export function rowKind({ missing = false, isGroup = false, person = false } = {}) {
  if (missing) return "missing";
  if (isGroup) return "group";
  return person ? "person" : "creature";
}

/**
 * What placing a creature row makes of it: the stack it becomes in the place's group,
 * and how many bodies are given a record at once. The stack holds the row's quantity,
 * or the count placed where that is more. One printed hit-point figure is every body's
 * (`fixedHp`); a list gives the k-th body the k-th figure (a longer list's surplus is
 * dropped, a shorter one's bodies roll hit dice when they go out). A stack of one body
 * is given a record at once, under the row's own name. Hit points are written only here, at the
 * conversion.
 * @param {{name?: string, quantity?: number, hp?: number[]}} row
 * @param {{count?: number, hp?: number[]|null}} [pick] `hp` replaces the row's figures; an empty list means hit dice
 * @returns {{placed: number, stack: number, fixedHp: number|null, figures: number[], names: string[], individuate: number}}
 */
export function planCreature(row, { count = 0, hp = null } = {}) {
  const placed = Math.max(0, Math.floor(Number(count) || 0));
  const stack = Math.max(1, Math.floor(Number(row?.quantity) || 1), placed);
  const printed = (Array.isArray(hp) ? hp : (row?.hp ?? [])).map(Number).filter((n) => Number.isInteger(n) && n >= 1);
  const single = printed.length === 1;
  const figures = single ? [] : printed.slice(0, stack);
  const solo = stack === 1;
  return { placed, stack, fixedHp: single ? printed[0] : null, figures, names: solo ? [String(row?.name ?? "")] : [], individuate: figures.length || (solo ? 1 : 0) };
}

/**
 * Whether a group row is hidden and what its notes say. A stack has no note field, so the
 * rows it replaced hand theirs over, one "Label: note" line each; a row with no note adds
 * none. The row is hidden unless every row it replaced was visible, and a group row that
 * already stands keeps what it hid and said.
 * @param {{hidden?: boolean, notes?: string}|null} existing the group's row on the roster, if any
 * @param {{name?: string, hidden?: boolean, notes?: string}[]} replaced the rows that became stacks
 * @returns {{hidden: boolean, notes: string}}
 */
export function groupRowTerms(existing, replaced) {
  const lines = (replaced ?? []).filter((r) => String(r?.notes ?? "").trim()).map((r) => `${r.name ?? ""}: ${String(r.notes).trim()}`);
  return {
    hidden: !!existing?.hidden || (replaced ?? []).some((r) => r?.hidden),
    notes: [String(existing?.notes ?? "").trim(), ...lines].filter(Boolean).join("\n"),
  };
}

/**
 * The roster after a placement: the rows that became stacks leave, the group's row stands in
 * the place of the first of them (or where it already stands), and a person's row is re-pointed
 * at the world actor its token stands on, so the scene's own occupants do not list it twice.
 * @param {object[]} stored
 * @param {object} o
 * @param {Set<number>} o.taken indices of the rows that became stacks
 * @param {Map<number, object>} o.repoint index → fields a person's row takes
 * @param {string} o.groupUuid the occupants group's uuid
 * @param {object|null} o.groupRow the group's row as it now reads, null where no stack was made
 * @returns {object[]}
 */
export function rosterAfter(stored, { taken, repoint, groupUuid, groupRow }) {
  const standing = stored.findIndex((r) => r.uuid === groupUuid);
  const first = [...taken].sort((a, b) => a - b)[0];
  const out = [];
  stored.forEach((row, i) => {
    if (i === standing) out.push(groupRow ?? row);
    else if (taken.has(i)) {
      if (i === first && standing < 0 && groupRow) out.push(groupRow);
    } else out.push(repoint.has(i) ? { ...row, ...repoint.get(i) } : row);
  });
  if (standing < 0 && groupRow && !taken.size) out.push(groupRow);
  return out;
}

/**
 * What a stack holds against the map: the bodies it counts living (those down on a map count
 * until they are recalled or deleted), how many are out and where, how many of those are down,
 * the fallen, and how many are still to be placed.
 * @param {object} stack a plain stack
 * @param {{here?: (record: object) => boolean, down?: (record: object) => boolean}} [read] whether a deployed record's token is on the viewed map, and at zero hit points or below
 * @returns {{living: number, out: number, here: number, elsewhere: number, down: number, fallen: number, available: number}}
 */
export function stackFigures(stack, { here = () => false, down = () => false } = {}) {
  const roster = stack?.roster ?? [];
  const out = roster.filter((m) => m.state === "deployed");
  const onHere = out.filter(here);
  const living = Math.max(0, stack?.size?.current ?? 0);
  return {
    living,
    out: out.length,
    here: onHere.length,
    elsewhere: out.length - onHere.length,
    down: onHere.filter(down).length,
    fallen: roster.filter((m) => m.state === "dead").length,
    available: Math.max(0, living - out.length),
  };
}

/**
 * Why a placement is refused before anything is made, as the key of its words, or null.
 * Foundry's own gates and nothing of this module's: the place's ownership, the right to
 * create a token, a place in a compendium, a scene to place on.
 * @param {{shelved: boolean, scene: boolean, owner: boolean, tokenCreate: boolean}} facts
 * @returns {"shelved"|"noScene"|"notOwner"|"noTokenCreate"|null}
 */
export function placeRefusal({ shelved, scene, owner, tokenCreate }) {
  if (shelved) return "shelved";
  if (!scene) return "noScene";
  if (!owner) return "notOwner";
  return tokenCreate ? null : "noTokenCreate";
}

/**
 * A roster row as the window reads it. `ticked` is the default of its tick: a creature or a
 * person with no token of its own out elsewhere; a row whose actor is gone cannot be ticked,
 * and a group row's ticks are its stacks'.
 * @param {object} row the stored row
 * @param {number} index its index in the roster
 * @param {{kind: string, onScene?: string, stacks?: object[]}} facts `kind` from `rowKind`; `onScene` the name of the scene a person's token already stands on
 */
export function rowView(row, index, { kind, onScene = "", stacks = [] }) {
  return {
    index,
    uuid: row.uuid,
    name: row.name ?? "",
    img: row.img ?? "",
    kind,
    quantity: Math.max(1, Math.floor(Number(row.quantity) || 1)),
    formula: row.formula ?? "",
    hp: [...(row.hp ?? [])],
    notes: row.notes ?? "",
    hidden: !!row.hidden,
    onScene,
    stacks,
    ticked: (kind === "creature" || kind === "person") && !onScene,
    disabled: kind === "missing",
  };
}

/* -------------------------------------------- */
/*  Where the bodies stand                      */
/* -------------------------------------------- */

/**
 * The squares a flood fill reaches from a start cell, nearest first: a step is taken only
 * where `open` allows it and `held` holds the cell it lands on, and a cell with a token underfoot
 * (`taken`) is crossed but never listed. Stops at `limit` squares, or at a visit count a few
 * times it where a crowd of tokens holds the fill back. `last` names a cell (a pin's own) that is
 * listed after all the rest.
 * @param {*} start the first cell
 * @param {object} o
 * @param {{key: (cell: *) => string, neighbours: (cell: *) => *[]}} o.grid
 * @param {(from: *, to: *) => boolean} [o.open] whether a step between two cells is free of walls
 * @param {(cell: *) => boolean} [o.held] whether a cell is inside the Region that holds the bodies
 * @param {(cell: *) => boolean} [o.taken] whether a token stands on the cell
 * @param {number} [o.limit]
 * @param {string|null} [o.last] the key of the cell listed last
 * @returns {*[]} the free cells in the order bodies take them
 */
export function floodSquares(start, { grid, open = () => true, held = () => true, taken = () => false, limit = SQUARE_BOUND, last = null }) {
  const seen = new Set([grid.key(start)]);
  const queue = [start];
  const seats = [];
  for (let at = 0; at < queue.length && seats.length < limit && at < limit * 12; at++) {
    const cell = queue[at];
    if (!taken(cell)) seats.push(cell);
    for (const next of grid.neighbours(cell)) {
      const key = grid.key(next);
      if (seen.has(key) || !held(next) || !open(cell, next)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  const at = last == null ? -1 : seats.findIndex((c) => grid.key(c) === last);
  if (at >= 0) seats.push(...seats.splice(at, 1));
  return seats;
}

/**
 * Give each body a cell: the first of the squares whose whole footprint is free, no other body's
 * and clear of walls (`clear`); the largest bodies choose first, so a small one does not shut a
 * large one out. A body no square fits gets null, and shares one.
 * @param {{w: number, h: number}[]} sizes the bodies' sizes in squares, in the order they are placed
 * @param {*[]} squares from `floodSquares`
 * @param {object} o
 * @param {{key: (cell: *) => string, footprint: (cell: *, size: {w: number, h: number}) => *[]}} o.grid
 * @param {(cell: *, size: {w: number, h: number}) => boolean} [o.clear] whether the footprint at a cell is clear of walls
 * @returns {{cells: (*|null)[], shared: number}} a cell or null for each body, and how many got none
 */
export function seatBodies(sizes, squares, { grid, clear = () => true }) {
  const free = new Set(squares.map((c) => grid.key(c)));
  const claimed = new Set();
  const cells = new Array(sizes.length).fill(null);
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].w * sizes[b].h - sizes[a].w * sizes[a].h || a - b);
  for (const i of order) {
    for (const cell of squares) {
      const footprint = grid.footprint(cell, sizes[i]);
      if (!footprint.every((c) => free.has(grid.key(c)) && !claimed.has(grid.key(c)))) continue;
      if (!clear(cell, sizes[i])) continue;
      for (const c of footprint) claimed.add(grid.key(c));
      cells[i] = cell;
      break;
    }
  }
  return { cells, shared: cells.filter((c) => c == null).length };
}

/**
 * The step test of a scene's walls on one level: whether a straight step between two points crosses
 * a wall that stops movement, as core decides it (`stepCrosses`). Walls are read once, and each step
 * tests only those whose box it overlaps.
 * @param {Iterable<object>} walls wall documents or their data
 * @param {string|null} [level]
 * @returns {{open: (a: {x: number, y: number}, b: {x: number, y: number}) => boolean, clear: (rect: {minX: number, minY: number, maxX: number, maxY: number}) => boolean}}
 *   `open` is true where a step is free; `clear` is true where no wall runs through a body's footprint
 */
export function wallTests(walls, level = null) {
  const stops = movementWalls(walls, level);
  const overlaps = (c, minX, minY, maxX, maxY) => Math.max(c[0], c[2]) >= minX && Math.min(c[0], c[2]) <= maxX && Math.max(c[1], c[3]) >= minY && Math.min(c[1], c[3]) <= maxY;
  return {
    open(a, b) {
      const close = stops.filter((w) => overlaps(w.c, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)));
      return !close.length || !stepCrosses(close, a, b);
    },
    // The rectangle is drawn in by two pixels: a wall along the edge of a cell is the room's, not the body's.
    clear(rect) {
      const inner = { minX: rect.minX + 2, minY: rect.minY + 2, maxX: rect.maxX - 2, maxY: rect.maxY - 2 };
      return !stops.some((w) => overlaps(w.c, inner.minX, inner.minY, inner.maxX, inner.maxY) && segmentTouchesRect(w.c, inner));
    },
  };
}

/**
 * The cell a token that no square holds takes: one of the squares in turn, else the start. Bodies
 * past the squares pile up on the squares already taken rather than off the room.
 * @param {*[]} squares
 * @param {number} i the body's place in the order
 * @param {*} start
 */
export const sharedCell = (squares, i, start) => (squares.length ? squares[i % squares.length] : start);
