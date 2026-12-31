/**
 * IP + schema lint for everything that ships: the register source
 * (register/<book>/, _kinds/, _refs/) and the compiled cookbook (cookbook/).
 * The hard guarantee that no passage can reach a release: every literal is
 * length-capped and shapes are validated. Module-owned (NOT
 * tools/validate.mjs); wired into `npm run validate` via package.json.
 *
 * No PDFs required — runs in CI. Usage: node tools/importer/lint-register.mjs
 */
import fs from "node:fs";
import { mapDoorsProblems } from "../../scripts/importer/door-dots.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { REGISTRY, RASTERS } from "../../scripts/importer/books.mjs";
import {
  SCENE_LINK_KIND, SCENE_ZONE_KIND, ZONE_FIGURES, bandOfSection, gridProblems, inputProblems, isLinkRow, isRegionOutput, lightsProblems, extractionContext, extractionProblems, outputProblems, zoneProblems,
} from "../../scripts/importer/scene-binding.mjs";
import { regionGroupOf } from "../../scripts/importer/poi-binding.mjs";
import { lineCreatureOf } from "../../scripts/importer/transforms/place-occupants.mjs";
import { STAT_SLOTS } from "../../scripts/importer/text-spans.mjs";
import { staleProblems } from "./cookbook-inputs.mjs";
import { playLookups } from "./play-lookups.mjs";
import { isRoomRow } from "./reference-lib.mjs";
import { powersProblems } from "./item-powers.mjs";
import { TERRAIN_KEY_KIND } from "../../scripts/importer/transforms/terrain-keys.mjs";
import { keyedRows, tradeRouteProblems } from "./trade-route-rules.mjs";
import { ROUTE_KEY_KIND, TRADE_ROUTE_KIND } from "../../scripts/importer/transforms/hex-lines.mjs";
import { countryProblems } from "../../scripts/importer/transforms/hex-terrain.mjs";
import { wallsProblems, wallsWarnings } from "../../scripts/importer/wall-trace.mjs";
import { lostParts } from "../../scripts/importer/wall-join.mjs";
import { ABILITY_CATEGORIES, isIndoors, ROLL_SECRECY, TRAVEL_MODES, WEAR_SLOTS, capabilityForId, isWearSlot } from "../../scripts/lib/vocab.mjs";
import { assignmentProblems, dealingProblems, labelProblems, scenarioProblems, rosterProblems } from "./scenario-rules.mjs";
import { spellExtractionProblems, spellcastingModProblems } from "./spell-extraction-rules.mjs";
import { LABELLED_FIELDS, fieldProblem, noteProblem } from "../../scripts/importer/condition-labels.mjs";
import { MAGIC_CATEGORIES, coreTypeOf } from "../../scripts/importer/importing/magic-items.mjs";
import { FACTION_INKS, FACTION_KINDS, RELATION_STANCES } from "../../scripts/factions/constants.mjs";
import {
  KEY_NUMBER, ORDINAL_KINDS, bareKey, mapPlaceProblems, domainProblems, erratumProblems, errataIdsOf, isolationProblems, lairOfProblems, magicItemKeyProblems, magicItemPairProblems, magicItemProblems, marketColumnProblems, ordinalProblems, pairProblems, partyProblems, regionInputProblems, regionMapProblems, regionShares, profListSpanProblems, replacementProblems, rowMetaProblems, settingRowsProblems,
  routeKeyProblems, sceneLinkProblems, scenePartProblems, siteProblems, spaceProblems, terrainKeyProblems,
} from "./register-rules.mjs";

/** @typedef {{w?: number, h?: number}} PictureSize a picture extraction's size in samples, as authored */
/** @typedef {{[key: string]: unknown, size?: PictureSize, box?: unknown, read?: ({box?: unknown, psm?: number, note?: unknown}|null)[], corrections?: (Correction|null)[], note?: unknown}} Picture a picture extraction, as authored */
/** @typedef {{box?: number, find?: string, flags?: string, to?: string, hits?: number, pile?: string, glyph?: string, note?: string}} Correction a picture extraction's correction, as authored */
/** @typedef {{op?: string, pattern?: string, text?: string, number?: string, hash?: string, box?: unknown, page?: number, parts?: ({box?: unknown, page?: number}|null)[], paras?: ({empty?: unknown, detail?: unknown, section?: unknown, page?: number}|null)[]|null, cols?: ({key?: string, pattern?: string}|null)[]|null, props?: Record<string, {pattern?: string}|null>, then?: Instr, unread?: unknown}} Instr a field instruction, as authored */
/** @typedef {{[key: string]: unknown, kind?: string, seat?: string, ink?: unknown, nameFrom?: unknown, leader?: unknown, members?: unknown, aims?: {[key: string]: unknown, text?: object, when?: object, hidden?: unknown}[], senators?: {id?: unknown, name?: object, party?: object}[], holdings?: unknown, unheld?: unknown, controls?: unknown, services?: unknown, relations?: unknown}} Organisation an organisation block, as authored */
/** @typedef {{name?: unknown, anchor?: {hash?: unknown}, organisation?: Organisation}} OrgRow an organisation row, as authored */
/** @typedef {{name?: unknown, anchor?: {hash?: unknown}, assists?: StrengthAssists, strength?: {[key: string]: unknown, columns?: unknown, revenue?: unknown}}} StrengthRow a strength grid row, as authored */
/** @typedef {{assists?: {grids?: unknown, grid?: unknown, details?: {[key: string]: unknown, by?: unknown, regions?: ({page?: number, x0?: unknown, x1?: unknown, y0?: unknown, y1?: unknown}|null)[]}|null}}} RollRow a roll table row, as authored */
/** @typedef {{anchorBox?: {[key: string]: unknown}, grids?: {strength?: {box?: unknown, label?: unknown, headerBand?: unknown, cols?: ({key?: string}|null)[]}}}} StrengthAssists a strength grid's assists, as authored */
/** @typedef {{[key: string]: unknown, keepEmpty?: unknown, bands?: unknown, y0?: unknown, y1?: unknown}} RollGrid a roll table's grid band, as authored */

/** What is wrong with a map row's walls and with its doors. */
const tracedProblems = (/** @type {unknown} */ scene) => {
  const map = /** @type {{walls: unknown}} */ (scene);
  return [...wallsProblems(map.walls, map), ...mapDoorsProblems(map)];
};

/** The door types map rows name that are neither a row of the door grid (`door.<n>`) nor a `kind.door` row. */
const lostDoorTypes = (/** @type {unknown} */ rows) => [.../** @type {Map<string, {kind: string, scene?: {doors?: {type?: string}[]}}>} */ (rows)]
  .flatMap(([id, { scene }]) => (scene?.doors ?? []).map(({ type }) => ({ id, type })))
  .filter(({ type }) => type && !/^door\.\d+$/u.test(type) && /** @type {Map<string, {kind: string}>} */ (rows).get(type)?.kind !== "kind.door");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REGISTER = path.join(HERE, "..", "..", "register");
const COOKBOOK = path.join(HERE, "..", "..", "cookbook");
const ERRATA = path.join(HERE, "..", "..", "docs", "importer", "ERRATA.md");

const MAX_STR = 60; // labels/names/headings/citations — never a sentence
const MAX_NOTE = 400; // authoring commentary in register sources ("note" keys)
const MAX_PATTERN = 200; // a regex locator, validated by looksLikeRegex
const COMPOSITE_ID = /^[a-z][a-z0-9]{1,3}\.[A-Za-z0-9-]+$/; // book ids may carry digits (ax2, ax3)
const DEF_ID = /^def\.[a-z]+\.[A-Za-z0-9-]+$/;
const KIND_ID = /^kind\.[a-z][A-Za-z0-9]*$/;
/** Whether `text` is a run of whole words of `token`, in order and adjacent: a trim, never new words. */
const wordRunOf = (text, token) => {
  if (typeof text !== "string" || !text.trim()) return false;
  const want = text.trim().split(/\s+/);
  const have = token.trim().split(/\s+/);
  return have.some((_, i) => want.every((w, j) => have[i + j] === w));
};
// What a kind's entries become at import; the binding reads the same rows.
const BINDS = new Set(["ability"]);
const SHAPES = new Set(["open", "descriptor", "keyword", "table"]);
const OPS = new Set(["expect", "heading", "text", "value", "attacks", "art", "effects", "progression", "rolls", "grid", "ocr"]);
// The ops an `ocr` instruction may run over the corrected lines: the ones that read runs
// by a box. Never `expect` (a printed label would ship), never `ocr` itself.
const OCR_THEN_OPS = new Set(["heading", "text", "value", "grid"]);
// What a picture extraction's `read` boxes, `corrections` and `unread` paths may carry.
const PICTURE_KEYS = new Set(["size", "box", "read", "corrections", "note"]);
const CORRECTION_KEYS = new Set(["box", "find", "flags", "to", "hits", "pile", "glyph", "note"]);
const CORRECTION_PILES = ["a", "r", "b", "c"];
const UNREAD_PATH = /^[A-Z][A-Z0-9]*(?:\.[A-Z0-9]+)*$/i;
// `printKey` output: a 32-bit hash in base 36.
const PRINT_KEY = /^[0-9a-z]{1,7}$/;
// The sorts of heading a hash anchor may be sought among: a display heading, a
// body-size run-in line, the label a statline opens with (`axOpen`), or a
// sub-heading alone on its line (the definition compiler).
const ANCHOR_SORTS = ["display", "runin", "label", "subheading"];
const PATTERNS = new Set(["raw", "statValue", "int", "dice", "countWord", "throw", "rollTarget", "refList", "parenSplit", "spoilList", "statline", "writeup", "countParen", "perUnit", "factor"]);
// The strings an output's `rasters` entries may carry: this module's own source
// and file keys (`RASTERS`, held to the registry by `outputProblems`) and an
// audience, never a printed word.
const RASTER_WORDS = new Set(["scene.rasters.key", "scene.rasters.source", "scene.rasters.file", "scene.rasters.audience"]);
// The keys a scene extraction's `grid` block and a zone row's `zone` block may carry.
const GRID_KEYS = new Set(["family", "even", "box", "centre", "distance", "units", "pixels", "note"]);
const ZONE_KEYS = new Set(["scene", "table", "place", "outline", "cadence", ...ZONE_FIGURES.map((f) => f.at), "note"]);
// The strings a `walls` block may hold: the tracer's own vocabulary, its shape held by `wallsProblems`.
const WALL_WORDS = new Set(["scene.walls.mode", "scene.walls.corrections.is", "scene.walls.corrections.edge", "scene.walls.corrections.drop", "scene.walls.corrections.as", "scene.walls.corrections.fill", "scene.walls.built", "scene.walls.floor", "scene.walls.regions.built", "scene.walls.lines.is"]);
// A light's kind is this module's vocabulary, its shape held by `lightsProblems`.
const LIGHT_WORDS = new Set(["scene.lights.light", "scene.lights.tone"]);
// A route item's kind and reads are this module's vocabulary (`routesProblems` holds the values); its `serves` names a raster key of the same row and its `ref` a page reference.
const ROUTE_WORDS = new Set(["scene.routes.kind", "scene.routes.reads", "scene.routes.flow"]);
const PAGE_REF = /^[A-Z0-9]{1,6} pp?\.\d+(?:-\d+)?$/;
// A terrain recipe item's `ground` and its points' `terrain` and `mode` are this module's own words (`countryProblems` holds them to the grounds, the encounter terrain keys and the modes); its `serves` names a raster key of the same row and a point's `ref` a page reference.
const COUNTRY_WORDS = new Set(["scene.country.ground", "scene.country.points.terrain", "scene.country.points.mode"]);
const zoneRows = []; // checked against every row once all are read
// Grid cell patterns come from table-extract's applyCellPattern library (plus
// "glyphs", the executor's PUA-char damage-mark map).
const GRID_PATTERNS = new Set(["raw", "int", "num", "dice", "dashNull", "intDash", "dashZero", "rollBand", "glyphs"]);

const errors = [];
const err = (s) => errors.push(s);
const readJson = (p, label) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (error) {
    err(`${label}: invalid JSON — ${error.message}`);
    return null;
  }
};

// The damage-mark keys a correction's `glyph` may name: the vocabulary `glyphWords` writes.
const DAMAGE_GLYPH_KEYS = new Set(
  Object.values(readJson(path.join(REGISTER, "_refs", "damageGlyph.json"), "_refs/damageGlyph.json")?.tokens ?? {}).map((t) => t.key),
);

/** A box `{x0, x1, y0, y1}` of numbers that runs left to right and top to bottom. */
const isBox = (b) => Boolean(b) && typeof b === "object" && ["x0", "x1", "y0", "y1"].every((k) => typeof b[k] === "number") && b.x0 < b.x1 && b.y0 < b.y1;

