// @ts-check
/* global game, canvas, Hooks, PIXI, foundry, CONST */
/**
 * The glyph on a body inside a reach (canvas 4, board 4c, "on the map"): one
 * small ring on the token, drawn per client, with core's `icons/svg/aura.svg`,
 * and a readout over the token while it is hovered that carries the line the
 * "In reach of" strip carries for each reach.
 *
 * **One owner, on hooks alone.** The glyph is a named child of the token
 * (`REACH_GLYPH_NAME`) holding a backing, the icon sprite and the readout. It
 * rides the token, so fog and a hidden token hide it, and it is never a child
 * of core's `token.effects` (core clears that container on its own redraws) and
 * never an ActiveEffect's `showIcon` (core draws that for every seat). It is
 * found by name on each refresh and never held by document id: a drag preview
 * is a second Token with the same id, and core destroys a token's children on a
 * redraw. Nothing is written to any document and no core method is wrapped.
 *
 * **Who is shown it** is `shownReaches` over the Regions the token stands in:
 * the Region document's own `visibility`. A reach with `showReach` ticked is
 * made visible to everyone (`aura-reach.mjs`), so a Player seat sees its glyph;
 * any other reach's glyph is the Gamemaster's. The rows are read for the seat
 * after that filter, so a nearest engaged bearer the seat is not shown never
 * hides a farther one it is.
 *
 * **Where it sits.** The middle of the token's right edge at the size of core's
 * effect icons (`glyphSlot`): core lays its own icons from the top left, down
 * and then rightward, and the bars run along the top and bottom. The readout
 * stands above the token, since the not-to-scale mark's readout takes the strip
 * under the nameplate.
 *
 * **When it is worked out.** Membership changes on document writes, so a
 * debounced pass over the viewed scene answers a token's move, resize, hidden
 * flag or `_regions` change, a Region's or a Region behavior's making, change
 * or removal, an actor's or an effect's change (a reach's filter reads them),
 * and `canvasReady`. A token refresh only re-adds a glyph after a redraw and
 * moves it with the size. A scene with no aura Region costs one scan of its
 * Regions and draws nothing.
 */

import { AURA_BEHAVIOR_TYPE, MODULE_ID } from "./constants.mjs";
import { reachLineOf, reachRowsOn } from "./item-run-strip.mjs";
import { hideReadout, readoutTextOn } from "./token-readout.mjs";
import { GLYPH_ICON, REACH_GLYPH_NAME, changesMembership, glyphKey, glyphSlot, shownReaches } from "./reach-glyph-logic.mjs";

export { REACH_GLYPH_NAME };

/** @typedef {foundry.canvas.placeables.Token} PlacedToken */
/** @typedef {import("./token-readout.mjs").ReadoutHolder} ReadoutHolder */
/** @typedef {ReadoutHolder & {bg: PIXI.Graphics, icon: PIXI.Sprite, acksKey?: string, acksReaches?: string[]}} Glyph The glyph child of a token, with the parts it is drawn from and what it was built from. */
/** @typedef {{key: string}} ReachRow The member of a `reachRowsOn` row this file reads. */
/** @typedef {{visibility?: number, testUserPermission?: (user: unknown, level: number) => boolean}} ReachRegion */
/** @typedef {{regions?: Iterable<{behaviors?: Iterable<{type?: string}> | null}> | null}} ReachScene */

/** The milliseconds a burst of document writes is gathered for before the scene is re-worked. */
const SETTLE_MS = 120;

/** The opacity of the backing behind the glyph's icon. */
const BACKING_ALPHA = 0.4;

/** How far the readout stands above the token's top edge, in interface-scale pixels. */
const READOUT_LIFT = 2;

/** @type {PIXI.Texture | null} */
let texture = null;
let loading = false;
let reported = false;

/**
 * Run a pass, logging a failure once rather than on every refresh it recurs.
 * @param {() => void} work
 */
function guarded(work) {
  try {
    work();
  } catch (err) {
    if (reported) return;
    reported = true;
    console.error(`${MODULE_ID} | reach glyph failed`, err);
  }
}

/**
 * The seat's user, or null before the game has one.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The canvas, or undefined before Foundry has built it.
 * @returns {typeof canvas | undefined}
 */
function liveCanvas() {
  return typeof canvas === "undefined" ? undefined : canvas;
}

/**
 * Whether a placeable child is a token's reach glyph.
 * @param {PIXI.DisplayObject | null | undefined} child
 * @returns {child is Glyph}
 */
const isGlyph = (child) => child?.name === REACH_GLYPH_NAME && !child.destroyed;

