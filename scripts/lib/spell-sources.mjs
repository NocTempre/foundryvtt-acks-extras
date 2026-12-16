// @ts-check
/**
 * The castable-spell register: ONE answer to "what can this character cast,
 * and what would a cast on itself write on it". Nothing here knows a spell's
 * rows or a tradition's pools; those belong to the providers.
 *
 * A SOURCE (`registerSpellSource`) is a kind of place a character gets a spell
 * from: magic's repertoire registers one, magic items' scrolls and a
 * monster's spell-like abilities register theirs. It answers what it holds
 * for an actor. The REACH (`registerSpellReach`) has one owner, magic, and
 * decides what a cast of one of those spells writes on its caster. The
 * register merges one spell seen through two sources, asks the reach once per
 * merged spell, and hands readers the result: `castableSpells` for a sheet,
 * `availableRollMods` for `recordParts`' `entries` option, so an available
 * grant is narrowed, tested and stacked exactly as a recorded one is.
 *
 * Nothing reads a seat: `viewer` is passed to a source, which decides what a
 * non-GM viewer may be told (an unidentified scroll names no spell).
 * Foundry-free.
 */
import { MODULE_ID } from "./constants.mjs";
import { cookbookId } from "./library.mjs";
import { actorAlignment } from "./actor-read.mjs";
import { foldName } from "./name-match.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** A name's folded form for matching, `name-match.mjs`'s fold, re-exported for the callers that import it from here. */
export { foldName };

/** @typedef {import("./library.mjs").LibraryDoc} SpellDoc a spell document or index row */

/** @typedef {"ok" | "unknown" | "none"} SpellCapacity what a cast would find now */

/** @typedef {Record<string, unknown>} CasterLevel a source's `{value, source, parts}`, or what it resolves */

/** @typedef {Record<string, unknown>} SpellCall the one object every source and the reach share for one `castableSpells` call */

/** @typedef {object | null} SpellViewer who is asking: a source decides what that seat may be told */

/** @typedef {{cookbookId: string, uuid: string, uuids: string[], name: string, key: string}} SpellRef a spell's identity; `name` is the spell's own, `key` its folded form */

/**
 * What a source answers for one spell it holds.
 * @typedef {object} SpellHolding
 * @property {SpellDoc} spell
 * @property {string | null} itemId the item that holds the spell
 * @property {CasterLevel | null} casterLevel
 * @property {SpellCapacity} capacity
 * @property {string} cite
 * @property {SpellDoc | null} twin the library document the spell is a copy of, where the source has read it
 */

/** @typedef {(actor: Actor.Stored, options: {viewer: SpellViewer, call: SpellCall}) => unknown} SpellSource answers a list of what the source holds; `readHolding` reads each row */

/** @typedef {(actor: Actor.Stored, options: {viewer: SpellViewer}) => Promise<unknown>} SpellReady */

/** @typedef {{spell: SpellDoc, itemId: string | null, casterLevel: CasterLevel | null, capacity: SpellCapacity, source: string, cite: string}} ReachEntry the merged spell a reach is asked about */

/** @typedef {{onSelf: boolean | null, selfParts: object[]}} ReachAnswer */

/** @typedef {(actor: Actor.Stored, entry: ReachEntry, call: SpellCall) => ReachAnswer | null | undefined} SpellReach */

/**
 * One castable spell, merged over the sources that hold it.
 * @typedef {object} SpellEntry
 * @property {string} key
 * @property {{cookbookId: string, uuid: string, name: string}} spellRef
 * @property {string} source the kind that speaks for the spell
 * @property {string[]} sources every kind that holds it
 * @property {string | null} itemId
 * @property {CasterLevel | null} casterLevel
 * @property {SpellCapacity} capacity
 * @property {string} cite
 * @property {boolean | null} onSelf whether a cast lands on the caster, null where that cannot be told
 * @property {object[]} selfParts the roll-mod parts a cast on itself would write
 */

/**
 * The verdicts a source gives of whether a spell can be cast now, best first.
 * @type {Readonly<{ok: "ok", unknown: "unknown", none: "none"}>}
 */
