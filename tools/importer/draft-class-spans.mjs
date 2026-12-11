/**
 * Proposes the spans of a class's book-word facts (`scripts/importer/text-spans.mjs`):
 * for each class entry it executes the entry over the reference PDF and finds, in
 * the texts the class binder reads by words today, the characters each of its
 * readers matched, and writes them in the span vocabulary the register already
 * states (`reads`, `listProfs`, `templateProfs`, `templateNames`, `abilitiesCells`).
 *
 * The facts drafted are the key attributes, the requirements, the cleave rule, the
 * proficiency gains, the tongues (`reads`; a name a letter touches is drafted as a weld record, `weldNames` of
 * `text-spans.mjs`, and a body with no runin is read for its last sentence of tongues), the proficiency list (`listProfs`, with `more` for the text a page turn continues it into; a name the library holds no row for is marked `unresolved`), each
 * template's Proficiencies cell (`templateProfs`), each template's name cell
 * (`templateNames`) and each cell of the abilities
 * column (`abilitiesCells`, one list per progression row). A fact the register states
 * apart from `reads` (a bonus-language count, an award's level and copies) or has no
 * proof for yet (a race name, the words of a path grid's cells) is
 * drafted apart under `proposed`, each with its shape and where it stands: the count
 * is a span for `reads.bonus`, a level and a copy count are spans for an award's `at`
 * and `copies`, and the rest is read by no shipped function.
 *
 * A proposal is a prompt for a reading, never the reading (docs/importer/
 * PIPELINE.md, "Governing principles"): it writes only to the scratch path it is
 * given, never into `register/`. Each span carries the field, page and box it lies
 * in, the hash of that field's text and the masked shape of what it covers (letters
 * `w`, digit runs `9`); the covered words are written only under `--words`, for a
 * reviewer who checks them against the page. A group the proof (`readsProblems`,
 * `profCellProblems`) refuses is moved to `refused` with its problems. `parity`
 * says, per fact, whether reading the drafted spans gives what the binder's
 * readers give on the same text; `oracle` says, per group a register row already
 * states, whether the draft is that row.
 *
 * The matchers beside `parity` mirror the binder's own (`importing/classes.mjs`),
 * which are not exported, and `parity` is what keeps a mirror honest.
 *
 * Usage: node tools/importer/draft-class-spans.mjs <out.json> [--words] (--book <id> | <entry id>...)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import {
  ATTRIBUTE_TOKENS, classTexts, classFacts, readsProblems, profCellText, profCellProblems, readProfCell, textHash,
  abilitiesCellProblems, readAbilitiesCell, templateNameProblems,
} from "../../scripts/importer/text-spans.mjs";
import { isPastMaximum } from "../../scripts/importer/transforms/class-tables.mjs";
import { slug } from "../../scripts/lib/vocab.mjs";
import { maskOf } from "./draft-stat-cells.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");

/** A class body field's key: one per page, or one per page-column. */
const BODY_KEY = /^body\d+(?:c\d+)?$/;

/** The words a printed count is written in, which a bonus-language or copies figure may use. */
const COUNT_WORDS = Object.freeze(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]);

/** `[from, to)` with whitespace trimmed off both ends. */
function trimRange(text, from, to) {
  let a = from;
  let b = to;
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  return [a, b];
}

/** The pieces of `text` between the matches of the global pattern `sep`, as `[from, to)`: `String.split`'s pieces with their places. */
function piecesOf(text, sep) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(sep)) {
    out.push([last, m.index]);
    last = m.index + m[0].length;
  }
  out.push([last, text.length]);
  return out;
}

/** A header line with its label and leader dots off: the text the binder reads and where it starts in the raw line. */
function strippedLine(raw) {
  const s = String(raw ?? "");
  const a = s.replace(/^[^:]*:/, "");
  const b = a.replace(/^[.\s]+/, "");
  return { text: b.trim(), off: s.length - b.length };
}

/** The key attributes' separators: a comma with an optional conjunction, or a conjunction welded to a code after it. */
const ATTRIBUTE_SPLIT = /\s*,\s*(?:and\s*)?|\s+and\s*(?=[A-Za-z]{3}(?![A-Za-z]))/gi;

/** The body field a joined-body offset falls in, with the offset within that field. */
function bodyLayout(fields) {
  const parts = [];
  let at = 0;
  for (const [key, v] of Object.entries(fields ?? {})) {
    if (!BODY_KEY.test(key) || typeof v !== "string") continue;
    if (parts.length) at += 1;
    parts.push({ key, text: v, start: at, end: at + v.length });
    at += v.length;
  }
  return parts;
}

/** The word a printed list name is looked up by: its bracketed asides dropped. */
const bareName = (name) => name.replace(/\([^)]*\)/g, "");

