/**
 * A region's map and its zones, imported end to end against mocked Foundry.
 *
 * What this guards is a region a Judge would otherwise meet broken: a hex map
 * whose drawn cells sit between Foundry's, a site token on a second copy of a
 * market instead of the market, a zone laid twice over one map, a zone that
 * waits forever for a map from a book that was never opened, and a city map
 * whose creation data quietly changed because a region learned to be built.
 *
 * Every book, id, outline and figure here is invented (books `zz`, `yy`,
 * `xx`); no printed word or number appears. The mocks are Collection-SHAPED
 * (values iterate, `find`/`filter`/`some` over a Map) and the hex lattice is a
 * real offset-column lattice, so the code under test asks the questions it
 * asks live: `clone`, `getDimensions`, `getCenterPoint`, `getOffsetRange`,
 * `getVertices`. The PDF is two pages built in memory: an image placement for
 * the anchor and three text runs for a zone's figures.
 */
import { readFileSync } from "node:fs";
import { OPS } from "../../vendor/pdfjs/pdf.mjs";
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { LOCATION_TYPE } from "../../scripts/location/constants.mjs";
import { DISTRICT_TYPE } from "../../scripts/formation/district-find.mjs";
import { libraryPackLabel } from "../../scripts/lib/library.mjs";
import {
  sceneFrame, sceneData, districtRegionData, placeTokenAt, ringToScene, pointInRing, afterDarkShift, bandOfSection,
  GRID_SCENE_PADDING, zoneMovedBy, zoneRegionData,
} from "../../scripts/importer/scene-binding.mjs";
import {
  initCookbook, loadCookbook, cookbookImportPoiPlaces, cookbookImportScenes, cookbookImportJournals, cookbookImportMarketProfiles, gridScenePlan,
  mapCreateData, regionSiteClaim, siteBindPatch, forgetImportedIndex, repairHeldMap, holdingLibrary, importedDocs,
} from "../../scripts/importer/importing.mjs";
import { withErratumNote } from "../../scripts/importer/market-profile-binding.mjs";
import { importTradeRoutes } from "../../scripts/importer/importing/trade-routes.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { textHash } from "../../scripts/importer/text-spans.mjs";
import { mergedTally } from "../../scripts/importer/refresh.mjs";
import { MAP_BOOKS } from "../../scripts/importer/transforms/region-scene.mjs";
import { KEYED_BOOKS } from "../../scripts/importer/transforms/region-places.mjs";
import { Coll } from "./coll-mock.mjs";
import { serving } from "./cookbook-mock.mjs";
import { bookDoc, bookPage, textRun } from "./page-mock.mjs";
import { applyPatch } from "./update-mock.mjs";
import { gameOver, getFlag, id16, MockFolder, MockPack, noticesTo } from "./world-mock.mjs";
import { MockActor } from "./actor-mock.mjs";
import { partyFoundry } from "../foundry-mock.mjs";
import { failed, softHolds as ok, softSame as check } from "../suite.mjs";
import { Semaphore } from "../semaphore-mock.mjs";

const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

/* --- Collection-shaped mocks ------------------------------------------------------------- */

/* --- a hex lattice that answers the way core's does ------------------------------------- */

/**
 * Core's grid types: 0 gridless, 1 square, 2/3 pointy rows (odd/even), 4/5 flat
 * columns (odd/even). A column hex's `size` is its across-flats height and its
 * width is `size · 2/√3`; a row hex is the transpose.
 */
function makeGrid(type = 1, size = 100) {
  const columns = type === 4 || type === 5;
  const rows = type === 2 || type === 3;
  const even = type === 3 || type === 5;
  const hex = columns || rows;
  const sizeX = columns ? (size * 2) / Math.sqrt(3) : size;
  const sizeY = rows ? (size * 2) / Math.sqrt(3) : size;
  const odd = (n) => ((n % 2) + 2) % 2 === 1;
  const centre = ({ i, j }) => {
    if (columns) return { x: j * 0.75 * sizeX + sizeX / 2, y: i * sizeY + sizeY / 2 + (odd(j) !== even ? sizeY / 2 : 0) };
    if (rows) return { x: j * sizeX + sizeX / 2 + (odd(i) !== even ? sizeX / 2 : 0), y: i * 0.75 * sizeY + sizeY / 2 };
    return { x: j * sizeX + sizeX / 2, y: i * sizeY + sizeY / 2 };
  };
  const getOffset = (p) => {
    if (!hex) return { i: Math.floor(p.y / sizeY), j: Math.floor(p.x / sizeX) };
    const i0 = Math.round(p.y / (rows ? 0.75 * sizeY : sizeY));
    const j0 = Math.round(p.x / (columns ? 0.75 * sizeX : sizeX));
    let best = null;
    for (let i = i0 - 2; i <= i0 + 2; i++) {
      for (let j = j0 - 2; j <= j0 + 2; j++) {
        const c = centre({ i, j });
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (!best || d < best.d) best = { i, j, d };
      }
    }
    return { i: best.i, j: best.j };
  };
  // Core's canvas round a scene of this size, ported line for line from the
  // square and hexagonal grids' `calculateDimensions`.
  const calculateDimensions = (sceneWidth, sceneHeight, padding) => {
    if (!hex) {
      const x = Math.ceil((padding * sceneWidth) * (1 / size)) * size;
      const y = Math.ceil((padding * sceneHeight) * (1 / size)) * size;
      const width = sceneWidth + (2 * x);
      const height = sceneHeight + (2 * y);
      return { width, height, x, y, rows: Math.ceil((height / size) - 1e-6), columns: Math.ceil((width / size) - 1e-6) };
    }
    const strideX = columns ? 0.75 * sizeX : sizeX;
    const strideY = columns ? sizeY : 0.75 * sizeY;
    if (!padding) {
      const cols = Math.ceil(((sceneWidth + (columns ? -sizeX / 4 : sizeX / 2)) / strideX) - 1e-6);
      const rws = Math.ceil(((sceneHeight + (columns ? sizeY / 2 : -sizeY / 4)) / strideY) - 1e-6);
      return { width: sceneWidth, height: sceneHeight, x: 0, y: 0, rows: rws, columns: cols };
    }
    let x = Math.ceil((padding * sceneWidth) * (1 / strideX)) * strideX;
    let y = Math.ceil((padding * sceneHeight) * (1 / strideY)) * strideY;
    let width = sceneWidth + (2 * Math.round(Math.ceil((padding * sceneWidth) * (1 / strideX)) / (1 / strideX)));
    let height = sceneHeight + (2 * Math.round(Math.ceil((padding * sceneHeight) * (1 / strideY)) / (1 / strideY)));
    const crossEven = Math.round(columns ? x / strideX : y / strideY) % 2 === 0;
    if (!crossEven) {
      if (columns) {
        y += (sizeY / 2);
        height += sizeY;
      } else {
        x += (sizeX / 2);
        width += sizeX;
      }
    }
    let cols = Math.round(width * (1 / strideX));
    let rws = Math.round(height * (1 / strideY));
    width = cols * strideX;
    height = rws * strideY;
    if (columns) {
      rws++;
      width += (sizeX / 4);
    } else {
      cols++;
      height += (sizeY / 4);
    }
    return { width, height, x, y, rows: rws, columns: cols };
  };
  return {
    type, size, sizeX, sizeY, isHexagonal: hex, isGridless: type === 0, isSquare: type === 1,
    calculateDimensions,
    getOffset,
    getCenterPoint: (c) => (type === 0 ? { x: c.x, y: c.y } : centre("i" in c ? c : getOffset(c))),
    getOffsetRange: ({ x, y, width, height }) => {
      const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([px, py]) => getOffset({ x: px, y: py }));
      const is = corners.map((o) => o.i);
      const js = corners.map((o) => o.j);
      return [Math.min(...is) - 1, Math.min(...js) - 1, Math.max(...is) + 2, Math.max(...js) + 2];
    },
    getVertices: ({ i, j }) => {
      const c = centre({ i, j });
      return Array.from({ length: 6 }, (_, k) => {
        const a = (Math.PI / 3) * k + (columns ? 0 : Math.PI / 6);
        return { x: c.x + (sizeX / 2) * Math.cos(a), y: c.y + (sizeY / 2) * Math.sin(a) };
      });
    },
  };
}

/* --- documents -------------------------------------------------------------------------- */

class MockBehavior {
  constructor(data) {
    Object.assign(this, structuredClone(data));
    this.updates = [];
  }

  async update(patch) {
    this.updates.push(patch);
    applyPatch(this, patch);
    return this;
  }
}

class MockRegion {
  constructor(data, scene) {
    Object.assign(this, structuredClone({ ...data, behaviors: undefined }));
    this.id = data._id ?? id16("rg");
    this.uuid = `${scene.uuid}.Region.${this.id}`;
    this.behaviors = new Coll((data.behaviors ?? []).map((b) => [id16("bh"), new MockBehavior(b)]));
  }

  getFlag(scope, key) {
    return getFlag.call(this, scope, key);
  }
}

/** A Scene: saved when it came through `create`, unsaved when `new` or a clone. */
class MockScene {
  static metadata = { defaultLevelId: "defaultLevel0000" };
  static documentName = "Scene";
  static async create(data) {
    const scene = new MockScene(data);
    game.scenes.set(scene.id, scene);
    return scene;
  }

  constructor(data = {}) {
    this.source = structuredClone(data);
    this.id = data._id ?? id16("sc");
    this.uuid = `Scene.${this.id}`;
    this.name = data.name;
    this.flags = this.source.flags ?? {};
    this._stats = this.source._stats ?? {};
    this.width = data.width ?? 4000;
    this.height = data.height ?? 3000;
    this.padding = data.padding ?? 0.25;
    this.shiftX = data.shiftX ?? 0;
    this.shiftY = data.shiftY ?? 0;
    this.grid = makeGrid(data.grid?.type ?? 1, data.grid?.size ?? 100);
    this.thumb = null;
    this.regions = new Coll();
    for (const r of data.regions ?? []) {
      const region = new MockRegion(r, this);
      this.regions.set(region.id, region);
    }
    this.tokens = new Coll((data.tokens ?? []).map((t) => [id16("tk"), t]));
    this.walls = new Coll((data.walls ?? []).map((w) => [id16("wl"), w]));
  }

  getFlag(scope, key) {
    return getFlag.call(this, scope, key);
  }

  async setFlag(scope, key, value) {
    (this.flags[scope] ??= {})[key] = value;
    return this;
  }

  clone(changes = {}) {
    const data = structuredClone(this.source);
    data._id = this.id;
    applyPatch(data, changes);
    return new this.constructor(data);
  }

  getDimensions() {
    const { width, height, x, y, rows, columns } = this.grid.calculateDimensions(this.width, this.height, this.padding);
    return {
      width, height, sceneX: x - this.shiftX, sceneY: y - this.shiftY, sceneWidth: this.width, sceneHeight: this.height,
      rows, columns,
    };
  }

  get dimensions() {
    return this.getDimensions();
  }

  async createEmbeddedDocuments(type, list) {
    if (type !== "Region") throw new Error(`unexpected ${type}`);
    return list.map((data) => {
      const region = new MockRegion(data, this);
      this.regions.set(region.id, region);
      return region;
    });
  }

  async createThumbnail() {
    return { thumb: null };
  }
}

const table = (cbId) => {
  const id = id16("tb");
  return { id, uuid: `RollTable.${id}`, flags: { [MODULE_ID]: { cookbook: { id: cbId } } }, results: [{ range: [1, 6] }], formula: "1d6", getFlag };
};

/* --- the books -------------------------------------------------------------------------- */

const SCHEMA = "acks-cookbook/2";
const loc = (group, meta = {}) => ({ kind: "kind.location", name: "Row", cite: "ZZ 1", pages: [2], meta: { group, ...meta }, fields: {} });
/** A zone's figures, boxed on page 2 of the zone's own book. */
const figureFields = {
  target: { op: "value", page: 2, box: { x0: 100, x1: 140, y0: 600, y1: 615 }, pattern: "int" },
  dayThrows: { op: "value", page: 2, box: { x0: 200, x1: 240, y0: 600, y1: 615 }, pattern: "countWord" },
  nightThrows: { op: "value", page: 2, box: { x0: 300, x1: 340, y0: 600, y1: 615 }, pattern: "countWord" },
};
const zoneRow = (zone, fields = figureFields) => ({ kind: "kind.sceneZone", name: "Zone", cite: "ZZ 2", pages: [2], zone: { cadence: "entry", ...zone, fields } });
/** A delve's figures in the same three boxes: a chance printed in words, an interval and a dungeon level. */
const delveFields = {
  target: { ...figureFields.target, pattern: "rollTarget" },
  every: { ...figureFields.dayThrows },
  dungeonLevel: { ...figureFields.nightThrows, pattern: "int" },
};

