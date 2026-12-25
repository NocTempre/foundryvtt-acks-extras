// @ts-check
/**
 * What every traced plan goes through after its mode has read it: the walls' meetings are sealed, and
 * the walls of construction are drawn straight. No book, mode or drawing has a pass of its own here.
 *
 * Lengths are shares of the drawn cell, `pitch` render units; every pass mutates the list it is given.
 */

/** @typedef {[number, number, number, number]} Seg a segment `[x, y, x, y]` */
/** @typedef {{c: Seg, door: number, terrain?: boolean, invisible?: boolean}} Wall a segment with core's door type */
/** @typedef {"rough"|"straight"|"square"|"grid"} Built how a stretch of plan was made: natural, or construction laid as drawn, on the page's axes or on its grid */
/** @typedef {(x: number, y: number) => Built} BuiltAt */
/** @typedef {[number, number]} Point */
/** @typedef {{key: string, x: number, y: number, walls: number[]}} Joint a point walls share, with the walls that end there */
/** @typedef {{walls: number[], pts: Point[]}} Chain walls end to end between two joints that are not passed through */

/** The ways a stretch of plan may be laid, from the least worked to the most. */
export const BUILT = Object.freeze(/** @type {Built[]} */ (["rough", "straight", "square", "grid"]));

/** How near two walls' ends, or an end and a wall's run, must come to be sealed into one point. */
export const SEAL_REACH = 0.25;
/** How far a door's open end is carried along the door to the jamb it stops short of. */
const DOOR_REACH = 0.9;
/** How far a constructed wall's point may stand off the straight line before it is a corner. */
const STRAIGHT = 0.12;
/** The farthest a corner is carried to where its two sides' lines cross; past it the lines run too nearly together. */
const CORNER = 0.18;
/** The farthest a constructed joint, line or door end is moved. */
const MOVE = 0.35;
/** The longest chain between two joints that counts as part of a knot. */
const KNOT = 0.75;
/** A last piece shorter than this that turns off its wall is a hook, not a stub. */
const HOOK = 0.1;
/** How far off a grid line a wall may lie and be laid on it. */
const GRID_SNAP = 0.2;
/** Degrees within which a wall is taken to run along a page axis. */
const AXIS = 10;
/** Two lines nearer to parallel than this sine have no useful crossing. */
const CROSS = 0.34;
/** A share of a run this near its end is the end. */
const TIP = 1e-6;
/** How far a crossing may stand off a wall's run and count as on it. */
const ON_RUN = 0.02;
/** How much farther than a wall's run a meeting may be and still take an open end. */
const PREFER = 0.05;
/** Lines whose normals agree past this have no one nearest point. */
const PARALLEL = 1e-2;
/** Where a leg is read from and to, counted from its joint, its shortest read, and how many points are sampled on it. */
const LEG = Object.freeze({ from: 0.3, to: 1.5, least: 0.15, samples: 9 });
/** How often the axes are laid: a line that moved can bring another onto its axis. */
const AXIS_PASSES = 3;
const HALF_TURN = 180;
/** What a wall stands as on a shared run, the least first. */
const RANK = Object.freeze({ plain: 0, terrain: 1, invisible: 2, door: 3 });

/**
 * An item known to be in the list.
 * @template T
 * @param {readonly T[]} list
 * @param {number} i
 * @returns {T}
 */
const nth = (list, i) => /** @type {T} */ (list[i]);
/**
 * @param {readonly Point[]} pts
 * @returns {Point}
 */
const lastOf = (pts) => nth(pts, pts.length - 1);
/**
 * @param {Seg} c
 * @param {0|2} e which end, by the index of its x
 * @returns {Point}
 */
const endOf = (c, e) => (e ? [c[2], c[3]] : [c[0], c[1]]);
/**
 * @param {Seg} c
 * @param {0|2} e
 * @param {Point} p
 */
const putEnd = (c, e, p) => {
  c.splice(e, 2, ...p);
};
/** @type {readonly (0|2)[]} */
const ENDS = [0, 2];

/**
 * @param {Seg} c
 * @returns {number}
 */
const length = (c) => Math.hypot(c[2] - c[0], c[3] - c[1]);
/**
 * @param {number} x
 * @param {number} y
 * @returns {string}
 */
const keyOf = (x, y) => `${x},${y}`;
/**
 * Which of two walls on one run stands: a door, then a see-through wall, then terrain, then a plain wall.
 * @param {Wall} s
 * @returns {number}
 */
const rank = (s) => {
  if (s.door) return RANK.door;
  if (s.invisible) return RANK.invisible;
  return s.terrain ? RANK.terrain : RANK.plain;
};

/**
 * @param {Wall[]} walls
 * @param {Set<number>} gone
 */
function drop(walls, gone) {
  if (gone.size) walls.splice(0, walls.length, ...walls.filter((_, i) => !gone.has(i)));
}

/**
 * Drop the walls with no length, and of two walls on one run the lower ranked.
 * @param {Wall[]} walls
 * @param {number} eps
 */
function dropDoubled(walls, eps) {
  /** @type {Map<string, number>} */
  const kept = new Map();
  /** @type {Set<number>} */
  const gone = new Set();
  walls.forEach((w, i) => {
    const [a, b] = [keyOf(w.c[0], w.c[1]), keyOf(w.c[2], w.c[3])];
    const stretch = a < b ? `${a}|${b}` : `${b}|${a}`;
    const other = kept.get(stretch);
    if (length(w.c) <= eps) gone.add(i);
    else if (other === undefined) kept.set(stretch, i);
    else if (rank(w) > rank(nth(walls, other))) {
      gone.add(other);
      kept.set(stretch, i);
    } else gone.add(i);
  });
  drop(walls, gone);
}

