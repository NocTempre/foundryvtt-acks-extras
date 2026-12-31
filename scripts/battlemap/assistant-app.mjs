/* global game, canvas, ui, foundry, console */
/**
 * The map setup panel: what this scene IS, the live fit, the GM's scale
 * decisions and the apply actions. Sampling is the scene controls' job;
 * this is the numbers. A WINDOW, dismissed by its own close control. Every
 * number on it is labelled with what it MEANS and in which units — the two
 * scale decisions read alike and are not alike (one describes the map, the
 * other commands the grid).
 *
 * See docs/battlemap/DECISIONS.md, "The panel is a window again, dismissed
 * by the toolbar."
 */

import { MODULE_ID, LANG_PREFIX, GRID_FAMILIES, GRID_TYPE, TRAVEL_MODES } from "./constants.mjs";
import { imageToCanvas } from "./capture.mjs";
import { session, sampleSummary } from "./session.mjs";
import { FAIR_PX, boxSpan, feetPerSquare, hexSizeFromBox, pixelsPerUnit, roundSuggestions, outputGridSize, scaleOnlyGrid, unitsPerCentreSpacing } from "./calibrate-logic.mjs";
import { bakeCorrectedBackground, solveGridCalibration, solveHexCalibration, solveScaleOnly, writeSetup } from "./apply.mjs";
import { expeditionScaleOf, planSetup, resolveCellWorth } from "./setup-plan.mjs";
import { sceneCountry, sceneSetup, systemCalledFor, writeSceneSetup, writeSceneSystem } from "./scene-setup.mjs";
import { sceneHasDistrict, sceneHasDungeonLevel, sceneHasMarket } from "../lib/scene-districts.mjs";
import { autoScaleEnabled, rescaleSceneTokens, applyFootprintToSelected, resetSelectedFootprints, unsizedTokenReport } from "./token-scale.mjs";
import { backgroundTexture } from "./scene-image.mjs";
import { sizeChips } from "./footprint.mjs";
import { sourceLine } from "./scale-mark.mjs";
import { SIZES } from "../lib/sizes.mjs";
import { sizeCite } from "../monsters/sizes.mjs";
import { climateLabelFor, layerLabelFor, paintableValues } from "./terrain-paint.mjs";
import { DISTANCE_UNITS, isExpeditionScale, sceneFeetPerCell } from "../lib/distance-units.mjs";
import { CLIMATES } from "../lib/climates.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";
import { makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { battlemapSets } from "./rules.mjs";

const loc = makeLoc(LANG_PREFIX);

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The square-size ladder's steps: multiples of the scene's grid distance. */
const SQUARE_STEPS = [1, 2, 10, 20];

/** A figure shown to a reader: two places at most, never a float's tail. */
const figure = (n) => Number(Number(n).toFixed(2));

/**
 * A field's tooltip: "Typed by hand." ahead of what the field holds when left
 * empty, or the empty case alone. Null when neither says anything.
 */
const withTyped = (typed, empty) => [typed ? loc("tip.typed") : null, empty].filter(Boolean).join(" ") || null;

/** An image-pixel figure as the card and the box rows both show it: one decimal. */
const px1 = (n) => Number(n).toFixed(1);

/**
 * The size chips for a scene: one per size category the world's import answers
 * (`sizeChips`), none at all where nothing is imported. `w` and `h` are the
 * footprint a press stamps, in feet; `label` is the category's name; `tip`
 * names the parts (the imported frontage and the square, with the page they
 * are cited to, and the size it draws at in this scene's cells), and `aria` is the
 * label with the tip. A scene with no usable distance offers none.
 */
const sizeChipViews = (scene) => {
  const feetPerCell = sceneFeetPerCell(scene);
  if (!(feetPerCell > 0)) return [];
  return sizeChips({ keys: Object.keys(SIZES), feetPerCell }).map(({ key, feet, span }) => {
    const label = game.i18n.localize(SIZES[key].label);
    const tip = loc("tokens.sizeChipTip", {
      source: sourceLine({ source: "size", sizeKey: key }),
      fw: figure(feet.w),
      fh: figure(feet.h),
      w: figure(span.w),
      h: figure(span.h),
    });
    return { key, w: feet.w, h: feet.h, label, tip, aria: loc("apply.aria", { label, tip }) };
  });
};

/**
 * The tooltip of the "Size categories" caption: the page the frontage table was
 * read from, else the reference the module ships for the size table. Never a
 * figure, and never a word about a table that was not imported.
 */
const sizesCaptionTip = () => sizeCite() ?? loc("tokens.sizesCite");

/**
 * The square-size ladder offered as chips under BOTH scale fields: the same
 * set of values answers "what is the map's square" and "what should a Foundry
 * square be". Steps of the scene's grid distance, in its own units; a scene
 * with no usable distance offers none. Each rung is `{ value, step }`, so a
 * chip's tooltip names the multiple it is.
 */
const squareLadder = (scene) => {
  const distance = scene?.grid?.distance;
  return distance > 0 ? SQUARE_STEPS.map((step) => ({ value: distance * step, step })) : [];
};

/** The panel's own ceiling on a grid size, in canvas px; Foundry sets only the floor (`gridMinPx`). */
const GRID_PX_MAX = 300;

/**
 * The on-screen cell a scale-only calibration aims for. A map with no drawn
 * grid has no cell to inherit, so the ruler needs a size chosen for it — and
 * a default of the combat square on a map measured in miles lands under
 * Foundry's floor, which reads as the tool refusing the scale it just took.
 */
const COMFORTABLE_PX = 100;

/** The residual that fills the card's bar — the top of the "loose" band. */
const RMS_FULL_BAR = 0.03;

/** Foundry's own floor for `grid.size`, with a fallback for a bare context. */
const gridMinPx = () => globalThis.CONST?.GRID_MIN_SIZE ?? 50;

/**
 * The map setup panel window: a console for the `sizing` set. It loads the size
 * tables as it opens, outside a mile-a-cell scene where the token section is
 * one line and reads none, and writes nothing while opening.
 */
export default class BattlemapAssistant extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  static DEFAULT_OPTIONS = {
    id: "acks-extras-battlemap",
    classes: ["acks-ui", "acks", "acks2", "acks-extras", "acks-extras-battlemap", "acks-extras-flush", "acks-extras-panes", "acks-extras-win--prompt", "acks-extras-win--tall"],
    tag: "form",
    window: { title: `${LANG_PREFIX}.title`, icon: "fa-solid fa-ruler-combined", resizable: true },
    // Opened clear of the canvas centre and of the right sidebar, and sized so
    // the pinned footer is on screen without a resize.
    position: { left: 120, top: 70 },
    form: { handler: BattlemapAssistant.#submit, submitOnChange: true, closeOnSubmit: false },
    actions: {
      disarm: BattlemapAssistant.#onDisarm,
      deleteSample: BattlemapAssistant.#onDeleteSample,
      restoreSamples: BattlemapAssistant.#onRestoreSamples,
      mapChip: BattlemapAssistant.#onMapChip,
      outputChip: BattlemapAssistant.#onOutputChip,
      applyGrid: BattlemapAssistant.#onApplyGrid,
      bake: BattlemapAssistant.#onBake,
      rescaleTokens: BattlemapAssistant.#onRescaleTokens,
      sizeChip: BattlemapAssistant.#onSizeChip,
      applyCustomSize: BattlemapAssistant.#onApplyCustomSize,
      resetFootprints: BattlemapAssistant.#onResetFootprints,
    },
  };

  /**
   * A part must render exactly ONE root element, so the tab strip, the pages
   * and the pinned footer are siblings in the app's flex column. The list of
   * samples is what scrolls.
   */
  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    body: { template: `modules/${MODULE_ID}/templates/battlemap/assistant-body.hbs`, scrollable: [".acks-extras-page__list"] },
    foot: { template: `modules/${MODULE_ID}/templates/battlemap/assistant-foot.hbs` },
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [
        { id: "grid", icon: "fa-solid fa-border-all" },
        { id: "scale", icon: "fa-solid fa-ruler" },
        { id: "scene", icon: "fa-solid fa-map" },
        { id: "tokens", icon: "fa-solid fa-chess-pawn" },
      ],
      initial: "grid",
      labelPrefix: `${LANG_PREFIX}.tab`,
    },
  };

  /**
   * The window owns nothing. Samples, the armed mode, the setup choices and
   * the fit belong to the calibration session, because the scene controls arm
   * the modes and closing this panel must not throw the work away. These read
   * through so the rest of the view can stay written against `this`.
   */
  get samples() {
    return session.samples;
  }

  get overlay() {
    return session.overlay;
  }

  get captureMode() {
    return session.mode;
  }

  get opts() {
    return session.opts;
  }

  get independentXY() {
    return session.independentXY;
  }

  get allowSkew() {
    return session.allowSkew;
  }

  get bakedFit() {
    return session.bakedFit;
  }

  set bakedFit(fit) {
    session.bakedFit = fit;
  }

  get fitMode() {
    return session.fitMode;
  }

  get fit() {
    return session.fit;
  }

  /** What the apply will write — square, one of the two hex families, or scale only. */
  get family() {
    return session.gridFamily;
  }

  get isHex() {
    return session.isHexFamily;
  }

  get isScaleOnly() {
    return session.gridFamily === "scale";
  }

  /** Unsubscribes this window from the session; held while it is open. */
  #unsubscribe = null;

  /** The mode armed at the last draw, or "". */
  #armed = "";

  /**
   * The scene default country just chosen and not yet written back: the
   * selects show it until the scene's own update lands, so a render in
   * between does not spring them back to the old values.
   */
  #countryDraft = null;

  /**
   * The plan and the solve this window last rendered, `{ sceneId, family, plan,
   * solved }`. The Apply handler writes THIS solve, so what it writes is what
   * the rows and the verdict were built from.
   */
  #shown = null;

  /* -------------------------------------------- */
  /*  Derivations                                */
  /* -------------------------------------------- */

  /**
   * What one drawn map cell is worth, in the unit the apply will write, or
   * null while nothing says. The field and its chips write ONE slot — never a
   * second home for this quantity. An entry wins, then a measured scale bar,
   * then the scene's own distance only while the unit is the scene's own
   * (`resolveCellWorth`): a number read in another unit is not a default.
   * See docs/battlemap/DECISIONS.md, "One entered value, one slot."
   */
  get mapCellFeet() {
    const grid = canvas?.scene?.grid;
    return resolveCellWorth({
      entered: this.opts.mapCellFeet,
      fromBar: this.scaleBarFeet,
      units: session.units,
      scene: { distance: grid?.distance, units: grid?.units },
    });
  }

  /**
   * What a dragged scale bar says one cell is worth, in the bar's own unit: a
   * square cell by its box sides, a hex by the step between hex centres.
   */
  get scaleBarFeet() {
    const fit = this.fit;
    const seg = this.samples.scale;
    if (!fit?.ok || !seg || !(this.opts.scaleValue > 0)) return null;
    const dx = seg.x2 - seg.x1;
    const dy = seg.y2 - seg.y1;
    if (this.isHex) return unitsPerCentreSpacing({ dx, dy, value: this.opts.scaleValue, k: fit.k, basis: session.hexProbe?.basis });
    return feetPerSquare({ dx, dy, value: this.opts.scaleValue, sizeX: fit.sizeX, sizeY: fit.sizeY });
  }

  /**
   * What one OUTPUT cell is worth. A hex family has no output decision of its
   * own: one drawn hex is one Foundry hex, because a grid re-pitched to a
   * fraction of a cell is a square-grid idea and hexes do not tile hexes.
   */
  get outputFeet() {
    if (!this.isHex && this.opts.outputFeet > 0) return this.opts.outputFeet;
    return this.outputDefault;
  }

  /**
   * What one output cell is worth with nothing typed in its field: the drawn
   * cell's worth, or on scale-only with no cell worth entered, the comfortable
   * ruler cell. The field's placeholder, and what clearing the field returns to.
   */
  get outputDefault() {
    if (this.isHex) return this.mapCellFeet;
    if (this.isScaleOnly && !(this.opts.mapCellFeet > 0)) return this.comfortableCell ?? this.mapCellFeet;
    return this.mapCellFeet;
  }

  /**
   * A ruler cell worth a comfortable number of pixels, rounded to a number a
   * Judge would have chosen. Offered only where the measurement came from a
   * BAR — a map with drawn cells has already answered what a cell is worth.
   */
  get comfortableCell() {
    const per = this.barPxPerUnit;
    if (!(per > 0)) return null;
    const raw = COMFORTABLE_PX / per;
    const options = roundSuggestions(raw);
    if (!options.length) return null;
    return options.reduce((best, v) => (Math.abs(v - raw) < Math.abs(best - raw) ? v : best));
  }

  /** Canvas px per one distance unit, measured off the dragged bar alone. */
  get barPxPerUnit() {
    const seg = this.samples.scale;
    if (!seg || !(this.opts.scaleValue > 0)) return null;
    const d = canvasDelta(seg.x2 - seg.x1, seg.y2 - seg.y1);
    return pixelsPerUnit({ dx: d.x, dy: d.y, value: this.opts.scaleValue });
  }

  /**
   * Canvas px per one distance unit — the whole of a scale-only calibration.
   * The dragged bar answers it directly; a map with drawn cells and no bar
   * answers it through the fit instead, so "record the scale, add no grid"
   * works on a gridded map too.
   */
  get pxPerUnit() {
    const bar = this.barPxPerUnit;
    if (bar > 0) return bar;
    const fit = this.fit;
    if (fit?.ok && this.mapCellFeet > 0) {
      const cell = cellOnCanvas(fit);
      if (cell > 0) return cell / this.mapCellFeet;
    }
    return null;
  }

  /**
   * The (size, distance) pair a scale-only apply would write. Whichever of the
   * two the GM pins, the other solves — they are one ratio, and a ratio the
   * ruler reads correctly is the whole product.
   */
  get scaleSolution() {
    const pxPerUnit = this.pxPerUnit;
    if (!(pxPerUnit > 0)) return null;
    if (this.opts.gridSizePx > 0) {
      const size = Math.round(this.opts.gridSizePx);
      return { size, distance: size / pxPerUnit, clamped: false, pinned: true };
    }
    return this.scaleSolutionFree;
  }

  /**
   * The scale-only solve with nothing typed in the size field: the distance is
   * held and the size solves, bounded by Foundry's floor and the panel's
   * ceiling. What clearing the field returns to.
   */
  get scaleSolutionFree() {
    const pxPerUnit = this.pxPerUnit;
    if (!(pxPerUnit > 0)) return null;
    return scaleOnlyGrid({ pxPerUnit, distance: this.outputFeet, minSize: gridMinPx(), maxSize: GRID_PX_MAX });
  }

  /** Default grid px: keep the drawn cell's current on-canvas size. */
  get gridSizePx() {
    if (this.opts.gridSizePx > 0) return Math.round(this.opts.gridSizePx);
    return this.gridSizeDefault?.px ?? null;
  }

  /**
   * The size the fit keeps with nothing typed in the size field, `{ px, held }`,
   * or null while there is no fit to keep. `held` is "min" or "max" where the
   * figure was pulled back inside Foundry's floor or the panel's ceiling, else null.
   */
  get gridSizeDefault() {
    const fit = this.fit;
    if (!fit?.ok) return null;
    const bounded = (px) => ({
      px: Math.round(Math.min(GRID_PX_MAX, Math.max(gridMinPx(), px))),
      held: px < gridMinPx() ? "min" : px > GRID_PX_MAX ? "max" : null,
    });
    if (this.isHex) {
      // The fit's box is ONE hex's, fitted over every box drawn around one.
      const probe = session.hexProbe;
      if (!probe) return null;
      const box = canvasSpan(fit.sizeX, fit.sizeY);
      const size = hexSizeFromBox({ boxW: box.w, boxH: box.h, ...probe });
      return size ? bounded(size) : null;
    }
    const out = outputGridSize({ fittedCellPx: cellOnCanvas(fit), mapCellFeet: this.mapCellFeet, outputFeet: this.outputFeet });
    return out ? bounded(out.px) : null;
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /** @override */
  _ruleSets() {
    return isExpeditionScale(canvas?.scene) ? [] : [battlemapSets.sizing];
  }

  async _prepareContext(options) {
    // The panel follows the session from before its first read of it, so a tool
    // armed while the window draws is drawn after. Held only while the window is
    // open: a listener over a closed one would re-open it on a toolbar press.
    this.#unsubscribe ??= session.subscribe(() => this.render());
    // What is armed, and the way to stop it, stand on Grid.
    const armed = String(this.captureMode ?? "");
    if (armed && armed !== this.#armed) this.tabGroups["primary"] = "grid";
    this.#armed = armed;
    const base = await super._prepareContext(options);
    const fit = this.fit;
    this.overlay.redraw(fit);
    const scene = canvas?.scene ?? null;
    const barFeet = this.scaleBarFeet;
    const rawFeet = barFeet ?? (this.opts.mapCellFeet > 0 ? this.opts.mapCellFeet : null);
    const aligned = fit?.ok ? outputGridSize({ fittedCellPx: 1, mapCellFeet: this.mapCellFeet, outputFeet: this.outputFeet })?.aligned ?? true : true;
    const gridless = scene?.grid?.type === GRID_TYPE.GRIDLESS;
    const hasBackground = Boolean(backgroundTexture(scene));
    const dropBack = Boolean(fit?.ok && fit.u && Math.abs(fit.skewDeg) < 0.5 && Math.abs(fit.rotationDeg) < 0.5);
    const scale = this.isScaleOnly ? this.scaleSolution : null;
    // Outside scale-only the fit fallback is not a MEASUREMENT — on a hex map
    // it averages a hex's two unequal edges — so only a real bar is reported.
    const pxPerUnit = this.isScaleOnly ? this.pxPerUnit : this.barPxPerUnit;
    const units = session.units;
    // The unit SHOWN is the literal that will be written to `grid.units`, read
    // from the same table the apply writes from — a second, localized copy of
    // it would let the label and the field disagree.
    const unitLabel = units ? DISTANCE_UNITS[units].abbr : scene?.grid?.units || "";

    // ONE solve per render: the planner reads it for its rows and its verdict,
    // and the Apply handler writes this same answer.
    const solved = this.#solve(fit, scale);
    const plan = this.#plan({ fit, scene, hasBackground, solved });
    const footRows = this.#rowViews(plan);
    // The confirmation reads the very lines the footer showed.
    this.#shown = {
      sceneId: scene?.id ?? null,
      family: this.family,
      plan,
      solved: solved?.ok ? solved : null,
      lines: footRows.map((r) => loc("rows.line", { label: r.label, text: r.text })),
    };
    const hexFit = this.isHex && Boolean(fit?.ok);
    const worstLine = this.#warningLines(plan);
    const applyLabel = loc(`apply.${this.isScaleOnly ? "scale" : this.isHex ? "hex" : "grid"}`);
    const applyTip = this.isScaleOnly ? loc("apply.tipScale") : loc("apply.tip");
    const bakeTip = loc("apply.bakeTip");
    const rescaleTip = loc("apply.tokensTip");
    const resetTip = loc("tokens.resetTip");
    const customTip = loc("tokens.customTip");
    // The size chips and their tip read the frontage cells; at a mile a cell the section is one line and reads none.
    const unsized = isExpeditionScale(scene);

    return {
      ...base,
      tabs: this._prepareTabs("primary"),
      scene,
      // What this scene is being set up AS. Everything below reads differently
      // under each answer, so it leads the panel.
      family: this.family,
      isHex: this.isHex,
      isScaleOnly: this.isScaleOnly,
      isSquare: this.family === "square",
      hexEven: session.hexEven,
      familyOptions: GRID_FAMILIES.map((key) => ({ key, label: loc(`family.${key}`), selected: key === this.family })),
      unitOptions: Object.keys(DISTANCE_UNITS).map((key) => ({ key, label: loc(`units.${key}.label`), selected: key === units })),
      systemOptions: TRAVEL_MODES.map((key) => ({ key, label: loc(`system.${key}`), selected: key === session.mapSystem })),
      countryRows: scene ? this.#countryRows(scene) : [],
      countryNone: loc("setup.countryNone"),
      unitLabel,
      // Labels and hints are resolved HERE, not composed in the template: a
      // key built from an interpolation in Handlebars is a key no check can
      // read, and a missing one then fails silently at the user.
      familyHint: loc(`setup.familyHint.${this.family}`),
      // One line per gap Apply is waiting on, one per sample it leaves out.
      needLines: this.#needLines(plan),
      unusedLines: this.#unusedLines(plan),
      warnLines: worstLine,
      // Apply is also off where the scene already matches what it would write;
      // the line states the setup the scene holds, read from the scene itself.
      matchesLine: plan.matches ? this.#matchesLine(scene) : null,
      // A scene the module already applied, opened with nothing drawn, says what
      // it is rather than reading as a fresh map; the matches row speaks once
      // samples exist.
      appliedLine: this.#appliedLine(scene),
      appliedTip: loc("setup.appliedTip"),
      // A map cell's worth has a field on every family but scale-only, where
      // one is asked for only when a drawn grid is to measure it.
      showMapCell: !this.isScaleOnly || Boolean(fit?.ok),
      cellUnitLabel: loc(this.isHex ? "fit.pxHex" : "fit.pxCell"),
      mapCellLabel: loc(this.isHex ? "fields.mapCellHex" : "fields.mapCellFeet"),
      mapCellHint: loc(this.isHex ? "fields.mapCellHexHint" : "fields.mapCellFeetHint"),
      gridPxLabel: loc(this.isScaleOnly ? "scale.gridPxRuler" : this.isHex ? "scale.gridPxHex" : "scale.gridPx"),
      gridPxHint: loc(this.isScaleOnly ? "scale.gridPxHintScale" : this.isHex ? "scale.gridPxHintHex" : "scale.gridPxHint"),
      independentXY: this.independentXY,
      allowSkew: this.allowSkew,
      opts: this.opts,
      // Each sample carries the box that says what it REPRESENTS — how many
      // cells a drag spans across and down, what a scale bar reads.
      // A hex row carries One hex where the Judge can still say it: on a box
      // the fit left out as not one hex, on one already ticked, and on every
      // box while the fit finds none.
      hasRows: this.samples.squares.length > 0 || this.samples.corners.length > 0 || Boolean(this.samples.scale),
      boxRows: this.samples.squares.map((r, i) => ({
        index: i,
        number: i + 1,
        across: boxSpan(r, "x"),
        down: boxSpan(r, "y"),
        oneHex: Boolean(r.oneHex),
        showOneHex: this.isHex && (!fit?.ok || Boolean(r.oneHex) || Boolean(fit.boxes?.find((b) => b.index === i)?.notOneHex)),
        label: loc("samples.square", { n: i + 1, w: px1(r.w), h: px1(r.h) }),
        tip: this.#boxTip(r, i, fit),
      })),
      cornerRows: this.samples.corners.map((c, i) => {
        const at = { x: Math.round(c.x), y: Math.round(c.y) };
        return { index: i, label: loc("samples.corner", { n: i + 1, ...at }), tip: loc("tip.corner", at) };
      }),
      scaleRow: this.samples.scale ? this.#scaleRow(this.samples.scale) : null,
      fit,
      fitOk: Boolean(fit?.ok),
      fitAffine: fit?.ok && fit.u ? { skew: fit.skewDeg.toFixed(2), rotation: fit.rotationDeg.toFixed(2) } : null,
      affineTip: loc("fit.affineTip"),
      dropBack,
      rawFeet: rawFeet ? Number(rawFeet.toFixed(2)) : null,
      barFeet: barFeet ? Number(barFeet.toFixed(2)) : null,
      fromBarTip: barFeet ? this.#fromBarTip(barFeet, unitLabel) : null,
      mapChips: this.#mapChips(rawFeet, { barFeet, unitLabel }),
      mapCellFeet: this.mapCellFeet > 0 ? Number(this.mapCellFeet.toFixed(2)) : this.mapCellFeet,
      mapCellTip: this.#mapCellTip(unitLabel),
      outputChips: this.#outputChips(unitLabel),
      outputTip: this.#outputTip(unitLabel),
      gridSizeTip: this.#gridSizeTip(),
      armedLabel: this.captureMode ? loc(`mode.${this.captureMode}`) : null,
      armedHint: this.captureMode ? loc(this.isHex && this.captureMode === "square" ? "modeHint.squareHex" : `modeHint.${this.captureMode}`) : null,
      outputFeet: this.outputFeet,
      gridSizePx: this.isScaleOnly ? (scale?.size ?? null) : this.gridSizePx,
      // The scale-only readout: the ratio being written, stated both ways.
      pxPerUnit: pxPerUnit ? Number(pxPerUnit.toFixed(3)) : null,
      perUnitTip: pxPerUnit ? this.#perUnitTip(fit, unitLabel) : null,
      scaleDistance: scale ? Number(scale.distance.toFixed(3)) : null,
      scaleClamped: Boolean(scale?.clamped),
      scaleClampedTip: scale?.clamped ? this.#clampedTip(scale, pxPerUnit, unitLabel) : null,
      scalePinned: Boolean(scale?.pinned),
      notAligned: this.family === "square" && !aligned,
      // The planner's verdict: it is also what disables the button, so the
      // lines above say why whenever it is off.
      canApply: plan.canApply,
      applyLabel,
      // The buttons each say what a press writes: a name for assistive
      // technology and a tooltip for the pointer.
      bakeTip,
      bakeAria: loc("apply.aria", { label: loc("apply.bake"), tip: bakeTip }),
      applyTip,
      applyAria: loc("apply.aria", { label: applyLabel, tip: applyTip }),
      rescaleTip,
      rescaleAria: loc("apply.aria", { label: loc("apply.tokens"), tip: rescaleTip }),
      // What Apply rewrites, one row per change: empty until something is solvable.
      rowsHeading: loc("rows.heading"),
      footRows,
      // Offered whenever the image is wrong in a way a scene field cannot
      // express straight: crooked, or cells that are not square. A hex fit
      // has no skew or axis pair to straighten.
      canBake:
        !this.isScaleOnly
        && !this.isHex
        && Boolean(fit?.ok)
        && hasBackground
        && (Math.abs(fit.skewDeg ?? 0) >= 0.1
          || Math.abs(fit.rotationDeg ?? 0) >= 0.1
          || Math.abs(fit.sizeX - fit.sizeY) / Math.max(fit.sizeX, fit.sizeY) >= 0.005),
      warnRepitch: this.isScaleOnly && !gridless && Boolean(scale) && scale.size !== scene?.grid?.size,
      willAddGrid: gridless && !this.isScaleOnly,
      // Named for the grid the family will actually write: a hex apply
      // promising a square one is the footer describing a different button.
      willAddGridLabel: loc(this.isHex ? "apply.willAddGridHex" : "apply.willAddGrid"),
      keepsGridless: gridless && this.isScaleOnly,
      // The Token sizes section. At a mile or more a cell it is one line and
      // nothing else, so none of the controls' text is built there.
      tokensUnsized: unsized,
      tokensUnsizedLine: unsized ? loc("tokens.unsized") : null,
      tokensIntro: unsized ? null : loc("tokens.intro"),
      sizeChips: unsized ? [] : sizeChipViews(scene),
      sizesTip: unsized ? null : sizesCaptionTip(),
      resetAria: loc("apply.aria", { label: loc("tokens.resetLabel"), tip: resetTip }),
      resetTip,
      customAria: loc("apply.aria", { label: loc("tokens.customLabel"), tip: customTip }),
      customTip,
      tokensAutoLine: unsized ? null : autoScaleEnabled(scene) ? loc("tokens.autoOn", { path: loc("tokens.autoPath") }) : loc("tokens.autoOff", { path: loc("tokens.autoPath") }),
      // The card: the fit read at a glance while the eye is on the map.
      cellLabel: fit?.ok ? (Math.abs(fit.sizeX - fit.sizeY) < 0.05 ? px1(fit.sizeX) : `${px1(fit.sizeX)} × ${px1(fit.sizeY)}`) : null,
      cellTip: fit?.ok ? this.#cellTip(fit) : null,
      // The band is decided on the fit's own residual: a hex fit's is the
      // boxes' edges in image px, a square fit's the share of a cell. With one
      // hex box a hex fit has no residual and shows its confidence alone.
      residualText: fit?.ok ? this.#residualText(fit) : null,
      residualTip: loc(this.isHex ? "fit.pxOffTip" : "fit.rmsTip"),
      // Full bar at the loose threshold, so the eye reads "how close to bad".
      residualBar: fit?.ok ? this.#residualBar(fit) : 0,
      hexFit,
      confidenceLabel: fit?.ok ? loc(`fit.confidence.${fit.confidence}`) : null,
      // Empty until there is a fit or a measured bar to show; the lines under
      // it say what is missing, once.
      showCard: Boolean(fit?.ok) || Boolean(pxPerUnit),
      sampleSummary: sampleSummary(this.samples),
      sampleTip: this.#sampleTip(fit, plan),
      // What the toolbar's "Clear all samples" just removed, offered back until
      // something makes it stale.
      ...this.#clearedView(),
    };
  }

  /** The "Cleared: …" line and its Restore button's name, or nothing while no clear is held. */
  #clearedView() {
    const cleared = session.cleared;
    if (!cleared) return { clearedLine: null, restoreAria: null };
    const summary = sampleSummary(cleared.samples, cleared.bakedFit);
    return { clearedLine: loc("samples.clearedLine", { summary }), restoreAria: loc("samples.restoreAria", { summary }) };
  }

  /** The scale bar's row: its length in image px, and the tooltip that says how it was measured. */
  #scaleRow(seg) {
    const px = Math.round(Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1));
    return { label: loc("samples.scale", { px }), tip: loc("tip.scaleBar", { px }) };
  }

  /**
   * The map-cell field's tooltip. Empty, it says where the placeholder comes
   * from (the scale bar, else the scene's grid distance); holding a figure it
   * says so first and then what clearing the field would return to. Null when
   * nothing is typed and nothing stands in.
   */
  #mapCellTip(unitLabel) {
    const bar = this.scaleBarFeet;
    const grid = canvas?.scene?.grid;
    const worth = bar > 0 ? bar : resolveCellWorth({ units: session.units, scene: { distance: grid?.distance, units: grid?.units } });
    let empty = null;
    if (worth > 0) empty = loc(bar > 0 ? "tip.mapCellBar" : "tip.mapCellScene", { value: figure(worth), units: unitLabel });
    return withTyped(this.opts.mapCellFeet > 0, empty);
  }

  /**
   * The output field's tooltip: the same shape as the map-cell field's. The
   * default is the drawn cell's worth, or on scale-only with no cell worth
   * entered, the comfortable ruler cell.
   */
  #outputTip(unitLabel) {
    const worth = this.outputDefault;
    let empty = null;
    if (worth > 0) {
      const figures = { value: figure(worth), units: unitLabel };
      const ruler = this.isScaleOnly && !(this.opts.mapCellFeet > 0) && this.comfortableCell != null;
      // Scale-only with no drawn cell and nothing typed has no square to match: the figure is the bar's or the scene's.
      const drawn = !this.isScaleOnly || Boolean(this.fit?.ok) || this.opts.mapCellFeet > 0;
      if (ruler) empty = loc("tip.outputRuler", { ...figures, px: COMFORTABLE_PX });
      else if (drawn) empty = loc("tip.outputSquare", figures);
      else empty = loc(this.scaleBarFeet > 0 ? "tip.mapCellBar" : "tip.mapCellScene", figures);
    }
    return withTyped(!this.isHex && this.opts.outputFeet > 0, empty);
  }

  /**
   * The size field's tooltip: what the field holds when left empty, and where
   * that figure comes from for this family, with the bound that held it where
   * one did. A figure typed in the field is said first.
   */
  #gridSizeTip() {
    let solved;
    let key;
    if (this.isScaleOnly) {
      const free = this.scaleSolutionFree;
      solved = free ? { px: free.size, held: free.clamped ? (free.size <= gridMinPx() ? "min" : "max") : null } : null;
      key = "tip.gridSizeScale";
    } else {
      solved = this.gridSizeDefault;
      key = this.isHex ? "tip.gridSizeHex" : "tip.gridSizeSquare";
    }
    let empty = loc("tip.gridSizeNone");
    if (solved) {
      const held = solved.held === "min" ? loc("tip.heldMin", { min: gridMinPx() }) : solved.held === "max" ? loc("tip.heldMax", { max: GRID_PX_MAX }) : null;
      // A held square or hex size no longer keeps the map as it is, so it drops that clause.
      const lead = solved.held && !this.isScaleOnly ? "tip.gridSizeHeld" : key;
      empty = [loc(lead, { px: solved.px }), held].filter(Boolean).join(" ");
    }
    return withTyped(this.opts.gridSizePx > 0, empty);
  }

  /** The clamped warning's arithmetic: the bound that held the size, and the distance the held size solves to. */
  #clampedTip(scale, pxPerUnit, units) {
    return loc(scale.size <= gridMinPx() ? "tip.clampedMin" : "tip.clampedMax", {
      size: scale.size,
      perUnit: Number(pxPerUnit.toFixed(3)),
      distance: Number(scale.distance.toFixed(3)),
      units,
    });
  }

  /**
   * The solve the planner's rows and the Apply handler share, or null while an
   * input is missing. A refused solve answers `{ ok: false, reason }`; the
   * planner words the gap, so nothing here speaks.
   */
  #solve(fit, scale) {
    const scene = canvas?.scene;
    if (!scene) return null;
    const common = { units: session.units };
    if (this.isScaleOnly) return scale ? solveScaleOnly({ size: scale.size, distance: scale.distance, ...common, scene }) : null;
    if (!fit?.ok) return null;
    const gridSize = this.gridSizePx;
    const outputFeet = this.outputFeet;
    if (!(gridSize > 0) || !(outputFeet > 0)) return null;
    if (this.isHex) {
      return solveHexCalibration(scene, fit, { ...common, gridSize, outputFeet, family: this.family, hexEven: session.hexEven, probe: session.hexProbe });
    }
    if (!(this.mapCellFeet > 0)) return null;
    return solveGridCalibration(scene, fit, { ...common, gridSize, outputFeet, mapCellFeet: this.mapCellFeet });
  }

  /** The planner's answer over this render's samples, fit, scene and solve. */
  #plan({ fit, scene, hasBackground, solved }) {
    const grid = /** @type {Partial<Record<"type" | "size" | "distance", number>> & {units?: string} | undefined} */ (scene?.grid);
    const record = sceneSetup(scene);
    const solution = solved?.ok ? solved.solution : null;
    // The row is the system a party takes where none is declared: the select
    // writes the declaration as it changes, so Apply leaves it as it is and
    // only the scale and the grid can move what the scene calls for.
    const sceneScale = { distance: grid?.distance, units: grid?.units };
    const districts = sceneHasDistrict(scene);
    const expeditionScale = expeditionScaleOf({ distance: solution?.distance, units: session.units, scene: sceneScale });
    const market = sceneHasMarket(scene);
    const dungeon = sceneHasDungeonLevel(scene);
    const declared = record.mapSystem;
    const called = (/** @type {boolean} */ expedition, /** @type {boolean} */ squares) => systemCalledFor({ declared, expedition, districts, market, dungeon, squares }).system;
    return planSetup({
      family: this.family,
      samples: {
        boxes: this.samples.squares.length,
        corners: this.samples.corners.length,
        bar: Boolean(this.samples.scale),
        barValue: this.opts.scaleValue > 0,
      },
      fit: fit ?? null,
      cellWorth: this.mapCellFeet,
      scene: {
        gridType: grid?.type,
        gridSize: grid?.size,
        distance: grid?.distance,
        units: grid?.units,
        width: scene?.width,
        height: scene?.height,
        shiftX: scene?.shiftX,
        shiftY: scene?.shiftY,
        autoScale: record.autoScale,
        hasBackground,
      },
      solution,
      expeditionScale,
      travelSystem: { before: called(expeditionScaleOf({ scene: sceneScale }), grid?.type === GRID_TYPE.SQUARE), after: called(expeditionScale, this.family === "square") },
    });
  }

  /**
   * The statement that the scene already holds what Apply would write: its grid
   * kind, grid size in px and what a cell is worth, each read off the scene.
   */
  #matchesLine(scene) {
    return this.#gridLine(scene, "apply.matches");
  }

  /**
   * What a scene the module already applied is, said before anything is drawn:
   * the same figures as the matches line, or null where the scene was never
   * applied or a sample is on the map.
   */
  #appliedLine(scene) {
    const s = this.samples;
    if (!scene || !sceneSetup(scene).calibrated || s.squares.length || s.corners.length || s.scale) return null;
    return this.#gridLine(scene, "setup.applied");
  }

  /** A lang line over the scene's grid kind, grid size in px and cell worth, each read off the scene. */
  #gridLine(scene, key) {
    const grid = scene?.grid;
    return loc(key, {
      grid: loc(`rows.type.${grid?.type ?? GRID_TYPE.GRIDLESS}`),
      size: Math.round(grid?.size ?? 0),
      distance: Number((grid?.distance ?? 0).toFixed(3)),
      units: grid?.units ?? "",
    });
  }

  /**
   * The cell figure's tooltip: whether it is one cell or one hex's box, in image
   * px as the card shows it, what it was fitted over (a retained fit after a
   * bake has no samples), and the residual left over.
   */
  #cellTip(fit) {
    const w = px1(fit.sizeX);
    const h = px1(fit.sizeY);
    const boxes = this.samples.squares.length;
    const corners = this.samples.corners.length;
    let base;
    if (!boxes && !corners) base = loc("fit.cellTipBaked", { w, h });
    else if (this.isHex) base = loc("fit.cellTipHex", { w, h, used: fit.used ?? boxes, boxes });
    else base = loc("fit.cellTipCell", { w, h, boxes, corners });
    const residual = this.#residualText(fit);
    return residual ? `${base} ${loc("fit.residualPart", { residual })}` : base;
  }

  /**
   * A box row's tooltip: its size in image px as dragged, the counts that divide
   * it into cells (a hex fit reads a box as one hex), and whether the fit used
   * it or left it out and the fit's own reason, with what the Judge's One hex
   * tick did to it.
   */
  #boxTip(r, index, fit) {
    const w = px1(r.w);
    const h = px1(r.h);
    const parts = [];
    if (this.isHex) {
      parts.push(loc("samples.boxTipHex", { w, h }));
    } else {
      const across = boxSpan(r, "x");
      const down = boxSpan(r, "y");
      parts.push(loc("samples.boxTipCell", { w, h, across, down, cw: px1(r.w / across), ch: px1(r.h / down) }));
    }
    const info = this.isHex ? fit?.boxes?.find((b) => b.index === index) : null;
    if (info) {
      const label = loc("samples.oneHex");
      if (info.unreachable) parts.push(loc("samples.boxOutOfReach"));
      else if (info.notOneHex) parts.push(r.oneHex ? loc("samples.boxDisagrees", { label }) : loc("samples.boxNotHex", { label }));
      else if (r.oneHex) parts.push(loc("samples.boxUsedOneHex"));
      else if (typeof info.like === "number") parts.push(loc("samples.boxUsedLike", { n: info.like + 1 }));
      else parts.push(loc("samples.boxUsed"));
    } else if (fit?.ok) parts.push(loc("samples.boxUsed"));
    return parts.join(" ");
  }

  /**
   * The sample summary's tooltip: the counts drawn, how many boxes the fit used
   * and the reasons it left any out, then what the family leaves out. Null with
   * nothing drawn.
   */
  #sampleTip(fit, plan) {
    const s = this.samples;
    const boxes = s.squares.length;
    const corners = s.corners.length;
    const bars = s.scale ? 1 : 0;
    if (!(boxes || corners || bars)) return null;
    const parts = [loc("samples.tipCounts", { boxes, corners, bars })];
    if (boxes && fit?.ok) {
      if (this.isHex) {
        parts.push(loc("samples.tipUsedHex", { used: fit.used, boxes }));
        const info = fit.boxes ?? [];
        const unreachable = info.filter((b) => b.unreachable).length;
        const wide = info.filter((b) => b.notOneHex && !b.unreachable).length;
        if (unreachable || wide) parts.push(loc("samples.tipLeftHex", { unreachable, wide }));
      } else {
        parts.push(loc("samples.tipUsedAll", { boxes }));
      }
    }
    parts.push(...this.#unusedLines(plan));
    return parts.join(" ");
  }

  /** The measured px per unit's tooltip: the bar's length and what it reads, or the fitted cell and its worth. */
  #perUnitTip(fit, units) {
    const bar = this.samples.scale;
    if (this.barPxPerUnit > 0) {
      const d = canvasDelta(bar.x2 - bar.x1, bar.y2 - bar.y1);
      return loc("scale.perUnitTipBar", { px: px1(Math.hypot(d.x, d.y)), value: this.opts.scaleValue, units });
    }
    return loc("scale.perUnitTipFit", { px: px1(fit?.ok ? cellOnCanvas(fit) : 0), worth: figure(this.mapCellFeet), units });
  }

  /** The scale bar's reading of one cell: what it reads, the steps it spans and the quotient. */
  #fromBarTip(barFeet, units) {
    const value = this.opts.scaleValue;
    return loc(this.isHex ? "scale.fromBarTipHex" : "scale.fromBarTipCell", { value, units, steps: figure(value / barFeet), worth: figure(barFeet) });
  }

  /**
   * The footer's rows, one per change the planner says Apply writes: a label,
   * the before-to-after figure with its units, a tooltip naming both ends and
   * where the after comes from, and an optional visible note. The same label
   * and text become the confirmation's lines.
   */
  #rowViews(plan) {
    const px = (n) => (Number.isFinite(n) ? Math.round(n) : "–");
    const num = (n) => (Number.isFinite(n) ? Number(n.toFixed(3)) : "–");
    const gridFigure = ({ type, size }) => loc("rows.gridFigure", { type: loc(`rows.type.${type ?? GRID_TYPE.GRIDLESS}`), size: px(size) });
    const worthFigure = ({ distance, units }) => loc("rows.worthFigure", { distance: num(distance), units });
    const imageNow = (i) => loc("rows.imageNow", { width: px(i.width), height: px(i.height), shiftX: px(i.shiftX), shiftY: px(i.shiftY) });
    const onOff = (on) => loc(on ? "rows.on" : "rows.off");
    const system = (id) => (id ? loc(`system.${id}`) : loc("setup.systemNone"));
    const change = (from, to) => loc("rows.change", { from, to });
    const tip = (from, to, source) => loc("rows.tip", { from, to, source });

    const view = {
      grid: (r) => {
        const from = gridFigure(r.before);
        const to = gridFigure(r.after);
        return { text: change(from, to), tip: tip(from, to, this.isScaleOnly ? loc("rows.source.ruler") : loc("rows.source.sizeFit")) };
      },
      cellWorth: (r) => {
        const from = worthFigure(r.before);
        const to = worthFigure(r.after);
        return { text: change(from, to), tip: tip(from, to, this.isScaleOnly ? loc("rows.source.ruler") : loc("rows.source.worth")) };
      },
      image: (r) => ({
        text: loc("rows.imageFigure", { x: num(r.rescale?.x), y: num(r.rescale?.y), shiftX: px(r.after.shiftX), shiftY: px(r.after.shiftY) }),
        tip: tip(imageNow(r.before), imageNow(r.after), loc("rows.source.fit")),
        note: loc("rows.imageStays"),
      }),
      tokenSizing: (r) => {
        const from = onOff(r.before);
        const to = onOff(r.after);
        return {
          text: r.because === "expeditionScale" ? loc("rows.tokenSizingExpedition", { from }) : change(from, to),
          tip: tip(from, to, loc("rows.source.scale")),
        };
      },
      travelSystem: (r) => {
        const from = system(r.before);
        const to = system(r.after);
        return { text: change(from, to), tip: tip(from, to, loc("rows.source.scale")) };
      },
    };
    return plan.rows
      .filter((r) => view[r.id])
      .map((r) => ({ id: r.id, label: loc(`rows.label.${r.id}`), note: null, ...view[r.id](r) }));
  }

  /** The fit card's residual: pixels off on a hex fit (none for one box), a share of a cell otherwise. */
  #residualText(fit) {
    if (!this.isHex) return `${(fit.rmsPct * 100).toFixed(1)}%`;
    return fit.rmsPx == null ? null : loc("fit.pxOff", { px: fit.rmsPx.toFixed(1) });
  }

  /** The card's bar, full where the band turns from fair to loose. */
  #residualBar(fit) {
    const share = this.isHex ? (fit.rmsPx == null ? 0 : fit.rmsPx / FAIR_PX) : fit.rmsPct / RMS_FULL_BAR;
    return Math.min(100, Math.round(share * 100));
  }

  /**
   * One line per gap the planner says Apply is waiting on, each naming the one
   * control that closes it by the name the panel or the toolbar shows. Every
   * id the planner emits has a line; a hint the planner attaches picks the
   * more specific wording where one exists.
   */
  #needLines(plan) {
    const tool = loc("mode.square");
    const bar = loc("mode.scale");
    const family = loc("setup.family");
    const cell = loc(this.isHex ? "fields.mapCellHex" : "fields.mapCellFeet");
    const reads = loc("samples.reads");
    const line = {
      sceneNotSquare: () => loc("warn.notSquareGrid", { family }),
      background: () => loc("warn.noBackground"),
      gridSample: (hint) => loc(hint === "barAlone" ? "needs.gridSampleBar" : "needs.gridSample", { tool }),
      hexBox: (hint) => loc(hint === "barAlone" ? "needs.hexBoxBar" : "needs.hexBox", { tool }),
      oneHexBox: () => loc("needs.oneHexBox", { tool, field: loc("samples.oneHex") }),
      hexProbe: () => loc("needs.hexProbe", { family }),
      measurement: () => loc("needs.measurement", { tool: bar }),
      barValue: () => loc("needs.barValue", { field: reads }),
      cellWorth: (hint) => loc(hint === "barWithoutValue" ? "needs.cellWorthBar" : "needs.cellWorth", { field: cell, reads }),
      unsolved: () => loc("needs.unsolved"),
    };
    return plan.needs.map((n) => (line[n.id] ?? line.unsolved)(n.hint));
  }

  /** One line per sample the family leaves out. Unreachable boxes are the warning's to state. */
  #unusedLines(plan) {
    const tool = loc("mode.square");
    const line = {
      corners: (count) => loc("unused.corners", { count, tool }),
      multiHexBoxes: (count) => loc("unused.multiHexBoxes", { count }),
      scaleBarWithoutValue: () => loc("unused.scaleBarWithoutValue", { field: loc("samples.reads") }),
    };
    return plan.unused.filter((u) => line[u.id]).map((u) => line[u.id](u.count));
  }

  /**
   * The loose-fit line. `worst` is the fit's own: a hex fit's box index, or a
   * square fit's sample index among the boxes and then the corners. The line
   * names that sample by its row number, or names none where the fit names none.
   */
  #looseLine(worst) {
    if (this.isHex) return worst == null ? loc("warn.looseHex") : loc("warn.looseHexWorst", { n: worst + 1 });
    if (worst == null) return loc("warn.highResidual");
    const boxes = this.samples.squares.length;
    return worst < boxes
      ? loc("warn.highResidualBox", { n: worst + 1 })
      : loc("warn.highResidualCorner", { n: worst - boxes + 1 });
  }

  /**
   * The fit's warnings as lines, for the worst-box slot. A loose fit names
   * the box or corner that sits furthest off by its row number, or none where
   * the fit names none; boxes left out as unreachable, and a family the boxes
   * do not read as, are stated here too, so none vanishes without a word.
   */
  #warningLines(plan) {
    const family = loc("setup.family");
    const lines = [];
    for (const w of plan.warnings) {
      if (w.id === "looseFit") {
        lines.push(this.#looseLine(w.worst));
      } else if (w.id === "unreachable") {
        lines.push(loc("warn.unreachable", { count: w.count }));
      } else if (w.id === "familyMismatch") {
        // One box cannot show its own size, so a lone box names both causes and the
        // check. Where a second box was left out as a different size, the pair itself
        // says one of them surrounds several hexes, and the advice is to delete it.
        const split = plan.unused.some((u) => u.id === "multiHexBoxes");
        if (!w.lone) lines.push(loc("warn.familyMismatch", { family }));
        else if (split) lines.push(loc("warn.familyMismatchLoneSplit", { family }));
        else lines.push(loc("warn.familyMismatchLone", { family, tool: loc("mode.square") }));
      } else if (w.id === "familyAmbiguous") {
        lines.push(loc("warn.familyAmbiguous", { family }));
      }
    }
    return lines;
  }

  /**
   * The scene default's three selects: a terrain brush value, a territory and
   * the climate the whole map reads (grouped as the party sheet groups them).
   * A held value the vocabulary no longer offers is kept as an option, so a
   * save of another select does not clear it.
   */
  #countryRows(scene) {
    const held = this.#countryDraft ?? sceneCountry(scene);
    const options = (/** @type {string} */ layer, /** @type {string} */ current) => {
      const values = paintableValues(layer);
      if (current && !values.includes(current)) values.push(current);
      return values.map((key) => ({ key, label: layerLabelFor(key, layer), selected: key === current }));
    };
    // The climate is the map's own setting, not a brush layer: its codes and
    // names come from the climate vocabulary itself.
    const codes = Object.keys(CLIMATES);
    if (held.climate && !codes.includes(held.climate)) codes.push(held.climate);
    const climates = codes.map((key) => ({ key, label: climateLabelFor(key), selected: key === held.climate }));
    const groups = [...new Set(climates.map((o) => CLIMATES[o.key]?.group ?? ""))].map((group) => ({
      label: group ? game.i18n.localize(`ACKS-FORMATION.travel.weather.climateGroup.${group}`) : "",
      options: climates.filter((o) => (CLIMATES[o.key]?.group ?? "") === group),
    }));
    return [
      { name: "country.ground", label: loc("setup.countryGround"), options: options("terrain", held.ground), groups: [] },
      { name: "country.territory", label: loc("setup.countryTerritory"), options: options("territory", held.territory), groups: [] },
      { name: "country.climate", label: loc("setup.countryClimate"), options: [], groups },
    ];
  }

  /**
   * Chips for the output field. Scale-only offers the neighbours of the cell
   * it would choose by itself — the plain ladder is a set of combat
   * distances, and the map being scaled may be a county.
   */
  #outputChips(units) {
    const comfortable = this.isScaleOnly ? this.comfortableCell : null;
    const field = loc(this.isScaleOnly ? "scale.rulerCell" : "scale.output");
    let rungs;
    if (comfortable) {
      // The figure a comfortable ruler cell is worth, before it is rounded to one a Judge would pick.
      const near = figure(COMFORTABLE_PX / this.barPxPerUnit);
      rungs = roundSuggestions(comfortable).map((value) => ({ value, tip: loc("tip.chipRuler", { value: figure(value), units, cell: near, px: COMFORTABLE_PX }) }));
    } else {
      rungs = this.#ladderRungs(units);
    }
    return rungs.map(({ value, tip }) => ({ value, active: this.outputFeet === value, tip, aria: loc("tip.chipAria", { field, value: figure(value), units }) }));
  }

  /**
   * Chips for the map-cell field: what a scale bar rounds to when one has
   * been dragged, else what was typed in the field rounds to, else the plain
   * ladder. A hex map gets suggestions only when a bar has been measured or a
   * figure typed — its cells are worth whatever its own key says otherwise.
   */
  #mapChips(rawFeet, { barFeet, unitLabel: units }) {
    if (!rawFeet && this.isHex) return [];
    const field = loc(this.isHex ? "fields.mapCellHex" : "fields.mapCellFeet");
    const rungs = rawFeet
      ? roundSuggestions(rawFeet).map((value) => ({
          value,
          tip: barFeet
            ? loc("tip.chipNearBar", { value: figure(value), units, bar: figure(barFeet) })
            : loc("tip.chipNearTyped", { value: figure(value), units, raw: figure(rawFeet) }),
        }))
      : this.#ladderRungs(units);
    return rungs.map(({ value, tip }) => ({ value, active: this.mapCellFeet === value, tip, aria: loc("tip.chipAria", { field, value: figure(value), units }) }));
  }

  /** The square-size ladder's rungs, each with the tooltip naming its multiple of the scene's grid distance. */
  #ladderRungs(units) {
    const grid = canvas?.scene?.grid;
    return squareLadder(canvas?.scene).map(({ value, step }) => ({
      value,
      tip: loc("tip.chipLadder", { value: figure(value), units, step, distance: figure(grid.distance), sceneUnits: grid.units ?? "" }),
    }));
  }

  /**
   * The title names the scene on the canvas, the one the setup draws on.
   * Without a scene the title is the plain one.
   */
  get title() {
    const name = canvas?.scene?.name;
    return name ? loc("titleScene", { scene: name }) : loc("title");
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
    // The frame keeps the title it was built with, so a scene change that
    // re-renders the window rewrites the heading itself.
    const heading = this.window?.title;
    if (heading?.nodeType === 1) heading.textContent = this.title;
  }

  _onClose(options) {
    const closed = super._onClose(options);
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#armed = "";
    // Nothing is disarmed here — closing the panel is not a statement about
    // the canvas; leaving the Battlemap control group is what disarms.
    return closed;
  }

  /* -------------------------------------------- */
  /*  Handlers                                    */
  /* -------------------------------------------- */

  static #submit(event, _form, formData) {
    const d = foundry.utils.expandObject(formData.object);
    const num = (v) => (Number(v) > 0 ? Number(v) : null);
    // A field the current family does not SHOW posts nothing, and an absent
    // field is not an emptied one: assigning over it would wipe the hex value
    // a GM typed the moment they glanced at another family and came back.
    const present = (key) => Object.hasOwn(d, key);
    // The custom size is read by its own button at the press, and nothing drawn
    // depends on it. A change that re-rendered the panel would replace the
    // button between the pointer going down on it (which blurs the field and
    // fires this change) and coming up, and the click would never be sent.
    if (event?.target?.name === "customFeet" && present("customFeet")) {
      session.opts.customFeet = num(d.customFeet);
      return;
    }
    if (present("independentXY")) session.independentXY = Boolean(d.independentXY);
    if (present("allowSkew")) session.allowSkew = Boolean(d.allowSkew);
    // Every slot is taken before the first notification: a listener that
    // renders on it must plan from the values this submit carries. The
    // writes run in one batch, so the session's subscribers (this window
    // among them) are told once, after the last of them, and that one
    // notification is the window's render.
    const notified = session.batch(() => {
      for (const slot of ["mapCellFeet", "scaleValue", "outputFeet", "gridSizePx", "customFeet"]) {
        if (present(slot)) session.opts[slot] = num(d[slot]);
      }
      session.setSetup({ gridFamily: d.gridFamily, hexEven: d.hexEven, units: d.units, mapSystem: d.mapSystem });
      // A box's two counts post as `boxCells.<index>.x` and `.y`; one the
      // panel did not render is absent, and its count stays.
      for (const [index, counts] of Object.entries(d.boxCells ?? {})) {
        for (const axis of ["x", "y"]) {
          if (Object.hasOwn(counts ?? {}, axis)) session.setBoxSpan(index, axis, Number(counts[axis]));
        }
      }
      // A box's One hex tick posts `boxOneHex.<index>` (a checkbox posts its
      // state, ticked or not); a box the panel did not render it on is absent,
      // and keeps its word.
      for (const [index, on] of Object.entries(d.boxOneHex ?? {})) session.setBoxOneHex(index, Boolean(on));
      // A statement ABOUT THE SCENE, not part of the calibration arithmetic,
      // so it lands the moment it is chosen.
      BattlemapAssistant.#writeSystem(d.mapSystem || null);
      if (present("country")) this.#writeCountry(d.country ?? {});
    });
    // Only a submit that changed nothing the session announces still owes the
    // window its render: a field the session ignores can change what it shows.
    if (!notified) this.render();
  }

  /** Persist the scene's declared travel system, if it changed. */
  static #writeSystem(mapSystem) {
    const scene = canvas?.scene;
    if (!scene || !game.user.isGM) return;
    writeSceneSystem(scene, mapSystem).catch((error) => console.error(`${MODULE_ID} | scene system write failed`, error));
  }

  /**
   * Persist the scene's default country, if it changed: the three selects
   * write the whole record, a blank select clearing its key.
   */
  #writeCountry(country) {
    const scene = canvas?.scene;
    if (!scene || !game.user.isGM) return;
    const next = {
      ground: country.ground || null,
      territory: country.territory || null,
      climate: country.climate || null,
    };
    const held = sceneCountry(scene);
    if (next.ground === held.ground && next.territory === held.territory && next.climate === held.climate) return;
    this.#countryDraft = next;
    writeSceneSetup(scene, { country: next })
      .catch((error) => console.error(`${MODULE_ID} | scene country write failed`, error))
      .finally(() => {
        this.#countryDraft = null;
        this.render();
      });
  }

  /** The panel's own way out, for a GM reading numbers rather than the toolbar. */
  static #onDisarm() {
    session.requestDisarm();
  }

  static #onDeleteSample(_event, target) {
    const { kind, index } = target.dataset;
    session.deleteSample(kind, index);
  }

  /** Put back the samples the toolbar's "Clear all samples" removed. */
  static #onRestoreSamples() {
    session.restoreCleared();
  }

  /** A chip is the field, pressed. It writes the same slot the input does. */
  static #onMapChip(_event, target) {
    this.opts.mapCellFeet = Number(target.dataset.value);
    this.render();
  }

  static #onOutputChip(_event, target) {
    this.opts.outputFeet = Number(target.dataset.value);
    this.render();
  }

  /**
   * One button, three applies — the family chose which before it was pressed.
   * It writes the solve the window last rendered, with the auto-sizing the
   * plan decided, and only while that plan says Apply is open.
   */
  static async #onApplyGrid() {
    const scene = canvas?.scene;
    const shown = this.#shown;
    if (!scene || !shown?.plan.canApply || !shown.solved || shown.sceneId !== (scene.id ?? null)) return;
    const applied = await writeSetup(scene, shown.solved, { family: shown.family, autoScale: shown.plan.autoScale, lines: shown.lines });
    if (applied) {
      // What was cleared described the map as it stood before this write.
      session.dropCleared();
      this.render();
    }
  }

  /**
   * Bakes wherever the button is offered: a skewed fit carries its basis
   * vectors and an upright one its two axis sizes, and the bake reads either.
   * A press that cannot proceed says why in a notice.
   */
  static async #onBake() {
    const fit = this.fit;
    if (!canvas?.scene) {
      notifyGuidance("warn", loc("bake.noScene"));
      return;
    }
    const result = await bakeCorrectedBackground(canvas.scene, fit);
    if (!result) return;
    // The samples described the crooked image and mean nothing against the
    // corrected one; the fit handed back does, and is retained in their place.
    session.wipe();
    session.bakedFit = result.fit;
    session.notify();
  }

  /**
   * The whole-scene resize. The tokens whose footprint is not imported keep the
   * size they have, and the notice is then a warning that names the import
   * they wait on, a size category's frontage. A Judge is told, never blocked.
   */
  static async #onRescaleTokens() {
    const scene = canvas?.scene;
    if (!scene) return;
    const count = await rescaleSceneTokens(scene);
    if (count === undefined) return;
    const { count: kept } = unsizedTokenReport(scene);
    if (!(kept > 0)) {
      ui.notifications.info(loc("tokens.rescaled", { count }));
      return;
    }
    const missing = loc("tokens.missingFrontage");
    notifyGuidance("warn", loc("tokens.rescaledKept", { count, kept, missing }));
  }

  /**
   * Stamp a footprint on the selected tokens, or say that nothing is selected.
   * The size chips, the custom size and the reset all act on the selection.
   */
  static async #stampSelected({ w, h }, name = null) {
    const count = await applyFootprintToSelected({ w, h });
    if (count > 0) {
      const size = name ? loc("tokens.sizeNamed", { name, w: figure(w), h: figure(h) }) : loc("tokens.sizeFeet", { w: figure(w), h: figure(h) });
      ui.notifications.info(loc("tokens.applied", { count, size }));
    } else notifyGuidance("warn", loc("tokens.noneSelected"));
  }

  /** A size-category chip stamps the footprint it was drawn with, both sides, and names its category in the notice. */
  static async #onSizeChip(_event, target) {
    const { key, w, h } = target.dataset;
    const name = SIZES[key] ? game.i18n.localize(SIZES[key].label) : null;
    await BattlemapAssistant.#stampSelected({ w: Number(w), h: Number(h) }, name);
  }

  /**
   * Reads the field as it stands at the press: a value typed and clicked at
   * once has not reached the session, and the field is what the Judge sees.
   */
  static async #onApplyCustomSize() {
    const field = this.element?.querySelector?.('input[name="customFeet"]');
    const typed = Number(field ? field.value : this.opts.customFeet);
    if (!(typed > 0)) {
      notifyGuidance("warn", loc("tokens.customNeeded"));
      return;
    }
    this.opts.customFeet = typed;
    await BattlemapAssistant.#stampSelected({ w: typed, h: typed });
  }

  static async #onResetFootprints() {
    const count = await resetSelectedFootprints();
    if (count === undefined) return;
    if (count > 0) ui.notifications.info(loc("tokens.resetDone", { count }));
    else notifyGuidance("warn", loc("tokens.noneSelected"));
  }
}

