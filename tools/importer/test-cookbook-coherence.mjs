/**
 * An extraction's page coordinates only mean something in the book they were
 * measured against. Nothing at runtime can notice when they disagree: an entry
 * is read from `entry.book` alone, the instruction set has no cross-document
 * read, and the only correctness gate is the `expect` probe on the name — which
 * keeps passing while some other field quietly reads a different book. So the
 * agreement is asserted here, over the shipped data, with no PDFs and no Foundry.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { RASTERS, REGISTRY, citeFor } from "../../scripts/importer/books.mjs";
import { materializeEffects } from "../../scripts/importer/executor.mjs";
import { kindOf } from "../../scripts/influence/racial.mjs";
import { MONSTER_TYPES } from "../../scripts/monsters/config.mjs";
import { inCropOf, isLinkRow, isRegionInput, isRegionOutput, isSceneExtraction, isZoneRow, linkBoxOnFirstStorey, outputProblems, rangesOfSection } from "../../scripts/importer/scene-binding.mjs";
import { linkEndBox } from "../../scripts/importer/stair-link.mjs";
import { regionInputProblems } from "./register-rules.mjs";
import { holds as check, passed as pass } from "../suite.mjs";

const COOKBOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "cookbook");

/** Every entry in every cookbook, tagged with the book it will be read from. */
const entries = new Map();
/** Every compiled scene row — extractions, zones and links — tagged with the book whose cookbook holds it. */
const sceneRows = new Map();
/** Each cookbook file's own entry ids, by file name. */
const idsByFile = new Map();
for (const f of fs.readdirSync(COOKBOOK).filter((n) => n.endsWith(".json") && n !== "registers.json" && n !== "index.json")) {
  const c = JSON.parse(fs.readFileSync(path.join(COOKBOOK, f), "utf8"));
  // A book cookbook names its book once at the top; a content cookbook (powers,
  // equipment, …) spans books and names one per entry.
  const fileBook = typeof c.book === "string" ? c.book : c.book?.id;
  for (const [id, e] of Object.entries(c.entries ?? {})) entries.set(id, { ...e, id, file: f, book: e.book ?? fileBook });
  for (const [id, row] of Object.entries(c.scenes ?? {})) sceneRows.set(id, { ...row, id, book: fileBook });
  idsByFile.set(f, new Set(Object.keys(c.entries ?? {})));
}
check("the shipped cookbook has entries to check", entries.size > 1000);

/* An alias is its own ability whose rules text prints under another entry, so
 * its extraction carries a pointer to the target's passage. That pointer is
 * geometry: the alias must therefore be read from the book the passage prints
 * in, not from the book that merely lists the name. When these disagreed, 31
 * Judges Journal powers carried Revised Rulebook rectangles and every one of
 * them extracted whatever the JJ happened to print at those coordinates —
 * poison tables and proficiency-throw rules under the name of a class power. */
const aliases = [...entries.values()].filter((e) => e.aliasOf);
check("the cookbook still ships aliases", aliases.length > 0);

for (const e of aliases) {
  const t = entries.get(e.aliasOf);
  check(`${e.id}: alias target ${e.aliasOf} exists`, Boolean(t));
  check(`${e.id}: is read from the book its text prints in (${t?.book}), not ${e.book}`, t?.book === e.book);
}

/* The citation is what the sheet shows a reader, and the book is what the
 * module opens to fill it. A disagreement between them is the same defect
 * wearing its user-visible face: the stub says "RR p.95" while only the JJ can
 * unlock the entry, so the seat that owns the cited book gets no text and the
 * seat that owns the other one gets the wrong text. */
const CITE_BOOK = /^([A-Za-z0-9]+)\s+p\./;
for (const e of entries.values()) {
  if (!e.cite || !e.book) continue;
  const m = CITE_BOOK.exec(e.cite);
  if (!m) continue;
  check(`${e.id}: cite "${e.cite}" names the book it is read from (${e.book})`, m[1].toLowerCase() === e.book.toLowerCase());
}

