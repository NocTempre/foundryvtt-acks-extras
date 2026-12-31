/**
 * Cookbook acceptance gate: execute the compiled cookbook through the
 * SHIPPING dumb executor (scripts/importer/executor.mjs) against the LOCAL reference
 * PDFs, and check:
 *   - expect integrity per entry (anchor found where instructed);
 *   - every `heading` with a `hash` reads back to it on the reference copy
 *     (the executor does not compare one);
 *   - values/prose/attacks/spoils/art materialize (word counts + key numbers
 *     as diagnostics — never passages);
 *   - referential integrity (every emitted ref exists in registers.nodes;
 *     definition nodes with empty pages -> warning);
 *   - unknown-token report (lookup misses = promotion candidates);
 *   - per-page line-coverage residue: body items claimed by no instruction
 *     (goal: zero) and cross-entry double-claims.
 *   - scene extractions: the baked image placement is still on the page, and the
 *     extraction still holds over the entries compiled beside it.
 *   - picture extractions: every correction's `hits` recounted on a LIVE read of
 *     the page's picture (the OCR engine; about three minutes for a book's
 *     nine pages). `VERIFY_NO_OCR=1` leaves every entry that reads a picture,
 *     and the recount, out.
 *
 * Failures (exit 1): expect mismatch, empty description, zero stats fields.
 * Warnings: stubs, misses, residue.
 *
 * Usage: node tools/importer/verify-cookbook.mjs [book] [pageStart] [pageEnd]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openBook, pageArtPlacements, pageItems } from "../../scripts/importer/extract.mjs";
import { placementMatches, extractionContext, extractionProblems, isRegionOutput, outputProblems } from "../../scripts/importer/scene-binding.mjs";
import { unlined, unstatedProfs } from "../../scripts/importer/transforms/line-figures.mjs";
import { executeEntry } from "../../scripts/importer/executor.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { cutText, cutsIn } from "../../scripts/importer/faction-binding.mjs";
import { figureSpanProblems, statCellProblems, statedFiguresProblems, figureTexts, probeOf, FIGURE_FIELDS, descriptionText } from "../../scripts/importer/text-spans.mjs";
import { closePictureReads, pictureReadFor } from "../../scripts/importer/picture-text.mjs";
import { RASTERS, fingerprintWarning } from "../../scripts/importer/books.mjs";
import { FILES, COMMUNITY_FILES, isRoomRow } from "./reference-lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COOKBOOK = path.join(HERE, "..", "..", "cookbook");

const [bookArg, startArg, endArg] = process.argv.slice(2);
const start = startArg ? parseInt(startArg, 10) : 0;
const end = endArg ? parseInt(endArg, 10) : Infinity;

const registers = JSON.parse(fs.readFileSync(path.join(COOKBOOK, "registers.json"), "utf8"));
// Book cookbooks only: index.json and the content-type cookbooks (equipment,
// powers, …) have no `book` fingerprint and no page-anchored composites.
const bookFiles = fs.readdirSync(COOKBOOK).filter((f) => f.endsWith(".json") && f !== "registers.json" && f !== "index.json");

// Composite ids across EVERY book cookbook: a creature-table ref may point at
// another book's entry (the defer-to-ACKS-II rule sends ax2 rooms to mm.*).
const knownComposites = new Set();
for (const f of bookFiles) {
  const c = JSON.parse(fs.readFileSync(path.join(COOKBOOK, f), "utf8"));
  if (c.book) for (const id of Object.keys(c.entries ?? {})) knownComposites.add(id);
}

let failures = 0;
let warnings = 0;
let headingsProved = 0;
const promo = new Map(); // "table:token" -> count

const wordsOf = (paras) => (paras ?? []).reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);

/**
 * The `hash` headings of an entry (an `ocr` instruction's `then` included) that
 * do not read back to their key. Each is read again with `names` set, which
 * hands on the whole title of a header that names nothing too.
 * @returns {Promise<{field: string, read: string}[]>}
 */
