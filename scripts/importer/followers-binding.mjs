/**
 * Followers assembly: the raw RR pp. 334-337 reads → the four engine tables
 * the follower roll reads (`henchmen/rules/followers.mjs`).
 *
 * The extractions (`books/rr/table-extractions-followers.mjs`, document `followers`)
 * read the class grid's cells, each troop page's label and type columns, and
 * the companion level sentence as printed, and copy beside them the spans the
 * extraction map states for each row (`table-extractions-followers-cells.mjs`).
 * This binding turns them into tables through `transforms/follower-cells.mjs`,
 * which proves each cell against its spans and reads it; the binding matches no
 * word and names no row:
 *
 * - `followersByClass`: one row per class, `class` its lowercased label, the
 *   stronghold's name and value, the grants its Followers Gained cell reads
 *   to, and `troopTables`, the troop groups whose heading names the class.
 * - `troopTypeTables`: `tables` holds each group's bands under the id
 *   `troops1`, `troops2`… the page states, `labels` its heading as printed.
 * - `companionLevel`: the level bands of the companion roll.
 * - `followerLoyalty`: `fanatic.classes`, the classes whose special rules
 *   cell carries the followers' loyalty-and-morale clause.
 *
 * Each table assembles on its own, and a page, a row or a cell that does not
 * hold its stated places costs its own table or place and nothing beside it:
 * it is blank, and `blank` names the place (never the text). No kind, level or
 * die is defaulted. No value ships: every figure arrives from the Judge's own
 * book.
 */
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { getLayer, PRIORITY } from "../lib/tables.mjs";
import { assembledDoc } from "./produces.mjs";
import {
  cellText, readBand, readCompanionBands, readGained, readHeading, readLoyaltyMark, readStronghold, sealProblems,
} from "./transforms/follower-cells.mjs";

/** The raw document the extractions read into; the engine tables join it. */
export const FOLLOWERS_DOC_ID = "followers";

/** The engine tables this binding assembles, each with the raw tables it is read from. */
export const PRODUCES = Object.freeze({
  [FOLLOWERS_DOC_ID]: Object.freeze({
    followersByClass: Object.freeze(["classGrid", "troopTypesA", "troopTypesB"]),
    troopTypeTables: Object.freeze(["troopTypesA", "troopTypesB"]),
    companionLevel: "companionProse",
    followerLoyalty: "classGrid",
  }),
});

/** The raw tables that print troop type groups, in page order. */
export const TROOP_PAGES = Object.freeze(["troopTypesA", "troopTypesB"]);

/** The raw rows of a grid table in print order, a placeholder row (`__missing`) left out. */
function rowsOf(table) {
  return Object.values(table ?? {}).filter((row) => row && typeof row === "object" && !row.__missing);
}

/**
 * The troop groups both pages state. A page's rows must hold their stated
 * places (`sealProblems`); a row stating a heading opens a group, taking the id
 * `troops<n>` its entry states, and a row stating a band is a band of the group
 * above it. A group whose heading or any band does not read is left out whole,
 * as is a group with no band, and a page whose rows do not hold takes its
 * groups with it.
 *
 * @param {Record<string, Record<string, object>>} raw the raw document's tables
 * @returns {{tables: Record<string, Array<{min: number, max: number, type: string}>>, labels: Record<string, string>, links: Record<string, number[]>, blank: string[]}}
 *   `links` holds, per group, the class row ordinals its heading names
 */
export function assembleTroopTypeTables(raw = {}) {
  const tables = {};
  const labels = {};
  const links = {};
  const blank = [];
  for (const page of TROOP_PAGES) {
    if (!raw[page]) continue;
    const rows = rowsOf(raw[page]);
    if (sealProblems(rows).length) {
      blank.push(`${page}: rows do not hold their stated places`);
      continue;
    }
    const groups = [];
    for (const row of rows) {
      if (row.spans.heading) {
        const heading = [row.label, row.type].map(cellText).filter(Boolean).join(" ");
        const read = readHeading(heading, row.spans.heading);
        groups.push({ heading, read, bands: [], whole: Boolean(read) });
      } else if (!groups.length) blank.push(`${page} row ${row.spans.row}: a band before any heading`);
      else {
        const type = cellText(row.type);
        const band = type ? readBand(row.label, row.spans.band) : null;
        if (band) groups.at(-1).bands.push({ ...band, type });
        else groups.at(-1).whole = false;
      }
    }
    for (const { heading, read, bands, whole } of groups) {
      const id = `troops${read?.group}`;
      if (!whole || !bands.length || id in tables) blank.push(`${page} ${read ? id : "a heading"}: left out`);
      else {
        tables[id] = bands;
        labels[id] = heading;
        links[id] = read.rows;
      }
    }
  }
  return { tables, labels, links, blank };
}

