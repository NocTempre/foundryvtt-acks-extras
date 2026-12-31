// @ts-check
/* global game, foundry, Hooks, PIXI */
/**
 * The Trade routes map mode: every route along its drawn way on the Judge's
 * map, the traders beside each stretch, and a press on a line to pick it. It
 * draws what the trade routes window draws (`engine/route-map.mjs`).
 */
import { mapView, refreshMapView, registerMapMode } from "../battlemap/map-modes.mjs";
import { paintedMode } from "../battlemap/painted-mode.mjs";
import { citeOf } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { segmentDistance } from "../lib/wall-geometry.mjs";
import { legendOf } from "./apps/route-pane.mjs";
import { routeRanges } from "./apps/routes-view.mjs";
import { openTradeRoutes } from "./apps/routes-window.mjs";
import { LANG, MODULE_ID } from "./constants.mjs";
import { drawable, layRoutes, steadyRoutes } from "./engine/route-map.mjs";
import { tradeRoutes } from "./engine/trade-routes.mjs";
import { marketSets } from "./rules.mjs";

/** @typedef {import("./rules/route-line.mjs").Point} Point */
/** @typedef {import("./engine/route-map.mjs").Line} Line */

const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);
const MODE = "tradeRoutes";
/** What a line's range is read off. */
const rangeOfTrade = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["rangeOfTrade"]);

/** The design system's ink, paper, burgundy and careful orange, as the canvas takes a color. */
const COLOR = Object.freeze({ ink: 0x23_1F_20, paper: 0xFF_FF_FF, picked: 0x62_07_30, far: 0xA3_4A_00 });
/** Widths and sizes, as parts of a grid cell: a line, a picked one, the paper round it, a badge, a portrait and a dot's gap. */
const SIZE = Object.freeze({ line: 0.07, picked: 0.1, edge: 0.06, badge: 0.2, face: 0.4, dot: 0.2, text: 0.2, half: 0.5, halo: 0.25, bank: 0.33, foot: 0.8, above: 1.4 });

/** The route picked on the map. */
let picked = "";

/** @type {(g: PIXI.Graphics, points: Point[], style: {width: number, color: number}) => void} */
function trace(g, points, { width, color }) {
  g.lineStyle(/** @type {never} */ ({ width, color, cap: "round", join: "round" }));
  for (const [i, { x, y }] of points.entries()) {
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
}

/** @type {(g: PIXI.Graphics, points: Point[], o: {gap: number, radius: number, color: number}) => void} a dotted line, for a way that is not drawn on the map */
function dots(g, [from, to], { gap, radius, color }) {
  if (!from || !to) return;
  const count = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / gap));
  g.lineStyle(0).beginFill(color);
  for (let i = 0; i <= count; i++) g.drawCircle(from.x + (to.x - from.x) * i / count, from.y + (to.y - from.y) * i / count, radius);
  g.endFill();
}

/** @type {(text: string, o: {x: number, y: number, size: number, color: number}) => PIXI.Text} */
function words(text, { x, y, size, color }) {
  const style = foundry.canvas.containers.PreciseText.getTextStyle({ fontSize: size, fill: color, stroke: COLOR.paper, strokeThickness: size * SIZE.halo });
  const label = new foundry.canvas.containers.PreciseText(text, style);
  label.anchor.set(SIZE.half, SIZE.half);
  label.position.set(x, y);
  label.eventMode = "none";
  return label;
}

/** @type {(points: Point[], reach: number) => {contains: (x: number, y: number) => boolean}} where a press is on a line: PIXI hears one on a filled shape alone, and a line has no fill */
const alongLine = (points, reach) => ({
  contains: (x, y) => points.some((to, at) => {
    const from = points[at - 1];
    return from !== undefined && segmentDistance([x, y, x, y], [from.x, from.y, to.x, to.y]) <= reach;
  }),
});

/**
 * One line, which a press picks.
 * @param {Line} line
 * @param {number} size a grid cell
 */
function drawLine(line, size) {
  const g = new PIXI.Graphics();
  const width = size * (line.picked ? SIZE.picked : SIZE.line);
  const color = line.picked ? COLOR.picked : COLOR.ink;
  trace(g, line.points, { width: width + size * SIZE.edge * 2, color: COLOR.paper });
  if (line.drawn) trace(g, line.points, { width, color });
  else dots(g, line.points, { gap: size * SIZE.dot, radius: width / 2, color });
  if (line.water && line.drawn) trace(g, line.points, { width: width * SIZE.bank, color: COLOR.paper });
  if (line.far) {
    const { middle: { x, y } } = line;
    const r = size * SIZE.badge;
    g.lineStyle(size * SIZE.edge / 2, COLOR.paper).beginFill(COLOR.far).drawPolygon([x, y - r, x + r, y + r * SIZE.foot, x - r, y + r * SIZE.foot]).endFill();
  }
  g.hitArea = alongLine(line.points, size * SIZE.badge);
  g.eventMode = "static";
  g.cursor = "pointer";
  g.on("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    picked = line.key;
    refreshMapView();
  });
  return g;
}

