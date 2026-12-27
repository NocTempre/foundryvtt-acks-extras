// @ts-check
/**
 * The lists a spell is held under, the repertoire marks each list keeps of it, and what a points pool gives a cast.
 * `cast-capacity.mjs` hands these out to its own callers. FOUNDRY-FREE.
 */
import { MODULE_ID, FLAG_BOOK_ONLY, FLAG_HELD_FOR, FLAG_SPELL } from "./constants.mjs";
import { cookbookId } from "../lib/library.mjs";
import { foldKey, spellTraditions, extrasUnder } from "./spell-logic.mjs";
import { sourceOf } from "../lib/magic-sources.mjs";
import { formMarks } from "./spell-forms.mjs";

/**
 * @typedef {{key?: string, label?: string, repertoire?: string}} Row a class's casting row
 * @typedef {{system?: {lvl?: unknown, class?: string} | null, flags?: Record<string, object | undefined>}} SpellItem
 * @typedef {{extras?: object, class?: string | undefined, cookbook?: string | undefined, heldFor?: string[]}} Held what of a spell says which lists it is on
 * @typedef {Held & {bookOnly?: boolean | string[]}} Marked
 * @typedef {{extras: object, lvl: unknown, class: string, cookbook: string | undefined, bookOnly: boolean | string[], heldFor: string[], forms: import("./spell-forms.mjs").FormMarks}} SpellReading
 * @typedef {{pool?: {max: number, used: number}, costs?: Record<string, number>}} PointsEntry a list's pool as `poolState` gives it
 * @typedef {{source?: string | null, cost?: number | null, tradition?: string | null, slotKey?: string | null} | null | undefined} Capacity
 */

/** The verdicts a capacity gives. */
export const CAPACITY = Object.freeze({ ok: "ok", none: "none", unknown: "unknown" });

/** The repertoire a caster is born with, whose places Charisma adds to where a studious one's take Intellect. */
export const INHERITED = "inherited";

/**
 * The class casting row's `repertoire` kinds (`classes/constants.mjs`
 * `REPERTOIRE_KINDS`) whose caster picks the repertoire from the formulas held,
 * up to a count of places: the studious kinds, arcane and divine (RR ch. 5,
 * p. 181), and the one a caster is born with (JJ p. 378). An `order` repertoire is the class's own list and has nothing to pick.
 */
const CHOSEN_REPERTOIRES = new Set(["studious", "arcaneInt", INHERITED]);

/**
 * Does this casting row's caster choose its repertoire (`CHOSEN_REPERTOIRES`)? False for a blank kind, which reads as neither.
 * @param {{repertoire?: string} | null | undefined} tradition
 * @returns {boolean}
 */
export const choosesRepertoire = (tradition) => CHOSEN_REPERTOIRES.has(tradition?.repertoire ?? "");

/** The kinds of casting row whose magic an invocation or a rite works, with a mishap of its own in place of a failure throw. */
const OWN_MISHAPS = new Set(["gnosis", "ceremonial", "ritual"]);

/**
 * The failure throw that reaches a list's casts, by how its caster comes by the spells: a studious one is forgetful and
 * a prayerful one disfavored, whichever magic it is (RR p. 181), and one born with them neither (JJ p. 378). `kind`, the magic's own, where the list does not say.
 * @param {{kind?: string, repertoire?: string} | null | undefined} tradition
 * @param {string | null} kind
 * @returns {string | null}
 */
export function failKindOf(tradition, kind) {
  if (!tradition?.repertoire || OWN_MISHAPS.has(tradition.kind ?? "")) return kind;
  if (tradition.repertoire === INHERITED) return null;
  return choosesRepertoire(tradition) ? "arcane" : "divine";
}

/**
 * Does a stored `FLAG_BOOK_ONLY` keep the spell out of this list's repertoire? `true` is every list; with no key, any list named answers.
 * @param {unknown} mark
 * @param {string | undefined} key
 * @returns {boolean}
 */
export const bookOnlyUnder = (mark, key) => mark === true || (Array.isArray(mark) && (key === undefined ? mark.length > 0 : mark.includes(key)));

/**
 * Is this spell item kept in the spell book, outside the repertoire (`FLAG_BOOK_ONLY`) of the list with this key, or of any?
 * @param {SpellItem | null | undefined} item
 * @param {string} [key]
 * @returns {boolean}
 */
export const isBookOnly = (item, key) => bookOnlyUnder(/** @type {Record<string, unknown> | undefined} */ (item?.flags?.[MODULE_ID])?.[FLAG_BOOK_ONLY], key);

/**
 * What the capacity reading takes of a spell item: the shape `spellCapacity` takes, and `spellStanding` with a name and count.
 * @param {SpellItem} item
 * @returns {SpellReading}
 */
