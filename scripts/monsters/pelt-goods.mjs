// @ts-check
/* global ChatMessage, Roll */
/**
 * What a pelt is made into (MM 368): the press on a pelt's own item sheet. A
 * click throws the worth of one good for the pelt and posts it beside the pelts
 * it takes, its weight and the labor left to pay; a right click opens the good,
 * the pelts and the worth first, and saving there makes it: the pelts are spent
 * and the good stands on the same sheet. The arithmetic is `goodFrom`.
 */
import { MODULE_ID } from "./constants.mjs";
import { bodySet } from "./body-facts.mjs";
import { goodFrom } from "../lib/body-worth.mjs";
import { gpText, stoneLabel } from "../lib/figure-text.mjs";
import { bodyTables, harvestCite } from "../lib/harvest.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { quantityOf, takeFromCount } from "../lib/storage-logic.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { el, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {import("../lib/body-worth.mjs").GoodRow} GoodRow */
/** @typedef {{createEmbeddedDocuments: (type: "Item", data: never) => Promise<unknown>}} Holder */
/** @typedef {{name: string, parent: Holder|null, system: {cost?: number, weight6?: number}, flags?: Record<string, {bodyPart?: {kind?: string}}|undefined>}} Pelt */
/** @typedef {{good: GoodRow, pelts: number, sixths: number, gp: number, labor: number}} Made */

/** The class that marks the goods' group on a sheet. */
export const GOODS_CLASS = "acks-extras-pelt-goods";

const GOODS_PREFIX = "ACKS-MONSTERS.goods";
const loc = makeLoc(GOODS_PREFIX);

/**
 * Whether an item is a pelt taken off a body.
 * @param {unknown} item
 * @returns {boolean}
 */
export const isPelt = (item) => /** @type {Pelt|null} */ (item)?.flags?.[MODULE_ID]?.bodyPart?.kind === "pelt";

/**
 * One good made of this pelt, at a worth given for the whole good.
 * @param {Pelt} pelt
 * @param {GoodRow} good
 * @param {number} pelts
 * @param {number} gp
 * @returns {Made}
 */
function madeOf({ system }, good, pelts, gp) {
  const { sixths } = goodFrom(good, system.weight6 ?? 1);
  return { good, pelts, sixths, gp, labor: Math.max(0, gp - pelts * (system.cost ?? 0)) };
}

/**
 * Post one good worked out.
 * @param {Pelt} pelt
 * @param {Made} made
 * @param {Roll[]} rolls
 * @param {string} [ended] what became of it
 */
async function post(pelt, { good, pelts, sixths, gp, labor }, rolls, ended = "") {
  const rows = [
    { name: loc("worth"), total: `${gpText(gp)} gp` },
    { name: loc("pelts"), detail: loc("peltsEach", { gp: gpText(pelt.system.cost ?? 0) }), total: String(pelts) },
    { name: loc("weight"), total: loc("stone", { stone: stoneLabel(sixths) }) },
    { name: loc("labor"), detail: loc("laborHow"), total: `${gpText(labor)} gp` },
  ];
  const content = renderRollCard({ title: good.name, subtitle: pelt.name, sections: [{ rows }], lines: [ended, harvestCite("goods") ?? ""].filter(Boolean) });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (pelt.parent) }), rolls }));
}

/**
 * Make the good: the pelts leave the stack and the good stands beside it.
 * @param {Pelt} pelt
 * @param {Made} made
 * @param {Roll[]} rolls
 */
async function make(pelt, made, rolls) {
  if (!pelt.parent || (quantityOf(pelt)?.value ?? 0) < made.pelts) {
    notifyGuidance("warn", loc("tooFew", { n: String(made.pelts) }));
    return;
  }
  await takeFromCount(/** @type {never} */ (pelt), made.pelts);
  await pelt.parent.createEmbeddedDocuments("Item", /** @type {never} */ ([{ name: loc("itemName", { pelt: pelt.name, good: made.good.name }), type: "item", system: { cost: made.gp, weight6: made.sixths } }]));
  await post(pelt, made, rolls, loc("made"));
}

/**
 * The press.
 * @param {unknown} item
 * @param {unknown} event
 * @param {string} [chosen] the good's id
 * @returns {Promise<void>}
 */
async function press(item, event, chosen = "") {
  const pelt = /** @type {Pelt} */ (item);
  const { goods } = bodyTables();
  const good = goods.find(({ id }) => id === chosen) ?? goods[0];
  if (!good) {
    notifyGuidance("warn", loc("notImported"));
    return;
  }
  const { pelts } = goodFrom(good, pelt.system.weight6 ?? 1);
  const roll = await new Roll(good.dice).evaluate();
  const gp = Math.round(roll.total * (pelt.system.cost ?? 0) * 100) / 100;
  if (!asksBoard(event)) {
    await post(pelt, madeOf(pelt, good, pelts, gp), [roll]);
    return;
  }
  const field = (/** @type {string} */ name, /** @type {number} */ value) => `<div class="form-group"><label for="goods-${name}">${esc(loc(`field.${name}`))}</label><input type="number" min="0" step="any" id="goods-${name}" name="${name}" value="${value}"></div>`;
  const said = /** @type {Made|null} */ (await askBoard({
    title: loc("title", { good: good.name, pelt: pelt.name }),
    content: `${field("pelts", pelts)}${field("gp", gp)}<p class="hint">${esc(loc("saveHint"))}</p>`,
    once: { icon: "fa-solid fa-comment", label: loc("once"), class: "acks-btn--roll" },
    read: (valueOf) => madeOf(pelt, good, Math.max(1, Math.round(numOrNull(valueOf("pelts")) ?? pelts)), numOrNull(valueOf("gp")) ?? gp),
    save: (/** @type {Made} */ made) => make(pelt, made, [roll]),
  }));
  if (said) await post(pelt, said, [roll]);
}

/** The press behind its tables' load. */
const pressGood = bodySet.command(press);

/**
 * The goods' buttons: one per good of the book, or one that says what to import.
 * @param {unknown} item
 * @returns {HTMLElement}
 */
function buttonsOf(item) {
  const goods = bodySet.inHand() ? bodyTables().goods : [];
  const row = el("div", "acks-monsters-flags__fields");
  for (const { id, name } of goods.length > 0 ? goods : [{ id: "", name: loc("work") }]) {
    const button = el("button", "acks-btn acks-btn--sm acks-btn--roll", name);
    button.setAttribute("type", "button");
    button.dataset["peltGood"] = id;
    button.dataset["tooltip"] = loc("tip");
    button.toggleAttribute("disabled", /** @type {{isOwner?: boolean}} */ (item).isOwner !== true);
    const onPress = (/** @type {Event} */ event) => {
      event.preventDefault();
      event.stopPropagation();
      void pressGood(item, event, id);
    };
    button.addEventListener("click", onPress);
    button.addEventListener("contextmenu", onPress);
    row.append(button);
  }
  return row;
}

/**
 * The goods' group of a pelt's sheet, its buttons live for an owner.
 * @param {unknown} item
 * @returns {HTMLElement}
 */
export function goodsGroup(item) {
  const box = el("div", `acks-monsters-flags ${GOODS_CLASS}`);
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", loc("head"));
  box.append(el("div", "acks-monsters-flags__head", loc("head")), buttonsOf(item));
  if (!bodySet.settled()) void bodySet.load().then(() => box.lastElementChild?.replaceWith(buttonsOf(item)));
  return box;
}
