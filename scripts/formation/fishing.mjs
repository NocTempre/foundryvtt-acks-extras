// @ts-check
/* global game, Roll */
/**
 * A day's fishing from a vessel lying still (RR p. 321): each member of the
 * party throws as a forager throws, everyone else aboard is thrown for
 * together, and the catch goes to each fisher's pack and to the vessel. Fish
 * feeds and is no fresh food. The throw and what it brings are imported.
 */
import { deposit, forageKeyActor, forageThrowers, postForage, savedIdOf, throwWork } from "./forage-run.mjs";
import { mayEditThrow, userOwnsMember } from "./membership.mjs";
import { seaFigure, voyageOf } from "./sea.mjs";
import { mealName, mealsOf } from "./sea-stores.mjs";
import { askThrowsUnder, asksBoard, editedThrow, isJudge, readEdits, savedChange } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";

const LANG_PREFIX = "ACKS-FORMATION.sea.fishing";
const loc = makeLoc(LANG_PREFIX);

const KIND = "fish";

/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowRow} ThrowRow */
/** @typedef {{edits: ThrowEdits, hands?: number}} FishWord `hands` how many of those aboard fish, everyone where it is absent. */
/** @typedef {{key: string, name: string, ship: import("./sea-stores.mjs").Ship, aboard: number}} Hands */
/** @typedef {{throwers: import("./forage-run.mjs").Thrower[], hands: Hands | null, target: number, feeds: number}} Water */

/**
 * Whether a voyage stands still enough to fish: at anchor, or making no way.
 * @param {Pick<import("./sea.mjs").Voyage, "sea" | "pace"> | null} voyage
 * @returns {boolean}
 */
export const mayFish = (voyage) => voyage !== null && (voyage.sea.way === "anchor" || voyage.pace.milesPerHour === 0);

/**
 * The day's fishing priced before a die is rolled, null where nobody can fish or the throw is not imported.
 * @param {unknown} formation
 * @returns {Water | null}
 */
function pricedFishing(formation) {
  const target = numOrNull(seaFigure("fishing", "target"));
  const feeds = numOrNull(seaFigure("fishing", "feeds"));
  if (!mayFish(voyageOf(formation)) || target === null || feeds === null) return null;
  const skill = numOrNull(seaFigure("fishing", "survival")) ?? 0;
  const throwers = forageThrowers(/** @type {object} */ (formation)).filter(({ eligible }) => eligible)
    .map(({ member, actor, survival }) => ({ key: `${KIND}:${member.actorId}`, name: actor.name, actor, holder: actor, target, modifier: survival ? skill : 0, proficient: survival }));
  const crew = mealsOf(formation).rows.find((row) => row.crew && row.bodies > 0);
  const hands = crew?.actor ? { key: `${KIND}:${crew.actor.id}`, name: mealName(crew), ship: crew.actor, aboard: crew.bodies } : null;
  return { throwers, hands, target, feeds };
}

/** Whether a user owns the member of a party an actor id names. */
const owns = /** @type {(formation: unknown, user: unknown, actorId: string) => boolean} */ (/** @type {unknown} */ (userOwnsMember));

/**
 * Whether a seat may change a fisher's throw: its own member's, and the crew's for a Judge.
 * @param {unknown} formation
 * @param {unknown} user
 * @returns {(key: string) => boolean}
 */
const mayEditFisher = (formation, user) => (key) => mayEditThrow(formation, user, forageKeyActor(key));

/**
 * What a Fish press is sent with: nothing on a click, and on a right click the board.
 * @param {{id: string}} formation
 * @param {unknown} event
 * @returns {Promise<FishWord | null>} null when the board was closed or saved
 */