/* ------------------------------------------------------------------ sealing */

/** @typedef {{wall: number, e: 0|2, x: number, y: number}} End */
/** @typedef {{wall: number, x: number, y: number, d: number}} Foot the nearest point of a wall's run */

/**
 * The runs of other walls (no door) that pass within `reach` of an end, nearest first.
 * @param {Wall[]} walls
 * @param {End} q
 * @param {number} reach
 * @returns {Foot[]}
 */
function runsNear(walls, q, reach) {
  /** @type {Foot[]} */
  const out = [];
  walls.forEach(({ c, door }, wall) => {
    const l = length(c);
    if (wall === q.wall || door || !l) return;
    const t = ((q.x - c[0]) * (c[2] - c[0]) + (q.y - c[1]) * (c[3] - c[1])) / (l * l);
    if (t <= TIP || t >= 1 - TIP) return;
    const x = c[0] + t * (c[2] - c[0]);
    const y = c[1] + t * (c[3] - c[1]);
    const d = Math.hypot(q.x - x, q.y - y);
    if (d <= reach) out.push({ wall, x, y, d });
  });
  return out.sort((a, b) => a.d - b.d);
}

/**
 * Where the lines of two walls cross; null when they run too nearly parallel.
 * @param {Seg} c
 * @param {Seg} d
 * @returns {Point|null}
 */
function crossing(c, d) {
  const [rx, ry, sx, sy] = [c[2] - c[0], c[3] - c[1], d[2] - d[0], d[3] - d[1]];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < CROSS * length(c) * length(d)) return null;
  const t = ((d[0] - c[0]) * sy - (d[1] - c[1]) * sx) / den;
  return [c[0] + t * rx, c[1] + t * ry];
}

/**
 * Whether anything but its own wall passes within `reach` of an end.
 * @param {Wall[]} walls
 * @param {End} q
 * @param {number} reach
 * @returns {boolean}
 */
const meets = (walls, q, reach) => walls.some(({ c }, wall) => {
  if (wall === q.wall) return false;
  const l = length(c) || 1;
  const t = Math.max(0, Math.min(1, ((q.x - c[0]) * (c[2] - c[0]) + (q.y - c[1]) * (c[3] - c[1])) / (l * l)));
  return Math.hypot(c[0] + t * (c[2] - c[0]) - q.x, c[1] + t * (c[3] - c[1]) - q.y) <= reach;
});

/**
 * Carry each door's open end along the door to the first wall within `DOOR_REACH`: a leaf is drawn narrower than its opening.
 * @param {Wall[]} walls
 * @param {number} pitch
 */
function reachJambs(walls, pitch) {
  walls.forEach(({ c, door }, wall) => {
    if (!door || !length(c)) return;
    for (const e of ENDS) {
      const [x0, y0] = endOf(c, e);
      const q = { wall, e, x: x0, y: y0 };
      if (meets(walls, q, SEAL_REACH * pitch)) continue;
      const [ox, oy] = endOf(c, e ? 0 : 2);
      const [ux, uy] = [(q.x - ox) / length(c), (q.y - oy) / length(c)];
      const hits = walls.flatMap((w) => {
        const x = w.door ? null : crossing(c, w.c);
        if (!x) return [];
        const d = (x[0] - q.x) * ux + (x[1] - q.y) * uy;
        const on = Math.hypot(x[0] - w.c[0], x[1] - w.c[1]) + Math.hypot(x[0] - w.c[2], x[1] - w.c[3]) <= length(w.c) + ON_RUN * pitch;
        return on && d > 0 && d <= DOOR_REACH * pitch ? [{ x, d }] : [];
      }).sort((a, b) => a.d - b.d);
      if (hits[0]) putEnd(c, e, hits[0].x);
    }
  });
}

/**
 * Cut walls at the points named for each, so what meets a run shares a point with it.
 * @param {Wall[]} walls
 * @param {Map<number, Point[]>} cuts
 */
function cutAt(walls, cuts) {
  for (const [i, pts] of cuts) {
    const wall = nth(walls, i);
    const { c } = wall;
    const along = /** @param {Point} p */ (p) => ((p[0] - c[0]) * (c[2] - c[0]) + (p[1] - c[1]) * (c[3] - c[1])) / length(c) ** 2;
    const inside = pts.map((p) => ({ p, t: along(p) })).filter(({ t }) => t > TIP && t < 1 - TIP).sort((a, b) => a.t - b.t);
    /** @type {Point} */
    let from = [c[0], c[1]];
    for (const { p } of inside) {
      walls.push({ ...wall, c: [...from, ...p] });
      from = p;
    }
    wall.c = [...from, c[2], c[3]];
  }
}

/**
 * The point a group of open ends becomes: where two of them cross, else the end of the longest wall that is no door.
 * @param {Wall[]} walls
 * @param {End[]} group
 * @param {number} reach
 * @returns {Point}
 */
function meetingOf(walls, group, reach) {
  const wallOf = /** @param {End} q */ (q) => nth(walls, q.wall);
  if (group.length === 2) {
    const x = crossing(wallOf(nth(group, 0)).c, wallOf(nth(group, 1)).c);
    if (x && group.every((q) => Math.hypot(q.x - x[0], q.y - x[1]) < reach)) return x;
  }
  const best = nth([...group].sort((p, q) => Number(Boolean(wallOf(p).door)) - Number(Boolean(wallOf(q).door)) || length(wallOf(q).c) - length(wallOf(p).c)), 0);
  return [best.x, best.y];
}

