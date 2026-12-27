/* global game, foundry */
/**
 * Granting a class's awards as owned ability items.
 *
 * Owned here rather than in levelup.mjs because THREE paths need it — chargen
 * builds a 1st level, the level-up wizard adds one level, and applying a class
 * at a level SETS every level up to it — and the file that owns the wizard
 * cannot also be imported by the file the wizard calls.
 *
 * Every grant is deduped by ref, so a power a template already carried, or one
 * the character was given by hand, is never doubled.
 */
import { FLAG_CLASSES, MODULE_ID } from "./constants.mjs";
import { findByRef, findByRefAsync, refName, refRow, refsReady, templatePartOf } from "./registry.mjs";
import { unattendedOperation } from "../lib/constants.mjs";
import { choiceOptions } from "../lib/choice-spec.mjs";
import { ITEM_TYPE, selectionVocabFor, nameWithSelections } from "../lib/vocab.mjs";
import { libraryRows, libraryHeld, libraryDocsWhere, libraryPacks, packDocsWhere, cookbookId, openPacks } from "../lib/library.mjs";
import { extrasUnder, foldKey, spellTraditions, spellDedupeKey, listsSpell, listedLevel } from "../magic/spell-logic.mjs";
import { levelUnder } from "../magic/spell-names.mjs";
import { FLAG_HELD_FOR, FLAG_SPELL } from "../magic/constants.mjs";
import { heldForAll, heldForMore, heldWhere, learnedBy, pickedLists, spellListOptions } from "./learned-lists.mjs";
import { slotRowAt } from "./casting.mjs";

/** The ref a world item is addressed by (the importer's stamp, else uuid). */
export const refOf = (item) => cookbookId(item) || `uuid:${item.uuid}`;

/** The ref an owned copy was granted from, stamped when this file granted it. */
const grantedFrom = (item) => item.flags?.[MODULE_ID]?.grantedFrom ?? null;

/** Normalized name, the identity a hand-made ability has and nothing else. */
const nameKey = (doc) => String(doc?.name ?? "").trim().toLowerCase();

/**
 * Does the actor already own an ability carrying this ref? An owned copy has
 * its own uuid, never the world item's, so recognition runs the importer's
 * stamp → the `grantedFrom` stamp this file writes at grant time → the
 * source's name, for a copy that predates either or that a Judge dragged on
 * by hand. See docs/classes/DECISIONS.md, "An owned copy is not the world
 * item, and the dedupe never knew it."
 */
export function ownsRef(actor, ref) {
  return heldCount(actor, ref) > 0;
}

/**
 * How many copies of the ability carrying this ref the actor holds, each
 *  recognised the way `ownsRef` recognises one. `source` is the definition the
 *  ref names, anything with its name and type (an index row will do); it
 *  defaults to the ref's index row, which a shelf not yet indexed does not
 *  answer, so a caller that writes on the count awaits `refsReady` first or
 *  hands the document it loaded.
 */
export function heldCount(actor, ref, source = refRow(ref)) {
  return heldCopies(actor, ref, source).length;
}

/** @type {(ref: unknown) => ReturnType<typeof refRow>} */
const rowOf = (ref) => refRow(/** @type {string} */ (ref));

/**
 * Whether an item, or the data of one about to be created, counts as a copy of `ref`.
 * @param {string} ref
 * @param {{type: string}|null|undefined} source
 * @returns {(item: object) => boolean}
 */
function copyOf(ref, source) {
  const key = source ? nameKey(source) : null;
  return (i) => refOf(i) === ref || grantedFrom(i) === ref || (Boolean(source) && i.type === source.type && nameKey(i) === key);
}

/** The copies `heldCount` counts. */
export function heldCopies(actor, ref, source = rowOf(ref)) {
  return ref ? heldWhere(actor, copyOf(ref, source)) : [];
}

export { heldForMore, learnedBy, pickedLists, spellListOptions };

/** Does the character hold this spell for every list a pick is made for? A pick that is no spell is held by its ref alone. */
export function ownsPick(actor, ref, learned, source = rowOf(ref)) {
  return heldForAll(heldCopies(actor, ref, source), learned);
}