/* A citation names the PRINTED FOLIO, not the PDF page. Everything upstream
 * addresses the PDF page — that is what a reader hands the extractor — and the
 * translation happens once, in `citeFor`. Six of the seven cite composers
 * interpolated the raw page instead, so every core-book citation sent a reader
 * two pages past the entry: a proficiency printed on 109 cited 111, and the
 * class power on 314 cited 316. The offset is invisible to every other gate,
 * because nothing else in the pipeline ever converts a page number.
 *
 * The page a citation names is the page its TEXT prints on — an alias's
 * description page, where it has one, not the listing page it was found under. */
for (const e of entries.values()) {
  if (!e.cite || !e.book) continue;
  const page = e.fields?.description?.page ?? e.pages?.[0];
  if (!Number.isFinite(page)) continue;
  const expected = citeFor(e.book, page);
  check(`${e.id}: cite "${e.cite}" names the printed folio for PDF p.${page} ("${expected}")`, e.cite === expected);
}

/* The compiler keys each reference register by its `registry` field
 * (`refs[r.registry] = r`), so a source file that omits the field compiles to
 * the literal key "undefined" — a table nothing can name and the next
 * registry-less file would overwrite. The power-source matrix shipped that way
 * and was unreachable for it. */
const registers = JSON.parse(fs.readFileSync(path.join(COOKBOOK, "registers.json"), "utf8"));
for (const name of Object.keys(registers.tables ?? {})) {
  check(`register table "${name}" compiled under a real registry name`, name !== "undefined" && /^[a-z][A-Za-z]*$/.test(name));
}

/* The power-source matrix is also the printed-name alias index: a class or race
 * spread names a power in its own short form ("Hardy") while the definition
 * carries the full one (`def.power.hardyPeople`), so a rung that resolves by
 * name alone can never find it. Every ref it points at must be a real entry,
 * or the alias resolves to a definition the cookbook cannot open. */
const sourceRows = Object.values(registers.tables?.powerSource ?? {}).flat();
check("the power-source matrix ships rows", sourceRows.length > 0);
for (const row of sourceRows) {
  if (!row?.ref?.startsWith("def.")) continue;
  check(`powerSource "${row.name}": ref ${row.ref} is a shipped entry`, entries.has(row.ref));
}

/* The racial rungs the class builder writes name their powers this way, and
 * two of them ("Dwarf Tongues", "Elf Tongues") are the name of no definition
 * at all. Losing these is silent: the rung keeps its note and simply grants
 * nothing. */
const printedNames = new Map();
const ambiguousNames = new Set();
for (const row of sourceRows) {
  const key = String(row?.name ?? "").toLowerCase().replaceAll(/[^a-z0-9]/g, "");
  if (!key || !row.ref) continue;
  if (printedNames.has(key) && printedNames.get(key) !== row.ref) ambiguousNames.add(key);
  else printedNames.set(key, row.ref);
}
for (const key of ambiguousNames) printedNames.delete(key);
for (const printed of ["Hardy", "Dwarf Tongues", "Elf Tongues", "Sensitivity to Rock and Stone", "Animal Friendship", "Attunement to Nature", "Connection to Nature"]) {
  const key = printed.toLowerCase().replaceAll(/[^a-z0-9]/g, "");
  check(`racial power "${printed}" resolves through the power-source register`, printedNames.has(key));
}

/* --- printed surfaces resolve to exactly one definition, on every path --- */

// The list path and the cell path read one index, so a template cell and the
// class's own list cannot resolve one collision to a POWER and a PROFICIENCY.
// This asserts the shipped data yields one answer per printed surface, and
// that every authored alias points somewhere.
const { abilitySurfaceIndex } = await import("../../scripts/importer/importing.mjs");
const { byKey, menu } = abilitySurfaceIndex([...entries].map(([id, e]) => [id, e]));

let disagreements = 0;
for (const [key, hit] of byKey) {
  const row = menu.find((m) => String(m.surface).toLowerCase().replaceAll(/[^a-z0-9]/g, "") === key);
  if (row && row.ref !== hit.ref) disagreements++;
}
check("the class-list path and the cell path agree about every printed surface", disagreements === 0);

