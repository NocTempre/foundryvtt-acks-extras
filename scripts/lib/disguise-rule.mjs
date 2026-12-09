/* global game */
/**
 * What the Disguise proficiency's throw carries beyond its own target (RR p. 109):
 * the figures a Judge's import reads from the `disguise` document's `disguiseProse`
 * table, and the roll-mod entries a Disguise throw reads them as. Foundry-free but
 * for the labels (`game.i18n`, read when an entry is built).
 *
 * The Make throw's target and its step per rank are not here: they are the
 * ability's own roll (`def.prof.disguise`'s `rolls`). Four figures are:
 *
 * - `personaBonus`: the throw's bonus when the disguise is a made-up persona;
 * - `differencePenalty`: its penalty for each way the wearer differs from the
 *   one imitated, which stacks once per difference;
 * - `seeTarget` and `seePerRank`: an observer's throw to see through a
 *   disguise, its target and what each further rank of the wearer moves it.
 *
 * Each is null until imported, and a null or zero figure makes no entry. The
 * words a figure waits on are circumstances (`CIRCUMSTANCE`), so a throw reads
 * them pending until its roll window names them (`recordParts`), as scarring's
 * impersonation figure does (`scripts/character-sheet/scarring-effect.mjs`).
 */
import { CIRCUMSTANCE } from "./vocab.mjs";
import { citeOf, expectTables, optTable } from "./tables.mjs";

/** The document the Disguise figures arrive in. */
export const DISGUISE_DOC = "disguise";
/** Its one table of four figures. */
export const DISGUISE_TABLE = "disguiseProse";

/** The proficiency a Disguise entry is read on. */
const DISGUISE_REF = "kw:disguise";

/** Declare the table, so an import names it as missing until it lands. */
export function declareDisguiseTables() {
  expectTables(DISGUISE_DOC, [DISGUISE_TABLE]);
}

/** A whole number (any sign, zero included), else null. */
function figure(v) {
  return Number.isInteger(v) ? v : null;
}

/**
 * The imported Disguise figures, each null until read and read as unknown where
 * it is not a whole number. Null where the table is not imported. `cite` is the
 * page the row was read from, or null for a Judge's own override.
 *
 * @returns {{personaBonus: number|null, differencePenalty: number|null, seeTarget: number|null, seePerRank: number|null, cite: string|null}|null}
 */
export function disguiseRule() {
  const table = optTable(DISGUISE_DOC, DISGUISE_TABLE);
  if (!table || typeof table !== "object" || Array.isArray(table)) return null;
  return {
    personaBonus: figure(table.personaBonus),
    differencePenalty: figure(table.differencePenalty),
    seeTarget: figure(table.seeTarget),
    seePerRank: figure(table.seePerRank),
    cite: citeOf(DISGUISE_DOC, DISGUISE_TABLE),
  };
}

/** Each entry's word, the figure it carries and its part's key. */
const ENTRIES = Object.freeze([
  { key: "disguisePersona", when: CIRCUMSTANCE.persona, figure: "personaBonus" },
  { key: "disguiseOtherSex", when: CIRCUMSTANCE.otherSex, figure: "differencePenalty" },
  { key: "disguiseOtherRace", when: CIRCUMSTANCE.otherRace, figure: "differencePenalty" },
  { key: "disguiseOtherAge", when: CIRCUMSTANCE.otherAge, figure: "differencePenalty" },
]);

/**
 * The imported figures as `rollModsOf`-shaped entries for a Disguise throw: one
 * `persona` part and one part for each of the three differences, each a `throw`
 * part on `kw:disguise` that waits on its circumstance word. `id` is null, so
 * the parts stay out of capability stacking and combine. A figure not imported,
 * or zero, makes no entry; with nothing imported the list is empty.
 *
 * @param {ReturnType<typeof disguiseRule>} [rule] the imported figures
 * @returns {{effect: null, id: null, label: string, cite: string, sourceAlignment: null, part: object}[]}
 */
export function disguiseThrowEntries(rule = disguiseRule()) {
  if (!rule) return [];
  const label = game.i18n.localize("ACKS-LIB.disguise.title");
  return ENTRIES.filter((e) => rule[e.figure]).map((e) => ({
    effect: null,
    id: null,
    label,
    cite: rule.cite ?? "",
    sourceAlignment: null,
    part: { on: "throw", key: e.key, ref: DISGUISE_REF, when: e.when, value: rule[e.figure] },
  }));
}
