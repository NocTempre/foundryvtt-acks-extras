// @ts-check
/* global PIXI, canvas */
/**
 * The screen-covering pointer catcher the canvas tools share (the battlemap's
 * calibration capture and terrain brush, and a cast's door pick): an invisible
 * sprite that swallows every canvas pointer event while a tool is armed,
 * whatever the pan and zoom. A control beneath it, core's door control among
 * them, never hears a press.
 *
 * PIXI hears `pointermove` and `pointerup` on the whole document and
 * `pointerdown` on the board alone, so the catcher is handed events made over a
 * window, the sidebar or anything else in front of the board. Every tool reads
 * them through the one guard here: a press and a move reach a tool only over
 * the board, and a release reaches it with whether it happened there.
 */

/**
 * Whether a pointer event happened over the board canvas itself rather than
 * over a window, the sidebar or any other element in front of it. Read off
 * the native event's target, which is the element under the pointer; the
 * comparison is by identity, so it holds for a board in a detached window.
 *
 * @param {{ nativeEvent?: { target: EventTarget | null } | null } | null | undefined} ev  A pointer event; one with no native event is on no board.
 * @param {HTMLCanvasElement | undefined} [board]  The board canvas; the scene's own by default.
 * @returns {boolean}
 */
export function onBoard(ev, board = canvas.app?.view) {
  return board !== undefined && ev?.nativeEvent?.target === board;
}

/**
 * Add the catcher to `container` and wire its handlers.
 *
 * @param {PIXI.Container} container  The tool's own container; the catcher is its first child.
 * @param {object} handlers
 * @param {(ev: PIXI.FederatedPointerEvent) => void} handlers.down  A press over the board.
 * @param {(ev: PIXI.FederatedPointerEvent) => void} handlers.move  A move over the board.
 * @param {(ev: PIXI.FederatedPointerEvent, over: boolean) => void} handlers.up  A release anywhere; `over` is
 *   whether it was over the board, so a stroke released over a window is told
 *   apart from one released on the map.
 * @returns {PIXI.Sprite} The catcher.
 */
export function buildPointerCatcher(container, { down, move, up }) {
  const catcher = container.addChild(new PIXI.Sprite(PIXI.Texture.WHITE));
  catcher.alpha = 0;
  catcher.eventMode = "static";
  catcher.hitArea = canvas.app?.screen ?? null;
  catcher.updateTransform = /** @this {PIXI.Sprite} */ function updateTransform() {
    const screen = canvas.app?.screen;
    if (!screen) return;
    this.width = screen.width;
    this.height = screen.height;
    this._boundsID++;
    this.transform.updateTransform(PIXI.Transform.IDENTITY);
    this.worldAlpha = this.alpha;
  };
  catcher.on("pointerdown", (/** @type {PIXI.FederatedPointerEvent} */ ev) => {
    if (onBoard(ev)) down(ev);
  });
  catcher.on("pointermove", (/** @type {PIXI.FederatedPointerEvent} */ ev) => {
    if (onBoard(ev)) move(ev);
  });
  const release = (/** @type {PIXI.FederatedPointerEvent} */ ev) => {
    up(ev, onBoard(ev));
  };
  catcher.on("pointerup", release);
  catcher.on("pointerupoutside", release);
  return catcher;
}