const aliased = [...entries.values()].filter((e) => e.aliases?.length);
check("the shipped cookbook carries authored aliases at all", aliased.length > 0);
for (const e of aliased) {
  for (const a of e.aliases) {
    const hit = byKey.get(String(a).toLowerCase().replaceAll(/[^a-z0-9]/g, ""));
    check(`alias "${a}" resolves to ${e.id}`, hit?.ref === e.id);
  }
}

// A collision is allowed — the books really do print one name for two things —
// but it must resolve to a proficiency where one is among the candidates, which
// is what the printed lists mean by the name far more often than not.
for (const [key, hit] of byKey) {
  if (!hit.ambiguous) continue;
  const ids = menu.filter((m) => String(m.surface).toLowerCase().replaceAll(/[^a-z0-9]/g, "") === key);
  if (!ids.length) continue;
  check(`the collision on "${key}" resolves deterministically`, typeof hit.ref === "string" && hit.ref.length > 0);
}

/* --- a zone lies over a real map, from its own book --- */

// A zone is compiled in its own book's cookbook but names an extraction that may be
// any book's, so no single compile can see both halves. Its list must be its
// own book's, and its outline is page points of the target's page, so every
// point must fall inside the target's crop or the region is drawn off the map.
const zones = [...sceneRows.values()].filter(isZoneRow);
for (const z of zones) {
  const target = sceneRows.get(z.zone.scene);
  check(`${z.id}: zone lies over ${z.zone.scene}, a compiled scene extraction`, isSceneExtraction(target));
  if (z.zone.table !== undefined) {
    const t = entries.get(z.zone.table);
    check(`${z.id}: its list ${z.zone.table} is a roll table of its own book (${z.book})`, t?.kind === "kind.rolltable" && t.book === z.book);
  }
  const crop = target?.scene?.crop;
  const ring = z.zone.outline ?? [];
  const outside = [];
  const inCrop = crop ? inCropOf(crop) : null;
  for (let i = 0; crop && i + 1 < ring.length; i += 2) {
    const [x, y] = [ring[i], ring[i + 1]];
    if (!inCrop(x, y)) outside.push(`(${x}, ${y})`);
  }
  check(`${z.id}: every outline point lies inside ${z.zone.scene}'s crop${outside.length ? ` — not ${outside.slice(0, 3).join(", ")}` : ""}`, Boolean(crop) && outside.length === 0);
}

/* --- a link's every end stands on a real map's storey --- */

// A link is compiled in its own book but its ends name any book's extractions, so
// only the shipped cookbooks together can say each end is an extraction, its level
// one of that extraction's storeys and its box on that storey's picture.
const links = [...sceneRows.values()].filter(isLinkRow);
for (const l of links) {
  for (const [i, end] of l.link.ends.entries()) {
    const target = sceneRows.get(end.scene);
    check(`${l.id}: end ${i} stands on ${end.scene}, a compiled scene extraction`, isSceneExtraction(target));
    const extraction = target?.scene;
    const level = end.level ?? 0;
    const storeys = 1 + (extraction?.levels?.length ?? 0);
    check(`${l.id}: end ${i}'s level ${level} is one of ${end.scene}'s ${storeys} storey(s)`, Number.isInteger(level) && level >= 0 && level < storeys);
    const onFirst = extraction ? linkBoxOnFirstStorey(linkEndBox(end), extraction, level) : null;
    const inCrop = extraction?.crop ? inCropOf(extraction.crop) : null;
    check(`${l.id}: end ${i}'s box lies on ${end.scene}'s storey ${level}`, Boolean(onFirst) && inCrop(onFirst.x0, onFirst.y0) && inCrop(onFirst.x1, onFirst.y1));
  }
}

/* --- a region's output is laid from real pictures, across the books --- */

