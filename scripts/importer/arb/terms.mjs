/**
 * The shared vocabulary a class-variant map reads against: the labels a line
 * opens with, the fields a line's reads land in and the kinds each field holds,
 * how a line splits into clauses, the words and marks that stand between reads
 * and carry nothing, and the closed vocabularies a read is matched against.
 * Every entry is a token of the family's own build vocabulary or a generic
 * word, folded as `foldSpan` folds; nothing here is one entry's data, and a
 * post's values (a figure, a power's name, a list) never enter it.
 *
 * A read's kind is closed or open. A closed kind (a vocabulary, a shape) has
 * its extent from the vocabulary alone: `matchKind` answers the longest span
 * the vocabulary matches at a position, and a map states no length for it.
 * An open kind (`name`, `power`, `qualifier`, `text`, `prose`) is the post's
 * own words; its length is the map's to state, or runs to the clause's end.
 * Weapons are the training vocabulary's (`training-terms.mjs`), asked of the
 * span alone.
 *
 * A vocabulary entry is a folded form and the key the family's own vocabulary
 * gives it, blank where no family vocabulary owns one (the trade-offs and the
 * spell kinds are registered table content, so their keys are not held here).
 */
import { ARMOR_LADDER } from "../../equipment/config.mjs";
import { ANY, LOWEST } from "../../classes/attributes.mjs";
import { ALIGNMENTS, ATTRIBUTES, SELECTION_VOCAB } from "../../lib/vocab.mjs";
import { readProblems, trainingWords } from "../training-terms.mjs";
import { foldLabel } from "../printed-name.mjs";
import { foldSpan } from "./tokens.mjs";

/** The fields a record lands in, by the key a read or its line names. */
export const FIELDS = Object.freeze([
  "name", "hd", "keyAttributes", "requirements", "weapons", "armor", "damageBonus", "fightingStyles",
  "classPowers", "additionalClassPowers", "racialPowers",
  "allocation", "tradeoff", "xp", "xpLevel", "powerCount", "powerExtra", "delayedCount", "delayedGain", "delayedLevels", "delayedAfter", "delayedNote", "maxLevel", "proficiencyClass",
  "afterLevel", "foundation", "foundationVerb", "foundationCost", "foundationReduction",
  "note", "newPowerName", "newPowerText",
  "subject", "lead", "progression", "buildNote", "tradeoffPhrase", "profLevels", "proficiencyList", "newPowerLevel",
  "pathName", "pathKey", "pathPowers", "pathStyles", "pathNote", "section",
  "commonPower", "spellLevel", "spells", "codeNote", "codeOfBehavior",
]);

/** The kinds of read that are the post's own words. */
export const OPEN_KINDS = Object.freeze(["name", "power", "qualifier", "text", "prose", "tradition", "subject", "spell"]);

/** Whether a kind is open: its words are the post's and its record says so. */
export const isOpenKind = (kind) => OPEN_KINDS.includes(kind);

/**
 * The kinds each field holds. A read's kind must be one of its field's, so a
 * relabelled read (a power read as `text`, a figure under another field) is a
 * compile failure and not a silent change of meaning.
 */
