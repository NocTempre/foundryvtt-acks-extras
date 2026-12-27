/* global game */
/**
 * Repertoires drawn from the imported spells — what a spellcasting creature
 * carries when the page prints a slot count and no names.
 *
 * Two readers of a slot count and one draw. `slotsFromCells` reads a
 * template grid's slot column ("2 1 - - -") and `slotsOfClass` a class
 * document's grid at a level; both answer `{1: n, …, 6: n}`, which
 * `coreSlotsPatch` writes onto the system's `spells` block and
 * `slotsOfSystem` reads back. `repertoireFor` draws as many spells of each
 * level as the slots say, at random, from the class picker's own list for a
 * class document or from every spell of a tradition when only the tradition
 * is named; `spellPayload` is the embedded copy a creature carries;
 * `spellsByName` resolves a printed name against the world's spells. See
 * docs/magic/DECISIONS.md, "A creature's repertoire is drawn to its slots".
 *
 * `makeRepertoireSource` is the same spell items read the other way: what a
 * character can cast now, registered with lib's castable-spell register.
 */
import { MODULE_ID, FLAG_SPELL } from "./constants.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { docOf } from "../lib/util.mjs";
import { stripForCopy } from "../lib/doc-copy.mjs";
import { libraryHeld, openPacks } from "../lib/library.mjs";
import { classByPrintedName } from "../classes/registry.mjs";
import { choosableSpells } from "../classes/grants.mjs";
import { drawEach, drawsByList, SLOT_LEVELS, slotLists, slotsOfClass } from "./slot-lists.mjs";
import { foldKey, extrasUnder, spellTraditions } from "./spell-logic.mjs";
import { levelUnder, scanMonsterSpells, titleIndex } from "./spell-names.mjs";
import { libraryTwin } from "./summon-spell.mjs";
import { casterLevel } from "./cast-level.mjs";
import { cookbookId } from "../lib/library.mjs";

export { SLOT_LEVELS, slotsOfClass };

/**
 * "2 1 - - -" as a slot map: one count per spell level in printed order, a
 * dash or a blank for none. Null when the text holds no count at all.
 */
export function slotsFromCells(text) {
  const cells = String(text ?? "")
    .trim()
    .split(/[\s/|]+/)
    .filter(Boolean);
  const out = {};
  let any = false;
  cells.forEach((cell, i) => {
    const n = /^\d+$/.test(cell) ? parseInt(cell, 10) : 0;
    if (i < SLOT_LEVELS.length && n > 0) {
      out[i + 1] = n;
      any = true;
    }
  });
  return any ? out : null;
}

/** The system's `spells` block for a slot map: every level's max, enabled when any is set. */
export function coreSlotsPatch(slots) {
  const spells = { enabled: false };
  for (const n of SLOT_LEVELS) {
    const max = slots?.[n] ?? 0;
    spells[n] = { max };
    if (max > 0) spells.enabled = true;
  }
  return { spells };
}

/** The slot map a system `spells` block states, or null when every max is empty. */
export function slotsOfSystem(spells) {
  const out = {};
  let any = false;
  for (const n of SLOT_LEVELS) {
    const max = Number(spells?.[n]?.max ?? 0);
    if (max > 0) {
      out[n] = max;
      any = true;
    }
  }
  return any ? out : null;
}

/**
 * The imported class document a word names — by name or key, the plural of
 * either — or null: the class the world's setting reads that name as
 * (`classByPrintedName`). A class a shelf has let go reads as null until its
 * load lands (`classItems`).
 */
export function classNamed(name) {
  const k = foldKey(name);
  if (!k) return null;
  return classByPrintedName(k) ?? classByPrintedName(k.replace(/s$/, ""));
}

/** A class-shaped object for a bare tradition key, so the picker's rules serve it. */
const traditionOnly = (key) => ({ system: { casting: [{ key, label: key, kind: "vancian", slots: [], spellList: [] }] } });

/** A class document for a source word: the class it names, else the tradition it names. */
const casterFor = (source) => (typeof source === "string" ? (classNamed(source) ?? traditionOnly(foldKey(source))) : source);

/** The level a candidate holds under a caster's traditions, for the draw. */
const levelOfFor = (cls) => {
  const keys = new Set((cls?.system?.casting ?? []).flatMap((t) => [foldKey(t.key), foldKey(t.label)]).filter(Boolean));
  return (doc) => levelUnder(extrasUnder(cls?.system?.casting, doc.flags?.[MODULE_ID]?.[FLAG_SPELL], cookbookId(doc)), doc.system?.lvl, keys);
};

