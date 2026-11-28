/**
 * The map setup panel, EXECUTED: the real `BattlemapAssistant` class over the
 * real calibration session, writer and planner, behind a small stand-in for the
 * Foundry application base, a scene document and a hex grid built the way
 * core's is. `_prepareContext` and the Apply handler are called as the panel
 * calls them, so a wrong key, a dropped argument or a skipped guard in the
 * panel fails here instead of surviving because a suite only read its text.
 *
 * Every figure and name is invented; nothing is read off a page. What the
 * stand-ins cannot reach (a real canvas, a real Scene write, a pixel on screen)
 * stays with the live walk.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Handlebars from "handlebars";
import { paintRegion } from "./region-fixture.mjs";

const MODULE_ID = "acks-extras";
const FLAG = "battlemap";
const root = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(root(p), "utf8");

const { LANG_PREFIX, TRAVEL_MODES } = await import(root("scripts/battlemap/constants.mjs").href);

/* -------------------------------------------- */
/*  Stand-ins                                   */
/* -------------------------------------------- */

/** A hex grid measured the way core measures one: `sizeX`/`sizeY` boxes, `getCenterPoint` by offset or by snap. */
function coreHexGrid({ columns, even = false, size = 100 }) {
  const sizeX = columns ? (size * 2) / Math.sqrt(3) : size;
  const sizeY = columns ? size : (size * 2) / Math.sqrt(3);
  return {
    sizeX,
    sizeY,
    getCenterPoint(at) {
      if (!Number.isFinite(at?.i)) {
        let best = null;
        for (let i = -3; i < 60; i++) {
          for (let j = -3; j < 60; j++) {
            const c = this.getCenterPoint({ i, j });
            const d = Math.hypot(c.x - at.x, c.y - at.y);
            if (!best || d < best.d) best = { d, c };
          }
        }
        return best.c;
      }
      const { i, j } = at;
      if (columns) return { x: (2 / Math.sqrt(3)) * ((0.75 * j + 0.5) * size), y: (i + (even === ((j + 1) % 2 === 0) ? 0 : 0.5)) * size };
      return { x: (j + (even === ((i + 1) % 2 === 0) ? 0 : 0.5)) * size, y: (2 / Math.sqrt(3)) * ((0.75 * i + 0.5) * size) };
    },
  };
}

/** The picture behind the scene, in image px. A test may widen it to stretch the image. */
const TEX = { width: 4000, height: 3000 };
const notes = [];
const confirms = [];
/** What the next scene clone's hex grid answers: a broken one reports no usable box. */
const clones = { count: 0, broken: false };

/**
 * A scene document: grid, flat background, a module flag record, `clone` for a
 * target grid, and writes that land like core's (a field it will not take is
 * dropped). `afterWrite` stands in for the `updateScene` hook module.mjs wires.
 */
function makeScene({ id = "S1", name = `Scene ${id}`, type = 0, size = 100, distance = 9, units = "ft", flag = {}, rejectType = false, placed = {}, districts = false } = {}) {
  const scene = {
    id,
    name,
    /** Viewing a scene puts it on the canvas, as core's does. */
    async view() {
      scene.viewed++;
      canvas.scene = scene;
    },
    viewed: 0,
    width: 4000,
    height: 3000,
    shiftX: 0,
    shiftY: 0,
    grid: { type, size, distance, units },
    // Embedded collections, as far as the confirmation reads them: a count.
    tokens: { size: placed.tokens ?? 0 },
    tiles: { size: placed.tiles ?? 0 },
    walls: { size: placed.walls ?? 0 },
    notes: { size: placed.notes ?? 0 },
    drawings: { size: placed.drawings ?? 0 },
    background: { src: "map.webp" },
    // Regions as a collection: an array that also answers `size`. A district
    // drawn on the map is one `sceneHasDistrict` reads.
    regions: Object.defineProperty(
      districts
        ? [{ behaviors: [{ type: `${MODULE_ID}.district`, disabled: false }] }]
        : Array.from({ length: placed.regions ?? 0 }, () => ({ behaviors: [] })),
      "size",
      { get() { return this.length; } },
    ),
    flags: { [MODULE_ID]: { [FLAG]: { ...flag } } },
    writes: [],
    /** The option bag of each `update`, in step with `writes`. */
    writeOptions: [],
    afterWrite: null,
    get dimensions() {
      return { sceneWidth: scene.width, sceneHeight: scene.height, sceneX: -scene.shiftX, sceneY: -scene.shiftY, width: scene.width, height: scene.height };
    },
    getFlag: (m, k) => scene.flags?.[m]?.[k],
    clone(data) {
      clones.count++;
      const t = data["grid.type"] ?? type;
      const s = data["grid.size"] ?? size;
      const grid = t >= 2 ? { type: t, ...coreHexGrid({ columns: t === 4 || t === 5, even: t === 3 || t === 5, size: s }) } : { type: t, size: s };
      if (t >= 2 && clones.broken) grid.sizeY = grid.sizeX;
      return { grid, getDimensions: () => ({ sceneX: 0, sceneY: 0 }) };
    },
    async update(patch, options = {}) {
      await Promise.resolve();
      scene.writes.push(patch);
      scene.writeOptions.push(options);
      for (const [k, v] of Object.entries(patch)) {
        if (k === "grid.type" && rejectType) continue;
        if (k === "background.src") scene.background.src = v;
        else if (k.startsWith("grid.")) scene.grid[k.slice(5)] = v;
        else if (k.startsWith(`flags.${MODULE_ID}.${FLAG}.`)) scene.flags[MODULE_ID][FLAG][k.slice(`flags.${MODULE_ID}.${FLAG}.`.length)] = v;
        else scene[k] = v;
      }
      scene.afterWrite?.(scene);
    },
    async setFlag(m, k, v) {
      await Promise.resolve();
      scene.writes.push({ [`flags.${m}.${k}`]: v });
      scene.flags[m][k] = { ...v };
      scene.afterWrite?.(scene);
    },
  };
  return scene;
}

/** A form's data, expanded the way core expands dotted names. */
function expandObject(flat) {
  const out = {};
  for (const [path, value] of Object.entries(flat)) {
    const keys = path.split(".");
    let at = out;
    for (const k of keys.slice(0, -1)) at = at[k] ??= {};
    at[keys.at(-1)] = value;
  }
  return out;
}

const stripPrefix = (k) => k.replace(`${LANG_PREFIX}.`, "");
globalThis.CONST = { GRID_MIN_SIZE: 50, GRID_TYPES: { SQUARE: 1 } };
globalThis.game = {
  i18n: { format: (k, d) => `${stripPrefix(k)}${JSON.stringify(d ?? {})}`, localize: stripPrefix },
  user: { isGM: true },
};
globalThis.ui = { notifications: { info: (m) => notes.push(["info", m]), warn: (m) => notes.push(["warn", m]), error: (m) => notes.push(["error", m]) } };
globalThis.foundry = {
  applications: {
    api: {
      ApplicationV2: class {
        renders = 0;
        last = null;
        /** A render runs the panel's own context pass, as the framework would. */
        render() {
          this.renders++;
          this.last = this._prepareContext({});
          return this.last;
        }
        async _onRender() {}
        _onClose() {}
      },
      HandlebarsApplicationMixin: (Base) => class extends Base {},
      DialogV2: { confirm: async (opts) => (confirms.push(opts.content), true) },
    },
    handlebars: { loadTemplates: async () => {} },
  },
  canvas: { getTexture: () => TEX },
  utils: { expandObject, hasProperty: () => false, getProperty: () => undefined },
};
globalThis.canvas = { scene: null, stage: { scale: { x: 1 } } };
globalThis.document = { addEventListener() {}, removeEventListener() {} };
globalThis.PIXI = new Proxy({}, { get: () => class {} });

const { session } = await import(root("scripts/battlemap/session.mjs").href);
session.overlay.destroy = () => {};
session.overlay.redraw = () => {};
session.overlay.arm = () => {};
const { default: App } = await import(root("scripts/battlemap/assistant-app.mjs").href);
const { hexProbe } = await import(root("scripts/battlemap/scene-setup.mjs").href);
const { solveHexCalibration, writeSetup } = await import(root("scripts/battlemap/apply.mjs").href);

const applyGrid = App.DEFAULT_OPTIONS.actions.applyGrid;
const submit = App.DEFAULT_OPTIONS.form.handler;

/** The probe scene, for the lattice the boxes are drawn on. */
const probeScene = {
  clone: (d) => ({ grid: { type: d["grid.type"], ...coreHexGrid({ columns: d["grid.type"] === 4 || d["grid.type"] === 5 }) } }),
};
const LATTICE = {
  hexRows: { grid: coreHexGrid({ columns: false }), probe: hexProbe(probeScene, "hexRows", false) },
  hexCols: { grid: coreHexGrid({ columns: true }), probe: hexProbe(probeScene, "hexCols", false) },
};

/**
 * One box around hex (i, j) of a family's lattice, drawn at `kx` by `ky` image
 * px per probe px from an origin; the pair differs from 1 on a stretched image.
 */
const hexBox = (family, i, j, { kx = 1.5, ky = kx, ox = 217.3, oy = 91.1, grow = 0, even = false } = {}) => {
  const { probe } = LATTICE[family];
  const grid = even ? coreHexGrid({ columns: family === "hexCols", even }) : LATTICE[family].grid;
  const c = grid.getCenterPoint({ i, j });
  const w = probe.refW * kx;
  const h = probe.refH * ky;
  return { x: ox + c.x * kx - w / 2 + grow, y: oy + c.y * ky - h / 2, w, h };
};
const squareBox = (i, j, side = 60) => ({ x: 100 + j * side, y: 80 + i * side, w: side, h: side, across: 1, down: 1 });
const rowBoxes = (opts) => [hexBox("hexRows", 0, 0, opts), hexBox("hexRows", 0, 1, opts), hexBox("hexRows", 1, 1, opts)];

const app = new App();
/** The panel's own subscription, as `_onRender` takes it. */
await app._onRender({}, {});

/** Put the session on a scene, as `onCanvasReady` does, then take the test's choices. */
function setup({ family, scene, samples = {}, opts = {}, units, mapSystem = null, hexEven = false }) {
  canvas.scene = scene;
  session.sceneId = scene.id;
  session.reset();
  session.adoptScene(scene);
  session.samples = { squares: samples.squares ?? [], corners: samples.corners ?? [], scale: samples.scale ?? null };
  Object.assign(session.opts, opts);
  session.setSetup({ gridFamily: family, hexEven, units: units === undefined ? session.units : units, mapSystem });
  scene.afterWrite = (s) => session.onSceneUpdated(s);
  notes.length = 0;
  confirms.length = 0;
  app.renders = 0;
}

