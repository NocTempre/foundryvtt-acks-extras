/**
 * Domain records in a gazetteer — the Foundry-free half of binding them to
 * DOMAIN actors (`acks-extras.domain`).
 *
 * A record is an authored `kind.domainRecord` row. It ships geometry and names
 * by id the market it stands on, its ruler's person and the domain rows of its
 * vassals; every word and figure arrives from the Judge's own page, as grids of
 * raw cells that this file reads line by line (`readDomain`) and lays into the
 * record the domain model keeps (`domainRecordData`). A cell that does not read
 * strictly stays unset and its printed text goes into the row's `note`; a line
 * that does not reproduce its printed total is reported as data, never failed.
 *
 * A vassal with a domain row of its own is an actor under its liege and is
 * left off the liege's summary rows; one without is a summary row, put back
 * whenever the actor is absent (`linkVerdict`). A domain is an actor or a row
 * of its liege, never both.
 * See docs/importer/DECISIONS.md, "A domain record is a register row read into a domain actor".
 */
import { MODULE_ID } from "./constants.mjs";
import { stampedHtml } from "./prose.mjs";
import { DOMAIN_TYPE } from "../domains/constants.mjs";
import { normalizeDomain, promoteVassalRow } from "../domains/domain-logic.mjs";
import { coversFigure } from "./held-edits.mjs";
import { alignmentKey } from "../lib/vocab.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { parseMarketClass } from "./market-profile-binding.mjs";
import { stableDocId } from "./adventure-binding.mjs";

/** Whether a cookbook entry is a domain record. */
export const isDomainRow = (entry) => entry?.kind === "kind.domainRecord";

/** The id a row of one of a record's lists is seeded under: the same in every world and on every run. */
export const seededRowId = (entryId, list, key) => stableDocId(`${entryId}|${list}|${key}`);

/**
 * A domain row's block, read defensively: the market it stands on, its
 * ruler's person and the domain row each vassal band names, in band order.
 * @param {object} entry the row's cookbook entry
 * @returns {{market: string, ruler: string, vassals: {key: string, id: string}[]}}
 */
export function domainPlan(entry) {
  const block = entry?.domain ?? {};
  const named = Object.entries(block.vassals ?? {})
    .filter(([key, id]) => typeof key === "string" && key && typeof id === "string" && id)
    .map(([key, id]) => ({ key, id }));
  const order = (key) => Number(/\d+$/.exec(key)?.[0] ?? 0);
  return {
    market: typeof entry?.meta?.market === "string" ? entry.meta.market : "",
    ruler: typeof block.ruler === "string" ? block.ruler : "",
    vassals: named.sort((a, b) => order(a.key) - order(b.key)),
  };
}

/**
 * The domain rows of a book, each after the row that lists it: a liege is
 * made before its vassals, whose `parentUuid` is its uuid. A cycle is cut where
 * it is met and its rows keep their order.
 * @param {{id: string, plan: ReturnType<typeof domainPlan>}[]} rows
 * @returns {{order: string[], liegeOf: Map<string, {id: string, key: string}>}}
 */
export function liegesFirst(rows) {
  const liegeOf = new Map();
  for (const { id, plan } of rows) for (const v of plan.vassals) if (!liegeOf.has(v.id)) liegeOf.set(v.id, { id, key: v.key });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const order = [];
  const seen = new Set();
  const visit = (id) => {
    if (seen.has(id) || !byId.has(id)) return;
    seen.add(id);
    const above = liegeOf.get(id)?.id;
    if (above) visit(above);
    order.push(id);
  };
  for (const { id } of rows) visit(id);
  return { order, liegeOf };
}

/* -------------------------------------------- */
/*  Strict cells                                 */
/* -------------------------------------------- */

const MINUSES = /[−–—]/gu;

/**
 * A printed figure: well-grouped digits, an optional sign and decimal and an
 * optional `g` or `gp`. Anything else (a dash, two figures in a cell, a stray
 * mark) is null.
 */
