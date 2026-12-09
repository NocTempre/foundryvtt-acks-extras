/**
 * Scarring's standing (RR p. 517): which standing a character's recorded
 * scars add up to, and what each standing carries. Foundry-free, and nothing
 * reads `game` at import: the procedure takes the scar tiers of the recorded
 * wounds and the imported row, and the reader at the end fetches the row
 * through the registry only when called.
 *
 * Every figure is the Judge's own import, the `wounds` document's `scarring`
 * table: the count of minor scars that makes a character notably scarred, the
 * count of notable scars that makes one gruesomely scarred, the notable
 * standing's impersonation modifier, the gruesome standing's intimidation bonus
 * and its penalty to every other reaction roll. What ships is how they combine:
 * minor scarring has no game effect of its own; a full count of minors reads as
 * one more notable scar (the cascade), so a count of notables, recorded or
 * cascaded, reaches gruesome; a gruesome standing makes impersonation
 * impossible. Where each reading was made is `docs/lib/DECISIONS.md`,
 * "Scarring's standing lives in lib".
 */
import { citeOf, expectTables, optTable } from "./tables.mjs";

/** The document the scarring figures arrive in. */
export const WOUNDS_DOC = "wounds";
/** Its table of the scarring figures, one prose table of five cells. */
export const SCARRING_TABLE = "scarring";

/** A scar's tier, and a character's standing, from none to gruesome. */
export const SCAR_TIERS = Object.freeze(["none", "minor", "notable", "gruesome"]);

/** Declare the scarring table, so an import names it as missing until it lands. */
export function declareWoundTables() {
  expectTables(WOUNDS_DOC, [SCARRING_TABLE]);
}

/** A whole number above `min`, else null. */
function count(v, min) {
  return Number.isInteger(v) && v > min ? v : null;
}

/** A whole number (any sign, zero included), else null. */
function figure(v) {
  return Number.isInteger(v) ? v : null;
}

/**
 * The imported scarring row, each cell null until read and read as unknown
 * where it is not the shape it names: `minorsPerNotable` and
 * `notablesPerGruesome` are whole counts above one, the other three whole
 * numbers. Null where the table is not imported. `cite` is the page it was
 * read from.
 *
 * @returns {{minorsPerNotable: number|null, notablesPerGruesome: number|null, notableImpersonation: number|null, gruesomeIntimidation: number|null, gruesomeOtherReactions: number|null, cite: string|null}|null}
 */
export function scarringRule() {
  const table = optTable(WOUNDS_DOC, SCARRING_TABLE);
  if (!table || typeof table !== "object" || Array.isArray(table)) return null;
  return {
    minorsPerNotable: count(table.minorsPerNotable, 1),
    notablesPerGruesome: count(table.notablesPerGruesome, 1),
    notableImpersonation: figure(table.notableImpersonation),
    gruesomeIntimidation: figure(table.gruesomeIntimidation),
    gruesomeOtherReactions: figure(table.gruesomeOtherReactions),
    cite: citeOf(WOUNDS_DOC, SCARRING_TABLE),
  };
}

/**
 * The standing a character's recorded scars add up to: the highest of
 *
 * - gruesome, where any wound is recorded at gruesome, or where the effective
 *   notable count reaches the imported `notablesPerGruesome`;
 * - notable, where the effective notable count is at least one;
 * - minor, where any wound is recorded at minor;
 * - none.
 *
 * The effective notable count is the recorded notables plus one for every full
 * `minorsPerNotable` of recorded minors, so a count of minors that makes a
 * notable scar also counts toward the gruesome count. With the rule missing or
 * a count unread (nothing imported), the counts are unknown and nothing
 * cascades: a recorded gruesome wound still reads as gruesome, a recorded
 * notable as notable and a recorded minor as minor, and a pile of minors or
 * notables raises no standing beyond its own highest tier. A tier key that is
 * not one of `SCAR_TIERS` counts for nothing.
 *
 * @param {string[]} tiers the scar tier of each recorded wound, `"none"` for a wound that leaves no scar
 * @param {ReturnType<typeof scarringRule>} [rule] the imported row
 * @returns {{tier: string, minorCount: number, notableCount: number, gruesomeCount: number, effectiveNotables: number, cascades: boolean}}
 *   `cascades` is whether both counts were known, so the standing is the full reading
 */
export function scarringStanding(tiers, rule = scarringRule()) {
  const list = Array.isArray(tiers) ? tiers : [];
  const tally = (tier) => list.filter((t) => t === tier).length;
  const minorCount = tally("minor");
  const notableCount = tally("notable");
  const gruesomeCount = tally("gruesome");
  const perNotable = count(rule?.minorsPerNotable, 1);
  const perGruesome = count(rule?.notablesPerGruesome, 1);
  const effectiveNotables = notableCount + (perNotable ? Math.floor(minorCount / perNotable) : 0);
  let tier = "none";
  if (minorCount > 0) tier = "minor";
  if (effectiveNotables >= 1) tier = "notable";
  if (gruesomeCount > 0 || (perGruesome && effectiveNotables >= perGruesome)) tier = "gruesome";
  return { tier, minorCount, notableCount, gruesomeCount, effectiveNotables, cascades: perNotable != null && perGruesome != null };
}

/**
 * What a standing carries, each figure from the imported row and null where it
 * is not imported: `impersonation` (a modifier to throws to impersonate),
 * `intimidation` (a bonus to intimidate others) and `otherReactions` (a
 * modifier to every other reaction roll). `impersonationBarred` is true at
 * gruesome, where impersonating is impossible; that is procedure and needs no
 * import. Minor and none carry nothing. Notable carries the impersonation
 * modifier. Gruesome carries the intimidation bonus, the bar and the
 * other-reactions modifier and no impersonation modifier: a barred throw has
 * none to modify, so a gruesome character's `impersonation` is null whether or
 * not the notable figure is imported, and a reader asks `impersonationBarred`
 * first.
 *
 * @param {string|{tier: string}} standing a tier key, or what `scarringStanding` returned
 * @param {ReturnType<typeof scarringRule>} [rule] the imported row
 * @returns {{impersonation: number|null, impersonationBarred: boolean, intimidation: number|null, otherReactions: number|null}}
 */
export function scarringModifiers(standing, rule = scarringRule()) {
  const tier = typeof standing === "string" ? standing : standing?.tier;
  const out = { impersonation: null, impersonationBarred: false, intimidation: null, otherReactions: null };
  if (tier === "notable") out.impersonation = figure(rule?.notableImpersonation);
  if (tier === "gruesome") {
    out.impersonationBarred = true;
    out.intimidation = figure(rule?.gruesomeIntimidation);
    out.otherReactions = figure(rule?.gruesomeOtherReactions);
  }
  return out;
}