const ctx = () => app._prepareContext({});
/** A lang line's key, without its figures. */
const keyOf = (line) => String(line).replace(/\{.*$/s, "");
const flagOf = (scene) => scene.flags[MODULE_ID][FLAG];
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} !~ ${b}`);

/* -------------------------------------------- */
/*  What Apply writes                           */
/* -------------------------------------------- */

{
  // A cell worth a mile or more is written with token auto-sizing OFF, over a
  // scene that had it on: the planner's answer is written as given, in the
  // chosen unit, never carried from the scene's flag.
  const scene = makeScene({ units: "ft", distance: 9, flag: { autoScale: true } });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "mi" });
  const c = await ctx();
  assert.equal(c.canApply, true, "a hex fit with a worth is open to Apply");
  await applyGrid.call(app);
  assert.equal(scene.grid.units, "mi", "the chosen unit is the one written");
  assert.equal(scene.grid.distance, 3);
  assert.equal(flagOf(scene).autoScale, false, "a mile-scale apply writes auto-sizing off (ruling: write it off)");
  assert.equal(notes.at(-1)[0], "info", "the apply reports done");
}

{
  // The same fixture in the scene's own small unit keeps sizing on, so the
  // rule above is a decision and not a constant.
  const scene = makeScene({ units: "ft", distance: 9, flag: { autoScale: false } });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  await ctx();
  await applyGrid.call(app);
  assert.equal(flagOf(scene).autoScale, true, "a cell of a few feet writes auto-sizing on");
}

{
  // A declared travel system is the select's to write as it changes, never the
  // apply's: Apply neither shows a row for it nor touches it, whatever scale it writes.
  const system = TRAVEL_MODES[0];
  const scene = makeScene({ flag: { mapSystem: system } });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 6 }, units: "mi", mapSystem: system });
  const c = await ctx();
  assert.ok(!c.footRows.some((r) => r.id === "travelSystem"), "a declared system shows no row, though the scale written is a mile");
  await applyGrid.call(app);
  assert.equal(flagOf(scene).mapSystem, system, "the declared system is left as it was");
  assert.equal(flagOf(scene).calibrated, true);
  assert.ok(scene.writes.every((w) => !Object.keys(w).some((k) => k.endsWith("mapSystem"))), "and no write names it");
}

{
  // Undeclared, a foot-scale scene applied at 6 mi switches its party to a journey: the row says so.
  const scene = makeScene({ units: "ft", distance: 9 });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 6 }, units: "mi" });
  const row = (await ctx()).footRows.find((r) => r.id === "travelSystem");
  assert.ok(row, "the row shows");
  assert.ok(row.text.includes("setup.systemNone") && row.text.includes(`system.${TRAVEL_MODES[1]}`), "none now, a journey after");
  assert.ok(row.tip.includes("rows.source.scale"), "sourced to the scale being written");
  await applyGrid.call(app);
  assert.equal(flagOf(scene).mapSystem, undefined, "nothing is declared by the apply: the party's system is called for, not written");

  // With a district drawn, the system called for is a settlement until the scale reaches a mile.
  const city = makeScene({ units: "ft", distance: 9, districts: true });
  setup({ family: "hexRows", scene: city, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 6 }, units: "mi" });
  const toJourney = (await ctx()).footRows.find((r) => r.id === "travelSystem");
  assert.ok(toJourney?.text.includes(`"from":"system.${TRAVEL_MODES[2]}`) && toJourney.text.includes(`"to":"system.${TRAVEL_MODES[1]}`), "a settlement now, a journey after");
  setup({ family: "hexRows", scene: city, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  assert.ok(!(await ctx()).footRows.some((r) => r.id === "travelSystem"), "a district at a foot scale stays a settlement: no row");

  // Mile to foot scale: nothing is called for after, and a party's mode is left as it is, so no row.
  const down = makeScene({ units: "mi", distance: 6 });
  setup({ family: "hexRows", scene: down, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  assert.ok(!(await ctx()).footRows.some((r) => r.id === "travelSystem"), "journey to nothing shows no row");
}

{
  // Apply writes only while the shown plan is open, and only to the scene it was planned for.
  const shown = makeScene({ id: "S1" });
  const other = makeScene({ id: "S2" });
  setup({ family: "hexRows", scene: shown, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  await ctx();
  canvas.scene = other;
  await applyGrid.call(app);
  assert.equal(shown.writes.length + other.writes.length, 0, "a plan built for one scene is never written to another");
  canvas.scene = shown;
  await applyGrid.call(app);
  assert.ok(shown.writes.length > 0, "and is written to its own");
}

{
  // A scene that refuses the grid type reports the rejection and no success.
  const scene = makeScene({ rejectType: true });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  await ctx();
  await applyGrid.call(app);
  assert.deepEqual(notes.map((n) => n[0]), ["error"], "a type the scene did not take is an error, not a done notice");
}

{
  // The placeables note belongs to a write that moves the scene's dimensions
  // with something placed on it: the scale-only confirmation never carries it,
  // and a hex apply does only where a token, tile, wall, note, drawing or
  // region is there to be moved.
  const scene = makeScene({ type: 1, placed: { tokens: 2 } });
  setup({ family: "scale", scene, samples: { squares: [squareBox(0, 0, 180)] }, opts: { mapCellFeet: 7 }, units: "ft" });
  assert.equal((await ctx()).canApply, true);
  await applyGrid.call(app);
  assert.equal(confirms.length, 1);
  assert.ok(!confirms[0].includes("confirmShift"), "scale-only moves no placeable");
  for (const [placed, shows] of [[{ tokens: 1 }, true], [{ tiles: 1 }, true], [{ walls: 3 }, true], [{ regions: 1 }, true], [{ notes: 1 }, true], [{ drawings: 2 }, true], [{}, false]]) {
    const hexScene = makeScene({ placed });
    setup({ family: "hexRows", scene: hexScene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
    await ctx();
    await applyGrid.call(app);
    assert.equal(confirms[0].includes("confirmShift"), shows, `placed ${JSON.stringify(placed)}: the note shows only over something placed`);
  }
}

{
  // The write moves placed objects with the image: core is asked to reposition
  // them for a square and a hex solve, and for a scale-only solve only when its
  // update changes the grid's size. Every write is marked as the assistant's.
  const solved = (gridType, gridSize) => ({
    solution: { gridType, gridSize, distance: 5, units: "ft" },
    update: { "grid.size": gridSize, "grid.distance": 5, ...(gridType == null ? {} : { "grid.type": gridType }) },
  });
  const optionsOf = async (scene, answer, family) => {
    await writeSetup(scene, answer, { family, autoScale: false });
    return scene.writeOptions.at(-1);
  };
  const square = await optionsOf(makeScene({ type: 1 }), solved(1, 120), "square");
  assert.equal(square.autoReposition, true, "a square solve asks core to move placed objects with the image");
  assert.equal(square.acksExtrasSetup, true, "and marks the write");
  const hex = await optionsOf(makeScene(), solved(2, 100), "hexRows");
  assert.equal(hex.autoReposition, true, "a hex solve asks it even where the size is unchanged");
  const grown = await optionsOf(makeScene({ size: 100 }), solved(null, 120), "scale");
  assert.equal(grown.autoReposition, true, "a scale-only solve that changes the grid size asks for it");
  const same = await optionsOf(makeScene({ size: 100 }), solved(null, 100), "scale");
  assert.ok(!same.autoReposition, "a scale-only solve that leaves the grid size alone does not");
  assert.equal(same.acksExtrasSetup, true, "though it is still marked");
}

{
  // Every grid-shape cell on the scene is re-keyed to the grid as written, once, after a write that asked core
  // to move the map: each cell keeps its place as a fraction of the scene rectangle and becomes the cell of the
  // new grid beneath it. A write that did not ask, a gridless scene and a non-GM touch no region.
  Object.assign(CONST.GRID_TYPES, { HEXODDR: 2, HEXEVENR: 3, HEXODDQ: 4, HEXEVENQ: 5 });
  try {
    const polygon = { type: "polygon", hole: false, points: [0, 0, 9, 0, 0, 9] };
    const scene = (type, size, { paint = ["3:3"], zone = ["5:5"], gridless = false } = {}) => {
      const s = makeScene({ type, size });
      // An invented lattice: square cells of the scene's own grid size, so a size change re-cuts every cell.
      Object.assign(s.grid, {
        isGridless: gridless,
        getOffset: (p) => ({ i: Math.floor(p.y / s.grid.size), j: Math.floor(p.x / s.grid.size) }),
        getCenterPoint: ({ i, j }) => ({ x: (j + 0.5) * s.grid.size, y: (i + 0.5) * s.grid.size }),
      });
      // A paint region, and a zone an import drew: a grid shape beside a polygon of its own.
      const painted = paintRegion({ id: "R1", grid: s.grid, flag: "terrain", value: "grassland", cells: paint });
      const zoned = paintRegion({ id: "Z1", grid: s.grid, shapes: [polygon, { type: "grid", hole: false, offsets: zone.map((k) => ({ i: +k.split(":")[0], j: +k.split(":")[1] })) }] });
      s.regions = Object.defineProperty([painted, zoned], "size", { get() { return this.length; } });
      s.regionCalls = [];
      s.updateEmbeddedDocuments = async (kind, updates) => {
        s.regionCalls.push([kind, updates]);
        for (const { _id, ...patch } of updates) s.regions.find((r) => r.id === _id).applyPatch(patch);
      };
      s.deleteEmbeddedDocuments = async (kind, ids) => {
        s.regionCalls.push([`delete ${kind}`, ids]);
        for (const id of ids) s.regions.splice(s.regions.findIndex((r) => r.id === id), 1);
      };
      const cells = (id) => s.regions.find((r) => r.id === id).shapes.filter((x) => x.type === "grid").flatMap((x) => x.offsets.map((o) => `${o.i}:${o.j}`));
      return { scene: s, painted, zoned, cells };
    };
    const answer = (extra = {}, gridSize = 100, gridType = 2) => ({
      solution: { gridType, gridSize, distance: 5, units: "ft" },
      update: { "grid.size": gridSize, "grid.type": gridType, "grid.distance": 5, ...extra },
    });
    const apply = (w, update = answer(), family = "hexRows") => writeSetup(w.scene, update, { family, autoScale: false });

    const resize = scene(2, 100);
    await apply(resize, answer({}, 120));
    assert.equal(resize.scene.regionCalls.length, 1, "every changed region is written in one call");
    assert.equal(resize.scene.regionCalls[0][0], "Region");
    assert.deepEqual(resize.scene.regionCalls[0][1].map((u) => u._id), ["R1", "Z1"], "the paint region and the zone alike");
    assert.deepEqual(resize.cells("R1"), ["2:2"], "the cell is the one its place now lies in on the grid as written");
    assert.deepEqual(resize.cells("Z1"), ["4:4"], "a zone's cell is moved the same way");
    assert.deepEqual(resize.zoned.toObject().shapes[0], polygon, "and the polygon beside it is left as core had it");
    assert.equal(notes.at(-1)[0], "info");

    // A write that changes the scene's rectangle moves the cell with the map, not with the pixel: half the width
    // puts the column's place at half the x, and a shift moves the scene's origin under it.
    const squeezed = scene(2, 100);
    await apply(squeezed, answer({ width: 2000 }));
    assert.deepEqual(squeezed.cells("R1"), ["3:1"], "a cell at 350 px of 4000 lies at 175 px of 2000, in column 1");
    const shifted = scene(2, 100);
    await apply(shifted, answer({ shiftX: 100 }));
    assert.deepEqual(shifted.cells("R1"), ["3:2"], "the origin 100 px left carries the cell's place to 250 px: column 2");

    // Two cells of the layer landing on one: the one nearer the new cell's centre stays, and the region keeps it.
    const merged = scene(2, 100, { paint: ["3:3", "3:4"] });
    await apply(merged, answer({ width: 800 }));
    assert.deepEqual(merged.cells("R1"), ["3:0"], "350 px and 450 px of 4000 are 70 px and 90 px of 800: one cell, the nearer cell's");

    // The same collision across two regions of one layer: one value per hex, so the nearer cell's region keeps it and the other is emptied and deleted.
    const rivals = scene(2, 100, { paint: ["3:3"] });
    rivals.scene.regions.splice(1, 0, paintRegion({ id: "R2", grid: rivals.scene.grid, flag: "terrain", value: "hills", cells: ["3:4"] }));
    await apply(rivals, answer({ width: 800 }));
    assert.deepEqual([rivals.cells("R1"), rivals.scene.regions.some((r) => r.id === "R2")], [["3:0"], false], "two regions of a layer landing on one cell: the nearer keeps it, the other region is deleted");
    assert.ok(rivals.scene.regionCalls.some(([kind]) => kind === "delete Region"));

    const kept = scene(2, 100);
    await apply(kept, answer());
    assert.equal(kept.scene.regionCalls.length, 0, "a write that changes nothing under the cells rewrites no region");

    const scaleOnly = scene(2, 100);
    await apply(scaleOnly, { solution: { gridSize: 100, distance: 8, units: "ft" }, update: { "grid.size": 100, "grid.distance": 8 } }, "scale");
    assert.equal(scaleOnly.scene.regionCalls.length, 0, "a scale-only write that leaves the grid size alone rewrites no region");

    const square = scene(1, 100);
    await apply(square, answer({}, 120, 1), "square");
    assert.deepEqual([square.cells("R1"), square.cells("Z1")], [["2:2"], ["4:4"]], "a square map's zone cells are re-keyed too: they are grid shapes all the same");

    const gridless = scene(0, 100, { gridless: true });
    await apply(gridless, answer({}, 120, 0), "square");
    assert.equal(gridless.scene.regionCalls.length, 0, "a gridless scene has no cell to re-key");

    game.user.isGM = false;
    const player = scene(2, 100);
    await apply(player, answer({}, 120));
    assert.equal(player.scene.regionCalls.length, 0, "only a GM re-keys");
  } finally {
    game.user.isGM = true;
    for (const key of ["HEXODDR", "HEXEVENR", "HEXODDQ", "HEXEVENQ"]) delete CONST.GRID_TYPES[key];
  }
}

{
  // The confirmation carries the rows the footer showed, as escaped plain lines, under a title that names the act.
  const scene = makeScene({ units: "ft", distance: 9, flag: { autoScale: true }, placed: { tokens: 1 } });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "mi" });
  const c = await ctx();
  assert.deepEqual(c.footRows.map((r) => r.id), ["grid", "cellWorth", "image", "tokenSizing", "travelSystem"], "one row per change Apply writes");
  const titles = [];
  const confirm = foundry.applications.api.DialogV2.confirm;
  foundry.applications.api.DialogV2.confirm = async (opts) => (titles.push(opts.window.title), confirms.push(opts.content), true);
  try {
    await applyGrid.call(app);
  } finally {
    foundry.applications.api.DialogV2.confirm = confirm;
  }
  assert.equal(keyOf(titles[0]), "apply.ask", "the title is the act's question");
  assert.ok(titles[0].includes("apply.hex"), "and names the hex act");
  const body = confirms[0];
  assert.equal((body.match(/<li>/g) ?? []).length, c.footRows.length, "a list item per row");
  for (const r of c.footRows) {
    assert.ok(body.includes(`rows.line{&quot;label&quot;:${JSON.stringify(r.label).replace(/"/g, "&quot;")}`), `the ${r.id} row is in the confirmation as the panel worded it`);
  }
  assert.ok(body.includes("confirmShift"), "a scene with a token carries the placeables note");

  // A line is text: markup in it is shown, never parsed.
  const other = makeScene();
  setup({ family: "hexRows", scene: other, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  const solved = solveHexCalibration(other, session.fit, { gridSize: 100, outputFeet: 3, family: "hexRows", probe: session.hexProbe });
  await writeSetup(other, solved, { family: "hexRows", autoScale: true, lines: ["<b>x</b> & y"] });
  assert.ok(confirms.at(-1).includes("&lt;b&gt;x&lt;/b&gt; &amp; y"), "a row's text is escaped");
  assert.ok(!confirms.at(-1).includes("<b>"));
}

{
  // A hex solve refuses a cell worth nothing; the panel never asks, so the writer's own guard is called directly.
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  const fit = session.fit;
  assert.equal(fit.ok, true);
  const solve = (outputFeet) => solveHexCalibration(scene, fit, { gridSize: 100, outputFeet, family: "hexRows", probe: session.hexProbe });
  assert.equal(solve(3).ok, true);
  assert.deepEqual(solve(0), { ok: false, reason: "badSolution" });
  assert.deepEqual(solve(-2), { ok: false, reason: "badSolution" });
}

/* -------------------------------------------- */
/*  What the panel says                         */
/* -------------------------------------------- */

{
  // Apply is off, and says why, while a gap is open; the line is the gap's own.
  const scene = makeScene({ type: 1 });
  setup({ family: "square", scene });
  let c = await ctx();
  assert.equal(c.canApply, false);
  assert.ok(c.needLines.map(keyOf).includes("needs.gridSample"), "a square fit with no sample names the box tool's gap");

  setup({ family: "square", scene, samples: { scale: { x1: 100, y1: 900, x2: 700, y2: 900 } } });
  c = await ctx();
  assert.ok(c.needLines.map(keyOf).includes("needs.gridSampleBar"), "a bar alone is told it needs a fit");

  setup({ family: "hexRows", scene: makeScene() });
  c = await ctx();
  assert.ok(c.needLines.map(keyOf).includes("needs.hexBox"), "a hex family with no box names the hex box's gap");
  assert.ok(!c.needLines.map(keyOf).includes("needs.gridSample"));
}

{
  // A scene that already says what Apply would write leaves Apply off and says so.
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  assert.equal((await ctx()).canApply, true);
  await applyGrid.call(app);
  const c = await ctx();
  assert.equal(c.canApply, false, "nothing left to write");
  assert.equal(keyOf(c.matchesLine), "apply.matches");
  // It states what the scene holds, read off the scene itself rather than off the choices.
  const said = JSON.parse(c.matchesLine.slice(c.matchesLine.indexOf("{")));
  assert.equal(said.grid, "rows.type.2{}", "the grid kind the scene has");
  assert.equal(said.size, scene.grid.size, "its grid size in px");
  assert.equal(said.distance, 3, "what a cell is worth");
  assert.equal(said.units, "ft", "in the scene's unit");
  scene.grid.size = 77;
  assert.equal((await ctx()).matchesLine, null, "read at render: a scene that moved no longer matches");
}

{
  // A scene a previous apply made hex, set up as square: the line names the way out, in core's own labels.
  const scene = makeScene({ type: 2 });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0, 180)] }, opts: { mapCellFeet: 5 }, units: "ft" });
  const c = await ctx();
  assert.ok(c.needLines.map(keyOf).includes("warn.notSquareGrid"));
  const text = JSON.parse(read("lang/en.json"))[`${LANG_PREFIX}.warn.notSquareGrid`];
  for (const word of ["Scene configuration", "Grid tab", "Grid type", "Gridless"]) assert.ok(text.includes(word), `the line names ${word}`);
  assert.ok(text.includes("{family}"), "and still offers the hex families");
}