export async function askFishing(formation, event) {
  const priced = asksBoard(event) ? pricedFishing(formation) : null;
  if (!priced) return { edits: {} };
  const { throwers, hands, target } = priced;
  const id = savedIdOf(KIND);
  /** @type {ThrowRow[]} */
  const rows = [
    ...throwers.map(({ key, name, holder, modifier }) => ({ key, name, source: "", modifier, target, holder, id })),
    ...(hands ? [{ key: hands.key, name: hands.name, source: loc("eachHand"), modifier: 0, target, holder: hands.ship, id }] : []),
  ].filter(({ key }) => mayEditFisher(formation, game.user)(key));
  /** @type {import("../lib/roll-dialog.mjs").DialogField[]} */
  const fields = hands && isJudge(game.user) ? [{ name: "hands", label: loc("hands"), kind: "number", value: hands.aboard }] : [];
  const made = await askThrowsUnder({ title: loc("title"), rows, fields });
  return made ? { edits: made.edits, ...handsSaid(made.said) } : null;
}

/**
 * The hands a board or a press names.
 * @param {unknown} said
 * @returns {{hands?: number}}
 */
function handsSaid(said) {
  const n = said !== null && typeof said === "object" ? numOrNull(Reflect.get(said, "hands")) : null;
  return n === null ? {} : { hands: Math.max(0, Math.floor(n)) };
}

/**
 * Throw for everyone else aboard at once and stow what they catch on the vessel.
 * @param {Hands} hands
 * @param {{target: number, feeds: number}} figures
 * @param {FishWord} word
 * @returns {Promise<{result: import("./forage-run.mjs").ForageResult, trace: string} | null>} null with no hands fishing
 */
async function castHands({ key, name, ship, aboard }, { target: worked, feeds }, { edits, hands }) {
  const count = Math.min(hands ?? aboard, aboard);
  if (count < 1) return null;
  const { modifier, target, changed } = editedThrow({ modifier: 0, target: worked }, edits[key] ?? null, savedChange(ship, savedIdOf(KIND)));
  const roll = await new Roll(`${count}d20`).evaluate();
  const dice = /** @type {{results: {result: number}[]}[]} */ (roll.dice).flatMap(({ results }) => results.map(({ result }) => result));
  const caught = dice.filter((natural) => natural + modifier >= Number(target)).length;
  const found = caught * feeds;
  await deposit(ship, KIND, found);
  const trace = [loc("handsTrace", { name, caught, count, target: Number(target), modifier }), changed].filter(Boolean).join(" ");
  return { result: { kind: KIND, throws: count, found, unit: "days", rolls: [], perParty: true, by: name }, trace };
}

/**
 * The Fish press: a Judge's sets everyone aboard to it, any other seat's the members it owns, since each character
 * chooses their own day. The catch is stowed and told.
 * @param {unknown} formation
 * @param {unknown} args  the press's arguments
 * @param {unknown} user
 * @returns {Promise<boolean>} false where nobody can fish today
 */
export async function pressFish(formation, args, user) {
  const priced = isJudge(game.user) ? pricedFishing(formation) : null;
  if (!priced) return false;
  const sent = args !== null && typeof args === "object" ? args : {};
  const everyone = isJudge(/** @type {never} */ (user));
  const word = { edits: readEdits(/** @type {unknown} */ (Reflect.get(sent, "edits")), mayEditFisher(formation, user)), ...(everyone ? handsSaid(sent) : {}) };
  const { target, feeds } = priced;
  const throwers = priced.throwers.filter(({ key }) => everyone || owns(formation, user, forageKeyActor(key)));
  const hands = everyone ? priced.hands : null;
  const own = await throwWork({ kind: KIND, groups: [1], throwers, find: { perThrow: feeds, unit: "days" } }, word.edits);
  const others = hands ? await castHands(hands, { target, feeds }, word) : null;
  const results = [...(throwers.length > 0 ? [own] : []), ...(others ? [others.result] : [])];
  await postForage(/** @type {import("./party-record.mjs").PartyRecord} */ (formation), results, { title: loc("title"), notes: others ? [others.trace] : [] });
  return results.length > 0;
}