/** @type {(spell: {system?: {class?: unknown}, flags?: Record<string, Record<string, object>>}) => string[]} The lists a spell names. */
const listsNamed = ({ system, flags }) => spellTraditions(flags?.[MODULE_ID]?.[FLAG_SPELL], system?.class).map(String);
const listedFirst = (/** @type {Parameters<typeof listsNamed>[0][]} */ spells) => spells.toSorted((a, b) => Number(listsNamed(b).length > 0) - Number(listsNamed(a).length > 0));

/**
 * As many distinct spells of each level as `slots` says, drawn at random
 * from `candidates`; a level with fewer candidates than slots yields what
 * there is, and one that names no list comes after all that do. `levelOf`
 * reads a candidate's level; `random` is `Math.random` unless a test supplies
 * its own.
 */
export function drawRepertoire(candidates, slots, { levelOf, random = Math.random } = {}) {
  const out = [];
  for (const [lvl, count] of Object.entries(slots ?? {})) {
    const pool = candidates.filter((c) => levelOf(c) === Number(lvl));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    out.push(...listedFirst(pool).slice(0, Math.max(0, Math.trunc(count) || 0)));
  }
  return out;
}

/**
 * A creature's repertoire for a `source` — a class document, a class name or
 * a tradition key — and a slot map: the picker's list for that caster at
 * `level` (the class's own list where it has one, capped at what the level
 * casts), drawn to the slots. A caster of several lists whose slots these are
 * draws each list's spells to that list's own slots, none of them twice.
 * @param {unknown} source
 * @param {unknown} slots
 * @param {{level?: number | null, random?: () => number}} [options]
 */
export function repertoireFor(source, slots, { level = null, random } = {}) {
  const cls = casterFor(source);
  if (!cls || !slots) return [];
  const lists = level === null ? [] : slotLists(cls, level);
  return drawsByList(lists, slots)
    ? drawEach(lists, (casting, own, drawn) => {
        const left = choosableSpells(cls, { level, casting }).filter((doc) => !drawn.includes(doc));
        return drawRepertoire(left, own, { levelOf: levelOfFor({ system: { casting } }), random });
      })
    : drawRepertoire(choosableSpells(cls, { level }), slots, { levelOf: levelOfFor(cls), random });
}

/** The embedded copy of a spell document a creature carries: everything but the identity that belongs to the source. */
export function spellPayload(doc) {
  return stripForCopy(doc.toObject());
}

/**
 * A resolver over the world's spells by printed name — the library's first,
 * then every loaded pack's — so a printed name meets the imported document
 * before a compendium's namesake. A class's own template copy is not a
 * source. It reads the spells held now, so a caller that cannot redraw loads
 * them first (`warmSpellPacks`).
 */
export function spellsByName() {
  const packed = openPacks("Item").flatMap((p) => [...p.contents].filter((i) => i.type === ITEM_TYPE.spell));
  const docs = [
    ...libraryHeld("Item", (row) => row.type === ITEM_TYPE.spell).filter((i) => !i.flags?.[MODULE_ID]?.templatePart),
    ...packed,
  ];
  const index = titleIndex(docs.map((d) => [d.uuid, d.name]));
  const byUuid = new Map(docs.map((d) => [d.uuid, d]));
  return {
    has: index.has,
    resolve: (name) => {
      const uuid = index.resolve(name);
      return uuid ? (byUuid.get(uuid) ?? null) : null;
    },
  };
}

/** @typedef {{name: string, system?: {lvl?: unknown, class?: unknown}, flags?: Record<string, Record<string, object>>}} Leveled a spell's data and its level */

/**
 * The spells of a fresh draw that fill what an earlier draw leaves short of it, each time one of the level that lacks most and of the list held least at that level.
 * @param {Leveled[]} fresh
 * @param {Leveled[]} kept
 * @returns {Leveled[]}
 */
function toppedUp(fresh, kept) {
  const names = new Set(kept.map(({ name }) => name));
  const left = fresh.filter(({ name }) => !names.has(name));
  const levelOf = (/** @type {Leveled} */ { system }) => Number(system?.lvl);
  const held = [...kept];
  const beside = (/** @type {Leveled} */ spell) => held.filter((other) => levelOf(other) === levelOf(spell));
  const lacking = (/** @type {Leveled} */ spell) => fresh.filter((other) => levelOf(other) === levelOf(spell)).length - beside(spell).length;
  const listHolds = (/** @type {Leveled} */ spell) => Math.min(...listsNamed(spell).map((list) => beside(spell).filter((other) => listsNamed(other).includes(list)).length));
  while (held.length < fresh.length && left.length > 0) {
    left.sort((a, b) => lacking(b) - lacking(a) || Math.sign(listHolds(a) - listHolds(b)) || 0);
    held.push(...left.splice(0, 1));
  }
  return held.slice(kept.length);
}

