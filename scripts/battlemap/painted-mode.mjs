// @ts-check
/* global game, PIXI */
/**
 * A map mode that draws for itself instead of coloring hexes: on any grid, in
 * a layer over the map whose own drawings hear a press, with its own part of
 * the Map modes window. `registerMapMode(paintedMode({…}))` adds one.
 */
import { MODULE_ID } from "./constants.mjs";

/**
 * @typedef {Record<string, unknown> & {template: string}} Panel a template and what it draws; its `modeAct` buttons name an act
 * @typedef {{key: string, label: string, paint: (container: PIXI.Container, scene: Scene) => void, panel: (scene: Scene) => Panel, act: (name: string) => unknown}} PaintedMode
 * @typedef {{controls: PIXI.Container, scene: Scene | null}} Board
 */

/** @type {Map<string, PaintedMode>} */
const modes = new Map();

/** @type {PIXI.Container | null} */
let layer = null;

/**
 * State a mode, and answer what the mode registry takes for it: a plan of no hexes.
 * @param {PaintedMode} mode
 */
export function paintedMode(mode) {
  modes.set(mode.key, mode);
  return { key: mode.key, label: mode.label, plan: () => [], legend: () => ({}) };
}

/** @type {(key: string) => boolean} */
export const isPainted = (key) => modes.has(key);

/** @type {(key: string, scene: Scene | null) => Panel | null} */
export const panelOf = (key, scene) => (scene && modes.get(key)?.panel(scene)) ?? null;

/** @type {(key: string, target: HTMLElement) => unknown} what a button of a mode's panel does */
export const actOn = (key, target) => modes.get(key)?.act(target.dataset["act"] ?? "");

/**
 * Clear the layer, and draw the mode on it where it is one of these.
 * @param {Board} board
 * @param {{mode: string, opacity: number, handout: boolean}} view
 */
export function drawPainted({ controls, scene }, { mode, opacity, handout }) {
  if (layer?.destroyed || layer?.parent !== controls) {
    layer = new PIXI.Container();
    layer.name = `${MODULE_ID}-map-mode-painted`;
    layer.eventMode = "passive";
    controls.addChild(layer);
  }
  for (const child of layer.removeChildren()) child.destroy({ children: true });
  if (!scene || handout || !game.user.isGM) return;
  layer.alpha = opacity;
  modes.get(mode)?.paint(layer, scene);
}
