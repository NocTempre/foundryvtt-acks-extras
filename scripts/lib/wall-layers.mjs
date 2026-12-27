// @ts-check
/* global game, canvas, ui, foundry, CONST, document */
/**
 * Layers over a wall: the module's way of meaning something by a line the
 * Judge drew.
 *
 * A wall is Foundry's only drawn LINE, and the module means more than one thing
 * by one — a tripwire, a street. Each is a FLAG over whatever segment is already
 * there and never replaces the wall's own job.
 *
 * The mechanics live here once: the dual flag read, the merge that can empty a
 * field, the all-NONE restriction data a non-blocking line is drawn with, arming
 * core's own wall tool as a preset, and turning a selection of lines into the
 * region they enclose. What a layer MEANS belongs to the feature that owns its
 * key.
 *
 * [wall-geometry.mjs](./wall-geometry.mjs) is the pure half — crossings,
 * distances, the graph. This half needs a world.
 */
import { MODULE_ID } from "./constants.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { elementOf, escape as esc } from "./util.mjs";
import { chainWalls, pointSegmentDistance } from "./wall-geometry.mjs";

/** Pixels within which two region vertices are one corner. */
const SAME_VERTEX_PIXELS = 8;
/** Numbers a polygon point takes in a flat coordinate list. */
const COORDS_PER_POINT = 2;
/** The fewest walls that enclose an area. */
const MIN_LOOP_WALLS = 3;
/** The fewest flat coordinates (three points) a closed chain holds. */
const MIN_LOOP_COORDS = 6;

/** @typedef {WallDocument.Stored | WallDocument.Implementation} WallDoc a wall as the scene holds it, or as the canvas layer does */
/** @typedef {Record<string, unknown>} WallLayer a layer's raw data */
/** @typedef {WallDoc | { flags?: Record<string, Record<string, unknown> | undefined> | undefined, move?: number | undefined }} WallLike a wall as a document or as plain data */
/** @typedef {{ key: string, cls: string, type: "select" | "checkbox" | "text" | "number", label: string, blank?: string | null | undefined, options?: [string, string][] | undefined }} LayerField */
/** @typedef {{ label: string, hint: string, blockingHint: string, fields: LayerField[] }} LayerSpec */

/**
 * A wall's layer under `key`, raw, or null when it carries none.
 *
 * Read through the document's accessor where there is one, and off the raw
 * flags where there is not: a wall arrives as a document or as plain data (a
 * create hook's bag, the palette's preset, a scene's source).
 *
 * @param {WallLike | null | undefined} wall
 * @param {string} key
 * @returns {WallLayer | null}
 */
export function wallLayer(wall, key) {
  /** @type {unknown} */
  const raw = (wall && "getFlag" in wall ? wall.getFlag(MODULE_ID, key) : null) ?? wall?.flags?.[MODULE_ID]?.[key] ?? null;
  return /** @type {WallLayer | null} */ (raw);
}

/**
 * Does this wall carry a layer under `key` at all?
 * @param {WallLike | null | undefined} wall
 * @param {string} key
 * @returns {boolean}
 */
export const hasWallLayer = (wall, key) => Boolean(wallLayer(wall, key));

/**
 * Write a layer, merging the patch over what is there.
 *
 * The merge is done here and written as a forced replacement, since a flag
 * write is itself a merge and cannot empty a field: a patch of `{repeatLock: {}}`
 * would leave every entry standing.
 *
 * @param {WallDoc} wall
 * @param {string} key
 * @param {WallLayer} patch
 * @returns {Promise<unknown>}
 */
export async function setWallLayer(wall, key, patch) {
  const merged = { ...wallLayer(wall, key), ...patch };
  return wall.setFlag(MODULE_ID, key, foundry.data.operators.ForcedReplacement.create(merged));
}

/**
 * Put a layer on each of these walls, and count what that did.
 *
 * A wall's own properties are never altered. `blocking` counts the walls that
 * still restrict movement, so a caller can warn of a line the party cannot
 * cross; `added` and `updated` split the walls by whether they already carried
 * the layer.
 *
 * @param {WallDoc[]} walls
 * @param {string} key the layer's flag
 * @param {(wall: WallDoc) => WallLayer} patchOf the patch to write on one wall,
 *   read before that wall is written
 * @returns {Promise<{added: number, updated: number, blocking: number}>}
 */
