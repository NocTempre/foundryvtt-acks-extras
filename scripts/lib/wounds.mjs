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
 *
 * A recorded wound's own cell (RR pp. 518-528) is read from the same document's
 * eleven wound tables: `woundJoin` finds the book's band and face a core result
 * names, and `woundCell` reads the mechanics that cell states by position
 * (`importer/transforms/wound-cells.mjs`), with nothing applied here. The
 * ruling is `docs/lib/DECISIONS.md`, "Wound cells are imported whole".
 */
import { woundBand, woundCellProblems, woundParts } from "../importer/transforms/wound-cells.mjs";
import { citeOf, expectTables, optTable } from "./tables.mjs";

/** The document the scarring figures arrive in. */
export const WOUNDS_DOC = "wounds";
/** Its table of the scarring figures, one prose table of five cells. */
export const SCARRING_TABLE = "scarring";

/** A scar's tier, and a character's standing, from none to gruesome. */
export const SCAR_TIERS = Object.freeze(["none", "minor", "notable", "gruesome"]);

/** Every table of the wounds document: `scarring` and the eleven wound tables (`WOUND_TABLES`). */
export const DECLARED_TABLES = Object.freeze([SCARRING_TABLE, "mortalAcid", "mortalArcane", "mortalCold", "mortalNecrotic", "mortalPiercing", "mortalPoisonous", "mortalSavage", "mortalSlashing", "tamperingLawful", "tamperingNeutral", "tamperingChaotic"]);

/** Declare the tables of `DECLARED_TABLES`, so an import names each as missing until it lands. */
export function declareWoundTables() {
  expectTables(WOUNDS_DOC, DECLARED_TABLES);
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

/**
 * Core's key for each of its wound tables to the id the table is stored under in
 * the `wounds` document: its eight damage tables and three alignment tables, one
 * to one. The keys are core's own (`ruledata/internal_tables.json`,
 * `mortal_wounds` and `tampering`); a key not here joins nothing.
 */
export const WOUND_TABLES = Object.freeze({
  acid: "mortalAcid",
  arcane: "mortalArcane",
  cold: "mortalCold",
  necrotic: "mortalNecrotic",
  piercing: "mortalPiercing",
  poisonous: "mortalPoisonous",
  savage: "mortalSavage",
  slashing: "mortalSlashing",
  tampering_lawful: "tamperingLawful",
  tampering_neutral: "tamperingNeutral",
  tampering_chaotic: "tamperingChaotic",
});

/** The edges of core's open-ended bands are sentinels this large or larger; the book's open ends have none. */
const SENTINEL = 1000;

/** A finite edge of core's band, or null for one of its sentinels. */
const finiteEdge = (v) => (Number.isFinite(v) && Math.abs(v) < SENTINEL ? v : null);

/**
 * Where a recorded wound's roll sits in the book's table: the stored table, the
 * band whose finite edges equal the record's band (the d20 falling inside it)
 * and the face. Null where nothing is imported for the table, and where the
 * record and the book disagree (an edge that matches no band, a d20 outside
 * its band, a face outside 1 to 6, a stored header that does not print the face's
 * own digit): the nearest band is never taken, and a disagreement is logged.
 * @param {{kind: string|null, table: string|null, d20: number|null, band: number[]|null, d6: number|null}} record W2's wound record
 * @returns {{kind: string|null, tableId: string, band: number, d6: number}|null} `band` is the book's band ordinal, 1 to 8
 */
export function woundJoin(record) {
  const tableId = WOUND_TABLES[record?.table];
  const table = tableId ? optTable(WOUNDS_DOC, tableId) : null;
  if (!table) return null;
  const [min, max] = Array.isArray(record.band) ? record.band : [];
  const d6 = record.d6;
  for (let i = 1; i <= 8; i++) {
    const band = woundBand(table[`band${i}`]?.label, { first: i === 1, last: i === 8 });
    if (!band || band.min !== finiteEdge(min) || band.max !== finiteEdge(max)) continue;
    const inside = Number.isInteger(record.d20) && (band.min === null || record.d20 >= band.min) && (band.max === null || record.d20 <= band.max);
    if (inside && Number.isInteger(d6) && d6 >= 1 && d6 <= 6 && table.head?.cells?.[`d${d6}`] === String(d6)) return { kind: record.kind ?? null, tableId, band: i, d6 };
    break;
  }
  console.warn(`acks-extras | a recorded wound does not match the imported ${tableId} table, so it records bare`);
  return null;
}

/** A stored cell's text and stated parts, or null where the table, band or face is not stored. */
function storedCell(tableId, band, d6) {
  const row = optTable(WOUNDS_DOC, tableId)?.[`band${band}`];
  const text = row?.cells?.[`d${d6}`];
  return typeof text === "string" ? { text, spans: row.spans?.[`d${d6}`] } : null;
}

/**
 * The mechanics of the book's cell a join names, read from the stored cell and
 * its stated spans (`transforms/wound-cells.mjs`): `parts` in the closed
 * vocabulary of `woundParts`, each reference replaced by the parts of the cell
 * it names (its target's scar only where the reference takes it), and `scar`
 * the highest scar tier the cell carries and its count, taken out of `parts`.
 * `applied` is `"whole"` where every part reads and the cell states nothing
 * the module cannot apply, `"part"` where it holds an `other` part (a clause
 * the module only reports), and `"none"` where its spans do not read as their
 * kinds, where a reference does not read, or where the printing's spans were
 * written for another: then `parts` is empty and `problems` names each fault by
 * position. A cell in a death band is read and holds no parts, which is `"whole"`;
 * a table or cell that is not imported is `null`, and the wound stays bare.
 * @param {{kind: string|null, tableId: string, band: number, d6: number}|null} join from `woundJoin`
 * @returns {{kind: string|null, parts: object[], scar: {tier: string, count: number}|null, applied: "whole"|"part"|"none", death: boolean, problems: string[]}|null}
 */
export function woundCell(join) {
  const cell = join ? storedCell(join.tableId, join.band, join.d6) : null;
  if (!cell) return null;
  const none = (problems) => ({ kind: join.kind, parts: [], scar: null, applied: "none", death: false, problems });
  if (cell.spans === "death") return join.band <= 2 ? { kind: join.kind, parts: [], scar: null, applied: "whole", death: true, problems: [] } : none(["a death sentinel outside the first two bands"]);
  const read = woundParts(cell.text, cell.spans);
  if (!read) return none(woundCellProblems(cell.text, cell.spans));
  const parts = [];
  for (const part of read) {
    if (part.kind !== "ref") { parts.push(part); continue; }
    const target = part.table ? storedCell(part.table, part.band, part.d6) : storedCell(join.tableId, part.band, part.d6);
    const got = target && Array.isArray(target.spans) ? woundParts(target.text, target.spans) : null;
    if (!got || got.some((p) => p.kind === "ref")) return none(["a reference does not read"]);
    parts.push(...got.filter((p) => p.kind !== "scar" || part.scar));
  }
  const scars = parts.filter((p) => p.kind === "scar");
  const top = scars.sort((a, b) => SCAR_TIERS.indexOf(b.tier) - SCAR_TIERS.indexOf(a.tier))[0];
  return {
    kind: join.kind,
    parts: parts.filter((p) => p.kind !== "scar"),
    scar: top ? { tier: top.tier, count: top.count } : null,
    applied: parts.some((p) => p.kind === "other") ? "part" : "whole",
    death: false,
    problems: [],
  };
}