const GRID = { family: "hexCols", box: { w: (20 * 2) / Math.sqrt(3), h: 20 }, centre: [160, 170], distance: 6, units: "mi", pixels: 100 };
const REGION_MAP = {
  kind: "kind.scene", name: "Map", cite: "ZZ 1", pages: [1],
  scene: {
    page: 1, placement: { x: 50, y: 50, w: 500, h: 400 }, crop: { x: 100, y: 100, w: 300, h: 240 }, turn: 0, grid: GRID,
    places: [{ id: "zz.site1", at: [200, 180] }, { id: "zz.site2", at: [260, 240] }, { id: "zz.site3", at: [320, 300] }],
  },
};
const CITY_EXTRACTION = {
  page: 1, placement: { x: 0, y: 0, w: 100, h: 100 }, crop: { x: 0, y: 0, w: 100, h: 100 }, turn: 0, feetPerPoint: 10,
  incidents: { table: "xx.t1", band: "r5-6" },
  districts: [{ place: "xx.q1", color: "#336699", special: "xx.t2", outline: [5, 5, 60, 5, 60, 60, 5, 60] }],
  places: [{ id: "xx.p1", at: [20, 20] }],
};
const ZZ_OUTLINE = [180, 160, 260, 160, 260, 240, 180, 240];
const YY_OUTLINE = [300, 250, 380, 250, 380, 330, 300, 330];
const XX_OUTLINE = [10, 10, 50, 10, 50, 50];

/** The invented passage that says trade runs between two markets. */
const ROUTE_LINE = "Carts go to Beta";

const BOOK_FILES = {
  zz: {
    schema: SCHEMA, book: { id: "zz" },
    entries: {
      "zz.region": loc("Region — Overview"),
      "zz.site1": loc("Region — Sites", { market: "mkt3" }),
      "zz.site2": loc("Region — Sites", { place: "adventure" }),
      "zz.site3": loc("Region — Sites"),
      "zz.mkt3": { kind: "kind.marketRecord", name: "Record", cite: "ZZ 3", pages: [3], meta: { market: "mkt3" }, fields: {} },
    },
    scenes: {
      "zz.map": REGION_MAP,
      "zz.zone1": zoneRow({ scene: "zz.map", table: "zz.list1", outline: ZZ_OUTLINE }),
      "zz.zone2": zoneRow({ scene: "xx.city", outline: XX_OUTLINE, cadence: "" }, {}),
    },
  },
  yy: {
    schema: SCHEMA, book: { id: "yy" },
    entries: { "yy.list9": { kind: "kind.rolltable", name: "List", cite: "YY 1", pages: [1], fields: {} } },
    scenes: {
      "yy.zone1": zoneRow({ scene: "zz.map", table: "yy.list9", outline: YY_OUTLINE, cadence: "periods" }),
      "yy.zone2": zoneRow({ scene: "zz.nowhere", outline: YY_OUTLINE }),
    },
  },
  xx: { schema: SCHEMA, book: { id: "xx" }, entries: {}, scenes: { "xx.city": { kind: "kind.scene", name: "City", cite: "XX 1", pages: [1], scene: CITY_EXTRACTION } } },
  // A key space, a section in it and two rooms in the section, on a plan of the space.
  ww: {
    schema: SCHEMA, book: { id: "ww" },
    entries: {
      "ww.l1": loc("Space"),
      "ww.l1-a1": loc("Space", { space: "ww.l1" }),
      "ww.l1-1": loc("Space", { space: "ww.l1", parent: "ww.l1-a1" }),
      "ww.l1-2": loc("Space", { space: "ww.l1", parent: "ww.l1-a1" }),
    },
    scenes: {
      "ww.plan": {
        kind: "kind.scene", name: "Plan", cite: "WW 1", pages: [1],
        scene: {
          page: 1, placement: { x: 50, y: 50, w: 500, h: 400 }, crop: { x: 100, y: 100, w: 300, h: 240 }, turn: 0,
          grid: { family: "square", box: { w: 20, h: 20 }, centre: [160, 170], distance: 5, units: "ft", pixels: 70 },
          place: "ww.l1", travel: "delve", places: [{ id: "ww.l1-1", at: [150, 150] }, { id: "ww.l1-2", at: [200, 200] }],
        },
      },
      "ww.zone1": zoneRow({ scene: "ww.plan", outline: [100, 100, 400, 100, 400, 340, 100, 340], cadence: "" }, delveFields),
    },
  },
  // One place two books print: vv's key space is uu's site, the pair declared on
  // the earlier book's row, and a room of vv's sits in it.
  vv: {
    schema: SCHEMA, book: { id: "vv" },
    entries: {
      "vv.l1": { ...loc("Space", { sameAs: "uu.site1", unique: [] }), name: "Earlier" },
      "vv.l1-1": loc("Space", { space: "vv.l1" }),
    },
  },
  uu: {
    schema: SCHEMA, book: { id: "uu" },
    entries: { "uu.region": loc("Region — Overview"), "uu.site1": { ...loc("Region — Sites"), name: "Later" } },
  },
  // A region map that stands a key space beside a site, as an adventure's region map draws its fort.
  qq: {
    schema: SCHEMA, book: { id: "qq" },
    entries: { "qq.l1": loc("Space"), "qq.l1-1": loc("Space", { space: "qq.l1" }), "qq.site1": loc("Region — Sites") },
    scenes: { "qq.map": { ...REGION_MAP, scene: { ...REGION_MAP.scene, places: [{ id: "qq.l1", at: [200, 180] }, { id: "qq.site1", at: [260, 240] }] } } },
  },
  // A site two books print: ss's site is st's, and ss prints a site of its own.
  ss: {
    schema: SCHEMA, book: { id: "ss" },
    entries: {
      "ss.site1": { ...loc("Region — Sites", { sameAs: "st.site1", unique: [] }), name: "Earlier Site" },
      "ss.site2": { ...loc("Region — Sites"), name: "Own Site" },
    },
  },
  st: {
    schema: SCHEMA, book: { id: "st" },
    entries: { "st.region": loc("Region — Overview"), "st.site1": { ...loc("Region — Sites"), name: "Later Site", occupantsInText: [{ ref: "st.guard" }] } },
  },
  // Four sites the later book pq prints, each one an earlier book's: pa prints
  // only that site, pb adds an overview, pm adds a region map, pd adds a site of its own.
  pq: {
    schema: SCHEMA, book: { id: "pq" },
    entries: {
      "pq.region": loc("Region — Overview"),
      "pq.site1": { ...loc("Region — Sites"), name: "Later One" },
      "pq.site2": { ...loc("Region — Sites"), name: "Later Two" },
      "pq.site3": { ...loc("Region — Sites"), name: "Later Three" },
      "pq.site4": { ...loc("Region — Sites"), name: "Later Four" },
    },
  },
  pa: { schema: SCHEMA, book: { id: "pa" }, entries: { "pa.site1": { ...loc("Region — Sites", { sameAs: "pq.site1", unique: [] }), name: "Earlier One" } } },
  pb: {
    schema: SCHEMA, book: { id: "pb" },
    entries: { "pb.region": loc("Region — Overview"), "pb.site1": { ...loc("Region — Sites", { sameAs: "pq.site2", unique: [] }), name: "Earlier Two" } },
  },
  pm: {
    schema: SCHEMA, book: { id: "pm" },
    entries: { "pm.site1": { ...loc("Region — Sites", { sameAs: "pq.site3", unique: [] }), name: "Earlier Three" } },
    scenes: { "pm.map": { ...REGION_MAP, scene: { ...REGION_MAP.scene, places: [{ id: "pm.site1", at: [200, 180] }] } } },
  },
  pd: {
    schema: SCHEMA, book: { id: "pd" },
    entries: {
      "pd.site1": { ...loc("Region — Sites", { sameAs: "pq.site4", unique: [] }), name: "Earlier Four" },
      "pd.site2": { ...loc("Region — Sites"), name: "Own Five" },
    },
  },
  // One market two books print. The earlier book's sideways grid names the
  // later book's market in its first column and a place of its own in its
  // second; the later book seats the market at a region site and prints it in
  // a grid of its own. These two borrow the registered ids ax1 and ax3 for the
  // printing years that order them; every row, name and figure is invented.
  ax1: {
    schema: SCHEMA, book: { id: "ax1" },
    entries: {
      "ax1.grid1": {
        kind: "kind.marketGrid", name: "Grid", cite: "E 1", pages: [1],
        meta: { markets: { mkt1: { sameAs: "ax3.mkt1" }, mkt2: { place: "ax1.l1" } } },
        fields: {
          "grids.markets": {
            op: "grid", page: 1, transpose: true, box: { x0: 0, x1: 300, y0: 100, y1: 140 }, label: { x0: 0, x1: 90 },
            headerBand: { y0: 82, y1: 95 }, rowBands: [{ key: "salt", y0: 105, y1: 115 }, { key: "spices", y0: 125, y1: 135 }],
            cols: [{ key: "mkt1", x0: 100, x1: 190, pattern: "raw" }, { key: "mkt2", x0: 200, x1: 290, pattern: "raw" }],
          },
        },
      },
      "ax1.l1": { ...loc("Space"), name: "Own Place" },
      "ax1.l1-1": loc("Space", { space: "ax1.l1" }),
    },
    // Its number is above any the module ships: a passage is read because the cookbook holds it, on no list of ids.
    tradeRoutes: {
      "ax1.tradeRoute99": {
        kind: "kind.tradeRoute", name: "Route", cite: "E 1", pages: [1], joins: [["mkt1", "mkt2"]],
        key: { hash: textHash(ROUTE_LINE), at: [0, 5], fields: { text: { op: "value", page: 1, box: { x0: 0, x1: 300, y0: 300, y1: 320 }, pattern: "raw" } } },
      },
    },
  },
  ax3: {
    schema: SCHEMA, book: { id: "ax3" },
    entries: {
      "ax3.region": loc("Region — Overview"),
      "ax3.site1": { ...loc("Region — Sites", { market: "mkt1" }), name: "Later Site" },
      "ax3.mkt1": { kind: "kind.marketRecord", name: "Record", cite: "L 1", pages: [1], meta: { market: "mkt1" }, fields: {} },
      "ax3.grid1": {
        kind: "kind.marketGrid", name: "Grid", cite: "L 1", pages: [1],
        fields: {
          "grids.markets": {
            op: "grid", page: 1, box: { x0: 0, x1: 400, y0: 200, y1: 220 }, rowBands: [{ key: "mkt1", y0: 205, y1: 215 }],
            cols: [{ key: "salt", x0: 100, x1: 190, pattern: "raw" }, { key: "spices", x0: 200, x1: 290, pattern: "raw" }, { key: "marketClass", x0: 300, x1: 390, pattern: "raw" }],
          },
        },
      },
    },
  },
};

/**
 * A one-page PDF of text runs, each `[str, x, top]`.
 * @param {[string, number, number][]} runs
 */
const textPdf = (runs) => bookDoc(1, () => bookPage(runs.map(([str, x, top]) => textRun(str, x, top, 12, 10))));

/**
 * A two-page PDF: the map's image placement on page 1, a zone's three figures on page 2.
 * @param {[string, number][]} figures
 */
function pdf(figures) {
  const map = bookPage([], { fnArray: [OPS.transform, OPS.paintImageXObject], argsArray: [[500, 0, 0, 400, 50, 342], ["img1"]] });
  const zone = bookPage(figures.map(([str, x]) => textRun(str, x, 608, 20, 10)));
  return bookDoc(2, (n) => (n === 1 ? map : zone));
}

/* --- the world -------------------------------------------------------------------------- */