export async function layerWalls(walls, key, patchOf) {
  let added = 0;
  let updated = 0;
  let blocking = 0;
  for (const wall of walls) {
    const had = hasWallLayer(wall, key);
    await setWallLayer(wall, key, patchOf(wall));
    if (had) updated++;
    else added++;
    if (blocksMovement(wall)) blocking++;
  }
  return { added, updated, blocking };
}

/**
 * Take a layer off a wall, leaving the wall itself exactly as it was.
 * @param {WallDoc} wall
 * @param {string} key
 * @returns {Promise<unknown>}
 */
export async function clearWallLayer(wall, key) {
  return wall.unsetFlag(MODULE_ID, key);
}

/**
 * Every wall of a scene carrying a layer under `key`.
 * @param {Scene.Stored | null | undefined} scene
 * @param {string} key
 * @returns {WallDoc[]}
 */
export function wallsFlagged(scene, key) {
  return [...(scene?.walls ?? [])].filter((w) => hasWallLayer(w, key));
}

/**
 * A wall that obstructs nothing: the shape a non-blocking line is drawn as.
 * Resolved at call time, since the restriction vocabulary is a Foundry global.
 *
 * @returns {{ move: number, sight: number, sound: number, light: number }}
 */
export function openWallData() {
  const none = CONST.EDGE_SENSE_TYPES.NONE;
  return { move: none, sight: none, sound: none, light: none };
}

/**
 * Does this wall block movement? The one question a travel line must answer no to.
 * @param {WallLike | null | undefined} wall
 * @returns {boolean}
 */
export function blocksMovement(wall) {
  const none = CONST.EDGE_SENSE_TYPES.NONE;
  return (wall?.move ?? none) !== none;
}

/**
 * The walls the Judge currently has selected, as documents.
 * @returns {WallDoc[]}
 */
export function controlledWalls() {
  return (liveCanvas()?.walls?.controlled ?? []).map((w) => w.document).filter(Boolean);
}

/**
 * The wall nearest a canvas point, within `reach` pixels.
 *
 * @param {Scene.Stored | null | undefined} scene
 * @param {number} x
 * @param {number} y
 * @param {number} reach
 * @param {string | null} [key] consider only walls carrying this layer
 * @returns {WallDoc | null}
 */
export function wallNear(scene, x, y, reach, key = null) {
  /** @type {{ wall: WallDoc, dist: number } | null} */
  let best = null;
  for (const wall of scene?.walls ?? []) {
    if (key && !hasWallLayer(wall, key)) continue;
    const dist = pointSegmentDistance(x, y, wall.c);
    if (dist <= reach && (!best || dist < best.dist)) best = { wall, dist };
  }
  return best?.wall ?? null;
}

/**
 * The setting key core's wall palette stores its preset under, null where the walls layer names no palette.
 * The palette class is reached through the walls layer, which names its own.
 *
 * The key is a core setting the palette class names at runtime, one the typed registry does not list.
 *
 * @returns {foundry.helpers.ClientSettings.KeyFor<"core"> | null}
 */
function paletteSettingKey() {
  const layer = liveCanvas()?.walls;
  if (!layer) return null;
  /** @type {unknown} */
  const palette = Reflect.get(layer.constructor, "paletteClass");
  if (palette === null || (typeof palette !== "object" && typeof palette !== "function")) return null;
  /** @type {unknown} */
  const settingKey = Reflect.get(palette, "SETTING_KEY");
  return typeof settingKey === "string" && settingKey
    ? /** @type {foundry.helpers.ClientSettings.KeyFor<"core">} */ (settingKey)
    : null;
}

/**
 * The canvas as a world has it early: absent, or without a walls layer or a scene until one draws.
 * @returns {{ walls: typeof canvas.walls | null | undefined, scene: typeof canvas.scene | null | undefined } | undefined}
 */
