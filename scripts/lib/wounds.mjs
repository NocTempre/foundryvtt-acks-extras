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
 * names, `woundCell` reads the mechanics that cell states by position
 * (`importer/transforms/wound-cells.mjs`), and `woundMechanics` turns them into
 * what a recorded wound's effect carries. The ruling is `docs/lib/DECISIONS.md`,
 * "Wound cells are imported whole".
 */
import { woundBand, woundCellProblems, woundParts } from "../importer/transforms/wound-cells.mjs";
import { byPrintKey } from "../importer/text-spans.mjs";
import { printKey } from "../importer/printed-name.mjs";
import { ATTACK_KINDS, circumstanceOf } from "./conditions.mjs";
import { LOAD6_KEY } from "./constants.mjs";
import { roundHalfEven } from "./hp-logic.mjs";
import { RANGE_BANDS } from "./roll-gate-kinds.mjs";
import { matchProficiency } from "./name-match.mjs";
import { citeOf, ensure, expectTables, optTable } from "./tables.mjs";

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

/**
 * Loads every table of the wounds document, so a wound recorded, a row applied
 * or a scarring standing written reads each table it joins (a cell may name
 * another table's) and not a table still loading. Never rejects.
 * @returns {Promise<void>}
 */
export const ensureWoundTables = () => ensure(WOUNDS_DOC, DECLARED_TABLES);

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
 * A stored band's d20 edges, `{min, max}` with null for an open end: the band's
 * own `min` and `max` where its codec wrote them (`wound-codecs.mjs`, read
 * from its result's range), else those its label states (`woundBand`), as for a
 * table held in the setting. Null where neither reads.
 */
function bandEdges(row, ordinal) {
  const edge = (v) => v === null || Number.isFinite(v);
  if (row && edge(row.min) && edge(row.max)) return { min: row.min, max: row.max };
  return woundBand(row?.label, { first: ordinal === 1, last: ordinal === 8 });
}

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
    const band = bandEdges(table[`band${i}`], i);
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

/** The score fields a wound's score part may change, as the system stores them. */
const SCORE_KEYS = Object.freeze(["str", "int", "wis", "dex", "con", "cha"]);

/** The system's five adventuring throws, which are stored as targets (`system.adventuring.<key>`). */
const ADVENTURING_THROWS = Object.freeze(["dungeonbashing", "climb", "listening", "searching", "trapbreaking"].map((name) => ({ name })));

/** The words a throw's printed cause may use for a circumstance of the conditions catalogue, by `printKey`. */
const THROW_CIRCUMSTANCES = byPrintKey({ speech: "voice" });

/** The actor fields a figure that is not a roll part is added to. */
const FIELDS = Object.freeze({ ac: "system.ac.mod", movement: "system.movement.mod", surprise: "system.surprise.avoidsurprise", initiative: "system.initiative.mod", xp: "system.details.xp.bonus" });

/** A finite, nonzero number, else null. */
const some = (v) => (typeof v === "number" && Number.isFinite(v) && v !== 0 ? v : null);

/** The scope fields a roll part takes from a modifier: one alignment, or a disjunction, and `anyOf: [{}]` where the modifier is situational so the reader cannot settle it. Null where a scope and a situational mark cannot both be written. */
function scopeFields(p) {
  const scope = Array.isArray(p.scope) ? p.scope : [];
  if (!scope.length) return p.situational ? { anyOf: [{}] } : {};
  if (scope.length === 1) return { vsAlignment: scope[0], ...(p.situational ? { anyOf: [{}] } : {}) };
  return p.situational ? null : { anyOf: scope.map((vsAlignment) => ({ vsAlignment })) };
}

/** The words of a printed list (one word or an array) that are `allowed`, in print order and once each. */
const wordsIn = (value, allowed) => [...new Set([].concat(value ?? []).filter((w) => allowed.includes(w)))];

/**
 * The attack-kind and range-band fields a roll part takes from a modifier that
 * names either: `attackKinds` (a printed `missile` is `["missile", "thrown"]`,
 * since a thrown item makes a missile attack) and a `rangeBand` gate. `{}`
 * where it names neither, and null where a word it names is not one the roll
 * reader knows, so the modifier is not written wider than its cell.
 */
function attackFields(p) {
  const out = {};
  if (p.attackKinds) {
    const printed = [].concat(p.attackKinds);
    const kinds = wordsIn(printed.flatMap((k) => (k === "missile" ? ["missile", "thrown"] : [k])), ATTACK_KINDS);
    if (!kinds.length) return null;
    out.attackKinds = kinds;
  }
  if (p.rangeBands) {
    const band = wordsIn(p.rangeBands, RANGE_BANDS);
    if (!band.length) return null;
    out.gate = { kind: "rangeBand", band };
  }
  return out;
}

/**
 * What a recorded wound's effect carries for a cell `woundCell` read, every
 * destination and every figure from the cell's own parts:
 *
 * - `statusIds`: each `condition` part's status id.
 * - `changes`: `{key, type, value}` for the fields a change writes: a score's
 *   add, override or scaled share, the armor class a dexterity-for-armor-class
 *   part moves, base movement, surprise, initiative, the experience bonus, the
 *   load (an add at `LOAD6_KEY`, which `effectLoad6` reads back) and an
 *   adventuring throw. An adventuring throw is a target, so its change is the
 *   modifier negated; that is the one place a sign turns. A score that names a
 *   clamp is cut at record time against `scores`; a `roll` score is rolled
 *   once, by `roll(formula)`, and written as an add. A `scale` part makes the
 *   score `roundHalfEven(stored * (1 + figure))` (the rounding of RR p. 10,
 *   "Rounding", of the result and not of the share) and adds that less the
 *   stored score, the stored score read at record time as a clamp is. A part that
 *   counts for armor class alone, for dexterity, writes `system.ac.mod` as the
 *   modifier of the score it makes (the scaled result, or the set
 *   figure) less the modifier of the stored one, the modifiers read by
 *   `modifierOf`; any other armor-class score is a label.
 * - `rollMods`: plain `rollMods` parts (`roll-mods.mjs`) for attack, reaction,
 *   saving and speech throws. A part carries no `ref` or `provides`, so wounds
 *   add and none yields to another. A situational modifier carries `anyOf: [{}]`
 *   (scope readers tell it, never add it); a saving throw or throw named to a
 *   cause carries `when`, which no roll names, so it is reported pending. An attack
 *   modifier narrowed to attack kinds or range bands is written with `attackKinds`
 *   and a `rangeBand` gate, which the attack seam reads. A modifier those
 *   readers cannot narrow (a kind or band on another roll, a `unit`, a scope on a
 *   throw, a situational throw, since the throw reader never reads `anyOf`) is
 *   never written wider than its cell: it is a label.
 * - `labels`: `{key, ...}` for what is stated and not written, and for each roll
 *   part written; the sheet renders them. A label of a part that targets the
 *   prime requisite carries `prime: true`.
 * - `scar`: the cell's `{tier, count}`.
 * - `prime`: `{held, key, changes}`, whether the cell has a part that targets the
 *   prime requisite, the score it resolved to (null while unpicked) and the
 *   `changes` those parts wrote, a subset of `changes` kept apart so a later
 *   pick removes exactly them. A prime part resolves to the class's one key
 *   attribute, else to the `primeRequisite` the row picked among them (any
 *   score where `primeKeys` is empty), else stays a label.
 *
 * With nothing to read (`null`, or a cell that did not apply) it returns nothing.
 *
 * @param {ReturnType<typeof woundCell>} cell
 * @param {{scores?: Record<string, number>, primeKeys?: string[], primeRequisite?: string|null, roll?: (formula: string) => number|null, modifierOf?: (score: number) => number|null}} [options] `scores` are the stored scores, `primeKeys` the class's key attributes (a `prime` part is written at once for exactly one), `primeRequisite` the score the row picked, `roll` evaluates a dice formula, `modifierOf` the system's modifier for a score (null where it answers none), passed in to keep this file Foundry-free; without it an armor-class score is a label
 * @returns {{statusIds: string[], changes: {key: string, type: string, value: number}[], rollMods: object[], labels: object[], scar: {tier: string, count: number}|null, prime: {held: boolean, key: string|null, changes: {key: string, type: string, value: number}[]}}}
 */
export function woundMechanics(cell, { scores = {}, primeKeys = [], primeRequisite = null, roll = null, modifierOf = null } = {}) {
  const out = { statusIds: [], changes: [], rollMods: [], labels: [], scar: null, prime: { held: false, key: null, changes: [] } };
  if (!cell || cell.applied === "none") return out;
  if (cell.scar) out.scar = { tier: cell.scar.tier, count: cell.scar.count };
  const label = (l) => {
    if (!out.labels.some((o) => JSON.stringify(o) === JSON.stringify(l))) out.labels.push(l);
  };
  const change = (key, type, value) => void out.changes.push({ key, type, value });
  if (cell.death) {
    label({ key: "deathBand" });
    return out;
  }
  const scoreLabel = (p, extra = {}) => label({ key: "score", attr: p.attr, op: p.op, figure: p.figure, ac: p.purpose === "ac", ...(p.attr === "prime" ? { prime: true } : {}), ...extra });
  const keys = primeKeys.filter((k) => SCORE_KEYS.includes(k));
  const primeKey = keys.length === 1 ? keys[0] : SCORE_KEYS.includes(primeRequisite) && (!keys.length || keys.includes(primeRequisite)) ? primeRequisite : null;
  for (const p of cell.parts) {
    const changesBefore = out.changes.length;
    switch (p.kind) {
      case "condition":
        if (typeof p.id === "string" && !out.statusIds.includes(p.id)) out.statusIds.push(p.id);
        break;
      case "score": {
        const attr = p.attr === "prime" ? primeKey : p.attr;
        if (p.attr === "prime") { out.prime.held = true; out.prime.key = primeKey; }
        if (!SCORE_KEYS.includes(attr)) { scoreLabel(p); break; }
        const path = `system.scores.${attr}.value`;
        const stored = scores[attr];
        // What a scale makes: the score it leaves, rounded half to even (RR p. 10, "Rounding"); what it adds is that result less the stored score. The figure is the signed share, negative for a loss. Null where the figure or the score is not read.
        const scaled = p.op === "scale" && some(p.figure) !== null && Number.isFinite(stored) ? roundHalfEven(stored * (1 + p.figure)) : null;
        const share = scaled === null ? null : scaled - stored;
        if (p.purpose === "ac") {
          // Core's armor class takes the dexterity modifier alone, so the part moves the modifier the score it makes would give.
          const made = p.op === "set" ? some(p.figure) : scaled;
          const was = attr === "dex" && made !== null && Number.isFinite(stored) && typeof modifierOf === "function" ? modifierOf(stored) : null;
          const now = was === null ? null : modifierOf(made);
          if (!Number.isFinite(was) || !Number.isFinite(now)) scoreLabel(p, { attr });
          else if (now !== was) change(FIELDS.ac, "add", now - was);
        } else if (p.op === "set" && some(p.figure) !== null) change(path, "override", p.figure);
        else if ((p.op === "add" && some(p.figure) !== null) || (p.op === "scale" && share !== null)) {
          const added = p.op === "scale" ? share : p.figure;
          const bound = Number.isFinite(p.clamp) ? p.clamp : null;
          if (bound === null) { if (added !== 0) change(path, "add", added); }
          else if (Number.isFinite(stored)) {
            const after = added < 0 ? Math.max(stored + added, bound) : Math.min(stored + added, bound);
            if (after !== stored) change(path, "add", after - stored);
          } else scoreLabel(p, { attr });
        } else if (p.op === "roll" && typeof p.figure === "string") {
          const negative = p.figure.startsWith("-");
          const formula = negative ? p.figure.slice(1) : p.figure;
          const rolled = typeof roll === "function" ? roll(formula) : null;
          if (Number.isFinite(rolled) && rolled !== 0) {
            change(path, "add", negative ? -rolled : rolled);
            label({ key: "rolled", attr, formula: p.figure, result: negative ? -rolled : rolled, ...(p.attr === "prime" ? { prime: true } : {}) });
          } else scoreLabel(p, { attr });
        } else scoreLabel(p, { attr });
        break;
      }
      case "movement":
        if (p.op === "add" && p.of === "base" && some(p.figure) !== null) change(FIELDS.movement, "add", p.figure);
        else label({ key: "movement", op: p.op, of: p.of, figure: p.figure });
        break;
      case "modifier": {
        const figure = some(p.figure);
        const detail = [p.on, ...(p.scope ?? []), ...(p.attackKinds ?? []), ...(p.rangeBands ?? [])].filter(Boolean).join(", ");
        const shown = { key: "roll", roll: p.roll, figure: p.figure, ...(p.unit ? { unit: p.unit } : {}), ...(detail ? { detail } : {}), ...(p.situational ? { situational: true } : {}) };
        const hand = () => label({ ...shown, hand: true });
        const part = (extra) => {
          out.rollMods.push({ on: p.roll, key: `${p.roll}${out.rollMods.length}`, value: figure, ...extra });
          label({ ...shown, hand: false });
        };
        const scope = scopeFields(p);
        const narrowed = p.attackKinds || p.rangeBands || p.unit;
        const aimed = p.roll === "attack" && !p.unit ? attackFields(p) : null;
        if (figure === null || scope === null) { hand(); break; }
        if (aimed) part({ ...scope, ...aimed });
        else if (p.roll === "reaction" && !narrowed) part(scope);
        else if (p.roll === "save" && !p.attackKinds && !p.rangeBands && !p.unit) part({ ...(p.on ? { when: circumstanceOf(p.on) ?? p.on } : {}), ...scope });
        else if (p.roll === "throw" && !narrowed && !p.scope?.length) {
          const adventuring = p.on ? matchProficiency(p.on, ADVENTURING_THROWS)?.name : null;
          const when = p.on ? circumstanceOf(THROW_CIRCUMSTANCES.get(printKey(p.on))) : null;
          if (adventuring && !p.situational) { change(`system.adventuring.${adventuring}`, "add", -figure); label({ ...shown, hand: false }); }
          else if (when && !p.situational) part({ mode: "add", when, ...scope });
          else hand();
        } else if ((p.roll === "surprise" || p.roll === "initiative") && !narrowed && !p.situational && !p.scope?.length) change(FIELDS[p.roll], "add", figure);
        else if (p.roll === "xp" && p.unit === "pct" && !p.situational && !p.scope?.length) {
          change(FIELDS.xp, "add", figure);
          if (p.until) label({ key: "until", until: p.until });
        } else hand();
        break;
      }
      case "load":
        if (some(p.sixths) !== null) change(LOAD6_KEY, "add", p.sixths);
        else label({ key: "load", sixths: p.sixths });
        break;
      case "bar": label({ key: "bar", activity: p.activity }); break;
      case "aid": label({ key: "aid", item: p.item, count: p.count }); break;
      case "rest": label({ key: "rest", turns: p.turns, every: p.every }); break;
      case "death": label({ key: "death", every: p.every }); break;
      case "other": label({ key: "other" }); break;
      default: break;
    }
    if (p.kind === "score" && p.attr === "prime") out.prime.changes.push(...out.changes.slice(changesBefore));
  }
  return out;
}
