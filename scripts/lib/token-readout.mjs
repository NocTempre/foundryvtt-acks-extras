// @ts-check
/* global canvas */
/**
 * The hover readout a canvas child of a token carries: one outlined text, built
 * on first use and held on its owner as `readout`. A caller lays the text where
 * its own mark wants it (over the token, or under its nameplate) and sets its
 * lines; `hideReadout` takes it away.
 */

/** @typedef {PIXI.Container & {readout?: PIXI.Text | null}} ReadoutHolder */

/** How many token widths wide the text wraps. */
const READOUT_WIDTH_IN_TOKENS = 3;

/** The narrowest the text wraps, in pixels. */
const READOUT_MIN_WIDTH = 240;

/** An anchor at the middle of the text. */
const CENTRED = 0.5;

/**
 * The readout text a holder carries, built when it has none or its last was
 * destroyed. Rasterized at a fixed size and doubled resolution, then scaled by
 * the canvas's uiScale, as core draws a nameplate: text rasterized at the
 * scaled size is a few pixels tall on a small grid and smears when zoomed.
 * @param {ReadoutHolder} holder  The child of the token that owns the readout; gains `readout`.
 * @param {foundry.canvas.placeables.Token} token
 * @param {number} anchorY  The text's vertical anchor: 0 hangs it below its position, 1 stands it above.
 * @returns {PIXI.Text} The readout text, its position and lines left to the caller.
 */
export function readoutTextOn(holder, token, anchorY) {
  const held = holder.readout;
  if (held && !held.destroyed) return held;
  const ui = canvas.dimensions?.uiScale ?? 1;
  const Text = foundry.canvas.containers.PreciseText;
  const text = holder.addChild(
    new Text("", {
      fontFamily: "Signika, sans-serif",
      fontSize: 14,
      fill: 0xFF_FF_FF,
      stroke: 0x00_00_00,
      strokeThickness: 4,
      align: "center",
      wordWrap: true,
      wordWrapWidth: Math.max((token.w * READOUT_WIDTH_IN_TOKENS) / ui, READOUT_MIN_WIDTH),
    }),
  );
  text.scale.set(ui, ui);
  text.anchor.set(CENTRED, anchorY);
  text.eventMode = "none";
  holder.readout = text;
  return text;
}

/**
 * Take a holder's readout away.
 * @param {ReadoutHolder} holder
 */
export function hideReadout(holder) {
  if (holder.readout && !holder.readout.destroyed) holder.readout.destroy();
  holder.readout = null;
}