export const FIELD_KINDS = Object.freeze({
  name: ["name"],
  hd: ["die"],
  keyAttributes: ["attribute", "lowestAttribute", "text"],
  requirements: ["attribute", "allAttributes", "anyAttribute", "minimum", "number", "alignment", "nothing", "text"],
  weapons: ["weapon", "weaponGroup", "weaponCategory", "allWeapons", "text"],
  armor: ["armor"],
  damageBonus: ["damage", "damageQualifier", "choice", "text"],
  fightingStyles: ["style", "styleExcept", "text"],
  classPowers: ["power", "qualifier", "number", "percent", "spellKind", "ceremony", "tradition", "choice", "join", "anyCount", "profList"],
  additionalClassPowers: ["level", "power", "qualifier", "number", "percent", "spellKind", "ceremony", "tradition", "choice", "join", "rank"],
  racialPowers: ["power", "qualifier", "number", "join"],
  allocation: ["allocation", "raceAllocation"],
  tradeoff: ["tradeoff", "tradeVerb", "power", "number"],
  xp: ["number"],
  xpLevel: ["level"],
  powerCount: ["number"],
  powerExtra: ["join", "number", "power"],
  delayedCount: ["number"],
  delayedGain: ["number"],
  delayedLevels: ["levels"],
  delayedAfter: ["level"],
  delayedNote: ["prose"],
  maxLevel: ["level", "number"],
  proficiencyClass: ["text"],
  afterLevel: ["level"],
  foundation: ["text"],
  foundationVerb: ["foundVerb"],
  foundationCost: ["text"],
  foundationReduction: ["percent"],
  note: ["prose"],
  newPowerName: ["power"],
  newPowerText: ["prose"],
  subject: ["subject"],
  lead: ["prose"],
  progression: ["prose"],
  buildNote: ["prose"],
  tradeoffPhrase: ["tradeoff"],
  profLevels: ["level", "pick"],
  proficiencyList: ["power", "qualifier"],
  newPowerLevel: ["level"],
  pathName: ["name"],
  pathKey: ["attribute"],
  pathPowers: ["power", "qualifier"],
  pathStyles: ["style", "styleExcept", "text"],
  pathNote: ["prose"],
  section: ["section"],
  commonPower: ["power"],
  spellLevel: ["level"],
  spells: ["spell", "qualifier"],
  codeNote: ["prose"],
  codeOfBehavior: ["prose"],
});

/** Every kind a read may be of, and `skip`, a read that yields no record. */
export const KINDS = Object.freeze([...new Set([...Object.values(FIELD_KINDS).flat(), "skip"])]);

/** The marks every line treats as standing between reads. */
const BASE_MARKS = [",", "(", ")"];

/**
 * A line type: the labels it opens with (folded; none for the heading and for
 * a line with no printed label), the fields its reads may land in (the first
 * is the default), how its body splits into clauses (`split`: the marks that
 * end one, `deep` to count them inside brackets too, `once` to count only the
 * first), and its own connectors: the words and marks that may stand unread
 * between its reads. A word that carries meaning is never one here: it is a
 * read or inside one. A line whose label carries the class's own name opens
 * with it and ends in a `tails` form instead of being one of `forms`. The
 * `phrases` are structural phrases only this line type has: a read of the
 * kind `skip` may be one of them, and no other line's open read is stopped by
 * them.
 */
const line = (forms, fields, split, words = [], marks = [], tails = [], phrases = []) =>
  Object.freeze({
    forms, tails, fields, split, words: new Set(words), marks: new Set([...BASE_MARKS, ...(split?.marks ?? []), ...marks]),
    phrases: new Set(phrases.map((p) => foldLabel(p))),
  });

