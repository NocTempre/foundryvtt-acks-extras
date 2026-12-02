/* global Hooks, game, canvas, foundry */

/**
 * Players-only tiles, the mirror of core's Hidden. A tile flagged
 * `flags.acks-extras.playersOnly` draws whole for players and at half strength
 * for a GM, the factor core's `Tile#_refreshState` gives a hidden tile, so the
 * Judge reads the map under a tile the players see whole. A right-click on the
 * Tile HUD's eye button toggles the flag on every controlled tile, as core's
 * left-click toggles Hidden on them; the left-click stays core's.
 *
 * The flag and `hidden` never stand together: making a tile players-only
 * unhides it in the same update, and an update that hides one ends players-only
 * before it is sent.
 *
 * Core draws a tile's own opacity through the occlusion shader
 * (`mesh.unoccludedAlpha`), apart from `mesh.alpha`, which `_refreshState` sets
 * outright on every state refresh. The faint factor multiplies `mesh.alpha`
 * only on a refresh that ran `_refreshState`, so it never compounds.
 */

import { MODULE_ID } from "./constants.mjs";
import { elementOf } from "./util.mjs";

/** The flag key under this module's scope that marks a tile players-only. */
export const PLAYERS_ONLY_FLAG = "playersOnly";

/** The dotted update path of the flag. */
const FLAG_PATH = `flags.${MODULE_ID}.${PLAYERS_ONLY_FLAG}`;

/** The class the eye button wears while its tile is players-only. */
const EYE_CLASS = "acks-extras-players-only";

/** The strength a GM sees a players-only tile at: core's factor for a hidden one. */
const GM_FAINT = 0.5;

/** A lang string, or the key itself where no i18n stands. */
function text(key) {
  return game?.i18n?.localize ? game.i18n.localize(key) : key;
}

/** Whether the flag is set on a tile's data, hidden or not. */
function flagged(doc) {
  return doc?.flags?.[MODULE_ID]?.[PLAYERS_ONLY_FLAG] === true;
}

/**
 * Whether a tile is players-only: the flag is set and the tile is not hidden.
 *
 * @param {object} doc  a TileDocument or its data
 * @returns {boolean}
 */
export function isPlayersOnly(doc) {
  return flagged(doc) && !doc.hidden;
}

/**
 * The embedded-document updates that set players-only to `on` for each tile;
 * turning it on also unhides the tile.
 *
 * @param {object[]} docs  TileDocuments, or anything with an `id`
 * @param {boolean} on
 * @returns {object[]}  one `{_id, …}` update per tile
 */
export function playersOnlyUpdates(docs, on) {
  return docs.map((doc) => ({ _id: doc.id, [FLAG_PATH]: on, ...(on ? { hidden: false } : {}) }));
}

/** Whether an update's changes write the flag, in either the nested or the dotted spelling. */
function writesFlag(changes) {
  return FLAG_PATH in changes || foundry.utils.hasProperty(changes, FLAG_PATH);
}

/** A tile update that hides a players-only tile ends players-only in the same update. */
function endOnHide(doc, changes) {
  if (changes?.hidden !== true || !flagged(doc) || writesFlag(changes)) return;
  foundry.utils.setProperty(changes, FLAG_PATH, false);
}

/** Toggle players-only on every controlled tile, by the state of the tile the HUD is bound to. */
function togglePlayersOnly(hud) {
  const on = !isPlayersOnly(hud.document);
  const docs = hud.layer.controlled.map((tile) => tile.document);
  return canvas.scene.updateEmbeddedDocuments("Tile", playersOnlyUpdates(docs, on));
}

/**
 * Dress the eye button of a rendered Tile HUD: its players-only look and
 * tooltip, and the right-click. Core re-renders the HUD by replacing its
 * element, so each render dresses a fresh button; the mark keeps a second call
 * on the same button from adding a second listener.
 */
function dressEye(hud, root) {
  const button = root?.querySelector?.('[data-action="visibility"]');
  if (!button || button.dataset.acksExtrasPlayersOnly) return;
  button.dataset.acksExtrasPlayersOnly = "1";
  const on = isPlayersOnly(hud.document);
  button.classList.toggle(EYE_CLASS, on);
  const label = on
    ? text("ACKS-LIB.playersOnlyTile.on")
    : `${button.getAttribute("aria-label") ?? ""} · ${text("ACKS-LIB.playersOnlyTile.offer")}`;
  button.setAttribute("aria-label", label);
  button.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    togglePlayersOnly(hud);
  });
}

/**
 * Install the players-only tile: the GM's faint draw, the flag's exclusion of
 * `hidden`, the redraw and HUD refresh a flag change needs, and the eye
 * button's right-click.
 */
export function installPlayersOnlyTiles() {
  Hooks.on("refreshTile", (tile, flags) => {
    if (!flags?.refreshState || !game.user?.isGM || !tile.mesh) return;
    if (isPlayersOnly(tile.document)) tile.mesh.alpha *= GM_FAINT;
  });

  Hooks.on("preUpdateTile", endOnHide);

  // Core refreshes a tile's state when `hidden` changes but not when a flag
  // does, and redraws no HUD on any update; both follow the flag here.
  Hooks.on("updateTile", (doc, changes) => {
    if (!writesFlag(changes) && !("hidden" in changes)) return;
    const tile = doc.object;
    if (!tile) return;
    tile.renderFlags.set({ refreshState: true });
    if (tile.hasActiveHUD) tile.layer.hud.render();
  });

  Hooks.on("renderTileHUD", (hud, element) => {
    try {
      dressEye(hud, elementOf(element));
    } catch (err) {
      console.error(`${MODULE_ID} | dressing the Tile HUD's eye button failed; core's button stands`, err);
    }
  });
}