/**
 * Seal the walls' meetings: light passes any gap between two walls, and a scene rounds every wall end to
 * a pixel, so walls meet only where they share a point. A meeting already made stays where it is. An open
 * end within `SEAL_REACH` of a meeting or of another open end joins it, never both ends of one wall; one
 * still open within reach of a wall's run is carried onto it and the run is cut there. An end farther
 * than that from everything, a pier or a stub, stays free.
 * @param {Wall[]} walls
 * @param {number} pitch
 */
export function sealWalls(walls, pitch) {
  const reach = SEAL_REACH * pitch;
  const eps = TIP * pitch;
  dropDoubled(walls, eps);
  /** @type {End[]} */
  const ends = walls.flatMap(({ c }, wall) => [{ wall, e: /** @type {0} */ (0), x: c[0], y: c[1] }, { wall, e: /** @type {2} */ (2), x: c[2], y: c[3] }]);
  /** @type {Map<number, Point[]>} */
  const cuts = new Map();
  /** @type {(wall: number, p: Point) => void} */
  const cut = (wall, p) => {
    cuts.set(wall, [...(cuts.get(wall) ?? []), p]);
  };
  const { groups, made } = groupEnds(walls, ends, { reach, eps, cut });
  /** @type {(q: End, p: Point) => void} */
  const put = (q, [x, y]) => {
    putEnd(nth(walls, q.wall).c, q.e, [x, y]);
    Object.assign(q, { x, y });
  };
  for (const g of groups) {
    const at = made.get(g) ?? (g.length > 1 ? meetingOf(walls, g, reach) : null);
    if (at) for (const q of g) put(q, at);
  }
  for (const g of groups) {
    if (g.length > 1 || made.has(g)) continue;
    const q = nth(g, 0);
    const { c } = nth(walls, q.wall);
    const other = endOf(c, q.e ? 0 : 2);
    for (const foot of runsNear(walls, q, reach)) {
      const x = crossing(c, nth(walls, foot.wall).c);
      const onRun = x && runsNear(walls, { ...q, x: x[0], y: x[1] }, eps).some((f) => f.wall === foot.wall) && Math.hypot(q.x - x[0], q.y - x[1]) <= reach;
      const p = /** @type {Point} */ (onRun ? x : [foot.x, foot.y]);
      if ((p[0] - other[0]) * (q.x - other[0]) + (p[1] - other[1]) * (q.y - other[1]) <= 0) continue;
      put(q, p);
      cut(foot.wall, p);
      break;
    }
  }
  cutAt(walls, cuts);
  dropDoubled(walls, eps);
}

/**
 * The ends that become one point each, nearest pairs first, and the point of each group that already had one.
 * @param {Wall[]} walls
 * @param {End[]} ends
 * @param {{reach: number, eps: number, cut: (wall: number, p: Point) => void}} how
 * @returns {{groups: End[][], made: Map<End[], Point>}}
 */
function groupEnds(walls, ends, { reach, eps, cut }) {
  /** @type {Map<End, End[]>} */
  const of = new Map();
  /** @type {Map<string, End[]>} */
  const shared = new Map();
  for (const q of ends) {
    const g = shared.get(keyOf(q.x, q.y)) ?? [];
    g.push(q);
    shared.set(keyOf(q.x, q.y), g);
    of.set(q, g);
  }
  /** @type {Map<End[], Point>} */
  const made = new Map();
  for (const g of shared.values()) {
    const q = nth(g, 0);
    const under = runsNear(walls, q, eps)[0];
    if (under) cut(under.wall, [q.x, q.y]);
    if (g.length > 1 || under) made.set(g, [q.x, q.y]);
  }
  // An open end clearly nearer a wall's run than a meeting goes onto the run instead.
  const runGap = new Map(ends.map((q) => [q, made.has(/** @type {End[]} */ (of.get(q))) ? 0 : (runsNear(walls, q, reach)[0]?.d ?? Infinity)]));
  /** @type {(q: End) => number} */
  const gapOf = (q) => runGap.get(q) ?? 0;
  const pairs = ends.flatMap((a, i) => ends.slice(i + 1).map((b) => ({ a, b, d: Math.hypot(a.x - b.x, a.y - b.y) })).filter(({ d }) => d > eps && d < reach)).sort((p, q) => p.d - q.d);
  for (const { a, b, d } of pairs) {
    const A = /** @type {End[]} */ (of.get(a));
    const B = /** @type {End[]} */ (of.get(b));
    if (A === B || (made.has(A) && made.has(B))) continue;
    const all = [...A, ...B];
    if (new Set(all.map((q) => q.wall)).size < all.length) continue;
    if (all.some((p) => all.some((q) => Math.hypot(p.x - q.x, p.y - q.y) >= reach))) continue;
    const placed = made.has(A) || made.has(B);
    if (placed && d > gapOf(made.has(A) ? b : a) + PREFER * pitchOf(reach)) continue;
    const at = made.get(A) ?? made.get(B);
    A.push(...B);
    for (const q of B) of.set(q, A);
    made.delete(B);
    if (at) made.set(A, at);
  }
  return { groups: [...new Set(of.values())], made };
}
/**
 * @param {number} reach the seal's reach in render units
 * @returns {number} the pitch it was taken from
 */
const pitchOf = (reach) => reach / SEAL_REACH;

