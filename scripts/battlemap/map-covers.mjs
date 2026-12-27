// @ts-check
/* global Hooks, canvas, CONST, createImageBitmap, document, game, PIXI */
/**
 * Covers over what a map was printed with for the Judge: keys, notes and the
 * marks of secret doors. A cover is a players-only tile (`lib/players-only-tile.mjs`)
 * drawn from clean pieces of the same picture, so players see plain floor or
 * wall there and the Judge reads the mark through it.
 *
 * The keys and notes of a map stand on one tile the size of the picture. Each
 * secret stands on a small one of its own, which is hidden once its door is
 * opened or made a plain one, its way through the floor is switched on, or the
 * trap it marks is found or sprung.
 * A cover is an ordinary tile: moved, deleted, or shown again from its HUD.
 */

import { ART_DIR, FLAG_COVER, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { boundsOf, carryStrip, floorPieces, meet, roundAll, stripOf, wallPieces } from "./map-cover-logic.mjs";
import { activeLevel, backgroundSrc } from "./scene-image.mjs";
import { TRAP_ZONE_TYPE } from "../formation/constants.mjs";
import { automated } from "../lib/automations.mjs";
import { THING_KINDS, trapMarks } from "../lib/place-things-logic.mjs";
import { THINGS_FLAG, thingsOf } from "../lib/place-things.mjs";
import { playersOnlyUpdates, PLAYERS_ONLY_FLAG } from "../lib/players-only-tile.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { buildPointerCatcher } from "../lib/pointer-catcher.mjs";
import { isActiveGMSeat, makeLoc } from "../lib/util.mjs";
import { regionOfLocation } from "../location/scene-link.mjs";

/** @typedef {import("./map-cover-logic.mjs").Strip} Strip */
/** @typedef {import("./map-cover-logic.mjs").Rect} Rect */
/** @typedef {import("./map-cover-logic.mjs").Line} Line */
/** @typedef {{key: string, rect: Rect, src: string}} CoverPicture `key` is `keys`, or `secret<n>`; `rect` is in the map picture's pixels */

/** The clean pieces are looked for on the picture drawn at this many pixels to the cell. */
const SOLVE_CELL = 50;

/** How far round a mark the picture is read, in cells. */
const SOLVE_REACH = 13;

/** How far off a cover a door still counts as under it, in cells. */
const SLACK = 0.25;

/** A drag shorter than this is a slip, in canvas pixels. */
const MIN_DRAG = 6;

/** The line a dragged box is drawn with. */
const BOX_COLOR = 0xFF_33_33;

/** A turn whose sine is under this is none. */
const LEVEL = 1e-6;

/** How well a cover is kept as WebP, 0 to 1. */
const QUALITY = 0.92;

/** A pixel's bytes. */
const BYTES = 4;

/** How bright the eye takes each color of a pixel to be. */
const BRIGHT = Object.freeze({ red: 0.299, green: 0.587, blue: 0.114 });

/** How long a drawn cover's random name is. */
const NAME_LONG = 8;

const loc = makeLoc(LANG_PREFIX);

/**
 * How many levels a scene has, or a wall is held to.
 * @param {object} doc
 */
const levelCount = (doc) => /** @type {{levels?: {size: number}}} */ (doc).levels?.size ?? 0;

/**
 * Whether a wall stands on a level: one held to none stands on all.
 * @param {object} wall
 * @param {string} id
 */
const onLevel = (wall, id) => !levelCount(wall) || /** @type {{levels: Set<string>}} */ (wall).levels.has(id);

/**
 * A blank drawing surface.
 * @param {number} width
 * @param {number} height
 */
function surface(width, height) {
  const el = document.createElement("canvas");
  el.width = width;
  el.height = height;
  const pen = el.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("this browser gives no 2d canvas");
  return { el, pen };
}

/**
 * Lay strips on a surface, each copied from where it says on the picture. A
 * strip that lies as its piece does moves by whole pixels, so nothing blurs. One
 * copied from another picture is drawn to this one's size, and darkened or paled by its `shade`.
 * @param {CanvasRenderingContext2D} pen
 * @param {(strip: Strip) => ImageBitmap} pictureOf the picture a strip is copied from
 * @param {Strip[]} strips
 * @param {{x: number, y: number}} corner the surface's corner on the picture
 */
function layStrips(pen, pictureOf, strips, corner) {
  for (const strip of strips) {
    const { line, wide, from, shade } = strip;
    const picture = pictureOf(strip);
    const long = Math.hypot(line[2] - line[0], line[3] - line[1]);
    const turn = Math.atan2(line[3] - line[1], line[2] - line[0]);
    const by = turn - Math.atan2(from[3] - from[1], from[2] - from[0]);
    pen.save();
    pen.translate(-corner.x, -corner.y);
    const size = long / (Math.hypot(from[2] - from[0], from[3] - from[1]) || 1);
    const { x, y, w, h } = boundsOf({ line, wide, from });
    const flat = Math.abs(Math.sin(turn * 2)) < LEVEL;
    if (Math.abs(size - 1) < LEVEL && Math.abs(Math.sin(by)) < LEVEL && Math.cos(by) > 0) {
      const [dx, dy] = [Math.round(line[0] - from[0]), Math.round(line[1] - from[1])];
      clipTo(pen, strip, flat);
      pen.drawImage(picture, x - dx, y - dy, w, h, x, y, w, h);
    } else {
      clipTo(pen, strip, flat);
      pen.translate(line[0], line[1]);
      pen.rotate(by);
      pen.scale(size, size);
      pen.translate(-from[0], -from[1]);
      const piece = boundsOf({ line: from, wide: wide / size, from });
      pen.drawImage(picture, piece.x, piece.y, piece.w, piece.h, piece.x, piece.y, piece.w, piece.h);
    }
    if (shade) {
      pen.setTransform(1, 0, 0, 1, -corner.x, -corner.y);
      const pale = shade > 1;
      pen.globalCompositeOperation = pale ? "source-over" : "multiply";
      pen.fillStyle = pale ? `rgb(255 255 255 / ${(shade - 1) * 100}%)` : `hsl(0 0% ${shade * 100}%)`;
      pen.fillRect(x, y, w, h);
    }
    pen.restore();
  }
}

/**
 * Hold the pen to a strip: to the whole pixels it touches where it lies level,
 * so nothing under it shows along its edge.
 * @param {CanvasRenderingContext2D} pen
 * @param {Strip} strip
 * @param {boolean} flat
 */
function clipTo(pen, strip, flat) {
  const { x, y, w, h } = boundsOf(strip);
  pen.beginPath();
  if (flat) pen.rect(x + 1, y + 1, w - 2, h - 2);
  else outlineOf(pen, strip.line, strip.wide);
  pen.clip();
}

/**
 * Trace a strip's outline.
 * @param {CanvasRenderingContext2D} pen
 * @param {Line} line
 * @param {number} wide
 */
function outlineOf(pen, [x0, y0, x1, y1], wide) {
  const half = wide / 2 / (Math.hypot(x1 - x0, y1 - y0) || 1);
  const [nx, ny] = [-(y1 - y0) * half, (x1 - x0) * half];
  pen.moveTo(x0 + nx, y0 + ny);
  pen.lineTo(x1 + nx, y1 + ny);
  pen.lineTo(x1 - nx, y1 - ny);
  pen.lineTo(x0 - nx, y0 - ny);
  pen.closePath();
}

/**
 * Paint all that lies outside some rings as blank paper.
 * @param {CanvasRenderingContext2D} pen
 * @param {Rect} whole
 * @param {number[][]} rings
 */
function blankOutside(pen, whole, rings) {
  pen.fillStyle = "#ffffff";
  pen.beginPath();
  pen.rect(0, 0, whole.w, whole.h);
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i += 2) pen[i ? "lineTo" : "moveTo"](Number(ring[i]), Number(ring[i + 1]));
    pen.closePath();
  }
  pen.fill("evenodd");
}