/** The proficiency type each list a rung draws from grants its pick as. */
const RUNG_PROFICIENCY_TYPE = { classInventory: "class", generalList: "general" };

/**
 * The proficiency type a rung's pick is granted as: a pick from the class's
 * own list is a class proficiency and one from the general list a general
 * one, whichever list the definition also sits on. Null for any other source,
 * which leaves the definition's own type.
 */
export const rungProficiencyType = (choice) => RUNG_PROFICIENCY_TYPE[choice?.from] ?? null;

/**
 * The proficiency type of a pick whose rung was not kept beside it: the type
 * every `level` rung of the ladder that offers `ref` grants as, or null where
 * no rung offers it or two offer it as different types. `lists` is what
 * `choiceLists` loaded; a caller that writes on the answer loads it first.
 */
export function offeredProficiencyType(classItem, level, ref, lists = null) {
  const types = new Set(
    (classItem?.system?.awards ?? [])
      .filter((a) => (a.atLevel ?? 1) === level && a.kind === "choice" && a.choice)
      .filter((a) => optionsForChoice(a.choice, classItem, { level, lists }).some((o) => o.ref === ref))
      .map((a) => rungProficiencyType(a.choice)),
  );
  return types.size === 1 ? [...types][0] : null;
}

/** @typedef {{createEmbeddedDocuments: (type: string, data: object[], operation?: object) => Promise<unknown>}} Holder  The character the copies are made on. */

/**
 * Create the granted ability on the actor from a world item ref, as many copies
 * as bring it to `upTo` and none where the actor already holds that many — a
 * ref the ladder prints at several rungs owes one more copy at each.
 * `proficiencyType`, where given, is the
 * type the copy is granted as (`rungProficiencyType`); the definition keeps
 * its own.
 * `again` grants one more copy whatever is held, for a pick that may be repeated.
 * `unattended` marks the create as made with no seat watching, so no
 * create hook opens a dialog for the new ability (`lib/constants.mjs`).
 * `learned` names the lists a spell is learned for; one already held is learned for them too.
 * `under` is the list a spell is held under and its level there.
 * @param {unknown} actor
 * @param {string} ref
 * @param {unknown} grants the list of `{ref, name, missing}` to fill with each grant
 * @param {{upTo?: number, again?: boolean, proficiencyType?: string|null, unattended?: boolean, learned?: import("./learned-lists.mjs").LearnedFor|null, under?: {list: string, level: number|null}|null}} [options]
 */
export async function grantAbility(actor, ref, grants, options = {}) {
  if (!ref) return;
  // The definition is read before the count: a copy held by its name alone is
  // only recognised against the source it was copied from.
  const source = /** @type {Item.Stored|null} */ (await findByRefAsync(ref));
  const { learned = null, unattended = false } = options;
  const named = /** @type {Array<{ref: string, name: string, missing?: boolean}>} */ (grants);
  const copies = heldCopies(actor, ref, source);
  const more = copies.length ? heldForMore(copies[0], learned, { held: true }) : null;
  if (more) {
    await copies[0].update({ [`flags.${MODULE_ID}.${FLAG_HELD_FOR}`]: more });
    named.push({ ref, name: copies[0].name });
    return;
  }
  // Every copy owed lands in one call: a ladder listing a later rung's count
  // before an earlier one's would otherwise land one copy and find the rest held.
  const made = owedCopies(ref, source, copies.length, named, options);
  if (made.length) await /** @type {Holder} */ (actor).createEmbeddedDocuments("Item", made, unattendedOperation(unattended));
}

/**
 * The data of every copy of `ref` still owed where `held` are held or on their way, each named in `grants`.
 * @param {string} ref
 * @param {{name: string, toObject: () => object}|null} source the definition, null where the world lacks it
 * @param {number} held
 * @param {Array<{ref: string, name: string, missing?: boolean}>} grants
 * @param {{upTo?: number, again?: boolean, proficiencyType?: string|null, learned?: import("./learned-lists.mjs").LearnedFor|null, under?: {list: string, level: number|null}|null}} options as `grantAbility`'s
 * @returns {object[]}
 */
