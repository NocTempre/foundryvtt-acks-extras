// @ts-check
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

/** @typedef {{partyUuid: string, characterUuids: string[], factionUuids: string[]}} SubjectSet */

/** @typedef {{scope?: string | null, uuid?: string | null}} RowSubject */

/**
 * Whether a listed uuid is a usable one.
 * @param {unknown} uuid
 * @returns {uuid is string}
 */
function isUuid(uuid) {
  return typeof uuid === "string" && uuid !== "";
}

/**
 * The uuids of a list, each once, with anything that is not a uuid left out.
 * @param {Iterable<unknown> | null | undefined} list
 * @returns {string[]}
 */
function uuidsOf(list) {
  return [...new Set((list ? [...list] : []).filter(isUuid))];
}

/**
 * The subject set for one side of a dealing. `factionUuids` are the
 * organisations this side answers for, so a row written about an organisation
 * reaches every person of it.
 * @param {{partyUuid?: string | null, memberUuids?: Iterable<unknown> | null, factionUuids?: Iterable<unknown> | null}} [parts]
 * @returns {SubjectSet}
 */
export function subjectsOf({ partyUuid = "", memberUuids = [], factionUuids = [] } = {}) {
  return {
    partyUuid: partyUuid ?? "",
    characterUuids: uuidsOf(memberUuids),
    factionUuids: uuidsOf(factionUuids),
  };
}

/**
 * Does a row's subject name anyone in this subject set? A row with no subject is everyone's.
 * @param {RowSubject | null | undefined} subject
 * @param {Partial<SubjectSet> | null | undefined} subjects
 * @returns {boolean}
 */
export function matchesSubject(subject, subjects) {
  const scope = subject?.scope ?? "all";
  const uuid = subject?.uuid ?? "";
  if (scope === "all") return true;
  if (scope === "party") return Boolean(uuid) && uuid === (subjects?.partyUuid ?? "");
  if (scope === "character") return Boolean(uuid) && (subjects?.characterUuids ?? []).includes(uuid);
  if (scope === "faction") return Boolean(uuid) && (subjects?.factionUuids ?? []).includes(uuid);
  return false;
}