/** An image-space vector, as a CANVAS-space one under the current scaling. */
function canvasDelta(dx, dy) {
  const o = imageToCanvas({ x: 0, y: 0 });
  const p = imageToCanvas({ x: dx, y: dy });
  return { x: p.x - o.x, y: p.y - o.y };
}

/** An image-space cell's two edges, in CANVAS px. */
function canvasSpan(sizeX, sizeY) {
  const w = Math.abs(canvasDelta(sizeX, 0).x);
  const h = Math.abs(canvasDelta(0, sizeY).y);
  return { w, h };
}

/** The drawn cell's edge in CANVAS px under the current scene scaling. */
function cellOnCanvas(fit) {
  const { w, h } = canvasSpan(fit.sizeX, fit.sizeY);
  return (w + h) / 2;
}

/**
 * The one open panel, kept so a second press focuses it instead of stacking a
 * duplicate over the first, and so the GM's dragged position survives a close.
 */
let assistant = null;

/**
 * Bring the panel up, creating it the first time. The setup draws on the
 * canvas, so it can only set up the scene being viewed: with no `scene`, or the
 * viewed one, the panel opens at once and the app is returned (null for a
 * non-GM). Given another scene, that scene is viewed first and the answer is a
 * Promise of the app, so the window never opens on the wrong scene.
 * @param {Scene|null} [scene]
 * @returns {BattlemapAssistant|null|Promise<BattlemapAssistant>}
 */
export function openAssistant(scene = null) {
  if (!game.user.isGM) return null;
  const open = () => {
    assistant ??= new BattlemapAssistant();
    assistant.render({ force: true });
    return assistant;
  };
  if (scene && scene.id !== canvas?.scene?.id) return Promise.resolve(scene.view()).then(open);
  return open();
}