/**
 * What each slot of a creature's `statCells` may carry: `record` the keys of a
 * slot stated as one record (`1` a span, `"list"` a list of spans), `items` the
 * keys of each entry of a slot stated as a list of entries (`"age"` an age
 * category in place of a span).
 */
const STAT_CELL_SHAPES = Object.freeze({
  treasureType: { record: { marker: 1 }, items: { type: 1, times: 1, over: 1, per: 1, note: 1 } },
  vision: { record: { kinds: "list", lightless: 1 } },
  supplyCost: { record: { marker: 1, gp: 1 } },
  trainingPeriod: { record: { marker: 1, months: 1 } },
  trainingModifier: { record: { marker: 1, modifier: 1, mind: 1 } },
  battleRating: { items: { figure: 1, to: 1, as: 1, and: 1 } },
  reproduction: { record: { marker: 1, count: 1, times: 1, young: 1, every: 1, unit: 1 } },
  untrainedValue: { items: { gp: 1, age: 1, for: "age" } },
  trainedValue: { record: { marker: 1 }, items: { gp: 1, role: 1, note: 1, more: 1 } },
  spellcasting: { record: { class: 1, level: 1 } },
  alignment: { record: { word: 1 } },
  hitPoints: { record: { count: 1 } },
});

/** Whether `p` is a `[from, to]` pair of whole numbers, the first below the second. */
const isSpanPair = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 0) && p[0] < p[1];

/**
 * The shape problems of a creature's `statCells` (a register row's, or a compiled
 * entry's): a monster or monster template row only, a record of the known slots,
 * each a record or a list of entries of `[from, to]` pairs under the keys its
 * slot takes. Types only: what a span holds is the compiler's proof
 * (`statCellProblems`), which needs the PDF.
 * @param {object} e a register row or a cookbook entry
 * @param {string} id the row's id
 * @returns {string[]}
 */
function statCellsShapeProblems(e, id) {
  if (e.statCells === undefined) return [];
  if (e.kind !== "kind.monster" && e.kind !== "kind.monsterTemplate") return [`${id}: statCells belongs on a monster or monster template row only`];
  if (!e.statCells || typeof e.statCells !== "object" || Array.isArray(e.statCells) || !Object.keys(e.statCells).length) return [`${id}: statCells is a non-empty record of slots`];
  const out = [];
  for (const [slot, v] of Object.entries(e.statCells)) {
    const shape = STAT_CELL_SHAPES[slot];
    if (!STAT_SLOTS.includes(slot) || !shape) {
      out.push(`${id}: statCells has a slot that is no cell of a stat block`);
      continue;
    }
    const keys = (rec, allowed, where) => {
      if (!rec || typeof rec !== "object" || Array.isArray(rec)) return void out.push(`${id}: statCells.${slot} ${where} is a record`);
      for (const [k, x] of Object.entries(rec)) {
        const want = allowed[k];
        if (!want) out.push(`${id}: statCells.${slot} ${where} has a key the slot does not take`);
        else if (want === "age" && !["adult", "juvenile", "baby"].includes(x)) out.push(`${id}: statCells.${slot}.${k} is an age category`);
        else if (want !== "age" && (want === "list" ? !Array.isArray(x) || !x.every(isSpanPair) : !isSpanPair(x))) out.push(`${id}: statCells.${slot}.${k} is ${want === "list" ? "a list of" : "a"} [from, to] pair${want === "list" ? "s" : ""} of whole numbers`);
      }
    };
    if (Array.isArray(v)) {
      if (!shape.items || !v.length) out.push(`${id}: statCells.${slot} is not a list of entries`);
      else v.forEach((item, i) => keys(item, shape.items, `entry ${i}`));
    } else if (!shape.record) out.push(`${id}: statCells.${slot} is a list of entries`);
    else keys(v, shape.record, "slot");
  }
  return out;
}

/** What each figure of an equipment entry's `statedFigures` is: a `span` pair, a coin record (`{gp: span}` or `{sp: span}`), or an `{at, unit}` record of span pairs. */
const STATED_FIGURE_SHAPES = Object.freeze({ cost: "coin", weight: "unit", damage: "span", holds: "unit", daily: "unit", perDay: "span", alternate: "span", plus: "span", hit: "span", ac: "span", range: "span", charges: "span" });

/**
 * The shape problems of an equipment entry's `statedFigures` (a register row's, or
 * a compiled entry's): an equipment row only, a non-empty record of the known
 * figures, each of the shape its figure takes, and a vessel's `daily` with its `holds`.
 * Types only: what a span holds is the compiler's proof (`statedFiguresProblems`),
 * which needs the PDF.
 * @param {object} e a register row or a cookbook entry
 * @param {string} id the row's id
 * @returns {string[]}
 */
function statedFiguresShapeProblems(e, id) {
  if (e.statedFigures === undefined) return [];
  if (e.kind !== "kind.equipment" && e.kind !== "kind.adventureItem") return [`${id}: statedFigures belongs on an equipment or an adventure item row only`];
  const v = e.statedFigures;
  if (!v || typeof v !== "object" || Array.isArray(v) || !Object.keys(v).length) return [`${id}: statedFigures is a non-empty record of figures`];
  const out = [];
  for (const [k, x] of Object.entries(v)) {
    const problem = statedFigureProblem(id, k, x);
    if (problem) out.push(problem);
  }
  if (v.daily !== undefined && v.holds === undefined) out.push(`${id}: statedFigures states a vessel's daily with its holds`);
  if (v.perDay !== undefined && (v.holds === undefined || v.daily === undefined)) out.push(`${id}: statedFigures.perDay belongs with a vessel's holds and daily`);
  return out;
}

/** @type {(r: unknown) => boolean} Whether `r` is a plain record: an object that is no list. */
const isRec = (r) => Boolean(r) && typeof r === "object" && !Array.isArray(r);

/** @type {(id: string, k: string, x: unknown) => string|undefined} The problem of one stated figure `k`, by the shape its figure takes. */
function statedFigureProblem(id, k, x) {
  const shape = Object.hasOwn(STATED_FIGURE_SHAPES, k) ? STATED_FIGURE_SHAPES[k] : undefined;
  if (!shape) return `${id}: statedFigures has a figure that is none an equipment entry states (${Object.keys(STATED_FIGURE_SHAPES).join("|")})`;
  if (shape === "span") return isSpanPair(x) ? undefined : `${id}: statedFigures.${k} is a [from, to] pair of whole numbers`;
  if (shape === "coin") return isCoinFigure(x) ? undefined : `${id}: statedFigures.${k} is {gp: [from, to]} or {sp: [from, to]}`;
  return isUnitFigure(x) ? undefined : `${id}: statedFigures.${k} is {at, unit}, each a [from, to] pair of whole numbers`;
}

/** @type {(x: unknown) => boolean} Whether `x` is a coin record: one of `gp` or `sp`, holding a span pair. */
function isCoinFigure(x) {
  const units = isRec(x) ? Object.keys(x) : [];
  return units.length === 1 && ["gp", "sp"].includes(units[0]) && isSpanPair(x[units[0]]);
}

/** @type {(x: unknown) => boolean} Whether `x` is an `{at, unit}` record of two span pairs. */
function isUnitFigure(x) {
  return isRec(x) && Object.keys(x).sort().join() === "at,unit" && isSpanPair(x.at) && isSpanPair(x.unit);
}

/**
 * A picture extraction's shape problems (`kind.picture`, and `pictures[<page>]` in a
 * cookbook, where `shipped` forbids the authoring notes): the picture's size,
 * its placement `box` {x, y, w, h} in page points where stated, the boxes read with a page segmentation mode each, and the corrections. A
 * correction is an offline fix to one misread: `find` compiles, `to` carries
 * no newline and only `$1`-`$9`, `$&` and `$$` as references, both are
 * length-capped, `flags` are a subset of `gimu`, `hits` is the match count
 * with `g` forced (1 without `g`), `pile` is the IP review's index, and a
 * `glyph` is a damage-mark key that `to` minus its references equals. Whether
 * `find` holds only a misread of an ordinary word, and `to` only that
 * misread's replacement, is the reviewer's, never this gate's.
 * @param {Picture|null|undefined} p
 * @param {boolean} shipped
 * @returns {string[]}
 */
function pictureProblems(p, shipped) {
  const out = [];
  if (!p || typeof p !== "object") return ["is not an object"];
  for (const k of Object.keys(p)) if (!PICTURE_KEYS.has(k)) out.push(`carries "${k}", which a picture extraction does not`);
  if (shipped && p.note !== undefined) out.push("ships its authoring note");
  pictureSizeProblems(p.size, out);
  pictureBoxProblems(p.box, out);
  const read = Array.isArray(p.read) ? p.read : [];
  if (!read.length) out.push("needs a read list of at least one box");
  read.forEach((r, i) => {
    pictureReadProblems(r, i, shipped, out);
  });
  if (!Array.isArray(p.corrections)) out.push("needs a corrections list, empty if none");
  (Array.isArray(p.corrections) ? p.corrections : []).forEach((c, j) => {
    correctionProblems(c, j, read.length, shipped, out);
  });
  return out;
}

/** @type {(size: PictureSize|undefined, out: string[]) => void} A picture's `size` {w, h}: positive integers and nothing more. */
function pictureSizeProblems(size, out) {
  if (!size || typeof size !== "object" || !Number.isInteger(size.w) || !Number.isInteger(size.h) || size.w < 1 || size.h < 1) out.push("needs the picture's size {w, h} in samples, positive integers");
  else for (const k of Object.keys(size)) if (k !== "w" && k !== "h") out.push(`size carries "${k}"`);
}

/** @type {(box: unknown, out: string[]) => void} A picture's placement `box`, where stated. */
function pictureBoxProblems(box, out) {
  if (box !== undefined && !(box && typeof box === "object" && Object.keys(box).length === 4 && ["x", "y", "w", "h"].every((k) => Number.isFinite(box[k])) && box.w > 0 && box.h > 0)) {
    out.push("box is the picture's placement {x, y, w, h} in page points, w and h above 0");
  }
}

/** @type {(r: {box?: unknown, psm?: number, note?: unknown}|null|undefined, i: number, shipped: boolean, out: string[]) => void} One entry of a picture's `read` list. */
function pictureReadProblems(r, i, shipped, out) {
  if (!isBox(r?.box)) out.push(`read ${i} needs a box {x0, x1, y0, y1} running left to right and top to bottom`);
  if (!Number.isInteger(r?.psm) || r.psm < 0 || r.psm > 13) out.push(`read ${i} needs an integer psm from 0 to 13`);
  for (const k of Object.keys(r ?? {})) if (!["box", "psm", "note"].includes(k)) out.push(`read ${i} carries "${k}"`);
  if (shipped && r?.note !== undefined) out.push(`read ${i} ships its authoring note`);
}

/** @type {(c: Correction|null|undefined, j: number, readCount: number, shipped: boolean, out: string[]) => void} One correction of a picture extraction, its checks in the order they read. */
function correctionProblems(c, j, readCount, shipped, out) {
  const at = `correction ${j}`;
  const flags = correctionHeadProblems(c, at, readCount, shipped, out);
  const groups = correctionFindGroups(c, at, flags, out);
  correctionToProblems(c, at, groups, out);
  correctionHitsProblems(c, at, flags, out);
  if (!CORRECTION_PILES.includes(c?.pile)) out.push(`${at} needs a pile (${CORRECTION_PILES.join("|")})`);
  if (c?.glyph !== undefined) {
    if (!DAMAGE_GLYPH_KEYS.has(c.glyph)) out.push(`${at} glyph ${JSON.stringify(c.glyph)} is no damage mark`);
    else if (typeof c.to === "string" && c.to.replaceAll(/\$[1-9&]/g, "").trim() !== c.glyph) out.push(`${at} to, less its references, is not the glyph ${JSON.stringify(c.glyph)}`);
  }
}

/** @type {(c: Correction|null|undefined, at: string, readCount: number, shipped: boolean, out: string[]) => unknown} A correction's keys, note, box and flags; returns its flags. */
function correctionHeadProblems(c, at, readCount, shipped, out) {
  for (const k of Object.keys(c ?? {})) if (!CORRECTION_KEYS.has(k)) out.push(`${at} carries "${k}"`);
  if (shipped && c?.note !== undefined) out.push(`${at} ships its authoring note`);
  if (!Number.isInteger(c?.box) || c.box < 0 || c.box >= readCount) out.push(`${at} names box ${JSON.stringify(c?.box)}, which the read list does not hold`);
  const flags = c?.flags ?? "";
  if (typeof flags !== "string" || !/^[gimu]*$/.test(flags) || new Set(flags).size !== flags.length) out.push(`${at} flags are a subset of g, i, m, u`);
  return flags;
}