export function spellRead(item) {
  const own = /** @type {Record<string, unknown>} */ (item.flags?.[MODULE_ID] ?? {});
  return {
    extras: /** @type {object} */ (own[FLAG_SPELL] ?? {}),
    lvl: item.system?.lvl,
    class: item.system?.class ?? "",
    cookbook: cookbookId(item),
    bookOnly: /** @type {boolean | string[]} */ (own[FLAG_BOOK_ONLY] ?? false),
    heldFor: /** @type {string[]} */ (own[FLAG_HELD_FOR] ?? []),
    forms: formMarks(item),
  };
}

/**
 * The folded key and label of a casting row, which a spell's lists are matched by.
 * @param {Row | null | undefined} tradition
 * @returns {Set<string>}
 */
export const namesOf = (tradition) => new Set([foldKey(tradition?.key), foldKey(tradition?.label)].filter(Boolean));

/**
 * The class's lists a spell is held under: those it stands on, less the ones `FLAG_HELD_FOR` leaves out.
 * The mark's order is kept, so its first is the list a cast that names none goes through. A mark that names none of them says nothing, so a spell never drops out of every list.
 *
 * @template {Row} T
 * @param {T[] | null | undefined} casting  the class's `system.casting`
 * @param {Held} spell  as `spellRead` gives it
 * @returns {T[]}
 */
export function listsHeldUnder(casting, { extras, class: systemClass, cookbook, heldFor } = {}) {
  const under = /** @type {object} */ (extrasUnder(casting, extras, cookbook));
  const sources = new Set(/** @type {string[]} */ (spellTraditions(under, systemClass)));
  const stands = (casting ?? []).filter((t) => [...namesOf(t)].some((name) => sources.has(name)));
  const held = (heldFor ?? []).flatMap((key) => stands.find((t) => t.key === key) ?? []);
  return held.length ? held : stands;
}

/**
 * The class's list a spell held under one goes to next: round the ones it stands on, in the class's order. Null where it stands on no other.
 * @template {Row} T
 * @param {T[] | null | undefined} casting
 * @param {Held} spell  as `spellRead` gives it
 * @param {string} key  the list it is held under
 * @returns {T | null}
 */
export function nextList(casting, spell, key) {
  const stands = listsHeldUnder(casting, { ...spell, heldFor: [] });
  const next = stands[(stands.findIndex((t) => t.key === key) + 1) % stands.length];
  return next && next.key !== key ? next : null;
}

/**
 * What a spell keeps once it goes from one list to the next (`nextList`). Held for both, both copies stay and the next
 * becomes the one a cast from anywhere else uses; held for the one, it moves, and a mark that kept it out of the repertoire moves with it.
 * @param {Row[]} casting
 * @param {Marked} spell  as `spellRead` gives it
 * @param {string} key
 * @returns {{key: string, heldFor: string[], bookOnly: boolean | string[]} | null}
 */
export function cycledList(casting, spell, key) {
  const next = nextList(casting, spell, key)?.key;
  if (next === undefined) return null;
  const mark = spell.bookOnly ?? false;
  const held = listsHeldUnder(casting, spell).map((t) => t.key ?? "");
  if (held.includes(next)) return { key: next, heldFor: [next, ...held.filter((k) => k !== next)], bookOnly: mark };
  const moved = (/** @type {string} */ k) => (k === key ? next : k);
  return { key: next, heldFor: held.map(moved), bookOnly: Array.isArray(mark) ? mark.map(moved) : mark };
}

/**
 * The marks that move a spell in or out of one list's repertoire and leave its other lists alone.
 * @param {SpellItem} item  the spell item
 * @param {Row[]} casting  the class's `system.casting`
 * @param {string} key  the list's
 * @returns {true | string[] | null}  the `FLAG_BOOK_ONLY` to store, null for none
 */
export function bookOnlyToggled(item, casting, key) {
  const chosen = listsHeldUnder(casting, spellRead(item)).filter(choosesRepertoire).map((t) => t.key ?? "");
  const kept = chosen.filter((k) => (k === key) !== isBookOnly(item, k));
  if (!kept.length) return null;
  return kept.length === chosen.length ? true : kept;
}

/**
 * The marks of a spell once one list's caster has its formula, `learned` where it goes in that list's repertoire. Its other lists keep theirs.
 * @param {SpellItem} item  the spell item
 * @param {Row[]} casting  the class's `system.casting`
 * @param {string} key  the list's
 * @param {boolean} learned
 * @param {boolean} fresh  whether the spell is new to the character
 * @returns {{heldFor: string[], bookOnly: true | string[] | null}}
 */