/**
 * The picture at a path, decoded. Its caller closes it.
 * @param {string} src
 * @returns {Promise<ImageBitmap>}
 */
export async function pictureAt(src) {
  const answer = await fetch(src);
  if (!answer.ok) throw new Error(`the map's picture could not be read (${answer.status})`);
  return createImageBitmap(await answer.blob());
}

/**
 * Upload a drawn cover.
 * @param {HTMLCanvasElement} el
 * @param {string} name without its extension
 * @returns {Promise<string>} the file's path
 */
async function upload(el, name) {
  const blob = await new Promise((/** @type {(b: Blob | null) => void} */ done) => {
    el.toBlob(done, "image/webp", QUALITY);
  });
  if (!blob) throw new Error("the cover could not be drawn");
  const picker = foundry.applications.apps.FilePicker.implementation;
  // A directory that stands is refused, which is the usual case.
  await picker.createDirectory("data", ART_DIR).catch(() => null);
  const file = new File([blob], `${name}.${blob.type === "image/webp" ? "webp" : "png"}`, { type: blob.type });
  const made = await picker.upload("data", ART_DIR, file, {}, { notify: false });
  if (!made || !made.path) throw new Error("the cover could not be uploaded");
  return made.path;
}

/**
 * A strip is copied from a map whose picture was not handed over.
 * @param {string} of
 * @returns {never}
 */