const liveCanvas = () => (typeof canvas === "undefined" ? undefined : canvas);

/**
 * The interface as a world has it early: the scene controls and the palette are null until built.
 * @returns {{ controls: typeof ui.controls | null | undefined, placeablesPalette?: typeof ui.placeablesPalette | null | undefined }}
 */
const liveUi = () => ui;

/**
 * The seat's user, null before the world is ready.
 * @returns {typeof game.user | null}
 */
const seatUser = () => (typeof game === "undefined" ? null : game.user);

/**
 * Make `data` the shape core's wall tool draws, and hand the Judge that tool.
 *
 * Foundry's wall types are **presets**: pressing one stores the data new walls
 * are created with, and the Judge then drags the wall out. Each layer this
 * module draws is one of those presets and persists until another is pressed.
 *
 * **There is only ONE preset slot**, client-scoped: arming a street disarms a
 * tripwire. See docs/battlemap/DECISIONS.md, "The trap line and the road share
 * core's ONE preset slot". Where no palette answers, the drawing tool is still
 * handed over and the result says the arming did not happen.
 *
 * @param {Record<string, unknown>} data
 * @returns {Promise<boolean>} whether the preset was actually armed
 */
export async function armWallPreset(data) {
  const settingKey = paletteSettingKey();
  const armed = Boolean(settingKey);
  if (settingKey) {
    await game.settings.set("core", settingKey, data);
    void liveUi().controls?.render({ parts: ["tools"] });
    /** @type {Partial<foundry.applications.sheets.palette.PlaceablePaletteMixin.RenderOptions>} */
    const paletteOptions = { preset: data, preservePlacement: true };
    void liveUi().placeablesPalette?.render(paletteOptions);
  }
  void liveUi().controls?.activate({ control: "walls", tool: "wall" });
  return armed;
}

/**
 * Where a layer's row belongs on a wall's configuration sheet.
 *
 * A WallConfig's application root IS its `<form>`, so the row goes inside the
 * scrollable body, not on the root. See docs/battlemap/DECISIONS.md, "A layer's
 * row goes inside the wall sheet's scrolling body".
 *
 * @param {Element} root
 * @returns {Element} the container to append to; never null.
 */
export function wallSheetFields(root) {
  return root.querySelector(".window-content .standard-form")
    ?? root.querySelector(".window-content")
    ?? root;
}

/**
 * One `<option>` as escaped markup.
 * @param {string} value
 * @param {string} label
 * @param {boolean} selected
 * @returns {string}
 */
const optionTag = (value, label, selected) =>
  `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`;

/**
 * One control of a layer row, as markup. Dependent controls start disabled off a layer.
 * @param {LayerField} field
 * @param {WallLayer | null} layer
 * @param {boolean} dependent
 * @returns {string}
 */
function layerFieldMarkup(field, layer, dependent) {
  const off = dependent && !layer ? " disabled" : "";
  const value = layer?.[field.key];
  if (field.type === "checkbox") {
    return `<label class="checkbox">
        <input type="checkbox" class="${field.cls}"${value ? " checked" : ""}${off}>
        ${esc(field.label)}
      </label>`;
  }
  if (field.type === "text") {
    return `<input type="text" class="${field.cls}" value="${esc(typeof value === "string" ? value : null)}"${off}
             aria-label="${esc(field.label)}" placeholder="${esc(field.label)}">`;
  }
  if (field.type === "number") {
    return `<input type="number" min="0" step="any" class="${field.cls}" value="${typeof value === "number" ? value : ""}"${off}
             aria-label="${esc(field.label)}" placeholder="${esc(field.label)}">`;
  }
  const blank = field.blank == null ? "" : optionTag("", field.blank, !value);
  const options = (field.options ?? []).map(([v, label]) => optionTag(v, label, value === v)).join("");
  return `<select class="${field.cls}" aria-label="${esc(field.label)}"${off}>
        ${blank}
        ${options}
      </select>`;
}