export function learnedMarks(item, casting, key, learned, fresh) {
  const now = fresh ? [] : listsHeldUnder(casting, spellRead(item)).map((t) => t.key ?? "");
  const heldFor = now.includes(key) ? now : [...now, key];
  const chosen = heldFor.filter((k) => choosesRepertoire(casting.find((t) => t.key === k)));
  const kept = chosen.filter((k) => (k === key ? !learned && (!now.includes(k) || isBookOnly(item, k)) : isBookOnly(item, k)));
  if (!kept.length) return { heldFor, bookOnly: null };
  return { heldFor, bookOnly: kept.length === chosen.length ? true : kept };
}

/**
 * @param {number} used
 * @param {number} max
 * @param {number | null} cost
 * @returns {string} the verdict on a cast that pays `cost` points
 */
function pointsVerdict(used, max, cost) {
  if (cost === null) return CAPACITY.unknown;
  return used + cost <= max ? CAPACITY.ok : CAPACITY.none;
}

/**
 * What a points pool gives a cast of one spell level.
 * @param {PointsEntry & {pool: {max: number, used: number}}} entry
 * @param {number | null} spellLevel
 * @returns {{verdict: string, max: number, used: number, source: "pool", slotKey: "points", cost: number | null}}
 */
export function pointsCapacity(entry, spellLevel) {
  const { max, used } = entry.pool;
  const cost = entry.costs?.[String(spellLevel)] ?? null;
  return { verdict: pointsVerdict(used, max, cost), max, used, source: "pool", slotKey: "points", cost };
}

/**
 * Does this capacity spend from the tradition's own pool: a slot, or the points its class states for the spell's level?
 * @param {unknown} held  a capacity, or nothing
 * @returns {boolean}
 */
export function spendsFromPool(held) {
  const capacity = /** @type {Capacity} */ (held);
  return (capacity?.source === "tradition" || (capacity?.source === "pool" && Number(capacity.cost) > 0)) && Boolean(capacity.tradition) && Boolean(capacity.slotKey);
}

/**
 * How much of its pool a cast takes: the points of its level, or one slot.
 * @param {unknown} held  a capacity, or nothing
 * @returns {number | null | undefined}
 */
export function spentBy(held) {
  const capacity = /** @type {Capacity} */ (held);
  return capacity?.source === "pool" ? capacity.cost : 1;
}

/**
 * The places each spell level's slot rows name for a list: its slots, else the rows it spends none of.
 * @param {{slots?: {n: number, max: number}[], grid?: {n: number, max: number}[]} | undefined} entry
 * @returns {Map<number, number>}
 */
export const placesByLevel = (entry) => new Map((entry?.slots ?? entry?.grid ?? []).map((x) => [x.n, x.max]));

/**
 * The points a level costs from a list's pool, as the field a level carries; none where its class states none.
 * @param {PointsEntry | undefined} entry
 * @param {number} level
 * @returns {{cost?: number}}
 */
export function costAt(entry, level) {
  const cost = entry?.costs?.[String(level)];
  return cost === undefined ? {} : { cost };
}

/**
 * What each list a class casts from is called, in its order.
 * @param {unknown} casting  the class's `system.casting`
 * @returns {string[]}
 */
export const listNames = (casting) =>
  (/** @type {Row[] | null | undefined} */ (casting) ?? []).filter((t) => t.key).map((t) => [t.label, t.key].find(Boolean) ?? "");

/**
 * The lists a caster holds a spell for, as a cast's window offers to pay from them; none where the cast goes through no list.
 * @param {unknown} classItem  the caster's class, or nothing
 * @param {unknown} spell  the spell item
 * @param {unknown} through  the casting row the cast goes through, or nothing
 * @returns {{key: string, label: string, source: ReturnType<typeof sourceOf>, selected: boolean}[]}
 */
export function payListsOf(classItem, spell, through) {
  if (!through) return [];
  const casting = /** @type {{system?: {casting?: Row[]}} | null | undefined} */ (classItem)?.system?.casting;
  const chosen = /** @type {Row} */ (through).key;
  return listsHeldUnder(casting, spellRead(/** @type {SpellItem} */ (spell))).map((t) => ({ key: t.key ?? "", label: [t.label, t.key].find(Boolean) ?? "", source: sourceOf(t), selected: t.key === chosen }));
}

/**
 * The list picked in a cast's window, where it is not the one the cast goes through.
 * @param {unknown} lists  the window's `payLists`
 * @param {string | undefined} picked  the key its checked radio holds
 * @returns {string | null}
 */
export function otherPayList(lists, picked) {
  const offered = /** @type {{key: string, selected: boolean}[] | undefined} */ (lists);
  return picked && !offered?.some((list) => list.selected && list.key === picked) ? picked : null;
}
