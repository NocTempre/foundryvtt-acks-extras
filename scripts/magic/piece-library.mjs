// @ts-check
/* global fromUuidSync */
/**
 * The pieces a custom spell is built from (JJ pp. 339-363): the `acks-extras.spellPiece`
 * Items the import makes from the imported charts or a hand makes, and the choices one
 * leaves to be made. A chart's row is read here into the piece it stands for.
 */
import { FLAG_SPELL, LANG_PREFIX, MODULE_ID, SPELL_PIECE_TYPE, SPELL_TYPE } from "./constants.mjs";
import { BUILD_PARTS } from "./spell-cost.mjs";
import { PIECES, composeSpell, likeNumbers, numbersOf, piecesOf, variantsOf } from "./spell-pieces.mjs";
import { effectRowView } from "./describe.mjs";
import { displayDuration, displayRange, splitList } from "./spell-logic.mjs";
import { CONDITION_KEYS, DAMAGE_TYPES, choicesOf } from "../lib/vocab.mjs";
import { MONSTER_TYPES } from "../monsters/config.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { TARGET_FILTERS, vocabChoices, vocabLabel } from "../lib/magic-vocab.mjs";
import { byCookbookIdAsync, cookbookRow, libraryDocsWhere, libraryRows } from "../lib/library.mjs";

/** The imported document the charts are read from. */
export const SPELL_CHARTS = "customSpells";
const BUILD_PREFIX = `${LANG_PREFIX}.build`;
const loc = /** @type {(key: string, data?: Record<string, unknown>) => string} */ (makeLoc(BUILD_PREFIX));

/** @typedef {import("./spell-cost.mjs").BuildPart} BuildPart */
/** @typedef {import("./spell-pieces.mjs").Piece} Piece */
/** @typedef {{label?: string, baseCost?: string, factor?: string, baseCostFigure?: number | null, baseCostTimes?: boolean, factorFigure?: number | null, spellBuildPoints?: number | null, piece?: string, numbers?: string, kind?: string}} ChartRow */
/** @typedef {{id: string, label: string, figure: number | null, times: boolean, group: string, piece: string, numbers: string, kind: string}} ChartOption */
/** @typedef {{part: string, types: string[], figure: number | null, times: boolean, piece: string, numbers: string, kind: string, group: string, effects: Record<string, unknown>[]}} PieceSystem what a piece keeps (`data/spell-piece-data.mjs`) */
/** @typedef {{uuid: string, id: string, name: string, img: string, type?: string, system: PieceSystem, flags?: object}} PieceItem */

/** Each part's own icon, and the picture its pieces start with. */
export const PART_MARKS = Object.freeze({
  effect: { icon: "fa-wand-sparkles", img: "icons/svg/aura.svg" }, target: { icon: "fa-bullseye", img: "icons/svg/target.svg" }, duration: { icon: "fa-hourglass-half", img: "icons/svg/clockwork.svg" },
  range: { icon: "fa-arrows-left-right", img: "icons/svg/direction.svg" }, save: { icon: "fa-shield-halved", img: "icons/svg/shield.svg" }, source: { icon: "fa-book", img: "icons/svg/book.svg" },
});

/** Whether a document is a spell piece. */
export const isSpellPiece = (/** @type {{type?: string | undefined} | null | undefined} */ doc) => doc?.type === SPELL_PIECE_TYPE;

/** The parts of a build, in the book's order. */
export const PARTS = /** @type {BuildPart[]} */ (Object.keys(BUILD_PARTS));

const CONDITIONS = () => /** @type {Record<string, string>} */ (choicesOf(CONDITION_KEYS));
/**
 * Every way to choose so many of a list.
 * @param {string[]} list
 * @param {number} count
 * @returns {string[][]}
 */
const chosenOf = (list, count) => (count < 1 ? [[]] : list.flatMap((one, i) => chosenOf(list.slice(i + 1), count - 1).map((rest) => [one, ...rest])));
/** Each set of so many saving throws, as one choice. */
function saveSets(/** @type {string} */ numbers) {
  const { none: _none, ...saves } = vocabChoices("saveCategory");
  const [count = ""] = splitList(numbers);
  return Object.fromEntries(chosenOf(Object.keys(saves), Number(count) || 1).map((set) => [set.join(", "), set.map((key) => saves[key]).join(", ")]));
}
/**
 * What a kind of piece names, as the module's own list of it; an element is typed, as the spell's are.
 * @type {Record<string, (numbers: string) => Record<string, string>>}
 */
const KINDS = { save: saveSets, spellType: () => vocabChoices("spellType"), creatureType: () => /** @type {Record<string, string>} */ (choicesOf(MONSTER_TYPES)), damage: () => /** @type {Record<string, string>} */ (choicesOf(DAMAGE_TYPES)), condition: CONDITIONS, filter: () => vocabChoices("targetFilter") };
/**
 * The kinds that are documents: what each sits in a socket as, and what its socket takes.
 * @type {Record<string, {type: string, legend: string, refusal: string, takes: (doc: {documentName?: string, type?: string}) => boolean}>}
 */
