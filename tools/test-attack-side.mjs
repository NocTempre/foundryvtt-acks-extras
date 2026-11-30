/**
 * Which side of a combatant an attacker stands on (scripts/lib/facing.mjs): the
 * snapped facing, the eight rings of one-cell attackers, larger bodies, attackers
 * out of reach, gridless bearings, and every case that answers null.
 *
 * Every position is invented. A relative cell is written "dx,dy" from the
 * target's top-left corner, north being negative y.
 *
 * The second half is the adapter's pure pieces (scripts/lib/attack-side.mjs):
 * tokens to bodies, the grid kinds, the verdict with its stand-down and the
 * words of the line. The hook and the DOM writes are walked live.
 */
import assert from "node:assert/strict";
import {
  attackSide,
  facingStep,
  facingVector,
  isAdjacent,
  FACING_KEYS,
} from "../scripts/lib/facing.mjs";
import { bodyOf, gridKindOf, lineFor, preselects, readSide, standsDown } from "../scripts/lib/attack-side.mjs";

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok   " + name); };

const SQ = "square";
const OX = 10;
const OY = 10;
const body = (x, y, w = 1, h = 1) => ({ x, y, w, h });
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const cells = (xs, ys) => xs.flatMap((x) => ys.map((y) => `${x},${y}`)).sort();

/**
 * Every one-cell attacker square in the ring one cell wide around `target`,
 * sorted into the side it reads, as relative "dx,dy" strings.
 */
function ring(target, rotation, grid = SQ) {
  const out = { front: [], flank: [], rear: [] };
  for (const dx of range(-1, target.w)) {
    for (const dy of range(-1, target.h)) {
      const inside = dx >= 0 && dx < target.w && dy >= 0 && dy < target.h;
      if (inside) continue;
      const side = attackSide({
        attacker: body(target.x + dx, target.y + dy),
        target,
        rotation,
        grid,
      });
      out[side].push(`${dx},${dy}`);
    }
  }
  for (const k of Object.keys(out)) out[k].sort();
  return out;
}

const sorted = (list) => [...list].sort();
const sides = (front, flank, rear) => ({ front: sorted(front), flank: sorted(flank), rear: sorted(rear) });

ok("a rotation snaps to the nearest eighth of a turn, zero facing south", () => {
  const named = (r) => FACING_KEYS[facingStep(r)];
  assert.equal(named(0), "south");
  assert.equal(named(45), "southwest");
  assert.equal(named(90), "west");
  assert.equal(named(135), "northwest");
  assert.equal(named(180), "north");
  assert.equal(named(225), "northeast");
  assert.equal(named(270), "east");
  assert.equal(named(315), "southeast");
});

ok("an off-angle rotation snaps, a half step rounding up, and a turn wraps", () => {
  assert.equal(FACING_KEYS[facingStep(170)], "north");
  assert.equal(FACING_KEYS[facingStep(202.5)], "northeast");
  assert.equal(FACING_KEYS[facingStep(22.5)], "southwest");
  assert.equal(FACING_KEYS[facingStep(-90)], "east");
  assert.equal(FACING_KEYS[facingStep(720)], "south");
  assert.equal(FACING_KEYS[facingStep(360)], "south");
  assert.equal(facingStep(-22.5), 0);
  assert.equal(Object.is(facingStep(-10), 0), true, "no negative zero");
  assert.deepEqual([0, 45, 90, 135, 180, 225, 270, 315].map(facingStep), [0, 1, 2, 3, 4, 5, 6, 7]);
});

ok("a rotation that is not a number is no facing", () => {
  for (const r of [null, undefined, NaN, "", Infinity, "90", {}]) {
    assert.equal(facingStep(r), null, String(r));
    assert.equal(attackSide({ attacker: body(11, 10), target: body(10, 10), rotation: r, grid: SQ }), null);
  }
});

