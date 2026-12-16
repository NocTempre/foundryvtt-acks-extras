// @ts-check
/* global canvas, document, Hooks, PIXI, CONST, getComputedStyle */
/**
 * A seat's click on a door of the scene in view: `pickDoor` arms the shared
 * pointer catcher (`pointer-catcher.mjs`) over the board, so a press never
 * reaches core's door control and no door toggles. A left press on one of the
 * offered doors answers it, Enter answers "no door" and a right press or Escape
 * cancels. A banner on the page says what to press (its words are the caller's).
 *
 * Which doors are offered, which one a press hit and whether it is within reach
 * are plain data in and out (`offeredDoors`, `doorAt`, `judgeDoor`); only
 * `pickDoor` touches the canvas and the page.
 *
 * Reach is measured as the GM's client measures it for a seal: from the centre
 * of the caster's token to the nearest point of the wall, by the scene grid. A
 * door beyond it is refused to a Player where the press lands and allowed to a
 * Judge with a warning, and a caster with no token on the scene cannot reach
 * any door, so both seats are refused.
 */
import { MODULE_ID } from "./constants.mjs";
import { buildPointerCatcher } from "./pointer-catcher.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { nearestPointOnSegment } from "./wall-geometry.mjs";
import { centreOfToken, pointGapFeet } from "./distance-units.mjs";
import { notifyGuidance } from "./notify.mjs";

/** @typedef {{x: number, y: number}} Point */

/** @typedef {{wallId: string, secret: boolean, c: [number, number, number, number], centre: Point}} OfferedDoor a door a seat may press */

/** @typedef {ReturnType<typeof judgeDoor>} Verdict */

/** @typedef {{wallId: string, sceneId: string | null, over?: true} | {skipped: true} | null} DoorPick the door; `skipped` for Enter; null for a cancel */

/** @typedef {{banner?: string, tip?: string, far?: string, refused?: (reason: string) => string}} PickText */

/** Half the side of a door control's hit square, in scene units at a UI scale of one (core draws the square 44 wide around the door's midpoint). */
export const DOOR_HALF = 22;

/** The outline colour of a door out of reach, and its opacity. */
const OUT_OF_REACH_COLOUR = 0x77_77_77;
const OUT_OF_REACH_ALPHA = 0.5;

/** The outline colour of a door in reach where the page publishes none. */
const SPOT_FALLBACK = 0xFF_55_00;

/**
 * Core's door-type numbers, read at the call so a host without them (a test) gets core's own.
 * @returns {{DOOR: number, SECRET: number}}
 */
function doorTypes() {
  /** @type {{DOOR?: number, SECRET?: number} | undefined} */
  const core = typeof CONST === "undefined" ? undefined : CONST.WALL_DOOR_TYPES;
  return { DOOR: core?.DOOR ?? 1, SECRET: core?.SECRET ?? 2 };
}

/**
 * Whether a figure was passed as a range: a blank, a non-number and a negative are none, and a none is not measured.
 * @param {number | string | null | undefined} rangeFeet
 * @returns {boolean}
 */
export const rangeStated = (rangeFeet) => rangeFeet !== null && rangeFeet !== undefined && rangeFeet !== "" && Number.isFinite(Number(rangeFeet)) && Number(rangeFeet) >= 0;

/**
 * One field of a record, or undefined where the value is none.
 * @param {unknown} value
 * @param {string} key
 * @returns {unknown}
 */
const fieldOf = (value, key) => (isRecord(value) ? value[key] : undefined);

/**
 * A wall's four coordinates, or null where they are not four numbers.
 * @param {unknown} c
 * @returns {[number, number, number, number] | null}
 */
function segmentOf(c) {
  if (!Array.isArray(c)) return null;
  const [x0, y0, x1, y1] = c.map(Number);
  if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined) return null;
  return [x0, y0, x1, y1].every((v) => Number.isFinite(v)) ? [x0, y0, x1, y1] : null;
}

/**
 * The door one of core's door controls offers this seat, or null where it offers none.
 * @param {unknown} control
 * @param {{DOOR: number, SECRET: number}} kinds
 * @param {boolean} isGM
 * @returns {OfferedDoor | null}
 */