// An output (a `frame`, no `crop`, no page picture of its own) is compiled in
// one book and named by the pictures of several, so no single compile sees the
// whole. Every picture it shows is a compiled extraction naming it (or one of
// its own picture files), every picture naming it is shown, and each lies on
// its lattice and frame (`regionInputProblems`, over the compiled rows).
const outputs = [...sceneRows.values()].filter((r) => isRegionOutput(r.scene));
check("the shipped cookbook has a region output", outputs.length > 0);
for (const o of outputs) {
  check(`${o.id}: an output holds its own shape (a frame, no crop, no page)`, outputProblems(o.scene, RASTERS).length === 0 && !isSceneExtraction(o) && o.scene.page === undefined);
  const keys = new Set((o.scene.rasters ?? []).map((r) => r.key));
  for (const id of o.scene.show) {
    const row = sceneRows.get(id);
    check(`${o.id}: shows ${id}, a compiled extraction that names it or one of its picture files`, keys.has(id) || (isSceneExtraction(row) && row.scene.inputOf === o.id));
  }
}
for (const r of sceneRows.values()) {
  if (!isRegionInput(r.scene)) continue;
  const o = sceneRows.get(r.scene.inputOf);
  check(`${r.id}: names ${r.scene.inputOf}, a compiled region output that shows it`, isRegionOutput(o?.scene) && o.scene.show.includes(r.id));
}
const regionRows = new Map([...entries, ...sceneRows]);
for (const problem of regionInputProblems(regionRows, RASTERS, REGISTRY)) check(`region pictures: ${problem}`, false);
check("the compiled region pictures lie on their output's lattice and frame", true);

/* --- a revision points into the book its id names --- */

// `meta.revisedBy` sends an import to a later printing of the same creature,
// and the importer defers only while the book its id's prefix names is open
// (`deferTarget`): an id that book's cookbook does not hold is a deferral the
// seat that owns the book is promised and never gets.
for (const e of entries.values()) {
  const to = e.meta?.revisedBy;
  if (to === undefined) continue;
  const file = `${String(to).split(".", 1)[0]}.json`;
  check(`${e.id}: revisedBy ${to} is an entry of ${file}`, idsByFile.get(file)?.has(to) === true);
}

/* --- a roll table's rows are die bands, its details follow their row --- */

// The binding turns each `r<band>` section into result ranges and drops any
// other, so a row under a different label vanishes from the table. A detail
// paragraph explains the row it follows, which must be its own: the compiler
// appends each block after its row's paragraphs, and one under another row's
// label would read as that row's text. An empty row is a row, never a detail.
const BAND = /^r\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/;
// The books whose lists were each read against their pages and leave no face out.
const WHOLE_LISTS = new Set(["oys", "jj", "le"]);
for (const e of entries.values()) {
  if (e.kind !== "kind.rolltable") continue;
  /** @type {{section?: string, detail?: boolean, empty?: boolean}[]} */
  const paras = e.fields?.rows?.paras ?? e.fields?.rows?.then?.paras ?? [];
  check(`${e.id}: every row paragraph carries a die-band section`, paras.every((p) => BAND.test(p.section ?? "")));
  const faces = [...new Set(paras.map((p) => p.section))].flatMap(rangesOfSection).sort((a, b) => a.from - b.from);
  const broken = faces.filter((f, i) => f.from < 1 || f.to < f.from || (i > 0 && (f.from <= faces[i - 1].to || (WHOLE_LISTS.has(e.book) && f.from !== faces[i - 1].to + 1))));
  check(`${e.id}: no face is thrown twice or left out${broken.length ? ` — at ${broken[0].from}-${broken[0].to}` : ""}`, faces.length > 0 && broken.length === 0);
  let row = null;
  const stray = [];
  for (const p of paras) {
    if (p.detail === true) {
      if (p.section !== row || p.empty) stray.push(p.section);
    } else row = p.section;
  }
  check(`${e.id}: every detail paragraph follows its own row${stray.length ? ` — not ${stray.slice(0, 3).join(", ")}` : ""}`, stray.length === 0);
  check(`${e.id}: empty and detail marks are only ever true`, paras.every((p) => p.empty !== false && p.detail !== false));
}

