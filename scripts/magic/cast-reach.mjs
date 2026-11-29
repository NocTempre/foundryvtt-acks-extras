/* global fromUuidSync */
/**
 * What a cast of a spell would write on its own caster: the reach the
 * castable-spell register (`lib/spell-sources.mjs`) asks of magic. A cast's
 * rows each name who they apply to, and the spell names what it is aimed at, so
 * the caster is a recipient of a row where the row is aimed at itself, or where
 * the spell's target model admits a creature standing where the caster stands
 * and the target gates (`cast-gates.mjs`) do not leave it out. The rows kept are
 * built into the parts a record would carry (`modParts`), at the source's
 * caster level.
 *
 * Every option of a choice group counts: the caster has not chosen yet, and the
 * register answers what it could write. The two forms of a reversible spell
 * both count. Reads the world through lookups passed in, one set per
 * `castableSpells` call (`twinLookups`).
 */
import { rowsOf, rowsOfMode, aimedAtSelf, hasReversedRows, CAST_MODES } from "./cast-rows.mjs";
import { modParts } from "./cast-mods.mjs";
import { targetGate } from "./cast-gates.mjs";
import { castGateExtrasOf } from "./cast-spell.mjs";
import { invocationFigure } from "./cast-level.mjs";
import { byCookbookId } from "../lib/library.mjs";
import { racesReady } from "../lib/actor-read.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** The subjects a row names for what the cast is aimed at; a creature standing where the caster stands is one of them. */
const AIMED = Object.freeze(["target", "recipient", "area"]);

/** The target models that admit a creature standing where the caster stands: a blank model counts, since a grants row names none. */
const ADMITS_CASTER = Object.freeze(["self", "creature", "recipient", "hdPool", "area"]);

/** The models no creature stands in. */
const NOT_A_CREATURE = Object.freeze(["object", "structure"]);

/**
 * The lookups a spell's twin is read through, built once for one
 * `castableSpells` call and kept on its `call` object: each cookbook id is read
 * from the library once (`byCookbookId`, which answers what is held and loads a
 * twin it lacks by id, never a shelf), and the answer, a miss included, stands
 * for the call.
 *
 * @param {object} call  the register's per-call scratch
 * @returns {{byCookbookId: (type: string, id: string) => object|null, fromUuidSync: (uuid: string) => object|null}}
 */
export function twinLookups(call) {
  if (call.lookups) return call.lookups;
  const seen = new Map();
  call.lookups = {
    byCookbookId: (type, id) => {
      if (!id) return null;
      const key = `${type}:${id}`;
      if (!seen.has(key)) seen.set(key, byCookbookId(type, id));
      return seen.get(key);
    },
    fromUuidSync: (uuid) => fromUuidSync(uuid),
  };
  return call.lookups;
}

/**
 * What the reach reads that must be held before it is asked: the classes and
 * races a creature's kinds are read from, which `targetGate` reads for each row
 * aimed at a creature. Asked only of an actor that carries a spell, since the
 * reach is asked of nothing else. A spell's twin is the repertoire source's own wait.
 */
export const selfReachReady = (actor) => ([...(actor?.items ?? [])].some((i) => i.type === ITEM_TYPE.spell) ? racesReady() : undefined);

/**
 * The reach of a cast on its caster, as the register asks it.
 *
 * `onSelf` is true where a cast writes at least one row on the caster, false
 * where it writes none (a spell with no rows, one aimed at objects or a
 * structure, or one whose gates leave the caster out), and null where the spell
 * is aimed at something special and no row is aimed at the caster itself.
 * `selfParts` are the parts those rows build.
 *
 * @param {{lookups?: (call: object) => object}} [deps]
 * The cap the rows are read at is the entry's `cap`, else the one the repertoire
 * source put on `call.caps` for the entry's spell.
 *
 * @returns {(actor: object, entry: {spell: object, casterLevel: object|null, cap?: number|null}, call?: object) => {onSelf: boolean|null, selfParts: object[]}}
 */
export function makeSelfReach({ lookups = twinLookups } = {}) {
  return (actor, entry, call = {}) => {
    const spell = entry.spell;
    const look = lookups(call);
    const rows = rowsOf(spell, look).rows;
    if (!rows.length) return { onSelf: false, selfParts: [] };
    // A row bounded by the invocation level, or a figure keyed on it, is read at the tradition's cap; with no cap none stands. The register's entry carries no cap, so it is read from the call the repertoire source left it on.
    const at = { invocationLevel: invocationFigure(entry.cap ?? call.caps?.get(spell)) };
    const extras = castGateExtrasOf(spell, look, at);
    const model = String(extras.target?.model ?? "");
    const level = Number.isFinite(entry.casterLevel?.value) ? entry.casterLevel.value : null;
    const kept = [];
    let undecided = false;
    for (const mode of hasReversedRows(rows) ? [CAST_MODES.normal, CAST_MODES.reversed] : [CAST_MODES.normal]) {
      for (const keyed of rowsOfMode(rows, mode, at)) {
        const { row } = keyed;
        if (aimedAtSelf(row)) kept.push(keyed);
        else if (!AIMED.includes(row.appliesTo) || NOT_A_CREATURE.includes(model)) continue;
        else if (model && !ADMITS_CASTER.includes(model)) undecided = true;
        else if (targetGate({ actor, extras, row, level }).affected) kept.push(keyed);
      }
    }
    if (!kept.length) return { onSelf: undecided ? null : false, selfParts: [] };
    return { onSelf: true, selfParts: modParts(kept, { level, actorType: actor?.type ?? "character", save: extras.save ?? null }).parts };
  };
}

/** The register's reach: what a cast of a spell writes on its own caster. */
export const selfReach = makeSelfReach();