function missing(of) {
  throw new Error(`the picture of ${of}, which a cover is copied from, is missing`);
}

/**
 * Draw and upload the covers of a map's picture: one for its keys and notes and
 * all that lies past its edge, and one for each secret.
 * @param {object} o
 * @param {string} o.src the map's picture
 * @param {string} o.name what the files are called, before each one's key
 * @param {Strip[]} o.strips in the picture's pixels
 * @param {number[][]} [o.edge] flat rings round the drawn map; what lies outside is blank paper
 * @param {Record<string, string>} [o.others] the pictures of the other maps strips are copied from, by the strips' `of`
 * @param {(name: string) => Promise<string | null>} [o.held] the path of a cover already made
 * @returns {Promise<CoverPicture[]>}
 */
export async function drawCovers({ src, name, strips, edge = [], others = {}, held = () => Promise.resolve(null) }) {
  const picture = await pictureAt(src);
  /** @type {Map<string, ImageBitmap>} */
  const opened = new Map();
  try {
    for (const [id, path] of Object.entries(others)) opened.set(id, await pictureAt(path));
    /** @param {Strip} strip */
    const pictureOf = ({ of = "" }) => (of ? opened.get(of) ?? missing(of) : picture);
    const whole = { x: 0, y: 0, w: picture.width, h: picture.height };
    /** @type {{key: string, rect: Rect, mine: Strip[]}[]} */
    const wanted = [];
    const plain = strips.filter((s) => !s.secret);
    if (plain.length || edge.length) wanted.push({ key: "keys", rect: whole, mine: plain });
    for (const n of new Set(strips.map((s) => s.secret ?? 0))) {
      if (!n) continue;
      const mine = strips.filter((s) => s.secret === n);
      const round = roundAll(mine.map(boundsOf));
      const x = Math.max(0, round.x);
      const y = Math.max(0, round.y);
      wanted.push({ key: `secret${n}`, rect: { x, y, w: Math.min(whole.w, round.x + round.w) - x, h: Math.min(whole.h, round.y + round.h) - y }, mine });
    }
    const out = [];
    for (const { key, rect, mine } of wanted) {
      let path = await held(`${name}-${key}`);
      if (!path) {
        const { el, pen } = surface(rect.w, rect.h);
        layStrips(pen, pictureOf, mine, rect);
        if (key === "keys" && edge.length) blankOutside(pen, rect, edge);
        path = await upload(el, `${name}-${key}`);
      }
      out.push({ key, rect, src: path });
    }
    return out;
  } finally {
    picture.close();
    for (const other of opened.values()) other.close();
  }
}

/**
 * The tiles that lay drawn covers on a scene.
 * @param {CoverPicture[]} pictures
 * @param {object} [at]
 * @param {{x: number, y: number}} [at.origin] the map picture's corner on the canvas
 * @param {number} [at.scale] canvas pixels to a pixel of the picture
 * @param {{id: string, bottom: number}[]} [at.levels] the levels the picture stands on; every level where left out
 */
export function coverTiles(pictures, { origin = { x: 0, y: 0 }, scale = 1, levels = [] } = {}) {
  const stand = levels.length ? levels.map(({ id, bottom }) => ({ elevation: bottom, levels: [id] })) : [{}];
  return stand.flatMap((where) => pictures.map(({ key, rect, src }) => ({
    x: Math.round(origin.x + rect.x * scale),
    y: Math.round(origin.y + rect.y * scale),
    width: Math.round(rect.w * scale),
    height: Math.round(rect.h * scale),
    // Its corner is its place: core stands a tile on the middle of its picture unless told.
    texture: { src, anchorX: 0, anchorY: 0 },
    sort: key === "keys" ? 0 : 1,
    locked: true,
    hidden: false,
    ...where,
    flags: { [MODULE_ID]: { [PLAYERS_ONLY_FLAG]: true, [FLAG_COVER]: key } },
  })));
}

