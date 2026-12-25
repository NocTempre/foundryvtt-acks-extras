// @ts-check
/**
 * A rolled scroll's or map's contents in words: rows for a Judges' card, and
 * the text written into the item. Pure; the feature's localizer is passed in.
 */
import { escape } from "../lib/util.mjs";
import { newSecretId, secretBlock } from "../lib/secrets.mjs";

/** @typedef {import("./contents-logic.mjs").Contents} Contents */
/** @typedef {import("./contents-logic.mjs").ScrollPart} ScrollPart */
/** @typedef {import("./contents-logic.mjs").ScrollSpell} ScrollSpell */
/** @typedef {import("./contents-logic.mjs").MapPart} MapPart */
/** @typedef {import("./contents-logic.mjs").Clue} Clue */
/** @typedef {import("./contents-logic.mjs").Drawn} Drawn */
/** @typedef {import("./contents-logic.mjs").Thrown} Thrown */
/** @typedef {(key: string, data?: Record<string, unknown>) => string} Loc */
/** @typedef {{name: string, total: string, detail?: string}} Row */

const NO_THROW = "—";

const diceText = (/** @type {Thrown | null | undefined} */ thrown) => (thrown ? `${thrown.die} = ${thrown.total}` : NO_THROW);

/**
 * A field of a drawn row as text.
 * @param {Drawn | null} drawn
 * @param {string} key
 * @returns {string}
 */
const wordsOf = (drawn, key) => {
  const held = drawn?.fields[key];
  return typeof held === "string" ? held : "";
};

/** @type {(spell: ScrollSpell, loc: Loc) => string} */
const spellName = (spell, loc) => spell.name || loc("contents.noSpell");

/** @type {(spell: ScrollSpell, loc: Loc) => string} */
const levelText = (spell, loc) => (spell.level === null ? loc("contents.levelUnnamed") : loc("contents.level", { level: spell.level }));

/** @type {(contents: Contents, loc: Loc) => string} */
const hoardText = ({ holds, parts }, loc) => {
  const types = (holds.types ?? []).join(", ");
  if (holds.times !== undefined && parts.length > 1) return loc("contents.leadsTogether", { types, times: holds.times, maps: parts.length });
  return holds.times === undefined ? loc("contents.leads", { types }) : loc("contents.leadsTimes", { types, times: holds.times });
};

/** @type {(clue: Clue, loc: Loc) => string} */
const clueWords = (clue, loc) =>
  loc("contents.clueWords", { detail: wordsOf(clue.detail, "detail"), content: wordsOf(clue.content, "content"), obscurity: [wordsOf(clue.obscurity, "obscurity"), wordsOf(clue.hidden, "type")].filter(Boolean).join(": ") });

/**
 * @param {ScrollPart} part
 * @param {Loc} loc
 * @returns {Row[]}
 */
const scrollRows = (part, loc) => [
  { name: loc(`contents.${part.tradition}`), total: diceText(part.traditionThrown) },
  ...(part.language ? [{ name: wordsOf(part.language, "item"), total: diceText(part.language.thrown), detail: loc("contents.language") }] : []),
  ...part.spells.map((spell) => ({ name: spellName(spell, loc), total: diceText(spell.picked), detail: spell.leveled ? loc("contents.levelThrown", { level: levelText(spell, loc), thrown: diceText(spell.leveled) }) : levelText(spell, loc) })),
];

/**
 * @param {Contents} contents
 * @param {MapPart} part
 * @param {Loc} loc
 * @returns {Row[]}
 */
const mapRows = (contents, part, loc) => [
  { name: hoardText(contents, loc), total: diceText(part.place?.thrown), detail: wordsOf(part.place, "place") },
  ...part.clues.map((clue, i) => ({
    name: loc("contents.clue", { n: i + 1 }),
    total: [clue.detail, clue.content, clue.obscurity, clue.hidden].filter((drawn) => drawn !== null).map((drawn) => drawn.thrown.total).join(", "),
    detail: clueWords(clue, loc),
  })),
];

/**
 * The card rows of what a rolled item holds, with every throw.
 * @param {Contents} contents
 * @param {Loc} loc
 * @returns {Row[]}
 */
export function contentRows(contents, loc) {
  const rows = contents.parts.flatMap((part) => (part.kind === "map" ? mapRows(contents, part, loc) : scrollRows(part, loc)));
  return contents.counted ? [{ name: loc("contents.number"), total: diceText(contents.counted) }, ...rows] : rows;
}

/**
 * One scroll's or map's contents as the item's text: a secret block, so the
 * players read it once the Judge reveals it.
 * @param {Contents} contents
 * @param {number} at which of the row's items
 * @param {Loc} loc
 * @returns {string}
 */
export function contentHtml(contents, at, loc) {
  const part = contents.parts[at];
  if (!part) return "";
  const line = (/** @type {string} */ text) => `<p>${escape(text)}</p>`;
  const list = (/** @type {string[]} */ items) => (items.length > 0 ? `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>` : "");
  if (part.kind === "map") {
    const lead = [hoardText(contents, loc), wordsOf(part.place, "place")].filter(Boolean).join(". ");
    return secretBlock(newSecretId(), line(lead) + list(part.clues.map((clue) => escape([clueWords(clue, loc), wordsOf(clue.hidden, "text")].filter(Boolean).join(". ")))));
  }
  const written = [loc(`contents.${part.tradition}`), wordsOf(part.language, "item")].filter(Boolean).join(". ");
  const spells = part.spells.map((spell) => `${spell.uuid ? `@UUID[${spell.uuid}]{${escape(spell.name)}}` : escape(spellName(spell, loc))} (${escape(levelText(spell, loc))})`);
  return secretBlock(newSecretId(), line(written) + list(spells));
}