function offerOf(control, kinds, isGM) {
  const wall = fieldOf(control, "wall");
  const wallId = fieldOf(wall, "id");
  if (fieldOf(control, "visible") !== true || typeof wallId !== "string" || wallId === "") return null;
  const wallDoc = fieldOf(wall, "document");
  const door = Number(fieldOf(wallDoc, "door"));
  if (door !== kinds.DOOR && door !== kinds.SECRET) return null;
  if (door === kinds.SECRET && !isGM) return null;
  const c = segmentOf(fieldOf(wallDoc, "c"));
  if (!c) return null;
  const [x0, y0, x1, y1] = c;
  return { wallId, secret: door === kinds.SECRET, c, centre: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } };
}

/**
 * The doors a seat is offered, from core's door controls: a control the seat
 * sees (`visible`, which core sets from the seat's vision), on a wall that holds
 * a door. A secret door is offered to a Judge only, whatever the control says,
 * since core's own visibility test lets it through where the scene has no token
 * vision.
 *
 * @param {Iterable<unknown> | null | undefined} controls  core's `DoorControl`s: `{visible, wall: {id, document: {door, c}}}`
 * @param {{isGM?: boolean}} [seat]
 * @returns {OfferedDoor[]}
 */
export function offeredDoors(controls, { isGM = false } = {}) {
  const kinds = doorTypes();
  /** @type {OfferedDoor[]} */
  const out = [];
  for (const control of controls ?? []) {
    const offered = offerOf(control, kinds, isGM);
    if (offered) out.push(offered);
  }
  return out;
}

/**
 * The offered door a point falls on, the nearest where hit squares overlap.
 *
 * @template {{centre: Point}} D
 * @param {ReadonlyArray<D> | null | undefined} doors  `offeredDoors`' answer
 * @param {{x?: number, y?: number} | null | undefined} point  in scene coordinates
 * @param {number} half  half the side of a door's hit square, in scene units
 * @returns {D | null}
 */
export function doorAt(doors, point, half) {
  const px = point?.x;
  const py = point?.y;
  if (typeof px !== "number" || typeof py !== "number" || !Number.isFinite(px) || !Number.isFinite(py)) return null;
  /** @type {D | null} */
  let best = null;
  let bestD = Infinity;
  for (const door of doors ?? []) {
    const dx = Math.abs(px - door.centre.x);
    const dy = Math.abs(py - door.centre.y);
    if (dx > half || dy > half) continue;
    const d = Math.hypot(dx, dy);
    if (d < bestD) {
      best = door;
      bestD = d;
    }
  }
  return best;
}

/**
 * Whether a press on a door is carried out. `noToken`: the caster stands on no
 * token of the scene, which refuses both seats. `outOfRange`: past a stated
 * range, which refuses a Player and passes a Judge with `warn` set and `over`
 * true (the Judge's request then states no range). A gap that cannot be measured
 * reads as past it. A range not stated measures nothing.
 *
 * @param {{c: readonly [number, number, number, number]}} door
 * @param {object} o
 * @param {boolean} [o.isGM]
 * @param {number|string|null} [o.rangeFeet]
 * @param {Point|null} [o.from]  the centre of the caster's token on the scene
 * @param {(a: Point, b: Point) => number|null} [o.measure]  feet between two scene points
 * @returns {{ok: true, warn?: "outOfRange", over?: true}|{ok: false, reason: "noToken"|"outOfRange"}}
 */
export function judgeDoor(door, { isGM = false, rangeFeet = null, from = null, measure } = {}) {
  if (!from) return { ok: false, reason: "noToken" };
  if (!rangeStated(rangeFeet)) return { ok: true };
  const near = nearestPointOnSegment(from.x, from.y, door.c);
  const gap = measure?.(from, { x: near.x, y: near.y });
  if (typeof gap === "number" && Number.isFinite(gap) && gap <= Number(rangeFeet)) return { ok: true };
  return isGM ? { ok: true, warn: "outOfRange", over: true } : { ok: false, reason: "outOfRange" };
}

/**
 * The scene a token stands on, none for a token document made outside one.
 * @param {TokenDocument.Stored} token
 * @returns {{id: string | null} | null}
 */
function sceneOf(token) {
  return token.parent;
}

/**
 * The token a pick measures from: the caster's token on the scene, by document or id, else the one of the caster's actor there.
 * @param {Scene.Implementation} scene
 * @param {TokenDocument.Stored | string | null} casterToken
 * @param {{uuid?: string | null} | null} caster
 * @returns {TokenDocument.Stored | null}
 */
function casterTokenOn(scene, casterToken, caster) {
  const wanted = typeof casterToken === "string" ? scene.tokens.get(casterToken) : casterToken;
  if (wanted && sceneOf(wanted)?.id === scene.id) return wanted;
  for (const token of scene.tokens) {
    if (caster?.uuid && token.actor?.uuid === caster.uuid) return token;
  }
  return null;
}

