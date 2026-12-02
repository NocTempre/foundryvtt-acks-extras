/**
 * Who a row names. A SUBJECT SET is what a reader holds about one side of a
 * dealing: the party actor's uuid, the uuids of the characters it counts, and
 * the organisations that side answers for. A row's subject is `{scope, uuid}`,
 * and `matchesSubject` says whether it names anyone in a set: scope `all`
 * names everyone, `party` the one party, `character` one of the characters,
 * `faction` one of the organisations. One row matches at most one branch.
 *
 * The matcher is shared; each feature keeps its own rows (a faction's ledger,
 * a place's slander) and decides which characters its readers put in the set.
 * Foundry-free.
 */

/**
 * The subject set for one side of a dealing. `factionUuids` are the
 * organisations this side answers for, so a row written about an organisation
 * reaches every person of it.
 * @param {{partyUuid?: string, memberUuids?: string[], factionUuids?: string[]}} parts
 * @returns {{partyUuid: string, characterUuids: string[], factionUuids: string[]}}
 */
export function subjectsOf({ partyUuid = "", memberUuids = [], factionUuids = [] } = {}) {
  const uuids = (list) => [...new Set((list ?? []).filter((u) => typeof u === "string" && u))];
  return {
    partyUuid: partyUuid || "",
    characterUuids: uuids(memberUuids),
    factionUuids: uuids(factionUuids),
  };
}

/** Does a row's subject name anyone in this subject set? A row with no subject is everyone's. */
export function matchesSubject(subject, subjects) {
  const scope = subject?.scope ?? "all";
  const uuid = subject?.uuid ?? "";
  if (scope === "all") return true;
  if (scope === "party") return !!uuid && uuid === (subjects?.partyUuid ?? "");
  if (scope === "character") return !!uuid && (subjects?.characterUuids ?? []).includes(uuid);
  if (scope === "faction") return !!uuid && (subjects?.factionUuids ?? []).includes(uuid);
  return false;
}
