/* global game, fromUuidSync */
/**
 * Party resolution for market caps. The availability values are per party
 * (RR §IV.3), so every trade is charged to a party ledger.
 *
 * Default: every PC belongs to ONE implicit party, whose size for the
 * party-size rule counts henchmen too. See
 * docs/markets/DECISIONS.md, "Every PC belongs to one implicit party until
 * configured". The `marketParties` world setting overrides with explicit
 * rosters.
 */
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { hirelingsOf, inService } from "../../lib/actor-read.mjs";
import { getManager } from "../../henchmen/acks-adapter.mjs";
import { getSetting } from "../settings.mjs";

/** The implicit whole-table party id. */
export const DEFAULT_PARTY_ID = "default";

/** Explicit party rosters from settings ([] = implicit single party). */
export function partiesConfig() {
  try {
    const list = getSetting("marketParties");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Player-owned adventuring characters (the implicit party's core). */
function playerCharacters() {
  return game.actors.filter(
    (a) => a.type === ACTOR_TYPE.character && a.hasPlayerOwner && !inService(a),
  );
}

/**
 * The party an actor trades under: the roster that names the actor, else for
 * a hireling (`inService`) the party of its employer, up the chain, else the
 * implicit whole-table party. A hireling a roster names itself keeps that
 * roster.
 */
export function partyOf(actor) {
  const parties = partiesConfig();
  const seen = new Set();
  for (let a = actor; a && !seen.has(a); a = inService(a) ? getManager(a) : null) {
    seen.add(a);
    const party = parties.find((p) => (p.memberUuids ?? []).includes(a.uuid ?? ""));
    if (party) return { id: party.id, name: party.name ?? party.id };
  }
  return { id: DEFAULT_PARTY_ID, name: "" };
}

/**
 * Adventurer head-count for the very-large-party rule (12 or more
 * adventurers who devote a dedicated activity to shopping purchase twice as
 * much): the party's members (`partyMembers`, so the whole-table party leaves
 * out characters a roster claims) plus their henchmen.
 */
export function partySize(partyId) {
  let n = 0;
  for (const actor of partyMembers(partyId)) n += 1 + hirelingsOf(actor).henchmen.length;
  return n;
}

/**
 * The characters that make up a party: an explicit roster as configured, or
 * for the implicit party the player characters no explicit roster claims.
 * @param {string} partyId
 * @returns {Actor[]}
 */
export function partyMembers(partyId) {
  const explicit = partiesConfig().find((p) => p.id === partyId);
  if (explicit) return (explicit.memberUuids ?? []).map((u) => fromUuidSync(u)?.actor ?? fromUuidSync(u)).filter(Boolean);
  const claimed = new Set(partiesConfig().flatMap((p) => p.memberUuids ?? []));
  return playerCharacters().filter((a) => !claimed.has(a.uuid));
}
