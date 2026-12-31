/**
 * A person a page prints in full, read into the official character sheet's
 * boxes, so the sheet import (`character-sheet/pdf/apply.mjs:importSheet`)
 * binds the class at the printed level, grants what the line names, writes
 * the scores, hit points and alignment, and reports every printed figure the
 * class works out differently. What the page printed then stands in the
 * character's biography as the stamped "as printed" block. Foundry-free.
 *
 * Names are handed to `rename` before they reach a box, so an older printing's
 * name arrives as the one the library carries; the matching itself is the
 * sheet import's.
 */
import { abilityEntry, splitOutside } from "../character-sheet/pdf/parse.mjs";
import { COIN_KEYS, SCORE_KEYS, SHEET_ROWS } from "../character-sheet/pdf/plan.mjs";
import { escapeText } from "./prose.mjs";
import { parseHitDice } from "../monsters/hit-dice.mjs";
import { hdFormula } from "../lib/actor-read.mjs";
import { plainArmOf } from "../magic-items/rolled-item.mjs";

/** A quick-stat alignment letter as the system writes the alignment. */
export const ALIGN_WORD = Object.freeze({ L: "Lawful", N: "Neutral", C: "Chaotic" });

/** The class the "as printed" block carries, beside the book-text stamp. */
export const AS_PRINTED_CLASS = "acks-extras-importer-as-printed";

const COIN_RE = new RegExp(`^(\\d[\\d,]*)\\s*(${COIN_KEYS.join("|")})$`, "i");
const ORDINAL_RE = /(\d+)(?:st|nd|rd|th)\s*[-–—:]?\s*/gi;

/** A repertoire's spell names by level, in printed order. */
function repertoireLevels(text) {
  const t = String(text ?? "");
  const marks = [...t.matchAll(ORDINAL_RE)];
  return marks.map((m, i) => ({
    level: Number(m[1]),
    names: t.slice(m.index + m[0].length, marks[i + 1]?.index ?? t.length).split(/[,;]/).map((s) => s.trim()).filter(Boolean),
  }));
}

/** The save code a line prints for a person with no adventuring class (a normal man or a normal human). */
const NORMAL_SAVE = /^N[MH]$/;

/**
 * Whether a parsed line is a 0th-level person: it prints no class and the save
 * of a normal person. A line with no class that saves as a class (a creature)
 * is not one.
 * @param {object} sl the parsed line (`parseStatline`)
 */
export function isUnclassedPerson(sl) {
  return !sl?.class?.name && NORMAL_SAVE.test(String(sl?.save?.class ?? ""));
}

/** An attack's name without the throw it prints, or a second alternative's: "<a> n+ or <b> m+" names <a>. */
const attackName = (text) => String(text ?? "").replace(/\s*(?<![\w+-])-?\d+\+(?!\d).*$/, "").trim();

/**
 * The attack throw's box without the bonus of the weapon it is made with, which the weapon carried adds again.
 * @param {unknown} attack the line's, or nothing
 * @returns {{"attack.0"?: string}} empty where the weapon has no bonus
 */
export function ownThrow(attack) {
  const { text, throw: printed } = /** @type {{text?: string, throw?: number}} */ (attack ?? {});
  const bonus = plainArmOf(attackName(text))?.bonus;
  return bonus && printed !== undefined ? { "attack.0": String(printed + bonus) } : {};
}

/**
 * The weapons a line names: the attack's own, then every one the damage
 * brackets name. A 0th-level person's attack is a weapon only where its damage
 * prints a die and is not nonlethal: words, or a blow of the body, are no
 * weapon, and rest in the stamped line as printed.
 */
function weaponNames(sl, { unclassed = false } = {}) {
  const out = [];
  const add = (name) => {
    const n = String(name ?? "").trim();
    if (/[a-z]/i.test(n) && !out.some((w) => w.toLowerCase() === n.toLowerCase())) out.push(n);
  };
  const dmg = String(sl.dmg ?? "");
  if (!unclassed || (/\d*d\d+/i.test(dmg) && !/nonlethal/i.test(dmg))) add(attackName(sl.atk?.text));
  for (const m of dmg.matchAll(/\(([^)]*)\)/g)) for (const w of m[1].split(/\s+or\s+|,/)) add(w);
  return out;
}

/** A stated proficiency as the sheet's name box holds it: its name, its pick in brackets, its rank where above one. */
export const abilityLabel = ({ name, selection = "", rank = 1 }) => `${name}${selection ? ` (${selection})` : ""}${rank > 1 ? ` ${rank}` : ""}`;