/**
 * The class rows from the grid and the troop groups. The grid's rows must hold
 * their stated places, or no row is read. A row keeps the lowercased label as
 * `class`, its stronghold's name and value (null where the cell does not read),
 * its grants (none where the cell does not read) and the troop groups its troop
 * grants roll on (none for a row with no troop grant).
 *
 * @param {Record<string, Record<string, object>>} raw the raw document's tables
 * @param {Record<string, number[]>} links per troop group, the class row ordinals its heading names
 * @returns {{rows: Array<object>, blank: string[]}}
 */
export function assembleFollowersByClass(raw = {}, links = {}) {
  const grid = rowsOf(raw.classGrid);
  if (!raw.classGrid) return { rows: [], blank: [] };
  if (sealProblems(grid, { label: true }).length) return { rows: [], blank: ["classGrid: rows do not hold their stated places"] };
  const blank = [];
  const rows = grid.map((row) => {
    const n = row.spans.row;
    const stronghold = readStronghold(row.stronghold, row.spans.stronghold);
    if (!stronghold) blank.push(`class${n} stronghold`);
    const grants = readGained(row.gained, row.spans.gained);
    if (!grants) blank.push(`class${n} gained`);
    const read = grants ?? [];
    const troops = read.some((g) => g.kind === "troops");
    return {
      class: cellText(row.label).toLowerCase(),
      ...(stronghold ?? { stronghold: null, value: null }),
      grants: read,
      troopTables: troops ? Object.keys(links).filter((id) => links[id].some((ordinal) => ordinal === n)) : [],
    };
  });
  return { rows, blank };
}

/**
 * The companion level bands out of the sentence that holds them, as the map
 * states them: all of them, running on from 1 without a gap, or none.
 *
 * @returns {{rows: Array<{min: number, max: number, level: number}>}|null}
 */
export function assembleCompanionLevel(raw = {}) {
  const prose = raw.companionProse;
  const rows = prose?.levelRoll == null ? null : readCompanionBands(prose.levelRoll, prose.spans);
  return rows ? { rows } : null;
}

/**
 * The classes the grid marks with the followers' loyalty-and-morale clause, as
 * `{fanatic: {classes}}`; null where the grid does not hold its stated places
 * or any special rules cell does not read.
 */
export function assembleFollowerLoyalty(raw = {}) {
  const grid = rowsOf(raw.classGrid);
  if (sealProblems(grid, { label: true }).length) return null;
  const marks = grid.map((row) => readLoyaltyMark(row.special, row.spans.special));
  if (marks.some((mark) => mark === null)) return null;
  return { fanatic: { classes: grid.filter((row, i) => marks[i]).map((row) => cellText(row.label).toLowerCase()) } };
}

/**
 * The engine tables from the raw ones, each by its own reads. Pure; the
 * committed tests feed it invented pages.
 *
 * @returns {{engine: Record<string, object>, blank: string[]}} the tables that assembled, and the places that did not read
 */
export function assembleFollowersTables(raw = {}) {
  const engine = {};
  const troops = assembleTroopTypeTables(raw);
  const blank = [...troops.blank];
  if (Object.keys(troops.tables).length) engine.troopTypeTables = { tables: troops.tables, labels: troops.labels };
  const classes = assembleFollowersByClass(raw, troops.links);
  blank.push(...classes.blank);
  if (classes.rows.length) engine.followersByClass = { rows: classes.rows };
  const companion = assembleCompanionLevel(raw);
  if (companion) engine.companionLevel = companion;
  else if (raw.companionProse?.levelRoll != null) blank.push("companionLevel");
  const loyalty = assembleFollowerLoyalty(raw);
  if (loyalty) engine.followerLoyalty = loyalty;
  else if (raw.classGrid && classes.rows.length) blank.push("followerLoyalty");
  return { engine, blank };
}

/** The read-out of what did not read: one console line for a developer and one notice for the Judge, both naming places only. */
function reportBlank(blank) {
  console.debug(`${MODULE_ID} | followers: ${blank.length} read(s) left blank`, blank);
  const data = { n: blank.length, places: blank.join(", ") };
  const i18n = globalThis.game?.i18n;
  const text = i18n?.format ? i18n.format("ACKS-IMPORTER.tables.followersBlank", data) : `followers: ${data.n} read(s) left blank (${data.places})`;
  notifyGuidance("warn", `${MODULE_ID} | ${text}`);
}

/** Assemble and register, or report nothing assembled. */
export async function applyFollowersImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(FOLLOWERS_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const { engine, blank } = assembleFollowersTables(doc.tables ?? {});
  if (blank.length) reportBlank(blank);
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(assembledDoc(doc, engine, PRODUCES[FOLLOWERS_DOC_ID]), { priority: PRIORITY.WORLD, source: MODULE_ID });
  return { assembled: Object.keys(engine) };
}