/** @type {(c: Correction|null|undefined, at: string, flags: unknown, out: string[]) => number} A correction's `find`: length-capped and compiling; returns its capture-group count (0 where it does not compile). */
function correctionFindGroups(c, at, flags, out) {
  let groups = 0;
  if (typeof c?.find !== "string" || !c.find || c.find.length > MAX_STR) out.push(`${at} needs a find of 1 to ${MAX_STR} characters`);
  else {
    try {
      groups = new RegExp(`${c.find}|`, flags).exec("").length - 1;
    } catch (error) {
      out.push(`${at} find does not compile (${error.message.split(":").pop().trim()})`);
    }
  }
  return groups;
}

/** @type {(c: Correction|null|undefined, at: string, groups: number, out: string[]) => void} A correction's `to`: length-capped, one line, and referring only to the groups `find` captures. */
function correctionToProblems(c, at, groups, out) {
  if (typeof c?.to !== "string" || c.to.length > MAX_STR) {
    out.push(`${at} needs a to of at most ${MAX_STR} characters`);
    return;
  }
  if (/[\r\n]/.test(c.to)) out.push(`${at} to carries a line break`);
  const refs = c.to.replaceAll("$$", "");
  if (/\$(?![1-9&])/.test(refs)) out.push(`${at} to carries a "$" that is no reference ($1-$9, $&, $$)`);
  for (const [, n] of refs.matchAll(/\$([1-9])/g)) if (+n > groups) out.push(`${at} to refers to group ${n}, which find does not capture`);
}

/** @type {(c: Correction|null|undefined, at: string, flags: unknown, out: string[]) => void} A correction's `hits`: a count, of one where `g` is not a flag. */
function correctionHitsProblems(c, at, flags, out) {
  if (!Number.isInteger(c?.hits) || c.hits < 1) out.push(`${at} needs hits, the number of matches (1 or more)`);
  else if (!(typeof flags === "string" && flags.includes("g")) && c.hits !== 1) out.push(`${at} has no g flag and so matches once, not ${c.hits} times`);
}

/**
 * One instruction's own problems, as text that follows its location: its op and
 * pattern are known, a heading carries exactly one of a key number or a
 * hash and ships no label, a sectioned paragraph's marks are `true`, a grid's
 * patterns are the library's.
 * @param {Instr} instr
 * @returns {string[]}
 */
function instrProblems(instr) {
  const out = [];
  if (!OPS.has(instr.op)) out.push(`unknown op "${instr.op}"`);
  if (instr.pattern && !PATTERNS.has(instr.pattern)) out.push(`unknown pattern "${instr.pattern}"`);
  if (instr.op === "heading") headingInstrProblems(instr, out);
  // A row printed empty and a row's detail paragraph are both marks on a
  // sectioned paragraph, and only ever `true`.
  if (instr.op === "text") textInstrProblems(instr, out);
  if (instr.op === "grid") gridInstrProblems(instr, out);
  return out;
}

/** @type {(instr: Instr, out: string[]) => void} A heading instruction names its words by pointer, ships no label, and carries one of a key number or a hash and a box. */
function headingInstrProblems(instr, out) {
  // The op exists so that the words do NOT ship: it names them by a
  // pointer, and an instruction that also carries a label has leaked it.
  if (instr.text !== undefined) out.push('is a heading and ships a label — that is what "expect" is for');
  const byNumber = typeof instr.number === "string" && KEY_NUMBER.test(instr.number);
  const byHash = typeof instr.hash === "string" && PRINT_KEY.test(instr.hash);
  if (byNumber === byHash) out.push("heading needs exactly one of number|hash");
  if (!instr.box && !(Array.isArray(instr.parts) && instr.parts.length && instr.parts.every((p) => p?.box))) {
    out.push("heading needs a box, or parts that each carry one");
  }
}

/** @type {(instr: Instr, out: string[]) => void} A text instruction's paragraphs mark an empty row and a detail only as `true`, on a sectioned paragraph. */
function textInstrProblems(instr, out) {
  if (instr.paras !== undefined && instr.paras !== null && !Array.isArray(instr.paras)) out.push("paras is a list of paragraphs");
  for (const [i, p] of (Array.isArray(instr.paras) ? instr.paras : []).entries()) {
    if (p === null) {
      out.push(`para ${i} is a record`);
      continue;
    }
    for (const mark of ["empty", "detail"]) {
      if (p[mark] === undefined) continue;
      if (p[mark] !== true || !p.section) out.push(`para ${i} carries ${mark} — it is true, on a sectioned paragraph`);
    }
    if (p.empty && p.detail) out.push(`para ${i} is both an empty row and a detail`);
  }
}

/** @type {(instr: Instr, out: string[]) => void} A grid instruction's column and property patterns are the library's. */
function gridInstrProblems(instr, out) {
  if (instr.cols !== undefined && instr.cols !== null && !Array.isArray(instr.cols)) out.push("cols is a list of columns");
  for (const [i, col] of (Array.isArray(instr.cols) ? instr.cols : []).entries()) {
    if (col === null) out.push(`col ${i} is a record`);
    else if (col.pattern && !GRID_PATTERNS.has(col.pattern)) out.push(`col "${col.key}" unknown grid pattern "${col.pattern}"`);
  }
  for (const [prop, over] of Object.entries(instr.props ?? {})) {
    if (over === null) out.push(`prop "${prop}" is a record`);
    else if (over.pattern && !GRID_PATTERNS.has(over.pattern)) out.push(`prop "${prop}" unknown grid pattern "${over.pattern}"`);
  }
}

/**
 * An `ocr` instruction's problems: it names a page that has a picture extraction
 * (`pictures[page]`), and its `then` is one of the ops that read runs by a box,
 * with no page of its own (the read's page is the instruction's) and never an
 * `expect`. `unread` lists dotted paths into a parse and belongs on a `value`.
 * `instrProblems` holds the per-op checks the `then` passes like any instruction.
 * @param {Instr} instr
 * @param {{has?: (page: number) => boolean}|undefined} pictures the pages that have a picture extraction
 * @returns {string[]}
 */
function ocrProblems(instr, pictures) {
  const out = [];
  for (const k of Object.keys(instr)) if (!["op", "page", "then", "unread"].includes(k)) out.push(`carries "${k}"`);
  if (!Number.isInteger(instr.page) || instr.page < 1) out.push("needs a page");
  else if (!pictures?.has?.(instr.page)) out.push(`reads p.${instr.page}, which has no picture extraction`);
  const then = instr.then;
  if (!then || typeof then !== "object") return [...out, "needs a then"];
  ocrThenProblems(then, out);
  out.push(...instrProblems(then));
  if (instr.unread !== undefined) ocrUnreadProblems(instr, then, out);
  return out;
}

/** @type {(then: Instr, out: string[]) => void} What an `ocr` instruction's `then` may be, and that it names no page of its own. */
function ocrThenProblems(then, out) {
  if (then.op === "expect") out.push("then is an expect, which would ship the page's words as a label");
  else if (!OCR_THEN_OPS.has(then.op)) out.push(`then is "${then.op}", not one of ${[...OCR_THEN_OPS].join("|")}`);
  if (then.page !== undefined) out.push("then names a page; the read's page is the instruction's");
  for (const part of [then.paras, then.parts].filter(Array.isArray).flat()) if (part?.page !== undefined) out.push("a para or part of then names a page");
}

/** @type {(instr: Instr, then: Instr, out: string[]) => void} An `ocr` instruction's `unread`: on a `value`, a list of dotted paths. */
function ocrUnreadProblems(instr, then, out) {
  if (then.op !== "value") out.push("unread belongs on a value");
  if (!Array.isArray(instr.unread) || !instr.unread.length || instr.unread.some((u) => !(typeof u === "string" && UNREAD_PATH.test(u)))) out.push("unread is a list of dotted paths");
}

/**
 * A `pattern` is shipped machine vocabulary (a locator applied to the reader's
 * own text), not a passage, so it gets a longer cap — but only if it actually
 * looks like a regex. The check is what keeps the allowance from becoming a
 * hole prose could ship through: it must carry regex metacharacters and must
 * not contain a long run of plain words.
 */
function looksLikeRegex(v) {
  if (!/[\\[\](){}|+*?^$]/.test(v)) return false;
  const words = v.replaceAll(/\\[a-z]/gi, " ").match(/[A-Z]{2,}/gi) ?? [];
  return !/(?:[A-Z]{2,}\s+){6,}/i.test(v) && words.length <= 12;
}

/**
 * A column key must carry every qualification its printed header carries.
 *
 * The key is the only part of a column that survives into a class document's
 * ladder — the header is a locator and is dropped. So a header that narrows
 * what a value APPLIES TO (a melee-only damage-bonus column, RR p60) and a key that does not
 * ("damageBonus") hand the consumer a broader rule than the page states, and
 * nothing downstream can tell the difference: the paladin's melee-only bonus
 * arrives shaped exactly like the fighter's melee-and-missile one.
 *
 * Only attack-type qualifiers are checked, because they are the ones that
 * change who a value applies to. A header word the key spells differently is
 * fine — this asks that the narrowing be present, not that the names match.
 *
 * Register-only by necessity: the compiler keeps a column's key and geometry
 * and drops its header, so this is the last point where the two can be
 * compared at all.
 */
const QUALIFIERS = ["melee", "missile", "unarmed"];
function checkColQualifiers(cols, label, where) {
  for (const col of cols ?? []) {
    const header = String(col?.header ?? "").toLowerCase();
    const raw = String(col?.key ?? "");
    const key = raw.toLowerCase();
    for (const q of QUALIFIERS) {
      if (header.includes(q) && !key.includes(q)) {
        err(`${label}: ${where} col "${col.key}" drops the "${q}" qualifier its header states ("${col.header}") — key it "${q}${(raw[0] ?? "").toUpperCase()}${raw.slice(1)}"`);
      }
    }
  }
}

/** A clause locator's own shape problems: a pattern, and a capture group or list of them. */
function clauseLocatorProblems(name, loc) {
  if (!loc || typeof loc.pattern !== "string" || !looksLikeRegex(loc.pattern)) return [`${name} needs a regex pattern`];
  if (loc.groups !== undefined && !(Array.isArray(loc.groups) && loc.groups.length && loc.groups.every((g) => Number.isInteger(g) && g > 0))) return [`${name}.groups lists capture group numbers`];
  if (loc.group !== undefined && !(Number.isInteger(loc.group) && loc.group > 0)) return [`${name}.group is a capture group number`];
  return [];
}

/**
 * An extraction row's shipped `condition`, `restriction` and `consequence` are each
 * a scope's own name (two words at most) or one of the field's neutral labels;
 * the page's words arrive through the field's `<field>From` locator, which
 * stands beside a label to show where it misses. A row's `note` carries no
 * figure and no TODO (`noteProblem`); whether it remarks on the module or
 * paraphrases the rule is a reviewer's call, and `noteFrom` may stand alone,
 * since a row with no remark reads as "see description".
 */
function specConditionProblems(specs) {
  const out = [];
  for (const s of specs) {
    for (const field of Object.keys(LABELLED_FIELDS)) {
      const problem = fieldProblem(field, s?.[field]);
      if (problem) out.push(problem);
      const name = `${field}From`;
      const loc = s?.[name];
      if (loc === undefined) continue;
      out.push(...clauseLocatorProblems(name, loc));
      if (loc && !s[field]) out.push(`${name} stands beside a neutral ${field} label, shown where it misses`);
    }
    const note = noteProblem(s?.note);
    if (note) out.push(note);
    if (s?.noteFrom !== undefined) out.push(...clauseLocatorProblems("noteFrom", s.noteFrom));
    out.push(...durationProblems(s));
  }
  return out;
}

/**
 * A roll spec's time and audience: a duration is a printed amount, so it is
 * read by a `durationFrom` locator (a pattern and the numbers of the capture
 * groups that hold the amount and the unit word) and never written beside it;
 * a `secrecy` is one of `ROLL_SECRECY`.
 */
function durationProblems(spec) {
  const out = [];
  if (spec?.duration !== undefined) out.push("duration is read off the page with durationFrom, never written in a spec");
  const loc = spec?.durationFrom;
  if (loc !== undefined) {
    out.push(...clauseLocatorProblems("durationFrom", loc));
    for (const key of ["amount", "unit"]) {
      if (!(Number.isInteger(loc?.[key]) && loc[key] > 0)) out.push(`durationFrom.${key} is a capture group number`);
    }
  }
  if (spec?.secrecy !== undefined && !Object.hasOwn(ROLL_SECRECY, spec.secrecy)) out.push(`secrecy "${spec.secrecy}" is not one of ${Object.keys(ROLL_SECRECY).join(", ")}`);
  return out;
}