export const HELD = {
  creature: { type: "Actor", legend: "kind.creature", refusal: "creatureRefused", takes: ({ documentName }) => documentName === "Actor" },
  spell: { type: "Item", legend: "kind.spell", refusal: "spellRefused", takes: ({ documentName, type }) => documentName === "Item" && type === SPELL_TYPE },
  ability: { type: "Item", legend: "kind.ability", refusal: "abilityRefused", takes: ({ documentName, type }) => documentName === "Item" && type === "ability" },
};
/** The document a build row names, by its imported id or its uuid. */
export const heldBy = (/** @type {string} */ ref, type = "Actor") => /** @type {{uuid: string, name: string} | null} */ (/** @type {unknown} */ (ref ? (cookbookRow(type, ref) ?? fromUuidSync(/** @type {never} */ (ref), { strict: false })) : null));
const choiceLabel = (/** @type {() => Record<string, string>} */ choices, /** @type {string} */ key) => choices()[key] ?? key;

/**
 * @param {string} id
 * @returns {Record<string, ChartRow>}
 */
export const chart = (id) => /** @type {Record<string, ChartRow> | null} */ (optTable(SPELL_CHARTS, id)) ?? {};

/** The creatures a chart's row names, by their imported ids. */
export const creaturesOf = (/** @type {ChartRow} */ { piece = "", kind = "" }) => (PIECES[piece]?.kind === "creature" ? splitList(kind) : []);

/** What tells one choice of a chart's row from the next: a piece, a condition, a kind, a creature, or the dice as they stand. */
function variantLabel(/** @type {string} */ of) {
  if (Object.hasOwn(PIECES, of)) return loc(`piece.${of}`);
  if (Object.hasOwn(TARGET_FILTERS, of)) return vocabLabel("targetFilter", of);
  return Object.hasOwn(CONDITION_KEYS, of) ? choiceLabel(CONDITIONS, of) : (heldBy(of)?.name ?? of.split(".").at(-1) ?? of);
}

/** A choice's own part of its piece's id: which it is, whatever its place among them. */
const slugOf = (/** @type {string} */ of) => of.replaceAll(/[^\w+]+/gu, "-");

/**
 * The rows of one chart to choose from; a row with a label alone heads those under it.
 * @param {string} school
 * @param {BuildPart} part
 * @returns {ChartOption[]}
 */
export function chartOptions(school, part) {
  let group = "";
  /** @type {ChartOption[]} */
  const options = [];
  for (const [id, row] of Object.entries(chart(`${school}${BUILD_PARTS[part]}`))) {
    const label = row.label ?? "";
    const effect = part === "effect";
    const printed = effect ? row.baseCost : row.factor;
    if (!printed) {
      group = label;
      continue;
    }
    const priced = { figure: (effect ? row.baseCostFigure : row.factorFigure) ?? null, times: !effect || row.baseCostTimes === true, group };
    // A cost of so many for each level of a spell has no figure until the spell is named, so what it prints is the piece's number.
    const each = PIECES[row.piece ?? ""]?.kind === "spell" ? { numbers: /[\d.]+/u.exec(printed)?.[0] ?? "" } : {};
    // A row that offers one of several pieces, dice, conditions or creatures is a choice for each.
    for (const { of, ...does } of variantsOf(row)) options.push({ ...priced, ...does, ...each, id: of ? `${id}.${slugOf(of)}` : id, label: of ? loc("variant", { label, of: variantLabel(of) }) : label });
  }
  return options;
}

/**
 * The dice, the bonus a level and the damage types of an imported spell's row, for a piece whose chart leaves any of them out; blank where the spell is not imported.
 * @param {Piece["like"]} like
 * @returns {Promise<{numbers: string, kind: string}>}
 */
async function likeRow(like) {
  const spell = like && (await byCookbookIdAsync("Item", like.id));
  if (!spell) return { numbers: "", kind: "" };
  const { effects = [] } = /** @type {{getFlag: (scope: string, key: string) => {effects?: import("./spell-pieces.mjs").ReadRow[]} | undefined}} */ (/** @type {unknown} */ (spell)).getFlag(MODULE_ID, FLAG_SPELL) ?? {};
  return likeNumbers(like, effects);
}

/**
 * The creation data of the piece a chart's row stands for.
 * @param {string} school the spell type whose chart it is
 * @param {BuildPart} part
 * @param {ChartOption} option
 */
export async function pieceData(school, part, { label, id: _id, ...option }) {
  const like = await likeRow(PIECES[option.piece]?.like);
  return { name: label, type: SPELL_PIECE_TYPE, img: PART_MARKS[part].img, system: { ...option, part, types: [school], numbers: option.numbers || like.numbers, kind: option.kind || like.kind } };
}

/**
 * What a piece does at the cast, as its window and a spell's board edit it: the pieces of its part, the numbers it reads one by one, and what it names.
 * @param {{part: string, piece: string, numbers: string, kind: string}} row
 */
