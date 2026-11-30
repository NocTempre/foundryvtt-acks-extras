/**
 * The shared vocabulary a class-variant map reads against: the labels a line
 * opens with, the kinds a read is of, the fields a read lands in, the
 * connectors that stand between reads and the structural phrases a skip may
 * cover. Every entry is a token of the family's own build vocabulary or a
 * generic word, folded as `foldSpan` folds; nothing here is one entry's data,
 * and a post's values (a figure, a power's name, a list) never enter it.
 *
 * A read's kind is a vocabulary (`attribute`, `armor`, `style`...), a shape
 * (`die`, `level`, `percent`...) or open (`name`, `power`, `text`, `prose`: the
 * words are the post's and stay out of the map). `kindProblem` says whether a
 * span of tokens is what its kind says. Weapons are the training vocabulary's
 * (`training-terms.mjs`), asked of the span alone.
 */
import { readProblems, trainingWords } from "../training-terms.mjs";
import { foldLabel } from "../printed-name.mjs";
import { foldSpan } from "./tokens.mjs";

/** The fields a record lands in, by the key a read or its line names. */
export const FIELDS = Object.freeze([
  "name", "hd", "keyAttributes", "requirements", "weapons", "armor", "damageBonus", "fightingStyles",
  "classPowers", "additionalClassPowers", "racialPowers",
  "allocation", "tradeoff", "xp", "xpLevel", "powerCount", "delayedCount", "delayedLevels", "delayedGain", "maxLevel", "proficiencyClass",
  "afterLevel", "foundation", "foundationCost",
  "note", "newPowerName", "newPowerText",
]);

/**
 * The labels a line opens with, and the folded forms each is printed in; the
 * line types without a printed label (`build`, `newPower`) have none and the
 * heading is `name`. `newPowers` is a label that stands alone on its line.
 */
export const LABELS = Object.freeze({
  name: [],
  hd: ["hd"],
  keyAttributes: ["keyattribute", "keyattributes"],
  requirements: ["requirement", "requirements"],
  weapons: ["weapons"],
  armor: ["armor"],
  damageBonus: ["damagebonus"],
  fightingStyles: ["fightingstyles"],
  classPowers: ["classpower", "classpowers"],
  additionalClassPowers: ["additionalclasspower", "additionalclasspowers"],
  racialPowers: ["racialpowers"],
  build: [],
  note: ["note"],
  newPowers: ["newpowers"],
  newPower: [],
});

/** The kinds of read, and which of them a line of each label may hold. */
export const LINE_KINDS = Object.freeze({
  name: ["name"],
  hd: ["die"],
  keyAttributes: ["attribute", "text"],
  requirements: ["attribute", "minimum", "number", "alignment", "text"],
  weapons: ["weapon", "weaponGroup", "text"],
  armor: ["armor"],
  damageBonus: ["damage"],
  fightingStyles: ["style"],
  classPowers: ["power", "text", "number", "percent", "spellKind", "choice"],
  additionalClassPowers: ["level", "power", "text", "number", "percent", "choice"],
  racialPowers: ["power", "text", "number"],
  build: ["allocation", "tradeVerb", "tradeObject", "breadth", "power", "number", "level", "text"],
  note: ["prose"],
  newPowers: [],
  newPower: ["power", "prose"],
});

/** Every kind a read may be of. */
export const KINDS = Object.freeze([...new Set(Object.values(LINE_KINDS).flat())]);

/** The kinds whose words are the post's own: any non-empty span. */
const OPEN = new Set(["name", "power", "text", "prose"]);

/** The vocabulary kinds: the folded forms each accepts. */
const VOCAB = Object.freeze({
  attribute: ["str", "dex", "con", "int", "wis", "cha"],
  alignment: ["lawful", "neutral", "chaotic"],
  armor: ["all", "none", "heavy", "medium", "light", "verylight"],
  damage: ["none", "melee", "missile", "onehandedmelee", "thrownmissile"],
  style: ["none", "twohanded", "shield", "shields", "dualwield", "dualwielding"],
  spellKind: ["arcane", "divine", "eldritch"],
  breadth: ["broad", "narrow"],
  choice: ["or", "either"],
  tradeVerb: ["trade", "lose"],
  tradeObject: ["weapons", "heavyandmediumarmor", "heavyarmor", "rangeddamagebonus", "twohandedweaponuse", "dualwielding"],
});

