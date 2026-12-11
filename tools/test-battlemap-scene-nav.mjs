/**
 * The navigation card's system icon, the cases a seat does not reach: what a
 * face is for each declared system, for none and for a word outside the
 * vocabulary, that the writer refuses a write the scene already says, writes a
 * word outside the vocabulary as null and reports a failed write instead of
 * throwing, that a player's seat is refused by the declaring function, and the
 * branches of the setup session's follow of the viewed scene that leave it
 * where it is (another scene, a change outside the record, a value already
 * held, a part the change does not carry) beside the parity, gridless and joint
 * moves. The icon on each card and none on a level row, the picker and its
 * writes, the right click, the player's bare card, and the setup window
 * following a declared system, units and grid type are walked on two seats by
 * `tools/e2e/battlemap/battlemap.spec.mjs`. Every scene and flag is invented;
 * nothing here is a printed value.
 */
import assert from "node:assert/strict";

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok   " + name); };
const okAsync = async (name, fn) => { await fn(); passed++; console.log("ok   " + name); };

globalThis.foundry = {
  utils: {
    hasProperty: (obj, path) => path.split(".").every((k) => (obj && typeof obj === "object" && k in obj ? ((obj = obj[k]), true) : false)),
  },
};
globalThis.game = {
  user: { isGM: true },
  scenes: new Map(),
  i18n: { localize: (key) => key, format: (key) => key, has: () => false },
};

const { MODULE_ID } = await import("../scripts/lib/constants.mjs");
const { SYSTEM_GLYPHS, sceneSystemFace, declareSceneSystem, sessionFollowsScene } = await import("../scripts/battlemap/scene-nav.mjs");
const { writeSceneSystem, sceneSetup } = await import("../scripts/battlemap/scene-setup.mjs");
const { GRID_TYPE, HEX_TYPES } = await import("../scripts/battlemap/constants.mjs");

/** A scene whose flag accessors read and write its raw flags and record each write. */
function makeScene(id, battlemap = null) {
  const scene = {
    id,
    flags: battlemap ? { [MODULE_ID]: { battlemap } } : {},
    writes: [],
    getFlag(scope, key) { return this.flags?.[scope]?.[key]; },
    async setFlag(scope, key, value) {
      this.writes.push({ key, value });
      // Foundry merges a flag object into the stored one.
      (this.flags[scope] ??= {})[key] = { ...this.flags[scope][key], ...value };
      return this;
    },
  };
  game.scenes.set(id, scene);
  return scene;
}

ok("each declared system has its glyph and tooltip key, none has a face of its own, and a word outside the vocabulary reads as none", () => {
  const faces = {
    delve: sceneSystemFace(makeScene("f1", { mapSystem: "delve" })),
    journey: sceneSystemFace(makeScene("f2", { mapSystem: "journey" })),
    settlement: sceneSystemFace(makeScene("f3", { mapSystem: "settlement" })),
    none: sceneSystemFace(makeScene("f4")),
  };
  for (const [key, face] of Object.entries(faces)) {
    assert.equal(face.key, key);
    assert.equal(face.glyph, SYSTEM_GLYPHS[key]);
    assert.equal(face.tooltip, `ACKS-BATTLEMAP.nav.tip.${key}`);
  }
  assert.equal(faces.delve.system, "delve");
  assert.equal(faces.none.system, null);
  assert.equal(sceneSystemFace(makeScene("f5", { mapSystem: "orbit" })).key, "none");
  assert.equal(new Set(Object.values(SYSTEM_GLYPHS)).size, 4, "four faces, each its own glyph");
});

await okAsync("the writer refuses what the scene already says, and writes a value outside the vocabulary as null", async () => {
  const scene = makeScene("w1", { mapSystem: "journey" });
  assert.equal(await writeSceneSystem(scene, "journey"), null);
  assert.equal(scene.writes.length, 0);
  assert.equal(await writeSceneSystem(scene, "delve"), scene);
  assert.equal(await writeSceneSystem(scene, "orbit"), scene, "an unknown word clears, which is what the read makes of it");
  assert.equal(sceneSetup(scene).mapSystem, null);
  assert.equal(await writeSceneSystem(scene, "orbit"), null, "and clears nothing twice");
  assert.equal(scene.writes.length, 2);
  // A write that fails is reported, not thrown through the click.
  const broken = makeScene("w2");
  broken.setFlag = async () => { throw new Error("offline"); };
  const errors = [];
  const orig = console.error;
  console.error = (...args) => errors.push(args);
  try {
    assert.equal(await declareSceneSystem(broken, "delve"), null);
  } finally {
    console.error = orig;
  }
  assert.equal(errors.length, 1);
  assert.match(String(errors[0][0]), /scene system write failed/);
});

