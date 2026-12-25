// @ts-check
/**
 * Ending the spells that stand on a creature: which of them a `dispel` row may
 * reach, the attack throw made against each, and the entry the result leaves on
 * the cast's card (RR p. 216; the curses' own form, RR p. 240). A spell's armor
 * class is its creator's caster level less the caster's, so a throw needs both.
 * Only what a cast of this module wrote is known to stand; anything else on the
 * creature is the Judge's. A result can be changed by hand on the card
 * (`askEnds`), whatever the throws gave.
 */
import { askBoard } from "../lib/throw-dialog.mjs";
import { attackDie, attackHits, rollThrow } from "../lib/throws.mjs";
import { escape as esc, numOrNull } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { spellEffectOf } from "./spell-effect.mjs";

/** The card press that changes which spells ended. */
export const ENDS_ACTION = "magicCastEnds";

/** What a `dispel` row's `target` narrows it to: curses alone, or one spell of all that stand. Blank reaches every spell but a curse. */
const DISPEL_REACH = Object.freeze({ curse: "curse", one: "one" });

/** The conditions whose spells no dispelling ends (RR p. 216). */
const LASTING = Object.freeze(["petrified", "diseased"]);

/** @typedef {(key: string, data?: Record<string, unknown>) => string} Loc */

/** @typedef {{id: string, name?: string, statuses?: Iterable<string>, flags?: object, toObject: () => object}} EffectLike */

/** @typedef {{name: string, curse: boolean, self: boolean}} SpellRead  what the world says of the spell behind an effect: whether it is a curse, and whether it is cast on the caster alone */

/** @typedef {{castId: string, name: string, level: number | null, ac?: number, target?: number, rolled?: number, ended: boolean, chosen?: boolean, hand?: boolean}} SpellThrow  one spell the row reached and what came of it; `chosen` is false for one a single-spell row passed over */

/** @typedef {{level: number | null, attack: number | null, by?: number}} Dispeller  the caster's level and attack throw, and the modifier typed for the throws */

/** @typedef {{castId: string, spellUuid: string, casterUuid: string, role: string, casterLevel?: number | undefined, pending?: object}} SpellRecord */

/** @typedef {{record: SpellRecord, recipient: boolean, effects: EffectLike[]}} StandingCast */

/** @typedef {{state?: string, saved?: boolean | null, lifted?: Array<{_id?: string}>, ends?: SpellThrow[], [key: string]: unknown}} DispelEntry */

/** @typedef {{actor: {effects: Iterable<EffectLike> & {has: (id: string) => boolean}}}} Found */

/** @typedef {{spellRead?: (record: {spellUuid: string, casterUuid: string}) => Promise<SpellRead>, endRecords: (actor: object, ids: string[]) => Promise<unknown>, restoreRecords?: (actor: object, datas: object[]) => Promise<unknown>, throwDie?: (by: number) => Promise<{total: number, natural: number | null}>, pickOne?: (count: number) => Promise<number>}} DispelDeps */

/**
 * The effects of each cast that stands on a creature, by cast.
 * @param {Iterable<EffectLike>} effects
 * @param {string} castId  the dispelling cast, which never ends itself
 * @returns {Map<string, StandingCast>}
 */
function castsOn(effects, castId) {
  /** @type {Map<string, StandingCast>} */
  const out = new Map();
  for (const effect of effects) {
    const record = /** @type {SpellRecord | null} */ (spellEffectOf(effect));
    if (!record || record.castId === castId || record.pending) continue;
    const held = out.get(record.castId) ?? { record, recipient: false, effects: [] };
    held.effects.push(effect);
    if (record.role === "recipient") held.recipient = true;
    held.record = { ...held.record, casterLevel: held.record.casterLevel ?? record.casterLevel };
    out.set(record.castId, held);
  }
  return out;
}

/**
 * The spells on a creature a row reaches. The caster's own marker of a spell
 * cast elsewhere is not a spell on the caster and is left out.
 * @param {{target?: string}} row
 * @param {Iterable<EffectLike>} effects
 * @param {string} castId
 * @param {DispelDeps} deps
 * @returns {Promise<SpellThrow[]>}
 */