/** The library row a printed name answers to, by the binder's own two lookups. */
const resolveIn = (surfaces) => (name) => surfaces.byKey.get(slug(name)) ?? surfaces.byPrintKey.get(printKey(name)) ?? null;

/** The library name of `ref`, as the transforms read it. */
const nameOfIn = (surfaces) => (ref) => surfaces.menu.find((m) => m.ref === ref && !m.alias && !m.hash)?.name;

/** Entries of a proficiency list's names, each a name span and where a bracket stands a selection span, over the folded cell `text`. */
function listEntries(text, from, resolve) {
  const entries = [];
  for (const [pa, pb] of piecesOf(text.slice(from), /,(?![^(]*\))/g)) {
    const [a, b] = trimRange(text, from + pa, from + pb);
    if (a >= b) continue;
    const open = text.indexOf("(", a);
    const hasOpen = open >= 0 && open < b;
    let nameEnd = hasOpen ? trimRange(text, a, open)[1] : b;
    while (nameEnd > a && !/[\p{L}\p{N}]/u.test(text[nameEnd - 1])) nameEnd--;
    const entry = { name: [a, nameEnd] };
    if (hasOpen) {
      const close = text.indexOf(")", open);
      if (close >= 0 && close < b) {
        const [sa, sb] = trimRange(text, open + 1, close);
        if (sa < sb) entry.selection = [sa, sb];
      }
    }
    // A name the library holds no row for is stated as such, and stays on the class's unresolved list.
    if (!resolve(bareName(text.slice(a, b)).trim())) entry.unresolved = true;
    entries.push(entry);
  }
  return entries;
}

/** The menu's surface matcher, as `tokenizeProfs` builds it: letters with elastic spacing, an alias refusing to claim a longer word. */
const lenientRe = (surface, alias) =>
  new RegExp(`^${String(surface).trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*")}${alias ? "(?![a-z])\\.?" : ""}`, "i");

/** The menu row, withheld by hash, whose name the cell's opening words are, with the words' length. */
function keyedHead(rest, keyed) {
  if (!keyed.length || !/^[\p{L}\p{N}]/u.test(rest)) return null;
  const words = rest.split(" ");
  for (let k = Math.min(8, words.length); k > 0; k--) {
    const span = words.slice(0, k).join(" ").replace(/[^\p{L}\p{N}]+$/u, "");
    const key = printKey(span);
    if (!key) continue;
    const m = keyed.find((row) => row.hash === key);
    if (m) return { ...m, len: span.length };
  }
  return null;
}

/**
 * A template's Proficiencies cell read as `tokenizeProfs` reads it, with the place of each part: the entries
 * (`name`, and `selection` and `rank` where printed) and the words the tokenizer skipped over.
 */
function tokenizeAt(text, menu) {
  const entries = [];
  const skipped = [];
  const keyed = menu.filter((m) => m.hash);
  const spelled = keyed.length ? menu.filter((m) => !m.hash) : menu;
  let pos = 0;
  const settle = () => { while (text[pos] === " ") pos++; };
  let guard = 40;
  while (pos < text.length && guard-- > 0) {
    const rest = text.slice(pos);
    let hit = keyedHead(rest, keyed);
    for (const m of hit ? [] : spelled) {
      const match = lenientRe(m.surface, m.alias).exec(rest);
      if (match) {
        hit = { ...m, len: match[0].length };
        break;
      }
    }
    if (!hit) {
      if (/[\p{L}\p{N}]/u.test(text[pos])) {
        const run = skipped[skipped.length - 1];
        if (run && /^\s*$/.test(text.slice(run[1], pos))) run[1] = pos + 1;
        else skipped.push([pos, pos + 1]);
      }
      pos++;
      continue;
    }
    const entry = { name: [pos, pos + hit.len], ref: hit.ref };
    pos += hit.len;
    settle();
    const rank = () => {
      const m = /^(\d)\b/.exec(text.slice(pos));
      if (!m) return null;
      const at = [pos, pos + 1];
      pos += m[0].length;
      settle();
      return at;
    };
    let rankAt = rank();
    const sel = /^\(([^)]*)\)/.exec(text.slice(pos));
    if (sel) {
      const [sa, sb] = trimRange(text, pos + 1, pos + 1 + sel[1].length);
      if (sa < sb) entry.selection = [sa, sb];
      pos += sel[0].length;
      settle();
    }
    if (rankAt === null && sel) rankAt = rank();
    if (rankAt) entry.rank = rankAt;
    entries.push(entry);
  }
  return { entries, skipped };
}

/** One weapon name from a path cell's list item, as the binder folds it; "" for a fragment that is no name. */
function weaponName(raw) {
  let s = String(raw ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:any|all|the|a|with|and|or|of|their|its)\b/gi, " ")
    .replace(/[^A-Za-z\s-]/g, " ")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  s = s.replace(/^(?:and|or)(?=[a-z]{3})/, "").trim();
  return !s || s.length < 3 || /\b(?:weapon|weapons|armor|armour|style|styles|proficiency|melee|missile)\b/.test(s) ? "" : s;
}