const notices = [];
const ACTOR_PACK = "world.zz-actors";
globalThis.ui = noticesTo(notices);
globalThis.Folder = MockFolder;
globalThis.Hooks = { on: () => 0, once: () => 0, callAll: () => true };
/** The shelf a Judge's book (the two market books) files its places on. */
const JUDGE_ACTOR_PACK = "world.judge-actors";
const packs = new Coll([
  [ACTOR_PACK, new MockPack(ACTOR_PACK, "Actor", libraryPackLabel("Actor"))],
  [JUDGE_ACTOR_PACK, new MockPack(JUDGE_ACTOR_PACK, "Actor", libraryPackLabel("Actor", "Judge"))],
]);
globalThis.game = gameOver(packs);
Object.assign(game.actors, { fromCompendium: (source) => source });
globalThis.Scene = MockScene;
globalThis.Actor = MockActor;
const resolve = (uuid) => {
  const [type, id] = String(uuid ?? "").split(".", 2);
  return { RollTable: game.tables, Actor: game.actors, Scene: game.scenes }[type]?.get(id) ?? null;
};
globalThis.fromUuidSync = resolve;
globalThis.fromUuid = async (uuid) => resolve(uuid);
globalThis.foundry = {
  ...partyFoundry(),
  utils: { Semaphore, fetchJsonWithTimeout: serving({}, BOOK_FILES, { tables: { countWord: { three: 3, five: 5, seven: 7 }, tradeWord: { carts: "road" } } }) },
  documents: { Level: { metadata: { label: "Level" } } },
};

const sessions = new Map([
  ["zz", { doc: pdf([["11", 110], ["three", 210], ["five", 310]]) }],
  ["yy", { doc: pdf([["9", 110], ["seven", 210], ["3", 310]]) }],
]);
initCookbook({ sessionDocs: sessions });
// The invented books serve maps for this run only.
const INVENTED_MAP_BOOKS = ["zz", "yy", "ww"];
for (const b of INVENTED_MAP_BOOKS) MAP_BOOKS[b] = true;
// And the two whose keyed places this run writes.
const INVENTED_KEYED_BOOKS = ["vv", "er"];
for (const b of INVENTED_KEYED_BOOKS) KEYED_BOOKS[b] = true;
ok("the invented cookbooks load", await loadCookbook());

/**
 * A map the world holds, as a take-out from a book's Adventure leaves it: the
 * maps step builds none, so a case that needs one builds it from `mapCreateData`
 * over a world copy of each place the map names (made here when the world has none).
 */
async function seedMap({ bookId, id, extraction, ids, fallbackName = "Map" }) {
  const actors = new Map();
  for (const cbId of new Set([ids.mapPlaceId, ...ids.districtIds, ...ids.placeIds])) {
    let actor = game.actors.find((a) => a.getFlag(MODULE_ID, "cookbook")?.id === cbId);
    actor ??= await MockActor.create({
      name: `Place ${cbId}`, type: LOCATION_TYPE, system: { notes: "", parentUuid: "" },
      flags: { [MODULE_ID]: { cookbook: { id: cbId, book: bookId, kind: "kind.location" } } },
    });
    actors.set(cbId, actor);
  }
  const grid = extraction.grid ? gridScenePlan(extraction, new MockScene({ name: fallbackName })) : null;
  return Scene.create(await mapCreateData({
    bookId, id, extraction, ids, actors, tableOf: async () => null, src: `maps/${id}.webp`, folderId: null, fallbackName, grid,
  }));
}

// --- the claim a region site lands under -----------------------------------------------------
{
  const entries = BOOK_FILES.zz.entries;
  check("a site naming a market lands on its record", regionSiteClaim("zz", entries["zz.site1"], "zz.site1", entries), { claimId: "zz.mkt3", onto: "market" });
  check("a site marked adventure lands on the settlement", regionSiteClaim("zz", entries["zz.site2"], "zz.site2", entries), { claimId: "zz.adventure", onto: "adventure" });
  check("any other site is its own place", regionSiteClaim("zz", entries["zz.site3"], "zz.site3", entries), { claimId: "zz.site3", onto: "site" });
  const toCity = { "zz.mkt4": { meta: { market: "mkt4", place: "adventure" } } };
  check("a market whose record is the settlement takes the site there", regionSiteClaim("zz", { meta: { market: "mkt4" } }, "zz.site9", toCity), { claimId: "zz.adventure", onto: "adventure" });
  check("a bind writes only what the place lacks",
    siteBindPatch({ uuid: "Actor.a", system: { notes: "kept", parentUuid: "", role: "" } }, { notes: "new", parentUuid: "Actor.r", role: "nope" }),
    { "system.parentUuid": "Actor.r" });
  check("a place is never made its own parent", siteBindPatch({ uuid: "Actor.a", system: {} }, { parentUuid: "Actor.a" }), {});
  // A market step that ran before the region rows left only its erratum note.
  const erratum = withErratumNote("", { entryId: "zz.mkt3", text: "Corrected.", cite: "ZZ p.9", book: "zz", page: 11 });
  const marketFirst = { uuid: "Actor.m", system: { notes: erratum }, flags: { [MODULE_ID]: { cookbook: { id: "zz.mkt3" } } } };
  check("a site's notes land ahead of an erratum note that is all the place holds",
    siteBindPatch(marketFirst, { notes: "<p>site</p>" }), { "system.notes": `<p>site</p>${erratum}` });
  check("an erratum note beside the Judge's text keeps both untouched",
    siteBindPatch({ ...marketFirst, system: { notes: `<p>judge</p>${erratum}` } }, { notes: "<p>site</p>" }), {});
}

// --- the grid plan, on an unsaved scene ------------------------------------------------------
const extraction = REGION_MAP.scene;
{
  const plan = gridScenePlan(extraction, new MockScene({ name: "probe", padding: 0.2 }));
  ok("a hex extraction is planned", Boolean(plan));
  const scale = (GRID.pixels / GRID.box.h);
  ok("the scale is the probed cell over the drawn one", near(plan.pixelsPerPoint, scale, 1e-9), `${plan.pixelsPerPoint} vs ${scale}`);
  check("the frame is cut at that scale", [plan.frame.width, plan.frame.height], [Math.round(300 * scale), Math.round(240 * scale)]);
  check("the grid type is the family's", plan.type, 4);
  // The drawn centre, carried to the canvas, is a Foundry cell centre.
  const [cx, cy] = plan.frame.toScene(...GRID.centre);
  const at = { x: plan.origin.x + cx, y: plan.origin.y + cy };
  const lattice = makeGrid(4, GRID.pixels).getCenterPoint(at);
  ok("a drawn centre lands on a Foundry centre", near(lattice.x, at.x, 1) && near(lattice.y, at.y, 1), JSON.stringify({ at, lattice }));
  const made = new MockScene({ width: plan.frame.width, height: plan.frame.height, padding: GRID_SCENE_PADDING, grid: { type: plan.type, size: plan.frame.gridPixels } });
  check("the origin is the grid map's padded corner, shifted", [plan.origin.x, plan.origin.y],
    [made.getDimensions().sceneX - plan.shiftX, made.getDimensions().sceneY - plan.shiftY]);
  check("whatever padding the asking scene carries", gridScenePlan(extraction, new MockScene({ padding: 0 })), plan);
  ok("a grid map's padding is one core keeps", GRID_SCENE_PADDING > 0.025 && Number.isInteger(Math.round(GRID_SCENE_PADDING * 1e6) / 50_000),
    String(GRID_SCENE_PADDING));

  const skew = { ...extraction, grid: { ...GRID, box: { w: 20, h: 20 } } };
  check("a probe whose axes disagree refuses the fit", gridScenePlan(skew, new MockScene({ padding: 0 })), null);
  const deaf = new MockScene({ padding: 0 });
  deaf.clone = () => ({ grid: { sizeX: 100, sizeY: 100 } });
  check("a hex probe that cannot answer refuses", gridScenePlan(extraction, deaf), null);
}

// --- a grid map's picture lies whole on its canvas, wherever the drawn centre falls -----------
{
  /** A scene whose canvas ignores its padding: the picture's own size, as a padding of 0 makes it. */
  class UnpaddedScene extends MockScene {
    getDimensions() {
      const { width, height, x, y, rows, columns } = this.grid.calculateDimensions(this.width, this.height, 0);
      return { width, height, sceneX: x - this.shiftX, sceneY: y - this.shiftY, sceneWidth: this.width, sceneHeight: this.height, rows, columns };
    }
  }
  const families = [["square", false], ["hexCols", false], ["hexCols", true], ["hexRows", false], ["hexRows", true]];
  const boxOf = (family) => (family === "hexCols" ? { w: 40 / Math.sqrt(3), h: 20 } : family === "hexRows" ? { w: 20, h: 40 / Math.sqrt(3) } : { w: 20, h: 20 });
  const crop = { x: 100, y: 100 };
  const misses = [];
  let laid = 0;
  let unpadded = null;
  for (const [family, even] of families) {
    for (const pixels of [70, 80, 100]) {
      for (const [w, h] of [[300, 240], [173, 311], [97.5, 64.25]]) {
        const box = boxOf(family);
        for (let step = 0; step < 16; step++) {
          const centre = [crop.x + 0.37 + (box.w * step) / 16, crop.y + 0.61 + (box.h * step) / 16];
          const sweep = { page: 1, crop: { ...crop, w, h }, turn: 0, grid: { family, even, box, centre, distance: 6, units: "mi", pixels } };
          const tag = `${family}${even ? "/even" : ""} ${pixels}px ${w}x${h} step ${step}`;
          const plan = gridScenePlan(sweep, new MockScene({ name: "sweep" }));
          if (!plan) {
            misses.push(`${tag}: refused`);
            continue;
          }
          const edges = [[crop.x, crop.y, crop.x + w, crop.y], [crop.x + w, crop.y, crop.x + w, crop.y + h], [crop.x + w, crop.y + h, crop.x, crop.y + h], [crop.x, crop.y + h, crop.x, crop.y]];
          const built = await mapCreateData({
            bookId: "xx", id: "xx.sweep", extraction: sweep, ids: { mapPlaceId: "", districtIds: [], placeIds: [] }, actors: new Map(),
            tableOf: async () => null, src: "maps/s.webp", folderId: null, fallbackName: "Sweep", grid: plan, walls: edges.map((c) => ({ c, door: 0 })),
          });
          const dims = new MockScene(built).getDimensions();
          const inside = (x, y) => x >= 0 && y >= 0 && x <= dims.width && y <= dims.height;
          const [cx, cy] = plan.frame.toScene(...centre);
          const at = { x: dims.sceneX + cx, y: dims.sceneY + cy };
          const lattice = makeGrid(plan.type, plan.frame.gridPixels).getCenterPoint(at);
          const fault = built.padding !== GRID_SCENE_PADDING ? `padding ${built.padding}`
            : dims.sceneX !== plan.origin.x || dims.sceneY !== plan.origin.y ? `corner ${dims.sceneX},${dims.sceneY} vs plan ${plan.origin.x},${plan.origin.y}`
              : !inside(dims.sceneX, dims.sceneY) || !inside(dims.sceneX + dims.sceneWidth, dims.sceneY + dims.sceneHeight)
                  ? `picture ${dims.sceneX},${dims.sceneY} ${dims.sceneWidth}x${dims.sceneHeight} on ${dims.width}x${dims.height}`
                  : built.walls.length !== 4 || built.walls.some(({ c }) => !(inside(c[0], c[1]) && inside(c[2], c[3]))) ? `edge walls ${JSON.stringify(built.walls.map((x) => x.c))}`
                    : !(near(lattice.x, at.x, 1) && near(lattice.y, at.y, 1)) ? `centre ${JSON.stringify({ at, lattice })}` : "";
          if (fault) misses.push(`${tag}: ${fault}`);
          else laid++;
          if (!unpadded && (Math.abs(plan.shiftX) >= 2 || Math.abs(plan.shiftY) >= 2)) unpadded = sweep;
        }
      }
    }
  }
  ok("every swept grid map lies whole on its canvas, centre on a Foundry centre", !misses.length, `${misses.length} of ${misses.length + laid}: ${misses.slice(0, 4).join("; ")}`);
  ok("the sweep reached a shifted picture", Boolean(unpadded));
  check("a picture that would overhang an unpadded canvas is refused", unpadded && gridScenePlan(unpadded, new UnpaddedScene({ name: "bare" })), null);
}