/** Cap every string leaf; "note" and validated "pattern" keys get longer caps. */
function capStrings(obj, label, keyPath = "") {
  for (const [k, v] of Object.entries(obj ?? {})) {
    if (typeof v === "string") {
      if (k === "pattern" && looksLikeRegex(v)) {
        if (v.length > MAX_PATTERN) err(`${label}: ${keyPath}${k} is ${v.length} chars (>${MAX_PATTERN})`);
        continue;
      }
      // Icon paths are validated by their own shape rule above and are
      // routinely longer than the prose cap — a module path plus a descriptive
      // filename runs past 60 characters without being remotely prose.
      if (k === "icon" || k === "iconNiche") continue;
      const cap = k === "note" ? MAX_NOTE : MAX_STR;
      if (v.length > cap) err(`${label}: ${keyPath}${k} is ${v.length} chars (>${cap}) — looks like prose`);
    } else if (v && typeof v === "object") {
      capStrings(v, label, `${keyPath}${k}.`);
    }
  }
}

/**
 * An organisation row is the book's proper name for a body of people, so it
 * ships none of it: a numbered label, a numbered id, a `hash` locator, and a
 * block that names every place, person, quarter and rival BY ID and says what
 * sort of body it is, and how it stands to another, in this module's own
 * vocabulary. Any other word in the block would be a printed name shipping
 * inside the row that exists to avoid it.
 */
const ORG_KEYS = new Set(["kind", "ink", "nameFrom", "seat", "holdings", "unheld", "leader", "members", "controls", "relations", "aims", "senators", "services", "joining", "duties", "note"]);
/** The functions a place may be tagged with (`meta.role`), a location row only. */
const PLACE_ROLES = ["gate"];
const orgRows = []; // checked against every row once all are read
const rowShapes = new Map(); // id -> {kind, group}
/** @type {Map<string, import("./register-rules.mjs").Row>} */
const allRows = new Map(); // id -> row, for the rules that hold between rows
const linkRows = []; // scene links, checked against every row once all are read
const pictureRows = []; // picture extractions, one a page
const ocrRows = []; // rows that read through a picture, checked against the picture rows
/** Whether `cut` is a letter range of a name or a paragraph, held to the key of its words (`stateCuts`, compile-cookbook.mjs). */
const isCut = (/** @type {{in?: unknown, para?: unknown, at?: unknown, key?: unknown}} */ cut, /** @type {(v: unknown) => boolean} */ idOk) => Boolean(cut) && typeof cut === "object"
  && Object.keys(cut).every((k) => ["in", "para", "over", "at", "key"].includes(k))
  && (cut.in === undefined || idOk(cut.in)) && (cut.para === undefined || Number.isInteger(cut.para)) && (cut.over === undefined || (cut.over === true && cut.para !== undefined))
  && Array.isArray(cut.at) && cut.at.length === 2 && cut.at.every(Number.isInteger) && cut.at[0] < cut.at[1]
  && typeof cut.key === "string" && /^[0-9a-z]{4,8}$/u.test(cut.key);
/** @type {(e: OrgRow, id: string, bookId: string) => void} An organisation row: its numbered label and id, its hash anchor and its block. */
function checkOrganisation(e, id, bookId) {
  orgRows.push({ id, o: e.organisation ?? {} });
  const n = /^Organisation (\d+)$/.exec(e.name ?? "")?.[1];
  if (!n) err(`${id}: an organisation is named "Organisation <n>" — its printed name is read at import`);
  else if (id !== `${bookId}.org${n}`) err(`${id}: an organisation named "Organisation ${n}" has the id "${bookId}.org${n}"`);
  if (e.anchor?.hash === undefined) err(`${id}: an organisation anchors by hash, never by its printed words`);
  const o = e.organisation;
  if (!o || typeof o !== "object") {
    err(`${id}: organisation needs an "organisation" block`);
    return;
  }
  for (const k of Object.keys(o)) if (!ORG_KEYS.has(k)) err(`${id}: organisation has an unknown key "${k}"`);
  if (!FACTION_KINDS.includes(o.kind)) err(`${id}: organisation.kind ${JSON.stringify(o.kind)} is not a faction kind (${FACTION_KINDS.join("|")})`);
  if (o.ink !== undefined && !(typeof o.ink === "string" && Object.hasOwn(FACTION_INKS, o.ink))) err(`${id}: organisation.ink ${JSON.stringify(o.ink)} is not an ink (${Object.keys(FACTION_INKS).join("|")})`);
  const idOk = (v) => typeof v === "string" && COMPOSITE_ID.test(v) && v.startsWith(`${bookId}.`);
  if (o.nameFrom !== undefined && !(o.nameFrom === "seat" ? typeof o.seat === "string" : isCut(o.nameFrom, idOk))) err(`${id}: organisation.nameFrom is "seat", beside a seat to take the name from, or a cut of the page`);
  orgTiesProblems(o, id, idOk);
  orgAimProblems(o, id, idOk);
  for (const p of dealingProblems(o, id, (v) => isCut(/** @type {never} */ (v), idOk), idOk)) err(p);
  orgRelationProblems(o, id, idOk);
}

/** @type {(o: Organisation, id: string, idOk: (v: unknown) => boolean) => void} What an organisation block says the body wants. */
function orgAimProblems(o, id, idOk) {
  const aimOk = (/** @type {{text?: object, when?: object, hidden?: unknown}} */ a) => isCut(a.text, idOk) && (a.when === undefined || isCut(a.when, idOk)) && [true, undefined].includes(/** @type {true | undefined} */ (a.hidden))
    && Object.keys(a).every((k) => ["text", "when", "hidden"].includes(k));
  if (o.aims !== undefined && !(Array.isArray(o.aims) && o.aims.every(aimOk))) {
    err(`${id}: organisation.aims is a list, each {text, when?, hidden?} with the text and when cut from the page`);
  }
}

/** @type {(o: Organisation, id: string, idOk: (v: unknown) => boolean) => void} The ids an organisation block names: its seat, leader, members, holdings and controls. */
function orgTiesProblems(o, id, idOk) {
  // A person's place in a body may be concealed, so leader and members take an
  // id or `{id, hidden, title, count}` — nothing else, or a typo'd key reads as a public tie.
  const personOk = (/** @type {{id?: unknown, hidden?: unknown, title?: {at?: unknown}, count?: unknown} | string} */ v) => idOk(v) || (Boolean(v) && typeof v === "object" && idOk(v.id)
    && ["boolean", "undefined"].includes(typeof v.hidden) && (v.title === undefined || isCut(v.title, idOk)) && (v.count === undefined || v.count === true)
    && Object.keys(v).every((k) => ["id", "hidden", "title", "count"].includes(k)));
  if (o.senators !== undefined && !(Array.isArray(o.senators) && o.kind === "senate" && o.senators.every((s) => (s.id === undefined || idOk(s.id)) && isCut(s.name, idOk) && isCut(s.party, idOk)))) {
    err(`${id}: organisation.senators is a senate's list, each {id?, name, party} with the name and party cut from the page`);
  }
  for (const k of ["seat"]) if (o[k] !== undefined && !idOk(o[k])) err(`${id}: organisation.${k} must be an entry id of this book`);
  if (o.leader !== undefined && !personOk(o.leader)) err(`${id}: organisation.leader must be an entry id of this book, or {id, hidden}`);
  if (o.members !== undefined && (!Array.isArray(o.members) || !o.members.every(personOk))) {
    err(`${id}: organisation.members must be an array of entry ids of this book, each an id or {id, hidden, title, count}`);
  }
  for (const k of ["holdings", "unheld", "controls"]) {
    if (o[k] === undefined) continue;
    if (!Array.isArray(o[k]) || !o[k].every(idOk)) err(`${id}: organisation.${k} must be an array of entry ids of this book`);
  }
}

/** @type {(o: Organisation, id: string, idOk: (v: unknown) => boolean) => void} An organisation's `relations`: each names ANOTHER organisation of this book, with a stance. */
function orgRelationProblems(o, id, idOk) {
  if (o.relations === undefined) return;
  if (!Array.isArray(o.relations)) err(`${id}: organisation.relations must be an array`);
  for (const r of /** @type {({to?: string, stance?: unknown, hidden?: unknown, source?: object} | null)[]} */ (Array.isArray(o.relations) ? o.relations : [])) {
    const extra = Object.keys(r ?? {}).filter((k) => !["to", "stance", "hidden", "source"].includes(k));
    if (extra.length) err(`${id}: a relation carries only to|stance|hidden|source — found ${extra.join(", ")}`);
    if (!idOk(r?.to) || r?.to === id) err(`${id}: a relation names ANOTHER organisation of this book by id`);
    if (!RELATION_STANCES.includes(r?.stance)) err(`${id}: relation stance ${JSON.stringify(r?.stance)} is not one of ${RELATION_STANCES.join("|")}`);
    if (r?.source !== undefined && !isCut(r.source, idOk)) err(`${id}: a relation's source is a cut of the sentence that states it`);
    if (r?.hidden !== undefined && typeof r.hidden !== "boolean") err(`${id}: relation hidden must be a boolean`);
  }
}

/**
 * A strength grid is a body's printed table of members by class and level.
 * The row ships geometry and neutral column keys, and its block names BY ID
 * the organisation each column belongs to — the header words, being the
 * book's class and order names, are read at import. A revenue column is
 * attributable only when the whole grid is one body's.
 */
const STRENGTH_KEYS = new Set(["columns", "revenue", "note"]);
const strengthRows = []; // checked against every row once all are read
const domainRows = []; // domain records, checked against every row once all are read
/** @type {(e: StrengthRow, id: string, bookId: string) => void} A strength grid row: its numbered label and id, its hash anchor, its grid assists and its block. */
function checkStrengthGrid(e, id, bookId) {
  strengthNameProblems(e, id, bookId);
  const cols = strengthGridAssistProblems(e.assists ?? {}, id);
  const s = e.strength;
  if (!s || typeof s !== "object") {
    err(`${id}: strength grid needs a "strength" block`);
    return;
  }
  for (const k of Object.keys(s)) if (!STRENGTH_KEYS.has(k)) err(`${id}: strength has an unknown key "${k}"`);
  const keys = new Set(cols.map((c) => c?.key));
  const columns = s.columns && typeof s.columns === "object" ? Object.entries(s.columns) : [];
  strengthColumnProblems(columns, keys, id, bookId);
  for (const c of cols) {
    if (!/^(c\d+|revenue|total)$/.test(c?.key ?? "")) err(`${id}: grid column "${c?.key}" is keyed c<n>, revenue or total — never a printed word`);
  }
  if (s.revenue !== undefined) strengthRevenueProblems(s, keys, columns, id);
  strengthRows.push({ id, orgs: columns.map(([, org]) => org) });
}

/** @type {(e: {name?: unknown, anchor?: {hash?: unknown}}, id: string, bookId: string) => void} A strength grid's label and id built from its ordinal, and its hash anchor. */
function strengthNameProblems(e, id, bookId) {
  const n = /^Strength grid (\d+)$/.exec(e.name ?? "")?.[1];
  if (!n) err(`${id}: a strength grid is named "Strength grid <n>" — the body it counts is named at import`);
  else if (id !== `${bookId}.strength${n}`) err(`${id}: a strength grid named "Strength grid ${n}" has the id "${bookId}.strength${n}"`);
  if (e.anchor?.hash === undefined) err(`${id}: a strength grid anchors by hash, never by its printed words`);
}

/** @type {(s: {revenue?: unknown, columns?: unknown}, keys: Set<unknown>, columns: [string, unknown][], id: string) => void} A strength block's `revenue`: an authored column no organisation is counted under, on a grid that is one body's. */
function strengthRevenueProblems(s, keys, columns, id) {
  const counted = s.columns && typeof s.columns === "object" ? s.columns : {};
  if (!keys.has(s.revenue) || s.revenue in counted) err(`${id}: strength.revenue names an authored column that no organisation is counted under`);
  if (new Set(columns.map(([, org]) => org)).size !== 1) err(`${id}: a revenue column belongs to a body only when every column is that body's`);
}

/** @type {(a: StrengthAssists, id: string) => ({key?: string}|null)[]} A strength grid's `assists`: its anchor box and its `grids.strength` block; returns that block's columns. */
function strengthGridAssistProblems(a, id) {
  if (!a.anchorBox || ["x0", "x1", "y0", "y1"].some((k) => typeof a.anchorBox[k] !== "number")) err(`${id}: strength grid needs assists.anchorBox {x0, x1, y0, y1}`);
  const g = a.grids?.strength;
  const cols = Array.isArray(g?.cols) ? g.cols : [];
  if (!g?.box || !g.label || !g.headerBand || !cols.length) err(`${id}: strength grid needs assists.grids.strength {box, label, headerBand, cols}`);
  return cols;
}