/**
 * The glyph on a token, or null.
 * @param {PlacedToken | null | undefined} token
 * @returns {Glyph | null}
 */
export function glyphOf(token) {
  /** @type {PIXI.DisplayObject[] | null | undefined} */
  const children = token?.children;
  return children?.find(isGlyph) ?? null;
}

/**
 * Whether this seat is a Gamemaster, and whether it holds Observer permission on a Region.
 * @returns {{isGM: boolean, observes: (region: ReachRegion | null | undefined) => boolean}}
 */
function seat() {
  const user = seatUser();
  const observer = CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER;
  return { isGM: user?.isGM ?? false, observes: (region) => region?.testUserPermission?.(user, observer) === true };
}

/**
 * Whether a scene holds any Region carrying the aura behavior.
 * @param {ReachScene | null | undefined} scene
 * @returns {boolean}
 */
export function sceneHasReach(scene) {
  for (const region of scene?.regions ?? []) {
    for (const behavior of region.behaviors ?? []) if (behavior.type === AURA_BEHAVIOR_TYPE) return true;
  }
  return false;
}

/**
 * The rows of the reaches a token's body is shown by this seat: the strip's
 * rows, read after the visibility filter.
 * @param {TokenDocument} doc
 * @returns {ReachRow[]}
 */
function rowsFor(doc) {
  return doc.actor ? /** @type {ReachRow[]} */ (reachRowsOn(doc, doc.actor, (found) => shownReaches(found, seat()))) : [];
}

/**
 * The texture a load answered, or null where it is not a plain texture.
 * @param {PIXI.Texture | PIXI.Spritesheet | null | undefined} found
 * @returns {PIXI.Texture | null}
 */
const textureOf = (found) => (found instanceof PIXI.Texture ? found : null);

/**
 * The texture, loaded once; a pass that finds it missing starts the load and runs again when it lands.
 * @returns {boolean}
 */
function textureReady() {
  if (texture) return true;
  if (loading) return false;
  loading = true;
  const known = textureOf(foundry.canvas.getTexture(GLYPH_ICON));
  if (known) {
    texture = known;
    loading = false;
    return true;
  }
  foundry.canvas
    .loadTexture(GLYPH_ICON)
    .then((tex) => {
      texture = textureOf(tex);
      if (texture) refreshAllGlyphs();
    })
    .catch(() => null)
    .finally(() => {
      loading = false;
    });
  return false;
}

/**
 * Lay the backing and the icon in the token's slot.
 * @param {Glyph} glyph
 * @param {PlacedToken} token
 * @param {number} ui  The canvas's interface scale.
 */
function layGlyph(glyph, token, ui) {
  const slot = glyphSlot({ w: token.w, h: token.h, ui });
  glyph.bg.clear().beginFill(0x000000, BACKING_ALPHA).lineStyle(ui, 0x000000).drawRoundedRect(slot.x + ui, slot.y + ui, slot.size - 2 * ui, slot.size - 2 * ui, 2 * ui);
  glyph.icon.position.set(slot.x, slot.y);
  glyph.icon.width = slot.size;
  glyph.icon.height = slot.size;
}

/**
 * A new glyph on the token: backing, icon, deaf to pointer events.
 * @param {PlacedToken} token
 * @returns {Glyph}
 */
function addGlyph(token) {
  const bg = new PIXI.Graphics();
  const icon = new PIXI.Sprite(texture ?? undefined);
  const glyph = Object.assign(new PIXI.Container(), { bg, icon });
  glyph.name = REACH_GLYPH_NAME;
  glyph.eventMode = "none";
  glyph.addChild(bg);
  glyph.addChild(icon);
  token.addChild(glyph);
  return glyph;
}

/**
 * Take the glyph, readout included, away from a token.
 * @param {Glyph | null | undefined} glyph
 */
function removeGlyph(glyph) {
  if (glyph && !glyph.destroyed) glyph.destroy({ children: true });
}

/**
 * Bring a token's glyph into line with the world: drawn, redrawn or removed.
 * Cheap where nothing changed, since a glyph is redrawn only when its key does.
 * @param {PlacedToken | null | undefined} token  The placeable.
 * @param {boolean} [reach]  Whether the token's scene holds a reach, where the caller has already scanned it; read here when omitted.
 */