export function figureOf(raw) {
  const text = String(raw ?? "").replaceAll(MINUSES, "-").replace(/^-\s+/u, "-").trim();
  const m = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(?:gp?)?$/iu.exec(text);
  return m ? Number(`${m[1]}${m[2].replaceAll(",", "")}${m[3] ?? ""}`) : null;
}

/** A printed count: a figure that is a whole number of at least zero. */
const countOf = (raw) => {
  const n = figureOf(raw);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
};

/** A rate line's cell, "<families> x <rate>gp", as `{families, per}`; null for a dash, a blank or anything else. */
function rateOf(raw) {
  const m = /^([\d,]+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:gp?)?$/iu.exec(String(raw ?? "").trim());
  if (!m) return null;
  const families = countOf(m[1]);
  return families === null ? null : { families, per: Number(m[2]) };
}

/** A cell with something printed in it: not blank and not a dash. */
const printed = (raw) => !/^[\s\-−–—]*$/u.test(String(raw ?? ""));

/** The printed words of a grid label without the colon or full stop it closes with. */
const bare = (label) => String(label ?? "").trim().replace(/[:.]\s*$/u, "").trim();

/**
 * The classification a printed word names (RR p. 338): the edition's two
 * words and their short forms, and the older edition's third class word, which
 * is the outlands. A parenthetical qualifier is ignored; any other word, and
 * two words in one cell, name none.
 * @returns {string} a `CLASSIFICATIONS` key, or ""
 */
export function classOf(word) {
  const w = String(word ?? "").replaceAll(/\([^)]*\)/gu, " ").trim().toLowerCase();
  return { civilized: "civilized", border: "borderlands", borderlands: "borderlands", wild: "outlands", wilderness: "outlands", outlands: "outlands" }[w] ?? "";
}

/** The hexes a vassal row's cell names: four-digit labels, or "<n> (<class word>)". Null where it reads as neither. */
export function hexesOf(raw) {
  const text = String(raw ?? "").trim();
  if (/^\d{4}(?:\s*,\s*\d{4})*$/u.test(text)) return { count: null, labels: text.split(/\s*,\s*/u) };
  const m = /^(\d+)(?:\s*\(([^()]*)\))?$/u.exec(text);
  if (!m) return null;
  return { count: Number(m[1]), labels: [] };
}

/** The label and the parenthetical a vassal row's label splits into, a trailing parenthetical needing no space. */
export function splitVassalLabel(raw) {
  const text = String(raw ?? "").trim();
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/u.exec(text);
  return m && m[1].trim() ? { ruler: m[1].trim(), name: m[2].trim() } : { ruler: "", name: text };
}

/* -------------------------------------------- */
/*  Reading the grids                            */
/* -------------------------------------------- */

/** The domain model's key for each expense line a page's label slug names. */
const EXPENSE_KEY = Object.freeze({ garrison: "garrison", liturgies: "liturgy", liturgy: "liturgy", upkeep: "upkeep", tithes: "tithe", tithe: "tithe" });
/** The revenue lines the model keeps; the vassal line is summed by the model, never stored. */
const REVENUE_KEY = Object.freeze({ land: "land", service: "service", tax: "tax", trade: "trade" });
/** The grid rows a page prints that no field takes. */
const UNREAD = Object.freeze({ totals: ["totalStrongholdValue"], morale: ["domainMoraleLevel", "effects"], counts: [], facts: [] });
/** Where an unread structure or vassal cell is named in a row's note: the domains feature's own column labels. */
const COLUMN_LABEL = Object.freeze({
  count: "field.unitCount", ac: "field.ac", unitCapacity: "field.unitCapacity", shp: "field.shp", cost: "field.cost",
  families: "field.families", revenue: "field.revenue", tax: "field.tribute", tribute: "field.tribute", addTax: "field.extraTax",
  realmFamilies: "field.realmFamilies", domainHexes: "field.domainHexes", realmHexes: "field.realmHexes", realmGarrison: "field.realmGarrison",
});

const cellOf = (row, key) => String(row?.cells?.[key] ?? "").trim();