/**
 * A repaired creature's `items` with the spells drawn for it at import in place of those drawn just now: a spell its page does not name (`scanMonsterSpells`) was drawn, and it is drawn once. An earlier draw that holds fewer than its slots now ask for is filled up from the new one.
 * @param {unknown} items a fresh build's
 * @param {unknown} held the items the creature carries
 * @param {unknown} text the page's description, whole or in paragraphs
 * @returns {object[]}
 */
export function keepDrawn(items, held, text) {
  /** @typedef {{name: string, type: string, flags?: Record<string, {minted?: boolean}>}} Kept */
  const built = /** @type {Kept[]} */ (items);
  const prose = typeof text === "string" ? text : /** @type {{text?: string}[]} */ (text ?? []).map((para) => para.text ?? "").join(" ");
  const world = spellsByName();
  /** @type {(name: string) => unknown} */
  const spell = (name) => world.resolve(name);
  const { named, repertoire } = /** @type {{named: {name: string}[], repertoire: {names: string[]}[]}} */ (scanMonsterSpells(prose, /** @type {object} */ ({ known: world.has })));
  const printed = new Set([...named.map((row) => row.name), ...repertoire.flatMap((row) => row.names)].map(spell));
  /** @type {(item: Kept) => boolean} */
  const drawn = (item) => item.type === ITEM_TYPE.spell && !printed.has(spell(item.name));
  if (!built.some(drawn)) return built;
  /** @type {object[]} */
  const kept = [.../** @type {Iterable<Kept>} */ (held)].filter((item) => item.flags?.[MODULE_ID]?.minted && drawn(item)).map((item) => spell(item.name)).filter(Boolean).map(spellPayload);
  if (!kept.length) return built;
  return [...built.filter((item) => !drawn(item)), ...kept, ...toppedUp(/** @type {Leveled[]} */ (built.filter(drawn)), /** @type {Leveled[]} */ (kept))];
}

/**
 * Fill a generated creature's repertoire before it is written: when the
 * resolved payload enables the system's slot block, carries no spell yet,
 * and its spellcasting fields name what it casts as, the slots are drawn
 * from the imported spells and the copies pushed onto its items. A payload
 * with no slot block whose fields name a class document and a level takes
 * that class's slots at that level first (a family's shaman, whose level is
 * rolled at generation). Returns how many were drawn.
 */
export function fillGeneratedRepertoire(resolved) {
  const casting = resolved?.flags?.[MODULE_ID]?.extras?.spellcasting ?? {};
  const level = Number.isInteger(casting.level) ? casting.level : null;
  if (!resolved?.system?.spells?.enabled && casting.class && level != null) {
    const classSlots = slotsOfClass(classNamed(casting.class), level);
    // In place: the generator writes the system object it already holds.
    if (classSlots) Object.assign((resolved.system ??= {}), coreSlotsPatch(classSlots));
  }
  const spells = resolved?.system?.spells;
  const slots = spells?.enabled ? slotsOfSystem(spells) : null;
  if (!slots) return 0;
  resolved.items ??= [];
  if (resolved.items.some((i) => i?.type === ITEM_TYPE.spell)) return 0;
  if (!casting.class) return 0;
  const drawn = repertoireFor(casting.class, slots, { level });
  for (const doc of drawn) resolved.items.push(spellPayload(doc));
  return drawn.length;
}

/** The spell flag of an item, as the cast reads it. */
const spellFlagOf = (item) => item?.flags?.[MODULE_ID]?.[FLAG_SPELL];

/**
 * Whether a character can cast a spell it carries, from what `castReading`
 * found: a tradition whose slot table holds no slot at the spell's level cannot
 * (the spell is carried, not castable); any other matched tradition can, its
 * capacity unknown where it keeps no count (a points pool, a ladder rung, a
 * grid never imported); and with no tradition, core's own slot count at the
 * spell's level counts where core's spells block is on. A spell on none of the
 * class's lists has no tradition and no core grid read here, so it is not
 * castable by this reading.
 *
 * @param {ReturnType<import("./cast-spell.mjs").castReading>} reading
 * @param {boolean} coreOn  whether the actor's `system.spells.enabled` is on
 */
export function canCastNow(reading, coreOn) {
  const { capacity } = reading;
  if (capacity.source === "tradition") return capacity.max > 0;
  if (reading.found) return true;
  return coreOn && capacity.source === "core";
}