ok("the forward vector is (-sin, cos) of the step and a step outside 0..7 has none", () => {
  for (let k = 0; k < 8; k++) {
    const v = facingVector(k);
    const a = (k * Math.PI) / 4;
    assert.ok(Math.abs(v.x - -Math.sin(a)) < 1e-12 && Math.abs(v.y - Math.cos(a)) < 1e-12, `step ${k}`);
    assert.ok(Math.abs(Math.hypot(v.x, v.y) - 1) < 1e-12, `step ${k} is a unit`);
  }
  for (const k of [8, -1, 1.5, null, undefined, NaN, "2"]) assert.equal(facingVector(k), null, String(k));
  const v = facingVector(0);
  v.x = 99;
  assert.equal(facingVector(0).x, 0, "a caller's edit does not reach the table");
});

// formation-model.mjs states HEADINGS as the cardinals' forward vectors; it is a pure export,
// so the suite reads it where the module's imports resolve and restates it where they do not.
const HEADINGS = await import("../scripts/formation/formation-model.mjs")
  .then((m) => m.HEADINGS)
  .catch(() => ({
    south: { forward: { x: 0, y: 1 } },
    west: { forward: { x: -1, y: 0 } },
    north: { forward: { x: 0, y: -1 } },
    east: { forward: { x: 1, y: 0 } },
  }));

ok("the four cardinals face where formation's HEADINGS march", () => {
  const steps = { south: 0, west: 2, north: 4, east: 6 };
  for (const [name, step] of Object.entries(steps)) {
    assert.deepEqual(facingVector(step), { x: HEADINGS[name].forward.x, y: HEADINGS[name].forward.y }, name);
    assert.equal(FACING_KEYS[step], name);
  }
});

const target = body(OX, OY);
const RINGS = {
  // facing -> [front, flank, rear], each cell relative to the target
  0: [["-1,1", "0,1", "1,1"], ["-1,0", "1,0"], ["-1,-1", "0,-1", "1,-1"]], // south
  45: [["-1,1", "0,1", "-1,0"], ["-1,-1", "1,1"], ["0,-1", "1,-1", "1,0"]], // southwest
  90: [["-1,-1", "-1,0", "-1,1"], ["0,-1", "0,1"], ["1,-1", "1,0", "1,1"]], // west
  135: [["-1,-1", "0,-1", "-1,0"], ["1,-1", "-1,1"], ["1,0", "0,1", "1,1"]], // northwest
  180: [["-1,-1", "0,-1", "1,-1"], ["-1,0", "1,0"], ["-1,1", "0,1", "1,1"]], // north
  225: [["1,-1", "0,-1", "1,0"], ["-1,-1", "1,1"], ["-1,0", "-1,1", "0,1"]], // northeast
  270: [["1,-1", "1,0", "1,1"], ["0,-1", "0,1"], ["-1,-1", "-1,0", "-1,1"]], // east
  315: [["1,1", "0,1", "1,0"], ["1,-1", "-1,1"], ["-1,-1", "-1,0", "0,-1"]], // southeast
};

ok("the one-cell ring is three front, two flank, three rear at every facing", () => {
  for (const [rotation, [front, flank, rear]] of Object.entries(RINGS)) {
    const got = ring(target, Number(rotation));
    assert.deepEqual(got, sides(front, flank, rear), `rotation ${rotation}`);
    assert.deepEqual([got.front.length, got.flank.length, got.rear.length], [3, 2, 3]);
  }
});

ok("an off-angle rotation reads the ring of the facing it snaps to", () => {
  assert.deepEqual(ring(target, 170), ring(target, 180));
  assert.deepEqual(ring(target, 202.5), ring(target, 225));
  assert.deepEqual(ring(target, -90), ring(target, 270));
  assert.deepEqual(ring(target, 720), ring(target, 0));
});