/** The letters an allocation token opens with, before its figure. */
const ALLOCATION_LETTERS = new Set(["hd", "f", "t", "a", "e", "d", "n", "z", "elf", "hlf", "gnm", "thr"]);

/** Words that stand between reads and carry nothing, folded. */
export const CONNECTOR_WORDS = new Set(["and", "to", "from", "for", "by", "as", "at", "of", "in", "the", "a", "an", "all", "any", "be", "must", "gain", "only"]);

/** Punctuation that stands between reads and carries nothing. */
export const CONNECTOR_MARKS = new Set([",", ";", ":", "(", ")", "/", "=", ">", "%", "+", "-", ".", "’", "'"]);

/**
 * The fixed phrases of a build line and an award line, folded, which a skip may
 * cover: the template's own words, the same in every row.
 */
export const STRUCTURE = new Set([
  "class powers", "plus free general", "powers delayed", "power delayed", "max level", "gain proficiencies as", "XP",
  "the right to found a", "the right to found an", "the right to construct a", "an additional", "cost reduction",
  "spell progression", "each level after", "power at each level after",
].map(foldLabel));

/** Whether a token is a word or a figure, not a mark. */
const isWord = (t) => t.text[0].toLowerCase() !== t.text[0].toUpperCase() || (t.text[0] >= "0" && t.text[0] <= "9");

/** Whether a string is only digits. */
const digits = (s) => s.length > 0 && [...s].every((c) => c >= "0" && c <= "9");

/** The weapon vocabulary's verdict on one span, as `readProblems` gives it. */
function weaponProblem(text, as) {
  const n = trainingWords(text).length;
  if (!n) return "has no words";
  const found = readProblems([{ group: "weapons", at: 0, n, as }], [], text);
  return found.length ? found[0] : null;
}

/**
 * What is wrong with a span of tokens for the kind it is read as: null where
 * it is a sound read.
 *
 * @param {string} kind one of `KINDS`
 * @param {string} text the block's text
 * @param {{text: string}[]} tokens the block's tokens
 * @param {number} at
 * @param {number} n
 * @returns {string|null}
 */
export function kindProblem(kind, text, tokens, at, n) {
  const span = tokens.slice(at, at + n);
  if (!span.length) return "is empty";
  if (OPEN.has(kind)) return null;
  if (kind === "weapon" || kind === "weaponGroup") {
    if (!isWord(span[0]) || !isWord(span[span.length - 1])) return "is no weapon of the vocabulary";
    return weaponProblem(text.slice(span[0].start, span[span.length - 1].end), kind === "weapon" ? "item" : "group");
  }
  if (VOCAB[kind]) {
    if (!isWord(span[0]) || !isWord(span[span.length - 1])) return `is no ${kind} of the vocabulary`;
    return VOCAB[kind].includes(foldSpan(tokens, at, n)) ? null : `is no ${kind} of the vocabulary`;
  }
  const first = span[0].text;
  if (kind === "die") return n === 1 && first.length > 1 && first[0] === "d" && digits(first.slice(1)) ? null : "is no die";
  if (kind === "number") return n === 1 && digits(first) ? null : "is no number";
  if (kind === "level") {
    const cut = [...first].findIndex((c) => c < "0" || c > "9");
    return n === 1 && cut > 0 && ["st", "nd", "rd", "th"].includes(first.slice(cut)) ? null : "is no level";
  }
  if (kind === "percent" || kind === "minimum") {
    return n === 2 && digits(first) && span[1].text === (kind === "percent" ? "%" : "+") ? null : `is no ${kind}`;
  }
  if (kind === "allocation") {
    const cut = [...first].findIndex((c) => c >= "0" && c <= "9");
    if (n !== 1 || cut < 1) return "is no allocation";
    const rest = first.slice(cut);
    const figure = rest.length > 1 && (rest.endsWith("a") || rest.endsWith("b")) ? rest.slice(0, -1) : rest;
    return ALLOCATION_LETTERS.has(first.slice(0, cut).toLowerCase()) && digits(figure) ? null : "is no allocation";
  }
  return `is of the unknown kind ${JSON.stringify(kind)}`;
}