function owedCopies(ref, source, held, grants, { upTo = 1, again = false, proficiencyType = null, learned = null, under = null }) {
  const owed = again ? 1 : upTo - held;
  if (owed <= 0) return [];
  if (!source) {
    grants.push({ ref, name: ref, missing: true });
    return [];
  }
  const copy = () => {
    const data = /** @type {{_id?: string, type?: string, system?: object, flags?: Record<string, object>}} */ (source.toObject());
    delete data._id;
    // Stamped with where it came from, so the next apply recognises it without
    // falling back to its name.
    const heldFor = heldForMore(source, learned);
    data.flags = { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], grantedFrom: ref, ...(heldFor ? { [FLAG_HELD_FOR]: heldFor } : {}) } };
    if (proficiencyType && data.type === ITEM_TYPE.ability) data.system = { ...data.system, proficiencytype: proficiencyType };
    Object.assign(data.flags[MODULE_ID], heldUnder(data, ref, under));
    return data;
  };
  for (let i = 0; i < owed; i++) grants.push({ ref, name: source.name });
  return Array.from({ length: owed }, copy);
}

/**
 * The flags of a spell held under one of the class's lists, whatever lists the spell itself names; none for an ability or with no list.
 * @param {unknown} copy  the copy's data
 * @param {unknown} reference
 * @param {unknown} under  `{list, level}`: the list's key, and the spell's level on it (null = its own)
 */
function heldUnder(copy, reference, under) {
  const { type, system, flags } = /** @type {{type?: string, system?: {lvl?: number|string}, flags: Record<string, Record<string, object>>}} */ (copy);
  if (!under || type !== ITEM_TYPE.spell) return {};
  const ref = String(reference);
  const { list, level } = /** @type {{list: string, level: number|null}} */ (under);
  const extras = flags[MODULE_ID]?.[FLAG_SPELL];
  const at = level ?? levelUnder(extras, system?.lvl, new Set([foldKey(list)]));
  const row = { key: list, spellList: [ref], spellLevels: at === null ? [] : [{ ref, level: at }] };
  return { [FLAG_SPELL]: extrasUnder([row], extras, ref), [FLAG_HELD_FOR]: [list] };
}

/**
 * The item data for `rank` owned copies of an ability — a printed rank N is N
 * copies, the family's convention — with `selection` as its pick, and stamped
 * `grantedFrom` when a `ref` is given.
 * @param {Item} source the library definition
 * @param {{rank?: number, selection?: string|null, ref?: string|null}} [options]
 * @returns {object[]} one plain item payload per copy
 */
export function rankedCopies(source, { rank = 1, selection = null, ref = null } = {}) {
  const data = source.toObject();
  delete data._id;
  const mine = data.flags?.[MODULE_ID] ?? {};
  if (selection) {
    // A pick is DATA, not just a label. The name suffix is the family's
    // display convention and stays, but the selection is also written where
    // every consumer reads it — the sheet's boxes and the equipment bridge
    // both read `extras.selections`, and a pick recorded only in the name is
    // one each of them has to parse back out of it.
    data.flags = { ...data.flags, [MODULE_ID]: { ...mine, extras: { ...mine.extras, selections: [selection] } } };
    // The suffix is derived from the pick, so a template's own phrasing of
    // the pick arrives written the way the shortlist names it.
    const vocab = selectionVocabFor(source, mine.extras?.category);
    data.name = vocab ? nameWithSelections(data.name, [selection], vocab) : `${data.name} (${selection})`;
  }
  if (ref) data.flags = { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], grantedFrom: ref } };
  return Array.from({ length: Math.max(1, rank || 1) }, () => foundry.utils.deepClone(data));
}

/** The cookbook ref of the proficiency every character already has. */
export const ADVENTURING_REF = "def.prof.adventuring";

