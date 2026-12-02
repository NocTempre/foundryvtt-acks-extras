/**
 * A class's combat training stated by position: the register row points at the
 * words of its training sentence that name gear, armour or a style, and this
 * file's vocabulary says what each generic word grants. The row ships no word
 * and no grant, only where in the box's text each word stands.
 *
 * A text is split into words (`trainingWords`: private-use glyphs dropped,
 * accents and case folded, a word is a run of letters and digits, so a hyphen
 * and a space both break one). A read is `{group, at, n, as?}`: the `n` words
 * from ordinal `at`, joined without a seam and looked up in the vocabulary, so
 * a name the text layer welds ("longbow", 1 word) and the same name printed
 * spaced ("long bow", 2 words) are one entry. A vocabulary word nobody grants
 * from (a refused style, an armour noun standing beside a rung) is a `skip`
 * `{at, n}`. `as` says whether a plural gear word stands as the weapon it
 * names (`item`) or as the group it is the plural of (`group`). A weapons read
 * with `except: true` names what the sentence takes out of what it grants: the
 * import keeps the units the other weapon reads cover less those it names
 * (`subtractWeapons`), and writes them as an exact list. An armour read with
 * `none: true` names armour the sentence refuses and grants the lowest rung.
 *
 * The compiler (`readProblems`) fails a row whose position is outside the
 * text, whose words are not in the vocabulary for the group, or whose box
 * holds a vocabulary word no read or skip covers, and it ships the text's
 * `trainingFingerprint`. The import (`readTrainingReads`) reads the same words
 * at the same positions or leaves the group blank; a text whose fingerprint
 * differs reads nothing. Foundry-free: the compiler runs it under Node.
 */
import { ARMOR_LADDER } from "../equipment/config.mjs";
import { librarySource } from "../equipment/weapon-source.mjs";
import { classifyGrantToken, normalizeGrantToken } from "../equipment/proficiency.mjs";
import { canonicalGrant, coveredUnits, grantTokens, weaponUnits } from "../equipment/training-view.mjs";
import { hasWeaponRows, keyForName } from "../lib/weapons.mjs";
import { TRAINING_GROUPS } from "../classes/training-logic.mjs";
import { SELECTION_VOCAB } from "../lib/vocab.mjs";
import { foldLabel, hash36 } from "./printed-name.mjs";

/** Private-use glyphs (icons) the executor strips from a read value before it is used. */
const PUA_RE = /[\ue000-\uf8ff]/g;

/**
 * A text's words as the executor's value yields them: private-use glyphs
 * dropped, accents and case folded, each run of letters and digits one word.
 * Welded words stay one word; a read counts them as the text layer gives them.
 * @param {string} text
 * @returns {string[]}
 */
export function trainingWords(text) {
  return (
    String(text ?? "")
      .replace(PUA_RE, "")
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  );
}

/**
 * The key a box's text is checked by at import: a hash of its folded words, so
 * the row holds nothing a reader could take for the text, and another
 * printing's wording or word split changes it.
 * @param {string} text
 * @returns {string}
 */
export function trainingFingerprint(text) {
  return hash36(trainingWords(text).join(" "));
}

/** A grant token kept only where the consumer's own vocabulary holds it, else blank. */
const category = (token) => (token.toLowerCase() in SELECTION_VOCAB.weaponProficiency ? token : "");
const rung = (name) => (ARMOR_LADDER.includes(name) ? name : "");
const style = (key) => (key in SELECTION_VOCAB.fightingStyle ? key : "");

/**
 * Weapon nouns, each once: the weapon's name as the grant grammar spells it
 * (`classifyGrantToken` resolves it against the weapon table) and, where the
 * noun's plural is also a printed group, that group's category token. The
 * singular names the weapon; the plural names the weapon or the group.
 */
const WEAPON_NOUNS = [
  ["arbalest"],
  ["battle axe"],
  ["bola"],
  ["cestus"],
  ["club"],
  ["composite bow"],
  ["crossbow"],
  ["dagger", "swordDagger"],
  ["dart"],
  ["flail", "flailHammerMace"],
  ["great axe"],
  ["hand axe"],
  ["javelin"],
  ["knife"],
  ["lance"],
  ["long bow"],
  ["mace", "flailHammerMace"],
  ["morning star"],
  ["net"],
  ["polearm", "spearPolearm"],
  ["sap"],
  ["short bow"],
  ["short sword"],
  ["sling"],
  ["spear", "spearPolearm"],
  ["staff"],
  ["staff sling"],
  ["sword", "swordDagger"],
  ["two handed sword"],
  ["war hammer"],
  ["whip"],
];