await okAsync("the declaring function refuses a player", async () => {
  game.user.isGM = false;
  try {
    const scene = makeScene("g1", { mapSystem: "delve" });
    assert.equal(await declareSceneSystem(scene, "journey"), null);
    assert.equal(await declareSceneSystem(scene, null), null);
    assert.equal(scene.writes.length, 0);
    assert.equal(sceneSetup(scene).mapSystem, "delve");
  } finally {
    game.user.isGM = true;
  }
});

ok("the setup session leaves its system where it is for another scene, a change outside the record, a value already held and no session", () => {
  const scene = makeScene("v1", { mapSystem: "delve" });
  const other = makeScene("v2", { mapSystem: "settlement" });
  const session = { sceneId: "v1", mapSystem: "delve", sets: [], setSetup(patch) { this.sets.push(patch); } };
  const flagChange = { flags: { [MODULE_ID]: { battlemap: { mapSystem: "delve" } } } };
  assert.equal(sessionFollowsScene(session, other, flagChange), false, "another scene's change");
  assert.equal(sessionFollowsScene(session, scene, { name: "x" }), false, "a change outside the record");
  assert.equal(sessionFollowsScene(session, scene, flagChange), false, "already held");
  assert.equal(sessionFollowsScene(null, scene, flagChange), false, "no session, nothing to move");
  session.sceneId = "elsewhere";
  scene.flags[MODULE_ID].battlemap.mapSystem = "journey";
  assert.equal(sessionFollowsScene(session, scene, flagChange), false, "the viewed scene is not this one");
  assert.deepEqual(session.sets, []);
});

ok("the setup session follows the viewed scene's grid parity, a gridless grid as the square family, and a record with the grid together, and nothing the change does not carry", () => {
  const scene = makeScene("g1");
  scene.grid = { type: GRID_TYPE.SQUARE, units: "ft" };
  const other = makeScene("g2");
  other.grid = { type: GRID_TYPE.HEXODDR, units: "mi" };
  const held = () => ({
    sceneId: "g1", gridFamily: "hexCols", hexEven: true, units: "mi", mapSystem: null, sets: [],
    setSetup(patch) { this.sets.push(patch); Object.assign(this, patch); },
  });

  let session = held();
  scene.grid.type = HEX_TYPES.hexCols.odd;
  assert.equal(sessionFollowsScene(session, scene, { grid: { type: HEX_TYPES.hexCols.odd } }), true, "parity alone");
  assert.deepEqual(session.sets, [{ hexEven: false }]);

  session = { ...held(), gridFamily: "hexCols", hexEven: false };
  scene.grid.type = GRID_TYPE.GRIDLESS;
  assert.equal(sessionFollowsScene(session, scene, { grid: { type: GRID_TYPE.GRIDLESS } }), true, "gridless reads as the square family, as adoption reads it");
  assert.deepEqual(session.sets, [{ gridFamily: "square" }]);

  session = { ...held(), gridFamily: "square", hexEven: false };
  scene.grid.units = "mi";
  assert.equal(sessionFollowsScene(session, scene, { grid: { units: "mi", type: GRID_TYPE.GRIDLESS } }), false, "values already held");
  assert.equal(sessionFollowsScene(session, other, { grid: { units: "mi", type: HEX_TYPES.hexRows.odd } }), false, "another scene's update");
  assert.equal(sessionFollowsScene(session, scene, { flags: { other: { x: 1 } } }), false, "a flag that is not the module's record");
  assert.equal(sessionFollowsScene(session, scene, { flags: { [MODULE_ID]: { other: 1 } } }), false, "a module flag outside the battlemap record");
  assert.equal(sessionFollowsScene(session, scene, { grid: { size: 100 } }), false, "another part of the grid");
  assert.deepEqual(session.sets, [], "none of those wrote");

  // A change the session does not carry is not followed even where the scene differs from the session.
  scene.grid.units = "ft";
  assert.equal(sessionFollowsScene(session, scene, { name: "x" }), false, "units not carried");
  assert.equal(session.units, "mi");

  // One update carrying the record and the grid moves them together.
  scene.flags[MODULE_ID] = { battlemap: { mapSystem: "journey" } };
  scene.grid.type = HEX_TYPES.hexRows.even;
  assert.equal(sessionFollowsScene(session, scene, {
    flags: { [MODULE_ID]: { battlemap: { mapSystem: "journey" } } },
    grid: { units: "ft", type: HEX_TYPES.hexRows.even },
  }), true, "the system mirror stays beside the grid follow");
  assert.deepEqual(session.sets.at(-1), { mapSystem: "journey", units: "ft", gridFamily: "hexRows", hexEven: true });
});

console.log(`\n${passed} scene-nav checks passed`);
