// @ts-check
/* global game */
/**
 * The pages of the Magic group, built from what `magicStanding` reads of a caster (`magic.mjs`): a page for each
 * list tab, and the Casting and Spell book tabs.
 */
import { LANG, LIST_TABS } from "../constants.mjs";
import { countKey, makeLoc, toNum as num } from "../../lib/util.mjs";
import { BUCKET_LANG_PREFIX } from "../../lib/bucket.mjs";
import { sourceOf, spellMark } from "../../lib/magic-sources.mjs";
import { casterLevel } from "../../magic/cast-level.mjs";
import { MODULE_ID, FLAG_SPELL } from "../../magic/constants.mjs";
import { studyView } from "../../magic/daily-study.mjs";
import { ceremonyRowOf } from "../../magic/ceremony-tables.mjs";
import { nextList, spellRead } from "../../magic/held-lists.mjs";

const loc = makeLoc(LANG);
const bucketLoc = makeLoc(BUCKET_LANG_PREFIX);

/** The partial a spell is drawn with. */
const SPELL_ROW = `modules/${MODULE_ID}/templates/character-sheet/spell-row.hbs`;

/**
 * @typedef {{lvl?: unknown, class?: string, range?: string, duration?: string, save?: string, cast?: unknown, memorized?: unknown}} SpellSystem
 * @typedef {{id: string, name: string, img: string, system?: SpellSystem, flags?: Record<string, {spell?: {type?: string, cite?: string}} | undefined>}} Spell
 * @typedef {{label: string, level: number | null, fromClass: boolean}} ListName
 * @typedef {{ref: Spell, level?: number, lists?: ListName[], own?: ListName | null, offList?: boolean, bookOnly?: boolean}} Entry one `spellStanding` appearance
 * @typedef {{used: number, max: number}} Slot
 * @typedef {{used: number, max: number, inherited?: boolean, slots: number, intellect: number}} Places a chosen repertoire at one level
 * @typedef {{level: number, used: number, max: number, spells: Entry[]}} PlainLevel
 * @typedef {{level: number, slot: Slot | null, cost?: number, repertoire: Places | null, spells: Entry[]}} ListLevel
 * @typedef {{key: string, label: string, chooses: boolean, pool: Slot | null, note: string, levels: ListLevel[]}} Group
 * @typedef {{key: string, label: string, kind?: string, look?: string, repertoire?: string, casterLevel?: string}} Row a class's casting row
 * @typedef {{key: string, values: {atLevel: number, value: number}[]}} Ladder
 * @typedef {object} Standing
 * @property {{mode: string, levels: PlainLevel[], groups: Group[], other: {spells: Entry[]}[]}} stands
 * @property {Row[]} casting
 * @property {{system?: {ladders?: Ladder[]}} | null | undefined} classItem
 * @property {number} classLevel
 * @property {string} className
 * @property {unknown[]} pools
 * @property {boolean[]} waiting  which of the lists start at a later level
 * @property {{value: number, label: string, cite: string}[]} places
 * @property {(entry: Entry, tradition: string | null, declared: unknown) => {key: string, text: string} | null} gateFor
 * @property {(spell: Spell) => unknown} declaredOf
 * @property {(stem: string, data: Record<string, unknown>) => string} provenance
 */

/**
 * @typedef {object} Words what `magic.mjs` reads and words for the rows
 * @property {(spell: Spell) => unknown} summonOf
 * @property {unknown} signature  the caster's own look
 * @property {(spell: Spell) => unknown} signatureOf
 * @property {(entry: Entry, cite: string) => {text: string, tip: string} | null} listsLineOf
 * @property {unknown} formulas
 * @property {(spell: Spell, listKey: string | null) => {form?: string} | null} knownAs  how a spell is known, as its row marks it
 * @property {(listKey: string) => unknown} deityOf  the deity a list prays to
 */

/** @typedef {{editable: boolean, editing: boolean, levels: Map<string, number>}} Seat */

/**
 * @typedef {Standing & Seat & {actor: {isOwner: boolean}, words: Words}} Build what one build reads
 */

/** @type {(n: number) => string} */
const levelWord = (n) => `${game.i18n.localize("ACKS.spells.Level")} ${n}`;

/**
 * The words of the arrows that move a spell to the next of the class's lists it stands on; "" where it stands on one.
 * @param {Build} b
 * @param {Spell} spell
 * @param {string | null} key
 * @returns {string}
 */
function cycleOf(b, spell, key) {
  const next = key ? nextList(b.casting, spellRead(spell), key) : null;
  return next ? loc("magic.cycle", { spell: spell.name, list: [next.label, next.key].find(Boolean) ?? "" }) : "";
}

/**
 * The mark a row's picture wears, with the level it stands at.
 * @param {Build} b
 * @param {Entry} entry
 * @param {string | null} tradition
 */