async function spellsReached(row, effects, castId, deps) {
  const out = [];
  for (const [id, held] of castsOn(effects, castId)) {
    const read = (await deps.spellRead?.(held.record)) ?? { name: "", curse: false, self: false };
    const lasting = held.effects.some((e) => Array.from(e.statuses ?? []).some((s) => LASTING.includes(s)));
    if (!held.recipient && !read.self) continue;
    if (read.curse !== (row.target === DISPEL_REACH.curse) || (lasting && !read.curse)) continue;
    out.push({ castId: id, name: read.name || (held.effects[0]?.name ?? ""), level: held.record.casterLevel ?? null, ended: false });
  }
  return out;
}

/**
 * The throw against one spell. A spell whose caster's level is not known, or a
 * caster with no attack throw, is thrown at by nobody and left to the Judge.
 * @param {SpellThrow} spell
 * @param {Dispeller} caster
 * @param {DispelDeps} deps
 * @returns {Promise<SpellThrow>}
 */
async function throwAt(spell, { level, attack, by = 0 }, deps) {
  if (spell.level === null || level === null || attack === null) return spell;
  const ac = spell.level - level;
  const target = attack + ac;
  const { total, natural } = await (deps.throwDie ?? liveThrow)(by);
  return { ...spell, ac, target, rolled: total, ended: attackHits({ natural, total, target }) };
}

/**
 * @param {number} asked  the modifier typed on the cast's board
 * @returns {Promise<{total: number, natural: number | null}>}
 */
async function liveThrow(asked) {
  const { total, natural } = await rollThrow({ formula: attackDie(), asked });
  return { total, natural };
}

/**
 * End the casts named: their records leave the creature.
 * @param {Found} found
 * @param {string[]} casts
 * @param {DispelDeps} deps
 * @returns {Promise<object[]>} the records as they stood, for an Undo
 */
async function endCasts({ actor }, casts, deps) {
  const gone = [...actor.effects].filter((e) => casts.includes(spellEffectOf(e)?.castId ?? ""));
  const datas = gone.map((e) => e.toObject());
  if (gone.length > 0) await deps.endRecords(actor, gone.map((e) => e.id));
  return datas;
}

/**
 * The entry a `dispel` row leaves on one creature: a throw against each spell it
 * reaches, or against one drawn at random where it reaches only one, and the
 * spells whose throw hit taken off.
 * @param {{row: {target?: string}, card: {castId: string}, caster: Dispeller, found: Found, deps: DispelDeps, base: DispelEntry}} ctx
 * @returns {Promise<DispelEntry>}
 */
export async function dispelEntry({ row, card, caster, found, deps, base }) {
  const reached = await spellsReached(row, found.actor.effects, card.castId, deps);
  const only = row.target === DISPEL_REACH.one && reached.length > 1 ? await (deps.pickOne ?? randomIndex)(reached.length) : null;
  /** @type {SpellThrow[]} */
  const ends = [];
  for (const [i, spell] of reached.entries()) ends.push(only === null || only === i ? await throwAt(spell, caster, deps) : { ...spell, chosen: false });
  const lifted = await endCasts(found, ends.filter((s) => s.ended).map((s) => s.castId), deps);
  return { ...base, state: "applied", ends, lifted, recordIds: [] };
}

/**
 * @param {number} count
 * @returns {Promise<number>} an index below `count`, each as likely
 */
async function randomIndex(count) {
  const roll = await new Roll(`1d${count}`).evaluate();
  return (roll.total) - 1;
}

/**
 * The spells a request asks to have ended, by hand; null where it asks nothing
 * this entry can do: only the spells the throws met can be named.
 * @param {unknown} request
 * @param {unknown} row
 * @param {unknown} entry
 * @returns {string[] | null}
 */