/** Plural-only group words: the group's category token. */
const GROUP_NOUNS = [
  ["missile weapon", "missile:all"],
  ["axe", "axe"],
  ["bludgeon", "flailHammerMace"],
];

/** Plurals that are not the singular and an "s": a noun's own spelling per plural. */
const PLURALS = { knife: "knives", cestus: "cestus" };

/**
 * Phrases that grant every weapon. The second closes an "all …" list, and grants
 * a style as well, so one span may be read once for each group.
 */
const ALL_WEAPONS = ["all weapons", "weapons and shields"];

/**
 * Phrases for a set of melee sizes: one-handed is the sizes a single hand
 * wields, the single and dual styles' own (JJ p. 291; RR p. 108).
 */
const SIZE_PHRASES = [["one handed", ["melee:tiny", "melee:small", "melee:medium"]]];

/** Size words, each a melee-size weapon group. */
const SIZE_WORDS = ["tiny", "small", "medium", "large"];

/** Armour rung words and the rung each is; "leather" is the light rung. */
const RUNG_WORDS = [
  ["very light", "veryLight"],
  ["light", "light"],
  ["leather", "light"],
  ["medium", "medium"],
  ["heavy", "heavy"],
  ["all armor", "heavy"],
  ["all armour", "heavy"],
  ["all armors", "heavy"],
  ["all armours", "heavy"],
  ["any armor", "heavy"],
  ["any armour", "heavy"],
  ["any type of armor", "heavy"],
  ["any type of armour", "heavy"],
];

/** Armour kinds and the rung each is. */
const ARMOUR_WORDS = [
  ["chain mail", "medium"],
  ["medium", "medium"],
  ["hide", "veryLight"],
];

/**
 * The armour noun itself. A read of it is the sentence's refusal of armour and
 * grants the ladder's lowest rung; the same noun standing beside a rung's
 * name is a skip.
 */
const ARMOUR_NOUNS = ["armor", "armour"];

/** Fighting-style words and the style key each grants. */
const STYLE_WORDS = [
  ["two handed", "twohanded"],
  ["each hand", "dual"],
  ["dual wield", "dual"],
  ["dual wielding", "dual"],
  ["dual weapon", "dual"],
  ["fight with two weapons", "dual"],
  ["weapon and shield", "weaponshield"],
  ["weapons and shields", "weaponshield"],
  ["all fighting styles", "dual,twohanded,weaponshield"],
];

/**
 * Most words one vocabulary entry can be printed in: the longest phrase is
 * three words, and one more admits a seam that splits a word inside it.
 */
const MAX_WORDS = 4;

/**
 * Seam-less folded words -> what the word grants, by group:
 * `{weapons?: {item?, group?}, armour?, styles?}`. Weapon spellings the
 * weapon seam resolves (`librarySource.aliases`) answer as the weapon they
 * resolve to.
 */
const VOCABULARY = (() => {
  const map = new Map();
  /** One entry per word, its groups merged: a word can grant in more than one group. */
  const put = (letters, patch) => {
    const held = map.get(letters) ?? {};
    for (const [group, value] of Object.entries(patch)) held[group] = group === "weapons" ? { ...held[group], ...value } : value;
    map.set(letters, held);
  };
  const weapon = (letters, name, group, plural = `${letters}s`) => {
    if (!map.has(letters)) put(letters, { weapons: { item: name } });
    if (!map.has(plural)) put(plural, { weapons: { item: name, ...(group ? { group } : {}) } });
  };
  const byKey = new Map();
  for (const [name, group] of WEAPON_NOUNS) {
    const g = group ? category(group) : "";
    byKey.set(foldLabel(name), [name, g]);
    weapon(foldLabel(name), name, g, PLURALS[name] ? foldLabel(PLURALS[name]) : undefined);
  }
  for (const [spelling, target] of Object.entries(librarySource.aliases ?? {})) {
    const noun = byKey.get(target);
    if (noun) weapon(spelling, noun[0], noun[1]);
  }
  for (const [name, group] of GROUP_NOUNS) if (category(group)) put(`${foldLabel(name)}s`, { weapons: { group } });
  for (const name of ALL_WEAPONS) if (category("all")) put(foldLabel(name), { weapons: { group: "all" } });
  for (const size of SIZE_WORDS) if (category(`melee:${size}`)) put(size, { weapons: { group: `melee:${size}` } });
  for (const [name, tokens] of SIZE_PHRASES) if (tokens.every(category)) put(foldLabel(name), { weapons: { group: tokens.join(",") } });
  for (const [name, grant] of [...ARMOUR_WORDS, ...RUNG_WORDS]) if (rung(grant)) put(foldLabel(name), { armour: grant });
  for (const noun of ARMOUR_NOUNS) put(foldLabel(noun), { armour: rung(ARMOR_LADDER[0]) });
  for (const [name, key] of STYLE_WORDS) if (key.split(",").every(style)) put(foldLabel(name), { styles: key });
  return map;
})();

