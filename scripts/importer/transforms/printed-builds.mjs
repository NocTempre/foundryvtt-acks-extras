// @ts-check
/**
 * The build the Judges Journal prints for a spell, read from the Judge's copy (`build-reader.mjs`) and
 * put on the spell as the page's text left it: the rows chosen, each a copy of
 * its chart's row, and what they do at the cast in place of the rows read from
 * the spell's own words. What a build does not say stays as it was read, and a
 * build that does not read leaves its spell alone.
 */
import { MODULE_ID } from "../constants.mjs";
import { readKey, readLeaves } from "../held-edits.mjs";
import { coreFieldsFrom, splitList } from "../../magic/spell-logic.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { SPELL_CHARTS, chart, chartOptions, pieceData } from "../../magic/piece-library.mjs";
import { BUILD_PARTS } from "../../magic/spell-cost.mjs";
import { PIECES, WRITTEN, applyBuild, composeSpell, likeNumbers } from "../../magic/spell-pieces.mjs";
import { doing, rowsOver, unsaid } from "../../magic/printed-rows.mjs";
import { PRINTED_ORIGIN } from "../../lib/magic-vocab.mjs";
import { ensure } from "../../lib/tables.mjs";
import { BOOK_CODE } from "../books/index.mjs";
import { buildsIn, has, readBuild, sameName, wordsIn } from "./build-reader.mjs";

const { types: BUILT_TYPES, ownWords: OWN_WORDS } = BOOK_CODE.jj.printedBuilds;

/** @typedef {import("../../magic/spell-cost.mjs").BuildRow} BuildRow */
/** @typedef {import("../../magic/spell-cost.mjs").SpellBuild} SpellBuild */
/** @typedef {import("../../magic/spell-pieces.mjs").SpellFlag} SpellFlag */
/** @typedef {import("../../magic/piece-library.mjs").ChartOption} ChartOption */
/** @typedef {import("./build-reader.mjs").ReadHalf} ReadHalf */
/** @typedef {ReadHalf["rows"][number]} ReadRow */
/** @typedef {Record<string, unknown>} EffectRow */

const PREFIX = "def.spell.";
/** The word for every effect of a spell, among what it keeps as its page has it. */
const ALL = new Set(["effects"]);
/** The pieces the cast leaves to the table and no page's row tells: a word on the card. */
const TOLD = Object.freeze(new Set(["castTurns", "limitDay", "wallMoves", "attackUnwilling"]));

/** The kinds of creature a row's piece holds a spell to. */
const kindsOf = (/** @type {{piece: string, kind: string}} */ { piece, kind }) => (PIECES[piece]?.kind === "filter" ? splitList(kind) : []);

/** A type's charts as a build reads them. */
export const printedCharts = (/** @type {string} */ school, /** @type {import("../../magic/spell-cost.mjs").BuildPart} */ part) => chartOptions(school, part).map((option) => ({ ...option, names: kindsOf(option) }));

/**
 * The text of every build the imported pages print, with the type it is printed under.
 * @returns {{name: string, school: string, text: string}[]}
 */
const printedTexts = () => BUILT_TYPES.flatMap((school) => buildsIn(Object.values(chart(`${school}Builds`)).map((row) => String(Reflect.get(row, "text") ?? ""))).map((build) => ({ ...build, school })));

/** Whether a build is printed for a spell of a name, in the pages the world has imported. */
export function printedBuildNames() {
  const texts = printedTexts();
  return (/** @type {string} */ name) => texts.some((build) => sameName(build.name, name));
}

/** The types of effect that set a thing down: a build has one word for it and a page may have the other. */
const THINGS = Object.freeze(new Set(["wall", "createObject"]));