/**
 * Draw every route of the scene.
 * @param {PIXI.Container} container
 * @param {Scene} scene
 */
function paint(container, scene) {
  const { lines, stretches, marks } = layRoutes(scene, { routes: drawable(tradeRoutes().filter(({ id, through }) => !through || id === picked)), steadies: steadyRoutes(), picked });
  const { size } = /** @type {{size: number}} */ (/** @type {unknown} */ (scene.grid));
  for (const line of lines) container.addChild(drawLine(line, size));
  for (const { middle, miles, kept, steady, picked: on } of lines) {
    if (!steady) container.addChild(words(loc(kept ? "milesByHand" : "miles", { miles }), { x: middle.x, y: middle.y - size * SIZE.badge * SIZE.above, size: size * SIZE.text, color: on ? COLOR.picked : COLOR.ink }));
  }
  const face = size * SIZE.face;
  for (const { middle, beside, traders, picked: on } of stretches) {
    const row = container.addChild(new PIXI.Container());
    row.eventMode = "none";
    row.position.set(middle.x + beside.x * (face * traders.length / 2 + size * SIZE.badge) - face * traders.length / 2, middle.y + beside.y * (face / 2 + size * SIZE.badge) - face / 2);
    row.addChild(new PIXI.Graphics()).lineStyle(size * SIZE.edge / 2, on ? COLOR.picked : COLOR.ink).drawRect(0, 0, face * traders.length, face);
    for (const [at, { img }] of traders.entries()) {
      void foundry.canvas.loadTexture(img).then((texture) => {
        if (!texture || row.destroyed) return;
        const sprite = new PIXI.Sprite(/** @type {PIXI.Texture} */ (texture));
        sprite.position.set(at * face, 0);
        sprite.width = face;
        sprite.height = face;
        row.addChildAt(sprite, 0);
      });
    }
  }
  for (const { cls, point: { x, y }, picked: on } of marks) {
    const badge = container.addChild(new PIXI.Graphics());
    badge.eventMode = "none";
    badge.lineStyle(size * SIZE.edge / 2, on ? COLOR.paper : COLOR.ink).beginFill(on ? COLOR.picked : COLOR.paper).drawCircle(x, y - size / 2, size * SIZE.badge).endFill();
    container.addChild(words(cls, { x, y: y - size / 2, size: size * SIZE.text, color: on ? COLOR.paper : COLOR.ink }));
  }
}

/** The picked route in the Map modes window. */
function panel() {
  const route = tradeRoutes().find(({ id }) => id === picked);
  const steady = steadyRoutes().find(({ key }) => key === picked);
  const [one, two] = route ? [route.owner, route.other] : steady?.ends ?? [];
  return {
    template: `modules/${MODULE_ID}/templates/markets/routes/panel.hbs`, legend: legendOf(), name: one && two ? loc("between", { from: one.name, to: two.name }) : "",
    miles: route ? loc("miles", { miles: route.miles }) : steady?.trader.name ?? "", kept: route?.kept ?? false, ranges: route ? routeRanges(route) : [], cite: route ? citeOf("demand", "tradeRouteProse") : "",
  };
}

/** @type {(key: string) => string} the window's page for what is picked on the map */
function pageOf(key) {
  if (tradeRoutes().some(({ id }) => id === key)) return "demand";
  return steadyRoutes().some((route) => route.key === key) ? "steady" : "all";
}

/** Register the mode, and draw it again when what it shows changes. */
export function installRoutesMode() {
  registerMapMode(paintedMode({
    key: MODE, label: `${ROUTES_PREFIX}.title`, rules: rangeOfTrade, paint, panel,
    act: (/** @type {string} */ act) => (act === "new" ? openTradeRoutes({ page: act }) : openTradeRoutes({ page: pageOf(picked), route: picked })),
  }));
  const later = foundry.utils.debounce(() => {
    refreshMapView();
  }, 100);
  for (const hook of ["updateActor", "deleteActor", "createItem", "updateItem", "deleteItem", "createToken", "updateToken", "deleteToken", "createWall", "updateWall", "deleteWall"]) {
    Hooks.on(/** @type {Hooks.HookName} */ (hook), () => {
      if (game.user.isGM && mapView().mode === MODE) later();
    });
  }
  // A market's range is read off an imported page, which may land after the first draw.
  Hooks.once("ready", () => {
    rangeOfTrade.load().then(() => {
      if (mapView().mode === MODE) refreshMapView();
    }).catch(console.error);
  });
}