/** A proficiency token with its name renamed, its pick and rank kept as printed. */
function renamedAbility(token, rename) {
  const entry = abilityEntry(token);
  if (!entry) return null;
  const name = rename("proficiency", entry.name);
  return `${name}${entry.selection ? ` (${entry.selection})` : ""}${entry.rank > 1 ? ` ${entry.rank}` : ""}`;
}

/**
 * The library class a printed class name carries behind a qualifier (a
 * tradition or an order set before the class), or null: the longest run of
 * trailing words `matchClass` answers, never the whole name.
 * @param {string} name the printed class name
 * @param {(name: string) => ({name: string}|null)} matchClass
 * @returns {string|null} the library class's own name
 */
export function classBehindQualifier(name, matchClass) {
  const words = String(name ?? "").trim().split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const hit = matchClass(words.slice(i).join(" "));
    if (hit) return hit.name;
  }
  return null;
}

/**
 * The library class a printed "<class> of <name>" carries before the " of ", or
 * null: the words ahead of the first " of " answered whole, else behind a
 * qualifier (`classBehindQualifier`). A name with no " of ", or one whose
 * prefix nothing answers, is null.
 * @param {string} name the printed class name
 * @param {(name: string) => ({name: string}|null)} matchClass
 * @returns {string|null} the library class's own name
 */
export function classBeforeOf(name, matchClass) {
  const m = /^(.+?)\s+of\s+\S/i.exec(String(name ?? "").trim());
  if (!m) return null;
  return matchClass(m[1])?.name ?? classBehindQualifier(m[1], matchClass);
}

/**
 * The names a conversion target "A or B C" resolves to, in printed order. The
 * words after the last "or" are shared by the alternatives before it, so an
 * alternative `held` does not answer as written is retried with the last
 * alternative's trailing words appended, the longest run first, and a
 * completion counts only where `held` answers it. The last alternative is
 * only ever taken as written.
 * @param {string} target the conversion's rename target
 * @param {(name: string) => unknown} held whether the library answers a name
 * @returns {string[]} the alternatives the library answers, as written or completed
 */
export function alternativesHeld(target, held) {
  const parts = String(target ?? "").split(/\s+or\s+/i).map((s) => s.trim()).filter(Boolean);
  const tail = (parts.at(-1) ?? "").split(/\s+/);
  const out = [];
  parts.forEach((alt, i) => {
    if (held(alt)) return out.push(alt);
    if (i === parts.length - 1) return;
    for (let k = tail.length - 1; k >= 1; k--) {
      const completed = `${alt} ${tail.slice(tail.length - k).join(" ")}`;
      if (held(completed)) return out.push(completed);
    }
  });
  return out;
}

/**
 * The candidate a Judge has already chosen: the one name among `names` that
 * `owns` says the character holds, or null when it holds none or more than one.
 * @param {string[]} names the library names a two-spell rename left open
 * @param {(name: string) => unknown} owns whether the character holds a spell by that name
 * @returns {string|null}
 */
export function ownedChoice(names, owns) {
  const kept = names.filter((n) => owns(n));
  return kept.length === 1 ? kept[0] : null;
}

/**
 * The sheet's boxes for one parsed quick-stat line (`parseStatline`) or
 * write-up (`parseWriteup`).
 *
 * The armour the AC bracket names and the equipment list are worn, so each
 * piece takes the slot its item asks for; coin goes to the coin boxes; the
 * weapons go to the weapons table. Experience and the save code are not
 * written: the line's XP is what defeating the person is worth, and the class
 * derives the saves. A 0th-level person (`isUnclassedPerson`) has no class to
 * derive them: it stands at level 0, takes the printed hit dice as its hit
 * die, and takes its saves from `normalSaves`.
 * @param {object} sl the parsed line
 * @param {object} [options]
 * @param {(kind: "class"|"proficiency"|"spell", name: string) => string} [options.rename]
 *   the library's name for a printed one
 * @param {(piece: string) => string[]} [options.bookSpells]
 *   the spell names an equipment piece's book holds, `[]` for a piece that is no book;
 *   called once per equipment piece, and the piece still lands whole in the gear list
 * @param {(name: string) => number|null} [options.spellLevel]
 *   the level a spell's name is cast at, null where the library does not know it
 * @param {() => Record<string, number>} [options.normalSaves]
 *   the saves of a normal person (the fighter's line at level 0) by save key (`paralysis`, `death`, `blast`, `implements`, `spell`);
 *   empty where none is imported, and then no save is written
 * @param {string[]|null} [options.weapons]
 *   the weapon names a transform stated for this line (`transforms/ax3-weapons.mjs`), `[]` for none; they fill the
 *   weapons table in place of the names read out of the line's attack and damage words. Null leaves that reading
 * @param {{place: string, name: string}[]|null} [options.equipment]
 *   the equipment pieces a transform stated for this line, each with its list on the sheet (`transforms/person-equipment.mjs`); they stand in place of
 *   the pieces split out of the line's equipment text. Null leaves that reading
 * @param {{class: {name: string, level: number}|null, unclassed: boolean, proficiencies: object[], perDay: Record<string, number>, repertoire: Array<{level: number, names: string[]}>}|null} [options.facts]
 *   the class, level, proficiencies and spells a transform stated for this line (`transforms/person-facts.mjs`); they
 *   stand in place of the line's own class, proficiency and spell reading, and a class stated as none leaves the class
 *   and level boxes blank, or at level 0 where `unclassed` says the person is a normal one. The class is written as
 *   stated, for the sheet import to match; a spell's name still goes to `rename`. Null leaves the line's reading
 * @returns {{values: Record<string, string>, morale: number|null, unplaced: Array<{kind: string, name: string}>}}
 *   `unplaced` is what the sheet has no row left for; a book's spell with no level is among them
 */
