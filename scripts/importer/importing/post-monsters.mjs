/**
 * The creatures of a community post, built from staging records: the
 * Foundry-free transform. It reads only the records a post's map rows produced
 * (`pd/extract.mjs`) and the row each creature was read under, and it gives the
 * executed node `bindMonster` binds, the creature's name, and what it could not
 * fill. No page is opened and no prose is parsed here: every figure is a span
 * the map placed, and a field no span filled stays blank.
 *
 * A record of a rule row states what the post says of every creature at once:
 * their type, and the save class and share of the Hit Dice they save at. A
 * creature whose own section prints a save keeps it. The figure of the share
 * is the word's, and the save level is the share of the Hit Dice's save level,
 * rounded up (`docs/importer/DECISIONS.md`, 2026-12-11).
 *
 * A creature whose post states a weight and no size takes the size the world's
 * imported weight bands put that weight in (RR p. 20); with no bands imported
 * its size stays blank.
 *
 * An attack group's names and damage, each a slash-separated list, pair off in
 * order; a stated count repeats a lone name and its damage that many times.
 */
import { stemNw } from "../executor.mjs";
import { saveLevelOf } from "../../monsters/leader-cell.mjs";
import { sizeKeyOf } from "../transforms/stat-block-figures.mjs";
import { MONSTER_TYPES, SAVE_CLASSES } from "../../monsters/config.mjs";
import { sizeOfWeight } from "../../lib/size-bands.mjs";
import { PD_RULE_FIELDS } from "../pd/extract.mjs";

/** The id prefix of the actors a community post's creatures are imported as. */
export const COMMUNITY_MONSTER_PREFIX = "def.monster.pd";

/** The cookbook id of the creature a map row reads. */
export const monsterIdOf = (row) => `${COMMUNITY_MONSTER_PREFIX}${String(row.id).slice(String(row.id).indexOf("-") + 1)}`;

/** The description section a post's paragraphs are filed under: the Full Monster Sheet's notes. */
const PROSE_SECTION = "specialRules";

/** Counts written as words, in English. */
const COUNT_WORDS = Object.freeze({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 });

/** Shares written as words, in English. */
const SHARE_WORDS = Object.freeze({ half: 1 / 2, third: 1 / 3, quarter: 1 / 4 });

const fold = (s) => String(s ?? "").trim().toLowerCase();
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const leadingFigure = (s) => {
  let digits = "";
  for (const ch of String(s ?? "")) {
    if (ch >= "0" && ch <= "9") digits += ch;
    else if (ch !== ",") break;
  }
  return digits ? Number(digits) : null;
};

/** The pounds of each unit a post states a weight in; its ton is the short ton. */
const UNIT_POUNDS = Object.freeze({ lb: 1, pound: 1, ton: 2000 });

/**
 * The stone of a stated weight, on the figure the sheet's own two weight fields are filled by (`blockFigures`); null where there is no figure or its unit, the last word, is none of `UNIT_POUNDS`.
 * @param {string | null} text
 * @returns {number | null}
 */
function stoneOfWeight(text) {
  const figure = leadingFigure(text);
  const unit = keyOfWord(UNIT_POUNDS, fold(text).split(" ").at(-1));
  return figure && unit ? (figure * UNIT_POUNDS[unit]) / 10 : null;
}

/**
 * The size cell a stat block would hold: the size stated, else the one the weight falls in, with the weight in its parenthesis.
 * @param {{field: string, value: string}[]} records the creature's own records
 * @returns {{key?: string, text: string, paren?: {text: string}[]} | null}
 */
function sizeCell(records) {
  const text = records.find((r) => r.field === "size")?.value ?? null;
  const stone = stoneOfWeight(records.find((r) => r.field === "weight")?.value ?? null);
  const key = /** @type {string | null} */ ((text ? sizeKeyOf({ text }) : null) ?? sizeOfWeight(stone));
  if (!key && !stone) return null;
  return { ...(key ? { key } : {}), text: text ?? "", ...(stone ? { paren: [{ text: `${stone} stone` }] } : {}) };
}

/** The key of a vocabulary a word names, read as printed or as its plural. */
function keyOfWord(vocab, word) {
  const w = fold(word).replaceAll(" ", "");
  if (!w) return null;
  return Object.keys(vocab).find((k) => {
    const key = k.toLowerCase();
    return w === key || w === `${key}s` || w === `${key}es`;
  }) ?? null;
}

/** A count as written: digits, digits with a times mark, or a number word. */
function countOf(text) {
  const t = fold(text);
  if (!t) return null;
  const digits = t.endsWith("x") ? t.slice(0, -1) : t;
  const n = leadingFigure(digits);
  if (n != null && String(n) === digits) return n;
  return COUNT_WORDS[t] ?? null;
}

/** The parts of a slash-separated list, trimmed, empties dropped. */
const listOf = (text) => String(text ?? "").split("/").map((s) => s.trim()).filter(Boolean);

/**
 * The attack segments of one group's records: names and damage paired in
 * order, a lone pair repeated by a stated count.
 */