async function headingMisses(doc, cb, registers, id, opts) {
  const misses = [];
  for (const [field, instr] of Object.entries(cb.entries[id].fields ?? {})) {
    const heading = instr.op === "ocr" ? instr.then : instr;
    if (heading?.op !== "heading" || !heading.hash || opts.skipOps.includes(instr.op)) continue;
    const named = { ...heading, names: true };
    const only = { [field]: instr.op === "ocr" ? { ...instr, then: named } : named };
    const probe = { schema: cb.schema, pictures: cb.pictures, entries: { [id]: { fields: only } } };
    const read = (await executeEntry(doc, probe, registers, id, opts)).fields[field]?.title ?? "";
    if (printKey(read) === heading.hash) headingsProved++;
    else misses.push({ field, read: read.slice(0, 60) });
  }
  return misses;
}

// How a book restated for ACKS II prints the game it was first written for: its check numbers, stat line and core book.
/** @type {Record<string, RegExp|undefined>} */
const OTHER_GAME = { oys: /\bDC ?\d|\bADV on\b|\bLV ?\d|\bMV (?:near|close|far|double)|\bCR\W{1,2}pg\b|\bShadowdark (?:RPG|core)/iu };

/**
 * Where an entry's texts still read as the other game's, by field and paragraph.
 * @type {(book: string, fields: Record<string, unknown>) => string[]}
 */
const otherGame = (book, fields) => Object.entries(fields).flatMap(([field, value]) => (Array.isArray(value) ? /** @type {({text?: string}|null)[]} */ (value) : [])
  .flatMap((para, i) => (OTHER_GAME[book]?.test(para?.text ?? "") ? [`${field}[${i}]`] : [])));

/** Every ref emitted anywhere in a value tree must resolve in registers.nodes. */
function checkRefs(value, entryId, path0) {
  if (value == null) return;
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkRefs(v, entryId, `${path0}[${i}]`));
    return;
  }
  if (typeof value !== "object") return;
  if (value.ref && !value.ref.startsWith("def.")) {
    // Composite ref (creature table): resolves against cookbook entries.
    if (!knownComposites.has(value.ref)) {
      console.log(`FK   ${entryId}: ${path0} -> ${value.ref} MISSING from every book cookbook`);
      failures++;
    }
  } else if (value.ref) {
    const node = registers.nodes[value.ref];
    if (!node) {
      console.log(`FK   ${entryId}: ${path0} -> ${value.ref} MISSING from registers.nodes`);
      failures++;
    } else {
      const ed = Object.values(node.editions ?? {});
      if (node.role === "definition" && ed.every((e) => !(e.pages ?? []).length)) {
        console.log(`STUB ${entryId}: ${path0} -> ${value.ref} has no defining pages yet (warning)`);
        warnings++;
      }
    }
  }
  for (const [k, v] of Object.entries(value)) if (k !== "ref") checkRefs(v, entryId, `${path0}.${k}`);
}