export function sheetValuesFromStatline(sl, { rename = (kind, name) => name, bookSpells = () => [], spellLevel = () => null, normalSaves = () => ({}), weapons = null, equipment = null, facts = null } = {}) {
  const values = {};
  const unplaced = [];
  const set = (key, value) => {
    if (value !== null && value !== undefined && value !== "") values[key] = String(value);
  };
  const unclassed = facts ? facts.unclassed : isUnclassedPerson(sl);
  const printedClass = facts ? facts.class : sl.class;
  if (printedClass?.name) {
    set("class", facts ? printedClass.name : rename("class", printedClass.name));
    set("level", printedClass.level);
  } else if (unclassed) {
    set("level", 0);
    const hd = parseHitDice(sl.hd);
    if (hd) set("hitDie", hdFormula({ count: hd.count, dieType: 8, bonus: hd.bonus ?? 0 }));
    for (const [save, throwAt] of Object.entries(normalSaves())) set(`save.${save === "spell" ? "spells" : save}`, `${throwAt}+`);
  }
  set("languages", sl.languages);
  set("alignment", sl.al ? (ALIGN_WORD[sl.al] ?? sl.al) : null);
  for (const s of SCORE_KEYS) set(`score.${s}`, sl.abilities?.[s]);
  set("hp.value", sl.hp);
  set("hp.max", sl.hp);
  set("ac.shield", Number.isInteger(sl.ac) ? sl.ac : null);
  set("move.exploration", /(\d+)/.exec(String(sl.mv ?? ""))?.[1] ?? null);
  set("attack.0", sl.atk?.throw);

  // A token's throw bracket ("(11+)") is the row's throw box; the name drops it.
  const profOf = (token) => {
    const name = renamedAbility(token, rename);
    return name ? { name, throw: /\((\d+)\s*\+\)/.exec(token)?.[1] ?? null } : null;
  };
  const generalBoxes = Array.from({ length: SHEET_ROWS.generalProf }, (_, i) => `generalProf.${i}`);
  const classBoxes = Array.from({ length: SHEET_ROWS.classProf }, (_, i) => `classProf.${i}`);
  const fill = (list, boxes) => {
    const over = [];
    list.forEach((p, i) => {
      if (!boxes[i]) return void over.push(p);
      set(`${boxes[i]}.name`, p.name);
      if (p.throw) set(`${boxes[i]}.throw`, `${p.throw}+`);
    });
    return over;
  };
  const general = facts ? facts.proficiencies.map((p) => ({ name: abilityLabel(p), throw: p.throw ?? null })) : (sl.proficiencies ?? []).map(profOf).filter(Boolean);
  // A write-up splits its proficiencies by kind, and each kind fills its own
  // rows; a quick-stat line does not, so its one list fills the general rows
  // and runs on into the class rows.
  const over = sl.classProficiencies
    ? [...fill((sl.classProficiencies ?? []).map(profOf).filter(Boolean), classBoxes), ...fill(general, generalBoxes)]
    : fill(general, [...generalBoxes, ...classBoxes]);
  over.forEach((p) => unplaced.push({ kind: "proficiency", name: p.name }));

  const worn = splitOutside(sl.acNote ?? "", /[,&]/).filter((p) => /[a-z]/i.test(p));
  const coins = {};
  /** @type {Record<string, string[]>} */
  const lists = { worn, backpack: [], sack: [], pouch: [] };
  const bookNames = [];
  // A thousands comma is part of its number, not a list's separator.
  /** @type {string[]} */
  const split = equipment ? [] : splitOutside(String(sl.equipment ?? "").replaceAll(/(\d),(?=\d{3}(?!\d))/gu, "$1"), /[,;]/u);
  /** @type {{place: string, name: string}[]} */
  const pieces = equipment ?? split.map((name) => ({ place: "worn", name }));
  for (const { place, name: piece } of pieces) {
    // A coin's closing bracket is a note about it ("(banked)"), not a piece of gear.
    const coin = COIN_RE.exec(piece.replace(/\s*\([^()]*\)\s*$/, "").trim());
    if (coin) {
      const box = coin[2].toLowerCase();
      coins[box] = (coins[box] ?? 0) + Number(coin[1].replace(/,/g, ""));
    } else {
      lists[place]?.push(piece);
      bookNames.push(...bookSpells(piece));
    }
  }
  for (const [place, list] of Object.entries(lists)) set(`gear.${place}.list`, list.join(place === "pouch" ? ", " : "\n"));
  for (const [box, count] of Object.entries(coins)) set(`coin.${box}`, count);

  (weapons ?? weaponNames(sl, { unclassed })).forEach((name, i) => (i < SHEET_ROWS.weapon ? set(`weapon.${i}.name`, name) : unplaced.push({ kind: "weapon", name })));

  const perDay = facts ? { ...facts.perDay } : {};
  if (!facts) {
    for (const m of String(sl.spells ?? "").matchAll(/(\d+)\s*(\d)(?:st|nd|rd|th)\b/gi)) {
      perDay[m[2]] = (perDay[m[2]] ?? 0) + Number(m[1]);
    }
  }
  for (const [level, count] of Object.entries(perDay)) set(`spells.perDay.${level}`, count);
  const spellKey = (name) => String(name).trim().toLowerCase();
  const printed = new Set();
  for (const { level, names } of facts ? facts.repertoire : repertoireLevels(sl.repertoire)) {
    names.forEach((n, r) => {
      const name = rename("spell", n);
      printed.add(spellKey(name));
      if (level >= 1 && level <= SHEET_ROWS.spellLevels && r < SHEET_ROWS.spellsPerLevel) set(`spell.${level}.${r}`, name);
      else unplaced.push({ kind: "spell", name });
    });
  }
  // A spellbook in the equipment fills the same rows, below what the
  // repertoire named: a spell the repertoire already placed is not written
  // twice, and one the library cannot give a level to is reported, not placed.
  for (const n of bookNames) {
    const name = rename("spell", n);
    if (printed.has(spellKey(name))) continue;
    printed.add(spellKey(name));
    const level = Number(spellLevel(name));
    const row = Number.isInteger(level) && level >= 1 && level <= SHEET_ROWS.spellLevels
      ? Array.from({ length: SHEET_ROWS.spellsPerLevel }, (_, r) => r).find((r) => !(`spell.${level}.${r}` in values))
      : undefined;
    if (row === undefined) unplaced.push({ kind: "spell", name });
    else set(`spell.${level}.${row}`, name);
  }
  return { values, morale: Number.isInteger(sl.ml) ? sl.ml : null, unplaced };
}