/** The vocabulary entry the words `n` long from `at` make, or undefined. */
const entryAt = (words, at, n) => VOCABULARY.get(words.slice(at, at + n).join(""));

/** Every vocabulary word the text holds, longest phrase first at each position, left to right: `{at, n}`. */
function vocabularyIn(words) {
  const found = [];
  for (let at = 0; at < words.length; ) {
    let n = Math.min(MAX_WORDS, words.length - at);
    while (n > 0 && !entryAt(words, at, n)) n--;
    if (n > 0) {
      found.push({ at, n });
      at += n;
    } else at++;
  }
  return found;
}

/**
 * What one read grants, or what is wrong with it.
 * @param {object} entry the vocabulary entry the read's words make, or undefined
 * @param {{group: string, as?: string}} read
 * @returns {{grant?: string, problem?: string}}
 */
function grantOf(entry, read) {
  const { group } = read;
  if (!TRAINING_GROUPS.includes(group)) return { problem: `names the group ${JSON.stringify(group)}` };
  const own = entry?.[group];
  if (!own) return { problem: `has words that are no ${group} word of the vocabulary` };
  if (read.none != null && (read.none !== true || group !== "armour")) return { problem: `gives "none" other than true for an armour word` };
  // An armour phrase the sentence refuses grants the ladder's lowest rung, whatever rung the phrase names.
  if (read.none === true) return { grant: rung(ARMOR_LADDER[0]) };
  if (group !== "weapons") return read.as == null ? { grant: own } : { problem: `gives "as" for a ${group} word` };
  const asked = read.as;
  if (asked != null && asked !== "item" && asked !== "group") return { problem: `gives "as" ${JSON.stringify(asked)}` };
  const choices = ["item", "group"].filter((k) => own[k]);
  if (asked == null && choices.length > 1) return { problem: `is a word that is both item and group and gives no "as"` };
  const kind = asked ?? choices[0];
  return own[kind] ? { grant: own[kind] } : { problem: `has words that are no ${kind} of the vocabulary` };
}

/** A position's `{at, n}` where it is a whole count inside the text, else null. */
function spanOf(p, words) {
  const at = p?.at;
  const n = p?.n ?? 1;
  return Number.isInteger(at) && Number.isInteger(n) && at >= 0 && n >= 1 && at + n <= words.length ? { at, n } : null;
}

/**
 * What is wrong with a register row's `reads` and `skips` against its box's
 * read text, as messages naming positions: a position outside the text, reads
 * out of the text's order, words that are not in the vocabulary for the
 * group, a skip on a non-vocabulary word, and a vocabulary word in the text
 * that no read or skip covers. An empty list is a sound row.
 * @param {Array<{group: string, at: number, n?: number, as?: string}>} reads
 * @param {Array<{at: number, n?: number}>} skips
 * @param {string} text the text the executor reads from the row's boxes
 * @returns {string[]}
 */
export function readProblems(reads, skips, text) {
  if (!Array.isArray(reads) || !reads.length) return ["reads is an empty list"];
  const words = trainingWords(text);
  const out = [];
  const covered = new Set();
  let end = 0;
  const groupsAt = new Set();
  reads.forEach((read, i) => {
    const span = spanOf(read, words);
    if (!span) return out.push(`read ${i} is outside the text`);
    const key = `${span.at}:${span.n}`;
    const again = covered.has(key) && !groupsAt.has(`${key}:${read.group}`);
    if (span.at < end && !again) out.push(`read ${i} is not after the read before it`);
    end = span.at + span.n;
    const { problem } = grantOf(entryAt(words, span.at, span.n), read);
    if (problem) out.push(`read ${i} at word ${span.at} ${problem}`);
    if (read.except != null && (read.except !== true || read.group !== "weapons")) out.push(`read ${i} at word ${span.at} gives "except" other than true for a weapons word`);
    covered.add(key);
    groupsAt.add(`${key}:${read.group}`);
  });
  (skips ?? []).forEach((skip, i) => {
    const span = spanOf(skip, words);
    if (!span) return out.push(`skip ${i} is outside the text`);
    if (!entryAt(words, span.at, span.n)) out.push(`skip ${i} at word ${span.at} is no vocabulary word`);
    if (covered.has(`${span.at}:${span.n}`)) out.push(`skip ${i} at word ${span.at} is also a read`);
    covered.add(`${span.at}:${span.n}`);
  });
  // A standing word is covered when each of its words lies in some read or skip:
  // a name and the next name of a list can join into a longer vocabulary word
  // (the text has no punctuation), and two reads then cover them apart.
  const held = new Set();
  for (const key of covered) {
    const [at, n] = key.split(":").map(Number);
    for (let i = at; i < at + n; i++) held.add(i);
  }
  for (const { at, n } of vocabularyIn(words)) {
    if (!Array.from({ length: n }, (_, i) => held.has(at + i)).every(Boolean)) out.push(`the vocabulary word at word ${at} (${n} word${n > 1 ? "s" : ""}) is covered by no read and no skip`);
  }
  return out;
}