/**
 * One domain record, read off an executed entry's grids: each line to the
 * field it feeds, every unread cell collected into the row's note, every sum
 * that fails to reproduce a printed total reported. Pure; nothing is failed.
 * @param {{fields?: {grids?: object}}} node the executed entry
 * @param {{label?: (key: string) => string}} [opts] `label` names a column in a row's note, by its lang key under the domains root
 * @returns {{alignment: string, classification: string, rulerName: string, peasant: number|null, urban: number|null,
 *   marketClass: number|null, investmentGp: number|null, structures: object[], revenue: object, expenses: object,
 *   otherRevenue: object[], otherExpenses: object[], tributeGp: number|null, morale: {base: number|null, current: number|null},
 *   vassals: Map<string, object>, tributeIn: number|null, warnings: string[], unknown: string[], unread: number}}
 */
export function readDomain(node, { label = (key) => key } = {}) {
  const grids = node?.fields?.grids ?? {};
  const rows = (name) => (Array.isArray(grids[name]?.rows) ? grids[name].rows : []);
  const read = {
    alignment: "", classification: "", rulerName: "", peasant: null, urban: null, marketClass: null, investmentGp: null,
    structures: [], revenue: {}, expenses: {}, otherRevenue: [], otherExpenses: [], tributeGp: null,
    morale: { base: null, current: null }, vassals: new Map(), tributeIn: null, warnings: [], unknown: [], unread: 0,
  };
  const warn = (text) => read.warnings.push(text);
  const skip = (grid, key) => {
    if (!UNREAD[grid]?.includes(key)) read.unknown.push(`${grid}.${key}`);
  };
  /** An unread cell's note, or "" where the cell held nothing. */
  const unreadNote = (col, cell) => {
    if (!printed(cell)) return "";
    read.unread++;
    return `${label(COLUMN_LABEL[col] ?? col)}: ${String(cell).trim()}`;
  };

  for (const row of rows("facts")) {
    const value = cellOf(row, "value");
    if (row.key === "domainAlignment") read.alignment = alignmentKey(value) ?? "";
    else if (row.key === "domainRuler") read.rulerName = value;
    else if (row.key === "domainType") read.classification = classOf(value);
    else skip("facts", row.key);
  }
  for (const row of rows("counts")) {
    const value = cellOf(row, "value");
    if (row.key === "peasantFamilies") read.peasant = countOf(value);
    else if (row.key === "urbanFamilies") read.urban = countOf(value);
    else if (row.key === "marketClass") read.marketClass = parseMarketClass(value);
    else skip("counts", row.key);
  }
  let statedStronghold = null;
  for (const row of rows("totals")) {
    if (row.key === "totalSettlementInvestmentValue") read.investmentGp = figureOf(cellOf(row, "value"));
    else if (row.key === "totalStrongholdValue") statedStronghold = figureOf(cellOf(row, "value"));
    else skip("totals", row.key);
  }

  // Structures: the row's whole cost, its unit capacity's first figure.
  let costSum = 0;
  for (const row of rows("structures")) {
    const notes = [];
    const cell = (col) => cellOf(row, col);
    const figure = (col, reader) => {
      const value = reader(cell(col));
      if (value === null) notes.push(unreadNote(col, cell(col)));
      return value;
    };
    const name = bare(row.label);
    if (!name && !Object.values(row.cells ?? {}).some(printed)) continue;
    const entry = {
      key: row.key, name, count: figure("count", countOf), ac: figure("ac", figureOf),
      unitCapacity: figure("unitCapacity", (c) => figureOf(c.split(/\s+/u, 1)[0])), shp: figure("shp", figureOf), costGp: figure("cost", figureOf),
    };
    const note = notes.filter(Boolean).join("; ");
    read.structures.push({ ...entry, ...(note ? { note } : {}) });
    costSum += entry.costGp ?? 0;
  }
  if (read.structures.length && statedStronghold !== null && costSum !== statedStronghold) warn("the structures' costs do not sum to the printed stronghold total");

  // Revenue and expenses: a line is a rate per family, or a flat figure for each side.
  const reproduces = (key, parts, total, rowNote) => {
    const stated = figureOf(total);
    if (stated === null || !parts.length) return rowNote;
    const sum = parts.reduce((s, p) => s + p, 0);
    if (Math.abs(sum - stated) <= 1) return rowNote;
    warn(`the ${key} line does not reproduce its printed total`);
    return `${label("field.amount")}: ${String(total).trim()}`;
  };
  const otherRow = (list, row, total) => {
    if (total !== null && total > 0) list.push({ key: row.key, label: bare(row.label), gp: total });
  };
  for (const row of rows("revenue")) {
    const total = cellOf(row, "total");
    if (row.key in REVENUE_KEY) {
      const line = {};
      const parts = [];
      if ("perFamily" in (row.cells ?? {})) {
        line.peasantPer = figureOf(cellOf(row, "perFamily"));
        if (line.peasantPer !== null && read.peasant !== null) parts.push(line.peasantPer * read.peasant);
      } else {
        for (const [col, side] of [["peasant", "peasantPer"], ["urban", "urbanPer"]]) {
          const rate = rateOf(cellOf(row, col));
          if (rate) {
            line[side] = rate.per;
            parts.push(rate.families * rate.per);
          } else if (printed(cellOf(row, col))) read.unread++;
        }
      }
      const note = reproduces(REVENUE_KEY[row.key], parts, total, "");
      read.revenue[REVENUE_KEY[row.key]] = { ...line, ...(note ? { note } : {}) };
    } else if (row.key === "vassal" || row.key === "tribute") read.tributeIn = figureOf(total);
    else if (row.key === "urban" || row.key === "other") otherRow(read.otherRevenue, row, figureOf(total));
    else skip("revenue", row.key);
  }
  for (const row of rows("expenses")) {
    const total = cellOf(row, "total");
    const flat = "domain" in (row.cells ?? {});
    if (row.key in EXPENSE_KEY) {
      const line = {};
      const parts = [];
      if (flat) {
        line.peasantGp = figureOf(cellOf(row, "domain"));
        line.urbanGp = figureOf(cellOf(row, "settlement"));
        parts.push(line.peasantGp ?? 0, line.urbanGp ?? 0);
      } else {
        for (const [col, side] of [["peasant", "peasantPer"], ["urban", "urbanPer"]]) {
          const rate = rateOf(cellOf(row, col));
          if (rate) {
            line[side] = rate.per;
            parts.push(rate.families * rate.per);
          } else if (printed(cellOf(row, col))) read.unread++;
        }
      }
      const note = reproduces(EXPENSE_KEY[row.key], parts, total, "");
      read.expenses[EXPENSE_KEY[row.key]] = { ...line, ...(note ? { note } : {}) };
    } else if (row.key === "tribute") read.tributeGp = figureOf(total);
    else if (row.key === "taxes" || row.key === "other") otherRow(read.otherExpenses, row, figureOf(total));
    else skip("expenses", row.key);
  }

  for (const row of rows("morale")) {
    const n = figureOf(cellOf(row, "value"));
    const whole = n === null ? null : Math.trunc(n);
    if (row.key === "baseMoraleScore") read.morale.base = whole;
    else if (row.key === "domainMoraleScore") read.morale.current = whole;
    else skip("morale", row.key);
  }

  // Vassal rows: the label's ruler and domain, the families, the figures the page prints.
  let rowTribute = 0;
  let tributeRows = 0;
  for (const row of rows("vassals")) {
    const notes = [];
    const cell = (col) => cellOf(row, col);
    const count = (col) => {
      const value = countOf(cell(col));
      if (value === null) notes.push(unreadNote(col, cell(col)));
      return value;
    };
    const money = (col) => {
      const value = figureOf(cell(col));
      if (value === null) notes.push(unreadNote(col, cell(col)));
      return value;
    };
    const hexes = (col) => {
      const value = hexesOf(cell(col));
      if (value === null) notes.push(unreadNote(col, cell(col)));
      return value;
    };
    const { ruler, name } = splitVassalLabel(row.label);
    const split = /^(\d[\d,]*)\s*\/\s*(\d[\d,]*)$/u.exec(cell("families"));
    const families = split ? { peasant: countOf(split[1]), urban: countOf(split[2]) } : { peasant: count("families"), urban: null };
    const tribute = "tribute" in (row.cells ?? {}) ? money("tribute") : money("tax");
    const extra = "addTax" in (row.cells ?? {}) ? money("addTax") : null;
    if (tribute !== null) {
      rowTribute += tribute + (extra ?? 0);
      tributeRows++;
    }
    const note = notes.filter(Boolean).join("; ");
    read.vassals.set(row.key, {
      name, rulerName: ruler, families,
      ...("realmFamilies" in (row.cells ?? {}) ? { realmFamilies: count("realmFamilies") } : {}),
      ...("revenue" in (row.cells ?? {}) ? { revenueGp: money("revenue") } : {}),
      tributeGp: tribute, ...(extra !== null ? { extraTaxGp: extra } : {}),
      domainHexes: hexes("domainHexes") ?? undefined, realmHexes: hexes("realmHexes") ?? undefined,
      ...("realmGarrison" in (row.cells ?? {}) ? { realmGarrisonGp: money("realmGarrison") } : {}),
      ...(note ? { note } : {}),
    });
  }
  if (read.tributeIn !== null && tributeRows && read.tributeIn !== rowTribute) warn("the vassal rows' tribute does not sum to the printed tribute in");
  return read;
}