function markOf(b, entry, tradition) {
  const spell = entry.ref;
  const list = b.casting.find((t) => t.key === tradition) ?? { label: entry.lists?.[0]?.label ?? spell.system?.class ?? "" };
  const level = entry.level ?? num(spell.system?.lvl);
  return { ...spellMark(spell.flags?.[MODULE_ID]?.[FLAG_SPELL], sourceOf(list)), level, levelTip: levelWord(level) };
}

/**
 * The lists line a row draws: none under a list's own heading, and one list named without its level.
 * @param {Build} b
 * @param {Entry} entry
 * @param {string | null} tradition
 * @returns {{text: string, tip: string} | null}
 */
function listsOfRow(b, entry, tradition) {
  if (tradition || !entry.lists) return null;
  const lists = b.words.listsLineOf(entry, entry.ref.flags?.[MODULE_ID]?.[FLAG_SPELL]?.cite ?? "");
  const [only, ...more] = entry.lists;
  return lists && only && !more.length ? { ...lists, text: only.label } : lists;
}

/**
 * The line under a row's name. The lists line names the list and its level, so this one drops core's class string where one is drawn.
 * @param {Build} b
 * @param {Spell} spell
 * @returns {string}
 */
const lineOf = (b, spell) => [b.stands.mode === "lists" ? "" : spell.system?.class, spell.system?.range, spell.system?.duration].filter(Boolean).join(" · ");

/**
 * The repertoire toggle of a row and, for a spell kept in the spell book, its tag.
 * @param {Entry} entry
 * @param {boolean} chooses  whether the list's caster chooses its repertoire
 */
function repertoireToggle(entry, chooses) {
  const { name } = entry.ref;
  if (!chooses) return { book: null, repertoire: null };
  return {
    book: entry.bookOnly ? { tag: loc("magic.bookTag"), tip: loc("magic.bookTagTip", { spell: name }) } : null,
    repertoire: { pressed: !entry.bookOnly, label: loc(entry.bookOnly ? "magic.repertoireOut" : "magic.repertoireIn", { spell: name }) },
  };
}

/**
 * One spell row, for either mode: `entry` is what `spellStanding` gave for its appearance.
 * @param {Build} b
 * @param {Entry} entry
 * @param {{tradition?: string | null, chooses?: boolean, several?: boolean}} [under]  the key of the list it stands under (none under
 *   "Other spells" and in levels mode), whether that list's caster chooses its repertoire, and whether the spell is held for another of the class's lists too
 */
function rowOf(b, entry, { tradition = null, chooses = false, several = false } = {}) {
  const spell = entry.ref;
  const declared = b.declaredOf(spell);
  const known = b.words.knownAs(spell, tradition);
  return {
    id: spell.id,
    name: spell.name,
    img: spell.img,
    owns: b.actor.isOwner,
    editable: b.editable,
    editing: b.editing,
    mark: markOf(b, entry, tradition),
    known,
    cycle: b.editing ? cycleOf(b, spell, tradition) : "",
    moves: Boolean(tradition) && b.casting.length > 1,
    counts: b.stands.mode === "levels",
    forget: several ? loc("magic.forget", { spell: spell.name, list: entry.own?.label ?? "" }) : "",
    cast: num(spell.system?.cast),
    memorized: num(spell.system?.memorized),
    line: [known?.form, lineOf(b, spell)].filter(Boolean).join(" · "),
    save: spell.system?.save ?? "",
    summon: b.words.summonOf(spell),
    declared,
    lists: listsOfRow(b, entry, tradition),
    offList: entry.offList === true,
    tradition: tradition ?? "",
    gate: b.gateFor(entry, tradition, declared),
    ...repertoireToggle(entry, chooses),
    countTip: loc("magic.castTip", { spell: spell.name }),
    signature: b.words.signatureOf(spell),
  };
}

/** @typedef {ReturnType<typeof rowOf>} SpellRow */

/**
 * A chosen repertoire's figure at one level: the spells in it against its
 * places, the excess named where the spells outnumber them (nothing refuses
 * it), and a tooltip naming the parts and the page. Null where the list's
 * caster does not choose or the level has no slot.
 * @param {Build} b
 * @param {Places | null} r
 */
function repertoireOf(b, r) {
  if (!r) return null;
  const over = Math.max(0, r.used - r.max);
  const parts = b.places.map((part) => ` · ${loc("magic.repertoirePart", { value: part.value, name: part.label, cite: part.cite })}`).join("");
  return {
    used: r.used,
    max: r.max,
    over,
    free: Math.max(0, r.max - r.used),
    text: loc(over ? "magic.repertoireOver" : "magic.repertoire", { used: r.used, max: r.max, over }),
    tip: loc(r.inherited ? "magic.inheritedTip" : "magic.repertoireTip", { used: r.used, max: r.max, slots: r.slots, intellect: r.intellect, class: b.className, level: b.classLevel }) + parts,
  };
}