/**
 * Is this item — a world item or an actor's owned copy — the Adventuring
 *  proficiency? Matched by the importer's stamp, which an owned copy carries,
 *  and by name for a hand-made copy that carries none.
 */
export const isAdventuring = (item) =>
  refOf(item) === ADVENTURING_REF || String(item.name ?? "").trim().toLowerCase() === "adventuring";

const isAbilityRow = (row) => row.type === ITEM_TYPE.ability;
const isSpellRow = (row) => row.type === ITEM_TYPE.spell;

/**
 * The lists a pick window reads its options from, loaded before it reads, for
 * `choosableGenerals` and `choosableSpells` (through `rungOptions`): the
 * library's ability definitions, and its spells followed by those of any other
 * Item compendium the seat opens. Each is read by type off the shelves'
 * indexes, so only those documents load, in one `_id__in` per shelf.
 * `spells: false` leaves the spell list empty for a window whose rungs offer
 * none.
 * @param {{spells?: boolean}} [options]
 * @returns {Promise<{abilities: object[], spells: object[]}>}
 */
export async function choiceLists({ spells = true } = {}) {
  const shelves = new Set(libraryPacks("Item"));
  const [library, others] = await Promise.all([
    libraryDocsWhere("Item", spells ? (row) => isAbilityRow(row) || isSpellRow(row) : isAbilityRow),
    spells ? packDocsWhere(openPacks("Item").filter((pack) => !shelves.has(pack)), isSpellRow) : [],
  ]);
  return { abilities: library.filter(isAbilityRow), spells: [...library.filter(isSpellRow), ...others] };
}

/**
 * Every general proficiency a character may still CHOOSE — never Adventuring
 * (RR Ch. 3 §III.4), and never a class's own template copy, only the
 * definition it copied. See docs/classes/DECISIONS.md, "2026-08-30 — a pick
 * list offers definitions, never a class's own copy". `abilities` is the list
 * a window loaded (`choiceLists`); none loaded offers none.
 * @param {object[]} abilities
 */
export const choosableGenerals = (abilities) =>
  (abilities ?? []).filter(
    (i) =>
      i.type === ITEM_TYPE.ability
      && i.system.proficiencytype === "general"
      && !templatePartOf(i)
      && !isAdventuring(i),
  );

/**
 * Every class proficiency the library defines, whichever class lists it: never
 * a power, a skill or a class's own template copy. One with no category is a
 * hand-made one and counts.
 * @param {{abilities?: {system: {proficiencytype?: string}, flags?: Record<string, {extras?: {category?: string}}>}[]} | null} lists what a window loaded (`choiceLists`)
 */
const everyClassProficiency = (lists) =>
  (lists?.abilities ?? []).filter((i) => i.system.proficiencytype === "class" && !templatePartOf(i) && ["", "proficiency"].includes(i.flags?.[MODULE_ID]?.extras?.category ?? ""));

/**
 * The index row of the library's Adventuring proficiency, null if it holds
 *  none. Never a class's copy of it, for the reason `choosableGenerals`
 *  states. A class's copy is told by its flag, which an unindexed shelf's
 *  rows lack, so a caller that decides on the answer awaits `refsReady` first.
 */
export const adventuringDoc = () =>
  libraryRows("Item", (i) => i.type === ITEM_TYPE.ability && !templatePartOf(i) && isAdventuring(i))[0] ?? null;

/** Grant the free-with-every-class Adventuring proficiency, once. `unattended` is `grantAbility`'s. */
export async function grantAdventuring(actor, grants, { unattended = false } = {}) {
  await refsReady();
  const doc = adventuringDoc();
  if (doc) await grantAbility(actor, refOf(doc), grants, { unattended });
}