{
  // One box around several hexes: its only signal is its shape, so the line names both causes and the check.
  const block = (family, cells) => {
    const boxes = cells.map(([i, j]) => hexBox(family, i, j));
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  };
  const cells = [[0, 0], [0, 1], [1, 0], [1, 1]];
  for (const family of ["hexRows", "hexCols"]) {
    setup({ family, scene: makeScene(), samples: { squares: [block(family, cells)] }, opts: { mapCellFeet: 3 }, units: "ft" });
    const lone = (await ctx()).warnLines.map(keyOf);
    assert.ok(lone.includes("warn.familyMismatchLone"), `${family}: a lone block gets its own line, got ${lone}`);
    assert.ok(!lone.includes("warn.familyMismatch"));
    assert.equal((await ctx()).canApply, true, "and stays a warning");
    // The Judge follows the line and draws a one-hex box: whichever order the two were drawn in,
    // the panel never sends them back to the family for a block it can see is the cause.
    const honest = hexBox(family, 8, 8);
    setup({ family, scene: makeScene(), samples: { squares: [block(family, cells), honest] }, opts: { mapCellFeet: 3 }, units: "ft" });
    let after = await ctx();
    assert.deepEqual(after.warnLines.map(keyOf).filter((k) => k.startsWith("warn.familyMismatch")), [], `${family}: block first, then a one-hex box`);
    assert.ok(after.unusedLines.map(keyOf).includes("unused.multiHexBoxes"), "the box that was left out is named");
    assert.equal(after.canApply, true);
    setup({ family, scene: makeScene(), samples: { squares: [honest, block(family, cells)] }, opts: { mapCellFeet: 3 }, units: "ft" });
    after = await ctx();
    assert.deepEqual(after.warnLines.map(keyOf).filter((k) => k.startsWith("warn.familyMismatch")), [], `${family}: the one-hex box first leaves the block out and warns of nothing`);
    assert.ok(after.unusedLines.map(keyOf).includes("unused.multiHexBoxes"));

    const second = cells.map(([i, j]) => [i + 8, j + 8]);
    setup({ family, scene: makeScene(), samples: { squares: [block(family, cells), block(family, second)] }, opts: { mapCellFeet: 3 }, units: "ft" });
    const two = (await ctx()).warnLines.map(keyOf);
    assert.ok(two.includes("warn.familyMismatch") && !two.includes("warn.familyMismatchLone"), `${family}: with two used boxes the plain mismatch line stands, got ${two}`);
  }
  const lang = JSON.parse(read("lang/en.json"));
  const lone = lang[`${LANG_PREFIX}.warn.familyMismatchLone`];
  assert.ok(lone.includes("several hexes") && lone.includes("second box") && lone.includes("{tool}") && lone.includes("{family}"), "the lone line names both causes, the one check and where it is");
  const split = lang[`${LANG_PREFIX}.warn.familyMismatchLoneSplit`];
  assert.ok(split.includes("delete the larger") && split.includes("{family}"), "the pair's line says which box to delete");
  const ambiguous = lang[`${LANG_PREFIX}.warn.familyAmbiguous`];
  assert.ok(ambiguous.includes("another box around one single hex") && !ambiguous.includes("three boxes") && !ambiguous.includes("one row") && ambiguous.includes("stays as you chose"), "an ambiguity asks for one more box, which the lattice reads from two boxes on, and is no error");
  // The window has one name, and the notice and the tooltip use the rows' words.
  const name = (key) => lang[`${LANG_PREFIX}.${key}`];
  assert.equal(name("title"), "Map setup");
  assert.equal(name("titleScene"), "Map setup: {scene}");
  assert.equal(name("controls.assistant"), "Map setup");
  assert.equal(name("sceneConfig.open"), "Map setup…");
  assert.ok(name("sceneConfig.hint").includes("map setup") && !/alignment assistant/i.test(name("sceneConfig.hint")));
  assert.ok(name("setup.title") !== name("title"), "the first heading names what it heads, not the window");
  assert.ok(!(`${LANG_PREFIX}.tool` in lang) && !(`${LANG_PREFIX}.rows.source.system` in lang), "keys nothing reads are gone");
  assert.ok(name("apply.doneHex").includes("grid size {size} px") && name("rows.gridFigure").includes("grid size {size} px"), "the done notice says grid size, as the rows do");
  assert.ok(/^As the scene has it: \{from\}\. After Apply: \{to\}\./.test(name("rows.tip")), "a figure follows a colon, so a capitalised label fits mid-tooltip");
}

{
  // The cell's worth is the scene's own only in the scene's own unit; in another it is blank and the needs list asks.
  const scene = makeScene({ distance: 9, units: "ft" });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, units: "ft" });
  let c = await ctx();
  assert.equal(c.mapCellFeet, 9, "the scene's own value in the scene's own unit");
  assert.ok(!c.needLines.map(keyOf).includes("needs.cellWorth"));
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, units: "mi" });
  c = await ctx();
  assert.ok(!(c.mapCellFeet > 0), "blank in another unit");
  assert.ok(c.needLines.map(keyOf).includes("needs.cellWorth"), "and asked for");
  assert.equal(scene.writes.length, 0, "a unit is written by Apply alone");
}

{
  // A mile-scale apply over a scene that sizes tokens says it writes that off, and why.
  const scene = makeScene({ units: "ft", distance: 9, flag: { autoScale: true } });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "mi" });
  const row = (await ctx()).footRows.find((r) => r.id === "tokenSizing");
  assert.equal(keyOf(row.text), "rows.tokenSizingExpedition");
  assert.ok(row.tip.includes("rows.tip"), "with a tooltip of its two ends and its source");
  const flat = makeScene({ units: "ft", distance: 9, flag: { autoScale: false } });
  setup({ family: "hexRows", scene: flat, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  assert.equal(keyOf((await ctx()).footRows.find((r) => r.id === "tokenSizing").text), "rows.change", "a foot-scale apply turns sizing on and writes nothing off");
}

{
  // The loose-fit line names the furthest box by its row number: the third box drawn is "3".
  const scene = makeScene();
  const boxes = [hexBox("hexRows", 0, 0), hexBox("hexRows", 0, 1), hexBox("hexRows", 1, 1, { grow: 60 }), hexBox("hexRows", 1, 2)];
  setup({ family: "hexRows", scene, samples: { squares: boxes }, opts: { mapCellFeet: 3 }, units: "ft" });
  const fit = session.fit;
  assert.equal(fit.ok, true);
  assert.equal(fit.confidence, "loose", "the displaced box makes the fit loose");
  assert.equal(fit.worst, 2, "and the fit names the displaced box");
  const c = await ctx();
  const line = c.warnLines.find((l) => keyOf(l) === "warn.looseHexWorst");
  assert.ok(line, "a loose hex fit that names a box says which");
  assert.equal(JSON.parse(line.slice(line.indexOf("{"))).n, 3, "the row number is the box's index plus one");
  assert.equal(c.canApply, true, "a loose fit warns and leaves Apply open");
}

{
  // The square family's loose-fit line names its furthest sample as the hex one does: a box or a corner by its row number.
  const scene = makeScene();
  const far = squareBox(3, 2);
  const boxes = [squareBox(0, 0), squareBox(1, 3), squareBox(2, 1), { ...far, x: far.x + 25 }];
  setup({ family: "square", scene, samples: { squares: boxes }, opts: { mapCellFeet: 5 }, units: "ft" });
  assert.equal(session.fit.confidence, "loose", "the displaced box makes the fit loose");
  let c = await ctx();
  const box = c.warnLines.find((l) => keyOf(l) === "warn.highResidualBox");
  assert.ok(box, "a loose square fit that names a box says which");
  assert.equal(JSON.parse(box.slice(box.indexOf("{"))).n, 4, "the row number is the box's index plus one");
  assert.ok(!c.warnLines.map(keyOf).includes("warn.highResidual"), "and the line that names none is not drawn beside it");

  const exact = [squareBox(0, 0), squareBox(1, 3), squareBox(2, 1)];
  setup({ family: "square", scene, samples: { squares: exact, corners: [{ x: 100 + 4 * 60 + 25, y: 80 + 2 * 60 }] }, opts: { mapCellFeet: 5 }, units: "ft" });
  c = await ctx();
  const corner = c.warnLines.find((l) => keyOf(l) === "warn.highResidualCorner");
  assert.ok(corner, "a loose square fit that names a corner says which");
  assert.equal(JSON.parse(corner.slice(corner.indexOf("{"))).n, 1, "the corner's row number counts the corners alone");

  setup({ family: "square", scene, samples: { squares: [boxes[0], boxes[3]] }, opts: { mapCellFeet: 5 }, units: "ft" });
  assert.equal(session.fit.confidence, "loose", "two displaced boxes are a loose fit");
  c = await ctx();
  assert.deepEqual(c.warnLines.map(keyOf), ["warn.highResidual"], "from fewer than three samples the line names none");
}

{
  // A hex bar measures one step between hex centres, whichever way it runs.
  const k = 1.5;
  const { grid, probe } = LATTICE.hexRows;
  const a = grid.getCenterPoint({ i: 0, j: 0 });
  const b = grid.getCenterPoint({ i: 1, j: 0 });
  const bar = { x1: 400, y1: 900, x2: 400 + (b.x - a.x) * k, y2: 900 + (b.y - a.y) * k };
  assert.ok(probe.refW > 0);
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes({ kx: k }), scale: bar }, opts: { scaleValue: 7, mapCellFeet: 3 }, units: "ft" });
  const c = await ctx();
  near(c.barFeet, 7, 0.01, "a bar along one centre step reads its printed length as one cell");
}

{
  // The stretched image: boxes drawn on a picture narrower than its scene are
  // read at the scene's aspect, at a size where the hand's allowance no longer hides the stretch.
  const original = TEX.width;
  TEX.width = 3000;
  try {
    const scene = makeScene();
    const kx = (61.4 * 1) / LATTICE.hexRows.probe.refW;
    const ky = 94.6 / LATTICE.hexRows.probe.refH;
    const boxes = [0, 1, 2].map((n) => hexBox("hexRows", [0, 0, 1][n], [0, 1, 1][n], { kx, ky, ox: 200, oy: 90 }));
    setup({ family: "hexRows", scene, samples: { squares: boxes }, opts: { mapCellFeet: 3 }, units: "ft" });
    const c = await ctx();
    assert.equal(c.fitOk, true, "a stretched image is read at the scene's aspect");
    assert.equal(c.canApply, true);
  } finally {
    TEX.width = original;
  }
}

{
  // Boxes drawn on the OTHER family's lattice are named as such, not silently fitted.
  const scene = makeScene();
  const boxes = [hexBox("hexCols", 0, 0), hexBox("hexCols", 0, 1), hexBox("hexCols", 1, 1), hexBox("hexCols", 1, 2)];
  setup({ family: "hexRows", scene, samples: { squares: boxes }, opts: { mapCellFeet: 3 }, units: "ft" });
  const c = await ctx();
  const keys = c.warnLines.map(keyOf);
  assert.ok(keys.includes("warn.familyMismatch"), `the other family is named, got ${JSON.stringify(c.warnLines)}`);
  assert.equal(c.canApply, true, "a Judge gets a warning, never a block");
}