/**
 * An inventory of spell rows as `templates/lib/bucket.hbs` draws it; it takes a drop where `drop` words the place.
 * @param {Build} b
 * @param {{key: string, legend: string}} named
 * @param {SpellRow[]} spells
 * @param {{head?: object | null, drop?: string, says?: string, picks?: object | null}} [options]
 */
function bucketOf(b, { key, legend }, spells, { head = null, drop = "", says = "", picks = null } = {}) {
  // A reason every row shares is said once over them.
  const [note = "", ...others] = [...new Set(spells.map((row) => row.gate?.text ?? ""))];
  const shared = note !== "" && !others.length && (says !== "" || spells.length > 1);
  const rows = shared ? spells.map((row) => ({ ...row, gate: { ...row.gate, said: true } })) : spells;
  return { key, legend, picks, head, note: shared ? says || (spells[0]?.gate?.key === "noSlot" ? loc("magic.noSlots") : note) : "", quiet: says !== "", rows, rowPartial: SPELL_ROW, empty: !rows.length && !(drop && b.editing), emptyText: bucketLoc("empty"), canDrop: Boolean(drop) && b.editing, dropLabel: drop };
}

/**
 * Spells by level, then by name.
 * @param {Entry[]} entries
 * @returns {Entry[]}
 */
const inOrder = (entries) => [...entries].sort((x, y) => Number(x.level) - Number(y.level) || x.ref.name.localeCompare(y.ref.name));

/**
 * The picks beside a page's heading, every level first, the levels its spells are drawn from (the picked one, or every
 * one), and what a spell of the picked level costs a caster who spends points.
 * @template {{level: number, cost?: number}} L
 * @param {Build} b
 * @param {string} key  the page's
 * @param {L[]} levels
 */
function levelsOf(b, key, levels) {
  const picked = levels.find((l) => l.level === b.levels.get(key));
  const costOf = (/** @type {{cost?: number} | undefined} */ l) => (l?.cost === undefined ? "" : loc("magic.cost", { n: l.cost }));
  const titleOf = (/** @type {L} */ l) => [levelWord(l.level), costOf(l)].filter(Boolean).join(" · ");
  const rows = [{ index: 0, label: loc("magic.all"), title: loc("magic.allLevels") }, ...levels.map((l) => ({ index: l.level, label: String(l.level), title: titleOf(l) }))];
  const picks = levels.length > 1 ? { of: key, action: "spellLevel", label: loc("magic.showLevel"), rows: rows.map((row) => ({ ...row, on: row.index === (picked?.level ?? 0) })) } : null;
  const costed = picked ?? (levels.length === 1 ? levels[0] : undefined);
  return { picks, open: picked ? [picked] : levels, cost: costed && costOf(costed) ? titleOf(costed) : "" };
}

/**
 * The figure of several levels' repertoires together.
 * @param {Build} b
 * @param {ListLevel[]} levels
 */
function summed(b, levels) {
  const parts = levels.flatMap((l) => repertoireOf(b, l.repertoire) ?? []);
  if (parts.length < 2) return parts[0] ?? null;
  const sum = (/** @type {"used" | "max" | "over" | "free"} */ field) => parts.reduce((total, part) => total + part[field], 0);
  const [used, max, over] = [sum("used"), sum("max"), sum("over")];
  return { used, max, over, free: sum("free"), text: loc(over ? "magic.repertoireOver" : "magic.repertoire", { used, max, over }), tip: loc("magic.repertoireAll", { used, max }) };
}

/**
 * Whether a spell stands under more than one of the class's lists for this caster.
 * @param {Build} b
 * @param {Spell} spell
 * @returns {boolean}
 */
const heldTwice = (b, spell) => b.stands.groups.filter((g) => g.levels.some((l) => l.spells.some((entry) => entry.ref === spell))).length > 1;

/**
 * The spells a list's page shows: the repertoire (or the spells prayed for), and the formulas kept in the book.
 * @param {Build} b
 * @param {Group} g
 * @param {ListLevel[]} levels
 * @param {object | null} picks
 */