/**
 * Every spell a character of this class may CHOOSE from — the only option
 * source that reaches past the library into whatever spell compendia the
 * world has, so the offer is never unredeemable in a world that imported no
 * spell list. Narrowed to the class's own traditions where the documents say
 * which they belong to, to the tradition's own list where the class carries
 * one, and, given a `level`, to what the class casts at that level; a class
 * with no casting row offers no spells at all.
 * See docs/classes/DECISIONS.md, "2026-08-20 — a package resolves through
 * the IMPORTS, and mints what it cannot find", and "2026-09-25 — A tradition's
 * list narrows the picker, and a level caps it". `spells` is the list a window
 * loaded (`choiceLists`, the library's first); left out, the spells the
 * library and the open compendia hold now.
 * `casting` narrows the offer to those of the class's lists.
 * @param {{level?: number|null, spells?: object[]|null, casting?: object[]}} [options]
 */
export function choosableSpells(classItem, { level = null, spells = null, casting } = {}) {
  const lanes = spellLanes(classItem, { level, casting });
  if (!lanes.length) return [];
  const pool
    = spells
      ?? [
        ...libraryHeld("Item", isSpellRow),
        ...openPacks("Item").flatMap((p) => [...p.contents].filter((i) => i.type === ITEM_TYPE.spell)),
      ];
  const seen = new Set();
  const offered = new Set();
  // The library first, so an imported copy of a spell stands for a core-pack
  // copy of the same name: two documents of one spell are one option. A copy
  // the importer made for a name no book printed comes last: where a book has
  // since printed the spell, its document is the one offered.
  const ranked = [...pool].sort((a, b) => Number(Boolean(a.flags?.[MODULE_ID]?.minted)) - Number(Boolean(b.flags?.[MODULE_ID]?.minted)));
  return ranked.filter((doc) => {
    if (seen.has(doc.uuid)) return false;
    seen.add(doc.uuid);
    // A class's own copy of a spell is not a second spell to elect.
    if (templatePartOf(doc)) return false;
    if (!admitsSpell(lanes, doc)) return false;
    const key = spellDedupeKey(doc.name);
    if (offered.has(key)) return false;
    offered.add(key);
    return true;
  });
}

/**
 * One lane per tradition the class casts: the keys a spell's list names it
 * by; the highest spell level the tradition's grid grants at `level` — null
 * with no level asked or no grid to ask, 0 where the grid grants nothing yet;
 * the class's own folded key and name, which a list row that names classes is
 * matched against; and the documents the tradition's `spellList` resolves to,
 * null where the class carries no list or none of its references resolves in
 * this world — an offer nobody can redeem is worse than a broad one; and the
 * `tradition` row itself, whose list and printed levels a spell is matched by
 * its cookbook id against. `resolve` turns a
 * reference into a document; the registry's lookup unless a test supplies
 * its own.
 */
export function spellLanes(classItem, { level = null, resolve = findByRef, casting } = {}) {
  const classKeys = new Set([foldKey(classItem?.system?.key), foldKey(classItem?.name)].filter(Boolean));
  return (casting ?? classItem?.system?.casting ?? []).map((t) => {
    const keys = new Set([foldKey(t.key), foldKey(t.label)].filter(Boolean));
    let cap = null;
    if (level != null && (t.slots?.length ?? 0) > 0) {
      cap = 0;
      const row = slotRowAt(t, level);
      if (row) for (let n = 1; n <= 6; n++) if ((row[`s${n}`] ?? 0) > 0) cap = n;
    }
    const docs = (t.spellList ?? []).map((ref) => resolve(ref)).filter(Boolean);
    const narrow = docs.length
      ? { uuids: new Set(docs.map((d) => d.uuid)), names: new Set(docs.map((d) => foldKey(d.name))) }
      : null;
    return { keys, classKeys, cap, narrow, tradition: t };
  });
}

/**
 * Whether the lanes offer a spell: under a lane whose tradition the spell
 * names — every list it prints on, else core's free-text class string — or
 * whose own list holds it (the class's list is its say, whatever tradition the
 * spell's lists name, and the level the list prints stands over the spell's
 * own); an
 * unlabelled spell is OFFERED under every lane rather than hidden, because a
 * hidden option is one the player cannot pick and cannot see the absence
 * of — not under a lane when every list row for its tradition names classes
 * and none is the lane's own, inside the lane's narrowing where it has one
 * (by document, or by name for a compendium namesake of a listed spell), and
 * at or below the lane's cap where it has one and the spell states a level. A
 * spell on the lane's own list is not refused for the classes its rows name.
 * The tradition is read off the unfiltered lists: reading it off the rows a
 * lane keeps would leave a spell with no tradition and offer it to every lane.
 */