/** The spell items an actor carries that hold this module's spell flag: the repertoire's candidates. */
const flaggedSpells = (actor) => [...(actor?.items ?? [])].filter((i) => i.type === ITEM_TYPE.spell && Object.keys(spellFlagOf(i) ?? {}).length > 0);

/**
 * What the repertoire source reads synchronously, held: the actor's bound class
 * (`classForAsync`, the classes feature's `classForActorAsync`) and the library
 * twin of every flagged spell it carries, since the reach reads a copy's rows
 * through its twin and the source its page reference. The twins are one read
 * over the set of stamps (`libraryHeld`'s `pending`), none when they are all
 * held. A copy with no stamp reads the document it was made from
 * (`_stats.compendiumSource`), loaded here unless it is held.
 *
 * @param {{classForAsync?: ((actor: object) => Promise<object|null>)|null}} [deps]
 * @returns {(actor: object) => Promise<void>}
 */
export function makeRepertoireReady({ classForAsync = null } = {}) {
  return async (actor) => {
    const spells = flaggedSpells(actor);
    if (!spells.length) return;
    const stamps = new Set(spells.map(cookbookId).filter(Boolean));
    const twins = stamps.size ? libraryHeld("Item", (row) => stamps.has(cookbookId(row)) && !row.flags?.[MODULE_ID]?.templatePart).pending : null;
    const sources = new Set(spells.filter((spell) => !cookbookId(spell)).map((spell) => spell._stats?.compendiumSource).filter(Boolean));
    await Promise.all([
      classForAsync?.(actor),
      twins,
      ...[...sources].map(async (source) => {
        try {
          if (docOf(source)?.documentName) return null;
          return await globalThis.fromUuid?.(source);
        } catch {
          return null;
        }
      }),
    ]);
  };
}

/**
 * The repertoire as a castable-spell source (`lib/spell-sources.mjs`): every
 * spell item the actor carries that holds this module's spell flag (an unflagged
 * spell item is core's own monster attack, and no spell) that the actor can cast
 * now, with the capacity and caster level the cast itself would read
 * (`castReading`). A spell the actor carries but has no tradition or core slot
 * count for is left out, and so is one kept in the spell book outside its list's
 * repertoire (`castReading`'s `bookOnly`).
 *
 * Reads no seat. The world readers are passed in so this file stays free of the
 * cast: `castReading` is `cast-spell.mjs`'s, `classFor` and `poolsOf` the
 * classes feature's `classForActor` and `poolState`, and `lookups(call)` the
 * lazy twin lookups of `cast-reach.mjs`.
 *
 * `capAt` is the classes feature's `traditionCapAt`, passed on to `castReading`
 * where the feature has one. The cap it reads is on each entry as `cap` and on
 * the call's `caps` by spell, which is where the register's reach finds it, since
 * the register hands the reach a rebuilt entry (`cast-reach.mjs`).
 *
 * @param {{castReading: Function, classFor: Function, poolsOf: Function, lookups?: Function, capAt?: Function|null}} deps
 * @returns {(actor: object, options?: {viewer?: object|null, call?: object}) => object[]}
 */
export function makeRepertoireSource({ castReading, classFor, poolsOf, lookups = null, capAt = null }) {
  return (actor, { call = {} } = {}) => {
    const spells = flaggedSpells(actor);
    if (!spells.length) return [];
    const classItem = classFor(actor);
    const pools = poolsOf(actor);
    const coreOn = actor.system?.spells?.enabled === true;
    const out = [];
    for (const spell of spells) {
      const reading = castReading(actor, spell, { classItem, pools, capAt });
      if (reading.bookOnly || !canCastNow(reading, coreOn)) continue;
      const level = casterLevel(reading.level);
      // The register rebuilds each entry before it asks the reach, so the cap rides the call's scratch, by the spell (`cast-reach.mjs`).
      (call.caps ??= new Map()).set(spell, reading.cap ?? null);
      // The twin is read only where the copy holds no stamp or no page reference.
      const own = spellFlagOf(spell) ?? {};
      const twin = lookups && (!cookbookId(spell) || !own.cite) ? libraryTwin(spell, lookups(call)) : null;
      out.push({
        spell,
        itemId: spell.id ?? null,
        casterLevel: level.value ? level : null,
        capacity: reading.capacity.verdict,
        cap: reading.cap ?? null,
        cite: String(own.cite || spellFlagOf(twin)?.cite || ""),
        twin,
      });
    }
    return out;
  };
}