ok("a 2x2 target facing north has four front, two and two flank, four rear", () => {
  const got = ring(body(OX, OY, 2, 2), 180);
  assert.deepEqual(got, sides(
    cells(range(-1, 2), [-1]),
    [...cells([-1], [0, 1]), ...cells([2], [0, 1])],
    cells(range(-1, 2), [2]),
  ));
  assert.deepEqual([got.front.length, got.flank.length, got.rear.length], [4, 4, 4]);
});

ok("a 3x3 target facing north: all three cells at each side are flank", () => {
  const got = ring(body(OX, OY, 3, 3), 180);
  assert.deepEqual(got, sides(
    cells(range(-1, 3), [-1]),
    [...cells([-1], range(0, 2)), ...cells([3], range(0, 2))],
    cells(range(-1, 3), [3]),
  ));
});

ok("a 2x1 target is wide to the north and deep to the east", () => {
  const wide = body(OX, OY, 2, 1);
  assert.deepEqual(ring(wide, 180), sides(
    cells(range(-1, 2), [-1]),
    ["-1,0", "2,0"],
    cells(range(-1, 2), [1]),
  ));
  assert.deepEqual(ring(wide, 270), sides(
    cells([2], range(-1, 1)),
    [...cells([0, 1], [-1]), ...cells([0, 1], [1])],
    cells([-1], range(-1, 1)),
  ));
});

ok("a 2x2 target facing a diagonal widens front and rear to five, flank stays two", () => {
  assert.deepEqual(ring(body(OX, OY, 2, 2), 225), sides(
    ["2,-1", "2,0", "2,1", "0,-1", "1,-1"],
    ["-1,-1", "2,2"],
    ["-1,0", "-1,1", "-1,2", "0,2", "1,2"],
  ));
});

ok("a 2x2 attacker across a flank square and a front diagonal reads flank", () => {
  // Facing north: (1,0) is the east flank square, (1,-1) the front diagonal.
  const across = body(OX + 1, OY - 1, 2, 2);
  assert.equal(attackSide({ attacker: across, target, rotation: 180, grid: SQ }), "flank");
  assert.equal(attackSide({ attacker: body(OX + 1, OY - 1), target, rotation: 180, grid: SQ }), "front");
  assert.equal(attackSide({ attacker: body(OX + 1, OY), target, rotation: 180, grid: SQ }), "flank");
});

ok("a large attacker reads from the cell of it nearest the target", () => {
  // Its nearest cell is the one directly north.
  assert.equal(attackSide({ attacker: body(OX - 1, OY - 2, 3, 2), target, rotation: 180, grid: SQ }), "front");
  assert.equal(attackSide({ attacker: body(OX - 1, OY + 1, 3, 2), target, rotation: 180, grid: SQ }), "rear");
});

ok("an attacker out of reach is read by the same arc", () => {
  const side = (dx, dy) => attackSide({ attacker: body(OX + dx, OY + dy), target, rotation: 180, grid: SQ });
  assert.equal(side(2, -1), "front", "2 east 1 north");
  assert.equal(side(3, -1), "flank", "3 east 1 north");
  assert.equal(side(0, 6), "rear", "6 directly behind");
  assert.equal(side(0, -2), "front", "2 directly ahead");
  assert.equal(side(-2, -1), "front", "2 west 1 north");
  assert.equal(side(-3, -1), "flank", "3 west 1 north");
  assert.equal(side(5, 0), "flank", "level and far");
  assert.equal(side(2, 1), "rear", "2 east 1 south");
  assert.equal(side(3, 1), "flank", "3 east 1 south");
});

ok("a diagonal facing reads an attacker out of reach by the same arc", () => {
  // Facing south-west: the forward vector is (-1, 1) over root two.
  const side = (dx, dy) => attackSide({ attacker: body(OX + dx, OY + dy), target, rotation: 45, grid: SQ });
  assert.equal(side(-3, 3), "front", "straight ahead");
  assert.equal(side(-5, 1), "front", "inside 67.5 degrees");
  assert.equal(side(5, 3), "flank", "outside 67.5 degrees of both ends");
  assert.equal(side(-1, -5), "rear", "inside 67.5 degrees of behind");
  assert.equal(side(3, -3), "rear", "straight behind");
  assert.equal(side(3, 3), "flank", "square on the side");
});