export function admitsSpell(lanes, doc) {
  const extras = doc.flags?.[MODULE_ID]?.[FLAG_SPELL];
  const named = spellTraditions(extras, doc.system?.class);
  const ref = cookbookId(doc);
  // A spell on a lane's own list is not refused for the classes its rows name: the list is the class's own say.
  const listedIn = (lane) => listsSpell(lane.tradition, ref) || (Boolean(lane.narrow) && (lane.narrow.uuids.has(doc.uuid) || lane.narrow.names.has(foldKey(doc.name))));
  const mine = named.length ? lanes.filter((l) => named.some((k) => l.keys.has(k)) || listedIn(l)) : lanes;
  return mine.some((lane) => {
    const rows = (extras?.lists ?? []).filter((l) => lane.keys.has(foldKey(l?.source)));
    const open = rows.filter((l) => {
      const classes = (Array.isArray(l.classes) ? l.classes : []).map(foldKey).filter(Boolean);
      return !classes.length || classes.some((c) => lane.classKeys?.has(c));
    });
    if (rows.length && !open.length && !listedIn(lane)) return false;
    if (lane.narrow && !lane.narrow.uuids.has(doc.uuid) && !lane.narrow.names.has(foldKey(doc.name))) return false;
    if (lane.cap != null) {
      const lvl = listedLevel(lane.tradition, ref) ?? levelUnder(rows.length ? { ...extras, lists: open.length ? open : rows } : extras, doc.system?.lvl, lane.keys);
      if (lvl != null && lvl > lane.cap) return false;
    }
    return true;
  });
}

/** @type {(system: unknown) => {key: string, label?: string, repertoire?: string}[]} Those of a class's spell lists that are learned and sized by Intellect, not given by an order. */
export const studiedLists = (system) => (/** @type {{casting?: {key: string, label?: string, repertoire?: string}[]} | null} */ (system)?.casting ?? []).filter(({ repertoire }) => repertoire === "studious" || repertoire === "arcaneInt");

/**
 * Load the spell documents of every Item compendium the seat opens, so a
 * synchronous `choosableSpells` sees them. A pack's `contents` is empty until
 * its documents load; the spells are found off its index and loaded by id, the
 * pack's other documents left where they are.
 */
export async function warmSpellPacks() {
  await packDocsWhere(openPacks("Item"), isSpellRow);
}

/**
 * Resolve a ChoiceSpec's options against this class doc and the world; `level`
 * caps a spell offer at what the class casts there. `lists` is what a window
 * loaded (`choiceLists`); left out, no abilities are offered and the spells are
 * the ones `choosableSpells` holds now.
 * @param {{level?: number|null, lists?: {abilities?: object[], spells?: object[]}|null}} [options]
 */