/** The line types, by the label a line opens with. */
export const LINES = Object.freeze({
  name: line([], ["name"], null, [], []),
  hd: line(["hd"], ["hd"], null),
  keyAttributes: line(["keyattribute", "keyattributes"], ["keyAttributes"], { marks: [","] }),
  requirements: line(["requirement", "requirements"], ["requirements"], { marks: [","] }, ["must", "be"]),
  weapons: line(["weapons"], ["weapons"], { marks: [","] }, ["and", "all"]),
  armor: line(["armor"], ["armor"], { marks: [","] }),
  damageBonus: line(["damagebonus"], ["damageBonus"], { marks: [","] }, ["and", "only"]),
  fightingStyles: line(["fightingstyles"], ["fightingStyles"], { marks: [","] }),
  classPowers: line(["classpower", "classpowers"], ["classPowers"], { marks: [","] }),
  additionalClassPowers: line(
    ["additionalclasspower", "additionalclasspowers"],
    ["additionalClassPowers", "foundation", "foundationVerb", "foundationCost", "foundationReduction", "afterLevel"],
    { marks: [";"] },
    ["at", "gain", "a"],
  ),
  racialPowers: line(["racialpowers"], ["racialPowers"], { marks: [","] }),
  build: line(
    [],
    ["allocation", "tradeoff", "xp", "xpLevel", "powerCount", "powerExtra", "delayedCount", "delayedGain", "delayedLevels", "delayedAfter", "delayedNote", "maxLevel", "proficiencyClass"],
    { marks: [",", ";"], deep: true },
    ["for"],
    ["/", "=", ">", ":"],
  ),
  note: line(["note"], ["note"], null),
  newPowers: line(["newpowers"], [], null),
  newPower: line([], ["newPowerName", "newPowerText"], { marks: [":"], once: true }),
  newPowerInline: line(["newpower"], ["newPowerName", "newPowerText"], null),
  // The lines a post prints as sentences and headed paragraphs. The class's own name stands in the sentences
  // as a `subject` read, so no line holds a class's word.
  title: line([], ["name"], null, ["the"]),
  maxLevel: line(["maxlevel"], ["maxLevel"], null),
  xp: line(["xpto2ndlevel"], ["xp"], null),
  blurb: line([], ["note"], null),
  heading: line([], ["section"], null),
  combat: line(["combatproficiencies"], ["subject", "weapons", "armor", "fightingStyles"], { marks: ["."] }, ["and", "with", "the", "style", "styles", "i", "e"], [], [],
    ["have weapon proficiency with", "have armor proficiency with", "have fighting style proficiency with", "have", "all"]),
  progression: line(["combatprogression"], ["progression", "damageBonus"], { marks: ["."] }, ["and"]),
  startPowers: line([], ["lead", "classPowers", "progression"], { marks: [":", ",", "."] }, ["and"]),
  advance: line([], ["lead", "subject", "additionalClassPowers", "foundation", "foundationVerb"], { marks: [":", ";"] }, ["at", "level", "they", "and", "the"], ["."], [],
    ["gain", "gain access to", "can undertake", "unlock", "ability to"]),
  racialLead: line([], ["lead", "racialPowers"], { marks: [":", ",", "."] }, ["and"]),
  profProgression: line(["proficiencyprogression", "proficiencies"], ["subject", "lead", "profLevels"], { marks: ["."] }, ["at", "level", "they", "select", "start", "with", "gain", "and"], [], [],
    ["from their class proficiency list", "from the general proficiency list"]),
  proficiencyList: line([], ["proficiencyList"], { marks: [","] }, ["and"], [], ["proficiencylist"]),
  powerBlock: line([], ["newPowerName", "newPowerLevel", "newPowerText"], { marks: [":"], once: true }, ["level"], [], [], ["new custom power"]),
  powerMore: line([], ["newPowerText"], null),
  secrets: line([], ["allocation", "tradeoffPhrase", "buildNote"], { marks: [".", ","] }, ["and"], ["/"]),
  pathName: line([], ["pathName"], null, [], [], [], ["path of the"]),
  pathKey: line(["keyattribute"], ["pathKey"], { marks: [","] }),
  pathPowers: line(["classpowers"], ["pathPowers"], { marks: [","] }, ["and"]),
  pathStyles: line(["fightingstyles"], ["subject", "pathStyles"], { marks: ["."] }, ["and", "the", "with", "style", "styles", "fighting", "are", "proficient"]),
  pathNote: line([], ["pathNote"], null),
  // The divine-caster variants: the text a section opens with, what its Class Powers line replaces, its spell list by level and its code of behavior.
  intro: line([], ["lead"], null),
  commonPowers: line([], ["lead", "commonPower"], null),
  clergyStyles: line(["fightingstyles"], ["fightingStyles"], { marks: [","] }, ["style", "styles"]),
  clergyWeapons: line(["weaponproficiencies", "weaponsproficiencies"], ["weapons"], { marks: [","] }, ["all", "and"]),
  spellListHead: line(["spelllist"], [], null),
  spellRow: line([], ["spellLevel", "spells"], { marks: [":", ","] }),
  codeHead: line(["codeofbehavior"], ["codeNote"], null),
  codeItem: line([], ["codeOfBehavior"], null),
});