export const SPELL_CAPACITY = Object.freeze({ ok: "ok", unknown: "unknown", none: "none" });

/**
 * How much a capacity is worth when two sources see one spell: the better one speaks for the spell.
 * @type {Readonly<Record<SpellCapacity, number>>}
 */
const CAPACITY_RANK = Object.freeze({ ok: 2, unknown: 1, none: 0 });

/**
 * The identity of a spell, in the order a row names it: the cookbook id (the
 * copy's own, else its library twin's), then the uuids (its own, the compendium
 * document it was copied from, the twin's), then the folded name.
 *
 * @param {SpellDoc | null | undefined} spell
 * @param {SpellDoc | null} [twin]  the library document the spell is a copy of, where the caller has read it
 * @returns {SpellRef}
 */
export function spellRefOf(spell, twin = null) {
  const uuids = [spell?.uuid, spell?._stats?.compendiumSource, twin?.uuid].map((u) => u ?? "").filter(Boolean);
  return {
    cookbookId: cookbookId(spell) || cookbookId(twin),
    uuid: spell?.uuid ?? "",
    uuids: [...new Set(uuids)],
    name: spell?.name ?? "",
    key: foldName(spell?.name),
  };
}

/**
 * Whether two refs are one spell, by the same order a row names one: cookbook id, else uuid, else folded name.
 * @param {SpellRef} a
 * @param {SpellRef} b
 * @returns {boolean}
 */
function sameSpell(a, b) {
  if (a.cookbookId && b.cookbookId) return a.cookbookId === b.cookbookId;
  if (a.uuids.length && b.uuids.length) return a.uuids.some((u) => b.uuids.includes(u));
  return Boolean(a.key) && a.key === b.key;
}

/* -------------------------------------------- */
/*  The registry                                 */
/* -------------------------------------------- */

/** @type {Map<string, SpellSource>} */
const sources = new Map();

/** @type {SpellReach | null} */
let reach = null;

/**
 * The awaited loads each source and the reach declared (`registerSpellSource`, `registerSpellReach`), by the function they belong to.
 * @type {Map<SpellSource | SpellReach, SpellReady>}
 */
const readies = new Map();

// eslint-disable-next-line @typescript-eslint/no-empty-function -- a registration that took nothing has nothing to remove
const NOTHING_TO_REMOVE = () => {};

/**
 * A provider's call, with a throw reported and its answer left out.
 * @template T
 * @param {string} what
 * @param {() => T} fn
 * @param {T} fallback
 * @returns {T}
 */
function attempt(what, fn, fallback) {
  try {
    return fn();
  } catch (err) {
    console.error(`${MODULE_ID} | a spell ${what} failed; it is left out`, err);
    return fallback;
  }
}

/**
 * Register a kind of place a character gets spells from. `source(actor,
 * {viewer, call})` answers `[{spell, itemId, casterLevel, capacity, cite?,
 * twin?}]`: `spell` the document, `itemId` the item that holds it,
 * `casterLevel` `{value, source, parts}` or null where none resolves,
 * `capacity` `"ok"`, `"none"` or `"unknown"` (what a cast would find now), `cite`
 * the spell's page reference and `twin` its library document where the source
 * has read it. `call` is one object shared by every source and the reach for the
 * duration of one `castableSpells` call, for a provider's per-call scratch.
 * Registering a kind again replaces its source. A source that throws is
 * reported and contributes nothing. Returns the function that removes it.
 *
 * A source reads synchronously, so what it reads must be held first: `ready(actor,
 * {viewer})` is the load a caller that can wait awaits (`spellSourcesReady`) before
 * it asks, and a source with nothing to load gives none.
 *
 * @param {string} kind
 * @param {SpellSource | null | undefined} source
 * @param {SpellReady | null} [ready]
 * @returns {() => void}
 */
export function registerSpellSource(kind, source, ready = null) {
  if (!kind || typeof source !== "function") return NOTHING_TO_REMOVE;
  sources.set(kind, source);
  if (typeof ready === "function") readies.set(source, ready);
  return () => {
    if (sources.get(kind) === source) sources.delete(kind);
    readies.delete(source);
  };
}

