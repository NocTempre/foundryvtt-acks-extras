// @ts-check
/**
 * Drawing the venom of a fallen creature (MM 370): the throw is Animal
 * Husbandry's own, and a success puts one dose with the scene's loot. The dose
 * is the imported poison its name fits, else one made of the creature's own.
 */
import { rowFor } from "../lib/body-worth.mjs";
import { abilitiesNamed } from "../lib/capabilities.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { makeLoc } from "../lib/util.mjs";
import { creatureOf } from "../monsters/body-facts.mjs";
import { takeDose, venomOf } from "./harvest.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */
/** @typedef {import("./constants.mjs").Answer} Answer */
/** @typedef {{name: string, flags?: Record<string, {poison?: {forage?: number|null}}|undefined>, toObject: () => object}} DoseItem */

const VENOM_PREFIX = "ACKS-LOCATION.sceneSearch.venom";
const say = makeLoc(VENOM_PREFIX);

/** The trade that draws a venom, and its throw for it. */
const TRADE = Object.freeze({ name: "Animal Husbandry", key: "extractVenom" });

/** The ages that have too little venom to draw. */
const VENOMLESS = Object.freeze(["baby", "juvenile"]);

/**
 * Whether a poison is told by the creature's own word after its family's, with one more before it: a
 * name of two words is the common one of its kind.
 * @param {string} poison
 * @param {string} creature
 */
function namesKind(poison, creature) {
  const [, kind = ""] = creature.toLowerCase().split(/,\s*/u, 2);
  const words = poison.toLowerCase().split(/\s+/u);
  return words.length === 2 && words[1] === kind;
}

/**
 * The dose a creature yields.
 * @param {NonNullable<ReturnType<typeof venomOf>>} venom
 * @returns {unknown} an Item, the world's own or one made for this
 */
function doseOf({ actor, poison: carried }) {
  const creature = creatureOf(/** @type {never} */ (actor));
  const doses = /** @type {DoseItem[]} */ (/** @type {unknown} */ (game.items.contents)).flatMap((item) => {
    const poison = item.flags?.[MODULE_ID]?.poison;
    return poison && (poison.forage ?? null) === null ? item.name.replace(/\s+\S+$/u, "").split(",").map((name) => ({ id: "", name: name.trim(), item })) : [];
  });
  const best = rowFor(doses, creature) ?? doses.find(({ name }) => namesKind(name, creature.name)) ?? null;
  const held = doses.find((dose) => dose === best);
  if (held) return held.item;
  const poison = { ...carried, source: creature.name };
  return Item.implementation.fromSource(/** @type {never} */ ({ name: say("dose", { name: creature.name }), type: "item", flags: { [MODULE_ID]: { poison } } }));
}

/**
 * Throw to draw a body's venom. Judge-only.
 * @param {{formation: SceneParty, entry: SceneEntry, actor: Actor.Stored|null}} args
 * @param {unknown} event a right click opens the throw's board
 * @returns {Promise<Answer|null>} null where nothing was drawn
 */
export async function drawVenom({ formation, entry, actor }, event) {
  const venom = venomOf(entry);
  if (!venom) return null;
  const refuse = (/** @type {string} */ key, data = {}) => {
    notifyGuidance("warn", say(key, data));
    return null;
  };
  if (!actor) return refuse("noLooker");
  if (VENOMLESS.includes(creatureOf(/** @type {never} */ (venom.actor)).age)) return refuse("young");
  const { rollsOf, rollAbility } = await import("../abilities/ability-rolls.mjs");
  const held = /** @type {Item.Implementation[]} */ (/** @type {unknown} */ (abilitiesNamed(/** @type {import("../lib/capabilities.mjs").AbilityHolder} */ (/** @type {unknown} */ (actor)), TRADE.name)));
  const ability = held.find((item) => /** @type {{key?: string}[]} */ (rollsOf(item)).some((roll) => roll.key === TRADE.key));
  if (!ability) return refuse("noTrade", { name: actor.name, trade: TRADE.name });
  const answer = await rollAbility(ability, TRADE.key, event instanceof Event ? { event } : {});
  return answer?.success === true ? takeDose({ formation, key: entry.key, actor: /** @type {never} */ (actor), dose: doseOf(venom) }) : null;
}