export function endsClaim(request, row, entry) {
  const { ends } = /** @type {{ends?: unknown}} */ (request);
  const stored = /** @type {DispelEntry | undefined} */ (entry);
  if (/** @type {{type?: string} | undefined} */ (row)?.type !== "dispel" || !Array.isArray(ends) || stored?.state !== "applied") return null;
  const known = new Set((stored.ends ?? []).map((s) => s.castId));
  const wanted = ends.map(String);
  return wanted.every((id) => known.has(id)) ? wanted : null;
}

/**
 * The entry with exactly the named spells ended: one that had ended and is no
 * longer named is put back, and one newly named is taken off.
 * @param {{entry: DispelEntry, wanted: string[], found: Found, deps: DispelDeps}} ctx
 * @returns {Promise<DispelEntry>}
 */
export async function setEnds({ entry, wanted, found, deps }) {
  const lifted = entry.lifted ?? [];
  const castOf = (/** @type {object} */ data) => spellEffectOf(data)?.castId ?? "";
  const back = lifted.filter((d) => !wanted.includes(castOf(d)));
  if (back.length > 0) await deps.restoreRecords?.(found.actor, back);
  const fresh = await endCasts(found, wanted, deps);
  return {
    ...entry,
    lifted: [...lifted.filter((d) => wanted.includes(castOf(d))), ...fresh],
    ends: (entry.ends ?? []).map((s) => (s.ended === wanted.includes(s.castId) ? s : { ...s, ended: !s.ended, hand: s.hand !== true })),
  };
}

/**
 * What the card says of each spell the row met: its armor class, the throw and
 * what came of it.
 * @param {DispelEntry | undefined} entry
 * @param {Loc} loc
 * @returns {string[]}
 */
export function endsLines(entry, loc) {
  if (!entry?.ends || entry.state === "pending") return [];
  if (entry.ends.length === 0) return entry.saved === true ? [] : [loc("dispel.none")];
  return entry.ends.map((s) => {
    const result = loc(s.ended ? "dispel.ended" : "dispel.stands");
    const thrown = numOrNull(s.rolled) === null ? loc(s.chosen === false ? "dispel.passed" : "dispel.unread") : loc("dispel.throw", { ac: signed(s.ac ?? 0), rolled: s.rolled, target: s.target });
    return loc("dispel.line", { name: s.name, thrown, result, hand: s.hand ? ` (${loc("dispel.hand")})` : "" });
  });
}

/**
 * The press that changes which spells ended, where the seat may.
 * @param {{row: {type?: string}, entry: DispelEntry | undefined, data: Record<string, string>, may: boolean}} at
 * @param {Loc} loc
 * @returns {Array<import("../lib/roll-card.mjs").RollCardAction>}
 */
export function endsActions({ row, entry, data, may }, loc) {
  if (!may || row.type !== "dispel" || entry?.state !== "applied" || !entry.ends?.length) return [];
  return [{ action: ENDS_ACTION, label: loc("button.ends"), icon: "fa-solid fa-pen", data, tooltip: loc("tip.endsPress") }];
}

/**
 * Ask which of the spells an entry met have ended; null where the seat closes
 * the window or changes nothing.
 * @param {DispelEntry | undefined} entry
 * @param {string} name  the creature's
 * @param {Loc} loc
 * @returns {Promise<string[] | null>}
 */
export async function askEnds(entry, name, loc) {
  const ends = entry?.ends ?? [];
  if (ends.length === 0) return null;
  const boxes = ends.map((s, i) => `<div class="form-group"><label for="acks-extras-end-${i}">${esc(s.name)}</label><div class="form-fields"><input type="checkbox" id="acks-extras-end-${i}" name="end${i}"${s.ended ? " checked" : ""} /></div></div>`);
  const said = /** @type {string[] | null} */ (await askBoard({
    title: loc("dispel.title", { name }),
    content: `<p class="hint">${esc(loc("dispel.hint"))}</p>${boxes.join("")}`,
    read: (valueOf) => ends.filter((_s, i) => valueOf(`end${i}`) === "1").map((s) => s.castId),
    once: { icon: "fa-solid fa-check", label: loc("amount.use") },
  }));
  if (said === null) return null;
  return ends.every((s) => s.ended === said.includes(s.castId)) ? null : said;
}