/**
 * A layer's row on a wall's configuration sheet: the sheet-injection pattern
 * hung on the generic render hook (`Hooks.on("renderApplicationV2", ...)`),
 * since a wall's sheet is only recognisable by what it is editing.
 *
 * Built only for a GM, and only on a wall on a SCENE: an id tells it from the
 * palette's unsaved preview document, where a flag write throws and the picker
 * springs back on the next re-render. The row is not appended twice, since the
 * sheet re-renders on every field the Judge touches. Fields write at once on
 * change, because the sheet's own submit handler knows nothing about a flag the
 * module added.
 *
 * The first field is a select whose blank value means "not this layer": picking
 * it takes the layer off, and until something else is picked the other fields
 * are disabled, at once, not on the re-render, since the write would drop them.
 * Every control is assembled as escaped markup, so a name holding a quote
 * character cannot close an attribute early.
 *
 * @param {{ document?: unknown, render: (force: boolean) => unknown } | null | undefined} app the application being rendered
 * @param {Element | ArrayLike<Element> | null | undefined} element its render root
 * @param {object} o
 * @param {string} o.flag the layer's key
 * @param {string} o.rowClass the row's marker class, also the duplicate guard
 * @param {(wall: WallDoc) => WallLayer | null} o.resolve the wall's layer, resolved
 * @param {(layer: WallLayer | null) => LayerSpec} o.spec the row's words and controls,
 *   asked only when a row is built. `blockingHint` replaces `hint` for a layer on a
 *   wall that still restricts movement. A field's `key` names the layer's field it
 *   shows and writes; `blank` is a select's blank option's label.
 * @returns {void}
 */