function segmentsOf({ attack, damage, count }) {
  const names = listOf(attack);
  const dice = listOf(damage);
  const times = countOf(count);
  const n = Math.max(names.length, dice.length, names.length <= 1 && dice.length <= 1 ? times ?? 0 : 0);
  const out = [];
  for (let i = 0; i < n; i++) {
    const name = names[i] ?? names.at(-1) ?? "";
    out.push({
      name: name ? capitalize(name) : null,
      damage: dice[i] ?? dice.at(-1) ?? "",
      naturalWeapon: name ? stemNw(name) : null,
    });
  }
  return out;
}

/** What the rule rows' records state of every creature: `{type, saveClass, share}`, each null where unread. */
export function postRule(records) {
  const of = (field) => (records ?? []).find((r) => r.field === field)?.value ?? null;
  return {
    type: keyOfWord(MONSTER_TYPES, of("type")),
    saveClass: keyOfWord(SAVE_CLASSES, of("saveClass")),
    share: SHARE_WORDS[fold(of("saveShare"))] ?? null,
  };
}

/**
 * The save a creature's figures stand for, as the abbreviation and level a
 * printed save is written in (`F10`): the creature's own printed class and
 * level where its section states them, else the rule's class at the rule's
 * share of its Hit Dice's save level, rounded up. Null where neither is read.
 */
export function saveFigureOf(printed, hitDice, rule) {
  const words = String(printed ?? "").trim().split(" ").filter(Boolean);
  if (words.length) {
    const level = leadingFigure(words.at(-1));
    const cls = keyOfWord(SAVE_CLASSES, words.slice(0, level == null ? words.length : -1).join(" "));
    if (cls && level != null) return `${SAVE_CLASSES[cls].abbr}${level}`;
    return null;
  }
  if (!rule?.saveClass || !rule.share) return null;
  const whole = saveLevelOf(hitDice);
  if (whole == null) return null;
  return `${SAVE_CLASSES[rule.saveClass].abbr}${Math.ceil(whole * rule.share)}`;
}

/** The figures a stat block holds that a post's creature may leave unread, named in its report. */
const REPORTED = Object.freeze(["hitDice", "armorClass", "xp", "speed", "size", "save", "morale", "attacks"]);

/**
 * One creature of a post: the node `bindMonster` binds, its name, and the
 * figures its records left blank.
 *
 * @param {object} p
 * @param {object} p.row the creature's map row
 * @param {object[]} p.records every record of the post
 * @param {{slug: string, title: string, url: string, credit: string}} p.post the post the records were read from
 * @returns {{id: string, name: string, node: object, blanks: string[]}}
 */
export function communityMonster({ row, records, post }) {
  const id = monsterIdOf(row);
  const own = (records ?? []).filter((r) => r.entry === row.id);
  const one = (field) => own.find((r) => r.field === field)?.value ?? null;
  const rule = postRule((records ?? []).filter((r) => PD_RULE_FIELDS.includes(r.field)));
  const name = one("name") ?? "";
  const stats = {};
  const hitDice = one("hitDice");
  if (hitDice) stats.hitDice = hitDice;
  const ac = leadingFigure(one("armorClass"));
  if (ac != null) stats.armorClass = ac;
  const xp = leadingFigure(one("xp"));
  if (xp != null) stats.xp = xp;
  for (const field of ["speedLand", "speedSwim", "speedFly"]) if (one(field)) stats[field] = one(field);
  const size = sizeCell(own);
  if (size) stats.size = size;
  const morale = one("morale");
  if (morale != null) {
    const n = Number(String(morale).replaceAll(" ", ""));
    if (Number.isInteger(n)) stats.morale = n;
  }
  if (rule.type) stats.type = { key: rule.type };
  const save = saveFigureOf(one("save"), hitDice, rule);
  if (save) stats.save = save;
  const profs = own.filter((r) => r.field === "ability").map((r) => ({ text: capitalize(r.value) }));
  if (profs.length) stats.proficiencies = profs;

  const groups = new Map();
  for (const r of own.filter((x) => ["attack", "damage", "count"].includes(x.field))) {
    const g = groups.get(r.group) ?? {};
    g[r.field] = r.value;
    groups.set(r.group, g);
  }
  const segments = [...groups.keys()].sort((a, b) => a - b).flatMap((g) => segmentsOf(groups.get(g)));
  const description = own.filter((r) => r.field === "prose").map((r) => ({ text: r.value, section: PROSE_SECTION }));

  const fields = { stats, description };
  if (segments.length) fields.attacks = { text: "", modes: [{ segments }] };
  const node = { id, name, book: post.source ?? "pd", page: null, url: post.url, cite: `${post.credit}: ${post.title}`, fields };

  const have = {
    hitDice: Boolean(stats.hitDice), armorClass: stats.armorClass != null, xp: stats.xp != null,
    speed: ["speedLand", "speedSwim", "speedFly"].some((f) => stats[f]), size: Boolean(size?.key),
    save: Boolean(stats.save), morale: stats.morale != null, attacks: segments.length > 0,
  };
  return { id, name, node, blanks: REPORTED.filter((k) => !have[k]) };
}
