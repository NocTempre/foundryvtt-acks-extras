// @ts-check
/* global canvas, foundry */
/**
 * Core patch: a light the module manages on a token reaches exactly its
 * figure.
 *
 * Core's `Token#getLightRadius` adds the token's `externalRadius` (half its
 * smaller side) to every radius it converts. The module's own lights are
 * figures converted to the scene's units (`token-sync.mjs` `applyTokenLight`)
 * and some stand on no token, so the wrapper takes the padding off the light
 * source's `dim` and `bright` on a token whose light is managed
 * (`isManagedLight`). A light set or edited by hand keeps core's padding.
 * `_getLightSourceData` is the light's own path; `getLightRadius` is left alone
 * because sight range, detection modes and the radius getters read it too.
 */
import { MODULE_ID } from "../constants.mjs";
import { isManagedLight } from "../token-sync.mjs";

/** The wrapped method's path, as libWrapper takes it. */
const TARGET = "foundry.canvas.placeables.Token.prototype._getLightSourceData";

/** @typedef {{dim?: number | null, bright?: number | null}} LightFigures a token's light radii in scene units */
/** @typedef {{light?: LightFigures | null}} LightTokenDoc */
/** @typedef {{dim?: number, bright?: number}} LightData the light source data core builds, in pixels */
/** @typedef {(...args: unknown[]) => LightData | null | undefined} GetLightSourceData */
/** @typedef {{document: LightTokenDoc, _getLightSourceData?: GetLightSourceData}} LightToken */

/**
 * A radius in scene units as canvas pixels, with no padding: the sign kept,
 * zero staying zero, as `getLightRadius` treats them.
 * @param {number | null | undefined} units
 * @param {number} pixelsPerUnit `canvas.dimensions.distancePixels`
 * @returns {number}
 */
export function unpaddedRadius(units, pixelsPerUnit) {
  const n = Number(units) || 0;
  if (n === 0) return 0;
  return Math.abs(n) * pixelsPerUnit * Math.sign(n);
}

/**
 * The light source data core built, with a managed light's padding taken off.
 * @param {LightData | null | undefined} data `_getLightSourceData`'s result
 * @param {LightTokenDoc} tokenDoc the token's document
 * @param {number | undefined} pixelsPerUnit `canvas.dimensions.distancePixels`
 * @returns {LightData | null | undefined} `data`, changed in place for a managed light
 */
export function unpadLightData(data, tokenDoc, pixelsPerUnit) {
  if (!data || !isManagedLight(tokenDoc) || pixelsPerUnit === undefined || !(pixelsPerUnit > 0)) return data;
  const light = tokenDoc.light ?? {};
  data.dim = unpaddedRadius(light.dim, pixelsPerUnit);
  data.bright = unpaddedRadius(light.bright, pixelsPerUnit);
  return data;
}

/**
 * The canvas, absent before the game builds one.
 * @returns {{dimensions?: {distancePixels?: number} | null} | undefined}
 */
function canvasView() {
  return typeof canvas === "undefined" ? undefined : canvas;
}

/**
 * WRAPPER form: core builds the data, and a managed light loses its padding.
 * @this {LightToken}
 * @param {GetLightSourceData} wrapped
 * @param {...unknown} args
 * @returns {LightData | null | undefined}
 */
function onLightSourceData(wrapped, ...args) {
  return unpadLightData(wrapped(...args), this.document, canvasView()?.dimensions?.distancePixels);
}

/** @typedef {{canvas?: {placeables?: {Token?: {prototype?: LightToken}}}}} CoreNamespace the parts of core's namespace this patch reads */

/**
 * Core's namespace, read for the Token class, which a runtime without a canvas lacks.
 * @returns {CoreNamespace | undefined}
 */
function coreNamespace() {
  return typeof foundry === "undefined" ? undefined : /** @type {CoreNamespace} */ (/** @type {unknown} */ (foundry));
}

/**
 * Install at `init`. Unconditional and settingless: the flag it reads is the
 * module's own, set only where the module writes the light. The only owner of
 * the wrapped method.
 */
export function installTokenLightPaddingPatch() {
  const proto = coreNamespace()?.canvas?.placeables?.Token?.prototype;
  if (typeof proto?._getLightSourceData !== "function") {
    console.warn(`${MODULE_ID} | no Token#_getLightSourceData to wrap; a managed light keeps core's padding.`);
    return;
  }
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, TARGET, onLightSourceData, "WRAPPER");
  } else {
    const original = proto._getLightSourceData;
    /**
     * @this {LightToken}
     * @param {...unknown} args
     * @returns {LightData | null | undefined}
     */
    proto._getLightSourceData = function _getLightSourceData(...args) {
      return onLightSourceData.call(this, (...a) => original.apply(this, a), ...args);
    };
  }
}
