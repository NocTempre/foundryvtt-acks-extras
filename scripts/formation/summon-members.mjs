// @ts-check
/**
 * Brings the creatures a member summoned into its party.
 */
import { addSummonMembers, getFormation, getFormations, getPartyToken, isSummonMember } from "./formation-model.mjs";
import { summonOfData, summonRecordOf } from "../lib/summons-logic.mjs";
import { keyedLanes } from "../lib/lanes.mjs";

/** Each party's gathers, which run one after another. */
export const gathers = keyedLanes();

/** The scene tokens a gather has claimed and not yet finished with, as `scene.token`. */
const claimed = new Set();

const claimKey = (/** @type {*} */ token) => `${token.parent?.id}.${token.id}`;

/**
 * The actor uuids of the members that may take summons in: a real person's
 * record (never a summon's own) that is inside the party token, since a summoner
 * out on the map keeps its creatures out with it until it is recalled.
 * @param {*} formation
 * @param {*} actorIds
 */
function gatheringSummoners(formation, actorIds) {
  const wanted = new Set(actorIds);
  const uuids = new Set();
  for (const m of formation.members ?? []) {
    if (!marchesInside(m) || !wanted.has(m.actorId)) continue;
    uuids.add(`Actor.${m.actorId}`);
  }
  return uuids;
}

/**
 * Does this member march inside the party token: a real person's record (never
 * a blank cell or a summon's own) that is neither deployed as a token nor out
 * as a stack. Only such a member's summons join the party.
 */
export const marchesInside = (/** @type {*} */ m) => Boolean(m?.actorId) && !m.blank && !isSummonMember(m) && !m.deployedTokenId && !m.deployedStack;

/** Does any party's member stand as this scene token? A deployed summon's token is no new arrival. */
const heldByAMember = (/** @type {*} */ token) =>
  Object.values(getFormations()).some((f) => f.members.some((/** @type {*} */ m) => m?.deployedTokenId === token.id && m.deployedSceneId === token.parent?.id));

/**
 * May this summoned creature's token be gathered: one whose control ended
 * hostile (its record's `lost`, read through lib's `summonRecordOf`) has turned
 * on the party and never joins; one stamped `stays`, or not stamped, does.
 */
const gatherable = (/** @type {*} */ token) => summonRecordOf(token.actor)?.lost !== "hostile";

/**
 * Bring the summoned creatures of these summoners into a party as members.
 * A creature joins only while its summoner is a real member inside the party
 * token, the party token stands on its scene, and its token carries a cast
 * record (a creature bound by hand has none and never joins). Runs on a GM
 * client, once per event, so it takes nothing while a fight holds the party
 * deployed. Each token is claimed on the spot, so a second call for the same
 * creature, made before the first has finished, finds it taken; gathers for one
 * party then run one after another.
 *
 * @param {*} formation the caller's copy of the party. The record is re-read when the gather runs;
 *   the copy is brought into line with the members it stores, so a write of it afterwards keeps them
 * @param {string[]} summonerIds row `actorId`s of the members whose creatures to take
 * @returns {Promise<number>} how many creatures joined
 */
export function gatherSummons(formation, summonerIds) {
  const id = formation?.id;
  const current = id ? getFormation(id) : null;
  if (!game.user?.isGM || !current || current.combat?.active) return Promise.resolve(0);
  const scene = getPartyToken(current)?.parent;
  const summoners = gatheringSummoners(current, summonerIds ?? []);
  if (!scene || !summoners.size) return Promise.resolve(0);
  const tokens = scene.tokens.filter(/** @type {*} */ ((/** @type {*} */ token) => {
    const { summonedBy, summon } = summonOfData(token.toObject());
    return summon && gatherable(token) && summoners.has(summonedBy) && !claimed.has(claimKey(token)) && !heldByAMember(token);
  }));
  if (!tokens.length) return Promise.resolve(0);
  for (const token of tokens) claimed.add(claimKey(token));
  return gathers(id, async () => {
    try {
      // The record as it stands now: a summoner may have left or gone out meanwhile.
      const fresh = getFormation(id);
      const still = fresh ? gatheringSummoners(fresh, summonerIds ?? []) : new Set();
      const joining = tokens.filter((token) => {
        const { summonedBy, summon } = summonOfData(token.toObject());
        return summon && gatherable(token) && still.has(summonedBy);
      });
      if (!joining.length) return 0;
      await addSummonMembers(id, joining, formation);
      return joining.length;
    } finally {
      for (const token of tokens) claimed.delete(claimKey(token));
    }
  });
}
