// @ts-check
/* global canvas, foundry, PIXI */
/**
 * A glyph a feature draws on a token, per client: a named child of the token
 * holding one or more pictures, each on a dark backing. It is found by name on
 * each refresh and never held by document id, since a drag preview is a second
 * Token with the same id and core destroys a token's children on a redraw. It
 * is never a child of core's `token.effects`, which core clears on its own.
 */

/** @typedef {foundry.canvas.placeables.Token} PlacedToken */
/** @typedef {import("./token-readout.mjs").ReadoutHolder} ReadoutHolder */
/** @typedef {ReadoutHolder & {acksKey?: string}} Glyph  `acksKey` is what it was built from. */
/** @typedef {{x: number, y: number, size: number}} Slot */

/** The opacity of the backing behind a picture. */
const BACKING_ALPHA = 0.4;

/** @type {Map<string, PIXI.Texture | "loading" | "none">} */
const textures = new Map();

/**
 * The glyph of this name on a token, or null.
 * @param {PlacedToken | null | undefined} token
 * @param {string} name
 * @returns {Glyph | null}
 */
export function glyphNamed(token, name) {
  /** @type {PIXI.DisplayObject[] | null | undefined} */
  const children = token?.children;
  const found = children?.find((child) => child.name === name && !child.destroyed);
  return /** @type {Glyph | null} */ (found ?? null);
}

/**
 * Take a glyph, readout included, away from its token.
 * @param {Glyph | null | undefined} glyph
 */
export function removeGlyph(glyph) {
  if (glyph && !glyph.destroyed) glyph.destroy({ children: true });
}

/**
 * The texture at a path, loaded once; null while it loads, after which `landed` runs, and for one that cannot be read.
 * @param {string} path
 * @param {() => void} landed
 * @returns {PIXI.Texture | null}
 */
export function glyphTexture(path, landed) {
  const known = textures.get(path);
  if (known) return known instanceof PIXI.Texture ? known : null;
  const ready = foundry.canvas.getTexture(path);
  if (ready instanceof PIXI.Texture) {
    textures.set(path, ready);
    return ready;
  }
  textures.set(path, "loading");
  foundry.canvas
    .loadTexture(path)
    .then((texture) => {
      textures.set(path, texture instanceof PIXI.Texture ? texture : "none");
      if (texture) landed();
    })
    .catch(() => textures.set(path, "none"));
  return null;
}

/**
 * Draw a glyph on a token in place of any it has of that name, deaf to the pointer.
 * @param {PlacedToken} token
 * @param {object} glyph
 * @param {string} glyph.name
 * @param {string} glyph.key  What it is built from; a refresh with the same key need not draw again.
 * @param {{texture: PIXI.Texture, slot: Slot}[]} glyph.pictures
 * @param {number} [glyph.ring]  The color of the line round each picture, black when omitted.
 * @param {number} [glyph.line]  The width of that line, in interface-scale pixels.
 * @returns {Glyph}
 */
export function drawGlyph(token, { name, key, pictures, ring = 0x00_00_00, line = 1 }) {
  removeGlyph(glyphNamed(token, name));
  const ui = canvas.dimensions?.uiScale ?? 1;
  /** @type {Glyph} */
  const glyph = new PIXI.Container();
  glyph.name = name;
  glyph.acksKey = key;
  glyph.eventMode = "none";
  for (const { texture, slot } of pictures) {
    const backing = new PIXI.Graphics();
    backing.beginFill(0x00_00_00, BACKING_ALPHA).lineStyle(line * ui, ring).drawRoundedRect(slot.x + ui, slot.y + ui, slot.size - 2 * ui, slot.size - 2 * ui, 2 * ui);
    const picture = new PIXI.Sprite(texture);
    const inset = line > 1 ? line * ui : 0;
    picture.position.set(slot.x + inset, slot.y + inset);
    picture.width = slot.size - 2 * inset;
    picture.height = slot.size - 2 * inset;
    glyph.addChild(backing);
    glyph.addChild(picture);
  }
  token.addChild(glyph);
  return glyph;
}