/**
 * Drafts the spans of one executed class entry.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry
 * @param {object} c.node the executed class entry
 * @param {object} c.surfaces `abilitySurfaceIndex`
 * @param {{proseGainSchedule: Function, parseTongues: Function, parseBonusLanguages: Function, tokenizeProfs: Function,
 *   readTrainingCells: Function, takeProse: Function, intFrom: Function, abilityAwards: Function}} c.readers the binder's own readers, for `parity`
 * @param {boolean} [c.words] write the covered words beside each span
 * @param {string[]} [c.cleavePatterns] the cleave patterns other class entries state, tried where this entry states none
 * @returns {object} `{reads, listProfs, templateProfs, templateNames, abilitiesCells, proposed, refused, dropped, notes, trace, parity, oracle}`
 */
export function draftClass({ entry, node, surfaces, readers, words = false, cleavePatterns = [] }) {
  const f = node?.fields ?? {};
  const texts = classTexts(f);
  const body = texts.body;
  const layout = bodyLayout(f);
  const resolve = resolveIn(surfaces);
  const d = { reads: {}, listProfs: null, templateProfs: null, templateNames: null, abilitiesCells: null, proposed: {}, refused: {}, dropped: [], notes: [], cells: {}, trace: [], parity: {}, oracle: {} };

  /** Records a span of one of the four texts and returns it in the register's shape. */
  const span = (group, name, a, b) => {
    const text = texts[name];
    const row = { group, span: [name, a, b], shape: maskOf(text.slice(a, b)) };
    const part = name === "body" ? layout.find((p) => a >= p.start && a < p.end) : { key: name, text, start: 0 };
    if (part) {
      Object.assign(row, { field: part.key, page: entry.fields?.[part.key]?.page ?? null, box: entry.fields?.[part.key]?.box ?? null, hash: textHash(part.text), at: [a - part.start, b - part.start] });
      if (b > part.start + part.text.length) row.straddles = true;
    }
    if (words) row.printed = text.slice(a, b);
    d.trace.push(row);
    return [name, a, b];
  };

  // Key attributes.
  const key = strippedLine(texts.keyAttribute);
  const todayAttributes = [];
  const attributeSpans = [];
  if (key.text) {
    for (const [pa, pb] of piecesOf(key.text, ATTRIBUTE_SPLIT)) {
      const [a, b] = trimRange(key.text, pa, pb);
      if (a >= b) continue;
      const token = ATTRIBUTE_TOKENS.get(printKey(key.text.slice(a, b)));
      if (token) {
        todayAttributes.push(token);
        attributeSpans.push(span("attributes", "keyAttribute", key.off + a, key.off + b));
      } else d.dropped.push({ fact: "keyAttribute", shape: maskOf(key.text.slice(a, b)) });
    }
  } else d.notes.push("the key-attribute line is empty");
  if (attributeSpans.length) d.reads.attributes = attributeSpans;

  // Requirements.
  const req = strippedLine(texts.requirements);
  const todayRequirements = [];
  const requirementRows = [];
  if (!req.text) d.notes.push("the requirements line is empty");
  else if (!/^none\b/i.test(req.text)) {
    for (const m of req.text.matchAll(/\b([A-Za-z]{3})\s*(\d+)/dg)) {
      const attr = ATTRIBUTE_TOKENS.get(printKey(m[1]));
      if (!attr) {
        d.dropped.push({ fact: "requirements", shape: maskOf(m[0]) });
        continue;
      }
      todayRequirements.push({ attr, min: parseInt(m[2], 10) });
      requirementRows.push({
        attr: span("requirements", "requirements", req.off + m.indices[1][0], req.off + m.indices[1][1]),
        min: span("requirements", "requirements", req.off + m.indices[2][0], req.off + m.indices[2][1]),
      });
    }
  }
  if (requirementRows.length) d.reads.requirements = requirementRows;

  // The cleave rule.
  let todayCleaves = {};
  // An entry that states no cleave pattern is tried against the patterns the other classes state; the first that finds a phrase is borrowed and said.
  const borrowed = !entry.cleaves?.pattern && body ? cleavePatterns.find((p) => new RegExp(p, "i").test(body)) : null;
  if (borrowed) d.notes.push("cleave phrase found by a pattern another class states");
  if ((entry.cleaves?.pattern ?? borrowed) && body) {
    const m = new RegExp(entry.cleaves?.pattern ?? borrowed, "id").exec(body);
    const phrase = (m?.[1] ?? "").toLowerCase().replace(/\s+/g, "");
    if (!borrowed) {
      if (phrase.startsWith("classlevel") || phrase === "level") todayCleaves = { kind: "perLevel", base: 1, per: 1 };
      else if (phrase.includes("twoclasslevels")) todayCleaves = { kind: "perLevel", base: 0.5, per: 0.5, round: "down" };
    }
    if (m?.indices?.[1]) d.reads.cleave = span("cleave", "body", m.indices[1][0], m.indices[1][1]);
    else d.notes.push("the entry's cleave pattern finds no phrase");
  }

  // Proficiency gains.
  const start = /at\s*1\s*st\s*level\s*,?[^.]{0,40}?select\s*one[^.]{0,240}/i.exec(body) ?? /starts\s*with[^.]{0,60}?\bone\s*(?:general|class)\s*proficienc[^.]{0,80}/i.exec(body);
  const gains = { start: [], later: [] };
  if (start) {
    for (const re of [/one\s*(class)\s*proficienc/id, /one\s*(general)\s*proficienc/id]) {
      const m = re.exec(start[0]);
      if (m) gains.start.push(span("gains.start", "body", start.index + m.indices[1][0], start.index + m.indices[1][1]));
    }
  }
  for (const m of body.matchAll(/(?:additional|\ban?)\s*(class|general)\s*proficienc\w*\s*at\s*((?:\d+\s*(?:st|nd|rd|th)\s*(?:,|and|\s)*)+)level/gid)) {
    const row = { kind: span("gains.later", "body", m.indices[1][0], m.indices[1][1]), at: [] };
    for (const g of m[2].matchAll(/\d+/g)) row.at.push(span("gains.later", "body", m.indices[2][0] + g.index, m.indices[2][0] + g.index + g[0].length));
    gains.later.push(row);
  }
  if (gains.start.length || gains.later.length) d.reads.gains = { ...(gains.start.length ? { start: gains.start } : {}), ...(gains.later.length ? { later: gains.later } : {}) };

  // Tongues, the race the runin names, and the bonus languages.
  const runin = /([A-Z][a-z]+)\s*Tongues\s*:/d.exec(body);
  const tongueSpans = [];
  const seen = new Set();
  const isLetterAt = (i) => i >= 0 && i < body.length && body[i].toLowerCase() !== body[i].toUpperCase();
  const welds = new Map();
  // A name's range, as a span, or as a name inside a weld record where a letter touches it: the run of letters it
  // sits in is the weld, and a later name of the same run joins the record already made.
  const tongueEntry = (a, b) => {
    if (!isLetterAt(a - 1) && !isLetterAt(b)) {
      tongueSpans.push(span("tongues", "body", a, b));
      return;
    }
    let from = a;
    let to = b;
    while (isLetterAt(from - 1)) from--;
    while (isLetterAt(to)) to++;
    const key = `${from}:${to}`;
    if (!welds.has(key)) {
      const record = { weld: span("tongues", "body", from, to), names: [] };
      welds.set(key, record);
      tongueSpans.push(record);
    }
    span("tongues", "body", a, b);
    welds.get(key).names.push([a, b]);
  };
  // One clause "can speak <names>" read from `origin`: the article dropped, a name for each piece between a comma or "and".
  const readClause = (clause, origin) => {
    const the = /^the\s*/i.exec(clause[1]);
    const base = origin + clause.indices[1][0] + (the ? the[0].length : 0);
    const seg = clause[1].slice(the ? the[0].length : 0);
    for (const [pa, pb] of piecesOf(seg, /,|\band\b/g)) {
      let [a, b] = trimRange(seg, pa, pb);
      const suffix = /(tongues|languages)$/i.exec(seg.slice(a, b));
      if (suffix) [a, b] = trimRange(seg, a, b - suffix[0].length);
      const name = seg.slice(a, b).replace(/([a-z])([A-Z])/g, "$1 $2");
      if (!/^[A-Z][A-Za-z]*(?:\s+[A-Z][A-Za-z]*)*$/.test(name)) {
        if (name) d.dropped.push({ fact: "tongues", shape: maskOf(name), why: "not shaped like a name" });
        continue;
      }
      if (seen.has(name)) continue;
      seen.add(name);
      tongueEntry(base + a, base + b);
    }
  };
  if (runin) {
    d.proposed.raceName = span("raceName", "body", runin.indices[1][0], runin.indices[1][1]);
    const at0 = runin.index + runin[0].length;
    const rest = body.slice(at0);
    const next = /\s[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\s*:/.exec(rest);
    const window = rest.slice(0, Math.min(next?.index ?? 600, 600));
    for (const clause of window.matchAll(/can\s*(?:also\s*)?speak\s*([^.]{0,80}?)(?=\s*(?:tongues|languages)\b|\.|$)/dg)) readClause(clause, at0);
  } else {
    // No runin: the sentences of the body that close with the noun for a tongue. A body that holds the page's neighbours
    // holds their copies too, and the class's own is the last, the one its proficiency list follows.
    const clauses = [...body.matchAll(/can\s*(?:also\s*)?speak\s*([^.]{0,80}?)(?=\s*(?:tongues|languages)\b)/dg)];
    if (clauses.length > 1) d.notes.push(`the body holds ${clauses.length} sentences of tongues; the last is drafted`);
    if (clauses.length) readClause(clauses.at(-1), 0);
  }
  if (tongueSpans.length) d.reads.tongues = tongueSpans;
  let bonus = null;
  for (const re of [new RegExp(`(${COUNT_WORDS.join("|")}|\\d+)\\s*bonus\\s*languages`, "gid"), new RegExp(`additional\\s*(${COUNT_WORDS.join("|")}|\\d+)\\s*languages`, "gid")]) {
    for (const m of body.matchAll(re)) {
      const value = COUNT_WORDS.indexOf(m[1].toLowerCase()) + 1 || Number(m[1]) || 0;
      if (!bonus || value > bonus.value) bonus = { value, at: m.indices[1] };
    }
  }
  if (bonus && bonus.value <= 10) d.proposed.bonus = { span: span("bonus", "body", bonus.at[0], bonus.at[1]), value: bonus.value };

  // Award levels and copies.
  d.proposed.awards = [];
  (entry.awards ?? []).forEach((a, i) => {
    const row = { index: i, ref: a.ref ?? null };
    if (a.starting) row.level = { starting: true };
    else if (a.from?.pattern && body) {
      const m = new RegExp(a.from.pattern, "d").exec(body);
      if (m?.indices?.[1]) row.level = { span: span("awardLevel", "body", m.indices[1][0], m.indices[1][1]), value: parseInt(m[1], 10) };
      else row.level = null;
    } else row.level = null;
    if (a.copies?.pattern && body) {
      const m = new RegExp(a.copies.pattern, "id").exec(body);
      row.copies = m?.indices?.[1] ? { span: span("awardCopies", "body", m.indices[1][0], m.indices[1][1]), value: readers.takeProse(String(m[1]).toLowerCase(), a.copies.take ?? "wordInt") } : null;
    }
    d.proposed.awards.push(row);
  });

  // The abilities column: one list of printed abilities per progression row, each a name span and, where bracketed, a selection span.
  if (entry.abilitiesLadder) {
    const key = entry.abilitiesLadder;
    const rows = (f.progression?.rows ?? []).map((row) => {
      const text = profCellText(row.cells?.[key]);
      return { text, entries: listEntries(text, 0, () => true).filter((e) => e.name[0] < e.name[1]) };
    });
    d.abilitiesCells = { rows: rows.map((r) => r.entries) };
    d.cells.abilities = {
      field: "progression", page: entry.fields?.progression?.page ?? null, box: entry.fields?.progression?.box ?? null,
      rows: rows.map((r, i) => ({ row: i, hash: textHash(r.text), length: r.text.length, ...(words ? { printed: r.text } : {}) })),
    };
    const lookup = (printed) => surfaces.byKey.get(slug(printed)) ?? surfaces.byPrintKey.get(printKey(printed));
    const values = [];
    const drafted = [];
    (f.progression?.rows ?? []).forEach((row, i) => {
      const level = readers.intFrom(row.label);
      if (level == null || (isPastMaximum(level, f.maximumLevel) && readers.intFrom(row.cells?.xp) == null)) return;
      const cell = row.cells?.[key];
      if (cell == null) return;
      values.push({ atLevel: level, text: String(cell).trim() });
      drafted.push(...readAbilitiesCell(rows[i].entries, rows[i].text, level, lookup));
    });
    d.parity.abilitiesCells = {
      problems: rows.flatMap((r, i) => abilitiesCellProblems(r.entries, r.text).map((m) => `row ${i} ${m}`)),
      mirrorsReader: JSON.stringify(drafted) === JSON.stringify(readers.abilityAwards({ values }, surfaces)),
    };
  }

  // The proficiency list.
  const profText = profCellText(f.profList);
  const label = /^.*?Proficiency\s*List:\s*/i.exec(profText);
  if (profText) {
    const listed = listEntries(profText, label ? label[0].length : 0, resolve);
    if (label) d.notes.push("the staged proficiency list still opens with its label");
    d.listProfs = { entries: listed };
    const problems = profCellProblems(listed, profText, { resolve });
    d.parity.profList = { problems };
    d.cells.profList = { field: "profList", page: entry.fields?.profList?.page ?? null, box: entry.fields?.profList?.box ?? null, hash: textHash(profText), length: profText.length, ...(words ? { printed: listed.map((e) => profText.slice(...e.name)) } : {}) };
  }
  const moreText = profCellText(f.profListMore);
  if (moreText) {
    const listed = listEntries(moreText, 0, resolve);
    (d.listProfs ??= { entries: [] }).more = listed;
    d.parity.profListMore = { problems: profCellProblems(listed, moreText, { resolve }) };
    d.cells.profListMore = { field: "profListMore", page: entry.fields?.profListMore?.page ?? null, box: entry.fields?.profListMore?.box ?? null, hash: textHash(moreText), length: moreText.length };
  }

  // The templates' Proficiencies cells.
  const templateRows = f.templates?.rows ?? [];
  if (templateRows.length) {
    d.templateProfs = { rows: [] };
    d.parity.templateProfs = [];
    templateRows.forEach((row, i) => {
      const text = profCellText(row?.cells?.proficiencies);
      (d.cells.templates ??= { field: "templates", page: entry.fields?.templates?.page ?? null, box: entry.fields?.templates?.box ?? null, rows: [] }).rows.push({ row: i, hash: textHash(text), length: text.length, ...(words ? { printed: text } : {}) });
      if (!text) {
        d.templateProfs.rows.push([]);
        d.parity.templateProfs.push({ row: i, empty: true });
        return;
      }
      const { entries, skipped } = tokenizeAt(text, surfaces.menu);
      // A run of words the library names no row for is an entry the register must give a `ref`.
      const rows = [...entries.map(({ ref, ...e }) => e), ...skipped.map(([a, b]) => ({ name: [a, b], unresolved: true }))].sort((x, y) => x.name[0] - y.name[0]);
      d.templateProfs.rows.push(rows);
      const today = readers.tokenizeProfs(row.cells.proficiencies, surfaces.menu);
      const same = today.length === entries.length && today.every((t, k) => t.ref === entries[k].ref && t.rank === (entries[k].rank ? Number(text.slice(...entries[k].rank)) : 1) && t.selection === (entries[k].selection ? text.slice(...entries[k].selection).replace(/\s+/g, " ") : ""));
      d.parity.templateProfs.push({ row: i, entries: entries.length, unresolvedRuns: skipped.length, mirrorsTokenizer: same, problems: profCellProblems(rows, text, { resolve }) });
    });
  }

  // The templates' name cells: one entry per row, a name and, where bracketed, an annotation.
  if (templateRows.length) {
    const nameTexts = templateRows.map((row) => profCellText(row?.cells?.template));
    d.templateNames = { rows: nameTexts.map((text) => listEntries(text, 0, () => true).filter((e) => e.name[0] < e.name[1])) };
    d.parity.templateNames = nameTexts.map((text, i) => ({ row: i, problems: templateNameProblems(d.templateNames.rows[i], text) }));
  }

  // The path grid's cells.
  const labelHeader = entry.training?.labelHeader ?? "";
  const paths = [];
  for (const r of f.training?.rows ?? []) {
    const k = slug(r.label);
    if (!k || k === slug(labelHeader) || /proficiencies/i.test(String(r.cells?.weapons ?? "").slice(0, 24))) continue;
    const row = { label: k, weapons: [], armour: null, styles: [] };
    const weapons = String(r.cells?.weapons ?? "");
    for (const [pa, pb] of piecesOf(weapons, /,| and | or /gi)) if (weaponName(weapons.slice(pa, pb))) row.weapons.push({ at: trimRange(weapons, pa, pb), shape: maskOf(weapons.slice(...trimRange(weapons, pa, pb))) });
    const armour = String(r.cells?.armour ?? "");
    const bare = armour.replace(/very\s*light/gi, (s) => " ".repeat(s.length));
    const armourAt = [/all\s*(?:armor|armour)/id.exec(armour), /\bheavy\b/id.exec(bare), /\bmedium\b/id.exec(bare), /\blight\b/id.exec(bare), /very\s*light/id.exec(armour), /\bnone\b|\bno\b/id.exec(bare)].find(Boolean);
    if (armourAt) row.armour = { at: armourAt.indices[0], shape: maskOf(armour.slice(...armourAt.indices[0])) };
    const styles = String(r.cells?.styles ?? "");
    for (const re of [/dual\s*weapon/id, /two\s*-?\s*handed\s*weapon/id, /weapon\s*and\s*shield/id]) {
      const m = re.exec(styles);
      if (m) row.styles.push({ at: m.indices[0], shape: maskOf(styles.slice(...m.indices[0])) });
    }
    const read = readers.readTrainingCells(r.cells);
    row.mirrorsReader = new Set(row.weapons.map((w) => weaponName(weapons.slice(...w.at)))).size === read.weapons.length && (row.armour !== null) === (read.armour !== "") && row.styles.length === read.styles.length;
    paths.push(row);
  }
  if (paths.length) d.proposed.paths = paths;

  // The proof, then the parity with the binder's readers and the register row.
  const drafted = structuredClone(d.reads);
  const group = (message) => (message.startsWith("gains") ? "gains" : message.split(" ")[0]);
  for (const message of readsProblems(d.reads, texts)) {
    const g = group(message);
    (d.refused[g] ??= { problems: [] }).problems.push(message);
  }
  for (const g of Object.keys(d.refused)) {
    d.refused[g].spans = d.reads[g];
    delete d.reads[g];
  }
  const read = classFacts(d.reads, texts);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const tongues = readers.parseTongues(body);
  const gainsToday = readers.proseGainSchedule(body);
  Object.assign(d.parity, {
    keyAttributes: same(read.keyAttributes, todayAttributes),
    requirements: same(read.requirements, todayRequirements),
    cleaves: borrowed ? "the entry states no pattern; the draft borrowed one" : same(read.cleaves, todayCleaves),
    gains: same((read.gains ?? []).map((g) => `${g.atLevel}:${g.kind}`).sort(), gainKindsOf(gainsToday)),
    // The binder's reader needs the race's runin; a class that prints none is read by the spans alone.
    tongues: !tongues && read.tongues.length ? "the binder's reader reads none (no runin)" : same(read.tongues, tongues?.granted ?? []),
    bonusLanguages: (d.proposed.bonus?.value ?? 0) === readers.parseBonusLanguages(body),
    blank: read.blank,
  });
  if (d.listProfs) {
    const ok = !d.parity.profList.problems.length;
    const refs = ok ? readProfCell(d.listProfs.entries, profText, { resolve, nameOf: nameOfIn(surfaces) }).abilities.map((a) => a.ref) : null;
    const todayRefs = [];
    for (const name of String(profText).slice(label ? label[0].length : 0).split(/,(?![^(]*\))/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)) {
      const hit = resolve(bareName(name));
      if (hit) todayRefs.push(hit.ref);
    }
    d.parity.profList.mirrorsReader = refs === null ? null : same(refs, todayRefs);
  }
  for (const g of ["reads"]) {
    for (const k of Object.keys(entry[g] ?? {})) d.oracle[k] = k in drafted ? (same(drafted[k], entry[g][k]) ? "equal" : "differs") : "absent from draft";
  }
  // A drafted entry whose name the library does not hold carries no `ref`, which the register row adds; the spans are what is compared.
  const plain = (entries) => (entries ?? []).map(({ ref, unresolved, ...e }) => e);
  if (entry.listProfs) d.oracle.listProfs = d.listProfs ? (same(plain(d.listProfs.entries), plain(entry.listProfs.entries)) ? "equal" : "differs") : "absent from draft";
  if (entry.abilitiesCells) d.oracle.abilitiesCells = d.abilitiesCells ? (same(d.abilitiesCells.rows.map(plain), entry.abilitiesCells.rows.map(plain)) ? "equal" : "differs") : "absent from draft";
  if (entry.templateNames) d.oracle.templateNames = d.templateNames ? (same(d.templateNames.rows.map(plain), entry.templateNames.rows.map(plain)) ? "equal" : "differs") : "absent from draft";
  if (entry.templateProfs) d.oracle.templateProfs = d.templateProfs ? (same(d.templateProfs.rows.map(plain), entry.templateProfs.rows.map(plain)) ? "equal" : "differs") : "absent from draft";
  return d;
}

/**
 * Opens the class entries of the compiled cookbook over this machine's reference PDFs, with the library's
 * surface index and the class-meta nodes the binder is handed. Dev-harness only.
 * @returns {Promise<{entries: Map<string, object>, execute: (id: string) => Promise<object>, surfaces: object, readers: object, gainsOf: (name: string) => object|null}>}
 */
export async function openWorld() {
  const noop = () => {};
  globalThis.game ??= { i18n: { localize: (k) => k, format: (k) => k }, packs: [], items: [], actors: [] };
  globalThis.foundry ??= { utils: { deepClone: (x) => structuredClone(x) } };
  globalThis.ui ??= { notifications: { warn: noop, info: noop } };
  const { executeEntry } = await import("../../scripts/importer/executor.mjs");
  const { openBook } = await import("../../scripts/importer/extract.mjs");
  const { data, intFrom } = await import("../../scripts/importer/importing/state.mjs");
  const classes = await import("../../scripts/importer/importing/classes.mjs");
  const { takeProse } = await import("../../scripts/importer/table-extract.mjs");
  const { FILES, COMMUNITY_FILES } = await import("./reference-lib.mjs");
  const cookbook = path.join(ROOT, "cookbook");
  const index = JSON.parse(fs.readFileSync(path.join(cookbook, "index.json"), "utf8"));
  for (const name of index.content) data.content.set(name, JSON.parse(fs.readFileSync(path.join(cookbook, `${name}.json`), "utf8")));
  const registers = JSON.parse(fs.readFileSync(path.join(cookbook, "registers.json"), "utf8"));
  const classBook = data.content.get("classes");
  const entries = new Map(Object.entries(classBook.entries).filter(([, e]) => e.kind === "kind.class"));
  const books = new Map();
  const caches = new Map();
  const execute = async (id) => {
    const e = classBook.entries[id];
    const file = FILES[e.book] ?? COMMUNITY_FILES[e.book];
    if (!file || !fs.existsSync(file)) return { ok: false, reason: "no-pdf", fields: {} };
    if (!books.has(e.book)) books.set(e.book, (await openBook(fs.readFileSync(file), { book: e.book })).doc);
    if (!caches.has(e.book)) caches.set(e.book, new Map());
    return executeEntry(books.get(e.book), classBook, registers, id, { pageCache: caches.get(e.book), skipOps: ["art"] });
  };
  const gainsNode = await execute("def.classmeta.profGains");
  const tonguesNode = await execute("def.classmeta.startingTongues");
  return {
    entries, execute, classes, data, gainsNode, tonguesNode,
    surfaces: classes.abilitySurfaceIndex(),
    gainsOf: (name) => classes.classGainsFor(gainsNode, name),
    readers: {
      proseGainSchedule: classes.proseGainSchedule, parseTongues: classes.parseTongues, parseBonusLanguages: classes.parseBonusLanguages,
      tokenizeProfs: classes.tokenizeProfs, readTrainingCells: classes.readTrainingCells, abilityAwards: classes.abilityAwards,
      takeProse, intFrom,
    },
  };
}

/** The gains today's reader states as `level:kind`, sorted: its cells name a class gain `C` and a general one `G`. */
function gainKindsOf(cells) {
  const out = [];
  for (const [key, cell] of Object.entries(cells ?? {})) {
    if (String(cell).includes("C")) out.push(`${parseInt(key.slice(1), 10)}:class`);
    if (String(cell).includes("G")) out.push(`${parseInt(key.slice(1), 10)}:general`);
  }
  return out.sort();
}

/** The per-fact counts a draft reports to the console. */
function tally(drafts) {
  const out = {};
  const add = (k, n = 1) => { out[k] = (out[k] ?? 0) + n; };
  for (const d of Object.values(drafts)) {
    for (const k of Object.keys(d.reads)) add(`drafted ${k}`);
    for (const k of Object.keys(d.refused)) add(`refused ${k}`);
    for (const [k, v] of Object.entries(d.parity)) if (v === false) add(`parity differs ${k}`);
    for (const [k, v] of Object.entries(d.oracle)) add(`oracle ${k} ${v}`);
    if (d.listProfs) add("drafted listProfs");
    if (d.templateProfs) add("drafted templateProfs");
    if (d.templateNames) add("drafted templateNames");
    if (d.abilitiesCells) add("drafted abilitiesCells");
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const words = args.includes("--words");
  const rest = args.filter((a) => a !== "--words");
  const book = rest.includes("--book") ? rest[rest.indexOf("--book") + 1] : null;
  const [outPath, ...named] = rest.filter((a, i) => a !== "--book" && rest[i - 1] !== "--book");
  if (!outPath || (!book && !named.length)) {
    console.error("usage: node tools/importer/draft-class-spans.mjs <out.json> [--words] (--book <id> | <entry id>...)");
    process.exit(2);
  }
  const out = path.resolve(outPath);
  const inside = path.relative(ROOT, out);
  if (inside && !inside.startsWith("..") && !path.isAbsolute(inside)) {
    console.error("refused: the output path is inside the repository; write proposals to a scratch path");
    process.exit(2);
  }
  const world = await openWorld();
  const ids = book ? [...world.entries].filter(([, e]) => e.book === book).map(([id]) => id) : named;
  const drafts = {};
  const cleavePatterns = [...new Set([...world.entries.values()].map((e) => e.cleaves?.pattern).filter(Boolean))];
  for (const id of ids) {
    const entry = world.entries.get(id);
    if (!entry) {
      console.error(`skip ${id}: not a class entry`);
      continue;
    }
    const node = await world.execute(id);
    if (!node.ok) {
      drafts[id] = { failed: node.reason ?? "not-ok" };
      continue;
    }
    drafts[id] = draftClass({ entry, node, surfaces: world.surfaces, readers: world.readers, words, cleavePatterns });
  }
  fs.writeFileSync(out, `${JSON.stringify(drafts, null, 1)}\n`);
  console.log(`${Object.keys(drafts).length} proposal(s) written`);
  for (const [k, n] of Object.entries(tally(Object.fromEntries(Object.entries(drafts).filter(([, d]) => !d.failed)))).sort()) console.log(`${n}\t${k}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