/** The faces of an effect's dice, however many are thrown. */
const facesOf = (/** @type {EffectRow} */ { roll }) => /d\d+/u.exec(typeof roll === "string" ? roll : "")?.[0];
/** The rows of the page a build's effect could stand in for: never a reverse's, and never one of other dice. */
const rowsLike = (/** @type {EffectRow} */ made, /** @type {EffectRow[]} */ read, things = false) => read.filter((row) => {
  const alike = row["type"] === made["type"] || (things && THINGS.has(String(row["type"])) && THINGS.has(String(made["type"])));
  return alike && row["reversed"] !== true && (facesOf(row) ?? facesOf(made)) === (facesOf(made) ?? facesOf(row));
});

/** What an effect of a build does by itself, before its aim and its time. */
const effectAlone = (/** @type {string} */ school, /** @type {BuildRow} */ row) => composeSpell({ school, rows: [{ ...row, to: "" }], bonus: null }).effects.find(({ type }) => type !== "limitation");

/**
 * The page's rows an effect of a build could be written in place of: one, or several that do the same. A thing that does its
 * work on whoever meets it is found by that work first, as a page may tell of it alone.
 * @param {string} school
 * @param {BuildRow} row
 * @param {EffectRow[]} read
 * @returns {EffectRow[]}
 */
function twinsOf(school, row, read) {
  const made = effectAlone(school, row);
  const caught = /** @type {EffectRow | undefined} */ (PIECES[row.piece]?.caught?.(row.numbers.split(","), splitList(row.kind)));
  const met = caught ? rowsLike(caught, read) : [];
  if (met.length === 1) return met;
  if (!made) return [];
  const like = rowsLike(made, read, !caught);
  const same = like.filter((one) => doing(one) === doing(made));
  return same.length > 0 ? same : like;
}

/** The words a choice among a row's own is labelled with, after the row's. */
const choiceOf = (/** @type {ChartOption} */ { label }) => wordsIn(label.split(": ").at(-1) ?? "");

/**
 * The choice of a chart's row a clause takes: the one it names, else the one that does what a row of the page does. Where
 * neither settles it the row keeps what all its choices agree on, and what the page says of the rest stands.
 * @param {string} school
 * @param {ReadRow} row
 * @param {EffectRow[]} read
 * @returns {Promise<BuildRow>}
 */
async function rowAt(school, row, read) {
  const { part, id, label, figure, times, text, key, to } = row;
  const words = { key, part, label: text, figure, times, to, piece: "", numbers: "", kind: "", from: "", effects: [] };
  if (!id) return words;
  const options = chartOptions(school, part).filter((one) => one.id.split(".", 1)[0] === id.split(".", 1)[0]);
  const said = wordsIn(text);
  const rows = await Promise.all(options.map(async (option) => {
    const { name, system } = await pieceData(school, part, option);
    const own = choiceOf(option).filter((word) => options.every((other) => other === option || !has(choiceOf(other), word)));
    return { named: [...own, ...kindsOf(option)].some((word) => has(said, word)), row: { ...words, label: name, piece: system.piece, numbers: system.numbers, kind: system.kind, from: `spellPiece.${school}${BUILD_PARTS[part]}.${option.id}` } };
  }));
  const does = part === "effect" && !times ? rows.filter((one) => rowsLike(effectAlone(school, one.row) ?? {}, read).some((of) => doing(of) === doing(effectAlone(school, one.row) ?? {}))) : [];
  const [only] = [rows, rows.filter((one) => one.named), does].find((found) => found.length === 1) ?? [];
  if (only) return only.row;
  const settled = (/** @type {"piece" | "numbers" | "kind"} */ field) => (rows.every(({ row: one }) => one[field] === rows[0]?.row[field]) ? (rows[0]?.row[field] ?? "") : "");
  return { ...words, label, piece: settled("piece"), numbers: settled("numbers"), kind: settled("kind") };
}

/** Fills what a row's chart leaves to the spell itself from the rows just read, since the library may not hold it yet. */
function filledFrom(/** @type {SpellFlag} */ spell, /** @type {string} */ id, /** @type {BuildRow} */ row) {
  const { kind, like } = PIECES[row.piece] ?? {};
  const figures = like?.id === id ? likeNumbers(like, spell.effects ?? []) : { numbers: "", kind: "" };
  row.numbers ||= figures.numbers;
  row.kind ||= figures.kind || (kind === "element" ? (spell.elements ?? []).join(", ") : "");
}