/**
 * The stamped "as printed" block: the stat line as the page prints it, a line
 * per figure the character carries differently, and a line per row the
 * caller adds (a name the library could not answer, a note). Stamped like
 * materialized book text, so `stripBookText` takes it with the rest of the
 * import's writing.
 * @param {object} block
 * @param {string} block.id the entry's cookbook id
 * @param {string} [block.statline] the printed line
 * @param {Array<{label: string, sheet: string, inForce: string}>} [block.differences] the sheet import's checks
 * @param {Array<{label: string, text: string}>} [block.rows]
 * @param {{heading: string, differs: (d: {label: string, sheet: string, inForce: string}) => string}} words
 * @returns {string} "" when there is nothing to say
 */
export function asPrintedBlock({ id, statline = "", differences = [], rows = [] }, { heading, differs }) {
  const line = String(statline ?? "").trim();
  if (!line && !differences.length && !rows.length) return "";
  const p = (label, text) => `<p><strong>${escapeText(label)}:</strong> ${escapeText(text)}</p>`;
  const body = [
    line ? `<p>${escapeText(line)}</p>` : "",
    ...differences.map((d) => p(d.label, differs(d))),
    ...rows.map((r) => p(r.label, r.text)),
  ].join("");
  return `<div data-acks-entry="${escapeText(id).replace(/"/g, "&quot;")}" class="${AS_PRINTED_CLASS}"><h3>${escapeText(heading)}</h3>${body}</div>`;
}

/**
 * Whether anyone but a Judge owns a document: the default level, or a user
 * `isPlayer` says is no GM, at `owner` or above.
 * @param {Record<string, number>} ownership
 * @param {{isPlayer: (userId: string) => boolean, owner: number}} options
 */
export function playerOwned(ownership, { isPlayer, owner }) {
  return Object.entries(ownership ?? {}).some(([who, level]) => Number(level) >= owner && (who === "default" || isPlayer(who)));
}