/**
 * Whether a tile covers a secret.
 * @param {{flags: object}} tile
 */
const coversSecret = (tile) => /** @type {Record<string, Record<string, string | undefined> | undefined>} */ (tile.flags)[MODULE_ID]?.[FLAG_COVER]?.startsWith("secret") === true;

/**
 * Take covers away, or lay them again.
 * @param {Scene.Implementation} scene
 * @param {TileDocument.Stored[]} tiles
 * @param {boolean} found
 */
async function turnCovers(scene, tiles, found) {
  if (tiles.length) await scene.updateEmbeddedDocuments("Tile", found ? tiles.map((t) => ({ _id: t.id, hidden: true })) : playersOnlyUpdates(tiles, true));
}

/**
 * Show or lay again the secret covers of a scene that meet a piece of its ground.
 * @param {Scene.Implementation | null} scene
 * @param {Rect} ground
 * @param {boolean} found whether the secret there is out
 */
async function setCovers(scene, ground, found) {
  if (!scene || !isActiveGMSeat()) return;
  const slack = SLACK * scene.grid.size;
  const wide = { x: ground.x - slack, y: ground.y - slack, w: ground.w + slack * 2, h: ground.h + slack * 2 };
  const tiles = [...scene.tiles].filter((t) => coversSecret(t) && t.hidden !== found && meet({ x: t.x, y: t.y, w: t.width, h: t.height }, wide));
  await turnCovers(scene, tiles, found);
}

/**
 * A secret door opened, or made a plain door or wall, loses its cover; a door
 * made secret has it laid again.
 * @param {WallDocument.Implementation} wall
 * @param {WallDocument.UpdateData} changes
 */
function doorChanged(wall, changes) {
  const secret = wall.door === CONST.WALL_DOOR_TYPES.SECRET;
  const opened = changes.ds === CONST.WALL_DOOR_STATES.OPEN && secret;
  if (!opened && changes.door === undefined) return;
  const [x0, y0, x1, y1] = wall.c;
  void setCovers(wall.parent, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: 0, h: 0 }, opened || !secret);
}

/**
 * A way through the floor the Judge switches on is found, and its cover goes.
 * @param {RegionBehavior.Implementation} behavior
 * @param {RegionBehavior.UpdateData} changes
 */
function wayChanged(behavior, changes) {
  if (typeof changes.disabled !== "boolean" || !["teleportToken", "changeLevel"].includes(behavior.type)) return;
  const region = behavior.parent;
  const { x, y, width, height } = region?.bounds ?? {};
  if (region && width && height) void setCovers(region.parent, { x: Number(x), y: Number(y), w: width, h: height }, !changes.disabled);
}

/**
 * Show or lay again the covers whose middle lies in a trap's Region. The middle
 * is asked, not the edge: a secret door in the wall of a trapped room keeps its cover.
 * @param {RegionDocument.Implementation | null | undefined} region
 * @param {boolean} known
 */
async function setTrapCovers(region, known) {
  const scene = region?.parent;
  if (!region || !scene || !isActiveGMSeat()) return;
  const tiles = [...scene.tiles].filter((t) => coversSecret(t) && t.hidden !== known
    && region.testPoint({ x: t.x + t.width / 2, y: t.y + t.height / 2, elevation: t.elevation }));
  await turnCovers(scene, tiles, known);
}

/**
 * A trap zone the party learns of loses its cover, and one it no longer knows has it laid again.
 * @param {RegionBehavior.Implementation} behavior
 * @param {RegionBehavior.UpdateData} changes
 */
function zoneChanged(behavior, changes) {
  const { known } = /** @type {{known?: unknown}} */ (changes.system ?? {});
  if (String(behavior.type) === TRAP_ZONE_TYPE && typeof known === "boolean") void setTrapCovers(behavior.parent, known);
}

/**
 * A place whose trap comes to be known loses the cover over it. A trap hidden
 * again keeps it off: the change names the place's whole list, not the trap.
 * @param {Actor.Implementation} place
 * @param {Actor.UpdateData} changes
 */
