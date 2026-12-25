// @ts-check
/* global CONFIG, game, Hooks */
/**
 * What sets donkeys and mules apart from the other beasts of burden (RR p. 147):
 * they go down into a dungeon, they keep their feet in mountains, and a donkey
 * that takes fright stands still. A beast is told by the words of its name.
 */
import { isMonsterChassis } from "../lib/actor-read.mjs";
import { impliedStatuses } from "../lib/held-condition.mjs";
import { mountOf } from "../lib/mount.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";
import { TRAVEL_DOC } from "../vehicles/vehicle-speed.mjs";
import { bodiesOf } from "./party-record.mjs";

const DONKEY = /\b(?:donkeys?|burros?)\b/iu;
const SURE_FOOTED = /\b(?:donkeys?|burros?|mules?)\b/iu;
const OTHER_BURDEN = /\b(?:(?:war)?horses?|pon(?:y|ies)|ox|oxen|camels?|elephants?)\b/iu;

/** The conditions a donkey's fright is told by and turned into. */
const FRIGHT = "frightened";
const STILL = "paralyzed";

/**
 * Whether an actor is a beast its name answers to.
 * @param {unknown} thing an actor, or null
 * @param {RegExp} name
 * @returns {boolean}
 */
function isBeast(thing, name) {
  const actor = /** @type {Actor.Implementation | null} */ (thing);
  return actor !== null && isMonsterChassis(actor) && name.test(actor.name);
}

/**
 * The beast of burden an actor is or rides that is not one for a dungeon, or null.
 * @param {unknown} thing an actor
 * @returns {Actor.Implementation | null}
 */
export function unsureBeast(thing) {
  const actor = /** @type {Actor.Implementation} */ (thing);
  return [actor, mountOf(actor)].find((beast) => isBeast(beast, OTHER_BURDEN) && !isBeast(beast, SURE_FOOTED)) ?? null;
}

/**
 * What mountains are to a party where every body is a sure-footed beast or rides
 * one: the imported `sureFoot` figure, else null and the ground's own stands.
 * @param {unknown} formation the formation record
 * @param {unknown} ground a terrain key
 * @returns {number | null}
 */
export function sureFooting(formation, ground) {
  if (ground !== "mountains") return null;
  const bodies = bodiesOf(formation);
  if (bodies.length === 0 || bodies.some(({ actor }) => !isBeast(mountOf(actor) ?? actor, SURE_FOOTED))) return null;
  const table = optTable(TRAVEL_DOC, "sureFoot");
  return isRecord(table) ? numOrNull(table["mountains"]) : null;
}

/**
 * A palette entry by its id.
 * @param {string} id
 * @returns {{name?: string, img?: string} | undefined}
 */
const entryOf = (id) => /** @type {{id: string, name?: string, img?: string}[]} */ (/** @type {unknown} */ (CONFIG.statusEffects)).find((entry) => entry.id === id);

/**
 * Turn the fright an effect is about to bring a donkey into standing still. The effect keeps its length and its source.
 * @param {ActiveEffect.Implementation} effect
 */
function standStill(effect) {
  const actor = /** @type {Actor.Implementation | null} */ (effect.parent?.documentName === "Actor" ? effect.parent : null);
  if (!effect.statuses.has(FRIGHT) || !isBeast(actor, DONKEY)) return;
  const from = entryOf(FRIGHT);
  const to = entryOf(STILL);
  const statuses = [...effect.statuses].filter((id) => id !== FRIGHT);
  const own = effect.name === game.i18n.localize(from?.name ?? "");
  effect.updateSource(/** @type {never} */ ({
    statuses: [...new Set([...statuses, STILL, ...impliedStatuses(STILL)])],
    ...(own && to ? { name: game.i18n.localize(to.name ?? ""), img: to.img } : {}),
  }));
}

/** Watch for a donkey taking fright. Called once, at `init`. */
export function installDonkeyFear() {
  Hooks.on("preCreateActiveEffect", standStill);
}