{
  // A bake stands in for samples on the families that read a square fit, and on no hex family.
  const scene = makeScene({ type: 1 });
  const baked = { ok: true, mode: "square", sizeX: 80, sizeY: 80, phaseX: 0, phaseY: 0, rmsPct: 0, rmsPx: 0, confidence: "tight", samples: 1 };
  setup({ family: "hexRows", scene });
  session.bakedFit = baked;
  assert.equal(session.fit, null, "a hex family never reads a square bake");
  assert.equal((await ctx()).fitOk, false);
  session.setSetup({ gridFamily: "square" });
  assert.equal(session.fit, baked, "the square family does");
}

{
  // Corners are a square-grid sample: a hex family refuses them with a notice; scale-only reads them.
  const scene = makeScene();
  setup({ family: "scale", scene });
  assert.equal(session.arm("corners"), "corners", "scale-only takes corners");
  assert.equal(notes.length, 0);
  session.disarm();
  session.setSetup({ gridFamily: "hexRows" });
  assert.equal(session.arm("corners"), null, "a hex family refuses corners");
  assert.deepEqual(notes.map((n) => n[0]), ["warn"]);
}

/* -------------------------------------------- */
/*  The spans box                               */
/* -------------------------------------------- */

{
  // Every family but hex divides a box by its count, so every one shows the box.
  const template = Handlebars.create();
  template.registerHelper("localize", (key) => key);
  template.registerHelper("checked", (value) => (value ? "checked" : ""));
  const render = template.compile(read("templates/battlemap/assistant-body.hbs"));
  const shows = async (family, scene) => {
    setup({ family, scene, samples: { squares: family.startsWith("hex") ? rowBoxes() : [squareBox(0, 0, 180)] }, opts: { mapCellFeet: 7 }, units: "ft" });
    const html = render(await ctx());
    return { across: /name="boxCells\.0\.x"/.test(html), down: /name="boxCells\.0\.y"/.test(html), html };
  };
  for (const [family, scene, what] of [
    ["square", makeScene({ type: 1 }), "square"],
    ["scale", makeScene({ type: 0 }), "scale-only: its fit divides by the counts too"],
  ]) {
    const { across, down, html } = await shows(family, scene);
    assert.equal(across, true, `${what} shows the across box`);
    assert.equal(down, true, `${what} shows the down box`);
    assert.match(html, /aria-label="ACKS-BATTLEMAP\.samples\.acrossAria"/, `${what}: the across box names itself`);
    assert.match(html, /aria-label="ACKS-BATTLEMAP\.samples\.downAria"/, `${what}: the down box names itself`);
  }
  for (const family of ["hexRows", "hexCols"]) {
    const { across, down } = await shows(family, makeScene());
    assert.equal(across || down, false, "a hex fit reads each box as one hex");
  }

  // The counts are what the scale-only ratio divides by, and a submit carries
  // each one apart from the other.
  const scene = makeScene({ type: 0 });
  setup({ family: "scale", scene, samples: { squares: [squareBox(0, 0, 180)] }, opts: { mapCellFeet: 7 }, units: "ft" });
  const one = (await ctx()).pxPerUnit;
  await submit.call(app, null, null, { object: { "boxCells.0.x": "3" } });
  assert.equal(session.samples.squares[0].across, 3, "an across count submitted on scale-only lands");
  assert.equal(session.samples.squares[0].down, 1, "and leaves the down count alone");
  const three = (await ctx()).pxPerUnit;
  assert.ok(three !== one, "the across count moves the ratio");
  await submit.call(app, null, null, { object: { "boxCells.0.y": "2" } });
  assert.equal(session.samples.squares[0].across, 3, "a down count leaves the across count alone");
  assert.equal(session.samples.squares[0].down, 2, "a down count submitted lands");
  await submit.call(app, null, null, { object: { "boxCells.0.x": "3", "boxCells.0.y": "3" } });
  const both = (await ctx()).pxPerUnit;
  near(one / both, 3, 0.01, "three cells each way is a third of the pixels per unit");
  // A hex panel renders neither input, so its submit posts no group at all.
  await submit.call(app, null, null, { object: { mapCellFeet: "7" } });
  assert.equal(session.samples.squares[0].across, 3, "a submit without the group leaves the counts");
  assert.equal(session.samples.squares[0].down, 3);
}

/* -------------------------------------------- */
/*  The body's order and the footer's rows      */
/* -------------------------------------------- */