/**
 * A page colour (`#rrggbb`) as the number PIXI takes; the fallback where the page gives none.
 * @param {string} name
 * @param {number} fallback
 * @returns {number}
 */
function cssColour(name, fallback) {
  const raw = typeof getComputedStyle === "function" ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() : "";
  return /^#[0-9a-f]{6}$/iu.test(raw) ? Number.parseInt(raw.slice(1), 16) : fallback;
}

/**
 * The board canvas, or undefined before the page has one, which the platform's types do not allow for.
 * @returns {typeof canvas | undefined}
 */
function board() {
  return typeof canvas === "undefined" ? undefined : canvas;
}

/**
 * Core's door controls, none where the canvas has not drawn them yet.
 * @param {typeof canvas} view
 * @returns {Iterable<unknown> | undefined}
 */
function doorControlsOf(view) {
  return controlsLayer(view)?.doors?.children;
}

/**
 * The canvas's controls layer, which is missing until the canvas has drawn it.
 * @param {typeof canvas} view
 * @returns {{doors?: {children?: Iterable<unknown>} | null} | null | undefined}
 */
function controlsLayer(view) {
  return view.controls;
}

/**
 * An element, whichever window's document built it.
 * @param {EventTarget | null | undefined} target
 * @returns {target is HTMLElement}
 */
const isElement = (target) => typeof target === "object" && target !== null && "nodeType" in target && target.nodeType === 1;

/**
 * The pick in progress, ended when another opens.
 * @type {((answer: DoorPick) => void) | null}
 */
let active = null;

/**
 * Outline every offered door: in reach bold and in the page's spot colour, out of reach dimmed.
 * @param {PIXI.Container} container
 * @param {OfferedDoor[]} doors
 * @param {(door: OfferedDoor) => Verdict} verdictOf
 * @param {number} scale  the UI scale
 * @param {number} half  half the side of a door's hit square
 */
function outlineDoors(container, doors, verdictOf, scale, half) {
  const outlines = container.addChild(new PIXI.Graphics());
  const gold = cssColour("--acks-spot", SPOT_FALLBACK);
  for (const door of doors) {
    const reach = verdictOf(door);
    const near = reach.ok && !reach.warn;
    outlines.lineStyle(near ? 2 * scale : scale, near ? gold : OUT_OF_REACH_COLOUR, near ? 1 : OUT_OF_REACH_ALPHA);
    outlines.drawRect(door.centre.x - half, door.centre.y - half, 2 * half, 2 * half);
  }
}

/**
 * Arm the pointer catcher: a right press cancels, a left press on an offered door answers it or is refused in the banner.
 * @param {object} o
 * @param {PIXI.Container} o.container
 * @param {PIXI.Container} o.stage
 * @param {Scene.Implementation} o.scene
 * @param {OfferedDoor[]} o.doors
 * @param {number} o.half
 * @param {(door: OfferedDoor) => Verdict} o.verdictOf
 * @param {PickText} o.text
 * @param {{set: (words: string, refusal?: boolean) => void}} o.banner
 * @param {(answer: DoorPick) => void} o.finish
 */
function armCatcher({ container, stage, scene, doors, half, verdictOf, text, banner, finish }) {
  /** @type {PIXI.Sprite | null} */
  let catcher = null;
  catcher = buildPointerCatcher(container, {
    down: (ev) => {
      ev.stopPropagation();
      if (ev.button === 2) {
        finish(null);
        return;
      }
      if (ev.button !== 0) return;
      const door = doorAt(doors, ev.getLocalPosition(stage), half);
      if (!door) return;
      const verdict = verdictOf(door);
      if (!verdict.ok) {
        const words = text.refused?.(verdict.reason) ?? verdict.reason;
        banner.set(words, true);
        notifyGuidance("warn", words);
        return;
      }
      if (verdict.warn) notifyGuidance("warn", text.far ?? verdict.warn);
      finish({ wallId: door.wallId, sceneId: scene.id, ...(verdict.over ? { over: true } : {}) });
    },
    move: (ev) => {
      if (catcher) catcher.cursor = doorAt(doors, ev.getLocalPosition(stage), half) ? "pointer" : "default";
    },
    up: (ev) => {
      ev.stopPropagation();
    },
  });
}

