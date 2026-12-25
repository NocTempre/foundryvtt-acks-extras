// @ts-check
/**
 * What a member can tell of a fallen creature's parts, thrown with a
 * proficiency the pages name: what the mundane ones are worth (MM 366), and
 * which are special components (MM 371). The throw, its card and its board are
 * the ability's own (`rollAbility`).
 */
import { pickOne } from "../lib/ask.mjs";
import { abilitiesNamed } from "../lib/capabilities.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { harvestFigures } from "../lib/harvest.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { seatParts, setScenePart } from "./harvest.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */
/** @typedef {import("./harvest-logic.mjs").Part} Part */
/** @typedef {"worth"|"components"} Asked */
/** @typedef {{ability: Item.Implementation, key: string, name: string, target: number}} Way One throw a member may make. */

const KNOWN_PREFIX = "ACKS-LOCATION.sceneSearch.known";
const say = makeLoc(KNOWN_PREFIX);

/** Per question: the imported record that names its proficiencies, and the throw of theirs that answers it. */
const ASKS = Object.freeze({
  worth: Object.freeze({ record: "appraise", key: "identifyNature" }),
  components: Object.freeze({ record: "identify", key: "identifyComponents" }),
});

/** The parts a question is about: the mundane ones, or the special components. */
const askedOf = (/** @type {Part[]} */ parts, /** @type {Asked} */ asked) => parts.filter((part) => !part.done && Boolean(part.body) === (asked === "worth"));

/** Which questions a body's parts leave to ask. */
export const questionsOf = (/** @type {Part[]} */ parts) => ({ worth: askedOf(parts, "worth").length > 0, components: askedOf(parts, "components").length > 0 });

/**
 * The throws a member may answer a question with, the best first. An ability that keys no throw to the question answers with its default one.
 * @param {Actor.Stored} actor
 * @param {Asked} asked
 * @param {string[]} names
 * @returns {Promise<Way[]>}
 */
async function waysOf(actor, asked, names) {
  const { rollsOf, keyOf, defaultKeyOf, throwOutcome, warmBorrowedClasses } = await import("../abilities/ability-rolls.mjs");
  await warmBorrowedClasses(actor);
  /** @type {Way[]} */
  const ways = [];
  for (const name of names) {
    const ability = /** @type {Item.Implementation|undefined} */ (abilitiesNamed(/** @type {import("../lib/capabilities.mjs").AbilityHolder} */ (/** @type {unknown} */ (actor)), name)[0]);
    const rolls = ability ? /** @type {{key?: string}[]} */ (rollsOf(ability)) : [];
    if (!ability || rolls.length === 0) continue;
    const key = rolls.some((roll) => roll.key === ASKS[asked].key) ? ASKS[asked].key : String(defaultKeyOf(ability));
    const { outcome, target } = throwOutcome(rolls.find((roll, i) => keyOf(roll, i) === key), actor, ability);
    if (outcome === "auto") ways.push({ ability, key, name: ability.name, target: 0 });
    else if (outcome === "throw" && typeof target === "number") ways.push({ ability, key, name: ability.name, target });
  }
  return ways.toSorted((a, b) => a.target - b.target);
}

/** The best way, or on a right click the one picked where there are several. */
async function wayFor(/** @type {Way[]} */ ways, /** @type {unknown} */ event) {
  if (ways.length < 2 || !asksBoard(event)) return ways[0] ?? null;
  const picked = await pickOne({ title: say("which"), label: say("which"), options: ways.map(({ key, name }) => ({ value: `${name}:${key}`, label: name })) });
  return ways.find(({ key, name }) => `${name}:${key}` === picked) ?? null;
}

/**
 * Throw for what a member can tell of a body's parts, and tell the table on a success. Judge-only.
 * @param {{formation: SceneParty, entry: SceneEntry, actor: Actor.Stored|null, asked: Asked}} args
 * @param {unknown} event a click throws the best proficiency; a right click opens its board
 * @returns {Promise<void>}
 */
export async function tellParts({ formation, entry, actor, asked }, event) {
  const names = /** @type {string[]|undefined} */ (harvestFigures(ASKS[asked].record)?.["proficiencies"]);
  if (!names || !actor) {
    notifyGuidance("warn", say(names ? "noLooker" : "notImported"));
    return;
  }
  const ways = await waysOf(actor, asked, names);
  if (ways.length === 0) {
    notifyGuidance("warn", say("noWay", { name: actor.name, list: names.join(", ") }));
    return;
  }
  const way = await wayFor(ways, event);
  if (!way) return;
  const { rollAbility } = await import("../abilities/ability-rolls.mjs");
  const answer = await rollAbility(way.ability, way.key, event instanceof Event ? { event } : {});
  if (answer?.success !== true || answer.secret) return;
  const parts = seatParts(entry, { isGM: true });
  const rows = askedOf(parts, asked).map(({ name, value }) => ({ name, total: asked === "worth" && value !== null ? `${gpText(value)} gp` : "" }));
  await postInChatMode({ content: renderRollCard({ title: say(`card.${asked}`), subtitle: actor.name, sections: [{ rows }], footnote: say(`cite.${asked}`) }), speaker: ChatMessage.getSpeaker({ actor }) });
  // The parts are listed on the players' screens once none of them is still a secret.
  if (asked === "components" || !questionsOf(parts).components) await setScenePart({ formation, key: entry.key, field: "known", value: true });
}