function listBuckets(b, g, levels, picks) {
  const kept = summed(b, levels);
  const rows = inOrder(levels.flatMap((l) => l.spells)).map((entry) => rowOf(b, entry, { tradition: g.key, chooses: g.chooses, several: heldTwice(b, entry.ref) }));
  const free = kept?.free ?? 0;
  const drop = kept && free ? game.i18n.format(countKey(`${LANG}.magic.free`, free), { n: String(free) }) : loc("magic.drop");
  const head = kept && { status: kept.over ? "short" : "count", text: kept.text, tip: kept.tip };
  const booked = rows.filter((row) => row.book);
  return [
    bucketOf(b, { key: "spells", legend: loc(g.chooses ? "magic.inRepertoire" : "magic.spells") }, rows.filter((row) => !row.book), { head, drop, picks }),
    ...(booked.length ? [bucketOf(b, { key: "booked", legend: loc("magic.bookTag") }, booked, { says: loc("magic.booked") })] : []),
  ];
}

/**
 * The caster level a list's page states, and where it is read.
 * @param {Build} b
 * @param {Row | undefined} row
 */
function casterOf(b, row) {
  const ladder = row?.casterLevel ? ((b.classItem?.system?.ladders ?? []).find((l) => l.key === row.casterLevel) ?? { values: [] }) : null;
  const { value } = casterLevel({ matched: true, classLevel: b.classLevel, ladder });
  return {
    caster: typeof value === "number" ? loc("magic.casterLevel", { n: value }) : "",
    casterTip: loc(ladder ? "magic.casterLadder" : "magic.casterClass", { class: b.className, level: b.classLevel }),
  };
}

/**
 * The page of one of the class's lists.
 * @param {Build} b
 * @param {Group} g
 */
function listPage(b, g) {
  const row = b.casting.find((t) => t.key === g.key);
  const study = row ? studyView(b.actor, row) : null;
  const { picks, open, cost } = levelsOf(b, g.key, g.levels);
  const figures = { class: b.className, level: b.classLevel };
  return {
    key: g.key,
    label: g.label,
    editing: b.editing,
    source: sourceOf(row ?? { label: g.label }),
    note: g.note,
    noteTip: g.note ? b.provenance("ladderTip", figures) : "",
    cost,
    ...casterOf(b, row),
    // A list that needs no study says so in edit mode alone, where it is set.
    study: study?.waived && !b.editing ? null : study,
    // The list whose casts leave stigma: its page takes the section that keeps it.
    ceremony: Boolean(row) && ceremonyRowOf(b.classItem) === row,
    deity: row ? b.words.deityOf(row.key) : null,
    // A list whose slots come at a later level still has its place to drop a spell on.
    buckets: g.levels.length || b.editing ? listBuckets(b, g, open, picks) : [],
  };
}

/**
 * The one page of a caster whose class names no list.
 * @param {Build} b
 */
function plainPage(b) {
  const { picks, open } = levelsOf(b, "", b.stands.levels);
  const entries = inOrder(open.flatMap((l) => l.spells.map((entry) => ({ ...entry, level: l.level }))));
  const bucket = bucketOf(b, { key: "spells", legend: loc("magic.spells") }, entries.map((entry) => rowOf(b, entry)), { drop: loc("magic.drop"), picks });
  return { key: "", label: "", editing: b.editing, buckets: b.stands.levels.length ? [bucket] : [] };
}

/**
 * The data of the Magic group's tabs: a page for each list tab, by the tab's key, and the Casting and Spell book tabs.
 * @param {unknown} actor
 * @param {unknown} standing  `magicStanding`'s answer
 * @param {Seat} seat
 * @param {unknown} words  a `Words`
 */
export function magicPages(actor, standing, seat, words) {
  const read = /** @type {Standing} */ (standing);
  /** @type {Build} */
  const b = { ...read, ...seat, actor: /** @type {{isOwner: boolean}} */ (actor), words: /** @type {Words} */ (words) };
  const byList = b.stands.mode === "lists";
  const pages = byList ? b.stands.groups.map((g) => listPage(b, g)) : [plainPage(b)];
  const last = LIST_TABS.length - 1;
  // Past the last tab's own list, one that starts at a later level is drawn in edit mode alone, as a tab of its own is.
  const lastly = pages.slice(last).filter((_page, n) => b.editing || !b.waiting[last + n]);
  const other = inOrder(b.stands.other.flatMap((l) => l.spells)).map((entry) => rowOf(b, entry));
  const tab = { editable: b.editable, owns: b.actor.isOwner, emptyHint: loc("magic.empty") };
  return {
    byList,
    lists: Object.fromEntries(LIST_TABS.map((key, i) => /** @type {const} */ ([key, { ...tab, pages: i === last ? lastly : pages.slice(i, i + 1) }]))),
    casting: {
      byList,
      owns: b.actor.isOwner,
      editing: b.editing,
      signature: b.words.signature,
      pools: b.pools.length,
      resetLabel: game.i18n.localize("ACKS.spells.ResetSlots"),
    },
    spellbook: { formulas: b.words.formulas, other: bucketOf(b, { key: "other", legend: loc("magic.other") }, other, { says: loc("magic.otherNote") }) },
  };
}
