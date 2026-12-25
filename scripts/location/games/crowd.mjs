// @ts-check
/* global ChatMessage, Roll */
/**
 * The crowd's verdict on a beaten fighter who still stands: thrown on the
 * place's own table with everything that moves it, named by a Judge, or given
 * by a sponsor where the crowd cannot decide. The slain are marked, a shamed
 * fighter's rent goes back to its sponsor, and who earns a nickname is told to
 * the press that asked.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { grantGold } from "../../henchmen/acks-adapter.mjs";
import { getAbilityReactionMods, itemsWithReactionEffects } from "../../influence/ability-effects.mjs";
import { getEffectReactionMods } from "../../influence/actor-data.mjs";
import { ROLL_FAMILY } from "../../influence/constants.mjs";
import { abilityMod } from "../../lib/actor-read.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { labelledTerm } from "../../lib/roll-dialog.mjs";
import { registerHandler, relayToGM, senderOwns } from "../../lib/sockets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { condemned, isVeteran, movesCoin, schoolAt } from "../school/store.mjs";
import { act, fall, storedGames, writeGames } from "./acts.mjs";
import { SAID, crowdParts, isDeath, isOpen, nicknameFrom, resultAt, secondSaid, sumOf } from "./crowd-logic.mjs";
import { tableOf } from "./draw.mjs";
import { fighterAt, recordOf } from "./record.mjs";

/** @typedef {import("./fields.mjs").Games} Games */
/** @typedef {import("./fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("./fields.mjs").Bout} Bout */
/** @typedef {import("./fields.mjs").Loser} Loser */
/** @typedef {import("./fields.mjs").Showing} Showing */
/** @typedef {import("./acts.mjs").Renown} Renown */
/** @typedef {{verdict?: string, showing?: Partial<Showing>}} CrowdRuling what a Judge put in the press's place */
/** @typedef {{label: string, value: number, situational: boolean, family: string, appliesTo: string, tones: string[], vsKinds: string[], vsAlignment: string | null}} Reaction */
/** @typedef {{placeUuid: string, boutId: string, loserId: string, say: string, requestUserId?: string | null}} Say */
/** @typedef {{verdict: string, rolls: Roll[], rows: import("../../lib/roll-card.mjs").RollCardRow[]}} Thrown */

const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);

/**
 * What an actor brings to every reaction throw: what always counts, and what depends on the moment, which is only named.
 * @param {Actor.Stored} actor
 */
function reactionsOf(actor) {
  const of = /** @type {never} */ (actor);
  const read = /** @type {Reaction[][]} */ (/** @type {unknown} */ ([getEffectReactionMods(of), getAbilityReactionMods(of, /** @type {never} */ (itemsWithReactionEffects(of)))]));
  const rows = read.flat().filter(({ family, appliesTo }) => family === ROLL_FAMILY.REACTION && appliesTo === "self");
  const always = rows.filter((row) => !row.situational && row.tones.length + row.vsKinds.length === 0 && !row.vsAlignment);
  return { sum: always.reduce((sum, { value }) => sum + value, 0), maybe: rows.filter((row) => !always.includes(row)) };
}

/**
 * What moves the crowd's throw for one beaten fighter, in words and in sum.
 * @param {Games} games
 * @param {Loser} loser
 */
export function crowdSum(games, loser) {
  const actor = fighterAt(loser.uuid);
  const veteran = Boolean(actor) && isVeteran(loser.uuid);
  const reactions = actor && veteran ? reactionsOf(actor) : { sum: 0, maybe: [] };
  const parts = crowdParts(games.crowd, loser, {
    veteran, reaction: reactions.sum, repute: recordOf(actor).repute,
    cha: actor ? abilityMod(/** @type {never} */ (actor), "cha") : 0,
    performance: actor ? abilityRank(/** @type {never} */ (actor), "Performance") : 0,
    arms: actor ? abilityRank(/** @type {never} */ (actor), "Manual of Arms") : 0,
  });
  return {
    veteran,
    sum: sumOf(parts),
    words: parts.map(({ key, value, n }) => `${loc(`crowd.${key}`)}${n > 1 ? ` ×${n}` : ""} ${signed(value)}`).join(", "),
    maybe: reactions.maybe.map(({ label, value }) => `${label} ${signed(value)}`).join(", "),
  };
}

/**
 * One throw of the crowd's.
 * @param {Games} games
 * @param {number} modifier
 * @param {string} detail
 * @returns {Promise<Thrown | null>} null where the place has no table, or nobody said what its result means
 */
async function throwCrowd({ crowd }, modifier, detail) {
  const table = await tableOf(crowd.tableUuid);
  if (!table?.results.size) return null;
  const roll = await new Roll(`${table.formula}${labelledTerm(modifier, loc("crowdModifier"))}`).evaluate();
  const result = resultAt(/** @type {{range: [number, number]}[]} */ (/** @type {unknown} */ (table.results.contents)), roll.total);
  const verdict = crowd.map.find(({ at }) => at === result?.range[0])?.verdict ?? "";
  return verdict ? { verdict, rolls: [roll], rows: [{ name: loc("crowdThrow"), total: roll.total, detail, outcome: loc(`verdict.${verdict}`), emphasis: isDeath(verdict) ? "failure" : "neutral" }] } : null;
}