{
  const template = Handlebars.create();
  template.registerHelper("localize", (key) => key);
  template.registerHelper("checked", (value) => (value ? "checked" : ""));
  const body = template.compile(read("templates/battlemap/assistant-body.hbs"));
  const foot = template.compile(read("templates/battlemap/assistant-foot.hbs"));

  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes(), scale: { x1: 100, y1: 900, x2: 700, y2: 900 } }, opts: { mapCellFeet: 3, scaleValue: 7 }, units: "ft" });
  const html = body(await ctx());
  const at = (needle) => {
    const i = html.indexOf(needle);
    assert.ok(i >= 0, `the body holds ${needle}`);
    return i;
  };

  // The cell's worth and the units are one row; the chips stay under the cell's own column.
  const rowStart = at('class="acks-extras-battlemap-row acks-extras-battlemap-row-top"');
  assert.ok(at('name="units"') > rowStart && at('name="mapCellFeet"') > at('name="units"'), "the units select, then the cell's worth, in one row");
  assert.ok(at('data-action="mapChip"') > at('name="mapCellFeet"'), "the chips follow the cell field");
  assert.ok(at("ACKS-BATTLEMAP.scale.fromBar") > at('name="mapCellFeet"') && at("ACKS-BATTLEMAP.scale.fromBar") < at("ACKS-BATTLEMAP.scale.title"), "the bar's reading sits with the field, above the Scale section");
  assert.ok(at('name="mapCellFeet"') < at("ACKS-BATTLEMAP.scale.title"), "and the field is above the Scale section");

  // What a choice writes at once is one group, below Scale, headed so; the unit is not in it.
  const saved = at("ACKS-BATTLEMAP.setup.saved");
  assert.ok(saved > at("ACKS-BATTLEMAP.scale.title"), "the group is below the Scale section");
  for (const name of ["mapSystem", "country.ground", "country.territory", "country.climate"]) {
    assert.ok(at(`name="${name}"`) > saved, `${name} is in the saved group`);
  }
  assert.ok(html.indexOf('name="units"') < saved, "the unit is written by Apply, so it is outside the group");
  const lang = JSON.parse(read("lang/en.json"));
  const mentions = Object.entries(lang).filter(([k, v]) => k.startsWith(`${LANG_PREFIX}.`) && /saved the moment you choose/i.test(v));
  assert.deepEqual(mentions.map(([k]) => k), [], "the sentence is said once, in the group's own hint");
  assert.ok(/moment you choose/i.test(lang[`${LANG_PREFIX}.setup.savedHint`]));

  // A statement of the scene's setup leads the needs area and is no warning.
  const matched = makeScene();
  setup({ family: "hexRows", scene: matched, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  await ctx();
  await applyGrid.call(app);
  const lines = { ...(await ctx()), needLines: ["NEED"], warnLines: ["WARN"] };
  const page = body(lines);
  assert.ok(page.indexOf("apply.matches") >= 0 && page.indexOf("apply.matches") < page.indexOf("NEED"), "the scene's own setup is said first");
  assert.ok(!/battlemap-warn">[^<]*<i[^>]*><\/i>\s*apply\.matches/.test(page), "as a statement, not a warning");

  // The footer: rows with a tooltip each, buttons that say what they write, no `title`.
  setup({ family: "hexRows", scene: makeScene({ placed: { tokens: 1 } }), samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "mi" });
  const solvable = await ctx();
  const footer = foot(solvable);
  assert.equal((footer.match(/<li>/g) ?? []).length, solvable.footRows.length);
  assert.equal((footer.match(/data-tooltip-text="rows\.tip/g) ?? []).length, solvable.footRows.length, "every row's figure carries its tooltip");
  assert.ok(footer.includes("rows.imageStays"), "the image row says, on screen, that placed things move with the map");
  assert.ok(/data-action="applyGrid"[^>]*aria-label="apply\.aria[^"]*"[^>]*data-tooltip-text="apply\.tip/.test(footer), "Apply is named and says what it writes");
  assert.ok(!footer.includes('data-action="rescaleTokens"'), "the whole-scene resize is in the Token sizes section, not the footer");
  assert.ok(/data-action="rescaleTokens"[^>]*aria-label="apply\.aria[^"]*"[^>]*data-tooltip-text="apply\.tokensTip/.test(html), "where it is named and says what it resizes");
  assert.ok(!/\stitle=/.test(footer) && !/\stitle=/.test(html), "no title attribute: tooltips go through core's manager");
  setup({ family: "scale", scene: makeScene(), units: "ft" });
  assert.ok((await ctx()).applyTip.startsWith("apply.tipScale"), "scale-only does not claim the image is written");

  // Nothing solvable yet: no rows block at all.
  setup({ family: "hexRows", scene: makeScene(), units: "ft" });
  const empty = await ctx();
  assert.deepEqual(empty.footRows, []);
  assert.ok(!foot(empty).includes("acks-extras-battlemap-rows"), "nothing extra shows");
}

/* -------------------------------------------- */
/*  The card's figures say where they came from */
/* -------------------------------------------- */

{
  const template = Handlebars.create();
  template.registerHelper("localize", (key) => key);
  template.registerHelper("checked", (value) => (value ? "checked" : ""));
  const body = template.compile(read("templates/battlemap/assistant-body.hbs"));
  /** The first figure object of a line that carries several. */
  const first = (line) => JSON.parse(String(line).slice(String(line).indexOf("{"), String(line).indexOf("}") + 1));
  const figures = (line) => JSON.parse(String(line).slice(String(line).indexOf("{")));
  const carries = (html, key) => new RegExp(`data-tooltip-text="${key.replace(/\./g, "\\.")}`).test(html);
  const lang = JSON.parse(read("lang/en.json"));

  // A hex fit over three boxes and a scale bar: every figure on the card has a tooltip of its parts.
  const boxes = rowBoxes();
  setup({ family: "hexRows", scene: makeScene(), samples: { squares: boxes, scale: { x1: 100, y1: 900, x2: 700, y2: 900 } }, opts: { mapCellFeet: 3, scaleValue: 7 }, units: "ft" });
  const c = await ctx();
  const html = body(c);
  assert.ok(/acks-extras-battlemap-cell"[^>]*data-tooltip-text="fit\.cellTipHex/.test(html), "the cell figure carries its tooltip");
  const cell = first(c.cellTip);
  assert.deepEqual([cell.used, cell.boxes], [3, 3], "the cell is the fit over the boxes it used, of the boxes drawn");
  assert.ok(c.cellLabel.includes(cell.w), "in the same one-decimal image px the card shows");
  assert.ok(c.cellTip.includes("fit.residualPart"), "with the residual left over");
  assert.ok(carries(html, "fit.pxOffTip") && c.residualTip.startsWith("fit.pxOffTip"), "the residual's tooltip");
  assert.ok(carries(html, "samples.tipCounts") && keyOf(c.sampleTip) === "samples.tipCounts", "the box count carries its tooltip");
  assert.deepEqual(first(c.sampleTip), { boxes: 3, corners: 0, bars: 1 }, "which counts what was drawn");
  assert.ok(c.sampleTip.includes("samples.tipUsedHex"), "and says how many boxes the fit used");
  assert.ok(carries(html, "scale.perUnitTipBar") && first(c.perUnitTip).value === 7, "a bar's px per unit names the bar's length and what it reads");
  assert.ok(carries(html, "scale.fromBarTipHex"), "so does the bar's reading of one cell");
  assert.deepEqual([first(c.fromBarTip).value, first(c.fromBarTip).worth], [7, c.barFeet], "the value it read and the cell it came to");

  // Each box row: its px with one rounding, and what the fit did with it.
  assert.equal(c.boxRows.length, 3);
  c.boxRows.forEach((r, i) => {
    const said = figures(r.label);
    assert.equal(said.w, boxes[i].w.toFixed(1), "a box row rounds to the one decimal the card shows");
    assert.equal(said.h, boxes[i].h.toFixed(1));
    assert.ok(/^\d+\.\d$/.test(said.w), "one decimal, always");
    assert.ok(keyOf(r.tip) === "samples.boxTipHex" && r.tip.includes("samples.boxUsed"), "the row's tooltip says it was read as one hex and used");
  });
  assert.equal((html.match(/data-tooltip-text="samples\.boxTipHex/g) ?? []).length, 3, "every row carries it");

  // A box the fit left out says why, from the fit's own flags.
  const unreachable = { ...c, boxRows: [{ ...c.boxRows[0], tip: "x" }] };
  assert.ok(body(unreachable).includes('data-tooltip-text="x"'), "the row's text is what the template shows");
  const wide = [...boxes, { ...boxes[0], w: boxes[0].w * 3, h: boxes[0].h * 3 }];
  setup({ family: "hexRows", scene: makeScene(), samples: { squares: wide }, opts: { mapCellFeet: 3 }, units: "ft" });
  const out = await ctx();
  assert.ok(out.boxRows.some((r) => r.tip.includes("samples.boxWide") || r.tip.includes("samples.boxOutOfReach")), "a box left out of the hex fit names its reason");
  assert.ok(out.boxRows.some((r) => r.tip.includes("samples.boxUsed")), "and a box used says so");

  // A square family: boxes divided by their counts, the residual a share of a cell, no hex wording.
  const cellScene = makeScene({ type: 1 });
  setup({ family: "square", scene: cellScene, samples: { squares: [squareBox(0, 0, 60), { ...squareBox(0, 2, 120), h: 60, across: 2 }] }, opts: { mapCellFeet: 5 }, units: "ft" });
  const sq = await ctx();
  assert.equal(keyOf(sq.cellTip), "fit.cellTipCell");
  assert.deepEqual([first(sq.cellTip).boxes, first(sq.cellTip).corners], [2, 0]);
  assert.ok(body(sq).includes('data-tooltip-text="fit.rmsTip'), "a square fit's residual has its own tooltip");
  assert.ok(sq.residualTip.startsWith("fit.rmsTip"));
  const second = first(sq.boxRows[1].tip);
  assert.deepEqual([second.w, second.h, second.across, second.down, second.cw, second.ch], ["120.0", "60.0", 2, 1, "60.0", "60.0"], "a box's tooltip: its px, its counts and the cell they make");
  assert.ok(sq.boxRows[1].tip.includes("samples.boxUsed"));

  // After a bake the samples are gone and the fit is the corrected image's own.
  session.samples = { squares: [], corners: [], scale: null };
  session.bakedFit = { ok: true, mode: "square", sizeX: 80, sizeY: 80, rmsPct: 0, rmsPx: 0, confidence: "tight", skewDeg: 0, rotationDeg: 0 };
  session.notify?.();
  const baked = await ctx();
  assert.equal(keyOf(baked.cellTip), "fit.cellTipBaked", "no boxes drawn: it does not claim a fit over any");

  // The skew and rotation, and the Bake button, as the template draws them.
  const shown = body({ ...c, fitAffine: { skew: "0.50", rotation: "0.10" }, canBake: true });
  assert.ok(carries(shown, "fit.affineTip") && c.affineTip.startsWith("fit.affineTip"), "skew and rotation carry a tooltip");
  assert.ok(/data-action="bake"[^>]*aria-label="apply\.aria[^"]*"[^>]*data-tooltip-text="apply\.bakeTip/.test(shown), "Bake is named and says what it writes");
  assert.ok(c.bakeAria.startsWith("apply.aria") && c.bakeTip.startsWith("apply.bakeTip"));

  for (const key of ["fit.cellTipHex", "fit.cellTipCell", "fit.cellTipBaked", "fit.residualPart", "fit.rmsTip", "fit.affineTip", "samples.tipCounts", "samples.tipUsedHex", "samples.tipUsedAll", "samples.tipLeftHex", "samples.boxTipHex", "samples.boxTipCell", "samples.boxUsed", "samples.boxOutOfReach", "samples.boxWide", "scale.perUnitTipBar", "scale.perUnitTipFit", "scale.fromBarTipHex", "scale.fromBarTipCell", "apply.bakeTip", "setup.applied", "setup.appliedTip", "tokens.sizes", "tokens.sizesCite", "tokens.sizeChipTip", "tokens.sizeFeet", "tokens.sizeNamed"]) {
    assert.ok(typeof lang[`${LANG_PREFIX}.${key}`] === "string", `${key} is shipped`);
  }
}

/* -------------------------------------------- */
/*  A reopened scene says what it already is    */
/* -------------------------------------------- */

{
  const template = Handlebars.create();
  template.registerHelper("localize", (key) => key);
  template.registerHelper("checked", (value) => (value ? "checked" : ""));
  const body = template.compile(read("templates/battlemap/assistant-body.hbs"));

  // An applied hex scene, opened with nothing drawn: the line reads the scene's own figures, above the needs.
  const applied = makeScene({ type: 2, size: 88, distance: 9, units: "ft", flag: { calibrated: true, distance: 9 } });
  setup({ family: "hexRows", scene: applied, units: "ft" });
  const c = await ctx();
  assert.equal(keyOf(c.appliedLine), "setup.applied");
  assert.deepEqual(JSON.parse(c.appliedLine.slice(c.appliedLine.indexOf("{"))), { grid: "rows.type.2{}", size: 88, distance: 9, units: "ft" }, "the grid, its px and the cell's worth, from the scene");
  assert.ok(c.appliedTip.startsWith("setup.appliedTip"), "its tooltip names where it is read from");
  assert.ok(JSON.parse(read("lang/en.json"))[`${LANG_PREFIX}.setup.appliedTip`].includes("Scene configuration → Grid"), "Scene configuration → Grid");
  const html = body(c);
  assert.ok(html.includes("setup.applied") && html.indexOf("setup.applied{") < html.indexOf("needs.hexBox"), "the line sits above the needs list");
  assert.ok(/data-tooltip-text="setup\.appliedTip/.test(html));

  // It goes once a sample is drawn, and a scene the module never applied has none.
  setup({ family: "hexRows", scene: applied, samples: { squares: rowBoxes() }, units: "ft" });
  assert.equal((await ctx()).appliedLine, null, "samples exist: the fit and the matches row speak");
  setup({ family: "hexRows", scene: makeScene(), units: "ft" });
  const fresh = await ctx();
  assert.equal(fresh.appliedLine, null, "a fresh gridless scene reads as a fresh map");
  assert.ok(!body(fresh).includes("setup.applied"));
  setup({ family: "hexRows", scene: makeScene({ type: 2, size: 88 }), units: "ft" });
  assert.equal((await ctx()).appliedLine, null, "a grid the module did not apply is not 'already set up'");
}

/* -------------------------------------------- */
/*  The Token sizes section                     */
/* -------------------------------------------- */

{
  const template = Handlebars.create();
  template.registerHelper("localize", (key) => key);
  template.registerHelper("checked", (value) => (value ? "checked" : ""));
  const body = template.compile(read("templates/battlemap/assistant-body.hbs"));
  /** The section as drawn: everything after its heading. */
  const sectionOf = async (scene) => {
    setup({ family: "hexRows", scene, units: "ft" });
    const c = await ctx();
    const html = body(c);
    return { c, section: html.slice(html.indexOf("ACKS-BATTLEMAP.tokens.title")) };
  };
  const figures = (line) => JSON.parse(String(line).slice(String(line).indexOf("{")));
  const CONTROLS = [/data-action="sizeChip"/, /data-action="resetFootprints"/, /data-action="applyCustomSize"/, /data-action="rescaleTokens"/, /name="customFeet"/];

  // A cell of a mile or more: one line, and none of the controls.
  for (const [units, distance] of [["mi", 1], ["mi", 6], ["yd", 1760], ["km", 2]]) {
    const { c, section } = await sectionOf(makeScene({ units, distance }));
    assert.equal(c.tokensUnsized, true, `${distance} ${units} a cell is an expedition scale`);
    assert.ok(section.includes("tokens.unsized"), "the line says tokens here are not sized to footprints");
    for (const control of CONTROLS) assert.ok(!control.test(section), `${distance} ${units}: no ${control} below the line`);
    assert.ok(!/<button|<input/.test(section), "nothing to press or type in");
    assert.ok(!section.includes("tokens.auto") && !section.includes("tokens.intro"), "and nothing else is said");
  }

  // Below it: what the chips do, the size categories, the resize, the auto-size line.
  const { PRIORITY, registerTable, resetTables } = await import(root("scripts/lib/tables.mjs").href);
  const { SIZE_DOC, SIZE_TABLE, SIZE_ROW, SQUARE_FEET } = await import(root("scripts/monsters/sizes.mjs").href);
  const { tokenSpan } = await import(root("scripts/battlemap/footprint.mjs").href);
  /** An import in invented figures over the stated square: small is one square, large 3 × 2, gigantic has no frontage; the rest are absent. */
  const importSizes = ({ priority = PRIORITY.WORLD, pages = "XX 1" } = {}) => {
    resetTables();
    registerTable(
      {
        id: SIZE_DOC,
        ...(pages ? { source: { pages } } : {}),
        tables: { [SIZE_TABLE]: { [SIZE_ROW]: { small: "1 sq", large: "3 × 2", gigantic: "n/a" } } },
      },
      { priority },
    );
  };
  const scene = makeScene({ units: "yd", distance: 3, flag: { autoScale: false } });
  resetTables();
  const { c, section } = await sectionOf(scene);
  assert.equal(c.tokensUnsized, false);
  assert.ok(section.includes("tokens.intro"), "the section says what the chips do");
  // Nothing imported: no chip at all (the old ladder drew six steps of the cell here), and the caption stays with the page reference alone.
  assert.deepEqual(c.sizeChips, [], "no import, no size chips");
  assert.ok(!section.includes('data-action="sizeChip"'), "and none in the markup");
  assert.ok(section.includes("tokens.sizes"), "the caption stays");
  assert.ok(c.sizesTip.startsWith("tokens.sizesCite") && !/\d/.test(c.sizesTip), "its tooltip is the shipped page reference, no number and no words about a gap");
  assert.ok(/data-tooltip-text="tokens\.sizesCite/.test(section), "carried on the caption");
  assert.ok(/data-action="resetFootprints"[^>]*aria-label="apply\.aria[^"]*tokens\.resetLabel/.test(section), "the reset glyph has a name");
  assert.ok(/data-action="applyCustomSize"[^>]*aria-label="apply\.aria[^"]*tokens\.customLabel/.test(section), "so has the custom size's");
  assert.ok(!/data-action="applyCustomSize"[^>]*disabled/.test(section), "the custom size is never disabled by a stale value");
  assert.ok(/data-action="rescaleTokens"[^>]*aria-label="apply\.aria[^"]*"[^>]*data-tooltip-text="apply\.tokensTip/.test(section), "the whole-scene resize sits in the section with its tooltip");
  assert.ok(!/\stitle=/.test(section), "no title attribute");
  assert.ok(c.tokensAutoLine.startsWith("tokens.autoOff"), "a scene that is not auto-sized says so");
  assert.ok(section.includes("tokens.autoOff"));
  assert.equal(keyOf(figures(c.tokensAutoLine).path), "tokens.autoPath", "and where it is changed");
  assert.ok(JSON.parse(read("lang/en.json"))[`${LANG_PREFIX}.tokens.autoPath`].includes("Scene configuration → Basics tab → Battlemap → Auto-size tokens"));
  scene.flags[MODULE_ID][FLAG] = { autoScale: true };
  assert.ok((await sectionOf(scene)).c.tokensAutoLine.startsWith("tokens.autoOn"), "and one that is, says so");

  // Imported: one chip per category the world holds a frontage for, on a 100 ft cell.
  importSizes();
  const hundred = makeScene({ units: "ft", distance: 100 });
  const got = await sectionOf(hundred);
  assert.deepEqual(got.c.sizeChips.map((chip) => chip.key), ["small", "large"], "a category with no frontage, or none imported, has no chip");
  const large = got.c.sizeChips.find((chip) => chip.key === "large");
  const SQ = SQUARE_FEET;
  assert.deepEqual([large.w, large.h], [3 * SQ, 2 * SQ], "the large chip is its frontage times the square, in feet");
  assert.equal(large.label, "Large", "labelled by the category's name");
  const tip = figures(large.tip);
  assert.ok(tip.source.includes(`"size":"Large","w":"3","h":"2","feet":"${SQ}"`), "the tooltip carries the mark's own source line: the frontage and the square");
  assert.ok(tip.source.includes("XX 1"), "and the page the import was read from");
  assert.deepEqual([tip.fw, tip.fh], [3 * SQ, 2 * SQ], "the footprint it stamps");
  assert.deepEqual([tip.w, tip.h], [tokenSpan(3 * SQ, 100), tokenSpan(2 * SQ, 100)], "and the size it draws at, in cells, from the sizer's own rounding");
  assert.equal(tip.w, 0.25, "which on a 100 ft cell is the floor");
  assert.ok(large.aria.startsWith("apply.aria"), "named for assistive technology too");
  assert.equal((got.section.match(/data-action="sizeChip"[^>]*aria-label="apply\.aria[^"]*"[^>]*data-tooltip-text="tokens\.sizeChipTip/g) ?? []).length, 2, "every chip carries its aria-label and tooltip");
  assert.ok(got.c.sizesTip.includes("XX 1") || got.c.sizesTip.startsWith("tokens.sizesCite"), "the caption points at the page");

  // A press stamps the chip's own width and height, read off the markup it was drawn from.
  const pressed = [...got.section.matchAll(/data-action="sizeChip" data-key="([^"]*)" data-w="([^"]*)" data-h="([^"]*)"/g)].find((m) => m[1] === "large");
  assert.deepEqual([pressed?.[2], pressed?.[3]], [String(3 * SQ), String(2 * SQ)], "the markup carries the footprint's two sides");
  const written = [];
  setup({ family: "hexRows", scene: hundred, units: "ft" });
  globalThis.canvas.tokens = { controlled: [{ document: { id: "t1", parent: hundred, getFlag: () => undefined, update: async (data) => written.push(data) } }] };
  notes.length = 0;
  await App.DEFAULT_OPTIONS.actions.sizeChip.call(app, null, { dataset: { key: pressed[1], w: pressed[2], h: pressed[3] } });
  delete globalThis.canvas.tokens;
  assert.deepEqual(written[0][`flags.${MODULE_ID}.footprint`], { w: 3 * SQ, h: 2 * SQ }, "a press stamps the footprint, both sides");
  assert.equal(written[0].width, tokenSpan(3 * SQ, 100), "and sizes the token by the sizer");
  const said = figures(notes.at(-1)[1]);
  assert.deepEqual([notes.at(-1)[0], keyOf(notes.at(-1)[1])], ["info", "tokens.applied"]);
  assert.ok(said.size.includes("Large") && said.size.includes(`"w":${3 * SQ},"h":${2 * SQ}`), "the notice names the category and its sides");

  // A value the override layer holds reads with no page, and nothing throws.
  importSizes({ priority: PRIORITY.OVERRIDE, pages: null });
  const over = await sectionOf(hundred);
  assert.deepEqual(over.c.sizeChips.map((chip) => chip.key), ["small", "large"], "the override layer's figures draw chips");
  for (const chip of over.c.sizeChips) assert.ok(figures(chip.tip).source.includes("tokens.sizesCite") && !figures(chip.tip).source.includes("XX"), "and cite the shipped reference, not a page of the import");
  assert.ok(over.c.sizesTip.startsWith("tokens.sizesCite"), "the caption falls back to the shipped reference");

  // A mile or more a cell: the line, and no chip, whatever is imported.
  importSizes();
  const mile = await sectionOf(makeScene({ units: "mi", distance: 1 }));
  assert.deepEqual(mile.c.sizeChips, [], "none at a journey's scale");
  assert.ok(!mile.section.includes('data-action="sizeChip"'));
  resetTables();
}

{
  // The controls act on the selection: with none, a notice says so and nothing is written.
  const scene = makeScene({ units: "ft", distance: 5 });
  setup({ family: "hexRows", scene, units: "ft" });
  const written = [];
  const placed = (id) => ({ document: { id, parent: scene, getFlag: () => undefined, update: async (data) => written.push({ id, data }) } });
  const run = async (action, ...args) => {
    notes.length = 0;
    await App.DEFAULT_OPTIONS.actions[action].call(app, null, ...args);
    return notes.map(([level, text]) => [level, keyOf(text)]);
  };
  const chip = { dataset: { key: "large", w: "7.5", h: "5" } };
  const none = [["warn", "tokens.noneSelected"]];

  globalThis.canvas.tokens = { controlled: [] };
  assert.deepEqual(await run("sizeChip", chip), none, "a chip with nothing selected says so, not '0 token(s)'");
  assert.deepEqual(await run("resetFootprints"), none, "so does the reset");
  assert.deepEqual(await run("applyCustomSize"), [["warn", "tokens.customNeeded"]], "a custom size with no value asks for one");
  app.element = { querySelector: () => ({ value: "12" }) };
  assert.deepEqual(await run("applyCustomSize"), none, "and with a value but no selection, says nothing is selected");
  assert.equal(written.length, 0, "nothing is written");

  // The field's own change takes the slot and re-renders nothing: a render would
  // replace the ✓ between the pointer going down on it and coming up.
  const before = app.renders;
  await submit.call(app, { target: { name: "customFeet" } }, null, { object: { customFeet: "12" } });
  assert.equal(session.opts.customFeet, 12, "the change lands in the session");
  assert.equal(app.renders, before, "and the panel is not re-rendered under the pointer");
  await submit.call(app, { target: { name: "mapCellFeet" } }, null, { object: { customFeet: "7", mapCellFeet: "3" } });
  assert.ok(app.renders > before, "any other field's change still renders");

  // The field is read at the press: the session never saw this value, and the stale slot is not the answer.
  session.opts.customFeet = null;
  globalThis.canvas.tokens = { controlled: [placed("t1")] };
  const result = await run("applyCustomSize");
  assert.deepEqual(result, [["info", "tokens.applied"]], "a value typed and clicked at once is applied");
  assert.equal(written[0].data[`flags.${MODULE_ID}.footprint`].w, 12, "the typed figure is the footprint");
  assert.equal(session.opts.customFeet, 12, "and the session holds it");
  app.element = { querySelector: () => ({ value: "" }) };
  session.opts.customFeet = 9;
  written.length = 0;
  assert.deepEqual(await run("applyCustomSize"), [["warn", "tokens.customNeeded"]], "an emptied field is not rescued by an older value");
  assert.equal(written.length, 0);
  app.element = undefined;
  delete globalThis.canvas.tokens;
}

{
  // The rescale notice is a warning when it left a token alone, and names the
  // import that token is waiting on, the frontage; with nothing kept it is the
  // plain count.
  const { PRIORITY, registerTable, resetTables } = await import(root("scripts/lib/tables.mjs").href);
  const { SIZE_DOC, SIZE_TABLE, SIZE_ROW, SQUARE_FEET } = await import(root("scripts/monsters/sizes.mjs").href);
  const importSizes = ({ frontage = null } = {}) => {
    resetTables();
    if (frontage) registerTable({ id: SIZE_DOC, tables: { [SIZE_TABLE]: { [SIZE_ROW]: frontage } } }, { priority: PRIORITY.WORLD });
  };
  const scene = makeScene({ units: "ft", distance: SQUARE_FEET });
  setup({ family: "hexRows", scene, units: "ft" });
  const tokenOf = (id, sizeKey = null) => {
    const extras = sizeKey ? { size: sizeKey } : undefined;
    return { id, width: 1, height: 1, getFlag: (_ns, key) => (key === "extras" ? extras : undefined), actor: { documentName: "Actor", type: "monster", getFlag: (_ns, key) => (key === "extras" ? extras : undefined) } };
  };
  scene.updateEmbeddedDocuments = async () => {};
  const rescale = App.DEFAULT_OPTIONS.actions.rescaleTokens;
  const lastNote = () => {
    const [level, text] = notes.at(-1);
    return { level, key: keyOf(text), data: text.includes("{") ? JSON.parse(text.slice(text.indexOf("{"))) : null };
  };

  resetTables();
  scene.tokens = [];
  await rescale.call(app);
  assert.deepEqual([lastNote().level, lastNote().key], ["info", "tokens.rescaled"], "nothing left alone: the plain count");

  // Nothing imported: a token with no category is one square and is sized, a
  // categorised one is kept for want of its frontage, and the warning names it.
  scene.tokens = [tokenOf("t1", "large"), tokenOf("t2")];
  await rescale.call(app);
  let note = lastNote();
  assert.deepEqual([note.level, note.key], ["warn", "tokens.rescaledKept"], "a token with no imported footprint is a warning, not an info");
  assert.equal(note.data.count, 0, "the token with no category already stands at one square, so nothing was resized");
  assert.equal(note.data.kept, 1, "the categorised token kept its size");
  assert.equal(keyOf(note.data.missing), "tokens.missingFrontage", "the frontage is what is named");

  // A token with no category that is not one square is resized with nothing imported.
  scene.tokens = [{ ...tokenOf("t3"), width: 2, height: 2 }];
  await rescale.call(app);
  note = lastNote();
  assert.deepEqual([note.level, note.key], ["info", "tokens.rescaled"], "nothing kept: the plain count");
  assert.equal(note.data.count, 1, "the token with no category took the square's size");

  // The frontage imported: every token is sized, and the notice is the plain count.
  importSizes({ frontage: { large: "2 x 2" } });
  scene.tokens = [tokenOf("t1", "large"), tokenOf("t2")];
  await rescale.call(app);
  note = lastNote();
  assert.deepEqual([note.level, note.key], ["info", "tokens.rescaled"], "all imported: an info with no kept clause");
  assert.equal(note.data.count, 1, "the 2 × 2 token grew to its frontage; the one-square token already stood at one square");
  resetTables();
}

{
  // Bake. An upright fit whose X and Y differ is offered Bake, and the press
  // reaches the bake: it writes a corrected image and points the scene at it.
  const scene = makeScene({ type: 1 });
  setup({ family: "square", scene });
  session.independentXY = true;
  session.samples = { squares: [{ x: 100, y: 80, w: 60, h: 90, across: 1, down: 1 }, { x: 160, y: 80, w: 60, h: 90, across: 1, down: 1 }, { x: 100, y: 170, w: 60, h: 90, across: 1, down: 1 }], corners: [], scale: null };
  const fit = session.fit;
  assert.ok(fit?.ok, "the boxes fit");
  assert.ok(!fit.u, "an upright fit carries no basis vectors");
  assert.ok(Math.abs(fit.sizeX - fit.sizeY) / Math.max(fit.sizeX, fit.sizeY) > 0.05, "and its axes differ");
  const c = await ctx();
  assert.equal(c.canBake, true, "Bake is offered for an upright fit whose cells are not square");

  // The stand-ins the bake draws through: a renderer, a file upload, the scene write.
  const prior = { PIXI: globalThis.PIXI, user: game.user, app: canvas.app, apps: foundry.applications.apps };
  const matrices = [];
  class Container {
    transform = { setFromMatrix: (m) => matrices.push(m) };
    addChild() {}
    destroy() {}
  }
  globalThis.PIXI = {
    Sprite: class {},
    Texture: class {},
    Container,
    Matrix: class { constructor(...v) { this.v = v; } },
    RenderTexture: { create: () => ({ destroy() {} }) },
  };
  game.user = { isGM: true, can: () => true };
  canvas.app = { renderer: { render() {}, extract: { base64: async () => "data:image/webp;base64,AAAA" } } };
  const uploads = [];
  foundry.applications.apps = { FilePicker: { upload: async (...args) => (uploads.push(args), { path: "uploads/map-aligned.webp" }) } };
  try {
    notes.length = 0;
    session.bakedFit = null;
    await App.DEFAULT_OPTIONS.actions.bake.call(app);
    assert.equal(uploads.length, 1, "the press reached the bake and uploaded the corrected image");
    assert.equal(scene.background.src, "uploads/map-aligned.webp", "the scene is pointed at the corrected image");
    assert.equal(matrices.length, 1);
    const [a, b, cc, d] = matrices[0].v;
    near(a * fit.sizeX, d * fit.sizeY, 1e-6, "each axis is stretched to the same cell edge");
    near(b, 0, 1e-9, "no shear on the first axis");
    near(cc, 0, 1e-9, "no shear on the second");
    assert.equal(notes.at(-1)[0], "info");
    assert.equal(keyOf(notes.at(-1)[1]), "bake.done");
    assert.ok(session.bakedFit?.ok && session.bakedFit.sizeX === session.bakedFit.sizeY, "the retained fit is the square one");

    // A press that cannot proceed says why; it never returns silently.
    notes.length = 0;
    uploads.length = 0;
    game.user = { isGM: true, can: () => false };
    scene.background.src = "map.webp";
    await App.DEFAULT_OPTIONS.actions.bake.call(app);
    assert.deepEqual(notes.map(([level, text]) => [level, keyOf(text)]), [["warn", "warn.noUpload"]], "no upload permission: a warning that says so");
    assert.equal(uploads.length, 0);

    game.user = { isGM: true, can: () => true };
    notes.length = 0;
    scene.background.src = null;
    await App.DEFAULT_OPTIONS.actions.bake.call(app);
    assert.deepEqual(notes.map(([level, text]) => [level, keyOf(text)]), [["warn", "warn.noBackground"]], "no background image: a warning that says so");

    scene.background.src = "map.webp";
    session.bakedFit = { ...session.bakedFit, sizeX: 0, sizeY: 0 };
    session.samples = { squares: [], corners: [], scale: null };
    notes.length = 0;
    await App.DEFAULT_OPTIONS.actions.bake.call(app);
    assert.deepEqual(notes.map(([level, text]) => [level, keyOf(text)]), [["warn", "bake.degenerate"]], "a fit with no cell shape: a warning that says so");

    session.bakedFit = null;
    notes.length = 0;
    await App.DEFAULT_OPTIONS.actions.bake.call(app);
    assert.deepEqual(notes.map(([level, text]) => [level, keyOf(text)]), [["warn", "bake.noFit"]], "no fit at all: a warning that says so");

    canvas.scene = null;
    notes.length = 0;
    await App.DEFAULT_OPTIONS.actions.bake.call(app);
    assert.deepEqual(notes.map(([level, text]) => [level, keyOf(text)]), [["warn", "bake.noScene"]], "no scene: a warning that says so");
  } finally {
    globalThis.PIXI = prior.PIXI;
    game.user = prior.user;
    canvas.app = prior.app;
    foundry.applications.apps = prior.apps;
    session.independentXY = false;
  }
}

{
  // The window names its scene and follows a scene change.
  const first = makeScene({ id: "S1", name: "Alpha" });
  const second = makeScene({ id: "S2", name: "Beta" });
  setup({ family: "square", scene: first });
  assert.equal(keyOf(app.title), "titleScene", "the title carries the scene");
  assert.deepEqual(JSON.parse(app.title.slice(app.title.indexOf("{"))), { scene: "Alpha" }, "and names it");
  const heading = { nodeType: 1, textContent: "" };
  app.window = { title: heading };
  await app._onRender({}, {});
  assert.equal(JSON.parse(heading.textContent.slice(heading.textContent.indexOf("{"))).scene, "Alpha", "the heading shows it");
  canvas.scene = second;
  await app._onRender({}, {});
  assert.equal(JSON.parse(heading.textContent.slice(heading.textContent.indexOf("{"))).scene, "Beta", "a render after a scene change rewrites the heading");
  canvas.scene = null;
  assert.equal(keyOf(app.title), "title", "with no scene it is the plain title");
  app.window = undefined;

  // openAssistant: the viewed scene opens at once; another is viewed first, then opened.
  const { openAssistant } = await import(root("scripts/battlemap/assistant-app.mjs").href);
  canvas.scene = first;
  const order = [];
  const render = App.prototype.render;
  App.prototype.render = function (...args) {
    order.push(`render:${canvas.scene?.id}`);
    return render.apply(this, args);
  };
  try {
    const shown = openAssistant();
    assert.ok(!(shown instanceof Promise) && shown, "no scene: synchronous, the app comes back");
    assert.equal(openAssistant(first), shown, "the viewed scene: synchronous too");
    assert.deepEqual(order, ["render:S1", "render:S1"]);
    assert.equal(first.viewed, 0, "the viewed scene is not viewed again");

    order.length = 0;
    const view = second.view;
    second.view = async () => {
      order.push("view");
      await view();
    };
    const pending = openAssistant(second);
    assert.ok(pending instanceof Promise, "another scene: a Promise of the app");
    assert.deepEqual(order, ["view"], "nothing renders before the scene is viewed");
    assert.equal(await pending, shown);
    assert.deepEqual(order, ["view", "render:S2"], "the scene is viewed first, then the panel opens on it");

    game.user.isGM = false;
    assert.equal(openAssistant(second), null, "a non-GM gets nothing");
  } finally {
    game.user.isGM = true;
    App.prototype.render = render;
  }
  canvas.scene = null;
}

/* -------------------------------------------- */
/*  Staying current with the scene              */
/* -------------------------------------------- */

{
  // A flag-only scene update redraws no canvas, so the session re-plans on the update itself.
  const scene = makeScene({ units: "mi", distance: 3, flag: { autoScale: true } });
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "mi" });
  await ctx();
  await applyGrid.call(app);
  await tick();
  let c = await app.last;
  assert.equal(c.canApply, false, "applied: nothing left to write");
  assert.equal(flagOf(scene).autoScale, false);

  // The Judge turns auto-size back on in Scene configuration: a flag, nothing else.
  scene.flags[MODULE_ID][FLAG] = { ...flagOf(scene), autoScale: true };
  const before = app.renders;
  assert.equal(session.onSceneUpdated(scene), true);
  assert.equal(app.renders, before + 1, "the panel re-renders on a flag-only update of its scene");
  c = await app.last;
  assert.equal(c.canApply, true, "the plan now sees a scene that differs from what Apply would write");
  assert.equal(c.matchesLine, null);

  // Another scene's update moves nothing.
  const stranger = makeScene({ id: "S9" });
  assert.equal(session.onSceneUpdated(stranger), false);
  assert.equal(app.renders, before + 1);
}

{
  // The travel system chosen in the panel lands as a flag-only update; the panel it came from re-plans.
  const system = TRAVEL_MODES[2];
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  await ctx();
  await applyGrid.call(app);
  await tick();
  assert.equal((await app.last).canApply, false, "a matching scene");
  await submit.call(app, null, null, { object: { gridFamily: "hexRows", mapSystem: system, mapCellFeet: "3" } });
  await tick();
  assert.equal(flagOf(scene).mapSystem, system, "the select writes the scene's own record");
  const c = await app.last;
  assert.equal(keyOf(c.matchesLine), "apply.matches", "the render after the write sees the scene holding what the select shows");
}

{
  // Every typed value is in the session before the first notification, and the last notification carries the counts too.
  const scene = makeScene({ type: 1 });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0, 180)] } });
  const seen = [];
  const stop = session.subscribe(() => seen.push({ worth: session.opts.mapCellFeet, out: session.opts.outputFeet, across: session.samples.squares[0].across, down: session.samples.squares[0].down }));
  await submit.call(app, null, null, { object: { mapCellFeet: "8", outputFeet: "4", "boxCells.0.x": "3", "boxCells.0.y": "2" } });
  stop();
  assert.ok(seen.length >= 1);
  for (const s of seen) {
    assert.equal(s.worth, 8, "no notification fires before the typed worth is stored");
    assert.equal(s.out, 4, "nor before the output");
  }
  assert.equal(seen.at(-1).across, 3, "the last notification carries the new across count");
  assert.equal(seen.at(-1).down, 2, "and the new down count");
}