/** @type {(columns: [string, unknown][], keys: Set<unknown>, id: string, bookId: string) => void} Each counted column of a strength block: a neutral key the grid authors, naming an organisation of this book. */
function strengthColumnProblems(columns, keys, id, bookId) {
  const idOk = (v) => typeof v === "string" && COMPOSITE_ID.test(v) && v.startsWith(`${bookId}.`);
  if (!columns.length) err(`${id}: strength.columns maps each counted column key to an organisation id`);
  for (const [key, org] of columns) {
    if (!/^c\d+$/.test(key)) err(`${id}: strength column "${key}" is a neutral key like "c1" — a printed class name never ships`);
    if (!keys.has(key)) err(`${id}: strength names column "${key}", which the grid does not author`);
    if (!idOk(org)) err(`${id}: strength column "${key}" must name an organisation of this book by id`);
  }
}

/**
 * A roll table's own assist keys: each grid band's `keepEmpty`, and its one
 * way of finding rows (`bands` or `centerDies`), and the `details`
 * block (`by` a known reading, every region a page and a
 * box). The compiler trusts these shapes; a wrong one would compile to rows
 * that read nothing rather than fail.
 */
const DETAIL_BY = ["number", "name"];
/** @type {(e: RollRow, id: string) => void} */
function checkRollTable(e, id) {
  const a = e.assists ?? {};
  const grids = a.grids ?? (a.grid ? [a.grid] : []);
  if (!Array.isArray(grids)) err(`${id}: assists.grids is a list of grid bands`);
  for (const [i, g] of (Array.isArray(grids) ? grids : []).entries()) rollGridProblems(g, a.grids ? `assists.grids[${i}]` : "assists.grid", id);
  const d = a.details;
  if (d === undefined) return;
  if (!d || typeof d !== "object") {
    err(`${id}: assists.details is {by, regions}`);
    return;
  }
  for (const k of Object.keys(d)) if (!["by", "regions", "note"].includes(k)) err(`${id}: assists.details has an unknown key "${k}"`);
  if (!DETAIL_BY.includes(d.by)) err(`${id}: assists.details.by ${JSON.stringify(d.by)} is not a reading the compiler knows (${DETAIL_BY.join("|")})`);
  if (!Array.isArray(d.regions) || !d.regions.length) {
    err(`${id}: assists.details.regions is a non-empty list`);
    return;
  }
  d.regions.forEach((r, j) => {
    if (!Number.isInteger(r?.page) || r.page < 1) err(`${id}: assists.details.regions[${j}] needs a page`);
    if (["x0", "x1", "y0", "y1"].some((k) => !isNum(r?.[k])) || r.x0 >= r.x1 || r.y0 >= r.y1) {
      err(`${id}: assists.details.regions[${j}] needs a box {x0, x1, y0, y1} with x0 < x1 and y0 < y1`);
    }
  });
}

/** @type {(v: unknown) => boolean} Whether `v` is a finite number. */
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** @type {(g: RollGrid|null|undefined, at: string, id: string) => void} One grid band of a roll table: `keepEmpty`, the one way it finds rows, and its `bands`. */
function rollGridProblems(g, at, id) {
  if (g?.keepEmpty !== undefined && typeof g.keepEmpty !== "boolean") err(`${id}: ${at}.keepEmpty is true or false`);
  // Each of these is a whole way of finding the rows; a band names one.
  const modes = ["bands", "centerDies"].filter((k) => g?.[k] !== undefined && g[k] !== false);
  if (modes.length > 1) err(`${id}: ${at} finds its rows by ${modes.join(" and ")} — keep one`);
  if (g?.bands === undefined) return;
  if (!isNum(g.y0) || !isNum(g.y1)) err(`${id}: ${at} with bands still needs y0 and y1 enclosing them`);
  if (!Array.isArray(g.bands) || !g.bands.length) {
    err(`${id}: ${at}.bands is a non-empty list of [y0, y1] pairs`);
    return;
  }
  g.bands.forEach((b, j) => {
    if (!Array.isArray(b) || b.length !== 2 || !isNum(b[0]) || !isNum(b[1]) || b[0] >= b[1]) err(`${id}: ${at}.bands[${j}] is a [y0, y1] pair with y0 < y1`);
    else if (isNum(g.y0) && isNum(g.y1) && (b[0] < g.y0 || b[1] > g.y1)) err(`${id}: ${at}.bands[${j}] lies outside the grid's y0..y1`);
  });
}

/**
 * What is wrong with the travel mode a map adopts, the one it replaces, and its word on its windows.
 * @param {{travel?: string, travelWas?: string|string[], windows?: unknown}} scene
 */
function travelProblems({ travel, travelWas, windows }) {
  const modes = [["travel", travel], ...[travelWas].flat().map((mode) => ["travelWas", mode])].filter(([, mode]) => mode !== undefined && !TRAVEL_MODES.includes(mode));
  const out = modes.map(([key, mode]) => `${key} ${JSON.stringify(mode)} is not a travel mode (${TRAVEL_MODES.join("|")})`);
  if (windows !== undefined && (windows !== true || !isIndoors(travel))) out.push("windows is true on a delved or walked plan of a building above ground, or left out");
  return out;
}

/** The scene paths whose strings are this module's own vocabulary, never a printed word. */
const SCENE_VOCAB_PATHS = new Set(["scene.grid.family", "scene.grid.units", "scene.cell.units", "scene.travel", "scene.travelWas", "scene.audience"]);
/** The scene paths that may hold a raster key of the same row. */
const SCENE_RASTER_PATHS = new Set(["scene.show", "scene.decode", "scene.routes.serves", "scene.country.serves"]);
/** The scene paths that may hold a page reference. */
const SCENE_PAGE_REF_PATHS = new Set(["scene.routes.ref", "scene.country.points.ref"]);

/** @type {(v: string, key: string) => boolean} Whether a string is no word: a note, an id, a colour or a band section. */
const isStructuralWord = (v, key) => key === "note" || COMPOSITE_ID.test(v) || /^#[0-9a-f]{6}$/i.test(v) || Boolean(bandOfSection(v));

/** @type {(v: string, scenePath: string, rasterKeys: Set<unknown>) => boolean} Whether the string at `scenePath` is this module's vocabulary, a raster key of the row or a page reference. */
function isSceneVocabulary(v, scenePath, rasterKeys) {
  if (SCENE_VOCAB_PATHS.has(scenePath) || WALL_WORDS.has(scenePath) || LIGHT_WORDS.has(scenePath) || RASTER_WORDS.has(scenePath)) return true;
  if (SCENE_RASTER_PATHS.has(scenePath) && rasterKeys.has(v)) return true;
  return ROUTE_WORDS.has(scenePath) || COUNTRY_WORDS.has(scenePath) || (SCENE_PAGE_REF_PATHS.has(scenePath) && PAGE_REF.test(v));
}

/** @type {(v: unknown, key: string, scenePath: string, ctx: {words: string[], rasterKeys: Set<unknown>}) => void} Collect into `ctx.words` each string under `v` that is none of the module's own. */
function collectSceneWords(v, key, scenePath, ctx) {
  if (typeof v === "string") {
    if (!isStructuralWord(v, key) && !isSceneVocabulary(v, scenePath, ctx.rasterKeys)) ctx.words.push(v);
  } else if (Array.isArray(v)) {
    v.forEach((x) => {
      collectSceneWords(x, key, scenePath, ctx);
    });
  } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) collectSceneWords(x, k, `${scenePath}.${k}`, ctx);
}

/**
 * The strings of a scene block that are not this module's own vocabulary. A raster's key stands in `show` and `decode`
 * where a row id would, but only the key of an entry of this same row's `rasters`.
 * @type {(scene: {rasters?: unknown} | undefined) => string[]}
 */
function scenePrintedWords(scene) {
  const rasterKeys = new Set((Array.isArray(scene?.rasters) ? scene.rasters : []).map((r) => r?.key).filter((k) => typeof k === "string"));
  const ctx = { words: [], rasterKeys };
  collectSceneWords(scene ?? {}, "scene", "scene", ctx);
  return ctx.words;
}

/* --- register entries --- */
const seenIds = new Set();
/**
 * Printed surfaces (names and aliases) folded to their comparison key.
 *
 * Two entries printing the SAME name is ordinary and is arbitrated at read
 * time by category rank — a proficiency and a thief skill are both called
 * Climbing. An ALIAS in that collision is not ordinary: an alias exists to
 * make one printed short form resolve, so a second claimant makes it resolve
 * to a coin toss. Only collisions touching an alias are errors.
 */
const surfaces = new Map(); // folded surface -> [{id, what}]
const nameFold = (s) => String(s ?? "").toLowerCase().replaceAll(/[^a-z0-9]/g, "");
function recordSurface(key, id, what) {
  if (!key) return;
  const held = surfaces.get(key);
  if (!held) return void surfaces.set(key, [{ id, what }]);
  for (const prior of held) {
    if (prior.id === id) continue;
    if (what.startsWith("alias") || prior.what.startsWith("alias")) {
      err(`${id}: ${what} collides with ${prior.id} ${prior.what} — one printed surface, two definitions`);
    }
  }
  held.push({ id, what });
}
/**
 * The kinds whose rows say where their item is worn.
 * @type {Set<unknown>}
 */
const SLOTTED = new Set(["kind.adventureItem", "kind.magicItem"]);
/** @type {Map<unknown, unknown>} */
const kindIds = new Map(); // kind id -> its row
const kindRoles = new Map(); // kind id -> role (composite | definition | note | table)
const kindBinds = new Map(); // kind id -> what its entries become (ability)

const kindsDir = path.join(REGISTER, "_kinds");
if (fs.existsSync(kindsDir)) {
  for (const f of fs.readdirSync(kindsDir).sort()) {
    if (!f.endsWith(".json")) continue;
    const k = readJson(path.join(kindsDir, f), `_kinds/${f}`);
    if (!k) continue;
    if (!KIND_ID.test(k.id ?? "")) err(`_kinds/${f}: bad kind id "${k.id}"`);
    kindIds.set(k.id, k);
    kindRoles.set(k.id, k.role);
    if (k.binds !== undefined) {
      if (!BINDS.has(k.binds)) err(`_kinds/${f}: unknown binds "${k.binds}"`);
      kindBinds.set(k.id, k.binds);
    }
    capStrings(k, `_kinds/${f}`);
  }
}

