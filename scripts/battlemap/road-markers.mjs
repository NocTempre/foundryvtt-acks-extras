/* global game, canvas, ui, Hooks, PIXI, foundry */
/**
 * Seeing the streets and the water you drew: a GM-only, presentation-only
 * overlay drawing the road network over the map — tinted by surface, dashed
 * where the road is an alley — and the water lines, blue, dashed where a boat
 * cannot follow one. Decides nothing; the party's movement is measured off
 * the walls whether or not this ever draws. Drawn only while the Judge is
 * working the map (the Walls control, or the battlemap's own group), never
 * as a permanent overlay, and never in the Map modes window's handout view.
 */
import { MODULE_ID, CONTROL_GROUP } from "./constants.mjs";
import { roadWallsOf, wallRoad } from "./roads.mjs";
import { waterWallsOf, wallWater } from "./water.mjs";
import { mapView } from "./map-modes.mjs";

/**
 * Road tints by surface. Presentation, not rules — an imported surface nobody
 * shipped a colour for draws as an earthen road.
 */
export const ROAD_TINT = Object.freeze({ earth: 0x8A_6A_44, gravel: 0xA8_A0_94, paved: 0xD8_D2_C6 });

/** Water tints by kind. Presentation, ours. */
export const WATER_TINT = Object.freeze({ river: 0x3F_7F_B5, coast: 0x2C_5A_85 });

/**
 * The controls whose tools work the map, and so want the streets visible.
 * Named from the constant, never spelled out — a literal here that drifted
 * from the control's key would leave the overlay silently never drawing.
 */
const DRAW_CONTROLS = Object.freeze(["walls", CONTROL_GROUP]);

/** Is this client, right now, laying out a map, and not showing it as a handout? */
const drawingMap = () => Boolean(game.user?.isGM) && DRAW_CONTROLS.includes(ui.controls?.control?.name) && !mapView().handout;

let layer = null;

/** The container the road overlay lives in, created on first use. */
function roadLayer() {
  if (layer && !layer.destroyed) return layer;
  layer = new PIXI.Container();
  layer.name = `${MODULE_ID}-road-markers`;
  // `none`: this is a drawing, and it must never take a click meant for the
  // wall underneath it — which is the one thing the Judge is reaching for.
  layer.eventMode = "none";
  canvas.controls.addChild(layer);
  return layer;
}

let dashShader = null;

/**
 * Draw one segment, dashed or solid, in `g`'s current style.
 *
 * Core's own dash shader cuts the line into dashes by how far along it a pixel
 * is, so a dashed segment is one `lineTo`. An alley wants a dash: a tint alone
 * is a colour difference a Judge has to remember, where a dashed line reads as
 * "narrow" at a glance.
 */
function segment(g, [x1, y1, x2, y2], { width, tint, dash }) {
  const style = { width, color: tint, alpha: 0.85 };
  if (dash) style.shader = dashShader ??= new foundry.canvas.rendering.shaders.DashLineShader({ dash: 12, gap: 8 });
  g.lineStyle(style);
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
}

/** Redraw the overlay from the scene's road walls. */
export function refreshRoadMarkers() {
  if (!canvas?.ready) return;
  const container = roadLayer();
  container.removeChildren().forEach((c) => c.destroy({ children: true }));
  const scene = canvas.scene;
  if (!scene || !drawingMap()) return;

  const g = container.addChild(new PIXI.Graphics());
  for (const wall of roadWallsOf(scene)) {
    const road = wallRoad(wall);
    const alley = road.street === "alley";
    segment(g, wall.c, { width: alley ? 4 : 7, tint: ROAD_TINT[road.surface] ?? ROAD_TINT.earth, dash: alley });
  }
  for (const wall of waterWallsOf(scene)) {
    const water = wallWater(wall);
    segment(g, wall.c, { width: 6, tint: WATER_TINT[water.kind] ?? WATER_TINT.river, dash: !water.navigable });
  }
}

/** Redraw whenever the scene, its walls, or the active control change. */
export function installRoadMarkers() {
  const redraw = () => {
    try {
      refreshRoadMarkers();
    } catch (error) {
      console.error(`${MODULE_ID} | road markers failed`, error);
    }
  };
  Hooks.on("canvasReady", redraw);
  // Switching scene control takes the Judge into or out of map-drawing mode,
  // which is what decides whether the overlay is drawn at all.
  Hooks.on("renderSceneControls", redraw);
  // The Map modes window's handout switch hides this overlay too.
  Hooks.on("acksExtrasMapView", redraw);
  for (const hook of ["createWall", "updateWall", "deleteWall"]) Hooks.on(hook, redraw);
}