/**
 * Register the reach: what a cast of an entry would write on its own caster.
 * `reach(actor, entry, call)` answers `{onSelf, selfParts}`: `onSelf` true where
 * a cast lands on the caster, false where it does not and null where that cannot
 * be told, and `selfParts` the lib roll-mod parts that cast would write there,
 * `[]` where none. The register has one reach; registering again replaces it.
 * `ready(actor, {viewer})` is what the reach reads that a caller must await
 * (`spellSourcesReady`). Returns the function that removes it.
 *
 * @param {SpellReach | null | undefined} fn
 * @param {SpellReady | null} [ready]
 * @returns {() => void}
 */
export function registerSpellReach(fn, ready = null) {
  if (typeof fn !== "function") return NOTHING_TO_REMOVE;
  reach = fn;
  if (typeof ready === "function") readies.set(fn, ready);
  return () => {
    if (reach === fn) reach = null;
    readies.delete(fn);
  };
}

/**
 * Resolves once what every source and the reach read for this actor is held, so
 * `castableSpells` and `availableRollMods` answer whole. A load that rejects is
 * reported and does not hold the others.
 *
 * @param {Actor.Stored} actor
 * @param {{viewer?: SpellViewer, kinds?: string[]|null}} [options] the same narrowing `castableSpells` takes
 * @returns {Promise<void>}
 */
export async function spellSourcesReady(actor, { viewer = null, kinds = null } = {}) {
  /** @type {Array<[string, SpellReady]>} */
  const waits = [];
  for (const [kind, source] of sources) {
    if (kinds && !kinds.includes(kind)) continue;
    const load = readies.get(source);
    if (load) waits.push([`source (${kind})`, load]);
  }
  const reachLoad = reach ? readies.get(reach) : undefined;
  if (reachLoad) waits.push(["reach", reachLoad]);
  await Promise.all(
    waits.map(async ([what, ready]) => {
      try {
        await ready(actor, { viewer });
      } catch (err) {
        console.error(`${MODULE_ID} | a spell ${what} could not load what it reads; it answers with what is held`, err);
      }
    }),
  );
}

/**
 * A capacity word the register knows, else `unknown`.
 * @param {unknown} value
 * @returns {SpellCapacity}
 */
function capacityOf(value) {
  if (value === SPELL_CAPACITY.ok || value === SPELL_CAPACITY.none) return value;
  return SPELL_CAPACITY.unknown;
}

/**
 * One row a source answered, read into what the register keeps; null where it holds no spell.
 * @param {unknown} raw
 * @returns {SpellHolding | null}
 */
function readHolding(raw) {
  if (!isRecord(raw) || !isRecord(raw["spell"])) return null;
  const { itemId, casterLevel, twin, cite } = raw;
  return {
    spell: /** @type {SpellDoc} */ (raw["spell"]),
    itemId: typeof itemId === "string" ? itemId : null,
    casterLevel: isRecord(casterLevel) ? casterLevel : null,
    capacity: capacityOf(raw["capacity"]),
    cite: typeof cite === "string" ? cite : "",
    twin: isRecord(twin) ? /** @type {SpellDoc} */ (twin) : null,
  };
}

/**
 * What a reach said of whether a cast lands on the caster, true or false, null where it could not tell.
 * @param {ReachAnswer | null | undefined} asked
 * @returns {boolean | null}
 */
function onSelfOf(asked) {
  const onSelf = asked?.onSelf;
  return typeof onSelf === "boolean" ? onSelf : null;
}

/**
 * Every spell the actor can cast, from every registered source, one entry per
 * spell. A spell two sources both hold is one entry: the source with the better
 * capacity speaks for it (the first registered on a tie) and the others are
 * named in `sources`. Each entry's reach is asked once, of the entry that
 * speaks, at that source's caster level.
 *
 * `capacity` is `"none"` where the actor knows the spell and has nothing left
 * to cast it with; the entry is kept, since the spell is castable again once a
 * slot returns. A spell the actor cannot cast at all is never returned: its
 * source leaves it out.
 *
 * @param {Actor.Stored} actor
 * @param {object} [options]
 * @param {SpellViewer} [options.viewer]  who is asking; a source decides what that seat may be told
 * @param {string[] | null} [options.kinds]  only these sources
 * @returns {SpellEntry[]}
 */