{
  // One submit is one render, however many counts it posts: the writes run in a batch and the session announces once.
  const scene = makeScene({ type: 1 });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0), squareBox(0, 1), squareBox(0, 2)] } });
  const heard = [];
  const stop = session.subscribe(() => heard.push(session.samples.squares.map((b) => `${b.across}x${b.down}`).join(",")));
  await submit.call(app, null, null, {
    object: { mapCellFeet: "8", "boxCells.0.x": "2", "boxCells.0.y": "3", "boxCells.1.x": "4", "boxCells.1.y": "1", "boxCells.2.x": "5", "boxCells.2.y": "6" },
  });
  stop();
  assert.equal(app.renders, 1, "three boxes' counts on the square family render the window once");
  assert.equal(heard.length, 1, "and every other subscriber is told once");
  assert.equal(heard[0], "2x3,4x1,5x6", "after the last count is stored");
}

{
  // The same on a hex family, where each render also reads the scene for its probes.
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  await submit.call(app, null, null, { object: { gridFamily: "hexCols", mapCellFeet: "4" } });
  assert.equal(app.renders, 1, "a field change on a hex family renders the window once");
  assert.equal(session.gridFamily, "hexCols");
  assert.equal(session.opts.mapCellFeet, 4);
}

{
  // A submit the session ignores still re-draws the window, once.
  const scene = makeScene({ type: 1 });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0)] } });
  const setSetup = session.setSetup;
  session.setSetup = () => {};
  try {
    await submit.call(app, null, null, { object: { mapCellFeet: "8" } });
  } finally {
    session.setSetup = setSetup;
  }
  assert.equal(app.renders, 1, "nothing announced: the submit renders the window itself");
}