/* ------------------------------------------------------------- construction */

/**
 * Every point the walls share.
 * @param {Wall[]} walls
 * @returns {Map<string, Joint>}
 */
function jointsOf(walls) {
  /** @type {Map<string, Joint>} */
  const out = new Map();
  walls.forEach(({ c }, i) => {
    for (const e of ENDS) {
      const [x, y] = endOf(c, e);
      const key = keyOf(x, y);
      const j = out.get(key) ?? { key, x, y, walls: [] };
      j.walls.push(i);
      out.set(key, j);
    }
  });
  return out;
}

/**
 * The chain that leaves a joint along one wall, up to the next joint `stop` holds at.
 * @param {Wall[]} walls
 * @param {Map<string, Joint>} joints
 * @param {Joint} from
 * @param {number} first
 * @param {(j: Joint) => boolean} stop
 * @returns {Chain}
 */
function walk(walls, joints, from, first, stop) {
  /** @type {Chain} */
  const out = { walls: [], pts: [[from.x, from.y]] };
  let at = from;
  let i = first;
  for (;;) {
    out.walls.push(i);
    const { c } = nth(walls, i);
    const next = keyOf(c[0], c[1]) === at.key ? keyOf(c[2], c[3]) : keyOf(c[0], c[1]);
    at = /** @type {Joint} */ (joints.get(next));
    out.pts.push([at.x, at.y]);
    if (at === from || stop(at)) return out;
    i = nth(at.walls, at.walls[0] === i ? 1 : 0);
  }
}

/**
 * Every chain once: those between joints first, then the rings no other wall touches.
 * @param {Wall[]} walls
 * @returns {Chain[]}
 */
function chainsOf(walls) {
  const joints = jointsOf(walls);
  const stop = /** @param {Joint} j */ (j) => j.walls.length !== 2;
  /** @type {Set<number>} */
  const seen = new Set();
  /** @type {Chain[]} */
  const out = [];
  const take = /** @param {Joint} j */ (j) => {
    for (const i of j.walls) {
      if (seen.has(i)) continue;
      const chain = walk(walls, joints, j, i, stop);
      chain.walls.forEach((w) => seen.add(w));
      out.push(chain);
    }
  };
  for (const j of joints.values()) if (stop(j)) take(j);
  for (const j of joints.values()) take(j);
  return out;
}

/**
 * @param {Point[]} pts
 * @returns {number}
 */
const run = (pts) => pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - nth(pts, i)[0], p[1] - nth(pts, i)[1]), 0);

/**
 * Reduce each knot to one point. A knot is short chains that close a loop between joints, as a thick
 * stretch read on both its faces leaves. The walls that leave it are carried to where their lines meet;
 * a ring nothing leaves, a pillar, stays.
 * @param {Wall[]} walls
 * @param {number} pitch
 * @param {(x: number, y: number) => boolean} isBuilt
 */
function untieKnots(walls, pitch, isBuilt) {
  const joints = jointsOf(walls);
  const many = /** @param {Point} p */ (p) => (joints.get(keyOf(...p))?.walls.length ?? 0) > 2 && isBuilt(...p);
  const short = chainsOf(walls).filter((c) => many(nth(c.pts, 0)) && many(lastOf(c.pts)) && run(c.pts) < KNOT * pitch && c.walls.every((i) => !nth(walls, i).door));
  /** @type {Map<string, {keys: Set<string>, chains: Chain[]}>} */
  const knots = new Map();
  for (const c of short) {
    const ends = [nth(c.pts, 0), lastOf(c.pts)].map((p) => keyOf(...p));
    const knot = { keys: new Set(ends), chains: [c] };
    for (const old of new Set(ends.map((k) => knots.get(k)))) {
      if (!old) continue;
      old.keys.forEach((k) => knot.keys.add(k));
      knot.chains.push(...old.chains);
    }
    knot.keys.forEach((k) => knots.set(k, knot));
  }
  /** @type {Set<number>} */
  const gone = new Set();
  for (const { keys, chains } of new Set(knots.values())) {
    if (chains.length < keys.size) continue;
    const inner = new Set(chains.flatMap((c) => c.walls));
    const leaving = [...keys].flatMap((k) => /** @type {Joint} */ (joints.get(k)).walls.filter((i) => !inner.has(i)).map((i) => ({ c: nth(walls, i).c, e: /** @type {0|2} */ (keyOf(...endOf(nth(walls, i).c, 0)) === k ? 0 : 2) })));
    if (!leaving.length) continue;
    const at = nearestToLines(leaving.map(({ c, e }) => ({ c, p: endOf(c, e) })), pitch);
    for (const { c, e } of leaving) putEnd(c, e, at);
    inner.forEach((i) => gone.add(i));
  }
  drop(walls, gone);
}

/**
 * The point nearest every line, or the centre of the points given with them when the lines are parallel or cross farther than `far` from it.
 * @param {{c: Seg, p: Point}[]} lines
 * @param {number} far
 * @returns {Point}
 */
function nearestToLines(lines, far) {
  let [a, b, d] = [0, 0, 0];
  let [p, q] = [0, 0];
  let [cx, cy] = [0, 0];
  for (const { c, p: at } of lines) {
    const l = length(c);
    const [nx, ny] = [(c[1] - c[3]) / l, (c[2] - c[0]) / l];
    const off = nx * c[0] + ny * c[1];
    a += nx * nx;
    b += nx * ny;
    d += ny * ny;
    p += nx * off;
    q += ny * off;
    cx += at[0] / lines.length;
    cy += at[1] / lines.length;
  }
  const det = a * d - b * b;
  if (Math.abs(det) <= PARALLEL * (a + d) ** 2) return [cx, cy];
  const [x, y] = [(d * p - b * q) / det, (a * q - b * p) / det];
  return Math.hypot(x - cx, y - cy) > far ? [cx, cy] : [x, y];
}