ok("a gridless bearing of 67.4 degrees is front and 67.6 is flank", () => {
  const at = (deg, r = 10) => {
    const a = (deg * Math.PI) / 180;
    return body(OX + r * Math.sin(a), OY - r * Math.cos(a));
  };
  const side = (attacker, rotation = 180) => attackSide({ attacker, target, rotation, grid: "gridless" });
  assert.equal(side(at(67.4)), "front");
  assert.equal(side(at(67.6)), "flank");
  assert.equal(side(at(-67.4)), "front");
  assert.equal(side(at(-67.6)), "flank");
  assert.equal(side(at(112.4)), "flank");
  assert.equal(side(at(112.6)), "rear");
  assert.equal(side(at(0)), "front");
  assert.equal(side(at(180)), "rear");
});

ok("a gridless attacker on the front's edge reads front, on the rear's edge flank", () => {
  const slope = 1 + Math.SQRT2;
  const ahead = body(OX + slope * 3, OY - 3);
  const behind = body(OX + slope * 3, OY + 3);
  assert.equal(attackSide({ attacker: ahead, target, rotation: 180, grid: "gridless" }), "front");
  assert.equal(attackSide({ attacker: behind, target, rotation: 180, grid: "gridless" }), "flank");
});

ok("gridless bodies off the grid still read from the nearest centres", () => {
  const free = body(OX + 0.25, OY + 0.75);
  assert.equal(attackSide({ attacker: body(OX + 0.25, OY - 2.5), target: free, rotation: 180, grid: "gridless" }), "front");
  assert.equal(attackSide({ attacker: body(OX - 3, OY + 0.75), target: free, rotation: 180, grid: "gridless" }), "flank");
});

ok("a body narrower than a cell counts as its centre", () => {
  const small = body(OX + 0.1, OY + 0.1, 0.5, 0.5);
  assert.equal(attackSide({ attacker: body(OX + 1, OY - 1), target: small, rotation: 180, grid: "gridless" }), "front");
  const centred = body(OX + 0.25, OY + 0.25, 0.5, 0.5);
  assert.equal(attackSide({ attacker: centred, target, rotation: 180, grid: "gridless" }), null, "its centre is the target's");
});

ok("overlap, a hex grid, no size and no readable body are all null", () => {
  const side = (over = {}) => attackSide({ attacker: body(OX + 1, OY - 1), target, rotation: 180, grid: SQ, ...over });
  assert.equal(side(), "front");
  assert.equal(side({ attacker: body(OX, OY) }), null, "same cell");
  assert.equal(side({ attacker: body(OX, OY, 2, 2) }), null, "straddling the target");
  assert.equal(side({ grid: "hex" }), null);
  assert.equal(side({ grid: undefined }), null);
  assert.equal(side({ grid: "other" }), null);
  assert.equal(side({ attacker: body(OX + 1, OY - 1, 0, 1) }), null, "no width");
  assert.equal(side({ attacker: body(OX + 1, OY - 1, 1, 0) }), null, "no depth");
  assert.equal(side({ target: body(OX, OY, 0, 0) }), null, "no target body");
  assert.equal(side({ attacker: body(NaN, OY) }), null);
  assert.equal(side({ attacker: undefined }), null);
  assert.equal(side({ target: null }), null);
  assert.equal(attackSide(), null);
  assert.equal(attackSide({}), null);
});

ok("adjacent is within a cell and a half, diagonals included", () => {
  const next = (dx, dy, extra) => isAdjacent({ attacker: body(OX + dx, OY + dy, ...(extra ?? [])), target });
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    assert.equal(next(dx, dy), true, `${dx},${dy}`);
  }
  assert.equal(next(2, 1), false, "a knight's move");
  assert.equal(next(1, 2), false);
  assert.equal(next(2, 0), false);
  assert.equal(next(3, 3), false);
});

