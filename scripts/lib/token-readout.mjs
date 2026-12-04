/* global canvas, PIXI */
/**
 * The hover readout a canvas child of a token carries: one outlined text, built
 * on first use and held on its owner as `readout`. A caller lays the text where
 * its own mark wants it (over the token, or under its nameplate) and sets its
 * lines; `hideReadout` takes it away.
 */

/**
 * The readout text a holder carries, built when it has none or its last was
 * destroyed. Rasterized at a fixed size and doubled resolution, then scaled by
 * the canvas's uiScale, as core draws a nameplate: text rasterized at the
 * scaled size is a few pixels tall on a small grid and smears when zoomed.
 * @param {PIXI.Container} holder  The child of the token that owns the readout; gains `readout`.
 * @param {Token} token
 * @param {number} anchorY  The text's vertical anchor: 0 hangs it below its position, 1 stands it above.
 * @returns {PIXI.Text} The readout text, its position and lines left to the caller.
 */
export function readoutTextOn(holder, token, anchorY) {
  let text = holder.readout;
  if (text && !text.destroyed) return text;
  const ui = canvas.dimensions?.uiScale ?? 1;
  const Text = globalThis.foundry?.canvas?.containers?.PreciseText ?? PIXI.Text;
  text = holder.addChild(
    new Text("", {
      fontFamily: "Signika, sans-serif",
      fontSize: 14,
      fill: 0xffffff,
      stroke: 0x000000,
      strokeThickness: 4,
      align: "center",
      wordWrap: true,
      wordWrapWidth: Math.max((token.w * 3) / ui, 240),
    }),
  );
  text.scale?.set(ui, ui);
  text.anchor.set(0.5, anchorY);
  text.eventMode = "none";
  holder.readout = text;
  return text;
}

/** Take a holder's readout away. */
export function hideReadout(holder) {
  if (holder.readout && !holder.readout.destroyed) holder.readout.destroy();
  holder.readout = null;
}