/**
 * One half's rows, each effect under the key of the page's row it stands in for.
 * @param {ReadHalf} half
 * @param {SpellFlag} spell
 * @param {{half: number, id: string, taken: Set<unknown>, unsure: Set<string>, open: Set<string>}} into which half it is, the spell, the page's rows already stood in for, the effects that could stand for several, and the rows with a choice left open
 * @returns {Promise<BuildRow[]>}
 */
async function rowsOfHalf(half, spell, { half: at, id, taken, unsure, open }) {
  const own = (/** @type {string} */ key) => (at > 0 ? `${key}Part${at + 1}` : key);
  const read = (spell.effects ?? []).filter(({ key }) => !taken.has(key));
  /** @type {Map<string, string>} */
  const keys = new Map();
  const rows = [];
  for (const one of half.rows) {
    const row = await rowAt(half.school, one, read);
    const takes = PIECES[row.piece]?.kind;
    if (one.id && !row.from) open.add(own(row.key));
    filledFrom(spell, id, row);
    if (row.part === "effect" && !row.times) {
      const [twin, ...others] = twinsOf(half.school, row, read.filter(({ key }) => !taken.has(key)));
      // Where several rows of the page could be meant, they stand and the build's says nothing.
      if (others.length > 0) unsure.add(own(row.key));
      else if (twin) taken.add(twin["key"]);
      if (takes === "damage" && !row.kind) row.kind = [twin?.["damage"] ?? []].flat().map(String).join(", ");
      keys.set(row.key, twin && others.length === 0 ? String(twin["key"]) : own(row.key));
    }
    rows.push(row);
  }
  return rows.map((row) => ({ ...row, key: keys.get(row.key) ?? own(row.key), to: keys.get(row.to) ?? "" }));
}

/** What a row of a build is, whatever effect it works on. */
const placeOf = (/** @type {BuildRow} */ { part, label, figure, times, from }) => JSON.stringify([part, label, figure, times, from]);
const isBase = (/** @type {BuildRow} */ row) => row.part === "effect" && !row.times;

/**
 * The halves of a build as one: a row every effect shares stands once, any other once for each effect of its half.
 * @param {BuildRow[][]} halves
 * @param {boolean} alike whether one type prices them all
 * @returns {BuildRow[]}
 */
function joined(halves, alike) {
  if (halves.length === 1) return halves[0] ?? [];
  const shared = new Set((halves[0] ?? []).filter((row) => alike && !isBase(row) && !row.to && halves.every((rows) => rows.some((other) => !other.to && placeOf(other) === placeOf(row)))).map(placeOf));
  return halves.flatMap((rows, i) => {
    const effects = rows.filter(isBase);
    return rows.flatMap((row) => {
      if (isBase(row) || row.to) return [row];
      if (shared.has(placeOf(row))) return i === 0 ? [row] : [];
      return effects.map(({ key }, n) => ({ ...row, key: n > 0 ? `${row.key}On${n + 1}` : row.key, to: key }));
    });
  });
}

/** @typedef {{build: SpellBuild, told: ReadonlySet<string>, unsure: ReadonlySet<string>, unsettled: boolean}} PrintedBuild the build, the keys of the rows its spell tells as words, and those of the effects the page's own rows stand for, and whether a row it names leaves a choice open */

/**
 * The build printed for a spell.
 * @param {string} id the spell's imported id
 * @param {string} name
 * @param {SpellFlag} spell what the page's text gave
 * @returns {Promise<PrintedBuild | {unread: string} | null>} null where none is printed in the pages imported; `unread` the clause or the total that does not read
 */