/* -------------------------------------------- */
/*  The record                                   */
/* -------------------------------------------- */

const empty = (v) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)
  || (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);

/** A value without its unset leaves: blank text, null, empty lists and the objects they empty. */
function pruned(value) {
  if (Array.isArray(value)) return value.map(pruned).filter((v) => !empty(v));
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      const kept = pruned(v);
      if (!empty(kept)) out[key] = kept;
    }
    return out;
  }
  return value;
}

/** A vassal row as the model stores it, from what `readDomain` read of band `key`, under its seeded id. */
export function vassalRowOf(entryId, key, read) {
  const raw = read?.vassals?.get(key);
  if (!raw) return null;
  return normalizeDomain({ vassalRows: [{ ...raw, id: seededRowId(entryId, "vassalRows", key) }] }, { makeId: () => "" }).vassalRows[0];
}

/**
 * What a liege's row for a vassal says that the vassal's own record does not:
 * the tract's hex count and labels (`promoteVassalRow`'s first territory row)
 * and the notes it writes for the figures a domain sums instead of storing.
 * @param {string} entryId the liege's row id
 * @param {string} key the vassal's band
 * @param {object} read the liege's `readDomain`
 * @param {(key: string) => string} label the domains root's labels
 * @returns {{count: number|null, hexLabels: string[], families: number, notes: string, tract: boolean}|null}
 */