function placeChanged(place, changes) {
  if (!foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${THINGS_FLAG}`)) return;
  if (thingsOf(place).some((thing) => thing.kind === THING_KINDS.TRAP && trapMarks(thing).known)) void setTrapCovers(/** @type {RegionDocument.Implementation | null} */ (regionOfLocation(place)), true);
}

/* -------------------------------------------- */
/*  Covering a mark by hand                     */
/* -------------------------------------------- */

/**
 * The clean pieces for a mark a Judge boxed on the scene in view, in its
 * picture's pixels: wall where a secret door stands in the box, else floor.
 * @param {ImageBitmap} picture
 * @param {Rect} box in the picture's pixels
 * @param {number} cell the grid's cell in them
 * @param {{line: Line, secret: boolean}[]} walls in them
 * @returns {Strip[]}
 */
export function piecesFor(picture, box, cell, walls) {
  const scale = SOLVE_CELL / cell;
  const reach = SOLVE_REACH * cell;
  const x = Math.max(0, Math.floor(box.x - reach));
  const y = Math.max(0, Math.floor(box.y - reach));
  const w = Math.min(picture.width, Math.ceil(box.x + box.w + reach)) - x;
  const h = Math.min(picture.height, Math.ceil(box.y + box.h + reach)) - y;
  const { el, pen } = surface(Math.round(w * scale), Math.round(h * scale));
  pen.drawImage(picture, x, y, w, h, 0, 0, el.width, el.height);
  const { data } = pen.getImageData(0, 0, el.width, el.height);
  const gray = new Uint8Array(el.width * el.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += BYTES) gray[i] = Number(data[j]) * BRIGHT.red + Number(data[j + 1]) * BRIGHT.green + Number(data[j + 2]) * BRIGHT.blue;
  const image = { gray, width: el.width, height: el.height };
  /** @type {(line: Line) => Line} */
  const small = ([x0, y0, x1, y1]) => [(x0 - x) * scale, (y0 - y) * scale, (x1 - x) * scale, (y1 - y) * scale];
  const mark = { x: Math.floor((box.x - x) * scale), y: Math.floor((box.y - y) * scale), w: Math.ceil(box.w * scale), h: Math.ceil(box.h * scale) };
  const lines = walls.map((wall) => ({ ...wall, line: small(wall.line) }));
  const door = lines.find(({ secret, line }) => secret && meet(mark, { x: (line[0] + line[2]) / 2, y: (line[1] + line[3]) / 2, w: 0.01, h: 0.01 }));
  const opts = { cell: SOLVE_CELL };
  let strips = door ? wallPieces(image, doorStrip(door.line, mark), lines.filter((l) => !l.secret).map((l) => l.line), opts).map(({ line, wide, from }) => ({ line, wide, from, secret: 1 })) : [];
  if (!strips.length) {
    strips = floorPieces(image, mark, opts).map(({ box: b, from }) => ({ ...stripOf({ box: [b.x, b.y, b.w, b.h], from }), secret: door ? 1 : 0 }));
  }
  return strips.map((strip) => carryStrip(strip, (px, py) => [px / scale + x, py / scale + y], 1 / scale));
}

/**
 * The strip a door's mark is drawn in: along the door, as far as the box reaches.
 * @param {Line} line
 * @param {Rect} box
 * @returns {{line: Line, wide: number}}
 */
function doorStrip([x0, y0, x1, y1], box) {
  const long = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [ux, uy] = [(x1 - x0) / long, (y1 - y0) / long];
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const half = Math.max(long, Math.abs(ux) * box.w + Math.abs(uy) * box.h) / 2;
  const wide = Math.abs(uy) * box.w + Math.abs(ux) * box.h;
  return { line: [mx - ux * half, my - uy * half, mx + ux * half, my + uy * half], wide };
}

/**
 * Cover what a Judge boxed on the scene in view.
 * @param {Rect} box in canvas pixels
 * @returns {Promise<boolean>} false where no clean piece fits
 */
export async function coverBox(box) {
  const { scene, dimensions } = canvas;
  /** @type {unknown} */
  const level = activeLevel(scene);
  const viewed = /** @type {{id: string, elevation: {base: number}} | null} */ (level);
  /** @type {unknown} */
  const src = backgroundSrc(scene);
  if (!scene || !dimensions || typeof src !== "string") return false;
  const picture = await pictureAt(src);
  /** @type {Strip[]} */
  let strips;
  const { sceneX, sceneY, sceneWidth } = dimensions;
  const scale = sceneWidth / picture.width;
  try {
    const walls = scene.walls.filter((w) => onLevel(w, viewed?.id ?? "")).map((w) => ({
      line: /** @type {Line} */ (w.c.map((v, i) => (v - (i % 2 ? sceneY : sceneX)) / scale)),
      secret: w.door === CONST.WALL_DOOR_TYPES.SECRET,
    }));
    strips = piecesFor(picture, { x: (box.x - sceneX) / scale, y: (box.y - sceneY) / scale, w: box.w / scale, h: box.h / scale }, scene.grid.size / scale, walls);
  } finally {
    picture.close();
  }
  if (!strips.length) return false;
  // One tile the size of the mark, never the whole picture: a key is numbered like a secret to be drawn, then named for what it is.
  const secret = strips.some((s) => s.secret);
  const drawn = await drawCovers({ src, name: `cover-${scene.id}-${foundry.utils.randomID(NAME_LONG)}`, strips: strips.map((s) => ({ ...s, secret: 1 })) });
  const stands = viewed && levelCount(scene) > 1 ? [{ id: viewed.id, bottom: viewed.elevation.base }] : [];
  const tiles = coverTiles(secret ? drawn : drawn.map((d) => ({ ...d, key: "key" })), {
    origin: { x: sceneX, y: sceneY }, scale, levels: stands,
  });
  await scene.createEmbeddedDocuments("Tile", tiles);
  return true;
}

/** The tool that covers a mark: while it is the tool in hand, a dragged box is covered. */
const brush = {
  /** @type {PIXI.Container | null} */
  layer: null,
  /** @type {{x: number, y: number} | null} */
  start: null,
  busy: false,

  arm() {
    if (this.layer) return;
    const { stage } = canvas;
    if (!stage) return;
    const layer = stage.addChild(new PIXI.Container());
    this.layer = layer;
    const box = new PIXI.Graphics();
    box.eventMode = "none";
    /** @type {(ev: PIXI.FederatedPointerEvent) => Rect | null} */
    const dragged = (ev) => {
      if (!this.start) return null;
      const p = ev.getLocalPosition(stage);
      return { x: Math.min(p.x, this.start.x), y: Math.min(p.y, this.start.y), w: Math.abs(p.x - this.start.x), h: Math.abs(p.y - this.start.y) };
    };
    buildPointerCatcher(layer, {
      down: (ev) => {
        if (ev.button === 0 && !this.busy) this.start = ev.getLocalPosition(stage);
      },
      move: (ev) => {
        const r = dragged(ev);
        if (r) box.clear().lineStyle(2 / stage.scale.x, BOX_COLOR).drawRect(r.x, r.y, r.w, r.h);
      },
      up: (ev, over) => {
        const r = over ? dragged(ev) : null;
        this.start = null;
        box.clear();
        if (r && Math.min(r.w, r.h) >= MIN_DRAG) void this.cover(r);
      },
    });
    layer.addChild(box);
  },

  disarm() {
    this.layer?.destroy({ children: true });
    this.layer = null;
    this.start = null;
  },

  /** @param {Rect} box */
  async cover(box) {
    this.busy = true;
    try {
      if (!(await coverBox(box))) notifyGuidance("warn", loc("covers.noPiece"));
    } catch (error) {
      console.error(`${MODULE_ID} | a mark could not be covered`, error);
      notifyFault("error", loc("covers.failed"));
    } finally {
      this.busy = false;
    }
  },
};

/** Install the covers: what lifts and lays them, and the tool among the Tiles controls. */
export function installMapCovers() {
  Hooks.on("updateWall", automated("automateMapCovers", doorChanged));
  Hooks.on("updateRegionBehavior", automated("automateMapCovers", wayChanged));
  Hooks.on("updateRegionBehavior", automated("automateMapCovers", zoneChanged));
  Hooks.on("updateActor", automated("automateMapCovers", placeChanged));
  Hooks.on("canvasTearDown", () => {
    brush.disarm();
  });
  Hooks.on("getSceneControlButtons", (controls) => {
    const tools = controls["tiles"]?.tools;
    if (!tools || !game.user.isGM) return;
    tools["acksCoverMark"] = {
      name: "acksCoverMark",
      title: `${LANG_PREFIX}.covers.tool`,
      icon: "fa-solid fa-eraser",
      order: 20,
      onChange: (_event, active) => {
        if (active) brush.arm();
        else brush.disarm();
      },
    };
  });
}