for (const dirent of fs.existsSync(REGISTER) ? fs.readdirSync(REGISTER, { withFileTypes: true }) : []) {
  if (!dirent.isDirectory() || dirent.name.startsWith("_")) continue;
  const bookId = dirent.name;
  if (!REGISTRY[bookId]) err(`register/${bookId}: unknown book directory`);
  for (const f of fs.readdirSync(path.join(REGISTER, bookId)).sort()) {
    if (!f.endsWith(".json")) continue;
    const label = `register/${bookId}/${f}`;
    const arr = readJson(path.join(REGISTER, bookId, f), label);
    if (!arr) continue;
    if (!Array.isArray(arr)) {
      err(`${label}: top level must be an array`);
      continue;
    }
    for (const e of arr) {
      if (e === null) {
        err(`${label}: a row is a record, not null`);
        continue;
      }
      const id = typeof e.id === "string" ? e.id : "?";
      // Composites are book-scoped (mm.griffon). DEFINITIONS are register-scoped
      // and edition-independent (def.prof.alertness) even though their entry row
      // lives under the book that prints them — the same concept can be revised
      // in another book without changing its id.
      if (kindRoles.get(e.kind) === "definition") {
        if (!DEF_ID.test(id)) err(`${label}: bad definition id "${id}" (expect def.<class>.<slug>)`);
      } else {
        if (!COMPOSITE_ID.test(id)) err(`${label}: bad composite id "${id}"`);
        if (!id.startsWith(`${bookId}.`)) err(`${id}: composite id must be book-scoped (${bookId}.*)`);
      }
      if (seenIds.has(id)) err(`duplicate id ${id}`);
      seenIds.add(id);
      const group = typeof e.meta?.group === "string" ? e.meta.group : "";
      rowShapes.set(id, { kind: e.kind, group });
      allRows.set(id, e);
      if (!kindIds.has(e.kind)) err(`${id}: unknown kind "${e.kind}"`);
      if (e.book !== bookId) err(`${id}: book "${e.book}" != directory "${bookId}"`);
      if (!Array.isArray(e.pages) || e.pages.some((p) => !(Number.isInteger(p) && p > 0))) err(`${id}: pages must be positive ints`);
      if (!e.name) err(`${id}: name required`);
      // `meta.role` tags what a place is FOR and is read only off a location row;
      // a value outside the vocabulary would be carried and never acted on.
      if (e.meta?.group !== undefined && e.meta.group !== null && typeof e.meta.group !== "string") err(`${id}: meta.group is a string`);
      if (e.meta?.role !== undefined) {
        if (e.kind !== "kind.location") err(`${id}: meta.role belongs on a location row only`);
        else if (!PLACE_ROLES.includes(e.meta.role)) err(`${id}: meta.role ${JSON.stringify(e.meta.role)} is not a place role (${PLACE_ROLES.join("|")})`);
      }
      for (const problem of rowMetaProblems(e)) err(problem);
      for (const problem of profListSpanProblems(e)) err(problem);
      for (const problem of statCellsShapeProblems(e, id)) err(problem);
      for (const problem of statedFiguresShapeProblems(e, id)) err(problem);
      // `meta.slot` is the place an item row says it is worn, read off an
      // item row only: a wear-slot key, or `none` for a thing nobody wears.
      if (e.meta?.slot !== undefined) {
        if (!SLOTTED.has(e.kind)) err(`${id}: meta.slot belongs on an item row only`);
        else if (e.meta.slot !== "none" && !isWearSlot(e.meta.slot)) err(`${id}: meta.slot ${JSON.stringify(e.meta.slot)} is not a wear slot (none|${Object.keys(WEAR_SLOTS).join("|")})`);
      }
      if (e.meta?.base !== undefined && !(e.kind === "kind.adventureItem" && /^def\.(?:weapon|armor)\.[a-zA-Z0-9]+$/u.test(e.meta.base))) err(`${id}: meta.base is the plain weapon or armor an adventure item is made of`);
      // An ability-bound kind hands `meta.category` to a CONSTRAINED choice
      // field on the ability model. The runtime clamps a value it does not know
      // to the default and warns on every import and update, so the register is
      // where a category outside the vocabulary is caught.
      if (kindBinds.get(e.kind) === "ability") {
        const c = e.meta?.category;
        if (typeof c !== "string" || !(c in ABILITY_CATEGORIES)) {
          err(`${id}: meta.category ${JSON.stringify(c)} is not an ability category (${Object.keys(ABILITY_CATEGORIES).join("|")})`);
        }
      }
      // A constant is a clause in the middle of a paragraph, not a titled
      // block: it has no heading of any kind to locate, so it is anchored by
      // an authored box carrying an `expect` instead. Its assists are checked
      // below in place of the anchor.
      if (e.kind === "kind.picture") {
        // The extraction for the picture on one page: no text anchor (the compiler
        // proves the XObject is painted there), identified by its page.
        if (e.anchor !== undefined) err(`${id}: a picture row has no text anchor — the compiler checks the XObject is painted on the page`);
        if (e.pages?.length !== 1) err(`${id}: a picture row reads the picture of one page`);
        else if (e.name !== `Picture ${e.pages[0]}` || id !== `${bookId}.picture${e.pages[0]}`) err(`${id}: the picture row of p.${e.pages[0]} is named "Picture ${e.pages[0]}" and has the id "${bookId}.picture${e.pages[0]}"`);
        for (const problem of pictureProblems(e.picture, false)) err(`${id}: picture ${problem}`);
        pictureRows.push(e);
      } else if (e.ocr !== undefined) {
        // An entry that reads its fields through a picture's text: `ocr` in
        // place of an anchor, one instruction per field, checked once every
        // picture row is known.
        if (e.anchor !== undefined) err(`${id}: a row that reads a picture has no text anchor, and so no "anchor" beside its "ocr"`);
        if (!e.ocr || typeof e.ocr !== "object" || Array.isArray(e.ocr) || !Object.keys(e.ocr).length) err(`${id}: ocr is an object of field to instruction`);
        else ocrRows.push(e);
      } else if (e.kind === "kind.constant") {
        const a = e.assists ?? {};
        if (!a.expect?.box || typeof a.expect.text !== "string") err(`${id}: constant needs assists.expect {box, text}`);
        if (!a.value?.box) err(`${id}: constant needs assists.value {box}`);
        // The anchor must not contain the value it guards, or the number ships
        // in the cookbook after all. Edition names glue their digit to a letter
        // ("3E", "5E"), so only a STANDALONE number is the value leaking.
        if (/(?:^|[^A-Z0-9])\d+(?![A-Z])/i.test(a.expect?.text ?? "")) {
          err(`${id}: expect text carries a standalone number — anchor on a clause without the value`);
        }
      } else if (e.kind === "kind.settingTable") {
        // A setting table is a sidebar list with no heading of its own: the
        // printed column header framed by nameExpect is its anchor, and the
        // rows box bounds what the compiler reads. The header must be a word,
        // never a value, for the same reason a constant's clause must be.
        const a = e.assists ?? {};
        if (!a.nameExpect?.box || typeof a.nameExpect.text !== "string") err(`${id}: settingTable needs assists.nameExpect {box, text}`);
        for (const problem of settingRowsProblems(a)) err(`${id}: ${problem}`);
        if (/(?:^|[^A-Z0-9])\d+(?![A-Z])/i.test(a.nameExpect?.text ?? "")) {
          err(`${id}: expect text carries a standalone number — anchor on a header word without the value`);
        }
      } else if (e.kind === "kind.scene") {
        // A scene extraction is geometry over a page: it has no text anchor (the
        // compiler bakes the map image's placement as one) and it may name
        // things ONLY by id. Any other word in it would be a printed name
        // shipping inside a row that exists to avoid exactly that.
        if (e.anchor !== undefined) err(`${id}: a scene has no text anchor — the compiler bakes the image placement`);
        if (!e.scene || typeof e.scene !== "object") err(`${id}: scene needs a "scene" block`);
        // A grid block's family and units are this module's vocabulary, gated
        // by shape here rather than passed as words.
        const grid = e.scene?.grid;
        if (grid !== undefined) {
          const c = e.scene.crop;
          const crop = c && ["x", "y", "w", "h"].every((k) => typeof c[k] === "number") ? c : null;
          for (const problem of gridProblems(grid, crop)) err(`${id}: scene.${problem}`);
          for (const k of Object.keys(grid && typeof grid === "object" ? grid : {})) if (!GRID_KEYS.has(k)) err(`${id}: scene.grid has an unknown key "${k}"`);
        }
        // The travel mode a map adopts is this module's vocabulary too.
        for (const problem of travelProblems(e.scene ?? {})) err(`${id}: scene.${problem}`);
        // A walls block is checked before compile, so a row over the corrections
        // cap fails at the lint, and one over the budget is warned.
        if (e.scene?.walls !== undefined) {
          const c = e.scene.crop;
          const cropOk = c && ["x", "y", "w", "h"].every((k) => typeof c[k] === "number");
          if (cropOk) for (const problem of tracedProblems(e.scene)) err(`${id}: scene.${problem}`);
          if (cropOk) for (const advice of wallsWarnings(e.scene.walls, e.scene)) console.error(`WARN ${id}: scene.${advice}`);
        }
        if (e.scene?.lights !== undefined) {
          const c = e.scene.crop;
          const cropOk = c && ["x", "y", "w", "h"].every((k) => typeof c[k] === "number");
          if (cropOk) for (const problem of lightsProblems(e.scene.lights, e.scene)) err(`${id}: scene.${problem}`);
        }
        // A region's output and its input pictures state their own fields; any
        // one of the fields asks for its block, so a half-written row is read.
        if (["frame", "show", "decode", "rasters"].some((k) => e.scene?.[k] !== undefined)) {
          for (const problem of outputProblems(e.scene, RASTERS)) err(`${id}: scene.${problem}`);
        }
        for (const problem of inputProblems(e.scene)) err(`${id}: scene.${problem}`);
        const words = scenePrintedWords(e.scene);
        if (words.length) err(`${id}: a scene names things by id only — found ${words.slice(0, 3).map((w) => JSON.stringify(w.slice(0, 24))).join(", ")}`);
      } else if (e.kind === SCENE_ZONE_KIND) {
        // A zone is geometry over another row's page and names everything by
        // id; its label and id are built from its ordinal, and it has no text
        // anchor because its scene locates it.
        if (e.anchor !== undefined) err(`${id}: a zone has no text anchor — it is located by its scene`);
        const n = /^Zone (\d+)$/.exec(e.name ?? "")?.[1];
        if (!n) err(`${id}: a zone is named "Zone <n>"`);
        else if (id !== `${bookId}.zone${n}`) err(`${id}: a zone named "Zone ${n}" has the id "${bookId}.zone${n}"`);
        const z = e.zone;
        if (!z || typeof z !== "object") err(`${id}: zone needs a "zone" block`);
        else {
          for (const k of Object.keys(z)) if (!ZONE_KEYS.has(k)) err(`${id}: zone has an unknown key "${k}"`);
          for (const problem of zoneProblems({ ...z, table: undefined, place: undefined })) err(`${id}: zone.${problem}`);
          if (z.scene !== undefined && !COMPOSITE_ID.test(String(z.scene))) err(`${id}: zone.scene must be a scene row's id`);
          if (z.table !== undefined && !(typeof z.table === "string" && COMPOSITE_ID.test(z.table) && z.table.startsWith(`${bookId}.`))) {
            err(`${id}: zone.table must be a roll table id of this book (${bookId}.*)`);
          }
          if (z.place !== undefined && !(typeof z.place === "string" && COMPOSITE_ID.test(z.place) && z.place.startsWith(`${bookId}.`))) {
            err(`${id}: zone.place must be a place id of this book (${bookId}.*)`);
          }
          zoneRows.push({ id, scene: z.scene, table: z.table, place: z.place });
        }
      } else if (e.kind === "kind.sceneLink") {
        // Geometry between scenes, located by them: no text anchor, and a
        // block checked against every scene row once all are read.
        for (const problem of ordinalProblems(e, bookId)) err(problem);
        linkRows.push(e);
      } else if (e.kind === "kind.terrainKey" || e.kind === ROUTE_KEY_KIND || e.kind === TRADE_ROUTE_KIND) {
        // A hint is a box over a printing, proved by the compiler: no text
        // anchor, and a label and id built from its ordinal.
        for (const problem of ordinalProblems(e, bookId)) err(problem);
      } else {
        // One locator per anchor. `as` is not a second one: it says which sort
        // of heading a hash is to be sought among, because a hash locates a
        // name the row may not spell and so cannot be compared word by word.
        // The compiler searches display headings, run-in lines and statline
        // labels by it and can answer to nothing else; a hash without `as` is
        // a display heading. Beside a key number `as` can only be "runin": a
        // key printed at a paragraph's start instead of as a heading.
        // `y` is no locator either: a statline label's line height, which picks
        // the block's own run where an intro's run-in label spells the same letters.
        const anchorKeys = Object.keys(e.anchor ?? {}).filter((k) => k !== "as" && k !== "y");
        if (e.anchor?.y !== undefined && !(Number.isFinite(e.anchor.y) && e.anchor.as === "label" && e.kind === "kind.npc")) {
          err(`${id}: anchor.y is a number and belongs only to an npc's hash anchor read as a label`);
        }
        if (!isRoomRow(e) && (anchorKeys.length !== 1 || !["display", "runin", "label", "subheading", "number", "hash"].includes(anchorKeys[0]))) {
          err(`${id}: anchor must have exactly one of display|runin|label|subheading|number|hash`);
        }
        if (e.anchor?.as !== undefined) {
          if (e.anchor.number !== undefined) {
            if (e.anchor.as !== "runin") err(`${id}: beside anchor.number, anchor.as is "runin" or absent`);
          } else if (e.anchor.hash === undefined) err(`${id}: anchor.as names the sort of heading a hash or key number is sought among — it belongs only beside anchor.hash or anchor.number`);
          else if (!ANCHOR_SORTS.includes(e.anchor.as)) err(`${id}: anchor.as ${JSON.stringify(e.anchor.as)} is not a heading sort the compiler searches (${ANCHOR_SORTS.join("|")})`);
        }
        if (ORDINAL_KINDS[e.kind]) for (const problem of ordinalProblems(e, bookId)) err(problem);
        if (e.kind === "kind.magicItem") for (const problem of magicItemProblems(e, bookId, MAGIC_CATEGORIES)) err(problem);
        // A person the book names is its expression exactly as a place's name
        // is: the row is labelled and identified by its ordinal and anchors by
        // the key of the name's letters, so no printed word of it ships.
        if (e.kind === "kind.npc") {
          const n = /^NPC (\d+)$/.exec(e.name ?? "")?.[1];
          if (!n) err(`${id}: an npc is named "NPC <n>" — its printed name is read at import`);
          else if (id !== `${bookId}.npc${n}`) err(`${id}: an npc named "NPC ${n}" has the id "${bookId}.npc${n}"`);
          if (e.anchor?.hash === undefined) err(`${id}: an npc anchors by hash, never by its printed words`);
        }
        // A keyed place is the book's own proper name under a key number. The
        // number is a pointer and ships; the words are read off the Judge's page
        // at import (`printed-name.mjs`), so the row carries neither — a label
        // built from the number, an id built from the number, and no `display`.
        // A region's keyed site is the same pointer under its own label: "Site
        // <n>", id "<book>.site<n>". A keyed area of a key space takes its
        // label and id from the space instead (`spaceProblems`, below).
        const number = e.anchor?.number;
        const region = e.kind === "kind.location" ? regionGroupOf(e.meta?.group) : null;
        const [label, stem] = region?.kind === "site" ? ["Site", "site"] : ["POI", "poi"];
        if (number !== undefined) {
          if (typeof number !== "string" || !KEY_NUMBER.test(number)) err(`${id}: anchor.number ${JSON.stringify(number)} is not a printed key number like "30.", "20/20U." or "1-3."`);
          else if (e.meta?.space === undefined) {
            const bare = bareKey(number);
            if (e.name !== `${label} ${bare}`) err(`${id}: a row anchored by number is named "${label} ${bare}" — its printed name is read at import`);
            if (id !== `${bookId}.${stem}${bare.split("/", 1)[0]}`) err(`${id}: a row anchored by number has the id "${bookId}.${stem}${bare.split("/", 1)[0]}"`);
          }
        }
        if (e.anchor?.hash !== undefined && !PRINT_KEY.test(String(e.anchor.hash))) err(`${id}: anchor.hash must be a printKey (base-36)`);
        if (e.kind === "kind.location" && group.endsWith(" — Points of Interest") && number === undefined) {
          err(`${id}: a keyed place in a "— Points of Interest" group anchors by number, never by its printed words`);
        }
        if (region?.kind === "site") for (const problem of siteProblems(e, bookId)) err(problem);
        if (region?.kind === "pin") for (const problem of mapPlaceProblems(e, bookId)) err(problem);
        if (region?.kind === "overview" && e.anchor?.hash === undefined) {
          err(`${id}: a region's overview in the "Region — Overview" group anchors by hash, never by its printed words`);
        }
        if (e.kind === "kind.organisation") checkOrganisation(e, id, bookId);
        if (e.kind === "kind.strengthGrid") checkStrengthGrid(e, id, bookId);
        if (e.kind === "kind.domainRecord") {
          for (const problem of domainProblems(e, bookId)) err(problem);
          domainRows.push(e);
        }
      }
      // An alias is a SECOND PRINTED SURFACE for a name this register already
      // owns — never a new name for something the module does not ship. It
      // therefore may not repeat its own entry's name, and may not collide
      // with any other entry's name or alias, which would make the surface
      // index answer one printed word with two definitions.
      if (e.aliases !== undefined) {
        if (!Array.isArray(e.aliases)) err(`${id}: aliases must be an array`);
        else {
          for (const a of e.aliases) {
            if (typeof a !== "string" || !a.trim()) err(`${id}: every alias must be a non-empty string`);
            else if (nameFold(a) === nameFold(e.name)) err(`${id}: alias "${a}" repeats the entry's own name`);
            else recordSurface(nameFold(a), id, `alias "${a}"`);
          }
        }
      }
      if (e.name) recordSurface(nameFold(e.name), id, "name");
      // An icon must at least be SHAPED like a path every seat is guaranteed
      // to have: Foundry core ("icons/...") or the ACKS system's own tree
      // ("systems/acks/assets/icons/..." — the system is a hard dependency).
      // Whether the file exists can only be checked against an install, and
      // CI has none — but a typo'd path renders as a broken image on every
      // seat, so the cheap half of the check is worth having.
      // `tools/importer/propose-icons.mjs --search` lists real paths from an install.
      if (e.icon !== undefined && (typeof e.icon !== "string" || !/^(icons|systems\/acks\/assets\/icons)\/[\w./-]+\.(webp|svg|png|jpg)$/.test(e.icon))) {
        err(`${id}: icon must be a core or acks-system path like "icons/svg/eye.svg" (got ${JSON.stringify(e.icon)})`);
      }
      // The niche path points into an OPTIONAL module, so it must be a module
      // path (never a core one) and must be paired with a core `icon` — that
      // pairing is what keeps a seat without the pack from seeing nothing.
      if (e.iconNiche !== undefined) {
        if (typeof e.iconNiche !== "string" || !/^modules\/[\w-]+\/[\w./-]+\.(webp|svg|png|jpg)$/.test(e.iconNiche)) {
          err(`${id}: iconNiche must be a module path like "modules/game-icons-net/blacktransparent/x.svg" (got ${JSON.stringify(e.iconNiche)})`);
        } else if (!e.icon) {
          err(`${id}: iconNiche needs a core "icon" beside it — a seat without that module would get nothing`);
        }
      }
      for (const [name, t] of Object.entries(e.class?.tables ?? {})) checkColQualifiers(t.cols, id, `table "${name}"`);
      if (e.kind === "kind.rolltable") checkRollTable(e, id);
      for (const problem of specConditionProblems([...(e.effects ?? []), ...(e.rolls ?? [])])) err(`${id}: ${problem}`);
      if (e.kind === "kind.spell") for (const problem of spellExtractionProblems({ effects: e.effects, values: e.values })) err(`${id}: ${problem}`);
      capStrings(e, id);
    }
  }
}