for (const file of bookFiles) {
  const cb = JSON.parse(fs.readFileSync(path.join(COOKBOOK, file), "utf8"));
  if (!cb.book) continue; // content-type cookbook — verified by its own tooling
  const bookId = cb.book.id;
  if (bookArg && bookId !== bookArg) continue;
  const pdf = FILES[bookId] ?? COMMUNITY_FILES[bookId];
  if (!pdf || !fs.existsSync(pdf)) {
    console.log(`SKIP book ${bookId}: reference PDF not found`);
    continue;
  }
  const { doc, numPages, title } = await openBook(fs.readFileSync(pdf), { book: bookId });
  const fw = fingerprintWarning(bookId, numPages, title);
  console.log(`book ${bookId}: ${numPages}pp "${title}"${fw ? ` — WARN ${fw}` : " — fingerprint OK"}`);

  const claimedAll = new Map(); // text item -> "entryId.field" (items are unique per cached page)
  const claimedBy = new Map(); // text item -> entryId, for the kinds that may share one
  const pageCache = new Map();

  // An entry that reads a picture is left out whole with the engine off: its
  // name would read as missing, which is a failure and not a skip.
  const readsPicture = (id) => Object.values(cb.entries[id].fields ?? {}).some((instr) => instr.op === "ocr");
  const ids = Object.keys(cb.entries).filter((id) => {
    const p = cb.entries[id].pages[0];
    return p >= start && p <= end && !(process.env.VERIFY_NO_OCR && readsPicture(id));
  });

  const skipOps = [...(process.env.VERIFY_NO_ART ? ["art"] : []), ...(process.env.VERIFY_NO_OCR ? ["ocr"] : [])];
  for (const id of ids) {
    const res = await executeEntry(doc, cb, registers, id, { trackClaims: true, pageCache, skipOps });
    const f = res.fields;

    // A creature's `statCells` is proved again against the stat block and description the shipped executor reads back.
    const cells = cb.entries[id].statCells;
    if (cells !== undefined) {
      const problems = statCellProblems(cells, f.stats ?? {}, descriptionText(f.description));
      for (const problem of problems) console.log(`FAIL ${id}: ${problem}`);
      if (problems.length) failures++;
    }

    for (const at of otherGame(bookId, f)) {
      console.log(`FAIL ${id}: ${at} reads a figure of the book's other game`);
      failures++;
    }

    // Merge claims; flag cross-entry double-claims.
    for (const [item, field] of res.claims ?? []) {
      const prev = claimedAll.get(item);
      // An organisation is a run-in inside running prose: the paragraph that
      // introduces two of them is rightly the text of both, and one named after
      // its seat reads the heading the seat's own entry reads.
      // A domain row reads the heading and the two figures its market record
      // reads too: the one page is two rows' by design, and a domain row shares
      // with nothing but its market record.
      const kindOfClaim = new Set([cb.entries[id].kind, cb.entries[claimedBy.get(item)]?.kind]);
      const shared = kindOfClaim.has("kind.organisation")
        || (kindOfClaim.has("kind.domainRecord") && kindOfClaim.has("kind.marketRecord"));
      if (prev && !prev.startsWith(`${id}.`) && !shared) {
        console.log(`DUP  item claimed by both ${prev} and ${id}.${field}`);
        warnings++;
      }
      claimedAll.set(item, `${id}.${field}`);
      claimedBy.set(item, id);
    }

    for (const m of res.misses) {
      if (m.table && m.token) promo.set(`${m.table}:${m.token}`, (promo.get(`${m.table}:${m.token}`) ?? 0) + 1);
      else if (m.error) {
        console.log(`ERR  ${id}.${m.field}: ${m.error}`);
        failures++;
      }
    }

    const row = /** @type {{kind: string, organisation?: object}} */ (cb.entries[id]);
    const { kind, organisation } = row;
    /** @type {Parameters<typeof unstatedProfs>} */
    const asked = [id, row, f];
    const unstated = unstatedProfs(...asked);
    for (const key of unstated) console.log(`FAIL ${id}: lines ${key} prints proficiencies no row states`);
    failures += unstated.length;
    const words = wordsOf(f.description);
    const statCount = Object.values(f.stats ?? {}).filter(
      (v) => v === 0 || (Boolean(v) && (typeof v !== "object" || Object.keys(v).length) && v !== ""),
    ).length;
    // A name the cookbook does not carry has to come back READ, not merely
    // checked: a heading that passed and handed on no words would name the
    // document after its neutral label. A header proved without naming
    // (`names: false`) leaves the row's own name standing.
    const nameField = cb.entries[id].fields?.name;
    const nameOp = nameField?.op === "ocr" ? nameField.then : nameField;
    const nameOk = f.name?.ok && (nameOp?.op !== "heading" || nameOp.names === false || Boolean(String(f.name?.title ?? "").trim()));
    // Pass criteria are KIND-shaped: a location is prose, an npc is a parsed
    // statline, a rolltable is rows; only monster kinds owe a stat block.
    const rows = Array.isArray(f.rows) ? f.rows : [];
    const sl = f.statline;
    const slOk = Boolean(sl && (sl.class || sl.hp != null || sl.ac != null));
    const fail = (detail) => {
      console.log(`FAIL ${id}: expect=${nameOk ? "ok" : `MISMATCH(${f.name?.found ?? "none"})`} ${detail}`);
      failures++;
    };
    const unproved = await headingMisses(doc, cb, registers, id, { pageCache, skipOps });
    if (unproved.length) {
      for (const m of unproved) console.log(`FAIL ${id}: ${m.field}=HASH-MISMATCH(${m.read || "none"})`);
      failures++;
      continue;
    }
    if (kind === "kind.location") {
      // A key space may print no prose of its own: its heading is followed at once by its first key.
      // One room of a shared entry prints none either: the text is the entry's.
      const isBare = Object.entries(cb.entries).some(([at, e]) => (at === id ? isRoomRow(e) : e.meta?.space === id));
      if (!nameOk || (!words && !isBare)) {
        fail(`descWords=${words}`);
        continue;
      }
      checkRefs(f, id, "");
      const creatures = Object.values(f.creatures ?? {});
      const cStr = creatures.length
        ? ` creatures=[${creatures.map((c) => `${c?.text ?? "?"}${c?.ref ? `->${c.ref}` : ""}`).join(", ")}]`
        : "";
      console.log(`OK   ${id}: ${f.description?.length ?? 0} paras/${words}w${cStr}`);
      continue;
    }
    if (kind === "kind.organisation") {
      // An organisation is a name read off the page and the paragraph that
      // introduces it; who it seats, holds and rosters is ids, checked by lint.
      const { members = [] } = /** @type {{members?: {count?: string}[]}} */ (organisation);
      const read = /** @type {Record<string, unknown>} */ (f);
      const cuts = cutsIn(organisation);
      const lost = cuts.filter((cut) => !cutText({ fields: read }, cut)).length + members.filter((m) => m.count && !Number.isInteger(read[m.count])).length;
      if (!nameOk || !f.name?.title || f.anchor?.ok === false || !words || lost) {
        fail(`descWords=${words} anchor=${f.anchor ? (f.anchor.ok ? "ok" : "MISMATCH") : "none"} cutsLost=${lost}`);
        continue;
      }
      console.log(`OK   ${id}: ${f.description.length} paras/${words}w`);
      continue;
    }
    if (unlined(id) || kind === "kind.prose" || kind === "kind.adventureItem" || kind === "kind.door" || kind === "kind.magicItem") {
      // A passage, a person the book gives no block and a book's item are a name
      // and the paragraphs under it; none carries stats. A magic item also reports which of its header
      // figures its locators found, by field name; a missing one is not a
      // failure, since an entry may print none. Residue is a warning here, so
      // read it off the RESIDUE lines, not the exit code.
      if (!nameOk || !words) {
        fail(`descWords=${words}`);
        continue;
      }
      const located = kind === "kind.magicItem" ? ` located=[${(f.values ?? []).map((v) => v.field).join(",")}]` : "";
      console.log(`OK   ${id}: ${f.description.length} paras/${words}w${located}`);
      continue;
    }
    // A pregen's block is an NPC's statline, read the same way.
    if (kind === "kind.npc" || kind === "kind.pregen") {
      if (!nameOk || !slOk) {
        fail(`statline=${sl ? Object.keys(sl).join(",") : "none"} descWords=${words}`);
        continue;
      }
      checkRefs(f, id, "");
      console.log(
        `OK   ${id}: ${f.description?.length ?? 0} paras/${words}w `
        + `${sl.class ? `${sl.class.name} ${sl.class.level}` : "creature"} ac=${sl.ac} hp=${sl.hp} `
        + `${sl.abilities ? `abil=${Object.keys(sl.abilities).length}` : ""}${sl.proficiencies ? ` profs=${sl.proficiencies.length}` : ""}${sl.equipment ? " equip" : ""}`,
      );
      continue;
    }
    if (kind === "kind.settingTable") {
      // A setting table is pairs: every row needs its label and every label its
      // row, so the two lists must be the same length and both non-empty.
      const labels = Array.isArray(f.labels) ? f.labels : [];
      if (!nameOk || !rows.length || labels.length !== rows.length) {
        fail(`labels=${labels.length} rows=${rows.length}`);
        continue;
      }
      console.log(`OK   ${id}: ${rows.length} row(s)/${wordsOf(rows)}w`);
      continue;
    }
    if (kind === "kind.rolltable") {
      if (!nameOk || !rows.length) {
        fail(`rows=${rows.length}`);
        continue;
      }
      checkRefs(f, id, "");
      const ranges = rows.map((r) => (r.section ?? "").replace(/^r/, ""));
      console.log(`OK   ${id}: ${rows.length} row-paras roll=${f.roll ?? "(derive)"} ranges=${ranges[0]}..${ranges.at(-1)} descWords=${words}`);
      continue;
    }
    if (kind === "kind.monsterTemplate") {
      // A template has NO stat block on purpose ("varies by rank/age/tier") —
      // its mechanics are the grids. Pass = anchor + prose + every grid rows.
      const grids = Object.entries(f.grids ?? {});
      const bad = grids.filter(([, g]) => !g?.rows?.length).map(([n]) => n);
      if (!nameOk || !words || !grids.length || bad.length) {
        fail(`descWords=${words} grids=${grids.length}${bad.length ? ` empty=[${bad.join(",")}]` : ""}`);
        continue;
      }
      console.log(
        `OK   ${id}: ${f.description.length} paras/${words}w `
        + `grids[${grids.map(([n, g]) => `${n}:${g.rows.length}`).join(" ")}]`,
      );
      continue;
    }
    // The three grid-and-value kinds read no prose at all: a demand grid is
    // rows, a domain record is its heading and two figures, and a strength
    // grid is its heading and the level rows the binder counts.
    if (kind === "kind.marketGrid") {
      const g = f.grids?.markets;
      if (!nameOk || !g?.rows?.length) {
        fail(`markets rows=${g?.rows?.length ?? 0}`);
        continue;
      }
      console.log(`OK   ${id}: ${g.rows.length} market row(s), ${Object.keys(g.header ?? {}).length} header(s)`);
      continue;
    }
    const { figureSpans, meta: { listed = false } = {} } = /** @type {{figureSpans?: Record<string, import("../../scripts/importer/text-spans.mjs").FigureSpan>, meta?: {listed?: boolean}}} */ (row);
    if (figureSpans) {
      const lines = /** @type {Record<string, {text: string}[]|undefined>} */ (f);
      const problems = Object.entries(figureSpans).flatMap(([figure, span]) => figureSpanProblems(lines[figure]?.[0]?.text ?? "", span, figure));
      if (problems.length) fail(problems.join("; "));
      else console.log(`OK   ${id}: the sentence's figures read`);
      continue;
    }
    if (kind === "kind.marketRecord") {
      const families = f.families;
      const marketClass = f.marketClass;
      if (!nameOk || families == null || families === "" || (!listed && (marketClass == null || marketClass === ""))) {
        fail(`families=${families ?? "none"} marketClass=${marketClass ?? "none"}`);
        continue;
      }
      console.log(`OK   ${id}: heading read, families and market class parsed`);
      continue;
    }
    if (kind === "kind.domainRecord") {
      // A domain record is its heading and its grids; the facts and counts
      // blocks are the two every page prints, and a grid the row authors that
      // read no row is a box that slid off its page.
      const authored = Object.keys(cb.entries[id].fields ?? {}).filter((k) => k.startsWith("grids.")).map((k) => k.slice(6));
      const empty = authored.filter((n) => !f.grids?.[n]?.rows?.length);
      const facts = f.grids?.facts?.rows?.length ?? 0;
      const counts = f.grids?.counts?.rows?.length ?? 0;
      if (!nameOk || !f.name?.title || !facts || !counts || empty.length) {
        fail(`facts=${facts} counts=${counts}${empty.length ? ` empty=[${empty.join(",")}]` : ""}`);
        continue;
      }
      console.log(`OK   ${id}: heading read, ${authored.length} grid(s) read (facts ${facts}, counts ${counts})`);
      continue;
    }
    if (kind === "kind.strengthGrid") {
      const g = f.grids?.strength;
      const levels = (g?.rows ?? []).filter((r) => /^\d+(?:st|nd|rd|th)$/iu.test(String(r?.label ?? "").trim())).length;
      const total = (g?.rows ?? []).some((r) => /^total$/iu.test(String(r?.label ?? "").trim()));
      if (!nameOk || !levels || !total) {
        fail(`strength levels=${levels} total=${total ? "ok" : "MISSING"}`);
        continue;
      }
      console.log(`OK   ${id}: ${levels} level row(s) + total, ${Object.keys(g.header ?? {}).length} column(s)`);
      continue;
    }
    if (kind === "kind.classTable") {
      // A class table is its header proof and one grid row per authored band.
      const bands = cb.entries[id].fields?.rows?.then?.rowBands?.length ?? 0;
      const read = f.rows?.rows?.length ?? 0;
      if (!nameOk || !bands || read !== bands) {
        fail(`rows=${read} bands=${bands}`);
        continue;
      }
      console.log(`OK   ${id}: header proved, ${read} row(s) read`);
      continue;
    }
    if (!nameOk || !words || !statCount) {
      fail(`descWords=${words} stats=${statCount}`);
      continue;
    }
    checkRefs(f, id, "");
    const atk = f.attacks;
    const atkStr = atk
      ? `atk[${(atk.modes ?? []).map((m) => m.segments.map((s) => `${s.name ?? "?"} ${s.damage} ${s.damageType?.key ?? "?"}${s.quality ? ` ${s.quality.toUpperCase()}` : ""}`).join(" + ")).join(" OR ")}] throw=${atk.throw}`
      : kind === "kind.monsterLegacy"
        ? `atkRaw=${JSON.stringify(String(f.stats.attacks ?? "?")).slice(0, 30)} dmg=${JSON.stringify(String(f.stats.damage ?? "?")).slice(0, 30)}`
        : "no-attacks";
    const type = f.stats.type;
    console.log(
      `OK   ${id}: ${f.description.length} paras/${words}w stats=${statCount} ac=${f.stats.armorClass} hd=${f.stats.hitDice} `
      + `type=${type?.key ?? type?.text ?? "?"}${type?.paren ? `(${type.paren.map((p) => p.key ?? p.text).join(",")})` : ""} `
      + `${atkStr} spoils=${(f.spoils ?? []).length} art=${f.art ? `${f.art.width}x${f.art.height}` : "none"}`,
    );
  }

  // A scene extraction reads no text, so its anchor is the map image's placement:
  // the same check a seat runs before it builds anything.
  for (const [id, sc] of Object.entries(cb.scenes ?? {})) {
    // A region's output has no page picture to find: it is held to its own
    // shape, and is checked with the page its row is filed on.
    if (isRegionOutput(sc.scene)) {
      if (!(sc.pages?.[0] >= start && sc.pages?.[0] <= end)) continue;
      const problems = outputProblems(sc.scene, RASTERS);
      if (problems.length) {
        console.log(`FAIL ${id}: ${problems.join("; ")}`);
        failures++;
      } else console.log(`OK   ${id}: region output holds; ${sc.scene.show.length} picture(s), ${sc.scene.rasters?.length ?? 0} file(s)`);
      continue;
    }
    const page = sc.scene?.page;
    if (!(page >= start && page <= end)) continue;
    const placements = await pageArtPlacements(doc, page);
    const problems = extractionProblems(sc.scene, extractionContext(cb.entries));
    if (!placementMatches(placements, sc.scene?.placement)) problems.unshift(`no image on p${page} sits where the extraction's anchor does`);
    if (problems.length) {
      console.log(`FAIL ${id}: ${problems.join("; ")}`);
      failures++;
    } else {
      console.log(`OK   ${id}: scene anchor holds on p${page}; ${sc.scene.districts?.length ?? 0} quarter(s), ${sc.scene.places?.length ?? 0} place(s)`);
    }
  }

  // A picture extraction's corrections are fitted on a read; a different engine or
  // picture shows here as a count that moved. Each `hits` is recounted on a
  // live read, and no match may cross a line.
  for (const [page, picture] of Object.entries(process.env.VERIFY_NO_OCR ? {} : (cb.pictures ?? {}))) {
    if (!(Number(page) >= start && Number(page) <= end)) continue;
    const live = await pictureReadFor(doc, Number(page), picture);
    const moved = picture.corrections.map((c, j) => ({ j, want: c.hits, got: live.hits[j], span: live.spans[j] })).filter((c) => c.got !== c.want || c.span);
    if (moved.length) {
      console.log(`FAIL picture p${page}: ${moved.map((c) => `correction ${c.j} matches ${c.got} (expects ${c.want})${c.span ? ` with ${c.span} across a line` : ""}`).join("; ")}`);
      failures++;
    } else {
      console.log(`OK   picture p${page}: ${picture.corrections.length} correction(s) hold on a live read of ${picture.read.length} box(es), ${live.runs.length} line(s)`);
    }
  }

  // Line-coverage residue per touched page (shipped skips count as claimed).
  let residuePages = 0;
  let residueItems = 0;
  for (const [page, pd] of [...pageCache.entries()].sort((a, b) => a[0] - b[0])) {
    const skips = cb.skips?.[page] ?? [];
    const skipped = (it) => skips.some((b) => it.x >= b.x0 && it.x <= b.x1 && it.y >= b.y0 && it.y <= b.y1);
    const unclaimed = pd.items.filter((it) => !claimedAll.has(it) && !skipped(it));
    if (unclaimed.length) {
      residuePages++;
      residueItems += unclaimed.length;
      warnings++;
      const sample = unclaimed.slice(0, 4).map((it) => JSON.stringify(it.str.slice(0, 24))).join(" ");
      console.log(`RESIDUE p${page}: ${unclaimed.length} unclaimed item(s) e.g. ${sample}`);
    }
  }
  if (residuePages) console.log(`residue total: ${residueItems} item(s) across ${residuePages} page(s)`);
}