/** The labels a line opens with, by line type. */
export const LABELS = Object.freeze(Object.fromEntries(Object.entries(LINES).map(([k, v]) => [k, v.forms])));

/**
 * The structural phrase a figure or a level stands beside: the skip that must
 * follow (`after`) or precede (`before`) a read landing in the field. It binds
 * a figure to what it counts, so two figures swapped between fields fail.
 */
export const FIELD_ADJACENT = Object.freeze({
  xp: { after: "XP to" },
  xpLevel: { before: "XP to" },
  powerCount: { after: ["class powers", "class power"] },
  delayedCount: { after: ["powers delayed", "power delayed"] },
  delayedGain: { after: "power at each level after" },
  delayedAfter: { before: "power at each level after" },
  maxLevel: { before: "max level" },
  proficiencyClass: { before: "gain proficiencies as" },
  afterLevel: { before: "each level after" },
});

/** The fixed phrases of a build line and an award line, folded to their labels: the template's own words, the same in every row. */
export const STRUCTURE = new Map(
  [
    "class powers", "class power", "plus free general", "free general", "an additional rank of", "an additional daily use of", "in the", "tradition", "powers delayed", "power delayed", "max level", "gain proficiencies as", "XP to", "to gain",
    "the right to", "an additional", "cost reduction", "spell progression", "each level after", "power at each level after",
  ].map((p) => [foldLabel(p), p]),
);

/**
 * Take the keys a family vocabulary holds from a table of folded form -> key:
 * a key the vocabulary does not hold is blank.
 */
const keyed = (owner, forms) => Object.freeze(Object.fromEntries(Object.entries(forms).map(([form, key]) => [form, key in owner ? key : ""])));

/** The rung of the armour ladder a folded armour form is, by the ladder's own names. */
const RUNGS = Object.fromEntries(ARMOR_LADDER.map((r) => [r.toLowerCase(), r]));

/**
 * The closed vocabularies a read is matched against: folded form -> the key the
 * family's own vocabulary gives it, blank where none owns one. Attributes,
 * alignments, armour rungs and fighting styles take theirs from the family;
 * the rest are registered table content or the map's own words.
 */
