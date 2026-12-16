// @ts-check
/* global Hooks */
/**
 * Core patch: a pixel read into a reused pack buffer starts from a buffer that
 * has been re-specified.
 *
 * Core's `TextureExtractor` (created only by `FogManager`, which reads the fog
 * texture back on every commit) keeps one DYNAMIC_READ pixel-pack buffer and,
 * after the first read, binds it again and calls `readPixels` into it without
 * re-specifying its storage. A browser that tracks the buffer's fence reports
 * "READ-usage buffer was written, then fenced, but written again before being
 * read back" for each such read, on hardware GPUs as well as software ones, so
 * no launch flag removes it. Re-specifying the buffer with `bufferData` at its
 * own size and usage before the read orphans the old storage: the read lands
 * in fresh storage, the pixels are the same and the read costs the same.
 *
 * Installed on `canvasInit`, on the renderer's GL context only, once per
 * context. Only a read into the bound pixel-pack buffer at offset 0 into a
 * READ-usage buffer is touched; every other call form, including a read into a
 * typed array, passes through unchanged.
 *
 * Limit: a caller that fills one pack buffer by several reads at offset 0 and
 * reads it back once would lose all but the last read's data. Core's extractor
 * reads once and reads the buffer back before the next read.
 *
 * Remove when core's reuse branch re-specifies or recreates its buffer before
 * each read.
 */

/** Contexts already patched; a context is never wrapped twice. */
const PATCHED = new WeakSet();

/** The number of arguments of the `readPixels` form that reads into a bound pack buffer. */
const PACK_READ_ARGS = 7;

/**
 * The READ usages of a buffer; a buffer a read fills is one of these.
 *
 * @param {WebGL2RenderingContext} gl
 * @returns {number[]}
 */
function readUsages(gl) {
  return [gl.STREAM_READ, gl.STATIC_READ, gl.DYNAMIC_READ];
}

/**
 * Wrap `readPixels` on a WebGL2 context. A context with no pixel-pack buffer
 * target (WebGL1) is left alone, and so is one already wrapped.
 *
 * @param {WebGL2RenderingContext | WebGLRenderingContext | null | undefined} gl
 * @returns {boolean} whether this call wrapped it
 */
export function orphanPackBuffer(gl) {
  if (!gl || PATCHED.has(gl) || typeof gl.readPixels !== "function") return false;
  if (!("PIXEL_PACK_BUFFER" in gl) || !("PIXEL_PACK_BUFFER_BINDING" in gl)) return false;
  PATCHED.add(gl);
  const ctx = gl;
  const original = ctx.readPixels;
  /**
   * The wrapper: a pack-buffer read re-specifies its buffer first, every other call passes through.
   *
   * @param {unknown[]} args
   */
  function readPixels(...args) {
    if (args.length === PACK_READ_ARGS && args[6] === 0 && ctx.getParameter(ctx.PIXEL_PACK_BUFFER_BINDING)) {
      const usage = Number(ctx.getBufferParameter(ctx.PIXEL_PACK_BUFFER, ctx.BUFFER_USAGE));
      if (readUsages(ctx).includes(usage)) {
        ctx.bufferData(ctx.PIXEL_PACK_BUFFER, Number(ctx.getBufferParameter(ctx.PIXEL_PACK_BUFFER, ctx.BUFFER_SIZE)), usage);
      }
    }
    Reflect.apply(original, gl, args);
  }
  ctx.readPixels = /** @type {typeof original} */ (readPixels);
  return true;
}

/** Install at `init`: the renderer's context is patched when a canvas initializes. */
export function installPackBufferOrphan() {
  Hooks.on("canvasInit", () => {
    const renderer = canvas.app?.renderer;
    if (renderer instanceof PIXI.Renderer) orphanPackBuffer(renderer.gl);
  });
}