/**
 * A list of weapon grant tokens as the world's weapon table can hold it: a token
 * the grant grammar calls unknown is dropped and named, and two tokens that
 * name the same weapon (or the same category) stand once. A world whose weapon
 * table holds no rows cannot say what is unknown, so nothing is dropped there.
 * @param {string[]} tokens
 * @returns {{weapons: string[], dropped: string[]}}
 */
export function knownWeaponGrants(tokens) {
  const rows = hasWeaponRows();
  const weapons = [];
  const dropped = [];
  const held = new Set();
  for (const token of tokens ?? []) {
    const kind = classifyGrantToken(token);
    if (rows && (kind === "unknown" || kind === "")) {
      dropped.push(token);
      continue;
    }
    const key = kind === "weapon" ? (keyForName(String(token).replace(/^weapon:/i, "")) ?? normalizeGrantToken(token)) : normalizeGrantToken(token);
    if (held.has(key)) continue;
    held.add(key);
    weapons.push(token);
  }
  return { weapons, dropped };
}

/**
 * What a weapon grant leaves once the excepted weapons are taken out of it: the
 * units the grant's tokens cover less the units the excepted tokens cover,
 * written as the shortest exact list (`canonicalGrant`). A world whose weapon
 * table holds no rows cannot say what a clause covers, so the answer is blank.
 * @param {string[]} grants
 * @param {string[]} excepted
 * @returns {string[]}
 */
export function subtractWeapons(grants, excepted) {
  if (!weaponUnits().length) return [];
  const { units, unknown } = coveredUnits(grants);
  for (const key of coveredUnits(excepted).units) units.delete(key);
  return grantTokens(canonicalGrant(units, unknown));
}

/**
 * The training a row's reads state, found in the box's text. A text whose
 * fingerprint is not the row's is another printing and reads nothing. A group
 * with a read whose words are not in the vocabulary for it is left blank whole,
 * so a partly read list never stands for the page's list.
 * @param {{reads: Array<{group: string, at: number, n?: number, as?: string}>, fingerprint: string}} row
 * @param {string} text the box's read text, or a non-string where the box read nothing
 * @returns {{training: {weapons: string[], armour: string, styles: string[]}, mismatch: boolean, missing: Array<{group: string, at: number, words: string}>}}
 */
export function readTrainingReads({ reads, fingerprint }, text) {
  const training = { weapons: [], armour: "", styles: [] };
  const words = trainingWords(typeof text === "string" ? text : "");
  if (!words.length || fingerprint !== hash36(words.join(" "))) return { training, mismatch: true, missing: [] };
  const list = (Array.isArray(reads) ? reads : []).map((read) => {
    const span = spanOf(read, words);
    const { grant } = span ? grantOf(entryAt(words, span.at, span.n), read) : {};
    return { read, grant, words: span ? words.slice(span.at, span.at + span.n).join(" ") : "" };
  });
  const missing = list.filter((r) => !r.grant).map((r) => ({ group: r.read?.group, at: r.read?.at, words: r.words }));
  const blank = new Set(missing.map((m) => m.group));
  const excepted = [];
  for (const { read, grant } of list) {
    if (!grant || blank.has(read.group)) continue;
    if (read.group === "armour") training.armour = grant;
    else if (read.except === true) excepted.push(grant);
    else for (const one of grant.split(",")) if (!training[read.group].includes(one)) training[read.group].push(one);
  }
  if (excepted.length) training.weapons = subtractWeapons(training.weapons, excepted);
  return { training, mismatch: false, missing };
}