export function promotedFrom(entryId, key, read, label) {
  const row = vassalRowOf(entryId, key, read);
  if (!row) return null;
  const { system } = promoteVassalRow(row, { label, makeId: () => "" });
  const tract = system.territory[0];
  return {
    tract: Boolean(tract), count: tract?.count ?? null, hexLabels: tract?.hexLabels ?? [], families: tract?.families ?? 0, notes: system.notes,
  };
}

/**
 * Actor data for one domain record, claimed under its entry's own id. The
 * system is the model's own normalised record with its unset leaves taken out,
 * so a create and a later write over it start from the schema's initials and
 * never blank what a Judge typed. The structures stand in it as rows, which the
 * importer makes the domain's items of. Every row of every list is seeded under
 * `seededRowId`.
 * @param {object} p
 * @param {string} p.entryId the domain row's cookbook id
 * @param {string} p.book the register book the row was read from
 * @param {string} p.name as read off the page
 * @param {string} [p.placeLabel] the settlement's heading, which names an unplaced holding
 * @param {object} p.read `readDomain`'s answer
 * @param {string} [p.gmNotes] materialized book text
 * @param {{uuid: string}|null} [p.place] the market's place, where it stands in the library
 * @param {string} [p.rulerUuid]
 * @param {{uuid: string, name: string}|null} [p.liege] the liege's domain; never written on a rewrite
 * @param {string|null} [p.folderId] the folder a new actor is made in
 * @param {Set<string>} [p.linked] the bands whose vassal has an actor of its own, left off the summary rows
 * @param {ReturnType<typeof promotedFrom>} [p.taken] the liege's row for this domain, which it takes the hexes and notes from
 */