/* --- a monster's description never reads the spoils block --- */

// The spoils box and the description's paragraph boxes both read the prose
// column, and a box that runs to the foot of the column takes whatever prints
// below the Spoils list: a prepared lair or encounter, a notes block. A section
// label below Spoils ends the spoils box, so no description paragraph box may
// overlap it, and an encounter or lair paragraph in the spoils' own column
// sits below it.
const boxesOverlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const monsters = [...entries.values()].filter((e) => e.kind === "kind.monster" && e.fields?.spoils?.box);
check("the shipped cookbook has monsters with a spoils block", monsters.length > 0);
for (const e of monsters) {
  const sp = e.fields.spoils;
  const descPage = e.fields.description?.page;
  const onSpoilsPage = (e.fields.description?.paras ?? []).filter((p) => (p.page ?? descPage) === sp.page && p.box);
  const overlapping = onSpoilsPage.filter((p) => boxesOverlap(p.box, sp.box));
  check(`${e.id}: no description paragraph box overlaps the spoils box${overlapping.length ? ` — ${overlapping.length} do` : ""}`, overlapping.length === 0);
  const above = onSpoilsPage.filter(
    (p) => (p.section === "encounter" || p.section === "lair") && p.box.x0 < sp.box.x1 && sp.box.x0 < p.box.x1 && p.box.y0 < sp.box.y1,
  );
  check(`${e.id}: every encounter or lair paragraph sharing the spoils column sits below the spoils box${above.length ? ` — ${above.length} do not` : ""}`, above.length === 0);
}

/* A place two books print keeps the earlier printing's `meta.unique`
 * paragraphs, by ordinal, out of what its description op writes. One box
 * writes at most one paragraph (a continued box joins the one before), so an
 * ordinal above the op's box count names a paragraph no import can write:
 * `keepParagraphs` skips it and the block comes out shorter than the reviewer's
 * list says. A recompile that cuts the op's boxes leaves the list behind
 * unless this refuses it. */
const pairs = [...entries.values()].filter((e) => e.meta?.sameAs && Array.isArray(e.meta.unique));
check("the shipped cookbook pairs places", pairs.length > 0);
for (const e of pairs) {
  const boxes = e.fields?.description?.paras?.length ?? 0;
  const over = e.meta.unique.filter((n) => n > boxes);
  check(`${e.id}: every meta.unique ordinal is a paragraph its description can write (${boxes} box(es))${over.length ? ` — ${over.join(", ")} cannot` : ""}`, over.length === 0);
}

/* A picture a book gives a person stands for one it ships, its head on the page the whole is cut from and inside it. */
/** @typedef {{x0: number, y0: number, x1: number, y1: number}} Crop */
for (const { portraits = {} } of /** @type {{portraits?: Record<string, {crop?: Crop, box?: {x: number, y: number, w: number, h: number}, head?: Crop}>}[]} */ ([...entries.values()])) {
  for (const [id, { crop, box = { x: 0, y: 0, w: 0, h: 0 }, head }] of Object.entries(portraits)) {
    const whole = crop ?? { x0: box.x, y0: box.y, x1: box.x + box.w, y1: box.y + box.h };
    const within = !head || (head.x0 >= whole.x0 - 1 && head.y0 >= whole.y0 - 1 && head.x1 <= whole.x1 + 1 && head.y1 <= whole.y1 + 1 && head.x0 < head.x1 && head.y0 < head.y1);
    check(`${id}: is an entry, and its head lies in its picture`, entries.has(id) && within);
  }
}

/* Who an offer of a place's menu is about is an entry, named for a row the menu reads. */
for (const [at, { lodging, fields = {} }] of /** @type {Map<string, {lodging?: {people?: Record<string, string>}, fields?: Record<string, {paras?: {section?: string}[]}>}>} */ (entries)) {
  const sections = new Set((fields["menu.name"]?.paras ?? []).map(({ section }) => section));
  for (const [section, id] of Object.entries(lodging?.people ?? {})) check(`${at}: ${section} of its menu is about ${id}`, entries.has(id) && sections.has(section));
}