export const VOCAB = Object.freeze({
  attribute: keyed(ATTRIBUTES, { str: "str", dex: "dex", con: "con", int: "int", wis: "wis", cha: "cha" }),
  allAttributes: Object.freeze({ allstats: "", allattributes: "", allabilityscores: "" }),
  lowestAttribute: Object.freeze({ lowestabilityscore: LOWEST }),
  anyAttribute: Object.freeze({ anyabilityscore: ANY }),
  alignment: keyed(ALIGNMENTS, { lawful: "lawful", neutral: "neutral", chaotic: "chaotic" }),
  nothing: Object.freeze({ none: "" }),
  section: Object.freeze({ startingclasspowers: "start", additionalclasspowers: "additional", classproficiencies: "proficiencies", secrets: "build", racialtraits: "racial" }),
  pick: Object.freeze({
    oneclassproficiency: "class",
    anadditionalclassproficiency: "class",
    anewclassproficiency: "class",
    onegeneralproficiency: "general",
    anadditionalgeneralproficiency: "general",
    anewgeneralproficiency: "general",
  }),
  rank: Object.freeze({ asecondrankof: "", athirdrankof: "", afourthrankof: "" }),
  armor: Object.freeze({
    noarmorproficiency: RUNGS.unarmored ?? "",
    allarmor: "",
    heavyarmor: RUNGS.heavy ?? "",
    mediumarmor: RUNGS.medium ?? "",
    lightarmor: RUNGS.light ?? "",
    verylightarmor: RUNGS.verylight ?? "",
    all: "",
    none: RUNGS.unarmored ?? "",
    heavy: RUNGS.heavy ?? "",
    medium: RUNGS.medium ?? "",
    light: RUNGS.light ?? "",
    verylight: RUNGS.verylight ?? "",
  }),
  damage: Object.freeze({ none: "", melee: "", missile: "" }),
  damageQualifier: Object.freeze({ onehanded: "", thrown: "" }),
  ceremony: Object.freeze({ ceremonyprogression: "" }),
  style: keyed(SELECTION_VOCAB.fightingStyle, {
    none: "", twohanded: "twohanded", shield: "weaponshield", shields: "weaponshield", dualwield: "dual", dualwielding: "dual",
    twohandedweapon: "twohanded", dualweapon: "dual", weaponandshield: "weaponshield", nooptionalstyles: "", allthreeoptionalstyles: "",
  }),
  styleExcept: Object.freeze(Object.fromEntries(
    ["butnot", "butnotwith", "butnotthe", "butnotwiththe"].flatMap((lead) => ["twohandedweapon", "dualweapon", "weaponandshield", "dualwield", "dualwielding", "shield"].map((form) => [lead + form, ""])),
  )),
  // A weapon category the family's own vocabulary names (its aliases), by the key it gives it.
  weaponCategory: Object.freeze(Object.fromEntries(
    Object.entries(SELECTION_VOCAB.weaponProficiency)
      .filter(([key, def]) => key !== "all" && def && typeof def === "object")
      .flatMap(([key, def]) => (/** @type {{aliases?: string[]}} */ (def).aliases ?? []).map((/** @type {string} */ form) => /** @type {[string, string]} */ ([foldLabel(form), key])))
      .concat([["bludgeons", "flailhammermace"], ["allbludgeons", "flailhammermace"]]),
  )),
  spellKind: Object.freeze({ arcane: "", divine: "", eldritch: "" }),
  choice: Object.freeze({ or: "", either: "" }),
  join: Object.freeze({ and: "" }),
  tradeVerb: Object.freeze({ trade: "", lose: "" }),
  tradeoff: Object.freeze({
    "tradeweaponstobroad": "",
    "tradeweaponstonarrow": "",
    "loseheavyandmediumarmor": "",
    "loseheavyarmor": "",
    "loserangeddamagebonus": "",
    "losetwohandedweaponuse": "",
    "losedualwielding": "",
    "tradeweaponsfrombroadtonarrow": "",
    "loseallarmor": "",
    "loseshields": "",
    "loseonefightingstyle": "",
    "loseonedamagebonus": "",
    "1drawback": "",
    "tradesweaponsdowntobroad": "",
    "weaponsaretradedfromnarrowtorestricted": "",
    "armoristradedfrombroadtorestricted": "",
    "armordowntonarrow": "",
    "armordowntobroad": "",
    "bothfightingstyleproficienciesaretradedaway": "",
    "tradesawaythedualweaponfightingstyle": "",
    "losesmissiledamagebonus": "",
    "losesonedamagebonus": "",
    "rangeddamagebonus": "",
    "dualwielding": "",
    "dropsshielduse": "",
  }),
  foundVerb: Object.freeze({ founda: "", foundan: "", constructa: "", constructan: "", canfounda: "", canfoundan: "" }),
  anyCount: Object.freeze({ anyone: "", anytwo: "", anythree: "", anyfour: "" }),
  profList: Object.freeze({ generalproficiency: "", generalproficiencies: "" }),
});

/** The longest span, in tokens, a closed vocabulary phrase is matched over. */
const MAX_SPAN = 12;

/** Whether a token is a word or a figure, not a mark. */
const isWord = (t) => t.text[0].toLowerCase() !== t.text[0].toUpperCase() || (t.text[0] >= "0" && t.text[0] <= "9");

/** Whether a string is only digits. */
const digits = (s) => s.length > 0 && [...s].every((c) => c >= "0" && c <= "9");