export function optionsForChoice(choice, classItem, { level = null, lists = null } = {}) {
  const generalRefs = choosableGenerals(lists?.abilities).map(refOf);
  const refs = choiceOptions(choice, {
    inventory: classItem.system.inventory,
    generalRefs,
    classRefs: everyClassProficiency(lists).map(refOf),
    spellRefs: choice?.from === "spellList" ? choosableSpells(classItem, { level, spells: lists?.spells, casting: pickedLists(classItem, choice) }).map(refOf) : [],
  });
  return refs
    .map((ref) => ({ ref, name: refName(ref) ?? ref }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * How a choice rung is remembered once answered: position in the ladder plus
 * its level, stable while the class document is left alone. A reordered
 * ladder may ask a rung again; already-held options are filtered out either
 * way, so the worst case is a question, not a duplicate.
 */
export const awardKey = (award, index) => `${index}:${award.atLevel ?? 1}`;

/** The level an `awardKey` was minted for, or null for a key of another shape. */
export const awardKeyLevel = (key) => {
  const level = Number(String(key ?? "").split(":", 2)[1]);
  return Number.isFinite(level) ? level : null;
};

/** @typedef {{atLevel?: number, kind?: string, ref: string, needs?: string, adds?: boolean, list?: string, spellLevel?: number|null, choice?: object, copies?: number, key?: string}} AwardRow  One rung of a class's award ladder. */

/**
 * Every rung of the ladder, each carrying the key it is remembered by. The key
 *  is positional, so it is taken from the FULL list — a caller that filters to
 *  one level must filter these rather than index its own slice. A fixed rung
 *  also carries `copy`: the Nth rung printing its ref, counted by level and
 *  then by position, owes the Nth copy of it. A rung whose `needs` the actor
 *  does not hold is left out, of the count as well, unless `coming` says it lands
 *  in the same write.
 * @param {unknown} classItem
 * @param {unknown} actor
 * @param {(ref: string) => boolean} [coming]
 * @returns {{award: AwardRow, key: string, copy: number}[]}
 */
const keyedAwards = (classItem, actor, coming = () => false) => {
  const awards = /** @type {{system: {awards?: AwardRow[]}}} */ (classItem).system.awards ?? [];
  const at = (/** @type {AwardRow} */ award) => award.atLevel ?? 1;
  const open = (/** @type {AwardRow} */ award) => !award.needs || coming(award.needs) || ownsRef(actor, award.needs);
  return awards.map((award, index) => ({
    award,
    key: awardKey(award, index),
    copy:
      1
      + awards.filter(
        (other, j) =>
          award.kind === "fixed"
          && other.kind === "fixed"
          && other.ref === award.ref
          && open(other)
          && (at(other) < at(award) || (at(other) === at(award) && j < index)),
      ).length,
  })).filter(({ award }) => open(award));
};

/**
 * Split a set of rungs into what would actually land.
 *
 * A fixed award is dropped while the character already holds as many copies
 * of its ability as its rung owes, and a choice rung already answered (`seen`)
 * is not asked twice — so re-applying a class, which is how a character
 * collects what they were owed, adds what is missing instead of handing out a
 * second set. Each fixed award carries `copies`, the count `grantAbility`
 * grants up to. One that `adds` a rank is owed whatever is held, until its key
 * is in `seen`.
 */
function splitOwed(actor, rungs, seen) {
  const fixed = rungs
    .filter(({ award }) => award.kind === "fixed" && award.ref)
    .filter(({ award, key, copy }) => (award.adds ? !seen.has(key) : heldCount(actor, award.ref) < copy))
    .map(({ award, key, copy }) => ({ ...award, key, copies: copy }));
  const choices = rungs
    .filter(({ award, key }) => award.kind === "choice" && award.choice && !seen.has(key))
    .map(({ award, key }) => ({ ...award, key }));
  return { fixed, choices };
}

/**
 * The awards a character is owed for holding `level` in this class: every
 * rung of the ladder at or below it, not merely the one just reached — the
 * same reading a level-up climbs one rung at a time. A rung parked at level 0
 * (the importer's mark for a level it could not read) is owed at no level: it
 * stays on the class's award list for the Judge to place, never granted or
 * asked here. `coming` tells the abilities picked in the same window, which
 * open the rungs that rest on them.
 */
export function awardsThrough(actor, classItem, level, taken = [], /** @type {(ref: string) => boolean} */ coming = () => false) {
  return splitOwed(
    actor,
    keyedAwards(classItem, actor, coming).filter(({ award }) => (award.atLevel ?? 1) >= 1 && (award.atLevel ?? 1) <= level),
    new Set(taken),
  );
}

/**
 * The awards owed for REACHING exactly this level — the one rung a level-up
 * climbs, carrying the same keys `awardsThrough` remembers rungs by, so a
 * question answered in the wizard is a question the picker does not ask again.
 */
export function awardsAt(actor, classItem, level, taken = []) {
  return splitOwed(
    actor,
    keyedAwards(classItem, actor).filter(({ award }) => (award.atLevel ?? 1) === level),
    new Set(taken),
  );
}

/** @typedef {{flags?: Record<string, Record<string, {awardsTaken?: string[]}>>, update: (changes: object) => Promise<unknown>}} Climber  The character whose answered rungs are read and written. */

/** @type {(actor: unknown) => string[]} The keys of the rungs a character has had answered. */
export const rungsTaken = (actor) => /** @type {Climber} */ (actor).flags?.[MODULE_ID]?.[FLAG_CLASSES]?.awardsTaken ?? [];

/**
 * Grant a set of owed fixed rungs. One that `adds` a rank is recorded as
 * answered once it lands, which is what keeps a later apply from adding it again.
 * @param {unknown} actor
 * @param {unknown} rungs the `AwardRow`s of `awardsThrough` or `awardsAt`
 * @param {unknown} grants the list of `{ref, name, missing}` to fill with each grant
 * @param {{unattended?: boolean}} [options] `grantAbility`'s
 * @returns {Promise<void>}
 */
export async function grantFixed(actor, rungs, grants, { unattended = false } = {}) {
  /** @type {string[]} */
  const added = [];
  const made = /** @type {{ref: string, name: string, missing?: boolean}[]} */ (grants);
  // One create for the whole ladder: each create is a trip to the server and a redraw of the sheet.
  /** @type {object[]} */
  const coming = [];
  const owed = /** @type {AwardRow[]} */ (rungs);
  const sources = new Map(await Promise.all([...new Set(owed.map(({ ref }) => ref))].map(async (ref) => /** @type {[string, Item|null]} */ ([ref, await findByRefAsync(ref)]))));
  for (const { ref, adds = false, copies = 1, key = "", list = "", spellLevel = null } of owed) {
    const before = made.length;
    if (!ref) continue;
    const source = sources.get(ref) ?? null;
    const held = heldCopies(actor, ref, source).length + coming.filter(copyOf(ref, source)).length;
    coming.push(...owedCopies(ref, source, held, made, { upTo: copies, under: list ? { list, level: spellLevel } : null, again: adds }));
    if (adds && made.slice(before).every(({ missing }) => !missing)) added.push(key);
  }
  if (coming.length) await /** @type {Holder} */ (actor).createEmbeddedDocuments("Item", coming, unattendedOperation(unattended));
  if (added.length) {
    const climber = /** @type {Climber} */ (actor);
    await climber.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.awardsTaken`]: [...new Set([...rungsTaken(actor), ...added])] });
  }
}

/**
 * Part the owed fixed rungs round the picks of the same window: a rung that
 * `adds` a rank to a picked ability lands after the pick, which is granted up
 * to one copy and would find the added one held.
 * @param {unknown} owed the `AwardRow`s of `awardsThrough` or `awardsAt`
 * @param {unknown} picks the refs picked
 * @returns {{before: AwardRow[], after: AwardRow[]}}
 */
export function roundPicks(owed, picks) {
  const rungs = /** @type {AwardRow[]} */ (owed);
  const picked = new Set(/** @type {string[] | undefined} */ (picks));
  const waits = (/** @type {AwardRow} */ rung) => rung.adds === true && picked.has(rung.ref);
  return { before: rungs.filter((rung) => !waits(rung)), after: rungs.filter(waits) };
}

/**
 * Grant the fixed rungs at or below `level` that rest on another ability, once
 * that ability is on the character: run after the picks land, since a pick may
 * be what they rest on.
 * @param {unknown} actor
 * @param {unknown} classItem
 * @param {number} level
 * @param {unknown} grants the list `grantFixed` fills
 * @param {{unattended?: boolean}} [options] `grantAbility`'s
 * @returns {Promise<void>}
 */
export async function grantDependents(actor, classItem, level, grants, { unattended = false } = {}) {
  await refsReady();
  const rungs = /** @type {AwardRow[]} */ (awardsThrough(actor, classItem, level, rungsTaken(actor)).fixed);
  await grantFixed(actor, rungs.filter((rung) => rung.needs), grants, { unattended });
}
