// @ts-check
/* global ChatMessage */
/**
 * Strewing a bag of caltrops from its row on the Equipment tab (RR p. 157): a
 * click puts one bag on the square in front of the token, a right click asks
 * how many, where, and whether the ground hides them.
 */
import { LANG } from "./constants.mjs";
import { attackerToken } from "./attack-row.mjs";
import { isCaltrops } from "./caltrops-logic.mjs";
import { noticeCard } from "../lib/roll-card.mjs";
import { fightOf } from "../lib/actor-read.mjs";
import { facingStep, facingVector } from "../lib/facing.mjs";
import { containedIn, stackCountOf } from "../lib/item-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { pickPoint } from "../lib/point-pick.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { settled, tokenCentre, tokenSize } from "../lib/token-centre.mjs";
import { escape, judgesAndOwners, makeLoc } from "../lib/util.mjs";
import { scatter } from "../location/ground.mjs";

const SCATTER_PREFIX = `${LANG}.caltrops.scatter`;
const loc = makeLoc(SCATTER_PREFIX);

/**
 * May the viewer strew this row's goods? A bag of caltrops carried at the top
 * level, by its owner, on a character's own actor (`location/ground-logic.mjs`).
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @returns {boolean}
 */
export const canScatter = (actor, item) => actor.isOwner && !actor.isToken && isCaltrops(item.name) && !containedIn(item);

/**
 * The middle of the square a token faces.
 * @param {TokenDocument.Implementation} token
 * @returns {{sceneId: string, x: number, y: number} | null}
 */
function squareAhead(token) {
  const { parent: scene } = token;
  const ahead = facingVector(facingStep(settled(token).rotation) ?? 0);
  if (!scene?.id || !ahead) return null;
  const centre = tokenCentre(token);
  const { w, h } = tokenSize(token);
  return { sceneId: scene.id, x: centre.x + Math.sign(ahead.x) * (w + scene.grid.sizeX) / 2, y: centre.y + Math.sign(ahead.y) * (h + scene.grid.sizeY) / 2 };
}

/**
 * How the caltrops are to be strewn, as the window answers; null when it is closed.
 * @returns {Promise<{quantity: number, picks: boolean, hidden: boolean} | null>}
 */
async function askHow() {
  /** @type {import("../lib/roll-dialog.mjs").DialogField[]} */
  const fields = [
    { name: "bags", label: loc("bags"), kind: "number", value: 1 },
    { name: "square", label: loc("square"), kind: "select", value: "front", options: [{ value: "front", label: loc("front") }, { value: "pick", label: loc("pick") }] },
    { name: "hidden", label: loc("hidden"), kind: "checkbox", value: false, hint: loc("hiddenHint") },
  ];
  return askBoard({
    title: loc("title"),
    content: fields.map(fieldHtml).join(""),
    read: (valueOf) => ({ quantity: Number(valueOf("bags")), picks: valueOf("square") === "pick", hidden: valueOf("hidden") === "1" }),
    once: { icon: "fa-solid fa-arrow-down-to-line", label: loc("ok") },
    cancel: true,
  });
}

/**
 * In a fight, say what the action was spent on; what the ground hides is told
 * to its owners and the Judges alone.
 * @param {Actor.Stored} actor
 * @param {TokenDocument.Implementation | null} token
 * @param {boolean} hidden
 */
async function tellAction(actor, token, hidden) {
  if (!token || !fightOf(token)?.combat.started) return;
  const whisper = hidden ? { whisper: judgesAndOwners(/** @type {Parameters<typeof judgesAndOwners>[0]} */ (actor)) } : {};
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({ speaker: { alias: actor.name }, content: noticeCard("caltrops", `<p>${loc("action", { name: escape(actor.name) })}</p>`), ...whisper }));
}

/**
 * Strew a carried bag: one ahead on a click, as the window says on a right click.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @param {Event} event
 * @returns {Promise<void>}
 */
export async function scatterFrom(actor, item, event) {
  const how = asksBoard(event) ? await askHow() : { quantity: 1, picks: false, hidden: false };
  if (!how) return;
  const held = stackCountOf(item) ?? 1;
  if (!Number.isInteger(how.quantity) || how.quantity < 1 || how.quantity > held) {
    notifyGuidance("warn", loc("count", { held }));
    return;
  }
  const token = attackerToken(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor)));
  const at = how.picks ? await pickPoint({ text: { banner: loc("pickBanner"), tip: loc("pickTip") } }) : token && squareAhead(token);
  if (!at) {
    if (!how.picks) notifyGuidance("warn", loc("noToken", { name: actor.name }));
    return;
  }
  const made = await scatter(actor, item, { sceneId: at.sceneId ?? "", point: { x: at.x, y: at.y }, quantity: how.quantity, hidden: how.hidden });
  if (made.ok) await tellAction(actor, token, how.hidden);
}