/** The letters an allocation token opens with, before its figure. */
const ALLOCATION_LETTERS = new Set(["hd", "f", "t", "a", "e", "d", "n", "z", "elf", "hlf", "gnm", "thr"]);

/** Whether the weapon vocabulary holds a span's words as an item or a group. */
function weaponHolds(text, as) {
  const n = trainingWords(text).length;
  if (!n) return false;
  return !readProblems([{ group: "weapons", at: 0, n, as }], [], text).length;
}

/** Whether one token is a level (`3rd`: digits and an ordinal suffix). */
function isLevel(t) {
  const cut = [...t.text].findIndex((c) => c < "0" || c > "9");
  return cut > 0 && ["st", "nd", "rd", "th"].includes(t.text.slice(cut));
}

/**
 * How many tokens a closed kind takes at a position: the longest span from
 * `at`, inside `end`, that its vocabulary or shape matches; 0 where none does.
 * Open kinds have no extent of their own and answer 0.
 *
 * @param {string} kind one of `KINDS`
 * @param {string} text the block's text
 * @param {{text: string, start: number, end: number}[]} tokens the block's tokens
 * @param {number} at first token of the span
 * @param {number} end first token past the room the span may take
 * @param {string} [label] the line type, whose own structural phrases a `skip` may also be
 * @returns {number}
 */
export function matchKind(kind, text, tokens, at, end, label = "") {
  const room = Math.min(end, tokens.length) - at;
  if (room < 1 || isOpenKind(kind)) return 0;
  const first = tokens[at].text;
  if (kind === "die") return first.length > 1 && first.startsWith("d") && digits(first.slice(1)) ? 1 : 0;
  if (kind === "number") return digits(first) ? 1 : 0;
  if (kind === "allWeapons") return room === 1 && foldSpan(tokens, at, 1) === "all" ? 1 : 0;
  if (kind === "level") return isLevel(tokens[at]) ? 1 : 0;
  if (kind === "levels") {
    if (!isLevel(tokens[at])) return 0;
    let n = 1;
    while (n + 1 < room && tokens[at + n].text === "/" && isLevel(tokens[at + n + 1])) n += 2;
    return n;
  }
  if (kind === "percent" || kind === "minimum") return room > 1 && digits(first) && tokens[at + 1].text === (kind === "percent" ? "%" : "+") ? 2 : 0;
  if (kind === "allocation" || kind === "raceAllocation") {
    const cut = [...first].findIndex((c) => c >= "0" && c <= "9");
    if (cut < 1) return 0;
    const rest = first.slice(cut);
    const figure = rest.length > 1 && (rest.endsWith("a") || rest.endsWith("b")) ? rest.slice(0, -1) : rest;
    return ALLOCATION_LETTERS.has(first.slice(0, cut).toLowerCase()) && digits(figure) ? 1 : 0;
  }
  for (let n = Math.min(MAX_SPAN, room); n >= 1; n--) {
    if (!isWord(tokens[at]) || !isWord(tokens[at + n - 1])) continue;
    const folded = foldSpan(tokens, at, n);
    if (kind === "skip") {
      if (STRUCTURE.has(folded) || LINES[label]?.phrases.has(folded)) return n;
    } else if (kind === "weapon" || kind === "weaponGroup") {
      if (weaponHolds(text.slice(tokens[at].start, tokens[at + n - 1].end), kind === "weapon" ? "item" : "group")) return n;
    } else if (VOCAB[kind] && Object.hasOwn(VOCAB[kind], folded)) {
      return n;
    }
  }
  return 0;
}

/**
 * Whether a token stands unread between reads of a line type: one of its marks
 * or one of its connector words.
 *
 * @param {string} label a key of `LINES`
 * @param {{text: string}[]} tokens
 * @param {number} i
 * @returns {boolean}
 */
export const isConnector = (label, tokens, i) => LINES[label].marks.has(tokens[i].text) || LINES[label].words.has(foldSpan(tokens, i, 1));