/**
 * The key listener of a pick: Enter answers "no door", Escape cancels, and a key typed into a field is left to it.
 * @param {(answer: DoorPick) => void} finish
 * @returns {(ev: KeyboardEvent) => void}
 */
function keyListener(finish) {
  return (ev) => {
    if (ev.key !== "Enter" && ev.key !== "Escape") return;
    if (isElement(ev.target) && ev.target.matches("input, textarea, select, [contenteditable]")) return;
    ev.preventDefault();
    ev.stopPropagation();
    finish(ev.key === "Enter" ? { skipped: true } : null);
  };
}

/**
 * Pick a door on the scene in view.
 *
 * Doors in reach are outlined and a door out of reach is dimmed. A refusal says
 * itself in the banner and in a notice and leaves the pick open. Nothing is
 * written. The catcher, the key listener and the banner are gone by the time
 * the answer arrives, and a scene torn down under the pick cancels it.
 *
 * @param {object} o
 * @param {{uuid?: string | null} | null} [o.caster]  the casting actor, whose token measures reach where `casterToken` is not on the scene
 * @param {TokenDocument.Stored|string|null} [o.casterToken]  the caster's token, or its id on the scene
 * @param {number|string|null} [o.rangeFeet]  the farthest a door may be from the caster's token, in feet; none states no limit
 * @param {boolean} [o.isGM]  the seat is a Judge's
 * @param {PickText} [o.text]
 *   the page's words: the banner, its tooltip, a Judge's warning for a door past reach, and a refusal's text by reason
 * @returns {Promise<DoorPick>} the door; `skipped` for Enter; null for a cancel. `over` marks a Judge's press past the range
 */
export async function pickDoor({ caster = null, casterToken = null, rangeFeet = null, isGM = false, text = {} } = {}) {
  const view = board();
  const scene = view?.scene;
  const stage = view?.stage;
  if (!scene || !stage || !view.app) return { skipped: true };
  active?.(null);
  const token = casterTokenOn(scene, casterToken, caster);
  const from = token ? centreOfToken(token) : null;
  const scale = Number(view.dimensions?.uiScale) || 1;
  const half = DOOR_HALF * scale;
  const doors = offeredDoors(doorControlsOf(view), { isGM });
  /**
   * @param {Point} a
   * @param {Point} b
   * @returns {number | null}
   */
  const measure = (a, b) => pointGapFeet(scene, a, b);
  /**
   * @param {OfferedDoor} door
   * @returns {Verdict}
   */
  const verdictOf = (door) => judgeDoor(door, { isGM, rangeFeet, from, measure });

  const container = stage.addChild(new PIXI.Container());
  const banner = openBanner(text);
  /** @type {number | null} */
  let hook = null;
  /** @type {((ev: KeyboardEvent) => void) | null} */
  let onKey = null;

  return new Promise((resolve) => {
    let finished = false;
    /** @param {DoorPick} answer */
    const finish = (answer) => {
      if (finished) return;
      finished = true;
      if (active === finish) active = null;
      if (onKey) document.removeEventListener("keydown", onKey, true);
      if (hook !== null) Hooks.off("canvasTearDown", hook);
      banner.remove();
      board()?.stage?.removeChild(container);
      container.destroy({ children: true });
      resolve(answer);
    };
    active = finish;
    try {
      armCatcher({ container, stage, scene, doors, half, verdictOf, text, banner, finish });
      outlineDoors(container, doors, verdictOf, scale, half);
      onKey = keyListener(finish);
      document.addEventListener("keydown", onKey, true);
      hook = Hooks.on("canvasTearDown", () => {
        finish(null);
      });
    } catch (error) {
      console.error(`${MODULE_ID} | the door pick could not start`, error);
      finish({ skipped: true });
    }
  });
}

/**
 * The banner on the page: a status line that says what to press. `set` swaps
 * its words and marks a refusal; `remove` takes it away.
 * @param {PickText} text
 * @returns {{set: (words: string, refusal?: boolean) => void, remove: () => void}}
 */
function openBanner(text) {
  const el = document.createElement("div");
  el.className = "acks-extras-pick-banner";
  el.setAttribute("role", "status");
  const tag = document.createElement("span");
  tag.className = "acks-tag";
  tag.textContent = text.banner ?? "";
  if (text.tip) tag.dataset["tooltipText"] = text.tip;
  el.appendChild(tag);
  document.body.appendChild(el);
  return {
    set(words, refusal = false) {
      tag.textContent = words;
      tag.classList.toggle("acks-tag--danger", refusal);
    },
    remove() {
      el.remove();
    },
  };
}