export function installWallLayerRow(app, element, { flag, rowClass, resolve, spec }) {
  if (!seatUser()?.isGM) return;
  const wall = app?.document;
  if (!isSceneWall(wall)) return;
  const root = elementOf(element);
  if (!root) return;
  if (root.querySelector(`.${rowClass}`)) return;

  const layer = resolve(wall);
  const { label, hint, blockingHint, fields } = spec(layer);
  const row = document.createElement("div");
  row.className = `form-group acks-extras-wall-row ${rowClass}`;
  row.innerHTML = `<label>${esc(label)}</label>
    <div class="form-fields">
      ${fields.map((field, i) => layerFieldMarkup(field, layer, i > 0)).join("\n      ")}
    </div>
    <p class="hint">${esc(layer && blocksMovement(wall) ? blockingHint : hint)}</p>`;

  const [lead, ...dependents] = fields;
  if (!lead) return;
  /**
   * @param {LayerField} field
   * @returns {HTMLInputElement | HTMLSelectElement | null}
   */
  const control = (field) => {
    const el = row.querySelector(`.${field.cls}`);
    return isFormControl(el) ? el : null;
  };
  /**
   * @param {LayerField} field
   * @returns {string | number | boolean | null}
   */
  const readField = (field) => {
    const el = control(field);
    if (field.type === "checkbox") return el && "checked" in el ? el.checked : false;
    const value = el?.value ?? "";
    if (field.type === "number") return value === "" ? null : Number(value);
    return field.type === "select" ? value || null : value;
  };
  const patch = async () => {
    if (control(lead)?.value) {
      await setWallLayer(wall, flag, Object.fromEntries(fields.map((f) => [f.key, readField(f)])));
    } else {
      await clearWallLayer(wall, flag);
    }
    app?.render(false);
  };
  for (const field of fields) {
    control(field)?.addEventListener("change", () => {
      patch().catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | ${flag} row failed`, error);
      });
    });
  }
  const leadSelect = control(lead);
  leadSelect?.addEventListener("change", () => {
    for (const field of dependents) {
      const el = control(field);
      if (el) el.disabled = !leadSelect.value;
    }
  });

  wallSheetFields(root).append(row);
}

/**
 * Is this a Wall document on a scene (it has an id), as opposed to the palette's unsaved preview?
 * @param {unknown} doc
 * @returns {doc is WallDoc}
 */
function isSceneWall(doc) {
  return isRecord(doc) && doc["documentName"] === "Wall" && Boolean(doc["id"]);
}

/**
 * Is this element one of a layer row's controls?
 * @param {Element | null} el
 * @returns {el is HTMLInputElement | HTMLSelectElement}
 */
function isFormControl(el) {
  return el !== null && "value" in el;
}

/**
 * The data core's wall tool is currently set to draw, or null, so a tool can
 * modify the armed preset rather than replace it.
 *
 * @returns {Record<string, unknown> | null}
 */
export function currentWallPreset() {
  const settingKey = paletteSettingKey();
  if (!settingKey) return null;
  try {
    /** @type {unknown} */
    const preset = game.settings.get("core", settingKey);
    return isRecord(preset) ? preset : null;
  } catch {
    return null;
  }
}

/**
 * Does this region already outline these points?
 *
 * Compared as an unordered set of vertices within the chaining's tolerance, so
 * a loop rebuilt from the same walls matches from any corner and direction.
 *
 * @param {{ shapes?: RegionDocument.Stored["shapes"] | undefined }} region
 * @param {number[]} points flat [x,y,x,y,…]
 * @param {number} [tolerance] pixels within which two vertices are the same
 * @returns {boolean}
 */
function samePolygon(region, points, tolerance = SAME_VERTEX_PIXELS) {
  const shape = (region.shapes ?? []).find((s) => s.type === "polygon" && !s.hole);
  const have = shape?.type === "polygon" ? shape.points : [];
  if (have.length !== points.length) return false;
  /**
   * @param {ArrayLike<number>} flat
   * @returns {[number, number][]}
   */
  const pairs = (flat) => Array.from({ length: flat.length / COORDS_PER_POINT }, (_, i) => [
    flat[i * COORDS_PER_POINT] ?? Number.NaN,
    flat[i * COORDS_PER_POINT + 1] ?? Number.NaN,
  ]);
  const mine = pairs(points);
  return pairs(have).every(([hx, hy]) => mine.some(([mx, my]) => Math.hypot(hx - mx, hy - my) <= tolerance));
}

/**
 * Build a Region from the outline a set of walls draws.
 *
 * Works from ANY walls, flagged or not: the walls are the shape of an area. The
 * region restricts nothing.
 *
 * **Idempotent.** Running the tool twice on one loop adopts the region it made
 * the first time rather than stacking a second.
 *
 * @param {WallDoc[] | null | undefined} walls
 * @param {object} [o]
 * @param {string} [o.name] the region's own name
 * @param {string} [o.color] the region's own colour
 * @param {foundry.CONST.REGION_VISIBILITY | null} [o.visibility] a `REGION_VISIBILITY` value; core's default
 *   shows the shape to anyone who opens the Regions control.
 * @param {NonNullable<RegionDocument.CreateData["behaviors"]>} [o.behaviors] behavior data to create it with
 * @param {string | null} [o.behaviorType] the type whose presence identifies a region
 *   this tool already made, for the idempotency search
 * @returns {Promise<{region: RegionDocument.Stored, created: boolean, reason: string}|
 *   {region: null, created: false, reason: string}>} `reason` names the gap
 *   rather than notifying, so each caller words its own refusal.
 */
export async function regionFromWalls(walls, { name = "", color = "", visibility = null, behaviors = [], behaviorType = null } = {}) {
  const scene = liveCanvas()?.scene;
  if (!scene) return { region: null, created: false, reason: "noScene" };
  if ((walls ?? []).length < MIN_LOOP_WALLS) return { region: null, created: false, reason: "selectLoop" };
  const { points, closed } = chainWalls(walls);
  if (!closed || points.length < MIN_LOOP_COORDS) return { region: null, created: false, reason: "notClosed" };

  const existing = behaviorType
    ? scene.regions.find((r) => r.behaviors.some((b) => b.type === behaviorType) && samePolygon(r, points))
    : null;
  if (existing) return { region: existing, created: false, reason: "reused" };

  /** @type {RegionDocument.CreateData} */
  const data = {
    name,
    shapes: [{ type: "polygon", points, hole: false }],
    behaviors,
  };
  if (color) data.color = color;
  if (visibility != null) data.visibility = visibility;
  const [region] = await scene.createEmbeddedDocuments("Region", [data]);
  return region
    ? { region, created: true, reason: "made" }
    : { region: null, created: false, reason: "refused" };
}