// --- a zone carried onto a map whose picture sits elsewhere ----------------------------------
{
  const grid = makeGrid(4, 100);
  const hexes = [{ i: 2, j: 3 }, { i: 2, j: 4 }, { i: 3, j: 3 }];
  const frame = sceneFrame(REGION_MAP.scene, { pixelsPerPoint: 1 });
  const zone = zoneRegionData({ outline: ZZ_OUTLINE }, frame, { name: "Zone", hexes, book: "zz", id: "zz.zone" });
  const from = grid.getCenterPoint({ i: 2, j: 3 });
  const to = grid.getCenterPoint({ i: 5, j: 8 });
  const by = { x: to.x - from.x, y: to.y - from.y };
  // The old and the new canvas share one lattice here; only the corner moved.
  const lattices = { offsetOf: (p) => grid.getOffset(p), centreOf: (o) => grid.getCenterPoint(o) };
  const moved = zoneMovedBy(zone, by, lattices);
  const want = hexes.map((h) => {
    const c = grid.getCenterPoint(h);
    return grid.getOffset({ x: c.x + by.x, y: c.y + by.y });
  });
  check("a carried zone's grid cells are read again where their centres now lie", moved.shapes[0].offsets, want);
  ok("and not merely shifted by whole rows", JSON.stringify(want) !== JSON.stringify(hexes.map((h) => ({ i: h.i + 3, j: h.j + 5 }))));
  check("it stays one grid shape", moved.shapes.map((s) => s.type), ["grid"]);
  ok("its behaviours, name and flags ride along", moved.name === zone.name && moved.behaviors === zone.behaviors && moved.flags === zone.flags);
  ok("a zone whose corner has not moved is the same source", zoneMovedBy(zone, { x: 0, y: 0 }, lattices) === zone && zoneMovedBy(zone, null) === zone);
  check("without both lattices its cells are kept", zoneMovedBy(zone, by, { offsetOf: lattices.offsetOf }).shapes[0].offsets, hexes);
  const outlined = zoneRegionData({ outline: ZZ_OUTLINE }, frame, { name: "Zone", book: "zz", id: "zz.zone" });
  const shifted = zoneMovedBy(outlined, by, lattices);
  ok("an outlined zone's polygon moves by the corner's change",
    shifted.shapes[0].points.every((v, n) => near(v, outlined.shapes[0].points[n] + (n % 2 ? by.y : by.x))));
}

// --- a city map's creation data is what it always was -----------------------------------------
{
  const actor = (cbId, name) => new MockActor({ _id: id16("ct"), name, type: LOCATION_TYPE, flags: { [MODULE_ID]: { cookbook: { id: cbId } } } }, null);
  const actors = new Map([["xx.adventure", actor("xx.adventure", "City")], ["xx.district.q", actor("xx.district.q", "Quarter")], ["xx.p1", actor("xx.p1", "Place")]]);
  const lists = { "xx.t1": table("xx.t1"), "xx.t2": table("xx.t2") };
  lists["xx.t1"].results = [{ range: [1, 4] }, { range: [5, 8] }];
  const tableOf = async (id) => lists[id] ?? null;
  const ids = { mapPlaceId: "xx.adventure", districtIds: ["xx.district.q"], placeIds: ["xx.p1"] };
  const level = { id: MockScene.metadata.defaultLevelId, name: "Level" };
  const built = await mapCreateData({ bookId: "xx", id: "xx.city", extraction: CITY_EXTRACTION, ids, actors, tableOf, src: "maps/x.webp", folderId: "F", fallbackName: "City" });

  // The settlement map exactly as it was built before a grid could be handed in.
  const frame = sceneFrame(CITY_EXTRACTION);
  const list = lists["xx.t1"];
  const before = sceneData({
    id: "xx.city", book: "xx", name: "City", extraction: CITY_EXTRACTION, src: "maps/x.webp", folderId: "F",
    incidents: { tableUuid: list.uuid, afterDark: afterDarkShift(list.results.map((r) => r.range), list.formula), band: bandOfSection("r5-6") },
    locationUuid: actors.get("xx.adventure").uuid, level,
    regions: [districtRegionData(CITY_EXTRACTION.districts[0], frame, {
      name: "Quarter", districtType: DISTRICT_TYPE, specialTableUuid: lists["xx.t2"].uuid, specialAfterDark: 0, locationUuid: actors.get("xx.district.q").uuid,
    })],
    tokens: [{ ...placeTokenAt([20, 20], frame), hidden: true, actorId: actors.get("xx.p1").id }],
  });
  check("an extraction without a grid builds byte-identical creation data", JSON.stringify(built), JSON.stringify(before));
  ok("and carries no lattice, shift or scale", !("shiftX" in built) && built.grid.type === 0 && !("pixelsPerPoint" in built.flags[MODULE_ID].cookbook));
  const delve = await mapCreateData({ bookId: "xx", id: "xx.city", extraction: { ...CITY_EXTRACTION, travel: "delve" }, ids, actors, tableOf, src: "maps/x.webp", folderId: "F", fallbackName: "City" });
  check("an extraction's travel is the travel system its map declares", delve.flags[MODULE_ID].battlemap.mapSystem, "delve");
}

// --- a plate of storeys: a level per storey, named by its number ------------------------------
{
  const tower = {
    page: 4, crop: { x: 0, y: 100, w: 60, h: 40 }, place: "xx.adventure", travel: "delve", levels: [{ x: 0, y: 50 }],
    grid: { family: "square", box: { w: 10, h: 10 }, centre: [5, 105], distance: 5, units: "ft", pixels: 70 },
  };
  const plan = gridScenePlan(tower, new MockScene({ padding: 0 }));
  const built = await mapCreateData({
    bookId: "xx", id: "xx.tower", extraction: tower, ids: { mapPlaceId: "xx.adventure", districtIds: [], placeIds: [] }, actors: new Map(),
    tableOf: async () => null, src: "maps/a.webp", folderId: null, fallbackName: "Tower", grid: plan, storeys: ["maps/b.webp"],
  });
  check("a plate of storeys is a level per storey, each named by its number", built.levels.map((l) => [l.name, l.background.src]), [
    ['ACKS-IMPORTER.ui.sceneStorey|{"n":1}', "maps/a.webp"],
    ['ACKS-IMPORTER.ui.sceneStorey|{"n":2}', "maps/b.webp"],
  ]);
}

// --- a gridless extraction's cell, and a scene that is a part of its place ------------------------
{
  const actor = new MockActor({ _id: id16("pt"), name: "Home", type: LOCATION_TYPE, flags: { [MODULE_ID]: { cookbook: { id: "xx.home" } } } }, null);
  const ids = { mapPlaceId: "xx.home", districtIds: [], placeIds: [] };
  const make = (extraction, actors) => mapCreateData({ bookId: "xx", id: "xx.homeMap", extraction, ids, actors, tableOf: async () => null, src: "maps/h.webp", folderId: null, fallbackName: "Home Map" });
  const whole = { page: 4, crop: { x: 0, y: 0, w: 100, h: 50 }, feetPerPoint: 528, cell: { distance: 1, units: "mi" }, place: "xx.home", travel: "delve" };
  const map = await make(whole, new Map([["xx.home", actor]]));
  check("a cell extraction is a gridless scene at its distance, the picture at its scale", [map.grid, map.width, map.height], [{ type: 0, size: 100, distance: 1, units: "mi" }, 1000, 500]);
  check("the place's own map takes the place's name and flag, and is no part", [map.name, map.flags[MODULE_ID].location, "scenePart" in map.flags[MODULE_ID]], ["Home", actor.uuid, false]);
  const part = await make({ ...whole, cell: undefined, part: 2 }, new Map([["xx.home", actor]]));
  check("a part is named for its place and its number, and keeps the link", [part.name, part.flags[MODULE_ID].location], ['ACKS-IMPORTER.ui.scenePart|{"place":"Home","n":2}', actor.uuid]);
  const lettered = await make({ ...whole, cell: undefined, part: 7, letter: 17 }, new Map([["xx.home", actor]]));
  check("a part the book prints a letter for is named by the letter", lettered.name, 'ACKS-IMPORTER.ui.scenePart|{"place":"Home","n":"Q"}');
  check("and says so in the flag the place's own link code skips it by", part.flags[MODULE_ID].scenePart, 2);
  const orphan = await make({ ...whole, part: 3 }, new Map());
  check("a part whose place is not held takes the row's name and no link", [orphan.name, "location" in orphan.flags[MODULE_ID]], ["Home Map", false]);
}

// --- region places: the overview, a market, the settlement, a site of its own ----------------
const pack = game.packs.get(ACTOR_PACK);
const shelved = (cbId) => pack.docs.find((d) => d.flags?.[MODULE_ID]?.cookbook?.id === cbId);
// Two places an earlier step already made: the book's market record and its settlement.
await MockActor.create({ name: "Market 3", type: LOCATION_TYPE, system: { notes: "", parentUuid: "" }, flags: { [MODULE_ID]: { cookbook: { id: "zz.mkt3", book: "zz", kind: "kind.marketRecord" } } } }, { pack: ACTOR_PACK });
await MockActor.create({ name: "zz", type: LOCATION_TYPE, system: { notes: "", parentUuid: "" }, flags: { [MODULE_ID]: { cookbook: { id: "zz.adventure", book: "zz", kind: "kind.oseAdventure" } } } }, { pack: ACTOR_PACK });
{
  const early = await cookbookImportScenes();
  check("a map the world lacks is counted on the shelf and none is made", [early.held, early.shelved, early.refused, game.scenes.size], [0, 1, 0, 0]);
  let threw = null;
  await cookbookImportJournals().catch((error) => (threw = error));
  ok("region rows are no journal pages", !threw && notices.at(-1)?.[1]?.includes("notice.noJournals"), String(threw ?? notices.at(-1)?.[1]));
  const said = notices.length;
  const quiet = await cookbookImportJournals({ quiet: true });
  const scoped = await cookbookImportJournals({ books: ["zz"] });
  ok("inside a batch or scoped to its book, a step with no page to write resolves null and says nothing", quiet === null && scoped === null && notices.length === said, JSON.stringify(notices.slice(said)));

  const before = pack.docs.size;
  const out = await cookbookImportPoiPlaces();
  const region = shelved("zz.region");
  ok("the region's place is made once", Boolean(region) && pack.docs.filter((d) => d.flags?.[MODULE_ID]?.cookbook?.id === "zz.region").length === 1);
  ok("its overview is its notes", Boolean(region?.system?.notes));
  const market = shelved("zz.mkt3");
  ok("a market site writes onto the market's record", Boolean(market.system.notes) && market.system.parentUuid === region.uuid);
  const city = shelved("zz.adventure");
  ok("an adventure site writes onto the settlement", Boolean(city.system.notes) && city.system.parentUuid === region.uuid);
  const own = shelved("zz.site3");
  ok("any other site is a place under the region", own?.type === LOCATION_TYPE && own.system.parentUuid === region.uuid);
  ok("no second place is made for a bound site", !shelved("zz.site1") && !shelved("zz.site2"));
  check("two documents are new: the region and its own site", pack.docs.size - before, 2);
  check("the run lists the two it made, and neither place it bound onto", out.created.places, [region.uuid, own.uuid]);
  check("the counts", [out.made, out.regions, out.bound, out.refused], [1, 1, 2, 0]);
  const again = await cookbookImportPoiPlaces();
  check("a second run writes nothing", [again.made, again.regions, again.bound, again.already], [0, 0, 0, 4]);
}

// --- the scene step: a region map made, zones laid over it and over a held city ------------
const listOne = table("zz.list1");
game.tables.set(listOne.id, listOne);
const city = new MockScene({ name: "City", padding: 0, grid: { type: 0, size: 100 }, flags: { [MODULE_ID]: { cookbook: { id: "xx.city", book: "xx", kind: "kind.scene" } } } });
game.scenes.set(city.id, city);
forgetImportedIndex();