/**
 * Whether a player's character sponsored a contest, and so may decide where the crowd does not.
 * @param {Bout} bout
 */
export const playerSponsor = ({ sponsor }) => {
  const actor = fighterAt(sponsor);
  return actor?.hasPlayerOwner ? actor : null;
};

/**
 * What one asking of the crowd comes to, thrown a second time at once where nobody may decide in its place.
 * @param {Games} games
 * @param {Bout} bout
 * @param {Loser} loser
 * @returns {Promise<Thrown | null>}
 */
async function crowdSays(games, bout, loser) {
  const { sum, words } = crowdSum(games, loser);
  const first = await throwCrowd(games, sum, words);
  if (!first) return null;
  const again = loser.verdict === "open";
  if (first.verdict !== "open" || again) return { ...first, verdict: secondSaid(first.verdict, again) };
  if (playerSponsor(bout)) return first;
  const second = await throwCrowd(games, sum, words);
  return second && { verdict: secondSaid(second.verdict, true), rolls: [...first.rolls, ...second.rolls], rows: [...first.rows, ...second.rows] };
}

/**
 * What a verdict of death does beyond the word: the mark on the actor, the school's row, and a shamed one's rent.
 * @param {Bout} bout
 * @param {Loser} loser
 * @returns {Promise<string[]>} the card's lines
 */
async function carryOut(bout, { uuid, verdict }) {
  if (!isDeath(verdict) || !uuid) return [];
  await fall(uuid);
  const left = await condemned(bout.id, uuid, { back: verdict === "shamed" });
  if (!left?.rent) return [];
  const sponsor = fighterAt(bout.sponsor);
  if (left.moved && sponsor) await grantGold(/** @type {never} */ (sponsor), left.rent, { gate: false });
  return [loc("rentBack", { school: left.school, gp: gpText(left.rent) }), ...(left.moved || !movesCoin() ? [] : [loc("rentBackShort")])];
}

/**
 * Settle one beaten fighter's fate, on a Judge's seat.
 * @param {GamesPlace} place
 * @param {string} boutId
 * @param {string} loserId
 * @param {CrowdRuling} [ruling]
 * @returns {Promise<{ok: boolean, renown?: Renown}>} not ok where the place's table cannot say
 */
export const judge = (place, boutId, loserId, ruling = {}) => act(place, async (games) => {
  const bout = games.card.find((one) => one.id === boutId);
  const held = bout?.losers.find((one) => one.id === loserId);
  if (!bout || !held || !isOpen(held.verdict)) return { ok: true };
  const loser = { ...held, ...ruling.showing };
  /** @type {Thrown | null} */
  const thrown = ruling.verdict ? { verdict: ruling.verdict, rolls: [], rows: [] } : await crowdSays(games, bout, loser);
  if (!thrown) return { ok: false };
  const judged = { ...loser, verdict: thrown.verdict };
  // Written before any coin moves, so a second press finds it settled.
  await writeGames(place, { card: games.card.map((one) => (one.id === boutId ? { ...one, losers: one.losers.map((row) => (row.id === loserId ? judged : row)) } : one)) });
  const lines = await carryOut(bout, judged);
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
    speaker: { alias: place.name }, rolls: thrown.rolls,
    content: renderRollCard({
      title: loc("crowdTitle"), subtitle: loser.name, flavor: loc(`fate.${thrown.verdict}`, { name: loser.name, sponsor: playerSponsor(bout)?.name ?? "" }), labels: { total: loc("rolled") },
      sections: thrown.rows.length > 0 ? [{ rows: thrown.rows }] : [], lines: [...(thrown.rows.length > 0 ? [] : [loc("crowdNamed")]), ...lines],
    }),
  }));
  const repute = nicknameFrom(thrown.verdict);
  return repute && fighterAt(loser.uuid) ? { ok: true, renown: { uuid: loser.uuid, repute: /** @type {"good" | "bad"} */ (repute) } } : { ok: true };
});

/**
 * A sponsor's word where the crowd could not decide, on a Judge's seat.
 * @param {Say} asked
 */
async function sayHere({ placeUuid, boutId, loserId, say, requestUserId = null }) {
  const place = /** @type {GamesPlace | null} */ (/** @type {unknown} */ (schoolAt(placeUuid)));
  const bout = place && storedGames(place).card.find((one) => one.id === boutId);
  const sponsor = bout && playerSponsor(bout);
  const open = bout?.losers.some((one) => one.id === loserId && one.verdict === "open");
  if (!place || !sponsor || !open || !senderOwns(requestUserId, sponsor) || SAID.every((one) => one !== say)) return { ok: false };
  return { ok: (await judge(place, boutId, loserId, { verdict: say })).ok };
}

/**
 * Spare or slay a beaten fighter the crowd left to its sponsor.
 * @param {Say} asked
 */
export async function sponsorSays(asked) {
  const { ok } = /** @type {{ok: boolean}} */ (await relayToGM("gamesVerdict", asked, /** @type {never} */ (sayHere)));
  if (!ok) notifyGuidance("warn", loc("refused.closed"));
}

registerHandler("gamesVerdict", (asked) => sayHere(/** @type {Say} */ (asked)));