export async function printedBuild(id, name, spell) {
  await ensure(SPELL_CHARTS);
  const printed = printedTexts().find((build) => sameName(build.name, name));
  if (!printed) return null;
  const { school, text } = printed;
  const read = readBuild(text, school, { charts: printedCharts, schools: BUILT_TYPES });
  if ("unread" in read) return read;
  const taken = new Set();
  /** @type {Set<string>} */
  const unsure = new Set();
  /** @type {Set<string>} */
  const open = new Set();
  const halves = [];
  for (const [i, half] of read.halves.entries()) halves.push(await rowsOfHalf(half, spell, { half: i, id, taken, unsure, open }));
  const rows = joined(halves, read.halves.every((half) => half.school === read.halves[0]?.school));
  return { build: { school, rows, bonus: null }, told: new Set(rows.filter(({ piece }) => TOLD.has(piece)).map(({ key }) => key)), unsure, unsettled: open.size > 0 };
}

/** @typedef {import("../../magic/spell-pieces.mjs").ComposedSpell} ComposedSpell */

/** @typedef {Record<string, unknown> | null | undefined} Part a part of a spell's shape */

/** The aim: a page that names the willing or a kind keeps them where the build asks no save and names none. */
function aimOver(/** @type {Part} */ target, /** @type {Part} */ read, /** @type {Part} */ save) {
  if (!target || !read) return target;
  const kinds = read["filters"];
  const willing = read["model"] === "recipient" && target["model"] === "creature" && save?.["effect"] === "none";
  const named = Array.isArray(target["filters"]) && target["filters"].length > 0;
  return { ...target, ...(willing ? { model: "recipient" } : {}), ...(Array.isArray(kinds) && !named ? { filters: kinds } : {}) };
}

/** The range: close at hand the page words better, and so a touch whose reverse reaches further. */
const rangeOver = (/** @type {Part} */ range, /** @type {Part} */ read) => ((range?.["value"] === 0 && read?.["shape"]) || (range?.["shape"] === "touch" && read?.["shape"] === "touchOrDistance") ? null : range);

/** The time, with what its page notes on the same one. */
const timeOver = (/** @type {Part} */ duration, /** @type {Part} */ read) => (duration && read?.["note"] && read["shape"] === duration["shape"] ? { ...duration, note: read["note"] } : duration);

/**
 * The shape a build gives a spell, less what it does not say and the page does.
 * @param {ComposedSpell} composed
 * @param {SpellFlag} spell
 * @param {readonly string[]} own the parts that stand whatever the build says
 * @returns {ComposedSpell}
 */
function shapeOver(composed, spell, own) {
  const read = /** @type {Record<string, Part>} */ (/** @type {unknown} */ (spell));
  const { target, range, duration, save, castingTime } = /** @type {Record<string, Part>} */ (/** @type {unknown} */ (composed));
  const parts = {
    save,
    range: rangeOver(range, read["range"]),
    duration: timeOver(duration, read["duration"]),
    castingTime: castingTime?.["shape"] === "timed" && unsaid(castingTime["value"]) ? null : castingTime,
    target: aimOver(target, read["target"], save),
  };
  return /** @type {ComposedSpell} */ (/** @type {unknown} */ ({ ...composed, ...Object.fromEntries(Object.entries(parts).map(([part, said]) => [part, own.includes(part) ? null : said])) }));
}

/**
 * A spell as its printed build has it.
 * @param {string} id the spell's imported id
 * @param {string} name
 * @param {SpellFlag} spell what the page's text gave
 * @returns {Promise<{spell: SpellFlag, change: SpellFlag, unsettled: boolean} | null>} the whole spell, what the build changed on it and whether a row of it leaves a choice open, or null where it has no build that reads
 */