const map = await seedMap({
  bookId: "zz", id: "zz.map", extraction,
  ids: { mapPlaceId: "zz.region", districtIds: [], placeIds: ["zz.mkt3", "zz.adventure", "zz.site3"] },
});
const first = await cookbookImportScenes();
{
  check("the held map is kept, none is on the shelf, none refused", [first.held, first.shelved, first.refused], [1, 0, 0]);
  ok("the map is the one held", game.scenes.find((s) => s.getFlag(MODULE_ID, "cookbook")?.id === "zz.map") === map);
  const plan = gridScenePlan(extraction, new MockScene({ name: "Map" }));
  check("the scene is the grid's", [map.grid.type, map.source.grid.size, map.source.grid.distance, map.source.grid.units], [4, GRID.pixels, 6, "mi"]);
  check("the shift is the solved one", [map.shiftX, map.shiftY], [plan.shiftX, plan.shiftY]);
  check("set up for journey travel", map.flags[MODULE_ID].battlemap.mapSystem, "journey");
  ok("the scale is kept for the zones", near(map.flags[MODULE_ID].cookbook.pixelsPerPoint, plan.pixelsPerPoint, 1e-12));
  const dims = map.getDimensions();
  const [cx, cy] = plan.frame.toScene(...GRID.centre);
  const at = { x: dims.sceneX + cx, y: dims.sceneY + cy };
  const under = map.grid.getCenterPoint(at);
  ok("on the made scene a drawn centre sits under a Foundry centre", near(under.x, at.x, 1) && near(under.y, at.y, 1), JSON.stringify({ at, under }));
  const region = game.actors.find((a) => a.getFlag(MODULE_ID, "cookbook")?.id === "zz.region");
  ok("the region's place was brought into the world and is the map's place", Boolean(region) && map.flags[MODULE_ID].location === region.uuid);
  check("three sites set down", map.tokens.size, 3);
  const worldOf = (cbId) => game.actors.find((a) => a.getFlag(MODULE_ID, "cookbook")?.id === cbId)?.id;
  check("each token stands on the document its text went to", map.tokens.map((t) => t.actorId), [worldOf("zz.mkt3"), worldOf("zz.adventure"), worldOf("zz.site3")]);
  const token = map.tokens.map((t) => t)[0];
  const [px, py] = plan.frame.toScene(200, 180);
  ok("a site token stands on its point, picture corner included", near(token.x + (0.5 * GRID.pixels) / 2, dims.sceneX + px, 1) && near(token.y + (0.5 * GRID.pixels) / 2, dims.sceneY + py, 1));
  // The adventures step writes the book's Adventure; the map step counts none.
  check("the map step writes no Adventure", Object.keys(first).filter((key) => /adventure/i.test(key)), []);

  check("zones laid and waiting", [first.zones, first.zonesHeld, first.zonesWaiting, first.zonesRefused], [3, 0, 1, 0]);
  const zoneOf = (scene, zoneId) => scene.regions.find((r) => r.getFlag(MODULE_ID, "cookbook")?.zone === zoneId);
  const own = zoneOf(map, "zz.zone1");
  const behavior = own?.behaviors.find((b) => b.type === `${MODULE_ID}.encounterZone`);
  check("the zone's behaviour carries its list and the figures read off its page",
    behavior?.system, { tableUuid: listOne.uuid, placeUuid: null, encounterTarget: 11, encounterTargetNight: 0, encounterEvery: 0, dungeonLevel: 0, journeyCadence: "entry", dayThrows: 3, nightThrows: 5, travelFactor: 0 });
  ok("named from the lang key, never a printed word", own?.name.startsWith("ACKS-IMPORTER.ui.sceneZone|"));
  // The cells the test itself finds inside the outline on the live grid.
  const placed = (x, y) => {
    const [u, v] = plan.frame.toScene(x, y);
    return [Math.round(u) + dims.sceneX, Math.round(v) + dims.sceneY];
  };
  const ring = [];
  for (let k = 0; k < ZZ_OUTLINE.length; k += 2) ring.push(...placed(ZZ_OUTLINE[k], ZZ_OUTLINE[k + 1]));
  const want = [];
  const [i0, j0, i1, j1] = map.grid.getOffsetRange({ x: dims.sceneX, y: dims.sceneY, width: dims.sceneWidth, height: dims.sceneHeight });
  for (let i = i0; i < i1; i++) {
    for (let j = j0; j < j1; j++) {
      const c = map.grid.getCenterPoint({ i, j });
      if (pointInRing(c.x, c.y, ring)) want.push({ i, j });
    }
  }
  ok("the outline holds cells", want.length > 0);
  check("the zone is core's grid shape over the cells whose centres its outline holds", own?.shapes.map((s) => [s.type, s.offsets]), [["grid", want]]);
  check("visible to the Judge only", own?.visibility, 1);

  const cross = zoneOf(map, "yy.zone1");
  const crossed = cross?.behaviors.find((b) => b.type === `${MODULE_ID}.encounterZone`);
  check("a zone from another book reads its own page", [crossed?.system.encounterTarget, crossed?.system.dayThrows, crossed?.system.nightThrows, crossed?.system.journeyCadence], [9, 7, 3, "periods"]);
  check("a list the world lacks is left blank", crossed?.system.tableUuid, null);

  const flat = zoneOf(city, "zz.zone2");
  check("on a gridless map no cell is snapped", flat?.shapes.map((s) => s.type), ["polygon"]);
  check("the outline is carried through the frame", flat?.shapes, [{ type: "polygon", points: ringToScene(XX_OUTLINE, sceneFrame(CITY_EXTRACTION)), hole: false }]);
  check("a zone with no figures inherits", flat?.behaviors.find(() => true)?.system, { tableUuid: null, placeUuid: null, encounterTarget: 0, encounterTargetNight: 0, encounterEvery: 0, dungeonLevel: 0, journeyCadence: "", dayThrows: 0, nightThrows: 0, travelFactor: 0 });
  ok("the run names every region it made", first.created.regions.length === 3);
}

// --- a second run: the map is held, the zones are held, a late list is linked ---------------
{
  const late = table("yy.list9");
  game.tables.set(late.id, late);
  const regionsBefore = map.regions.size;
  const second = await cookbookImportScenes();
  check("the map is held, not made", [second.held, second.shelved], [1, 0]);
  check("held zones are added once, not twice", [second.zones, second.zonesHeld, second.zonesWaiting], [0, 3, 1]);
  check("no Region is added", map.regions.size, regionsBefore);
  const crossed = map.regions.find((r) => r.getFlag(MODULE_ID, "cookbook")?.zone === "yy.zone1")?.behaviors.find(() => true);
  check("the late list is linked", crossed?.system.tableUuid, late.uuid);
  ok("and counted as a repair", second.repaired >= 1);
  ok("the summary names the held zones", notices.at(-1)?.[1]?.includes("scenesZonesHeld"));

  // Each of the two relinks on its own: the held map's repair, and the zone
  // pass when the map's own book is not open.
  const dead = "RollTable.gone000000000000";
  crossed.system.tableUuid = dead;
  check("a held map's repair relinks its zones", [await repairHeldMap(extraction, map), crossed.system.tableUuid], [1, late.uuid]);
  // The travel system the step minted before extractions declared one: a gridded
  // plan read `journey`, and a party arriving on it kept the journey's clock.
  const declared = (held) => held.getFlag(MODULE_ID, "battlemap")?.mapSystem;
  const heldPlan = (mapSystem) => new MockScene({ name: "held", grid: { type: 1, size: 70 }, flags: { [MODULE_ID]: { battlemap: { calibrated: true, distance: 10, autoScale: false, mapSystem } } } });
  const level = { grid: { family: "square", size: 70, distance: 10, units: "ft" }, travel: "delve" };
  const minted = heldPlan("journey");
  check("a held plan carrying the minted journey is brought to the extraction's delve", [await repairHeldMap(level, minted), declared(minted)], [1, "delve"]);
  check("and is not written twice", [await repairHeldMap(level, minted), declared(minted)], [0, "delve"]);
  const judges = heldPlan("settlement");
  check("a declaration that is not the minted one is the Judge's and stays", [await repairHeldMap(level, judges), declared(judges)], [0, "settlement"]);
  const building = { ...level, travelWas: "settlement", windows: true };
  const indoors = heldPlan("settlement");
  check("a building an earlier recipe made a city is brought to its delve", [await repairHeldMap(building, indoors), declared(indoors)], [1, "delve"]);
  const silent = heldPlan("journey");
  check("an extraction declaring no travel leaves the held value", [await repairHeldMap({ grid: level.grid }, silent), declared(silent)], [0, "journey"]);
  const ungridded = new MockScene({ name: "held", flags: { [MODULE_ID]: { battlemap: { calibrated: true, distance: 100, autoScale: false, mapSystem: "settlement" } } } });
  check("an ungridded map's minted settlement is brought to a declared journey", [await repairHeldMap({ travel: "journey" }, ungridded), declared(ungridded)], [1, "journey"]);
  crossed.system.tableUuid = dead;
  const zzDoc = sessions.get("zz");
  sessions.delete("zz");
  const third = await cookbookImportScenes();
  sessions.set("zz", zzDoc);
  check("with the map's book closed the zone pass relinks", [third.held, third.shelved, third.zonesHeld, crossed.system.tableUuid], [0, 0, 1, late.uuid]);
}

// --- a plan of a key space held in the world: the step lays its zone over the plan ----------
{
  const plan = await seedMap({
    bookId: "ww", id: "ww.plan", extraction: BOOK_FILES.ww.scenes["ww.plan"].scene,
    ids: { mapPlaceId: "ww.l1", districtIds: [], placeIds: ["ww.l1-1", "ww.l1-2"] },
  });
  const world = (cbId) => game.actors.find((a) => a.getFlag(MODULE_ID, "cookbook")?.id === cbId);
  sessions.set("ww", { doc: pdf([["a 4 on a d6", 110], ["every three turns", 210], ["level 2", 310]]) });
  const out = await cookbookImportScenes({ books: ["ww"] });
  check("the plan is held and kept", [out.held, out.shelved], [1, 0]);
  ok("the plan is the place it draws", plan?.name === world("ww.l1")?.name && plan?.flags[MODULE_ID].location === world("ww.l1")?.uuid);
  check("each room stands on the plan, hidden", plan?.tokens.map((t) => [t.actorId, t.hidden]), [[world("ww.l1-1")?.id, true], [world("ww.l1-2")?.id, true]]);
  check("the plan is explored a turn at a time", plan?.flags[MODULE_ID].battlemap.mapSystem, "delve");
  const level = plan?.regions.find((r) => r.getFlag(MODULE_ID, "cookbook")?.zone === "ww.zone1");
  const delve = level?.behaviors.find(() => true)?.system;
  // A zone over the whole plan holds every square whose centre lies on the picture.
  const pd = plan.getDimensions();
  const squares = [];
  const [si0, sj0, si1, sj1] = plan.grid.getOffsetRange({ x: pd.sceneX, y: pd.sceneY, width: pd.sceneWidth, height: pd.sceneHeight });
  for (let i = si0; i < si1; i++) {
    for (let j = sj0; j < sj1; j++) {
      const c = plan.grid.getCenterPoint({ i, j });
      if (c.x >= pd.sceneX && c.x <= pd.sceneX + pd.sceneWidth && c.y >= pd.sceneY && c.y <= pd.sceneY + pd.sceneHeight) squares.push({ i, j });
    }
  }
  ok("the plan is on a square grid with squares on its picture", plan.grid.isSquare && squares.length > 0);
  check("the level's zone is core's grid shape over every square of the plan, drawn on the Regions layer alone",
    [out.zones, level?.shapes.map((s) => [s.type, s.offsets]), level?.visibility], [1, [["grid", squares]], 0]);
  check("it carries the chance, the interval and the dungeon level read off its page",
    [delve?.encounterTarget, delve?.encounterEvery, delve?.dungeonLevel, delve?.journeyCadence], [4, 3, 2, ""]);
  sessions.delete("ww");
}