/** How far apart the two sides of a spike may stand, and the cosine of its widest tip. */
const SPIKE = 0.2;
const SPIKE_TIP = 0.9;

/**
 * Drop each spike: a wall that runs out and straight back, as lettering or a tick drawn against a wall
 * leaves. Its two sides become the one wall between their other ends.
 * @param {Wall[]} walls
 * @param {number} pitch
 */
function dropSpikes(walls, pitch) {
  for (let left = walls.length; left > 0; left--) {
    /** @type {Set<number>} */
    const gone = new Set();
    for (const { x, y, walls: ids } of jointsOf(walls).values()) {
      const [i, k] = [nth(ids, 0), nth(ids, 1)];
      if (ids.length !== 2 || i === k || gone.has(i) || gone.has(k)) continue;
      const [one, two] = [nth(walls, i), nth(walls, k)];
      if (rank(one) || rank(two)) continue;
      const far = /** @type {(w: Wall) => Point} */ ((w) => endOf(w.c, w.c[0] === x && w.c[1] === y ? 2 : 0));
      const [a, b] = [far(one), far(two)];
      const [la, lb] = [run([a, [x, y]]), run([b, [x, y]])];
      const cos = ((a[0] - x) * (b[0] - x) + (a[1] - y) * (b[1] - y)) / (la * lb);
      if (cos < SPIKE_TIP || Math.min(la, lb) * Math.sqrt(Math.max(0, 1 - cos * cos)) > SPIKE * pitch) continue;
      one.c = [...a, ...b];
      gone.add(k);
      if (keyOf(...a) === keyOf(...b)) gone.add(i);
    }
    if (!gone.size) return;
    drop(walls, gone);
  }
}

/**
 * Drop the hook at a constructed wall's free end, so its line is the wall's and not the hook's.
 * @param {Wall[]} walls
 * @param {number} pitch
 * @param {(x: number, y: number) => boolean} isBuilt
 */
function dropHooks(walls, pitch, isBuilt) {
  const joints = jointsOf(walls);
  /** @type {Set<number>} */
  const gone = new Set();
  for (const j of joints.values()) {
    const only = nth(j.walls, 0);
    if (j.walls.length !== 1 || !isBuilt(j.x, j.y) || nth(walls, only).door) continue;
    const { pts, walls: ids } = walk(walls, joints, j, only, (at) => at.walls.length !== 2);
    if (ids.length < 2 || run(pts.slice(0, 2)) >= HOOK * pitch) continue;
    const [[ax, ay], [bx, by], [cx, cy]] = [nth(pts, 0), nth(pts, 1), nth(pts, 2)];
    const cos = ((ax - bx) * (bx - cx) + (ay - by) * (by - cy)) / (run(pts.slice(0, 2)) * run([nth(pts, 1), nth(pts, 2)]));
    if (cos < Math.SQRT1_2) gone.add(only);
  }
  drop(walls, gone);
}

/**
 * @param {Point} p
 * @param {Point} a
 * @param {Point} b
 * @returns {number} how far a point stands off the line of two others
 */
const offLine = (p, a, b) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return l ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / l : Math.hypot(p[0] - a[0], p[1] - a[1]);
};

/**
 * The corners of a stretch: its ends, and each point farther than `eps` from the line its neighbours would run.
 * @param {Point[]} pts
 * @param {number} from
 * @param {number} to
 * @param {number} eps
 * @param {(k: number) => boolean} skip
 * @returns {number[]}
 */
function cornersOf(pts, from, to, eps, skip) {
  let worst = -1;
  let far = eps;
  for (let k = from + 1; k < to; k++) {
    const d = skip(k) ? 0 : offLine(nth(pts, k), nth(pts, from), nth(pts, to));
    if (d > far) {
      far = d;
      worst = k;
    }
  }
  if (worst < 0) return [from, to];
  return [...cornersOf(pts, from, worst, eps, skip).slice(0, -1), ...cornersOf(pts, worst, to, eps, skip)];
}

/**
 * The line that fits a stretch of points best, each piece weighing its length, as a segment.
 * @param {Point[]} pts
 * @returns {Seg}
 */
function fitLine(pts) {
  let [n, mx, my] = [0, 0, 0];
  const pieces = pts.slice(1).map((b, i) => ({ l: run([nth(pts, i), b]), a: nth(pts, i), b }));
  for (const { l, a, b } of pieces) {
    n += l;
    mx += (l * (a[0] + b[0])) / 2;
    my += (l * (a[1] + b[1])) / 2;
  }
  if (!n) return [...nth(pts, 0), ...lastOf(pts)];
  mx /= n;
  my /= n;
  let [xx, xy, yy] = [0, 0, 0];
  for (const { l, a, b } of pieces) {
    for (const [x, y] of [a, b]) {
      xx += (l * (x - mx) ** 2) / 2;
      yy += (l * (y - my) ** 2) / 2;
      xy += (l * (x - mx) * (y - my)) / 2;
    }
  }
  const turn = Math.atan2(2 * xy, xx - yy) / 2;
  return [mx, my, mx + (n * Math.cos(turn)), my + (n * Math.sin(turn))];
}

