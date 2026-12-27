// @ts-check
/* global canvas, foundry, game, Hooks, PIXI */
/**
 * What a skirmish draws on its map: the ground each platoon stands on, its name
 * and whether it is disordered, on its standard-bearer; and, while a side's
 * orders are open, a heavier line about the platoon picked and the ring its
 * commander's voice reaches.
 */
import { unswitched } from "../lib/automations.mjs";
import { makeLoc } from "../lib/util.mjs";
import { MODULE_ID, SKIRMISH_PREFIX } from "./constants.mjs";
import { sceneFeetPerPixel } from "../lib/distance-units.mjs";
import { isFight } from "./fight.mjs";
import { platoonOf, sideNow } from "./skirmish.mjs";
import { groundOf, markOf, sceneOf, tokenOfPerson } from "./skirmish-ground.mjs";
import { STEADFAST, onMap } from "./skirmish-logic.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {{fight: string, side: import("./skirmish.mjs").SideKey, platoon: string}} Picked */
/** @typedef {foundry.canvas.placeables.Token} Placed */

const say = makeLoc(SKIRMISH_PREFIX);
const NAME = `${MODULE_ID}-skirmish-mark`;
/** The style board's ink for what a window is about, and the plain one, as the map draws them. */
const INKS = Object.freeze({ picked: "--acks-spot", plain: "--acks-ink" });
const LINE = Object.freeze({ picked: 5, plain: 2 });
const RING_ALPHA = 0.6;
const HALF = 0.5;
/** What lies between a line and the words under it, in pixels. */
const GAP = 4;

/** @type {Picked | null} what the open orders are about */
let picked = null;

/** An ink of the style board as a canvas color. */
const inkOf = (/** @type {keyof typeof INKS} */ key) => {
  const probe = document.querySelector(".acks-extras") ?? document.body;
  return Number(foundry.utils.Color.fromString(getComputedStyle(probe).getPropertyValue(INKS[key]).trim() || "#000000"));
};

/** The mark a token carries, or a new one under its other children. */
function holderOn(/** @type {Placed} */ token) {
  const own = token.children.find(({ name }) => name === NAME);
  if (own instanceof PIXI.Graphics) return own;
  const mark = new PIXI.Graphics();
  token.addChildAt(mark, 0);
  mark.name = NAME;
  mark.eventMode = "none";
  return mark;
}

/** A line of words beside the ground. */
function write(/** @type {PIXI.Graphics} */ mark, /** @type {string} */ words, /** @type {{x: number, y: number}} */ at) {
  const ui = canvas.dimensions?.uiScale ?? 1;
  const text = mark.addChild(new foundry.canvas.containers.PreciseText(words, { fontFamily: "Signika, sans-serif", fontSize: 18, fill: 0xFF_FF_FF, stroke: 0x00_00_00, strokeThickness: 4, align: "center" }));
  text.scale.set(ui, ui);
  text.anchor.set(HALF, 0);
  text.position.set(at.x, at.y);
}

/** The words a seat reads beside a platoon: nobody but the Judge is told what those met are called before they are shown. */
function wordsFor(/** @type {FightItem} */ item, /** @type {import("./fight-logic.mjs").Platoon} */ unit) {
  const known = game.user.isGM || !unit.foeId || item.system.foes.some(({ id, shown }) => id === unit.foeId && shown);
  return [known ? unit.name : "", unit.states.includes("disordered") ? say("disordered") : "", unit.states.includes(STEADFAST) ? say("steadfast") : ""].filter(Boolean).join("\n");
}