// --- one place two books print: either book first, the same place ---------------------------
{
  const docOf = (uuid) => pack.docs.get(String(uuid ?? "").split(".").pop());
  const idOf = (d) => d?.flags?.[MODULE_ID]?.cookbook?.id;
  const claimIdsOf = (d) => [idOf(d), ...(d.flags[MODULE_ID].cookbook.merged ?? [])];
  const blocks = (d) => [...String(d?.system?.notes ?? "").matchAll(/data-acks-entry="([^"]+)"/g)].map((m) => m[1]);
  const shape = (d) => {
    const { id, book, merged } = d.flags[MODULE_ID].cookbook;
    return { id, book, merged, name: d.name, blocks: blocks(d), region: d.system.region, parent: idOf(docOf(d.system.parentUuid)) };
  };
  sessions.set("uu", { doc: pdf([]) });
  sessions.set("vv", { doc: pdf([]) });

  // The later book first: the earlier row binds onto its place.
  await cookbookImportPoiPlaces({ books: ["uu"] });
  const site = shelved("uu.site1");
  const bound = await cookbookImportPoiPlaces({ books: ["vv"] });
  check("the earlier row joins the later book's place", [bound.paired, Boolean(shelved("vv.l1"))], [1, false]);
  const bindShape = shape(site);
  check("the place answers for both, the later book's block first, still in its own region",
    bindShape, { id: "uu.site1", book: "uu", merged: ["vv.l1"], name: "Later", blocks: ["uu.site1", "vv.l1"], region: site.system.region, parent: "uu.region" });
  check("the earlier book's room sits in it", idOf(docOf(shelved("vv.l1-1")?.system.parentUuid)), "uu.site1");
  const docs = pack.docs.size;
  const again = await cookbookImportPoiPlaces({ books: ["vv"] });
  check("a second run joins nothing and makes nothing", [again.paired, pack.docs.size, blocks(site)], [0, docs, ["uu.site1", "vv.l1"]]);

  // A world copy of the joined place is the Judge's: with the library's own
  // document gone, the earlier row makes its place again rather than take the
  // copy. The copy stays in the world through the other order below.
  const [copy] = await MockActor.createDocuments([{ ...site.toObject(), _stats: { compendiumSource: site.uuid } }]);
  const copyNotes = copy.system.notes;
  pack.docs.delete(site.id);
  forgetImportedIndex();
  const remade = await cookbookImportPoiPlaces({ books: ["vv"] });
  const own = shelved("vv.l1");
  check("past a world copy, the earlier row makes its own place in the library", [remade.made, remade.paired, own?.pack], [1, 0, ACTOR_PACK]);
  check("its room sits in that place", shelved("vv.l1-1")?.system.parentUuid, own?.uuid);
  check("the copy is left as it stood", [claimIdsOf(copy), copy.system.notes === copyNotes], [["uu.site1", "vv.l1"], true]);

  // The earlier book first: the later row takes its place over.
  for (const d of pack.docs.filter((x) => ["uu", "vv"].includes(String(x.flags?.[MODULE_ID]?.cookbook?.book)))) pack.docs.delete(d.id);
  forgetImportedIndex();
  await cookbookImportPoiPlaces({ books: ["vv"] });
  const earlier = shelved("vv.l1");
  const room = shelved("vv.l1-1");
  check("the earlier place stands alone first", [earlier?.name, room?.system.parentUuid], ["Earlier", earlier?.uuid]);
  const took = await cookbookImportPoiPlaces({ books: ["uu"] });
  ok("the later row takes the earlier place over", took.paired === 1 && shelved("uu.site1") === earlier && !shelved("vv.l1"));
  check("and it is the place the other order makes", shape(earlier), bindShape);
  check("the room still sits in it", room.system.parentUuid, earlier.uuid);
  const kept = pack.docs.size;
  const held = await cookbookImportPoiPlaces({ books: ["vv"] });
  check("the earlier book run again finds its place held", [held.paired, held.made, pack.docs.size], [0, 0, kept]);
  sessions.delete("uu");
  sessions.delete("vv");
}

// --- a site two books print: either book first, the later book's site ------------------------
{
  const docOf = (uuid) => pack.docs.get(String(uuid ?? "").split(".").pop());
  const idOf = (d) => d?.flags?.[MODULE_ID]?.cookbook?.id;
  const shape = (d) => {
    const { id, book, merged } = d.flags[MODULE_ID].cookbook;
    const blocks = [...String(d.system.notes ?? "").matchAll(/data-acks-entry="([^"]+)"/g)].map((m) => m[1]);
    return { id, book, merged, name: d.name, blocks, region: d.system.region, parent: idOf(docOf(d.system.parentUuid)) };
  };
  sessions.set("ss", { doc: pdf([]) });
  sessions.set("st", { doc: pdf([]) });

  await cookbookImportPoiPlaces({ books: ["st"] });
  const later = shelved("st.site1");
  const bound = await cookbookImportPoiPlaces({ books: ["ss"] });
  check("an earlier book's site joins the later book's, and its own site is made", [bound.paired, bound.made, Boolean(shelved("ss.site1"))], [1, 1, false]);
  const bindShape = shape(later);
  check("the joined site answers for both, its own block first, in its own book's region",
    bindShape, { id: "st.site1", book: "st", merged: ["ss.site1"], name: "Later Site", blocks: ["st.site1", "ss.site1"], region: later.system.region, parent: "st.region" });
  check("the earlier book's own site stands in that book's region", idOf(docOf(shelved("ss.site2")?.system.parentUuid)), "ss.region");
  check("the run lists its region and its own site, never the place it joined", bound.created.places, [shelved("ss.region")?.uuid, shelved("ss.site2")?.uuid]);

  for (const d of pack.docs.filter((x) => ["ss", "st"].includes(String(x.flags?.[MODULE_ID]?.cookbook?.book)))) pack.docs.delete(d.id);
  forgetImportedIndex();
  await cookbookImportPoiPlaces({ books: ["ss"] });
  const earlier = shelved("ss.site1");
  check("the earlier site stands first in its own book's region", [earlier?.name, idOf(docOf(earlier?.system.parentUuid))], ["Earlier Site", "ss.region"]);
  const took = await cookbookImportPoiPlaces({ books: ["st"] });
  ok("the later book's site takes the earlier one over", took.paired === 1 && shelved("st.site1") === earlier && !shelved("ss.site1"));
  check("and is the site the other order makes, moved into the later book's region", shape(earlier), bindShape);

  // The later book counts a creature in the site's text, the earlier one names the site alone.
  await MockActor.create({ name: "Invented Guard", type: "monster", flags: { [MODULE_ID]: { cookbook: { id: "st.guard", book: "st" } } } }, { pack: ACTOR_PACK });
  const guards = () => (shelved("st.site1")?.system.roster ?? []).map(({ name }) => name);
  await cookbookImportPoiPlaces({ books: ["st"] });
  check("a site imported without its creatures is given them by the next import", guards(), ["Invented Guard"]);
  for (const d of pack.docs.filter((x) => ["ss.site1", "st.site1"].includes(idOf(x)))) pack.docs.delete(d.id);
  forgetImportedIndex();
  await cookbookImportPoiPlaces({ books: ["ss"] });
  await cookbookImportPoiPlaces({ books: ["st"] });
  check("a site the later book takes over holds the creatures its row counts", guards(), ["Invented Guard"]);
  sessions.delete("ss");
  sessions.delete("st");
}

// --- a book's region place is made on a need: a row's parent, its overview, or its map ---------
{
  const docOf = (uuid) => pack.docs.get(String(uuid ?? "").split(".").pop());
  const idOf = (d) => d?.flags?.[MODULE_ID]?.cookbook?.id;
  const books = ["pq", "pa", "pb", "pm", "pd"];
  for (const b of books) sessions.set(b, { doc: pdf([]) });
  await cookbookImportPoiPlaces({ books: ["pq"] });
  ok("the later book's region place holds the four sites it printed",
    ["pq.site1", "pq.site2", "pq.site3", "pq.site4"].every((s) => idOf(docOf(shelved(s)?.system.parentUuid)) === "pq.region"));

  const all = await cookbookImportPoiPlaces({ books: ["pa"] });
  check("a book whose only site joins a place that has its parent counts one join and makes nothing", [all.paired, all.made, all.regions], [1, 0, 0]);
  ok("and makes no region place of its own", !shelved("pa.region"));
  check("the place it joined keeps its parent", idOf(docOf(shelved("pq.site1").system.parentUuid)), "pq.region");
  check("nothing it made is listed", all.created.places, []);
  // A folder is made for a place that is, never ahead of one that may not be.
  const folderNamed = (name) => [game.folders, ...[...game.packs].map((p) => p.folders)].some((c) => c.some((f) => f.name === name));
  ok("and leaves no folder for a book that made no place", !folderNamed("pa"));
  ok("while a book that made places has its folder", folderNamed("pq"));

  const withOverview = await cookbookImportPoiPlaces({ books: ["pb"] });
  ok("a book with an overview makes its region place, holding the overview", Boolean(shelved("pb.region")?.system?.notes) && withOverview.regions === 1);
  check("and lists it", withOverview.created.places, [shelved("pb.region")?.uuid]);
  ok("the place its site joined keeps the parent it had", idOf(docOf(shelved("pq.site2").system.parentUuid)) === "pq.region");

  const withMap = await cookbookImportPoiPlaces({ books: ["pm"] });
  ok("a book that carries a region map makes its region place though every site joins", Boolean(shelved("pm.region")) && withMap.paired === 1 && withMap.made === 0);
  ok("the map's place holds no notes of an overview it does not print", !shelved("pm.region").system.notes);

  const own = await cookbookImportPoiPlaces({ books: ["pd"] });
  const site = shelved("pd.site2");
  ok("a book that makes a site of its own makes its region place, and the site stands under it",
    Boolean(shelved("pd.region")) && idOf(docOf(site?.system.parentUuid)) === "pd.region");
  check("the run lists the region before its site, and not the joined place", own.created.places, [shelved("pd.region")?.uuid, site?.uuid]);

  // A joined place that holds no parent is owed the region, and the region is made for it.
  for (const d of pack.docs.filter((x) => ["pq", "pa"].includes(String(x.flags?.[MODULE_ID]?.cookbook?.book)))) pack.docs.delete(d.id);
  forgetImportedIndex();
  await cookbookImportPoiPlaces({ books: ["pq"] });
  const bare = shelved("pq.site1");
  await bare.update({ "system.parentUuid": "" });
  const filled = await cookbookImportPoiPlaces({ books: ["pa"] });
  ok("a joined place with no parent takes the book's region, which is made for it",
    Boolean(shelved("pa.region")) && bare.system.parentUuid === shelved("pa.region").uuid && filled.created.places[0] === shelved("pa.region").uuid);
  for (const b of books) sessions.delete(b);
}

const flagOf = (d) => d?.flags?.[MODULE_ID]?.cookbook ?? {};

/** The two books of one market, each open alone while its places or markets are imported, and what the shelf then holds: `later` is the later book's id for the market. */
function marketBooks(later) {
  const shelf = game.packs.get(JUDGE_ACTOR_PACK);
  const docOf = (uuid) => shelf.docs.get(String(uuid ?? "").split(".").pop());
  const docs = {
    ax1: textPdf([["Alpha", 110, 88], ["Beta", 210, 88], ["Rock", 10, 110], ["+1", 110, 110], ["+2", 210, 110], ["Bark", 10, 130], ["0", 110, 130], ["-1", 210, 130], [ROUTE_LINE, 10, 310]]),
    ax3: textPdf([["+3", 110, 210], ["-2", 210, 210], ["III", 310, 210]]),
  };
  const shape = (d) => ({
    id: flagOf(d).id, book: flagOf(d).book, merged: flagOf(d).merged ?? [], region: d.system.region, parent: flagOf(docOf(d.system.parentUuid)).id ?? null,
    blocks: [...String(d.system.notes ?? "").matchAll(/data-acks-entry="([^"]+)"/g)].map((m) => m[1]),
    marketClass: d.system.market?.marketClassOverride ?? null, demand: d.system.market?.goods?.demand ?? [], from: d.system.market?.goods?.dmProfile?.source?.book ?? null,
  });
  const open = (book) => {
    sessions.delete("ax1");
    sessions.delete("ax3");
    sessions.set(book, { doc: docs[book] });
  };
  const places = (book) => (open(book), cookbookImportPoiPlaces({ books: [book] }));
  const markets = (book) => (open(book), cookbookImportMarketProfiles());
  const wipe = () => {
    for (const d of shelf.docs.filter((x) => ["ax1", "ax3"].includes(flagOf(x).book))) shelf.docs.delete(d.id);
    forgetImportedIndex();
  };
  const answering = () => shelf.docs.filter((d) => [flagOf(d).id, ...(flagOf(d).merged ?? [])].some((id) => id === "ax1.mkt1" || id === later));
  return { shelf, shape, places, markets, wipe, answering };
}