/**
 * @param {Point} p
 * @param {Seg} c
 * @returns {Point} the point of a line nearest another
 */
function footOn([x, y], c) {
  const t = ((x - c[0]) * (c[2] - c[0]) + (y - c[1]) * (c[3] - c[1])) / length(c) ** 2;
  return [c[0] + t * (c[2] - c[0]), c[1] + t * (c[3] - c[1])];
}

/**
 * One constructed stretch with only its corners left, each where the lines of the sides that meet there
 * cross. A point where the wall's kind changes, a door's or a window's end, is laid on its side's line and
 * is a corner itself only past `MOVE`. The stretch's own two ends stay, unless it closes on itself.
 * @param {Wall[]} walls
 * @param {Chain} chain
 * @param {number} pitch
 * @returns {Wall[]}
 */
function straighten(walls, { walls: ids, pts }, pitch) {
  const last = pts.length - 1;
  const [first, end] = [nth(pts, 0), nth(pts, last)];
  const closed = keyOf(...first) === keyOf(...end);
  const kind = /** @param {number} k */ (k) => nth(walls, nth(ids, k));
  const changes = pts.map((_, k) => k > 0 && k < last && (rank(kind(k - 1)) !== rank(kind(k)) || Boolean(kind(k).door)));
  const corners = settledCorners(pts, changes, closed, pitch);
  const sides = corners.slice(1).map((to, i) => fitLine(pts.slice(nth(corners, i), to + 1)));
  const wrap = closed ? sides.length : Infinity;
  /** @type {(n: number) => Point} */
  const corner = (n) => {
    const p = nth(pts, nth(corners, n));
    const [before, after] = [sides[n ? n - 1 : wrap - 1], sides[n < sides.length ? n : n - wrap]];
    const x = before && after ? crossing(before, after) : null;
    return x && Math.hypot(x[0] - p[0], x[1] - p[1]) <= CORNER * pitch ? x : p;
  };
  /** @type {{k: number, p: Point}[]} */
  const kept = corners.map((k, n) => ({ k, p: corner(n) }));
  squareCuts(kept, sides, pitch, closed);
  const laid = [...kept];
  changes.forEach((soft, k) => {
    if (!soft || corners.includes(k)) return;
    const next = laid.findIndex((c) => c.k > k);
    kept.push({ k, p: footOn(nth(pts, k), [...nth(laid, next - 1).p, ...nth(laid, next).p]) });
  });
  kept.sort((a, b) => a.k - b.k);
  return kept.slice(1).map(({ p }, i) => ({ ...kind(nth(kept, i).k), c: [...nth(kept, i).p, ...p] }));
}

/** The longest side that only cuts a corner off, and how far the corner may stand from it, in cells. */
const CUT_SIDE = 0.4;
const CUT_CORNER = 0.45;

/**
 * Give back each corner a short side cuts off, as a thick pen's inner edge does: the longer sides
 * before and after it run on to where they cross.
 * @param {{k: number, p: Point}[]} kept a stretch's corners in order, changed in place
 * @param {Seg[]} sides the line of the side after each corner
 * @param {number} pitch
 * @param {boolean} closed
 */
function squareCuts(kept, sides, pitch, closed) {
  const lengths = kept.slice(1).map(({ p }, n) => run([nth(kept, n).p, p]));
  for (let n = lengths.length - 2; n > 0; n--) {
    const [one, two] = [nth(kept, n), nth(kept, n + 1)];
    const least = nth(lengths, n);
    if (least > CUT_SIDE * pitch || Math.min(nth(lengths, n - 1), nth(lengths, n + 1)) < 2 * least) continue;
    const x = crossing(nth(sides, n - 1), nth(sides, n + 1));
    if (!x || Math.max(run([x, one.p]), run([x, two.p])) > CUT_CORNER * pitch) continue;
    one.p = x;
    kept.splice(n + 1, 1);
    lengths[n - 1] = 0;
  }
  if (closed) nth(kept, kept.length - 1).p = nth(kept, 0).p;
}

/**
 * The corners of a stretch, taken again while a point where its kind changes stands past `MOVE` off its side.
 * @param {Point[]} pts
 * @param {boolean[]} changes
 * @param {boolean} closed
 * @param {number} pitch
 * @returns {number[]}
 */
function settledCorners(pts, changes, closed, pitch) {
  const last = pts.length - 1;
  const gap = /** @param {number} k */ (k) => run([nth(pts, 0), nth(pts, k)]);
  const far = closed ? pts.reduce((m, _, k) => (gap(k) > gap(m) ? k : m), 0) : 0;
  const fixed = new Set([0, far, last]);
  for (;;) {
    const stops = [...fixed].sort((a, b) => a - b);
    const corners = [0, ...stops.slice(1).flatMap((to, i) => cornersOf(pts, nth(stops, i), to, STRAIGHT * pitch, (k) => nth(changes, k)).slice(1))];
    const off = changes.flatMap((soft, k) => {
      if (!soft || fixed.has(k) || corners.includes(k)) return [];
      const next = corners.findIndex((c) => c > k);
      return offLine(nth(pts, k), nth(pts, nth(corners, next - 1)), nth(pts, nth(corners, next))) > MOVE * pitch ? [k] : [];
    });
    if (!off.length) return corners;
    for (const k of off) fixed.add(k);
  }
}

/**
 * Straighten every constructed stretch; a chain that runs into a rough part is straightened up to it.
 * @param {Wall[]} walls
 * @param {number} pitch
 * @param {(x: number, y: number) => boolean} isBuilt
 */