export async function withPrintedBuild(id, name, spell) {
  const printed = await printedBuild(id, name, spell);
  if (!printed || "unread" in printed) return null;
  const { build, told, unsure, unsettled } = printed;
  const own = OWN_WORDS[id.slice(PREFIX.length)] ?? [];
  const read = spell.effects ?? [];
  const composed = shapeOver(composeSpell(build), spell, own);
  composed.effects = own.some((part) => ALL.has(part)) ? [] : composed.effects.filter(({ key }) => [...unsure].every((one) => key !== `_${one}`));
  const spoken = new Set([...told].map((key) => `_${key}`));
  // A row the build could do with a figure its chart does not give is a word on the card.
  const cards = build.rows.filter(({ key }) => told.has(key) && composed.effects.every((row) => row["key"] !== `_${key}`)).map(({ key, label }) => ({ key: `_${key}`, type: "limitation", appliesTo: "area", saveEffect: "none", note: label }));
  composed.effects = rowsOver([...composed.effects, ...cards], read, { own, told: spoken });
  // A creature stays past a spell whose page prints no time, until its build prints one.
  const timed = Reflect.get(spell["duration"] ?? {}, "shape") === "special" && composed.duration?.["shape"] === "fixed";
  if (timed) composed.effects = composed.effects.map((row) => (row["controlEnd"] === "stays" ? { ...row, controlEnd: "gone" } : row));
  const built = new Set(composed.effects.map(({ key }) => key));
  // A spell that is the caster's alone is so in every row of its page.
  const alone = composed.target && Reflect.get(composed.target, "model") === "self";
  const left = read.filter((row) => !built.has(`_${String(row["key"])}`)).map((row) => (alone && row["appliesTo"] === "recipient" ? { ...row, appliesTo: "self" } : row));
  const { change } = applyBuild({ ...spell, effects: left }, composed, { parts: WRITTEN, school: spell.type ? "" : build.school, origin: PRINTED_ORIGIN });
  const changed = { ...change, build };
  return { spell: { ...spell, ...changed }, change: changed, unsettled };
}

/** Every part of a spell a build may write, by its name on the spell. */
const SHAPE = Object.freeze(["target", "range", "duration", "save", "castingTime"]);

/** Whether a hand has built the spell on its Build tab, so no printed build is laid over it. */
export const builtByHand = (/** @type {{flags?: Record<string, unknown>} | null | undefined} */ doc) => {
  const mine = /** @type {{spell?: {build?: {rows?: unknown[]}}, cookbook?: {read?: {spell?: Record<string, unknown>}}} | undefined} */ (doc?.flags?.[MODULE_ID]);
  return (mine?.spell?.build?.rows?.length ?? 0) > 0 && !givenBuild(doc);
};

/** Whether the import has given a document its printed build before, whatever became of it since. */
export const givenBuild = (/** @type {{flags?: Record<string, unknown>} | null | undefined} */ doc) =>
  Object.hasOwn(/** @type {{cookbook?: {read?: {spell?: object}}} | undefined} */ (doc?.flags?.[MODULE_ID])?.cookbook?.read?.spell ?? {}, BUILD_LEAF);
const BUILD_LEAF = readKey("build.rows");

/** @typedef {{name: string, system: Record<string, unknown>, flags: Record<string, {cookbook: {read?: {spell?: Record<string, unknown>}}, spell: SpellFlag}>}} SpellItem creation data `bindSpell` made */

/**
 * A spell's creation data with its printed build on it, each part the build wrote recorded in the stamp so a repair can tell a hand's change.
 * @param {string} id the spell's imported id
 * @param {SpellItem} item
 * @returns {Promise<{item: SpellItem, change: SpellFlag | null, unsettled: boolean}>} the item as it came, and no change, where there is no build that reads
 */
export async function bindPrintedBuild(id, item) {
  const mine = item.flags[MODULE_ID];
  const given = mine && automationOn("automateSpellBuild") ? await withPrintedBuild(id, item.name, mine.spell) : null;
  if (!mine || !given) return { item, change: null, unsettled: false };
  const { spell, change, unsettled } = given;
  const wrote = Object.fromEntries(["build", "elements", ...SHAPE].flatMap((part) => (Reflect.has(change, part) ? [[part, Reflect.get(change, part)]] : [])));
  const cookbook = { ...mine.cookbook, read: { ...mine.cookbook.read, spell: { ...mine.cookbook.read?.spell, ...readLeaves([wrote]) } } };
  return { item: { ...item, system: { ...item.system, ...coreFieldsFrom(spell) }, flags: { ...item.flags, [MODULE_ID]: { ...mine, cookbook, spell } } }, change, unsettled };
}