// --- a market two books print: every order, one market, the later book's demand --------------
{
  const { shelf, shape, places, markets, wipe, answering } = marketBooks("ax3.mkt1");
  const shelved = (cbId) => shelf.docs.find((d) => flagOf(d).id === cbId);
  // The later book's places, then its markets, then the earlier book.
  await places("ax3");
  await markets("ax3");
  const late = answering();
  const bound = await markets("ax1");
  check("the earlier book's column joins the later book's market, and its place column waits", [bound.paired, bound.waiting, bound.made], [1, 1, 0]);
  check("one market answers for both", answering().length === 1 && answering()[0] === late[0], true);
  const want = {
    id: "ax3.mkt1", book: "ax3", merged: ["ax1.mkt1"], region: late[0].system.region, parent: "ax3.region", blocks: ["ax3.site1"],
    marketClass: 3, demand: [{ category: "salt", modifier: 3 }, { category: "spices", modifier: -2 }], from: "ax3",
  };
  const first = shape(late[0]);
  check("it carries the later book's id, text, class and demand, and the earlier id", first, want);
  const again = await markets("ax1");
  check("the earlier book run again keeps what the later book wrote", [again.kept, again.paired, again.waiting], [1, 0, 1]);
  await places("ax1");
  const landed = await markets("ax1");
  const own = shelved("ax1.l1");
  check("once its place is built, the place column lands on it", [landed.updated, landed.waiting, own?.system.market?.goods?.demand], [1, 0, [{ category: "salt", modifier: 2 }, { category: "spices", modifier: -1 }]]);
  check("and no stub stood in for it", shelf.docs.filter((d) => flagOf(d).id === "ax1.l1").length, 1);
  const none = { made: 0, kept: 0, waiting: 0, unread: 0 };
  check("the passage is read off the page and its route written", await importTradeRoutes({ quiet: true }), { ...none, made: 1 });
  check("on the market both books answer for, to the other, by the way the passage says",
    late[0].system.market.goods.tradeRoutes?.map(({ marketUuid, water }) => [marketUuid, water]), [[own.uuid, false]]);
  check("read again it is there already", await importTradeRoutes({ quiet: true }), { ...none, kept: 1 });

  // The later book's markets alone, then the earlier book, then the later book's places.
  wipe();
  await markets("ax3");
  await markets("ax1");
  await places("ax3");
  check("the later book's market first, its places last: the same market", [answering().length, shape(answering()[0])], [1, want]);

  // The earlier book first, then the later book's places, then its markets.
  wipe();
  const made = await markets("ax1");
  const early = answering()[0];
  check("the earlier book alone makes its column's market, named by its header, with its own demand",
    [made.made, early?.name, flagOf(early).id, early?.system.market?.goods?.dmProfile?.source?.book], [1, "Alpha", "ax1.mkt1", "ax1"]);
  check("its other columns name no market of their own here", shelf.docs.filter((d) => (flagOf(d).id ?? "").startsWith("ax1.mkt")).length, 1);
  // The Judge files it in the earlier book's own place, which no column
  // wrote: the takeover leaves that parent standing.
  const home = await MockActor.create({
    name: "Home", type: LOCATION_TYPE, system: { notes: "", parentUuid: "" },
    flags: { [MODULE_ID]: { cookbook: { id: "ax1.adventure", book: "ax1", kind: "kind.oseAdventure" } } },
  }, { pack: JUDGE_ACTOR_PACK });
  early.system.parentUuid = home.uuid;
  const took = await places("ax3");
  check("the later book's site takes that market over", [took.paired, answering().length, answering()[0] === early, early.name], [1, 1, true, "Later Site"]);
  await markets("ax3");
  check("and its markets replace the earlier printing's demand; the Judge's parent stands", shape(early), { ...want, parent: "ax1.adventure" });

  // The earlier book first, then the later book's markets, then its places;
  // a name the Judge gave the market stands through the takeover.
  wipe();
  await markets("ax1");
  const named = answering()[0];
  named.name = "Judged";
  const over = await markets("ax3");
  check("the later book's market step takes the earlier market over", [over.paired, over.made, answering().length], [1, 0, 1]);
  await places("ax3");
  check("and ends where every other order does", shape(named), want);
  check("the Judge's name stands", named.name, "Judged");
  sessions.delete("ax1");
  sessions.delete("ax3");
}

// --- a column paired with a later book's site, onto which that book's grid lands the market -----
{
  const saved = { ax1: BOOK_FILES.ax1, ax3: BOOK_FILES.ax3 };
  const ax1 = structuredClone(saved.ax1);
  ax1.entries["ax1.grid1"].meta = { markets: { mkt1: { sameAs: "ax3.site1" }, mkt2: { place: "ax1.l1" } } };
  const ax3 = structuredClone(saved.ax3);
  ax3.entries["ax3.site1"] = { ...loc("Region — Sites"), name: "Later Site" };
  delete ax3.entries["ax3.mkt1"];
  ax3.entries["ax3.grid1"].meta = { markets: { mkt1: { place: "ax3.site1" } } };
  BOOK_FILES.ax1 = ax1;
  BOOK_FILES.ax3 = ax3;
  await loadCookbook();
  const { shape, places, markets, wipe, answering } = marketBooks("ax3.site1");
  wipe();
  // The later book whole, then the earlier book.
  await places("ax3");
  await markets("ax3");
  const site = answering();
  const bound = await markets("ax1");
  check("the earlier book's column binds onto the later book's site", [bound.paired, bound.made, answering().length, answering()[0] === site[0]], [1, 0, 1, true]);
  const want = {
    id: "ax3.site1", book: "ax3", merged: ["ax1.mkt1"], region: site[0].system.region, parent: "ax3.region", blocks: ["ax3.site1"],
    marketClass: 3, demand: [{ category: "salt", modifier: 3 }, { category: "spices", modifier: -2 }], from: "ax3",
  };
  check("the site answers for both and carries the later book's market", shape(site[0]), want);

  // The earlier book first: the later book's site takes its market over, and
  // the later grid's column lands on the site.
  wipe();
  const made = await markets("ax1");
  check("the earlier book alone makes its column's market", [made.made, flagOf(answering()[0]).id], [1, "ax1.mkt1"]);
  const took = await places("ax3");
  check("the later book's site takes that market over", [took.paired, answering().length, flagOf(answering()[0]).id], [1, 1, "ax3.site1"]);
  const landed = await markets("ax3");
  check("and the later grid's column lands its market on it", [landed.updated, landed.waiting, shape(answering()[0])], [1, 0, want]);

  // The later grid first waits for its site; the earlier book makes its
  // market, and the site and the column's market join it.
  wipe();
  const early = await markets("ax3");
  check("the later grid waits for the site its column names", [early.waiting, early.made, answering().length], [1, 0, 0]);
  await markets("ax1");
  await places("ax3");
  await markets("ax3");
  check("every order ends in one place", [answering().length, shape(answering()[0])], [1, want]);

  wipe();
  BOOK_FILES.ax1 = saved.ax1;
  BOOK_FILES.ax3 = saved.ax3;
  await loadCookbook();
  sessions.delete("ax1");
  sessions.delete("ax3");
}

// --- a place of the earlier book that the later one seats its market on: one town, and one route to it -----
{
  const { shelf, places, markets, wipe } = marketBooks("ax3.mkt1");
  const { entries } = BOOK_FILES.ax1;
  const pair = async (/** @type {object} */ meta, /** @type {object} */ column) => {
    entries["ax1.l1"].meta = { ...entries["ax1.l1"].meta, sameAs: undefined, unique: undefined, ...meta };
    entries["ax1.grid1"].meta.markets.mkt1 = column;
    await loadCookbook();
  };
  const run = async (/** @type {string[]} */ ...books) => {
    for (const b of books) await places(b).then(() => markets(b));
  };
  const towns = () => shelf.docs.filter((d) => ["ax1.l1", "ax3.mkt1"].some((id) => [flagOf(d).id, ...(flagOf(d).merged ?? [])].includes(id)));
  const blocks = (d) => [...d.system.notes.matchAll(/data-acks-entry="([^"]+)"/g)].map((m) => m[1]);
  for (const order of [["ax1", "ax3"], ["ax3", "ax1"]]) {
    await pair({ sameAs: "ax3.mkt1", unique: [1] }, {});
    wipe();
    await run(...order);
    check(`${order.join(", then ")}: one town with both books' text`, towns().map((d) => [flagOf(d).id, flagOf(d).merged, blocks(d)]), [["ax3.mkt1", ["ax1.l1"], ["ax3.site1", "ax1.l1"]]]);
  }
  // A library that made two places before the rows were paired keeps both, and the route goes to one.
  await pair({}, {});
  wipe();
  await run("ax1", "ax3");
  await pair({ sameAs: "ax3.mkt1", unique: [1] }, {});
  await run("ax1", "ax3");
  check("two places that stand already are left as they are", towns().length, 2);
  await places("ax1");
  await importTradeRoutes({ quiet: true });
  const goals = shelf.docs.filter(() => true).flatMap((d) => (d.system.market?.goods?.tradeRoutes ?? []).map((r) => r.marketUuid));
  check("and the printed route leads to the later book's alone", goals, [towns().find((d) => flagOf(d).id === "ax3.mkt1").uuid]);
  wipe();
  await pair({}, { sameAs: "ax3.mkt1" });
  sessions.delete("ax1");
}

// --- a grid's printing errata: each band read under the market whose figures it holds ----------
{
  // One page before and after its correction. The page prints the second
  // market's name over the first market's figures; corrected, the band reads
  // under the first market and the second is left with nothing from the page.
  const rawCol = (key, x0) => ({ key, x0, x1: x0 + 90, pattern: "raw" });
  const gridOf = (key, meta) => ({
    kind: "kind.marketGrid", name: "Grid", cite: "R 1", pages: [1], ...(meta ? { meta } : {}),
    fields: {
      "grids.markets": {
        op: "grid", page: 1, box: { x0: 0, x1: 400, y0: 200, y1: 220 }, rowBands: [{ key, y0: 205, y1: 215 }],
        cols: [rawCol("salt", 100), rawCol("spices", 200), rawCol("marketClass", 300)],
      },
    },
  });
  const record = (market) => ({ kind: "kind.marketRecord", name: "Record", cite: "R 2", pages: [1], meta: { market }, fields: {} });
  const bookOf = (grid) => ({
    schema: SCHEMA, book: { id: "er" },
    entries: {
      "er.region": loc("Region — Overview"),
      "er.site1": { ...loc("Region — Sites", { market: "mkt1" }), name: "First Site" },
      "er.site2": { ...loc("Region — Sites", { market: "mkt2" }), name: "Second Site" },
      "er.mkt1": record("mkt1"),
      "er.mkt2": record("mkt2"),
      "er.grid1": grid,
    },
  });
  const printed = bookOf(gridOf("mkt2"));
  const corrected = bookOf(gridOf("mkt1", { errata: { mkt1: "er-1", mkt2: "er-1" } }));
  // An unregistered book files its places on the library shelf.
  const shelf = game.packs.get(ACTOR_PACK);
  const shelved = (cbId) => shelf.docs.find((d) => flagOf(d).id === cbId);
  const shape = (d) => ({
    blocks: [...String(d?.system.notes ?? "").matchAll(/data-acks-entry="([^"]+)"/g)].map((m) => m[1]),
    marketClass: d?.system.market?.marketClassOverride ?? null, demand: d?.system.market?.goods?.demand ?? [], from: d?.system.market?.goods?.dmProfile?.source?.book ?? null,
  });
  const load = async (cb) => {
    BOOK_FILES.er = cb;
    await loadCookbook();
    sessions.set("er", { doc: textPdf([["+3", 110, 210], ["-2", 210, 210], ["III", 310, 210]]) });
  };
  const figures = { marketClass: 3, demand: [{ category: "salt", modifier: 3 }, { category: "spices", modifier: -2 }], from: "er" };
  const none = { marketClass: null, demand: [], from: null };

  // A world that imported the page as printed.
  await load(printed);
  await cookbookImportPoiPlaces({ books: ["er"] });
  await cookbookImportMarketProfiles();
  check("as printed, the figures land under the name the page prints over them",
    [shape(shelved("er.mkt1")), shape(shelved("er.mkt2"))], [{ blocks: ["er.site1"], ...none }, { blocks: ["er.site2"], ...figures }]);

  // The corrected grid run over that world.
  await load(corrected);
  const run = await cookbookImportMarketProfiles();
  check("corrected, the figures move to their market and the unprinted one is cleared of them",
    [shape(shelved("er.mkt1")), shape(shelved("er.mkt2"))],
    [{ blocks: ["er.site1", "er.mkt1#erratum"], ...figures }, { blocks: ["er.site2", "er.mkt2#erratum"], ...none }]);
  check("both count as updated, and nothing conflicts", [run.updated, run.made, run.conflicts], [2, 0, []]);
  const note = /<div[^>]*data-acks-entry="er\.mkt2#erratum"[\s\S]*?<\/div>/.exec(String(shelved("er.mkt2")?.system.notes ?? ""))?.[0] ?? "";
  ok("the note links the page the correction is read off", note.includes('data-book="er"') && note.includes('data-page="1"'));
  await cookbookImportMarketProfiles();
  await cookbookImportPoiPlaces({ books: ["er"] });
  check("run again, nothing is written twice", [shape(shelved("er.mkt1")), shape(shelved("er.mkt2"))],
    [{ blocks: ["er.site1", "er.mkt1#erratum"], ...figures }, { blocks: ["er.site2", "er.mkt2#erratum"], ...none }]);

  // A fresh world that runs the corrected markets before its places: the
  // site's text lands ahead of the note the market step left.
  for (const d of shelf.docs.filter((x) => flagOf(x).book === "er")) shelf.docs.delete(d.id);
  forgetImportedIndex();
  await cookbookImportMarketProfiles();
  await cookbookImportPoiPlaces({ books: ["er"] });
  check("markets first, the site's text joins the note", shape(shelved("er.mkt1")), { blocks: ["er.site1", "er.mkt1#erratum"], ...figures });

  // A market a column places on a row of its own is cleared on that place.
  const placed = (cb) => {
    cb.entries["er.own"] = loc("Space");
    cb.entries["er.own-1"] = loc("Space", { space: "er.own" });
    cb.entries["er.grid1"].meta = { ...cb.entries["er.grid1"].meta, markets: { mkt2: { place: "er.own" } } };
    return cb;
  };
  for (const d of shelf.docs.filter((x) => flagOf(x).book === "er")) shelf.docs.delete(d.id);
  forgetImportedIndex();
  await load(placed(bookOf(gridOf("mkt2"))));
  await cookbookImportPoiPlaces({ books: ["er"] });
  await cookbookImportMarketProfiles();
  const own = shelved("er.own");
  check("as printed, the placed column's figures land on its place", shape(own).demand, figures.demand);
  await load(placed(bookOf(gridOf("mkt1", { errata: { mkt1: "er-1", mkt2: "er-1" } }))));
  await cookbookImportMarketProfiles();
  check("corrected, that place is cleared and noted, and the market's own id is not made",
    [shape(own).demand, shape(own).from, shape(own).blocks.includes("er.mkt2#erratum"), Boolean(shelved("er.mkt2")?.system.market?.goods?.demand?.length)],
    [[], null, true, false]);
  sessions.delete("er");
  delete BOOK_FILES.er;
}