function straightenAll(walls, pitch, isBuilt) {
  /** @type {Set<number>} */
  const gone = new Set();
  /** @type {Wall[]} */
  const drawn = [];
  for (const { walls: ids, pts } of chainsOf(walls)) {
    const on = pts.map((p) => isBuilt(...p));
    let a = 0;
    while (a < pts.length) {
      let b = a;
      while (on[a] && on[b + 1]) b++;
      if (b - a > 1) {
        drawn.push(...straighten(walls, { walls: ids.slice(a, b), pts: pts.slice(a, b + 1) }, pitch));
        ids.slice(a, b).forEach((i) => gone.add(i));
      }
      a = b + 1;
    }
  }
  drop(walls, gone);
  walls.push(...drawn);
}

/**
 * The first stretch of a chain past the knot at its joint, as a line; null where it is too short or bends.
 * @param {Point[]} pts
 * @param {number} pitch
 * @returns {{line: Seg, from: number}|null}
 */
function legLine(pts, pitch) {
  const cum = pts.map((_, k) => run(pts.slice(0, k + 1)));
  const reached = cum.findIndex((v) => v >= LEG.from * pitch);
  const from = reached === -1 ? pts.length - 1 : reached;
  /** @type {(t: number) => Point} */
  const at = (t) => {
    const k = Math.max(1, cum.findIndex((v) => v >= t));
    const [a, b] = [nth(pts, k - 1), nth(pts, k)];
    const f = (t - nth(cum, k - 1)) / (nth(cum, k) - nth(cum, k - 1));
    return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
  };
  const start = nth(cum, from) <= pitch ? nth(cum, from) : LEG.from * pitch;
  const end = Math.min(LEG.to * pitch, nth(cum, cum.length - 1));
  if (end - start < LEG.least * pitch) return null;
  const samples = Array.from({ length: LEG.samples }, (_, k) => at(start + ((end - start) * k) / (LEG.samples - 1)));
  if (samples.some((p) => offLine(p, nth(samples, 0), lastOf(samples)) > HOOK * pitch)) return null;
  return { line: fitLine(samples), from };
}

/**
 * Move each constructed joint to where the lines of the walls that leave it cross, and run each wall
 * straight there. A joint stays where a door begins at it, where its walls share one direction, or where
 * two of them run beside each other instead of along one line. Where the plan is square a wall near a
 * page axis is read as running along it.
 * @param {Wall[]} walls
 * @param {number} pitch
 * @param {(x: number, y: number) => boolean} isBuilt
 * @param {(x: number, y: number) => boolean} isSquare
 */
function squareJoints(walls, pitch, isBuilt, isSquare) {
  for (const { key } of [...jointsOf(walls).values()].filter((j) => j.walls.length > 2 && isBuilt(j.x, j.y))) {
    const joints = jointsOf(walls);
    const j = joints.get(key);
    if (!j || j.walls.length <= 2) continue;
    const legs = j.walls.map((i) => walk(walls, joints, j, i, (at) => at.walls.length !== 2));
    if (legs.some((g) => keyOf(...lastOf(g.pts)) === key)) continue;
    const read = legs.map((g) => legLine(g.pts, pitch));
    const lines = read.flatMap((r) => (r ? [{ c: isSquare(j.x, j.y) ? ontoAxis(r.line) : r.line, p: /** @type {Point} */ ([j.x, j.y]) }] : []));
    if (lines.length < 2) continue;
    const at = nearestToLines(lines, MOVE * pitch);
    if (keyOf(...at) === key || lines.some(({ c }) => offLine(at, [c[0], c[1]], [c[2], c[3]]) > HOOK * pitch)) continue;
    // A leg's points nearer the joint than its line starts go with the knot, up to where its kind changes.
    const cuts = legs.map((g, n) => {
      const wall = nth(walls, nth(g.walls, 0));
      const change = g.walls.findIndex((i) => rank(nth(walls, i)) !== rank(wall));
      const upTo = Math.min(read[n]?.from ?? 1, change > 0 ? change : Infinity);
      return { wall, taken: g.walls.slice(0, upTo), to: nth(g.pts, upTo) };
    });
    if (cuts.some(({ taken }) => taken.some((i) => nth(walls, i).door))) continue;
    /** @type {Wall[]} */
    const drawn = cuts.map(({ wall, to }) => ({ ...wall, c: [...at, ...to] }));
    drop(walls, new Set(cuts.flatMap(({ taken }) => taken)));
    walls.push(...drawn);
  }
}

/**
 * The page axis a wall runs along: 0 when its x is one value, 1 when its y is; null off both.
 * @param {Seg} c
 * @returns {0|1|null}
 */
function axisOf(c) {
  const deg = (Math.atan2(Math.abs(c[3] - c[1]), Math.abs(c[2] - c[0])) * HALF_TURN) / Math.PI;
  if (deg < AXIS) return 1;
  return deg > HALF_TURN / 2 - AXIS ? 0 : null;
}

/**
 * A line that runs near a page axis, laid on it through its first point, which `fitLine` puts at the middle.
 * @param {Seg} c
 * @returns {Seg}
 */
function ontoAxis(c) {
  const axis = axisOf(c);
  if (axis === null) return c;
  return axis ? [c[0], c[1], c[2], c[1]] : [c[0], c[1], c[0], c[3]];
}

/**
 * Walls along one axis that share points, as the points of each such line with their weights.
 * @param {Wall[]} walls
 * @param {0|1} axis
 * @param {(x: number, y: number) => boolean} isSquare
 * @returns {Map<string, {p: Point, w: number}>[]}
 */