ok("adjacent reads a larger body from its nearest cell", () => {
  assert.equal(isAdjacent({ attacker: body(OX + 1, OY, 2, 2), target }), true);
  assert.equal(isAdjacent({ attacker: body(OX + 2, OY, 2, 2), target }), false);
  assert.equal(isAdjacent({ attacker: body(OX - 1, OY - 3, 1, 1), target: body(OX, OY, 2, 2) }), false);
  assert.equal(isAdjacent({ attacker: body(OX - 1, OY - 1, 1, 1), target: body(OX, OY, 2, 2) }), true);
  assert.equal(isAdjacent({ attacker: body(OX + 2, OY + 2, 1, 1), target: body(OX, OY, 2, 2) }), true);
});

ok("adjacent on a gridless scene is a gap under a cell and a half", () => {
  assert.equal(isAdjacent({ attacker: body(OX + 1.4, OY), target }), true);
  assert.equal(isAdjacent({ attacker: body(OX + 1.6, OY), target }), false);
  assert.equal(isAdjacent({ attacker: body(OX + 1.4, OY - 1.4), target }), true);
  assert.equal(isAdjacent({ attacker: body(OX + 1.6, OY - 1.4), target }), false);
});

ok("adjacent is false for bodies it cannot read or that overlap", () => {
  assert.equal(isAdjacent({ attacker: body(OX, OY), target }), false);
  assert.equal(isAdjacent({ attacker: body(OX + 1, OY, 0, 1), target }), false);
  assert.equal(isAdjacent({ attacker: undefined, target }), false);
  assert.equal(isAdjacent(), false);
});

/* -------------------------------------------- */
/*  The adapter (scripts/lib/attack-side.mjs)    */
/* -------------------------------------------- */

const SCENE = { grid: { type: 1, size: 100 } };
const token = (cx, cy, extra = {}) => ({ id: `t${cx},${cy}`, parent: SCENE, x: cx * 100, y: cy * 100, width: 1, height: 1, rotation: 0, ...extra });
const actorWith = (...statuses) => ({ statuses: new Set(statuses), appliedEffects: [] });

ok("gridKindOf names the three grids by core's type", () => {
  assert.equal(gridKindOf(0), "gridless");
  assert.equal(gridKindOf(1), "square");
  for (const hex of [2, 3, 4, 5]) assert.equal(gridKindOf(hex), "hex");
  assert.equal(gridKindOf(undefined), null);
  assert.equal(gridKindOf("1"), null);
});

ok("bodyOf divides the pixel corner by the cell size and keeps the token's extent", () => {
  assert.deepEqual(bodyOf({ x: 300, y: 450, width: 2, height: 1 }, { size: 100 }), { x: 3, y: 4.5, w: 2, h: 1 });
  assert.deepEqual(bodyOf({ x: 300, y: 400, width: 1, height: 1 }, { size: 100, sizeX: 150, sizeY: 50 }), { x: 2, y: 8, w: 1, h: 1 });
  assert.equal(bodyOf({ x: 300, y: 400, width: 1, height: 1 }, {}), null);
  assert.equal(bodyOf({ x: 300, y: 400, width: 1, height: 1 }, { size: 0 }), null);
  assert.equal(bodyOf({ x: undefined, y: 400, width: 1, height: 1 }, { size: 100 }), null);
});

ok("readSide reads the attacker's side from the two tokens on a square scene", () => {
  const target = token(5, 5);
  const south = readSide({ attacker: token(5, 6), target });
  assert.deepEqual(south, { kind: "square", side: "front", rotation: 0, facing: "south" });
  assert.equal(readSide({ attacker: token(5, 4), target }).side, "rear");
  assert.equal(readSide({ attacker: token(4, 5), target }).side, "flank");
  const north = { ...target, rotation: 180 };
  assert.equal(readSide({ attacker: token(5, 4), target: north }).side, "front");
  assert.equal(readSide({ attacker: token(5, 6), target: north }).side, "rear");
  assert.equal(readSide({ attacker: token(5, 6), target: north }).facing, "north");
});