/* --- pictures: one extraction a page, and every row that reads a picture has its page's --- */
{
  const seen = new Map(); // `${book}:${page}` -> id
  for (const e of pictureRows) {
    const key = `${e.book}:${e.pages?.[0]}`;
    if (seen.has(key)) err(`${e.id}: p.${e.pages?.[0]} has a second picture row beside ${seen.get(key)}`);
    seen.set(key, e.id);
  }
  for (const e of ocrRows) {
    const pages = new Set(pictureRows.filter((p) => p.book === e.book).map((p) => p.pages?.[0]));
    for (const [field, spec] of Object.entries(e.ocr)) {
      const { unread, ...then } = spec ?? {};
      const instr = { op: "ocr", page: e.pages?.[0], then, ...(unread !== undefined ? { unread } : {}) };
      for (const problem of ocrProblems(instr, pages)) err(`${e.id}: ocr.${field} ${problem}`);
    }
  }
}

/* --- scenarios and roster links: rules that hold between rows --- */
for (const problem of [...scenarioProblems(allRows), ...rosterProblems(allRows), ...assignmentProblems(allRows), ...labelProblems(allRows)]) err(problem);

/* --- organisations: every id a block names is a real row of the right sort --- */
for (const { id, o } of orgRows) {
  const want = (key, value, test, what) => {
    const shape = rowShapes.get(value);
    const line = lineCreatureOf(value);
    // A creature made from a room's own stat line has no row; the compile proves the line.
    if (!shape && line && test === isPerson && isPlace(rowShapes.get(line.place) ?? { group: "" })) return;
    if (!shape) err(`${id}: organisation.${key} names "${value}", which no row defines`);
    else if (!test(shape)) err(`${id}: organisation.${key} names "${value}", which is not ${what}`);
  };
  const isPlace = (s) => s.kind === "kind.location" && !s.group.endsWith(" — Overview");
  const isPerson = (/** @type {{kind: string}} */ s) => s.kind === "kind.npc" || s.kind.startsWith("kind.monster");
  const isQuarter = (s) => s.kind === "kind.location" && s.group.endsWith(" — Overview") && !regionGroupOf(s.group);
  // A person is an id or `{id, hidden}`; the id is what must resolve either way,
  // so an id hidden behind a concealed tie is checked like any other.
  const personId = (v) => (typeof v === "string" ? v : typeof v?.id === "string" ? v.id : "");
  if (typeof o.seat === "string") want("seat", o.seat, isPlace, "a keyed place");
  if (personId(o.leader)) want("leader", personId(o.leader), isPerson, "a person or a creature");
  for (const v of Array.isArray(o.holdings) ? o.holdings : []) want("holdings", v, isPlace, "a keyed place");
  for (const v of Array.isArray(o.members) ? o.members : []) if (personId(v)) want("members", personId(v), isPerson, "a person or a creature");
  for (const v of Array.isArray(o.controls) ? o.controls : []) want("controls", v, isQuarter, "a quarter's overview");
  for (const r of Array.isArray(o.relations) ? o.relations : []) {
    if (typeof r?.to === "string") want("relations", r.to, (s) => s.kind === "kind.organisation", "an organisation");
  }
}

/* --- strength grids: every column belongs to an organisation row --- */
for (const { id, orgs } of strengthRows) {
  for (const org of new Set(orgs)) {
    const shape = rowShapes.get(org);
    if (!shape) err(`${id}: strength names "${org}", which no row defines`);
    else if (shape.kind !== "kind.organisation") err(`${id}: strength names "${org}", which is not an organisation`);
  }
}

/* --- domain records: the market, the ruler and each vassal are real rows of the right sort, and a vassal is one liege's --- */
{
  const liegeOf = new Map(); // vassal id -> the domain row that lists it
  const marketOf = new Map(); // book + market -> the domain row standing on it
  for (const e of domainRows) {
    const { id } = e;
    const market = `${e.book}.${e.meta?.market}`;
    if (rowShapes.get(market)?.kind !== "kind.marketRecord") err(`${id}: meta.market names ${market}, which is no market record of the book`);
    if (marketOf.has(market)) err(`${id}: ${market} is already the market of ${marketOf.get(market)}; one market is one domain row`);
    else marketOf.set(market, id);
    const ruler = e.domain?.ruler;
    if (typeof ruler === "string") {
      if (!rowShapes.has(ruler)) err(`${id}: domain.ruler names "${ruler}", which no row defines`);
      else if (rowShapes.get(ruler).kind !== "kind.npc") err(`${id}: domain.ruler names "${ruler}", which is not a person`);
    }
    for (const [key, to] of Object.entries(e.domain?.vassals ?? {})) {
      if (typeof to !== "string") continue;
      if (!rowShapes.has(to)) err(`${id}: domain.vassals.${key} names "${to}", which no row defines`);
      else if (rowShapes.get(to).kind !== "kind.domainRecord") err(`${id}: domain.vassals.${key} names "${to}", which is not a domain record`);
      else if (liegeOf.has(to)) err(`${id}: domain.vassals.${key} names "${to}", which ${liegeOf.get(to)} already lists; a vassal has one liege`);
      else liegeOf.set(to, id);
    }
  }
}

/* --- zones: the scene is an extraction row (any book's), the table a list row --- */
for (const { id, scene, table, place } of zoneRows) {
  const target = rowShapes.get(scene);
  if (typeof scene === "string" && target?.kind !== "kind.scene") err(`${id}: zone.scene names "${scene}", which is no scene row`);
  if (table !== undefined && rowShapes.has(table) && rowShapes.get(table).kind !== "kind.rolltable") err(`${id}: zone.table names "${table}", which is not a roll table`);
  else if (table !== undefined && !rowShapes.has(table)) err(`${id}: zone.table names "${table}", which no row defines`);
  if (place !== undefined && rowShapes.has(place) && rowShapes.get(place).kind !== "kind.location") err(`${id}: zone.place names "${place}", which is not a place`);
  else if (place !== undefined && !rowShapes.has(place)) err(`${id}: zone.place names "${place}", which no row defines`);
}

/* --- an ability's spellcastingMod rows: shape, words, and tokens that name a row or capability the register defines --- */
{
  const tokens = new Set();
  for (const [id, row] of allRows) {
    tokens.add(id);
    tokens.add(capabilityForId(id));
    for (const p of row.meta?.provides ?? []) tokens.add(String(p).toLowerCase());
    if (row.assists?.aliasOf) tokens.add(capabilityForId(row.assists.aliasOf));
  }
  for (const [id, row] of allRows) {
    for (const problem of spellcastingModProblems(row.effects, { selfId: id, tokenKnown: (t) => tokens.has(String(t).toLowerCase()) })) err(`${id}: ${problem}`);
  }
}

/* --- between rows: key spaces and parents, pairs across books, scene links, a book's region map, the pictures of a region output, ACKS adventure isolation --- */
for (const problem of spaceProblems(allRows)) err(problem);
for (const problem of lairOfProblems(allRows)) err(problem);
for (const problem of pairProblems(allRows)) err(problem);
for (const problem of partyProblems(allRows)) err(problem);
for (const problem of magicItemKeyProblems(allRows)) err(problem);
for (const problem of powersProblems(allRows, kindIds)) err(problem);
for (const problem of magicItemPairProblems(allRows, coreTypeOf)) err(problem);
for (const problem of marketColumnProblems(allRows)) err(problem);
for (const problem of erratumProblems(allRows, errataIdsOf(fs.existsSync(ERRATA) ? fs.readFileSync(ERRATA, "utf8") : ""))) err(problem);
for (const problem of regionMapProblems(allRows)) err(problem);
for (const problem of regionInputProblems(allRows, RASTERS, REGISTRY)) err(problem);
const shares = regionShares(allRows, RASTERS);
for (const problem of shares.problems) err(problem);
for (const advice of shares.warnings) console.error(`WARN ${advice}`);
for (const problem of isolationProblems(allRows, REGISTRY)) err(problem);
for (const problem of terrainKeyProblems(allRows)) err(problem);
for (const problem of routeKeyProblems(allRows)) err(problem);
for (const problem of tradeRouteProblems(allRows)) err(problem);
// The compile drops a region map whose terrain recipe is refused, so the refusal is said here, without the book.
for (const o of allRows.values()) {
  if (o.kind !== "kind.scene" || !isRegionOutput(o.scene)) continue;
  for (const problem of countryProblems(o.scene.country, o.scene.decode)) err(`${o.id}: ${problem}`);
}
for (const problem of scenePartProblems(allRows)) err(problem);
for (const e of linkRows) for (const problem of sceneLinkProblems(e, allRows)) err(problem);