function axisLines(walls, axis, isSquare) {
  /** @type {Map<string, Map<string, {p: Point, w: number}>>} */
  const of = new Map();
  for (const { c } of walls) {
    if (axisOf(c) !== axis || !isSquare(c[0], c[1]) || !isSquare(c[2], c[3])) continue;
    /** @type {Point[]} */
    const ends = [[c[0], c[1]], [c[2], c[3]]];
    /** @type {Map<string, {p: Point, w: number}>} */
    const line = new Map();
    for (const old of new Set(ends.map((p) => of.get(keyOf(...p))))) old?.forEach((v, k) => line.set(k, v));
    for (const p of ends) line.set(keyOf(...p), { p, w: (line.get(keyOf(...p))?.w ?? 0) + length(c) / 2 });
    for (const k of line.keys()) of.set(k, line);
  }
  return [...new Set(of.values())];
}

/**
 * Lay each constructed line that runs near a page axis on it, once; whether anything moved. A line drawn curving, or whose end would move past `MOVE`, stays.
 * @param {Wall[]} walls
 * @param {number} pitch
 * @param {(x: number, y: number) => boolean} isSquare
 * @returns {boolean}
 */
function layOnAxes(walls, pitch, isSquare) {
  /** @type {Map<string, Point>} */
  const to = new Map();
  for (const axis of /** @type {(0|1)[]} */ ([0, 1])) {
    for (const line of axisLines(walls, axis, isSquare)) {
      const all = [...line.values()];
      const total = all.reduce((n, { w }) => n + w, 0);
      const other = axis ? 0 : 1;
      const middle = /** @param {0|1} i */ (i) => all.reduce((n, { p, w }) => n + w * p[i], 0) / total;
      const [mean, along] = [middle(axis), middle(other)];
      const spread = all.reduce((n, { p, w }) => n + w * (p[other] - along) ** 2, 0);
      const slope = spread ? all.reduce((n, { p, w }) => n + w * (p[axis] - mean) * (p[other] - along), 0) / spread : 0;
      const bends = all.some(({ p }) => Math.abs(p[axis] - mean - slope * (p[other] - along)) > STRAIGHT * pitch);
      if (bends || all.some(({ p }) => Math.abs(p[axis] - mean) > MOVE * pitch) || all.every(({ p }) => p[axis] === mean)) continue;
      line.forEach(({ p }, key) => {
        const at = to.get(key) ?? /** @type {Point} */ ([...p]);
        at[axis] = mean;
        to.set(key, at);
      });
    }
  }
  moveEnds(walls, to);
  return to.size > 0;
}

/**
 * Move every wall end that stands on a named point, so what met there still meets.
 * @param {Wall[]} walls
 * @param {Map<string, Point>} to
 */
function moveEnds(walls, to) {
  for (const { c } of walls) {
    for (const e of ENDS) {
      const at = to.get(keyOf(...endOf(c, e)));
      if (at) putEnd(c, e, at);
    }
  }
  dropDoubled(walls, 0);
}

/**
 * Lay the ends of walls along an axis on the grid line within `GRID_SNAP`.
 * @param {Wall[]} walls
 * @param {{ox: number, oy: number, ppx: number, ppy: number}} L
 * @param {(x: number, y: number) => boolean} isGrid
 */
function layOnGrid(walls, L, isGrid) {
  /** @type {Map<string, Point>} */
  const to = new Map();
  for (const { c } of walls) {
    const axis = axisOf(c);
    if (axis === null) continue;
    const [origin, step] = axis ? [L.oy, L.ppy] : [L.ox, L.ppx];
    for (const e of ENDS) {
      const p = endOf(c, e);
      const line = origin + Math.round((p[axis] - origin) / step) * step;
      if (!isGrid(...p) || Math.abs(line - p[axis]) > GRID_SNAP * step) continue;
      const key = keyOf(...p);
      const at = to.get(key) ?? p;
      at[axis] = line;
      to.set(key, at);
    }
  }
  moveEnds(walls, to);
}

/**
 * Seal a traced plan and draw its construction straight. Where `builtAt` says `straight` a wall runs as
 * drawn, tilted rooms included; `square` lays it on the page's axes too, and `grid` on the drawn grid.
 * `rough` is left as traced.
 * @param {Wall[]} walls
 * @param {{pitch: number, ox: number, oy: number, ppx: number, ppy: number}} L the lattice in render units
 * @param {BuiltAt} builtAt
 */
export function tidyWalls(walls, L, builtAt) {
  const { pitch } = L;
  /** @type {(least: Built) => (x: number, y: number) => boolean} */
  const atLeast = (least) => (x, y) => BUILT.indexOf(builtAt(x, y)) >= BUILT.indexOf(least);
  const isBuilt = atLeast("straight");
  const isSquare = atLeast("square");
  reachJambs(walls, pitch);
  sealWalls(walls, pitch);
  dropSpikes(walls, pitch);
  untieKnots(walls, pitch, isBuilt);
  squareJoints(walls, pitch, isBuilt, isSquare);
  dropHooks(walls, pitch, isBuilt);
  straightenAll(walls, pitch, isBuilt);
  squareJoints(walls, pitch, isBuilt, isSquare);
  for (let pass = 0; pass < AXIS_PASSES; pass++) if (!layOnAxes(walls, pitch, isSquare)) break;
  layOnGrid(walls, L, atLeast("grid"));
  dropSpikes(walls, pitch);
  dropDoubled(walls, 0);
}