{
  // session.batch: notifications inside it coalesce into one, nested batches fire at the outermost end, a throw releases the hold.
  const scene = makeScene({ type: 1 });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0)] } });
  let heard = 0;
  const stop = session.subscribe(() => heard++);
  try {
    const during = [];
    const fired = session.batch(() => {
      session.setSetup({ units: "ft" });
      session.setBoxSpan(0, "x", 2);
      during.push(heard);
      session.batch(() => session.setBoxSpan(0, "y", 3));
      during.push(heard);
    });
    assert.deepEqual(during, [0, 0], "nothing is announced while the batch is open, a nested one included");
    assert.equal(heard, 1, "two notifying calls inside one batch fire the listeners once");
    assert.equal(fired, true, "and the batch says it announced");

    heard = 0;
    assert.equal(session.batch(() => {}), false, "a batch that changed nothing announces nothing");
    assert.equal(heard, 0);

    assert.throws(() => session.batch(() => {
      session.setBoxSpan(0, "x", 4);
      throw new Error("boom");
    }), /boom/);
    assert.equal(heard, 1, "a throw inside still announces what changed before it");
    session.setBoxSpan(0, "x", 5);
    assert.equal(heard, 2, "and releases the hold: a later change announces at once");
  } finally {
    stop();
  }
}

{
  // A hex the scene cannot report closes by changing the family and changing back; the cache holds until then.
  clones.broken = true;
  try {
    const scene = makeScene();
    setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
    assert.ok((await ctx()).needLines.map(keyOf).includes("needs.hexProbe"));
    clones.broken = false;
    assert.ok((await ctx()).needLines.map(keyOf).includes("needs.hexProbe"), "re-reading the same choice asks the scene nothing new");
    session.setSetup({ gridFamily: "hexCols" });
    session.setSetup({ gridFamily: "hexRows" });
    assert.ok(!(await ctx()).needLines.map(keyOf).includes("needs.hexProbe"), "another family and back asks again");
  } finally {
    clones.broken = false;
  }
}

{
  // The cached hex fit follows the picture without a notice: a wider picture over the same scene reads the same boxes differently.
  const original = TEX.width;
  const probe = LATTICE.hexRows.probe;
  const boxes = [0, 1, 2].map((n) => hexBox("hexRows", [0, 0, 1][n], [0, 1, 1][n], { kx: 61.4 / probe.refW, ky: 94.6 / probe.refH, ox: 200, oy: 90 }));
  try {
    TEX.width = 3000;
    setup({ family: "hexRows", scene: makeScene(), samples: { squares: boxes }, opts: { mapCellFeet: 3 }, units: "ft" });
    assert.equal(session.fit.ok, true, "stretched, the boxes are one hex each");
    TEX.width = 4000;
    assert.equal(session.fit.ok, false, "unstretched, the same boxes are not: the fit was asked again");
  } finally {
    TEX.width = original;
  }
}

{
  // A same-scene redraw and an update of the scene each ask it for its hex again.
  clones.broken = true;
  try {
    const scene = makeScene();
    setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
    assert.ok((await ctx()).needLines.map(keyOf).includes("needs.hexProbe"));
    clones.broken = false;
    session.onCanvasReady();
    assert.ok(!(await ctx()).needLines.map(keyOf).includes("needs.hexProbe"), "the redraw invalidates the cached probe");
    clones.broken = true;
    session.setSetup({ gridFamily: "hexCols" });
    session.setSetup({ gridFamily: "hexRows" });
    assert.ok((await ctx()).needLines.map(keyOf).includes("needs.hexProbe"));
    clones.broken = false;
    assert.equal(session.onSceneUpdated(scene), true);
    assert.ok(!(await ctx()).needLines.map(keyOf).includes("needs.hexProbe"), "a scene update invalidates the cached probe");
  } finally {
    clones.broken = false;
  }
}

{
  // A hex solve takes the probe it is handed, and refuses one that is null.
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  const out = solveHexCalibration(scene, session.fit, { gridSize: 100, outputFeet: 3, family: "hexRows", probe: null });
  assert.deepEqual(out, { ok: false, reason: "badSolution" });
}

{
  // The even-offset variant is asked of the scene as its own lattice: boxes drawn on it fit it.
  const boxes = [hexBox("hexRows", 0, 0, { even: true }), hexBox("hexRows", 0, 1, { even: true }), hexBox("hexRows", 1, 1, { even: true }), hexBox("hexRows", 1, 2, { even: true })];
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: boxes }, opts: { mapCellFeet: 3 }, units: "ft", hexEven: true });
  const fit = session.fit;
  assert.equal(fit.ok, true);
  assert.equal(fit.confidence, "tight", "the boxes sit on the even lattice");
  assert.deepEqual((await ctx()).warnLines, []);
  await applyGrid.call(app);
  assert.equal(scene.grid.type, 3, "the even variant of the rows family is the type written");
}

/* -------------------------------------------- */
/*  What the panel names and keeps              */
/* -------------------------------------------- */

{
  // The body part's root is the scroller, so retention names the root itself.
  assert.deepEqual(App.PARTS.body.scrollable, [""], "the body part keeps its scroll across a re-render");

  // A swatch's label is a world's own table text: written as text, never parsed as HTML.
  const palette = read("templates/battlemap/terrain-palette.hbs");
  const swatch = /<button[^>]*data-brush="\{\{key\}\}"[^>]*>/.exec(palette)?.[0] ?? "";
  assert.match(swatch, /data-tooltip-text="\{\{label\}\}"/, "a swatch's world label goes in data-tooltip-text");
  assert.doesNotMatch(swatch, /data-tooltip="\{\{label\}\}"/, "and not in data-tooltip, which renders HTML");
}

{
  // The grid-size hint names the cell the family writes.
  setup({ family: "hexRows", scene: makeScene(), samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  assert.equal(keyOf((await ctx()).gridPxHint), "scale.gridPxHintHex", "a hex family's hint speaks of a hex");
  setup({ family: "square", scene: makeScene({ type: 1 }), samples: { squares: [squareBox(0, 0)] } });
  assert.equal(keyOf((await ctx()).gridPxHint), "scale.gridPxHint", "a square family keeps the square's hint");
}

/* -------------------------------------------- */
/*  Where each figure came from                  */
/* -------------------------------------------- */

/** A stand-in lang line, back into its key and its figures; `rest` is any line joined after it. */
const said = (line) => {
  const text = String(line);
  const at = text.indexOf("{");
  let depth = 0;
  let end = at;
  do {
    depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    end++;
  } while (depth > 0 && end < text.length);
  return Object.defineProperty({ key: text.slice(0, at), data: JSON.parse(text.slice(at, end)) }, "rest", { value: text.slice(end).trim() });
};
/** A line that opens "Typed by hand." and then says what the empty field would hold. */
const typedThen = (line) => {
  const [typed, ...rest] = String(line).split(" ");
  assert.equal(typed, "tip.typed{}", "the line opens by saying the figure was typed");
  return said(rest.join(" "));
};

{
  // Square family, no bar: the chips are the ladder, each naming its multiple of the scene's grid distance.
  const scene = makeScene({ type: 1, distance: 5, units: "ft" });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0, 180)] }, units: "ft" });
  let c = await ctx();
  assert.equal(c.fitOk, true);
  const ladder = c.mapChips.map((chip) => ({ value: chip.value, tip: said(chip.tip) }));
  assert.deepEqual(ladder.map((l) => [l.value, l.tip.key, l.tip.data.step]), [[5, "tip.chipLadder", 1], [10, "tip.chipLadder", 2], [50, "tip.chipLadder", 10], [100, "tip.chipLadder", 20]], "each rung says which multiple it is");
  assert.deepEqual(ladder[1].tip.data, { value: 10, units: c.unitLabel, step: 2, distance: 5, sceneUnits: "ft" }, "of the scene's own grid distance");
  assert.deepEqual(said(c.mapChips[0].aria), { key: "tip.chipAria", data: { field: "fields.mapCellFeet{}", value: 5, units: c.unitLabel } }, "a chip is named by the field it fills");
  assert.deepEqual(c.outputChips.map((chip) => said(chip.tip).key), Array(4).fill("tip.chipLadder"), "the output chips read the same ladder");
  assert.equal(said(c.outputChips[0].aria).data.field, "scale.output{}","and are named by their own field");
  assert.deepEqual(said(c.mapCellTip), { key: "tip.mapCellScene", data: { value: 5, units: c.unitLabel } }, "an empty cell field stands on the scene's distance");
  assert.deepEqual(said(c.outputTip), { key: "tip.outputSquare", data: { value: 5, units: c.unitLabel } });
  const size = said(c.gridSizeTip);
  assert.equal(size.key, "tip.gridSizeSquare", "the size keeps the map as it is");
  assert.equal(size.data.px, c.gridSizePx, "and names the very figure the placeholder shows");

  // Typed in the cell field: its chips are rounded from it, and the tip says it was typed.
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0, 180)] }, opts: { mapCellFeet: 7, outputFeet: 20, gridSizePx: 120 }, units: "ft" });
  c = await ctx();
  assert.ok(c.mapChips.length > 0 && c.mapChips.every((chip) => said(chip.tip).key === "tip.chipNearTyped" && said(chip.tip).data.raw === 7), "chips near a typed figure say so");
  assert.deepEqual(typedThen(c.mapCellTip), { key: "tip.mapCellScene", data: { value: 5, units: c.unitLabel } }, "a typed cell worth says what clearing it returns to");
  assert.equal(typedThen(c.outputTip).key, "tip.outputSquare");
  assert.equal(typedThen(c.gridSizeTip).key, "tip.gridSizeHeld", "a held size no longer keeps the map as it is, and does not say so");
  assert.ok(c.gridSizeTip.includes("tip.heldMax"), "a 180 px cell asked to be worth 7 ft in 20 ft squares is past the ceiling, and says it was held");

  // With a bar read: the chips are rounded from the bar's reading and the field's empty case is the bar.
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0, 180)], scale: { x1: 100, y1: 900, x2: 700, y2: 900 } }, opts: { scaleValue: 100 }, units: "ft" });
  c = await ctx();
  assert.ok(c.barFeet > 0, "a bar with a reading measures the cell");
  assert.ok(c.mapChips.length > 0 && c.mapChips.every((chip) => said(chip.tip).key === "tip.chipNearBar" && said(chip.tip).data.bar === c.barFeet), "chips near the bar's reading say so");
  assert.equal(said(c.mapCellTip).key, "tip.mapCellBar");
  assert.equal(said(c.mapCellTip).data.value, c.barFeet);

  // Rows: a corner and the bar say how they were measured.
  setup({ family: "square", scene, samples: { corners: [{ x: 10.4, y: 20.6 }], scale: { x1: 0, y1: 0, x2: 30, y2: 40 } } });
  c = await ctx();
  assert.deepEqual(said(c.cornerRows[0].tip), { key: "tip.corner", data: { x: 10, y: 21 } }, "a corner's figures are the ones its row shows");
  assert.deepEqual(said(c.scaleRow.tip), { key: "tip.scaleBar", data: { px: 50 } });

  // No cell and nothing typed: the size field says what it waits on.
  setup({ family: "square", scene });
  c = await ctx();
  assert.equal(c.gridSizeTip, "tip.gridSizeNone{}");
}

