/* global canvas, console */
/**
 * The calibration session: what has been sampled on the viewed scene, which
 * capture mode is armed, and the fit those produce.
 *
 * The state lives HERE rather than on the assistant window because the scene
 * controls arm the modes and the window only shows the numbers — two surfaces
 * over one calibration. It also means closing the panel mid-calibration keeps
 * the samples: the work belongs to the canvas, not to a window.
 */

import { CaptureOverlay, runFit } from "./capture.mjs";
import { canvasPerImage, fitHexLattice } from "./calibrate-logic.mjs";
import { MODULE_ID, LANG_PREFIX, CONTROL_GROUP, TOOL_OFF, GRID_FAMILIES, HEX_TYPES } from "./constants.mjs";
import { backgroundTexture } from "./scene-image.mjs";
import { familyOfScene, hexProbe, sceneSetup } from "./scene-setup.mjs";
import { unitKey } from "../lib/distance-units.mjs";
import { makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc(LANG_PREFIX);

const emptySamples = () => ({ squares: [], corners: [], scale: null });

/**
 * "3 boxes · 2 corners · scale bar", omitting what is not there. A retained
 * bake adds "the baked fit" when `bakedFit` is passed, so a clear that removed
 * nothing but the bake still has a word to name it. Empty with nothing to say.
 */
export function sampleSummary(samples, bakedFit = null) {
  const parts = [];
  const count = (n, one, many) => (n === 1 ? loc(one) : loc(many, { n }));
  if (samples?.squares?.length) parts.push(count(samples.squares.length, "samples.countBox", "samples.countBoxes"));
  if (samples?.corners?.length) parts.push(count(samples.corners.length, "samples.countCorner", "samples.countCorners"));
  if (samples?.scale) parts.push(loc("samples.countScale"));
  if (bakedFit) parts.push(loc("samples.countBaked"));
  return parts.join(" · ");
}

/**
 * The GM's entered values; null means "derive it". `mapCellFeet` is the only
 * home of the map-square value — the field and its chips both write here.
 */
const emptyOpts = () => ({ mapCellFeet: null, scaleValue: null, outputFeet: null, gridSizePx: null, customFeet: null });

/** Every capture mode, in the order the toolbar offers them. */
export const CAPTURE_MODES = ["square", "corners", "scale", "eraser"];

class CalibrationSession {
  constructor() {
    this.samples = emptySamples();
    this.mode = null;
    this.independentXY = false;
    this.allowSkew = false;
    /**
     * What the apply will WRITE — the choice everything else in the panel
     * follows: which fields are shown, what a drawn box measures, and which
     * apply runs. Defaulted from the scene the session opens on.
     */
    this.gridFamily = "square";
    /** Hex offset parity: the even variant of the chosen hex family. */
    this.hexEven = false;
    /** The unit key the apply writes to `grid.units`; null keeps the scene's. */
    this.units = null;
    /** The travel mode a formation adopts here; null leaves formations alone. */
    this.mapSystem = null;
    /** The fit retained from a bake, standing in until fresh samples arrive. */
    this.bakedFit = null;
    /**
     * What the toolbar's "Clear all samples" last removed, `{ samples, bakedFit }`,
     * or null. It holds the very objects, so a restored sample keeps its place
     * in the overlay's creation order (`CaptureOverlay.made` is keyed on the
     * object) and Ctrl+Z still takes the newest first. It lives until the next
     * thing that makes it stale: a new sample, another scene, a wipe or an apply.
     */
    this.cleared = null;
    this.opts = emptyOpts();
    this.overlay = new CaptureOverlay(this);
    this.sceneId = null;
    this.listeners = new Set();
  }

  /** The fit last computed and the samples and choices it answered; see `fit`. */
  #fitCache = null;

  /** The two hex probes last asked of the scene and the choice they answered; see `hexProbe`. */
  #probeCache = null;

  /** Open `batch` calls; notifications are held while it is above zero. */
  #holds = 0;

  /** Whether a `notify` was held back by an open batch. */
  #pendingNotify = false;

  /**
   * How the SQUARE family's fit reads its samples. "Allow skew" and
   * "Independent X / Y" are that family's controls and steer only its fit: on
   * any other family they are hidden, so a value ticked earlier is ignored. A
   * hex family has no pooled axis (its box is wider than tall or the reverse)
   * and the scale-only family reads one cell size.
   */
  get fitMode() {
    if (this.gridFamily !== "square") return HEX_TYPES[this.gridFamily] ? "rect" : "square";
    if (this.allowSkew) return "affine";
    return this.independentXY ? "rect" : "square";
  }

  /** Whether the chosen family writes hexes. */
  get isHexFamily() {
    return Boolean(HEX_TYPES[this.gridFamily]);
  }

  /**
   * One hex's probe for the chosen family — `{refW, refH, refSize, basis,
   * vertices}` from `hexProbe` — or null on a family that writes no hexes. Asked
   * of a scene clone once per family, parity and scene, so the fit and the
   * surfaces that read the lattice (the overlay's preview) share one answer.
   */
  get hexProbe() {
    return this.#probes()?.own ?? null;
  }

  /** Both hex families' probes (the chosen one and the other, same parity), cached. */
  #probes() {
    if (!this.isHexFamily) return null;
    const scene = canvas?.scene ?? null;
    const key = `${scene?.id ?? ""}|${this.gridFamily}|${this.hexEven}`;
    if (this.#probeCache?.key !== key) {
      const other = Object.keys(HEX_TYPES).find((f) => f !== this.gridFamily);
      this.#probeCache = {
        key,
        own: hexProbe(scene, this.gridFamily, this.hexEven),
        other: hexProbe(scene, other, this.hexEven),
      };
    }
    return this.#probeCache;
  }

  /** Drop the cached fit and probes: the next read recomputes them. */
  #invalidate() {
    this.#fitCache = null;
    this.#probeCache = null;
  }

  /**
   * Live samples win; a fresh bake stands in until they arrive. A hex family's
   * fit is the lattice fit over its boxes (corners are not read on it); the
   * square and scale-only families fit as a grid. Cached, since the panel and
   * the overlay read it many times per render and a hex fit asks the scene for
   * two probes: it is recomputed only when the samples, the family or parity,
   * the scene or its image scale differ from the ones it answered, or after an
   * explicit invalidation (a sample change, a bake, a wipe, the canvas
   * becoming ready).
   */
  get fit() {
    const s = this.samples;
    const hex = this.isHexFamily;
    // A bake leaves a square fit, which a hex family cannot read.
    if (!(s.squares.length || s.corners.length)) return hex ? null : this.bakedFit;
    const scene = canvas?.scene ?? null;
    // Canvas px per image px; the hex fit judges a box's shape as drawn.
    const scale = hex ? canvasPerImage({ texture: scene ? backgroundTexture(scene) : null, dimensions: scene?.dimensions }) : null;
    const key = JSON.stringify([scene?.id ?? null, this.gridFamily, this.hexEven, this.fitMode, s.squares, s.corners, scale]);
    if (this.#fitCache?.key !== key) {
      let fit;
      if (hex) {
        const probes = this.#probes();
        fit = fitHexLattice({ boxes: s.squares, probe: probes.own, otherProbe: probes.other, scale });
      } else {
        fit = runFit(s, this.fitMode);
      }
      this.#fitCache = { key, fit };
    }
    return this.#fitCache.fit;
  }

  get hasSamples() {
    return Boolean(this.samples.squares.length || this.samples.corners.length || this.samples.scale);
  }

  /* -------------------------------------------- */
  /*  Capture                                     */
  /* -------------------------------------------- */

  /**
   * Arm a mode. A SETTER, never a toggle: arming is driven from two places
   * at once — the toolbar's `onChange` re-fires on re-entry, and the panel's
   * buttons mirror it — and a toggle would turn either into a silent disarm.
   *
   * Pass null to disarm. Corners are refused on a hex family — a hex's
   * vertices are not points of a rectangular lattice, and the hex fit reads
   * boxes — with a notice naming the box tool and the toolbar back at rest.
   */
  arm(mode) {
    if (mode === "corners" && this.isHexFamily) {
      this.#refuseCorners();
      return this.mode;
    }
    this.mode = mode ?? null;
    this.overlay.arm(this.mode);
    this.notify();
    return this.mode;
  }

  disarm() {
    if (!this.mode) return;
    this.mode = null;
    this.overlay.arm(null);
    this.notify();
  }

  /**
   * Disarm from a surface that is NOT the toolbar — the Escape key, the
   * panel's stop button. The toolbar has to be told, or it keeps a mode
   * button lit over a disarmed canvas and core's per-control memory re-arms
   * that mode the next time the group is entered.
   *
   * Only ever selects a tool within our own group: passing `control` would
   * switch the GM into it from wherever they are.
   */
  requestDisarm() {
    this.disarm();
    const controls = globalThis.ui?.controls;
    if (controls?.control?.name === CONTROL_GROUP) controls.activate({ tool: TOOL_OFF });
  }

  /** Say why corners are not offered on a hex family, then put the toolbar at rest. */
  #refuseCorners() {
    notifyGuidance("warn", loc("warn.cornersHex", { tool: loc("mode.square") }));
    this.requestDisarm();
  }

  /** The overlay's callback after it mutates `samples`; what was cleared no longer describes the map. */
  onSamplesChanged() {
    this.cleared = null;
    this.#invalidate();
    this.notify();
  }

  /**
   * How many drawn cells a box spans along one axis ("x" across, "y" down).
   * Stored on the sample, so the fit and the row that states it cannot
   * disagree. The other axis keeps its count.
   */
  setBoxSpan(index, axis, cells) {
    const box = this.samples.squares[Number(index)];
    if (!box) return;
    box[axis === "x" ? "across" : "down"] = cells > 0 ? cells : 1;
    this.#invalidate();
    this.overlay.redraw(this.fit);
    this.notify();
  }

  /**
   * The Judge's word that a box surrounds one hex, which a hex fit then admits
   * whatever its proportions, or the word taken back. Stored on the sample as
   * `oneHex: true` and absent when off, so the fit and the row that states it
   * cannot disagree.
   */
  setBoxOneHex(index, on) {
    const box = this.samples.squares[Number(index)];
    if (!box || Boolean(box.oneHex) === Boolean(on)) return;
    if (on) box.oneHex = true;
    else delete box.oneHex;
    this.#invalidate();
    this.overlay.redraw(this.fit);
    this.notify();
  }

  /**
   * Set one of the setup choices and re-render every surface over them. A
   * switch to a hex family while corners is armed refuses corners as arming
   * them would.
   */
  setSetup({ gridFamily, hexEven, units, mapSystem } = {}) {
    if (gridFamily !== undefined && GRID_FAMILIES.includes(gridFamily)) this.gridFamily = gridFamily;
    if (hexEven !== undefined) this.hexEven = Boolean(hexEven);
    if (units !== undefined) this.units = units || null;
    if (mapSystem !== undefined) this.mapSystem = mapSystem || null;
    this.#invalidate();
    if (this.mode === "corners" && this.isHexFamily) this.#refuseCorners();
    this.notify();
  }

  deleteSample(kind, index) {
    if (kind === "scale") this.samples.scale = null;
    else this.samples[kind]?.splice(Number(index), 1);
    this.#invalidate();
    this.overlay.redraw(this.fit);
    this.notify();
  }

  /** Empty the samples and the retained bake and redraw the overlay bare; the caller notifies. */
  #empty() {
    this.samples = emptySamples();
    this.bakedFit = null;
    this.#invalidate();
    this.overlay.redraw(null);
  }

  /** Clear the samples and the retained bake for good: nothing is kept to restore. */
  wipe() {
    this.cleared = null;
    this.#empty();
    this.notify();
  }

  /**
   * The toolbar's "Clear all samples": clears as `wipe` does but keeps what it
   * removed for `restoreCleared`. With no samples and no retained bake it
   * changes nothing.
   * @returns {string|null} the summary of what was cleared, or null when there was nothing.
   */
  clearSamples() {
    if (!this.hasSamples && !this.bakedFit) return null;
    const { samples, bakedFit } = this;
    this.cleared = { samples, bakedFit };
    this.#empty();
    this.notify();
    return sampleSummary(samples, bakedFit);
  }

  /**
   * Put back what `clearSamples` removed: the same sample objects and the
   * retained bake, the overlay redrawn with their fit. A no-op with no record.
   * @returns {boolean} whether anything was restored.
   */
  restoreCleared() {
    const record = this.cleared;
    if (!record) return false;
    this.cleared = null;
    this.samples = record.samples;
    this.bakedFit = record.bakedFit;
    this.#invalidate();
    this.overlay.redraw(this.fit);
    this.notify();
    return true;
  }

  /**
   * Forget what `clearSamples` removed, because the scene no longer matches it
   * (an apply wrote it). Tells the subscribers only when there was a record.
   */
  dropCleared() {
    if (!this.cleared) return;
    this.cleared = null;
    this.notify();
  }

  /* -------------------------------------------- */
  /*  Lifecycle                                   */
  /* -------------------------------------------- */

  /** Everything cleared and the overlay torn down — a different scene. */
  reset() {
    this.samples = emptySamples();
    this.bakedFit = null;
    this.cleared = null;
    this.mode = null;
    this.opts = emptyOpts();
    this.#invalidate();
    this.overlay.destroy();
  }

  /**
   * Take the setup choices from the scene itself, so the panel opens showing
   * what this map already IS rather than a square-grid default over a hex
   * map. A scene with no declared system leaves the picker unset — silence is
   * "nobody has said", not "dungeon".
   */
  adoptScene(scene = canvas?.scene ?? null) {
    this.gridFamily = familyOfScene(scene);
    const hex = HEX_TYPES[this.gridFamily];
    this.hexEven = hex ? scene.grid.type === hex.even : false;
    this.units = unitKey(scene?.grid?.units);
    this.mapSystem = sceneSetup(scene).mapSystem;
    this.#invalidate();
  }

  /**
   * Samples are scene-bound, but `canvasReady` also fires on SAME-scene
   * redraws — repointing the background at a baked image is one — and
   * resetting there would throw away the fit the bake just retained.
   */
  onCanvasReady() {
    const id = canvas?.scene?.id ?? null;
    if (id !== this.sceneId) {
      this.sceneId = id;
      this.reset();
      this.adoptScene();
    }
    // A same-scene redraw can change the image (a bake repoints it), and the
    // hex fit reads the image's scale.
    this.#invalidate();
    this.notify();
  }

  /**
   * An update of the session's own scene. Core redraws the canvas only for
   * dimension, shift and grid changes, so a write that touches nothing but a
   * module flag (auto-size, the declared travel system) never reaches
   * `onCanvasReady`; the plan the panel shows reads those flags, so it is
   * re-asked here. Another scene's update moves nothing.
   * @returns {boolean} whether the session was told.
   */
  onSceneUpdated(scene) {
    if (!scene || scene.id !== this.sceneId) return false;
    this.#invalidate();
    this.notify();
    return true;
  }

  /* -------------------------------------------- */
  /*  Change notification                         */
  /* -------------------------------------------- */

  /**
   * Run `fn` with notifications held: every `notify` inside it coalesces into
   * one, fired when the outermost batch ends (also when `fn` throws, so a
   * failure never leaves the session mute). Listeners read the session as it
   * stands then, so a change that must be seen whole belongs in one batch.
   * @returns {boolean} whether a notification fired at the end of this call; a
   *   nested batch leaves the firing to the outer one and answers false.
   */
  batch(fn) {
    this.#holds++;
    let notified = false;
    try {
      fn();
    } finally {
      this.#holds--;
      notified = this.#flush();
    }
    return notified;
  }

  /** Fire the notification a batch held back, once no batch is open. */
  #flush() {
    if (this.#holds || !this.#pendingNotify) return false;
    this.#pendingNotify = false;
    this.notify();
    return true;
  }

  /** @returns {() => void} an unsubscribe function */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Tell every listener the session changed. Inside a `batch` the call is only
   * remembered, and the batch tells them once when it ends.
   */
  notify() {
    if (this.#holds) {
      this.#pendingNotify = true;
      return;
    }
    for (const fn of [...this.listeners]) {
      try {
        fn(this);
      } catch (error) {
        console.error(`${MODULE_ID} | battlemap session listener failed`, error);
      }
    }
  }
}

/** One session per client: there is one canvas and one calibration on it. */
export const session = new CalibrationSession();