export function domainRecordData({
  entryId, book, name, placeLabel = "", read, gmNotes = "", place = null, rulerUuid = "", liege = null,
  folderId = null, linked = new Set(), taken = null,
}) {
  const seed = (list, key) => seededRowId(entryId, list, key);
  const tract = read.peasant !== null || taken?.tract
    ? [{ id: seed("territory", "tract"), count: taken?.count ?? null, hexLabels: taken?.hexLabels ?? [], families: read.peasant ?? taken?.families ?? 0 }]
    : [];
  const holds = Boolean(place) || read.urban !== null || read.marketClass !== null || read.investmentGp !== null;
  const holdings = holds
    ? [{ id: seed("holdings", "settlement"), uuid: place?.uuid ?? "", name: placeLabel, role: "settlement", families: read.urban, marketClass: read.marketClass, investmentGp: read.investmentGp ?? 0 }]
    : [];
  const bands = [...read.vassals.keys()].filter((key) => !linked.has(key));
  const raw = {
    rulerUuid, rulerName: read.rulerName, parentUuid: liege?.uuid ?? "", liegeName: liege?.name ?? "", classification: read.classification, alignment: read.alignment,
    gmNotes: `${gmNotes}${stampedHtml(taken?.notes ?? "", entryId)}`,
    territory: tract, holdings,
    // A count the page did not read is left out, for the model to give one unit.
    structures: read.structures.map(({ count, ...s }) => ({ ...s, ...(count === null ? {} : { count }), id: seed("structures", s.key) })),
    revenue: read.revenue, expenses: read.expenses,
    otherRevenue: read.otherRevenue.map((o) => ({ ...o, id: seed("otherRevenue", o.key) })),
    otherExpenses: read.otherExpenses.map((o) => ({ ...o, id: seed("otherExpenses", o.key) })),
    tributeGp: read.tributeGp, morale: read.morale,
    vassalRows: bands.map((key) => ({ ...read.vassals.get(key), id: seed("vassalRows", key) })),
  };
  const system = pruned(normalizeDomain(raw, { makeId: () => "" }));
  // An unknown hex count is a null the schema's initial would fill with one.
  if (system.territory?.[0]) system.territory[0].count = tract[0].count;
  return {
    name,
    type: DOMAIN_TYPE,
    folder: folderId,
    system,
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id: entryId, book, kind: "kind.domainRecord" }, { run: false, require: ["id", "book", "kind"] }) } },
  };
}

/**
 * What the reconcile does with one liege's link to one vassal domain.
 * `restore`: no actor stands for the vassal and the liege holds no row for it,
 * so the seeded row is put back. `retire`: the actor stands under the liege
 * and the liege still holds the seeded row exactly as the page builds it, so
 * the row goes. `warn`: the row differs from the page's and both stay.
 * `none`: nothing to do.
 * @param {{stored: object|undefined, built: object|null, vassalPresent: boolean, vassalLiege: string, liegeUuid: string}} p
 *   `stored` is the liege's row under the seeded id, `built` the page's row for it,
 *   `vassalLiege` the vassal's `parentUuid` once the link is topped up
 * @returns {"restore"|"retire"|"warn"|"none"}
 */
export function linkVerdict({ stored, built, vassalPresent, vassalLiege, liegeUuid }) {
  if (!vassalPresent) return stored || !built ? "none" : "restore";
  if (!stored || vassalLiege !== liegeUuid) return "none";
  return built && coversFigure(stored, built) ? "retire" : "warn";
}