{
  // Hex: the size is the fitted hex as it lies on the canvas.
  const scene = makeScene();
  setup({ family: "hexRows", scene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  const c = await ctx();
  assert.equal(said(c.gridSizeTip).key, "tip.gridSizeHex");
  assert.equal(said(c.gridSizeTip).data.px, c.gridSizePx);
  assert.deepEqual(c.mapChips.map((chip) => said(chip.tip).key), Array(c.mapChips.length).fill("tip.chipNearTyped"), "a hex map's chips come only from a figure typed or a bar read");
  assert.equal(said(c.mapChips[0].aria).data.field, "fields.mapCellHex{}");
}

{
  // Scale-only: the ruler cell is a comfortable one, and a held size shows the arithmetic.
  const scene = makeScene({ type: 0, distance: 5, units: "ft" });
  const bar = { x1: 100, y1: 900, x2: 700, y2: 900 };
  setup({ family: "scale", scene, samples: { scale: bar }, opts: { scaleValue: 60 }, units: "ft" });
  let c = await ctx();
  assert.equal(c.pxPerUnit, 10, "a 600 px bar reading 60 is 10 canvas px per unit");
  assert.ok(c.outputChips.length > 0 && c.outputChips.every((chip) => said(chip.tip).key === "tip.chipRuler" && said(chip.tip).data.px === 100 && said(chip.tip).data.cell === 10), "ruler chips name the cell that draws about 100 canvas px");
  assert.equal(said(c.outputChips[0].aria).data.field, "scale.rulerCell{}");
  assert.deepEqual(said(c.outputTip), { key: "tip.outputRuler", data: { value: 10, units: c.unitLabel, px: 100 } });
  assert.deepEqual(said(c.gridSizeTip), { key: "tip.gridSizeScale", data: { px: 100 } });
  assert.equal(c.scaleClampedTip, null, "no warning, no arithmetic");

  // A distance whose size is past the panel's ceiling: held, with the figure and the arithmetic.
  setup({ family: "scale", scene, samples: { scale: bar }, opts: { scaleValue: 6000, outputFeet: 10000 }, units: "ft" });
  c = await ctx();
  assert.equal(c.scaleClamped, true);
  assert.deepEqual(said(c.scaleClampedTip), { key: "tip.clampedMax", data: { size: 300, perUnit: 0.1, distance: 3000, units: c.unitLabel } }, "the warning's own figures: 300 px over 0.1 px per unit");
  assert.equal(c.scaleDistance, 3000);
  const held = c.gridSizeTip.split(" ");
  assert.ok(c.gridSizeTip.includes("tip.heldMax") && c.gridSizeTip.includes('"max":300'), `the size field names the ceiling that held it: ${held.join(" ")}`);

  // And under Foundry's floor.
  setup({ family: "scale", scene, samples: { scale: bar }, opts: { scaleValue: 6000, outputFeet: 1 }, units: "ft" });
  c = await ctx();
  assert.equal(said(c.scaleClampedTip).key, "tip.clampedMin");
  assert.equal(said(c.scaleClampedTip).data.size, 50);
  assert.ok(c.gridSizeTip.includes("tip.heldMin") && c.gridSizeTip.includes('"min":50'), "the size field names the floor that held it");

  // Scale-only with no cell drawn, no bar read and nothing typed has no square to match: the output default is the scene's distance.
  setup({ family: "scale", scene, units: "ft" });
  c = await ctx();
  assert.deepEqual(said(c.outputTip), { key: "tip.mapCellScene", data: { value: 5, units: c.unitLabel } }, "the field's default is said to be the scene's distance");

  // A size typed by hand pins the solve; the tip still says what clearing it would return to.
  setup({ family: "scale", scene, samples: { scale: bar }, opts: { scaleValue: 60, gridSizePx: 150 }, units: "ft" });
  c = await ctx();
  assert.deepEqual(typedThen(c.gridSizeTip), { key: "tip.gridSizeScale", data: { px: 100 } }, "the figure after Typed by hand. is the one the empty field would hold");
  assert.equal(c.gridSizePx, 150, "while the placeholder shows what was typed");
}

{
  // The rendered body: every chip carries its name and its tooltip as text, never a `title`; the rows and the box inputs carry theirs.
  const template = Handlebars.create();
  template.registerHelper("localize", (key, opts) => `${key}${opts?.hash && Object.keys(opts.hash).length ? JSON.stringify(opts.hash) : ""}`);
  template.registerHelper("checked", (v) => (v ? "checked" : ""));
  const render = template.compile(read("templates/battlemap/assistant-body.hbs"));
  const plain = (html) => html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#x3D;/g, "=").replace(/&amp;/g, "&");
  const scene = makeScene({ type: 1, distance: 5, units: "ft" });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0, 180)], corners: [{ x: 10, y: 20 }], scale: { x1: 100, y1: 900, x2: 700, y2: 900 } }, units: "ft" });
  const c = await ctx();
  const html = plain(render(c));
  assert.ok(!/\btitle=/.test(html), "no title attribute: the tooltip manager shows them");
  for (const action of ["mapChip", "outputChip"]) {
    const buttons = [...html.matchAll(new RegExp(`<button[^>]*data-action="${action}"[^>]*>`, "g"))].map((m) => m[0]);
    assert.equal(buttons.length, c.mapChips.length, `one ${action} button per chip`);
    for (const b of buttons) assert.ok(/aria-label="tip\.chipAria/.test(b) && /data-tooltip-text="tip\.chip/.test(b), `${action} is named and has its tooltip: ${b}`);
  }
  assert.ok(html.includes(`data-tooltip-text="${c.cornerRows[0].tip}"`), "a corner row carries its tooltip");
  assert.ok(html.includes(`data-tooltip-text="${c.scaleRow.tip}"`), "the bar's row carries its tooltip");
  assert.ok(/name="mapCellFeet"[^>]*data-tooltip-text="tip\.mapCellScene/.test(html), "the cell field carries its tooltip");
  assert.ok(/name="outputFeet"[^>]*data-tooltip-text="tip\.outputSquare/.test(html), "the output field carries its tooltip");
  assert.ok(/name="gridSizePx"[^>]*data-tooltip-text="tip\.gridSizeSquare/.test(html), "the size field carries its tooltip");
  assert.equal([...html.matchAll(/name="boxCells\.\d+\.[xy]"[^>]*data-tooltip=""/g)].length, 2, "a box row's two inputs show their names on hover");
}

{
  // Clear all samples and Restore, through the panel: the line, the button, the action and the apply.
  const template = Handlebars.create();
  template.registerHelper("localize", (key, opts) => `${key}${opts?.hash && Object.keys(opts.hash).length ? JSON.stringify(opts.hash) : ""}`);
  template.registerHelper("checked", () => "");
  const render = template.compile(read("templates/battlemap/assistant-body.hbs"));
  const restore = App.DEFAULT_OPTIONS.actions.restoreSamples;
  const scene = makeScene({ type: 1 });
  setup({ family: "square", scene, samples: { squares: [squareBox(0, 0, 180)], corners: [{ x: 10, y: 20 }] }, opts: { mapCellFeet: 5 }, units: "ft" });
  let c = await ctx();
  assert.equal(c.clearedLine, null, "nothing cleared, no line");
  assert.ok(!render(c).includes('data-action="restoreSamples"'), "and no Restore button");
  assert.ok(c.sampleSummary.includes("samples.countBox") && c.sampleSummary.includes("samples.countCorner"), "the card's summary reads the session helper");

  const held = session.samples;
  session.clearSamples();
  c = await ctx();
  assert.ok(c.clearedLine.startsWith("samples.clearedLine") && c.clearedLine.includes("samples.countBox"), "the line names what was cleared");
  assert.ok(c.restoreAria.startsWith("samples.restoreAria") && c.restoreAria.includes("samples.countCorner"), "and the button is named by it");
  const html = render(c);
  assert.ok(/data-action="restoreSamples"[^>]*aria-label="samples\.restoreAria[^>]*data-tooltip=""/.test(html), "Restore is a button with its name on hover");
  assert.ok(html.indexOf("restoreSamples") < html.indexOf("setup.family"), "and it leads the body");

  restore.call(app);
  assert.equal(session.samples, held, "pressing it puts the same samples back");
  c = await ctx();
  assert.equal(c.clearedLine, null, "and the line goes");

  // An apply that writes the scene leaves nothing to restore.
  const hexScene = makeScene();
  setup({ family: "hexRows", scene: hexScene, samples: { squares: rowBoxes() }, opts: { mapCellFeet: 3 }, units: "ft" });
  await ctx();
  session.cleared = { samples: { squares: [], corners: [], scale: null }, bakedFit: null };
  await applyGrid.call(app);
  assert.ok(hexScene.writes.length > 0, "the apply wrote");
  assert.equal(session.cleared, null, "and what was cleared is no longer offered");
}

{
  // The Map modes window's opacity: its figure as text, a name, a tooltip, and in Terrain a reason in view.
  const template = Handlebars.create();
  template.registerHelper("localize", (key, opts) => `${key}${opts?.hash && Object.keys(opts.hash).length ? JSON.stringify(opts.hash) : ""}`);
  const render = template.compile(read("templates/battlemap/map-modes.hbs"));
  const base = { modes: [], rows: [], opacity: 85, opacityFloor: 20, handout: false, hexScene: true };
  const slider = (html) => /<input type="range"[^>]*>/.exec(html)?.[0] ?? "";
  const mode = render({ ...base, terrain: false });
  assert.doesNotMatch(slider(mode), /disabled/, "a mode's slider is live");
  assert.match(slider(mode), /aria-label="ACKS-BATTLEMAP\.mapMode\.opacity"/, "the slider names itself");
  assert.match(slider(mode), /data-tooltip="ACKS-BATTLEMAP\.mapMode\.opacityTip"/, "and carries its tooltip");
  assert.match(mode, /<output[^>]*>ACKS-BATTLEMAP\.mapMode\.opacityFigure[^<]*value[^<]*85[^<]*<\/output>/, "its figure is text beside it");
  assert.doesNotMatch(mode, /mapMode\.opacityTerrain/, "no Terrain reason off Terrain");
  const terrain = render({ ...base, terrain: true });
  assert.match(slider(terrain), /disabled/, "in Terrain the slider is disabled");
  assert.match(terrain, /<p class="hint">ACKS-BATTLEMAP\.mapMode\.opacityTerrain<\/p>/, "with the reason as a visible line");
  assert.match(terrain, /<output[^>]*>ACKS-BATTLEMAP\.mapMode\.opacityFigure/, "and the stored figure still shown");
  const app = read("scripts/battlemap/map-modes.mjs");
  assert.match(app, /addEventListener\("input"/, "the figure follows the slider while it is dragged");
}

{
  // The map tools speak the party sheet's words for its modes and the face's word for none.
  const lang = JSON.parse(read("lang/en.json"));
  const at = (k) => lang[k] ?? k.split(".").reduce((o, p) => o?.[p], lang);
  assert.equal(at("ACKS-BATTLEMAP.system.delve"), at("ACKS-FORMATION.strip.modeDelve"), "delve");
  assert.equal(at("ACKS-BATTLEMAP.system.journey"), at("ACKS-FORMATION.travel.legend"), "journey");
  assert.equal(at("ACKS-BATTLEMAP.system.settlement"), at("ACKS-FORMATION.settlement.legend"), "settlement");
  assert.equal(at("ACKS-BATTLEMAP.setup.systemNone").toLowerCase(), at("ACKS-BATTLEMAP.nav.none").toLowerCase(), "the clearing entry names the state the face shows");
  // The corners hint names the box, and the section it sits under, that let the fit see skew.
  const corners = at("ACKS-BATTLEMAP.modeHint.corners");
  assert.ok(corners.includes(at("ACKS-BATTLEMAP.fit.allowSkew")) && corners.includes(at("ACKS-BATTLEMAP.fit.title")), corners);
}

console.log("battlemap panel: ok");