// A content cookbook's entry that states its figures by position (`statedFigures`) is proved again against
// the description the shipped executor reads back from the entry's own book.
{
  const index = JSON.parse(fs.readFileSync(path.join(COOKBOOK, "index.json"), "utf8"));
  const open = new Map();
  let figuresProved = 0;
  for (const name of index.content ?? []) {
    const cb = JSON.parse(fs.readFileSync(path.join(COOKBOOK, `${name}.json`), "utf8"));
    for (const [id, entry] of Object.entries(cb.entries ?? {})) {
      if (entry.statedFigures === undefined || (bookArg && entry.book !== bookArg)) continue;
      const pdf = FILES[entry.book] ?? COMMUNITY_FILES[entry.book];
      if (!pdf || !fs.existsSync(pdf)) {
        console.log(`SKIP ${id}: reference PDF of book ${entry.book} not found`);
        continue;
      }
      if (!open.has(entry.book)) open.set(entry.book, (await openBook(fs.readFileSync(pdf), { book: entry.book })).doc);
      const probe = probeOf(id, entry, entry.fields, FIGURE_FIELDS);
      const read = (await executeEntry(open.get(entry.book), probe, registers, id, { skipOps: ["art"] })).fields;
      const problems = statedFiguresProblems(entry.statedFigures, ...figureTexts(read));
      for (const problem of problems) console.log(`FAIL ${id}: ${problem}`);
      if (problems.length) failures++;
      else figuresProved++;
    }
  }
  console.log(`statedFigures: ${figuresProved} entr(ies) proved against their books.`);
}

if (promo.size) {
  console.log(`\npromotion candidates (unknown tokens):`);
  for (const [k, n] of [...promo.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k} x${n}`);
}
await closePictureReads();
console.log(`\nverify done — ${failures} failure(s), ${warnings} warning(s), ${headingsProved} heading(s) proved by key.`);
process.exit(failures ? 1 : 0);