ok("readSide takes a target's width and height from the token", () => {
  const wide = token(5, 5, { width: 2, height: 2 });
  assert.equal(readSide({ attacker: token(5, 7), target: wide }).side, "front");
  assert.equal(readSide({ attacker: token(6, 3), target: wide }).side, "rear");
  assert.equal(readSide({ attacker: token(7, 6), target: wide }).side, "flank");
});

ok("readSide on a gridless scene reads the bearing", () => {
  const free = { grid: { type: 0, size: 100 } };
  const target = token(5, 5, { parent: free });
  assert.equal(readSide({ attacker: token(5, 6.1, { parent: free }), target }).kind, "gridless");
  assert.equal(readSide({ attacker: token(5, 6.1, { parent: free }), target }).side, "front");
  assert.equal(readSide({ attacker: token(3.6, 5, { parent: free }), target }).side, "flank");
});

ok("readSide on a hex scene is told, not read", () => {
  const hex = { grid: { type: 2, size: 100 } };
  const read = readSide({ attacker: token(5, 6, { parent: hex }), target: token(5, 5, { parent: hex }) });
  assert.deepEqual(read, { kind: "hex", side: null, rotation: null, facing: null });
});

ok("readSide answers null where nothing can be said", () => {
  const target = token(5, 5);
  assert.equal(readSide(), null);
  assert.equal(readSide({ attacker: null, target }), null);
  assert.equal(readSide({ attacker: token(5, 6), target: null }), null);
  assert.equal(readSide({ attacker: target, target }), null, "one token");
  assert.equal(readSide({ attacker: { ...token(5, 6), id: target.id }, target }), null, "one id");
  assert.equal(readSide({ attacker: token(5, 6, { parent: { grid: { type: 1, size: 100 } } }), target }), null, "two scenes");
  assert.equal(readSide({ attacker: token(5, 5, { id: "other" }), target }), null, "overlapping bodies");
  assert.equal(readSide({ attacker: token(5, 6), target: { ...target, rotation: undefined } }), null, "no rotation");
  assert.equal(readSide({ attacker: token(5, 6, { parent: { grid: {} } }), target: { ...target, parent: { grid: {} } } }), null, "no grid");
});

ok("preselects: a held flank or rear in melee, unless the target stands down or the pick is off", () => {
  const held = { by: "engaged" };
  assert.equal(preselects({ read: { side: "flank" }, kind: "melee", hold: held }), true);
  assert.equal(preselects({ read: { side: "rear" }, kind: "melee", hold: held }), true);
  assert.equal(preselects({ read: { side: "rear" }, hold: held }), true, "no kind reads as melee");
  assert.equal(preselects({ read: { side: "rear" }, kind: "melee", hold: null }), false, "nothing holds the facing");
  assert.equal(preselects({ read: { side: "rear" }, kind: "missile", hold: held }), false);
  assert.equal(preselects({ read: { side: "rear" }, kind: "thrown", hold: held }), false);
  assert.equal(preselects({ read: { side: "front" }, kind: "melee", hold: held }), false);
  assert.equal(preselects({ read: { side: null }, kind: "melee", hold: held }), false);
  assert.equal(preselects({ read: { side: "rear" }, kind: "melee", hold: held, down: true }), false);
  assert.equal(preselects({ read: { side: "rear" }, kind: "melee", hold: held, pick: false }), false);
  assert.equal(preselects({ read: null, kind: "melee", hold: held }), false);
  assert.equal(preselects(), false);
});

const PRICED = { vulnerable: { against: 9 } };