// --- a market only a record prints: a line of a liege's list, or a sentence of another book -----
{
  const line = "Kept as a Class V place";
  const box = (/** @type {number} */ y) => ({ x0: 0, x1: 400, y0: y - 5, y1: y + 5 });
  const stated = (/** @type {number[]} */ at) => ({
    kind: "kind.marketRecord", name: "Record", cite: "S 1", pages: [1], meta: { market: "mkt2", place: "fm.site2" },
    fields: { marketClass: { op: "text", page: 1, paras: [{ box: box(100) }] } }, figureSpans: { marketClass: { hash: textHash(line), at } },
  });
  const listed = (/** @type {string} */ market, /** @type {number} */ y) => ({
    kind: "kind.marketRecord", name: "Record", cite: "F 2", pages: [1], meta: { market, listed: true },
    fields: { name: { op: "heading", page: 1, box: { ...box(y), x1: 190 }, hash: printKey(`Ruler (${market})`) }, families: { op: "value", page: 1, box: { ...box(y), x0: 200 }, pattern: "raw" } },
  });
  BOOK_FILES.fm = {
    schema: SCHEMA, book: { id: "fm" },
    entries: {
      "fm.region": loc("Region — Overview"),
      "fm.site1": { ...loc("Region — Sites", { market: "mkt1" }), name: "First Site" },
      "fm.site2": { ...loc("Region — Sites"), name: "Second Site" },
      "fm.mkt1": listed("mkt1", 300),
      "fm.mkt2": listed("mkt2", 330),
      "fm.grid1": {
        kind: "kind.marketGrid", name: "Grid", cite: "F 1", pages: [1], meta: { markets: { mkt2: { place: "fm.site2" } }, errata: { mkt2: "fm-1" } },
        fields: { "grids.markets": { op: "grid", page: 1, box: { x0: 0, x1: 400, y0: 200, y1: 220 }, rowBands: [{ key: "mkt1", y0: 205, y1: 215 }], cols: [{ key: "salt", x0: 100, x1: 190, pattern: "raw" }, { key: "marketClass", x0: 300, x1: 390, pattern: "raw" }] } },
      },
    },
  };
  BOOK_FILES.fs = { schema: SCHEMA, book: { id: "fs" }, entries: { "fs.mkt2": stated([16, 17]) } };
  const open = async (text = line) => {
    await loadCookbook();
    sessions.set("fm", { doc: textPdf([["+3", 110, 210], ["VI", 310, 210], ["Ruler (mkt1)", 10, 300], ["900/70", 210, 300], ["Ruler (mkt2)", 10, 330], ["1,000/80", 210, 330]]) });
    sessions.set("fs", { doc: textPdf([[text, 10, 100]]) });
  };
  const town = (/** @type {string} */ id) => game.packs.get(ACTOR_PACK).docs.find((d) => flagOf(d).id === id);
  const figures = (/** @type {string} */ id) => [town(id)?.name, town(id)?.system.market?.marketClassOverride ?? null, town(id)?.system.market?.urbanFamilies ?? null];

  await open();
  const early = await cookbookImportMarketProfiles({ books: ["fs"] });
  check("a sentence makes no place: with none held it waits", [early.waiting, early.made, town("fm.site2")], [1, 0, undefined]);
  await cookbookImportPoiPlaces({ books: ["fm"] });
  await cookbookImportMarketProfiles({ books: ["fm"] });
  check("a liege's list gives each market its urban families and no name", [figures("fm.mkt1"), figures("fm.site2")], [["First Site", 6, 70], ["Second Site", null, 80]]);
  await open("Another printing of it");
  const other = await cookbookImportMarketProfiles({ books: ["fs"] });
  check("another printing's sentence is refused and writes nothing", [other.refused, figures("fm.site2")[1]], [1, null]);
  await open();
  await cookbookImportMarketProfiles({ books: ["fs"] });
  check("the sentence's class lands on the place another book made", figures("fm.site2"), ["Second Site", 5, 80]);
  await town("fm.site2").update({ "system.market.urbanFamilies": 95 });
  await cookbookImportMarketProfiles();
  check("a count the Judge typed stands", figures("fm.site2"), ["Second Site", 5, 95]);
  await cookbookImportMarketProfiles({ books: ["fm"], repair: mergedTally("take") });
  check("until a repair takes the page's", figures("fm.site2")[2], 80);
  sessions.delete("fm");
  sessions.delete("fs");
  delete BOOK_FILES.fm;
  delete BOOK_FILES.fs;
}

// --- a market place's name: the market step's read name stands in either run order, and a repair refreshes it ----
{
  // Two markets bound by a site each. The first has a record that prints a heading; the second has none, so
  // the market step reads no name for it and its site's heading stands.
  const rawCol = (key, x0) => ({ key, x0, x1: x0 + 90, pattern: "raw" });
  const bookOf = (heading) => ({
    schema: SCHEMA, book: { id: "nm" },
    entries: {
      "nm.region": loc("Region — Overview"),
      "nm.site1": { ...loc("Region — Sites", { market: "mkt1" }), name: "First Site" },
      "nm.site2": { ...loc("Region — Sites", { market: "mkt2" }), name: "Second Site" },
      "nm.mkt1": {
        kind: "kind.marketRecord", name: "Record", cite: "N 2", pages: [1], meta: { market: "mkt1" },
        fields: { name: { op: "heading", page: 1, box: { x0: 0, x1: 400, y0: 295, y1: 310 }, hash: printKey(heading) } },
      },
      "nm.mkt2": { kind: "kind.marketRecord", name: "Record", cite: "N 2", pages: [1], meta: { market: "mkt2" }, fields: {} },
      "nm.grid1": {
        kind: "kind.marketGrid", name: "Grid", cite: "N 1", pages: [1],
        fields: {
          "grids.markets": {
            op: "grid", page: 1, box: { x0: 0, x1: 400, y0: 200, y1: 240 },
            rowBands: [{ key: "mkt1", y0: 205, y1: 215 }, { key: "mkt2", y0: 225, y1: 235 }],
            cols: [rawCol("salt", 100), rawCol("spices", 200), rawCol("marketClass", 300)],
          },
        },
      },
    },
  });
  const shelf = game.packs.get(ACTOR_PACK);
  const shelved = (cbId) => shelf.docs.find((d) => flagOf(d).id === cbId);
  const names = () => [shelved("nm.mkt1")?.name, shelved("nm.mkt2")?.name];
  const load = async (/** @type {string} */ heading) => {
    BOOK_FILES.nm = bookOf(heading);
    await loadCookbook();
    sessions.set("nm", {
      doc: textPdf([["+3", 110, 210], ["-2", 210, 210], ["III", 310, 210], ["+1", 110, 230], ["0", 210, 230], ["II", 310, 230], [heading, 10, 300]]),
    });
  };
  const wipe = () => {
    for (const d of shelf.docs.filter((x) => flagOf(x).book === "nm")) shelf.docs.delete(d.id);
    forgetImportedIndex();
  };
  const places = () => cookbookImportPoiPlaces({ books: ["nm"] });
  const markets = (repair = null) => cookbookImportMarketProfiles({ repair });

  await load("Orchard Market");
  await places();
  check("a site that makes its market first names it by its own heading", names(), ["First Site", "Second Site"]);
  await markets();
  check("the market step then names the market it read, and leaves the one it read no name for",
    [names(), shelved("nm.mkt1")?.flags[MODULE_ID].cookbook.printed], [["Orchard Market", "Second Site"], "Orchard Market"]);

  wipe();
  await markets();
  check("the market step first leaves the neutral label where it read no name", [shelved("nm.mkt1")?.name, shelved("nm.mkt2")?.name?.startsWith("ACKS-IMPORTER.markets.label")], ["Orchard Market", true]);
  await places();
  check("the sites then bind: the read name stands, the site's heading fills the neutral one", names(), ["Orchard Market", "Second Site"]);
  await places();
  await markets();
  check("run again, the same names", names(), ["Orchard Market", "Second Site"]);

  // A repair that reads another heading refreshes the name; a Judge's rename holds until a decision takes it.
  await load("Orchard Exchange");
  await markets();
  check("a heading read again renames a place the import named", names(), ["Orchard Exchange", "Second Site"]);
  const judged = shelved("nm.mkt1");
  judged.name = "Judged";
  await load("Orchard Bourse");
  await markets();
  check("an ordinary run leaves a Judge's rename", judged.name, "Judged");
  const keep = mergedTally("keep");
  await markets(keep);
  check("a repair holding the rename lists it with both names and writes neither",
    [judged.name, keep.edits.map((e) => [e.path, e.current, e.page])], ["Judged", [["name", "Judged", "Orchard Bourse"]]]);
  const take = mergedTally({ take: new Set([`${judged.uuid}#name`]) });
  await markets(take);
  check("and a decision taking it writes the read name", [judged.name, take.edits.length], ["Orchard Bourse", 0]);

  sessions.delete("nm");
  delete BOOK_FILES.nm;
  wipe();
}

// --- shapes the Foundry half depends on -------------------------------------------------------
{
  const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
  const frameOf = (f) => JSON.stringify({ ...f, toScene: f.toScene(123, 45) });
  check("an extraction without a grid frames the same picture", frameOf(sceneFrame(CITY_EXTRACTION, { pixelsPerPoint: undefined })), frameOf(sceneFrame(CITY_EXTRACTION)));
  const lang = JSON.parse(read("lang/en.json"));
  for (const key of ["sceneZone", "scenesSummary", "scenesZonesMade", "scenesZonesHeld", "scenesZonesRefused", "poiRegionsDescribed", "poiSitesBound"]) {
    ok(`lang has ACKS-IMPORTER.ui.${key}`, typeof lang[`ACKS-IMPORTER.ui.${key}`] === "string");
  }
}

// --- one reading of the library while a pass that writes nothing runs ----------------
{
  const pack = game.packs.get(ACTOR_PACK);
  const real = pack.getDocuments;
  let reads = 0;
  pack.getDocuments = function (o) {
    reads++;
    return real.call(this, o);
  };
  try {
    let first = 0;
    await holdingLibrary(async () => {
      const a = await importedDocs("Actor");
      first = reads;
      a.length = 0;
      const b = await importedDocs("Actor");
      ok("inside a hold the packs are read once per type, and each answer is its own copy", first >= 1 && reads === first && b.length > 0, { first, reads, b: b.length });
    });
    await importedDocs("Actor");
    ok("once the hold ends the library is read afresh", reads === 2 * first, { first, reads });
  } finally {
    pack.getDocuments = real;
  }
}

for (const b of INVENTED_MAP_BOOKS) delete MAP_BOOKS[b];
for (const b of INVENTED_KEYED_BOOKS) delete KEYED_BOOKS[b];

if (failed) {
  console.error(`\nregion-import: ${failed} failure(s)`);
  process.exit(1);
}
console.error("region-import: OK");
