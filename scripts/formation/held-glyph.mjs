// @ts-check
/* global canvas, foundry, Hooks */
/**
 * The spells a party holds by concentration, on the party's token: each
 * holder's spell pictures in a violet frame down the token's left edge, and
 * who holds what over the token while it is hovered. A member's own token
 * wears the spell among core's effect icons (`heldRecordData`), so nothing is
 * drawn there. Shown to the Judge and to a player with a member in the party.
 */
import { MODULE_ID } from "./constants.mjs";
import { SETTING_FORMATIONS, formationForToken } from "./formation-model.mjs";
import { userOwnsMember } from "./membership.mjs";
import { heldLines, holdersOf, seesHeld } from "./held-spells.mjs";
import { unswitched } from "../lib/automations.mjs";
import { drawGlyph, glyphNamed, glyphTexture, removeGlyph } from "../lib/token-glyph.mjs";
import { hideReadout, readoutTextOn } from "../lib/token-readout.mjs";

/** The name of the glyph's child on a token, which is how a page script finds it. */
export const HELD_GLYPH_NAME = "acks-extras-held-glyph";

/** The picture of a hold that names no spell: Foundry's own. */
const BARE_IMG = "icons/svg/aura.svg";

/** The violet that means magic, in its light-on-dark shade, since it lies on a map (`styles/lib-parts.css`). */
const FRAME = 0xC7_8C_FF;

/** The edge of one picture at the interface scale 1. Half as large again as core's effect icons, to be seen across a map. */
const EDGE = 30;

/** The width of the violet line. */
const LINE = 3;

/** The milliseconds a burst of writes is gathered for before the tokens are read again. */
const SETTLE_MS = 120;

/** @typedef {import("../lib/token-glyph.mjs").PlacedToken} PlacedToken */

/**
 * Where the pictures lie: down the left edge about its middle, as many as the token is tall enough for and one at least.
 * @param {{h: number, ui: number, count: number}} input
 * @returns {import("../lib/token-glyph.mjs").Slot[]}
 */
export function heldSlots({ h, ui, count }) {
  const size = EDGE * ui;
  const shown = Math.min(count, Math.max(1, Math.floor(h / size)));
  const top = (h - shown * size) / 2;
  return Array.from({ length: shown }, (_, n) => ({ x: 0, y: top + n * size, size }));
}

/**
 * The party record this seat may read the held spells of from a token, or null.
 * @param {PlacedToken} token
 * @returns {object | null}
 */
function partyOf(token) {
  /** @type {unknown} */
  const found = formationForToken(token.document);
  const formation = /** @type {object | null} */ (found);
  return formation && seesHeld(formation, userOwnsMember) ? formation : null;
}

/**
 * Bring a token's glyph into line with what its party holds.
 * @param {PlacedToken | null | undefined} token
 */
function refresh(token) {
  if (!token || token.destroyed || token.isPreview) return;
  const existing = glyphNamed(token, HELD_GLYPH_NAME);
  const formation = partyOf(token);
  const images = formation ? holdersOf(formation).flatMap((holder) => holder.spells.map((spell) => spell.img ?? BARE_IMG)) : [];
  if (!images.length) {
    removeGlyph(existing);
    return;
  }
  const ui = canvas.dimensions?.uiScale ?? 1;
  const key = [token.w, token.h, ui, ...images].join("|");
  if (existing?.acksKey === key) return;
  const pictures = heldSlots({ h: token.h, ui, count: images.length }).flatMap((slot, n) => {
    const texture = glyphTexture(images[n] ?? BARE_IMG, refreshAll) ?? glyphTexture(BARE_IMG, refreshAll);
    return texture ? [{ texture, slot }] : [];
  });
  // A picture still loading draws the stand-in, and is drawn over it once it lands.
  const waiting = images.some((img) => !glyphTexture(img, refreshAll));
  drawGlyph(token, { name: HELD_GLYPH_NAME, key: waiting ? "" : key, pictures, ring: FRAME, line: LINE });
  if (token.hover) hover(token, true);
}

/** Read every party token on the viewed scene again. */
function refreshAll() {
  if (canvas.ready) for (const token of canvas.tokens.placeables) refresh(token);
}

/**
 * Put who holds what over a hovered token, and take it away after.
 * @param {PlacedToken} token
 * @param {boolean} hovered
 */
function hover(token, hovered) {
  const glyph = glyphNamed(token, HELD_GLYPH_NAME);
  if (!glyph) return;
  const formation = hovered ? partyOf(token) : null;
  if (!formation) {
    hideReadout(glyph);
    return;
  }
  const text = readoutTextOn(glyph, token, 1);
  text.text = heldLines(formation).join("\n");
  text.position.set(token.w / 2, 0);
}

/** Wire the glyph to the canvas. Called once, at `init`. */
export function installHeldGlyph() {
  const settle = foundry.utils.debounce(refreshAll, SETTLE_MS);
  Hooks.on("canvasReady", refreshAll);
  Hooks.on("drawToken", refresh);
  Hooks.on("hoverToken", hover);
  // @ts-expect-error -- fvtt-types declares the refresh hook with the object alone; core also passes the render flags
  Hooks.on("refreshToken", (/** @type {PlacedToken} */ token, /** @type {{redraw?: boolean, refreshSize?: boolean} | undefined} */ flags) => {
    if (flags?.redraw || flags?.refreshSize) refresh(token);
  });
  for (const name of /** @type {const} */ (["createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "createToken"])) Hooks.on(name, settle);
  // The record carries who is in the party and which token is its own.
  const onSetting = (/** @type {{key?: string}} */ setting) => {
    if (setting.key === `${MODULE_ID}.${SETTING_FORMATIONS}`) settle();
  };
  Hooks.on("createSetting", unswitched(onSetting));
  Hooks.on("updateSetting", unswitched(onSetting));
}