ok("standsDown keys on the vulnerable term the registry prices", () => {
  const prone = actorWith("prone");
  assert.equal(standsDown({ attackerActor: actorWith(), targetActor: prone, kind: "melee", values: PRICED }), true);
  assert.equal(standsDown({ attackerActor: actorWith(), targetActor: prone, kind: "missile", values: PRICED }), true);
  assert.equal(standsDown({ attackerActor: actorWith(), targetActor: actorWith("vulnerable"), kind: "melee", values: PRICED }), true);
  assert.equal(standsDown({ attackerActor: actorWith(), targetActor: actorWith(), kind: "melee", values: PRICED }), false);
  assert.equal(standsDown({ attackerActor: actorWith(), targetActor: actorWith("blessed"), kind: "melee", values: PRICED }), false);
});

ok("standsDown keeps the preselection while the vulnerable figure is not imported", () => {
  assert.equal(standsDown({ attackerActor: actorWith(), targetActor: actorWith("prone"), kind: "melee", values: {} }), false);
});

ok("standsDown reads an unknown kind as melee and survives a missing actor", () => {
  assert.equal(standsDown({ attackerActor: actorWith(), targetActor: actorWith("prone"), kind: "magic", values: PRICED }), true);
  assert.equal(standsDown({ attackerActor: null, targetActor: null, values: PRICED }), false);
  assert.equal(standsDown(), false);
});

const loc = (key, data) => (data ? `${key} ${JSON.stringify(data)}` : key);

ok("lineFor words how the side is achieved, the stand-down and the hex line, naming only through nameOf", () => {
  const rear = { kind: "square", side: "rear", rotation: 180, facing: "north" };
  const tip = 'tip.read {"side":"side.rear","facing":"facing.north","rotation":180} tip.setting';
  const engaged = { by: "engaged", tokens: [{ n: "A" }] };
  const by = (hold, nameOf = (t) => t.n) => lineFor(rear, false, loc, { kind: "melee", hold, nameOf }).line;
  assert.deepEqual(lineFor(rear, false, loc, { kind: "melee", hold: engaged, nameOf: (t) => t.n }), {
    line: 'line.held {"side":"side.rear","facing":"facing.north","how":"line.by.engaged {\\"names\\":\\"A\\"}"}',
    tip,
  });
  assert.ok(by({ by: "engaged", tokens: [{ n: "A" }, { n: "B" }] }).includes("names.two"));
  assert.ok(by({ by: "engaged", tokens: [{ n: "A" }, { n: "B" }, { n: "C" }, { n: "D" }] }).includes("names.more"));
  assert.ok(by(engaged, () => null).includes("names.other"), "a name the viewer may not see reads as another combatant");
  assert.ok(by({ by: "attackerHidden" }).includes("line.by.attackerHidden"));
  assert.deepEqual(lineFor(rear, false, loc, { kind: "melee" }), { line: 'line.open {"where":"where.rear"}', tip });
  assert.equal(lineFor(rear, false, loc, { kind: "missile", hold: engaged }).line, 'line.ranged {"where":"where.rear"}');
  const down = lineFor(rear, true, loc, { kind: "melee", hold: engaged, nameOf: (t) => t.n });
  assert.ok(down.line.endsWith("line.downSuffix"));
  assert.ok(down.tip.endsWith(" tip.stoodDown"));
  assert.equal(lineFor({ ...rear, side: "front" }, true, loc, { kind: "melee" }).line, 'line.front {"facing":"facing.north"}', "a front has nothing to stand down from");
  assert.deepEqual(lineFor({ kind: "hex", side: null }, false, loc), { line: "line.hex", tip: "tip.hex" });
  assert.equal(lineFor(null, false, loc), null);
});

ok("lineFor rounds a gridless rotation to a tenth of a degree", () => {
  const read = { kind: "gridless", side: "flank", rotation: 67.43, facing: "west" };
  assert.ok(lineFor(read, false, loc, { kind: "melee" }).tip.includes('"rotation":67.4'));
});

console.log(`\n${passed} passed`);