export function castableSpells(actor, { viewer = null, kinds = null } = {}) {
  /** @type {SpellCall} */
  const call = {};
  /** @type {Array<{ref: SpellRef, members: Member[]}>} */
  const groups = [];
  for (const [kind, source] of sources) {
    if (kinds && !kinds.includes(kind)) continue;
    /** @type {unknown} */
    const answered = attempt(`source (${kind})`, () => source(actor, { viewer, call }), []);
    for (const raw of Array.isArray(answered) ? answered : []) {
      const held = readHolding(raw);
      if (!held) continue;
      const ref = spellRefOf(held.spell, held.twin);
      /** @type {Member} */
      const entry = { kind, ref, spell: held.spell, itemId: held.itemId, casterLevel: held.casterLevel, capacity: held.capacity, cite: held.cite };
      const group = groups.find((g) => sameSpell(g.ref, ref));
      if (group) group.members.push(entry);
      else groups.push({ ref, members: [entry] });
    }
  }
  return groups.map(({ members }) => entryOf(actor, call, members));
}

/**
 * One source's holding of a spell, tagged with the kind that answered.
 * @typedef {Omit<SpellHolding, "twin"> & {kind: string, ref: SpellRef}} Member
 */

/**
 * The merged entry of one spell: the member with the best capacity speaks for it, and the reach is asked once of that member.
 * @param {Actor.Stored} actor
 * @param {SpellCall} call
 * @param {Member[]} members the holdings of one spell, at least one
 * @returns {SpellEntry}
 */
function entryOf(actor, call, members) {
  const winner = members.reduce((best, m) => (CAPACITY_RANK[m.capacity] > CAPACITY_RANK[best.capacity] ? m : best));
  const asked = reach
    ? attempt(
        "reach",
        () => reach?.(actor, { spell: winner.spell, itemId: winner.itemId, casterLevel: winner.casterLevel, capacity: winner.capacity, source: winner.kind, cite: winner.cite }, call),
        null,
      )
    : null;
  const onSelf = onSelfOf(asked);
  return {
    key: winner.ref.cookbookId || winner.ref.uuid || winner.ref.key,
    spellRef: { cookbookId: winner.ref.cookbookId, uuid: winner.ref.uuid, name: winner.ref.name },
    source: winner.kind,
    sources: [...new Set(members.map((m) => m.kind))],
    itemId: winner.itemId,
    casterLevel: winner.casterLevel,
    capacity: winner.capacity,
    cite: winner.cite,
    onSelf,
    selfParts: onSelf === true && Array.isArray(asked?.selfParts) ? asked.selfParts : [],
  };
}

/**
 * The `ALIGNMENTS` key an actor's sheet names, or null; `actor-read.mjs` carries no types, so its answer is stated here.
 * @type {(actor: Actor.Stored) => string | null}
 */
const alignmentOf = actorAlignment;

/**
 * The parts a cast on itself would write on the actor, for every castable spell
 * that lands there, in `rollModsOf`'s entry shape (`effect` null, since no
 * record exists) with the `source` kind added. Hand it to `recordParts` as
 * `entries` after the recorded ones: a record that exists wins a tie, and an
 * available part never displaces one.
 *
 * @param {Actor.Stored} actor
 * @param {{viewer?: SpellViewer, kinds?: string[] | null}} [options]
 * @returns {Array<{effect: null, id: string|null, label: string, cite: string, sourceAlignment: string|null, part: object, source: string}>}
 */
export function availableRollMods(actor, { viewer = null, kinds = null } = {}) {
  const sourceAlignment = alignmentOf(actor) ?? null;
  const landing = castableSpells(actor, { viewer, kinds }).filter((entry) => entry.onSelf === true);
  return landing.flatMap((entry) => entry.selfParts.map((part) => ({
    effect: null,
    id: entry.spellRef.cookbookId || null,
    label: entry.spellRef.name,
    cite: entry.cite,
    sourceAlignment,
    part,
    source: entry.source,
  })));
}