/* A row of a table that stands for somebody, or for the table that says who, names an entry. */
for (const [at, { stands = {}, fields = {} }] of /** @type {Map<string, {stands?: Record<string, string>, fields?: Record<string, {paras?: {section?: string}[]}>}>} */ (entries)) {
  for (const [from, id] of Object.entries(stands)) check(`${at}: row ${from} stands for ${id}`, entries.has(id) && Boolean(fields["rows"]?.paras?.some(({ section }) => section === `r${from}`)));
}

const printed = /** @type {Map<string, {fields: {description: {paras: unknown[]}}}>} */ (entries);
/* Whoever a place's secrets name is an entry, and so is each passage they are worded by; a deed offered with a row of a fire's table names one of the list. */
for (const [at, { secrets, offers = {}, tracker, fields = {} }] of /** @type {Map<string, {secrets?: import("../../scripts/importer/importing/place-secrets.mjs").SecretsRow, offers?: Record<string, string>, tracker?: import("../../scripts/importer/importing/place-secrets.mjs").TrackerRow, fields?: Record<string, {paras?: {section?: string}[]}>}>} */ (entries)) {
  const { wake, returns = [], ways = [] } = secrets ?? {};
  const phrases = [...ways.flatMap(({ from, to, how }) => [from, to, how]), ...(tracker ? [tracker.label] : [])];
  for (const id of [...(wake ? [wake] : []), ...returns, ...ways.flatMap(({ toPlace }) => toPlace ?? [])]) check(`${at}: its secrets name ${id}`, entries.has(id));
  for (const { entry, para } of phrases) check(`${at}: paragraph ${para} of ${entry} is printed`, Boolean(printed.get(entry)?.fields.description.paras[para]));
  for (const [row, when] of Object.entries(offers)) check(`${at}: ${row} is offered ${when}`, /^(?:any|fire|week|(?:cause|blame)\.\d+)$/u.test(when) && Boolean(fields["deeds.value"]?.paras?.some(({ section }) => section === row)));
}

/* A slayer proficiency's bonus is scoped by `vsKinds` and sized off the page. */
{
  const MONSTER_KIND = (token) => Boolean(MONSTER_TYPES[token]) || kindOf({ type: "monster", name: token }).categories.has(token);
  const CHARACTER_KIND = (token) => kindOf({ type: "character", system: { details: { class: token } } }).categories.has(token);
  for (const id of ["def.prof.goblinSlaying", "def.prof.kinSlaying", "def.prof.verminSlaying"]) {
    const specs = entries.get(id)?.fields?.effects?.specs ?? [];
    const scoped = specs.filter((s) => s.type === "modifier" && s.vsKinds?.length);
    check(`${id}: carries a scoped modifier extraction`, scoped.length > 0);
    for (const s of scoped) {
      check(`${id}: the ${s.target} modifier reads its size off the page`, Boolean(s.from?.pattern) && !("value" in s));
      check(
        `${id}: every kind the ${s.target} modifier is scoped to is one a target is typed by`,
        s.vsKinds.every((token) => MONSTER_KIND(token) || CHARACTER_KIND(token)),
      );
    }
  }
  const goblin = entries.get("def.prof.goblinSlaying").fields.effects.specs[0];
  const prose = ["The character gets +4 on attack throws against wombats and the like. At level 5, this bonus rises to +6, and at level 9 it rises to +8."];
  const [ladder] = materializeEffects([goblin], prose);
  check(
    "a ladder extraction reads every step off the prose",
    JSON.stringify(ladder?.value?.breakpoints) === JSON.stringify([{ atLevel: 1, value: 4 }, { atLevel: 5, value: 6 }, { atLevel: 9, value: 8 }]),
  );
  check("and keeps its scope", ladder.vsKinds.length === goblin.vsKinds.length && ladder.target === "attackThrow");
}

console.log(`\ntest-cookbook-coherence: all ${pass} checks passed`);