/* --- reference registers --- */
const refsDir = path.join(REGISTER, "_refs");
if (fs.existsSync(refsDir)) {
  for (const f of fs.readdirSync(refsDir).sort()) {
    if (!f.endsWith(".json")) continue;
    const label = `_refs/${f}`;
    const r = readJson(path.join(refsDir, f), label);
    if (!r) continue;
    // The compiler keys every table by `registry` (`refs[r.registry] = r`), so a
    // file that omits it lands under the literal key "undefined" — reachable by
    // nothing, and clobbered by the next file that omits it too. Requiring the
    // key to MATCH THE BASENAME keeps one obvious name per table and makes a
    // collision impossible, since two files cannot share a filename.
    if (r.registry !== f.replace(/\.json$/, "")) {
      err(`${label}: registry "${r.registry}" must equal the file's basename`);
    }
    if (!SHAPES.has(r.shape)) err(`${label}: bad shape "${r.shape}"`);
    if (r.shape === "table") {
      if (!r.table || typeof r.table !== "object") err(`${label}: table shape requires "table"`);
      if (String(r.registry).endsWith("Replacement")) for (const problem of replacementProblems(r.table, allRows, r.registry)) err(`${label}: ${problem}`);
    } else {
      for (const [token, row] of Object.entries(r.tokens ?? {})) {
        if (token.length > MAX_STR) err(`${label}: token "${token.slice(0, 20)}…" too long`);
        if (row.ref && !DEF_ID.test(row.ref)) err(`${label}: token "${token}" bad ref "${row.ref}"`);
        if (row.ref && !(r.nodes ?? {})[row.ref]) err(`${label}: token "${token}" ref ${row.ref} has no node in this registry`);
        // A row's `text` names the line in place of its token (`executor.mjs` `lookup`), and may only trim it:
        // a whole-word run of the printed token, never a word the page does not print there.
        if ("text" in row && !wordRunOf(row.text, token)) err(`${label}: token "${token}" text "${row.text}" is not a whole-word run of the token`);
      }
      for (const [id, node] of Object.entries(r.nodes ?? {})) {
        if (!DEF_ID.test(id)) err(`${label}: bad node id "${id}"`);
        for (const [, ed] of Object.entries(node.editions ?? {})) {
          if (ed.book && !REGISTRY[ed.book]) err(`${label}: ${id} unknown edition book "${ed.book}"`);
        }
      }
    }
    capStrings(r, label);
  }
}

/* --- compiled cookbook (when present) --- */
if (fs.existsSync(COOKBOOK)) {
  // index.json names which cookbook files exist; it is not itself a cookbook.
  const idx = readJson(path.join(COOKBOOK, "index.json"), "cookbook/index.json");
  if (idx) {
    for (const key of ["books", "content"]) {
      if (!Array.isArray(idx[key])) err(`cookbook/index.json: "${key}" must be an array`);
      for (const name of idx[key] ?? []) {
        if (!fs.existsSync(path.join(COOKBOOK, `${name}.json`))) err(`cookbook/index.json: ${key} names missing "${name}.json"`);
      }
    }
  }
  for (const f of fs.readdirSync(COOKBOOK).sort()) {
    if (!f.endsWith(".json") || f === "index.json") continue;
    const label = `cookbook/${f}`;
    const cb = readJson(path.join(COOKBOOK, f), label);
    if (!cb) continue;
    if (!["acks-cookbook/1", "acks-cookbook/2", "acks-cookbook/3"].includes(cb.schema)) err(`${label}: bad schema "${cb.schema}"`);
    capStrings(cb, label);
    // A compiled scene is checked against the entries it was compiled beside:
    // an extraction whose place was since dropped, or whose band is no longer a
    // row of its list, fails here and not at a Judge's table.
    const known = extractionContext(cb.entries);
    for (const [id, sc] of Object.entries(cb.scenes ?? {})) {
      if (cb.entries?.[id]) err(`${label}: scenes.${id} shares its id with an entry`);
      // A zone row shares the map with the extractions; its figures are value
      // instructions, checked like an entry's.
      if (sc.kind === SCENE_ZONE_KIND) {
        for (const problem of zoneProblems(sc.zone, known)) err(`${label}: scenes.${id} ${problem}`);
        for (const [field, instr] of Object.entries(sc.zone?.fields ?? {})) {
          if (instr.op !== "value" || !PATTERNS.has(instr.pattern)) err(`${label}: scenes.${id}.${field} must be a value instruction with a known pattern`);
        }
        continue;
      }
      // A link is ids and boxes; its ends are checked against every book's
      // extractions by the coherence suite.
      if (sc.kind === SCENE_LINK_KIND) {
        if (!isLinkRow(sc)) err(`${label}: scenes.${id} is a link with no mode or fewer than two ends`);
        if (sc.link?.note !== undefined || (sc.link?.ends ?? []).some((end) => end?.note !== undefined)) err(`${label}: scenes.${id} ships its authoring note`);
        continue;
      }
      if (sc.kind !== "kind.scene") err(`${label}: scenes.${id} has kind "${sc.kind}"`);
      const r = sc.scene ?? {};
      // A region's output has a frame and no page of its own: it is held to
      // `outputProblems`, and carries no placement and no authoring note.
      if (isRegionOutput(r)) {
        for (const problem of outputProblems(r, RASTERS)) err(`${label}: scenes.${id} ${problem}`);
        if (r.note !== undefined) err(`${label}: scenes.${id} ships its authoring note`);
        if (r.page !== undefined || r.placement !== undefined) err(`${label}: scenes.${id} is an output and has no page picture of its own`);
        continue;
      }
      if (!Number.isInteger(r.page) || r.page < 1) err(`${label}: scenes.${id} needs a page`);
      if (!r.placement || ["x", "y", "w", "h"].some((k) => typeof r.placement[k] !== "number")) err(`${label}: scenes.${id} carries no baked image placement`);
      if (r.note !== undefined) err(`${label}: scenes.${id} ships its authoring note`);
      for (const problem of extractionProblems(r, known)) err(`${label}: scenes.${id} ${problem}`);
      new Set((r.covers ?? []).map((c) => c.of)).forEach((of) => of && !cb.scenes[of]?.scene?.crop && err(`${label}: scenes.${id} covers copy from "${of}", which is not a map of this book`));
    }
    // A hint is the box that holds its line, the hash and span the compiler
    // proved, and the name key; nothing printed rides along. Hints sit apart
    // from `scenes`, which every reader takes as the book's maps.
    // A road network's or a river's hints sit in `routeKeys`, shaped the same.
    for (const [section, kind, what] of [["terrainKeys", TERRAIN_KEY_KIND, "terrain key"], ["routeKeys", ROUTE_KEY_KIND, "route key"], ["tradeRoutes", TRADE_ROUTE_KIND, "trade route"]]) {
      for (const [id, tk] of keyedRows(cb, section, (said) => err(`${label}: ${said}`))) {
        if (cb.entries?.[id] || cb.scenes?.[id]) err(`${label}: ${section}.${id} shares its id with an entry or a scene`);
        if (tk.kind !== kind) err(`${label}: ${section}.${id} has kind "${tk.kind}"`);
        const instr = tk.key?.fields?.text;
        if (!tk.key || typeof tk.key.hash !== "string" || !Array.isArray(tk.key.at)) err(`${label}: ${section}.${id} is a ${what} without its hash and span`);
        if (instr?.op !== "value" || instr.pattern !== "raw") err(`${label}: ${section}.${id}.text must be a raw value instruction`);
        for (const k of Object.keys(tk.key ?? {})) if (!["hash", "at", "name", "depth", "current", "fields"].includes(k)) err(`${label}: ${section}.${id} has an unknown key "${k}"`);
      }
    }
    // A picture extraction is read by the `ocr` instructions of its page; a page
    // may have one, and an instruction names a page that does.
    const pictureExtractions = new Set(Object.keys(cb.pictures ?? {}).map(Number));
    for (const [page, p] of Object.entries(cb.pictures ?? {})) {
      if (!Number.isInteger(Number(page)) || Number(page) < 1) err(`${label}: pictures.${page} is not a page`);
      for (const problem of pictureProblems(p, true)) err(`${label}: pictures.${page} ${problem}`);
    }
    for (const [id, e] of Object.entries(cb.entries ?? {})) {
      // Needs no book, so a cookbook edited apart from its register fails on every machine.
      for (const problem of staleProblems(id, allRows.get(id), e)) err(`${label}: ${problem}`);
      for (const problem of statCellsShapeProblems(e, id)) err(`${label}: ${problem}`);
      for (const problem of statedFiguresShapeProblems(e, id)) err(`${label}: ${problem}`);
      for (const problem of specConditionProblems([...(e.fields?.effects?.specs ?? []), ...(e.fields?.rolls?.specs ?? [])])) err(`${label}: ${id} ${problem}`);
      if (e.kind === "kind.spell") for (const problem of spellExtractionProblems({ effects: e.fields?.effects?.specs, values: e.fields?.values?.specs })) err(`${label}: ${id} ${problem}`);
      for (const problem of spellcastingModProblems(e.fields?.effects?.specs, { selfId: id })) err(`${label}: ${id} ${problem}`);
      for (const [field, instr] of Object.entries(e.fields ?? {})) {
        for (const problem of instrProblems(instr)) err(`${label}: ${id}.${field} ${problem}`);
        if (instr.op === "ocr") for (const problem of ocrProblems(instr, pictureExtractions)) err(`${label}: ${id}.${field} ${problem}`);
      }
    }
  }
}

/* --- cross-references: every class award and matrix row names a real def --- */
if (fs.existsSync(COOKBOOK)) {
  const defIds = new Set();
  for (const f of fs.readdirSync(COOKBOOK)) {
    if (!f.endsWith(".json") || f === "index.json") continue;
    const cb = readJson(path.join(COOKBOOK, f), `cookbook/${f}`);
    for (const id of Object.keys(cb?.entries ?? {})) defIds.add(id);
  }
  const classes = readJson(path.join(COOKBOOK, "classes.json"), "cookbook/classes.json");
  for (const [id, e] of Object.entries(classes?.entries ?? {})) {
    for (const a of e.awards ?? []) {
      const unresolved = [a.ref, a.needs].filter((ref) => String(ref ?? "").startsWith("def.") && !defIds.has(ref));
      if (unresolved.length) err(`${id}: award ref "${unresolved.join(", ")}" resolves to no cookbook entry`);
      // An award's note shows on the class sheet's award row.
      const note = noteProblem(a.note);
      if (note) err(`${id}: award ${note}`);
      // A choice award names its options as refs — each must resolve too.
      for (const ref of a.choice?.refs ?? []) {
        if (ref.startsWith("def.") && !defIds.has(ref)) err(`${id}: choice option ref "${ref}" resolves to no cookbook entry`);
      }
    }
  }
  const matrix = readJson(path.join(REGISTER, "_refs", "powerSource.json"), "_refs/powerSource.json");
  for (const [cls, rows] of Object.entries(matrix?.table ?? {})) {
    for (const r of rows ?? []) {
      if (r.ref && r.ref.startsWith("def.") && !defIds.has(r.ref)) err(`powerSource.${cls}: ref "${r.ref}" resolves to no cookbook entry`);
    }
  }
}

/* --- the lists play asks (`cookbook/play`) are what this cookbook compiles to --- */
for (const [name, lookup] of fs.existsSync(COOKBOOK) ? Object.entries(await playLookups(COOKBOOK)) : []) {
  if (!isDeepStrictEqual(readJson(path.join(COOKBOOK, "play", `${name}.json`), `cookbook/play/${name}.json`), lookup)) err(`cookbook/play/${name}.json is stale: run node tools/importer/play-lookups.mjs`);
}

for (const { id, part } of lostParts(allRows)) err(`${id}: scene.walls joins ${part}, which is no traced map with those storeys`);
for (const { id, type } of lostDoorTypes(allRows)) err(`${id}: scene.doors names "${type}", which is no kind of door`);

if (errors.length) {
  console.error(`register lint: ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`register lint OK (${seenIds.size} entr(ies), ${kindIds.size} kind(s)).`);