export function behaviorView({ part, piece, numbers, kind }) {
  const names = piecesOf(/** @type {BuildPart} */ (part));
  const read = names.includes(piece) ? PIECES[piece] : undefined;
  const known = KINDS[read?.kind ?? ""]?.(numbers) ?? null;
  const typed = numbers.split(",").map((one) => one.trim());
  return {
    pieces: Object.fromEntries(names.map((name) => [name, loc(`piece.${name}`)])),
    numbers: (read?.numbers ?? []).map((name, i) => ({ label: loc(`number.${name}`), value: typed[i] ?? "" })),
    kindLabel: read?.kind ? loc(`kind.${read.kind}`) : "",
    held: HELD[read?.kind ?? ""] ?? null,
    kinds: known && kind && !Object.hasOwn(known, kind) ? { ...known, [kind]: kindWords(known, kind) } : known,
  };
}

/** What a row's kind says in words. */
const kindWords = (/** @type {Record<string, string>} */ known, /** @type {string} */ kind) => splitList(kind).map((/** @type {string} */ one) => choiceLabel(() => known, one)).join(", ");

/** What a duration or a range row writes on the spell, in the words its own line has. */
const lineOf = (/** @type {import("./spell-pieces.mjs").ComposedSpell} */ { duration, range }) => displayDuration(duration) || displayRange(range);

/**
 * What a row by itself makes of a spell.
 * @param {{part: string, piece: string, numbers: string, kind: string, effects?: Record<string, unknown>[]}} row
 * @param {string} school
 */
const alone = ({ part, piece, numbers, kind, effects = [] }, school) => composeSpell({ school, bonus: null, rows: [{ key: "row", label: "", figure: null, times: false, to: "", part, piece, numbers, kind, effects }] });

/** The effect rows a piece makes by itself, for a hand to go on from. */
export const effectsAlone = (/** @type {PieceSystem} */ system) => alone(system, system.types[0] ?? "").effects.filter(({ type }) => type !== "limitation");

/**
 * What a row puts on a spell by itself, in words: its effects as Mechanics lists them, or the stat it sets. A row that only works on another, or that the cast cannot carry out, is named by what it does.
 * @param {{part: string, piece: string, numbers: string, kind: string, effects?: Record<string, unknown>[]}} row
 * @param {string} school
 * @returns {string}
 */
export function rowWords(row, school) {
  const { part, piece, numbers, kind } = row;
  const composed = alone(row, school);
  const nameOf = (/** @type {string} */ ref) => heldBy(ref)?.name ?? null;
  const read = Object.hasOwn(PIECES, piece) ? PIECES[piece] : undefined;
  // Whom it lands on is the target's own row to say, and one the table handles is named for what it is.
  const views = read?.line || read?.asked ? [] : composed.effects.filter(({ type }) => type !== "limitation").map((effect, i) => /** @type {{kind: string, text: string}} */ (/** @type {unknown} */ (effectRowView({ ...effect, appliesTo: "self" }, i, { nameOf }))));
  const written = part === "effect" ? views.filter(({ text }) => text && text !== "—").map(({ kind: name, text }) => `${name}: ${text}`).join("; ") : lineOf(composed);
  if (written) return written;
  if (!read) return loc("noPiece");
  const named = splitList(kind).length > 0 ? wordsOfKind(read.kind ?? "", numbers, kind) : "";
  const figures = numbersOf(numbers).slice(0, read.numbers.length).map((n, i) => `${loc(`number.${read.numbers[i]}`)} ${n}`).join(", ");
  return [loc(`piece.${piece}`), figures, named].filter(Boolean).join(" · ");
}

/** What a kind names, in words: the document's name, or each of the module's own. */
function wordsOfKind(/** @type {string} */ family, /** @type {string} */ numbers, /** @type {string} */ kind) {
  if (HELD[family]) return heldBy(kind, HELD[family].type)?.name ?? kind;
  return kindWords(KINDS[family]?.(numbers) ?? {}, kind);
}

/**
 * Whether a piece's own words leave something for the spell to choose: what it names, or a number it reads.
 * @param {{piece: string, numbers: string, kind: string}} row
 */
export function leftOpen({ piece, numbers, kind }) {
  const read = Object.hasOwn(PIECES, piece) ? PIECES[piece] : undefined;
  if (!read) return false;
  return Boolean(read.kind && !kind) || splitList(numbers).length < read.numbers.length;
}

/** The index rows of every piece the world and its library hold. */
export const pieceRows = () => libraryRows("Item", isSpellPiece);

/**
 * The pieces of the world and its library for one part, by group and name; those of a type of spell alone where one is named.
 * @param {string} part
 * @param {string} school
 * @returns {Promise<PieceItem[]>}
 */
export async function piecesFor(part, school) {
  const all = /** @type {PieceItem[]} */ (/** @type {unknown} */ ([...await libraryDocsWhere("Item", isSpellPiece)]));
  return all.filter(({ system }) => system.part === part && (!school || system.types.length === 0 || system.types.includes(school)));
}