/** Draw a platoon's ground about its standard-bearer, in the token's own pixels. */
function drawGround(/** @type {PIXI.Graphics} */ mark, /** @type {Placed} */ token, /** @type {FightItem} */ item, /** @type {import("./fight-logic.mjs").Platoon} */ unit) {
  const { front, depth } = groundOf(unit);
  const pixels = 1 / sceneFeetPerPixel(/** @type {never} */ (canvas.scene));
  const ui = canvas.dimensions?.uiScale ?? 1;
  const middle = { x: token.w / 2, y: token.h / 2 };
  const corners = [[-front / 2, 0], [front / 2, 0], [front / 2, depth], [-front / 2, depth]].map(([x = 0, y = 0]) => onMap(middle, token.document.rotation, { x, y }, pixels));
  const key = picked?.platoon === unit.id ? "picked" : "plain";
  mark.lineStyle({ width: LINE[key] * ui, color: inkOf(key), alignment: 0.5 }).drawPolygon(corners.flatMap(({ x, y }) => [x, y]));
  const words = wordsFor(item, unit);
  if (words) write(mark, words, { x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length, y: Math.max(...corners.map(({ y }) => y)) + GAP * ui });
}

/** Draw how far the commander whose orders are open is heard. */
function drawReach(/** @type {PIXI.Graphics} */ mark, /** @type {Placed} */ token, /** @type {FightItem} */ item) {
  const { commander, reach } = sideNow(item.system, picked?.side ?? "ours");
  if (reach.value === null) return;
  const radius = reach.value / sceneFeetPerPixel(/** @type {never} */ (canvas.scene));
  const ui = canvas.dimensions?.uiScale ?? 1;
  mark.lineStyle({ width: LINE.plain * ui, color: inkOf("picked"), alpha: RING_ALPHA, alignment: 0.5 }).drawCircle(token.w / 2, token.h / 2, radius);
  write(mark, say("reachRing", { name: commander?.name ?? "", feet: String(reach.value) }), { x: token.w / 2, y: token.h / 2 + radius + GAP * ui });
}

/** Bring one token's mark into line with its fight. */
function refresh(/** @type {Placed} */ token) {
  const told = markOf(token.document);
  if (!told || token.isPreview || !canvas.ready) return;
  const item = /** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(told.fight)));
  const unit = item && told.role === "standard" ? platoonOf(item.system, told.platoon)?.unit : null;
  const leads = item !== undefined && picked?.fight === item.id && tokenOfPerson(item, item.system.skirmish[picked.side].commander)?.id === token.id;
  const mark = holderOn(token);
  mark.clear();
  for (const child of mark.removeChildren()) child.destroy();
  if (!item) return;
  if (unit) drawGround(mark, token, item, unit);
  if (leads) drawReach(mark, token, item);
}

/** Draw every mark of a fight again. */
function refreshAll(/** @type {FightItem | undefined} */ item) {
  if (!item || !canvas.ready || sceneOf(item)?.id !== canvas.scene?.id) return;
  for (const token of canvas.tokens.placeables) if (markOf(token.document)?.fight === item.id) refresh(/** @type {Placed} */ (token));
}

/**
 * Say which platoon the open orders are about, null once they close.
 * @param {Picked | null} now
 */
export function pickMark(now) {
  const before = picked;
  if (before?.fight === now?.fight && before?.platoon === now?.platoon && before?.side === now?.side) return;
  picked = now;
  refreshAll(/** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(now?.fight ?? before?.fight ?? ""))));
}

/** Draw the marks as the tokens and the fight change. */
export function installMarks() {
  const drawn = (/** @type {Placed} */ token, /** @type {Record<string, boolean | undefined>} */ { redraw, refreshSize, refreshRotation }) => {
    if (redraw || refreshSize || refreshRotation || token.children.every(({ name }) => name !== NAME)) refresh(token);
  };
  Hooks.on(/** @type {never} */ ("refreshToken"), /** @type {never} */ (drawn));
  Hooks.on("updateItem", unswitched((item) => {
    if (isFight(/** @type {FightItem} */ (/** @type {unknown} */ (item)))) refreshAll(/** @type {FightItem} */ (/** @type {unknown} */ (item)));
  }));
}