export function refreshGlyph(token, reach) {
  if (!token || token.destroyed || token.isPreview) return;
  const existing = glyphOf(token);
  const doc = token.document;
  const live = liveCanvas();
  const here = Boolean(live?.ready) && doc.parent?.id === live?.scene?.id;
  if (!live || !here || !(reach ?? sceneHasReach(doc.parent))) {
    removeGlyph(existing);
    return;
  }
  if (!textureReady()) return;
  const rows = rowsFor(doc);
  if (!rows.length) {
    removeGlyph(existing);
    return;
  }
  const ui = live.dimensions?.uiScale ?? 1;
  const key = glyphKey({ w: token.w, h: token.h, ui, reachKeys: rows.map((r) => r.key) });
  if (existing?.acksKey === key) return;
  removeGlyph(existing);
  const glyph = addGlyph(token);
  layGlyph(glyph, token, ui);
  glyph.acksKey = key;
  glyph.acksReaches = rows.map((r) => r.key);
  if (token.hover) showReadout(glyph, token);
}

/** Re-work every token on the viewed scene, scanning the scene's Regions once for the pass. */
export function refreshAllGlyphs() {
  const live = liveCanvas();
  if (!live?.ready) return;
  const reach = sceneHasReach(live.scene);
  for (const token of live.tokens.placeables) {
    guarded(() => {
      refreshGlyph(token, reach);
    });
  }
}

/* -------------------------------------------- */
/*  The hover readout                           */
/* -------------------------------------------- */

/**
 * The readout's lines for a token: one per row, the state added for the Gamemaster and the body's owner.
 * @param {PlacedToken} token
 * @returns {string[]}
 */
function readoutLines(token) {
  const rows = rowsFor(token.document);
  const withTag = Boolean(seatUser()?.isGM) || token.document.isOwner;
  return rows.map((row) => reachLineOf(row, { withTag }));
}

/**
 * Put the readout over the token, building its text on first use.
 * @param {Glyph} glyph
 * @param {PlacedToken} token
 */
function showReadout(glyph, token) {
  const ui = liveCanvas()?.dimensions?.uiScale ?? 1;
  const text = readoutTextOn(glyph, token, 1);
  const lines = readoutLines(token);
  if (!lines.length) {
    hideReadout(glyph);
    return;
  }
  text.text = lines.join("\n");
  text.position.set(token.w / 2, -READOUT_LIFT * ui);
}

/**
 * A token hovered or left: the readout follows the pointer.
 * @param {PlacedToken} token
 * @param {boolean} hovered
 */
export function onHover(token, hovered) {
  const glyph = glyphOf(token);
  if (!glyph) return;
  if (hovered) showReadout(glyph, token);
  else hideReadout(glyph);
}

/* -------------------------------------------- */
/*  The wiring                                  */
/* -------------------------------------------- */

/**
 * The refresh listener. A redraw re-adds the glyph core destroyed with the
 * token's children; a size change moves it. Position and state alone leave it
 * as it is, since a token refreshes on every frame of a move.
 * @param {PlacedToken} token
 * @param {{redraw?: boolean, refreshSize?: boolean} | null | undefined} flags
 */
export function onRefreshToken(token, flags) {
  if (!flags) return;
  if (flags.redraw) {
    guarded(() => {
      refreshGlyph(token);
    });
    return;
  }
  if (!flags.refreshSize) return;
  const glyph = glyphOf(token);
  if (!glyph) return;
  guarded(() => {
    const ui = liveCanvas()?.dimensions?.uiScale ?? 1;
    layGlyph(glyph, token, ui);
    glyph.acksKey = glyphKey({ w: token.w, h: token.h, ui, reachKeys: glyph.acksReaches ?? [] });
  });
}

/**
 * Register the hooks. Called once, at `init`.
 */
export function installReachGlyph() {
  const settle = foundry.utils.debounce(() => {
    guarded(refreshAllGlyphs);
  }, SETTLE_MS);
  // @ts-expect-error -- fvtt-types declares the refresh hook with the object alone; core also passes the render flags
  Hooks.on("refreshToken", onRefreshToken);
  Hooks.on("hoverToken", (token, hovered) => {
    guarded(() => {
      onHover(token, hovered);
    });
  });
  Hooks.on("canvasReady", () => {
    guarded(refreshAllGlyphs);
  });
  // A token placed inside a reach already standing fires none of the changes
  // below: its first draw works its own glyph, and the settled pass follows
  // for a membership the scene learns just after the creation.
  Hooks.on("drawToken", (token) => {
    guarded(() => {
      refreshGlyph(token);
    });
  });
  Hooks.on("createToken", settle);
  Hooks.on("updateToken", (_doc, change) => {
    if (changesMembership(change)) settle();
  });
  const settling = /** @type {const} */ (["createRegion", "updateRegion", "deleteRegion", "createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior", "updateActor", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]);
  for (const name of settling) {
    Hooks.on(name, settle);
  }
}
