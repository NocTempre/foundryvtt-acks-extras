/**
 * The domain record, Foundry-free: the shape a domain's `system` holds, the
 * normaliser every writer passes it through, and the sums a sheet reads off
 * it. Nothing here knows a printed rate — a line the record does not state is
 * UNSET and stays out of every total, so a partial ledger is reported as
 * partial, never as a smaller number.
 */
import { ancestorUuids, indexPlaces } from "../lib/place-logic.mjs";
import { ALIGNMENTS } from "../lib/vocab.mjs";
import { hashedColor, lighten } from "../lib/color.mjs";
import { escape, numOrNull } from "../lib/util.mjs";
import { isIndex, isRecord, rowsOf } from "../lib/sheet-rows.mjs";
import { ATTITUDES, STAYS } from "./incursion-logic.mjs";
import { OUTCOMES } from "./recon-logic.mjs";
import { ARRIVALS, BOND_PAYS, CLASSIFICATIONS, EXPENSE_LINES, HOLDING_ROLES, LEVIES, LINE_FIELDS, REVENUE_LINES } from "./constants.mjs";

const ALIGNMENT_KEYS = Object.freeze(Object.keys(ALIGNMENTS));

/** A finite number, or null for a blank, a non-number or nothing at all: lib's `numOrNull`. */
export const figure = numOrNull;

/** A whole count of at least zero, or null where `figure` gives none. */
function countOrNull(v) {
  const n = figure(v);
  return n === null ? null : Math.max(0, Math.floor(n));
}

/** A whole count of at least zero; a blank is zero. */
const count = (v) => countOrNull(v) ?? 0;

const text = (v) => (v === null || v === undefined ? "" : String(v));
const pick = (v, list) => (list.includes(v) ? v : "");

/**
 * What a seat that is not shown a field cannot be allowed to write: a hidden
 * holding is kept whole, and a territory row's reveal mark, what a survey made
 * of it and, while it is unrevealed, its land value are kept as stored.
 */
const SECRETS = Object.freeze({
  holdings: { whole: (row) => Boolean(row.hidden), fields: () => ["hidden"] },
  territory: { whole: () => false, fields: (row) => (row.revealed ? ["revealed", "believed"] : ["revealed", "believed", "landValue"]) },
  encounters: { whole: () => true, fields: () => [] },
});

/**
 * A domain record as a seat that is not shown its secrets sees it: the hidden
 * holdings and the monsters that come dropped, and each unrevealed territory row's land value blank. The
 * record is not mutated.
 * @param {object} record the stored record
 * @returns {object}
 */
export function shownRecord(record) {
  return {
    ...record,
    holdings: rowsOf(record?.holdings).filter((row) => !SECRETS.holdings.whole(row ?? {})),
    encounters: [],
    territory: rowsOf(record?.territory).map((row) => (SECRETS.territory.fields(row ?? {}).includes("landValue") ? { ...row, landValue: null } : row)),
  };
}

/**
 * A record written from `shownRecord(stored)`, put back with what that view
 * left out: the monsters that come, each hidden holding at its stored place, as stored, and each
 * unrevealed territory row's stored land value. The written record is changed
 * in place and returned. Rows only ever follow the stored ones, so the
 * written lists carry the stored rows first, in order, and any added after.
 * @param {object} written the record to write
 * @param {object} stored the stored record the view was cut from
 */
export function restoreSecrets(written, stored) {
  const seen = [...rowsOf(written.holdings)];
  const holdings = [];
  for (const row of rowsOf(stored?.holdings)) holdings.push(SECRETS.holdings.whole(row ?? {}) ? structuredClone(row) : seen.shift());
  written.holdings = [...holdings.filter((row) => row !== undefined), ...seen];
  written.encounters = structuredClone(rowsOf(stored.encounters));
  const land = rowsOf(stored?.territory);
  written.territory = rowsOf(written.territory).map((row, at) => {
    const was = land[at];
    return was && SECRETS.territory.fields(was).includes("landValue") ? { ...row, landValue: was.landValue ?? null } : row;
  });
  return written;
}

/**
 * A submitted list laid out against the stored one: each submitted row is
 * matched to a stored row by its `id`, or by its index when it carries none,
 * and the result is keyed by STORED index with every stored row present. A row
 * a Judge added or removed between the sheet's render and its submit therefore
 * moves no other row, a stored row the form did not send stays as stored, and
 * a submitted row naming no stored row is dropped. A seat that does not
 * `seesSecrets` is held to what it was shown: a hidden holding is restored
 * whole whatever was sent at it or at its id, and the fields `SECRETS` names
 * are restored on every row. The submitted object is not mutated.
 *
 * @param {object|Array} sent  the submitted rows, index-keyed as a form sends them
 * @param {Array} stored  the stored rows, in stored order (model instances are read through `toObject`)
 * @param {{list?: string, seesSecrets?: boolean}} [opts]  the list's name (a key of `ROW_LISTS`) and whether the seat is shown what that list hides
 * @returns {object} the stored-index-keyed rows to write
 */
export function alignRowsById(sent, stored, { list = "", seesSecrets = true } = {}) {
  const rows = rowsOf(stored).map((raw) => structuredClone(raw?.toObject?.() ?? raw));
  const secret = seesSecrets ? null : SECRETS[list];
  const matched = new Map();
  for (const [key, row] of Object.entries(sent ?? {})) {
    if (!isIndex(key) || !isRecord(row)) continue;
    const id = text(row.id);
    const at = id ? rows.findIndex((r) => text(r?.id) === id) : Number(key);
    if (at >= 0 && at < rows.length && !matched.has(at)) matched.set(at, row);
  }
  const out = {};
  rows.forEach((stock, at) => {
    const row = matched.get(at);
    if (!row || (secret?.whole(stock) ?? false)) {
      out[at] = stock;
      return;
    }
    out[at] = { ...row };
    for (const field of secret?.fields(stock) ?? []) out[at][field] = stock[field];
  });
  return out;
}

/** Hex labels as a list of non-blank strings, from a list or from text split on commas, semicolons and spaces. */
export function labelsOf(value) {
  const raw = Array.isArray(value) || isRecord(value) ? /** @type {(string | number | null)[]} */ (rowsOf(value)) : String(value ?? "").split(/[,;\s]+/);
  return raw.map((s) => String(s ?? "").trim()).filter(Boolean);
}

const defaultId = () => Math.random().toString(36).slice(2, 12);

/* -------------------------------------------- */
/*  Normalisers — one per row, one for the whole */
/* -------------------------------------------- */

/** One revenue or expense line: a rate per family and a flat figure for each side, and a note. */
export function normalizeLine(raw) {
  const line = isRecord(raw) ? raw : {};
  const out = Object.fromEntries(LINE_FIELDS.map((k) => [k, figure(line[k])]));
  out.note = text(line.note);
  return out;
}

/**
 * One tract of territory: a hex, or a run of hexes a record gives only in
 * total. `hexLabels` names the hexes where they are known; `count` is how many
 * there are where they are not, null when even that is unknown. `map` is
 * where a painted hex sits, null for a row nobody painted.
 */
export function normalizeTerritoryRow(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  const map = isRecord(r.map) && (r.map.sceneUuid || r.map.key)
    ? { sceneUuid: text(r.map.sceneUuid), key: text(r.map.key) }
    : null;
  return {
    id: text(r.id) || makeId(),
    label: text(r.label),
    hexLabels: labelsOf(r.hexLabels),
    count: "count" in r ? countOrNull(r.count) : 1,
    map,
    landValue: figure(r.landValue),
    believed: figure(r.believed),
    improvement: figure(r.improvement) ?? 0,
    families: count(r.families),
    revealed: Boolean(r.revealed),
    note: text(r.note),
  };
}

/**
 * One held place, by reference. `families` and `marketClass` are a record's
 * figures for a place not yet on the map — a placed row reads both off its
 * place, and its own are ignored. `id` is how a sheet's form names the row,
 * so a Judge's edit between its render and its submit moves no other row.
 */
export function normalizeHolding(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  const marketClass = countOrNull(r.marketClass);
  return {
    id: text(r.id) || makeId(),
    uuid: text(r.uuid),
    name: text(r.name),
    role: pick(r.role, HOLDING_ROLES) || "other",
    families: countOrNull(r.families),
    marketClass: marketClass !== null && marketClass >= 1 && marketClass <= 6 ? marketClass : null,
    investmentGp: figure(r.investmentGp) ?? 0,
    note: text(r.note),
    hidden: Boolean(r.hidden),
  };
}

/** One structure of the stronghold. `costGp` is the row's whole cost, `count` units of it. */
export function normalizeStructure(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  return {
    id: text(r.id) || makeId(),
    name: text(r.name),
    count: "count" in r ? count(r.count) : 1,
    ac: figure(r.ac),
    unitCapacity: figure(r.unitCapacity),
    shp: figure(r.shp),
    costGp: figure(r.costGp),
    wornGp: figure(r.wornGp) ?? 0,
    raisedAt: figure(r.raisedAt),
    note: text(r.note),
  };
}

/**
 * Classification keys, in vocabulary order, from a list of keys or from the
 * `{key: checked}` object a form's checkboxes submit.
 */
export function classesOf(value) {
  const keys = isRecord(value) && !Object.keys(value).some(isIndex)
    ? Object.keys(value).filter((k) => value[k] === true || value[k] === "true")
    : rowsOf(value);
  return CLASSIFICATIONS.filter((c) => keys.includes(c));
}

/** Hexes a vassal row names: a count, the labels where known, and the classifications they carry. */
function normalizeHexes(raw) {
  const r = isRecord(raw) ? raw : {};
  return { count: countOrNull(r.count), labels: labelsOf(r.labels), classes: classesOf(r.classes) };
}

/**
 * One vassal kept as a summary row — a vassal with no domain actor. A vassal
 * is an actor or a row, never both: the realm's sums read each once.
 */
export function normalizeVassalRow(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  const fam = isRecord(r.families) ? r.families : {};
  return {
    id: text(r.id) || makeId(),
    name: text(r.name),
    rulerUuid: text(r.rulerUuid),
    rulerName: text(r.rulerName),
    families: { peasant: countOrNull(fam.peasant), urban: countOrNull(fam.urban) },
    realmFamilies: countOrNull(r.realmFamilies),
    revenueGp: figure(r.revenueGp),
    tributeGp: figure(r.tributeGp),
    extraTaxGp: figure(r.extraTaxGp) ?? 0,
    domainHexes: normalizeHexes(r.domainHexes),
    realmHexes: normalizeHexes(r.realmHexes),
    realmGarrisonGp: figure(r.realmGarrisonGp),
    favors: text(r.favors),
    duties: text(r.duties),
    note: text(r.note),
  };
}

/** One favor or duty the domain owes or is owed; one that names no way of being paid costs nothing, and one that does not say so lasts. */
export function normalizeBond(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  return {
    id: text(r.id) || makeId(),
    label: text(r.label),
    note: text(r.note),
    gp: figure(r.gp),
    pays: BOND_PAYS.includes(r.pays) ? r.pays : "none",
    garrison: Boolean(r.garrison),
    lasts: r.lasts !== false,
    arrives: ARRIVALS.includes(r.arrives) ? r.arrives : "",
    capGp: figure(r.capGp),
    paidGp: figure(r.paidGp) ?? 0,
    at: figure(r.at),
    charter: normalizeCharter(r.charter),
  };
}

/** The monopoly a favor grants; the figures stay unset until a hand types one. */
function normalizeCharter(raw) {
  const r = isRecord(raw) ? raw : {};
  return { on: Boolean(r.on), goods: rowsOf(r.goods).map(text).filter(Boolean), holderUuid: text(r.holderUuid), volume: figure(r.volume), steps: countOrNull(r.steps) };
}

/** One part of what a vassal sent, still on its way. */
function normalizeArrival(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  return { id: text(r.id) || makeId(), label: text(r.label), from: text(r.from), kind: ARRIVALS.includes(r.kind) ? r.kind : "coin", gp: figure(r.gp), dueAt: figure(r.dueAt) };
}

/** Troops called up and still on their way. */
function normalizeLevy(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  return {
    id: text(r.id) || makeId(), kind: LEVIES.includes(r.kind) ? r.kind : LEVIES[0], type: text(r.type), troops: Math.max(0, Math.trunc(figure(r.troops) ?? 0)),
    calledAt: figure(r.calledAt), dueAt: figure(r.dueAt), shift: Math.trunc(figure(r.shift) ?? 0), qualify: figure(r.qualify) ?? 1, groupUuid: text(r.groupUuid), stackKey: text(r.stackKey),
  };
}

/** One revenue or expense the named lines do not cover. A blank figure is unset. */
export function normalizeOtherLine(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  return { id: text(r.id) || makeId(), label: text(r.label), gp: figure(r.gp) };
}

/** One group of monsters that has come into the domain; a stay not known is passing through. */
export function normalizeEncounter(raw, makeId = defaultId) {
  const r = isRecord(raw) ? raw : {};
  return {
    id: text(r.id) || makeId(),
    at: figure(r.at),
    name: text(r.name),
    uuid: text(r.uuid),
    count: figure(r.count),
    size: text(r.size),
    br: figure(r.br),
    stay: STAYS.includes(r.stay) ? r.stay : STAYS[0],
    alignment: pick(r.alignment, ALIGNMENT_KEYS),
    instinct: Boolean(r.instinct),
    flies: Boolean(r.flies),
    attitude: pick(r.attitude, ATTITUDES),
    deployed: Boolean(r.deployed),
    uneasy: Boolean(r.uneasy),
    rulerSaw: pick(r.rulerSaw, OUTCOMES),
    monstersSaw: pick(r.monstersSaw, OUTCOMES),
    note: text(r.note),
    edits: isRecord(r.edits) ? r.edits : {},
  };
}

/** The lists of a domain record, each with the normaliser its rows go through. */
export const ROW_LISTS = Object.freeze({
  territory: normalizeTerritoryRow,
  holdings: normalizeHolding,
  structures: normalizeStructure,
  vassalRows: normalizeVassalRow,
  favors: normalizeBond,
  duties: normalizeBond,
  arrivals: normalizeArrival,
  levies: normalizeLevy,
  encounters: normalizeEncounter,
  otherRevenue: normalizeOtherLine,
  otherExpenses: normalizeOtherLine,
});

/** The lines of one side of the ledger, every key present. */
function normalizeLines(raw, keys) {
  const src = isRecord(raw) ? raw : {};
  return Object.fromEntries(keys.map((k) => [k, normalizeLine(src[k])]));
}

/**
 * A domain record as the model stores it, from anything shaped like one: every
 * key present, every figure a number or null, every list an array of whole
 * rows with ids. The shape an importer hands `system` and the shape a sheet
 * writes are the same one.
 * @param {object} [raw]
 * @param {{makeId?: () => string}} [opts] the id a row without one is given
 */
export function normalizeDomain(raw, { makeId = defaultId } = {}) {
  const r = isRecord(raw) ? raw : {};
  const morale = isRecord(r.morale) ? r.morale : {};
  const intOrNull = (v) => {
    const n = figure(v);
    return n === null ? null : Math.trunc(n);
  };
  const out = {
    rulerUuid: text(r.rulerUuid),
    rulerName: text(r.rulerName),
    title: text(r.title),
    parentUuid: text(r.parentUuid),
    liegeName: text(r.liegeName),
    classification: pick(r.classification, CLASSIFICATIONS),
    alignment: pick(r.alignment, ALIGNMENT_KEYS),
    notes: text(r.notes),
    gmNotes: text(r.gmNotes),
    revenue: normalizeLines(r.revenue, REVENUE_LINES),
    expenses: normalizeLines(r.expenses, EXPENSE_LINES),
    tributeGp: figure(r.tributeGp),
    levyDead: Object.fromEntries(["conscript", "militia", "clanhold"].map((key) => [key, Math.max(0, intOrNull(r.levyDead?.[key]) ?? 0)])),
    morale: { current: intOrNull(morale.current), base: intOrNull(morale.base) },
  };
  for (const [key, normalize] of Object.entries(ROW_LISTS)) out[key] = rowsOf(r[key]).map((row) => normalize(row, makeId));
  return out;
}

/** The record of a domain with nothing in it — every field at its starting value. */
export const blankDomain = () => normalizeDomain({}, { makeId: () => "" });

/**
 * The domain record a vassal row becomes when it is promoted to a domain of
 * its own under `liegeUuid`. Each figure lands where the record keeps it: the
 * domain hexes and the peasant families as one tract, the urban families as
 * one settlement not yet on the map, a single classification as the domain's,
 * the favors and the duties as a row each. Tribute out is the row's tribute
 * and its additional tax together — what the liege's tribute in counted for
 * the row — so the liege's ledger does not move. The figures a domain sums
 * from its own vassals or lines instead of storing (its realm's families,
 * hexes and garrison, its revenue), the additional tax, more than one
 * classification and the row's note go into `notes`, a paragraph each.
 * @param {object} raw a vassal row; normalised here
 * @param {{liegeUuid?: string, label?: (key: string) => string, makeId?: () => string}} [opts]
 *   `label` names a figure in the notes, by its lang key under the feature root
 *   (`field.realmFamilies`, `classification.outlands`)
 * @returns {{name: string, system: object}}
 */
export function promoteVassalRow(raw, { liegeUuid = "", label = (k) => k, makeId = defaultId } = {}) {
  const row = normalizeVassalRow(raw, makeId);
  const hexes = row.domainHexes;
  const hexText = (h) => [h.count === null ? "" : String(h.count), h.labels.join(", "), h.classes.map((c) => label(`classification.${c}`)).join(", ")]
    .filter(Boolean)
    .join(" · ");
  const lines = [];
  const add = (key, value) => {
    if (value !== null && value !== "" && value !== 0) lines.push(`<p><strong>${escape(label(key))}</strong>: ${escape(value)}</p>`);
  };
  add("field.realmFamilies", row.realmFamilies);
  add("field.realmHexes", hexText(row.realmHexes));
  add("field.realmGarrison", row.realmGarrisonGp);
  add("field.revenue", row.revenueGp);
  add("field.extraTax", row.extraTaxGp);
  if (hexes.classes.length > 1) add("field.domainHexes", hexText({ count: null, labels: [], classes: hexes.classes }));
  if (row.note) lines.push(`<p>${escape(row.note)}</p>`);

  const tract = hexes.count !== null || hexes.labels.length || row.families.peasant !== null;
  const record = {
    rulerUuid: row.rulerUuid,
    rulerName: row.rulerName,
    parentUuid: liegeUuid,
    classification: hexes.classes.length === 1 ? hexes.classes[0] : "",
    territory: tract ? [{ hexLabels: hexes.labels, count: hexes.count, families: row.families.peasant ?? 0 }] : [],
    holdings: row.families.urban ? [{ role: "settlement", families: row.families.urban }] : [],
    tributeGp: row.tributeGp === null ? null : row.tributeGp + row.extraTaxGp,
    favors: row.favors ? [{ label: row.favors }] : [],
    duties: row.duties ? [{ label: row.duties }] : [],
    notes: lines.join(""),
  };
  return { name: row.name, system: normalizeDomain(record, { makeId }) };
}

/* -------------------------------------------- */
/*  Sums                                         */
/* -------------------------------------------- */

/** Peasant families: the sum of the territory rows. */
export function peasantFamiliesOf(territory) {
  return rowsOf(territory).reduce((sum, row) => sum + count(row?.families), 0);
}

/**
 * How many hexes the territory covers: a row's labels where it names them,
 * its count where it does not. `unknown` counts the rows that give neither.
 * @returns {{total: number, unknown: number}}
 */
export function hexCountOf(territory) {
  let total = 0;
  let unknown = 0;
  for (const row of rowsOf(territory)) {
    const labels = labelsOf(row?.hexLabels);
    const n = labels.length || countOrNull(row?.count);
    if (n === null) unknown += 1;
    else total += n;
  }
  return { total, unknown };
}

/**
 * Urban families: the sum over the settlements held. A placed settlement's
 * figure is its place's, read through `placeFamilies(uuid)`; an unplaced one's
 * is the row's own. `unknown` counts the settlements with no figure, so a
 * town whose families nobody has entered is not counted as empty.
 * @param {(uuid: string) => number|null|undefined} [placeFamilies]
 * @returns {{total: number, unknown: number}}
 */
export function urbanFamiliesOf(holdings, placeFamilies = () => null) {
  let total = 0;
  let unknown = 0;
  for (const row of rowsOf(holdings)) {
    if (row?.role !== "settlement") continue;
    const n = countOrNull(row.uuid ? placeFamilies(row.uuid) : row.families);
    if (n === null) unknown += 1;
    else total += n;
  }
  return { total, unknown };
}

/** The stronghold's value: the sum of the structures' costs. `unknown` counts the rows with no cost. */
export function strongholdValueOf(structures) {
  let total = 0;
  let unknown = 0;
  for (const row of rowsOf(structures)) {
    const gp = figure(row?.costGp);
    if (gp === null) unknown += 1;
    else total += Math.max(0, gp - (figure(row?.wornGp) ?? 0));
  }
  return { total, unknown };
}

/**
 * What one line comes to. Each side is its flat figure where one is set, its
 * rate times its families where a rate is, and null where neither is. A rate
 * over an unknown count of families is `unknown`: set, but not summable.
 * @param {object} line
 * @param {{peasant: number|null, urban: number|null}} families
 * @returns {{peasant: number|null, urban: number|null, total: number|null, set: boolean, unknown: boolean}}
 */
export function lineAmount(line, families) {
  const l = normalizeLine(line);
  let unknown = false;
  const side = (gp, per, fam) => {
    if (gp !== null) return gp;
    if (per === null) return null;
    if (fam === null || fam === undefined) {
      unknown = true;
      return null;
    }
    return per * fam;
  };
  const peasant = side(l.peasantGp, l.peasantPer, families?.peasant);
  const urban = side(l.urbanGp, l.urbanPer, families?.urban);
  const set = LINE_FIELDS.some((k) => l[k] !== null);
  const total = peasant === null && urban === null ? null : (peasant ?? 0) + (urban ?? 0);
  return { peasant, urban, total, set, unknown };
}

/**
 * Tribute in: what the vassals pay, from their summary rows and from the
 * vassal domains' own tribute out. A row's payment is its tribute and its
 * extra tax; a vassal whose tribute is unset is `unknown`.
 * @param {object[]} vassalRows
 * @param {{tributeGp: number|null}[]} vassalDomains plain records of the vassal actors
 * @param {number} [sharePct] how much of what they pay arrives, in whole gold pieces where any is lost
 * @returns {{total: number, paid: number, unknown: number, count: number}} `paid` is what they sent
 */
export function tributeInOf(vassalRows, vassalDomains = [], sharePct = 100) {
  let total = 0;
  let unknown = 0;
  const rows = rowsOf(vassalRows);
  for (const row of rows) {
    const gp = figure(row?.tributeGp);
    if (gp === null) unknown += 1;
    else total += gp + (figure(row?.extraTaxGp) ?? 0);
  }
  for (const vassal of vassalDomains ?? []) {
    const gp = figure(vassal?.tributeGp);
    if (gp === null) unknown += 1;
    else total += gp;
  }
  return { total: sharePct === 100 ? total : Math.floor((total * sharePct) / 100), paid: total, unknown, count: rows.length + (vassalDomains?.length ?? 0) };
}

/**
 * An unset line's amount from the imported tables, shaped as `lineAmount` shapes a typed one; null where they give neither side.
 * @param {{peasant: number|null, urban: number|null}|undefined} sides
 */
function workedAmount(sides) {
  const peasant = figure(sides?.peasant);
  const urban = figure(sides?.urban);
  return peasant === null && urban === null ? null : { peasant, urban, total: (peasant ?? 0) + (urban ?? 0), set: true, unknown: false, worked: true };
}

/**
 * The domain's month as the record states it: each line's amount, tribute in
 * and out, the other lines, and the totals over what is known. `unset` counts
 * the lines with no figure at all and `unknown` the lines whose rate meets an
 * unknown count of families; either one makes the ledger `partial`, and the
 * totals then say "at least", never "exactly".
 * @param {object} record a normalised domain record
 * `worked` holds what the imported tables make of a line left unset; that
 * line's amount is marked `worked`, and a typed one stands.
 * @param {{families: {peasant: number|null, urban: number|null}, vassalDomains?: object[], worked?: {lines?: Record<string, {peasant: number|null, urban: number|null}>, tributeShare?: number}}} ctx
 */
export function ledgerOf(record, { families, vassalDomains = [], worked = {} } = {}) {
  const rec = normalizeDomain(record, { makeId: () => "" });
  const fam = families ?? { peasant: peasantFamiliesOf(rec.territory), urban: null };
  let unset = 0;
  let unknown = 0;
  const side = (lines, /** @type {readonly string[]} */ keys) => keys.map((key) => {
    const typed = lineAmount(lines[key], fam);
    const amount = typed.set ? typed : workedAmount(worked.lines?.[key]) ?? typed;
    if (!amount.set) unset += 1;
    if (amount.unknown) unknown += 1;
    return { key, ...amount, note: lines[key].note };
  });
  const others = (rows) => rows.map((row) => {
    if (row.gp === null) unset += 1;
    return row;
  });
  const revenue = side(rec.revenue, REVENUE_LINES);
  const expenses = side(rec.expenses, EXPENSE_LINES);
  const otherRevenue = others(rec.otherRevenue);
  const otherExpenses = others(rec.otherExpenses);

  const tributeIn = tributeInOf(rec.vassalRows, vassalDomains, worked.tributeShare);
  unknown += tributeIn.unknown;
  // Tribute is owed only where there is a lord to owe it to.
  const owed = Boolean(rec.parentUuid || rec.liegeName);
  const tributeOut = { owed, gp: owed ? rec.tributeGp : 0 };
  if (owed && rec.tributeGp === null) unset += 1;

  const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] ?? 0), 0);
  const revenueTotal = sum(revenue, "total") + sum(otherRevenue, "gp") + tributeIn.total;
  const expenseTotal = sum(expenses, "total") + sum(otherExpenses, "gp") + (tributeOut.gp ?? 0);
  return {
    families: fam,
    revenue,
    expenses,
    otherRevenue,
    otherExpenses,
    tributeIn,
    tributeOut,
    totals: { revenue: revenueTotal, expenses: expenseTotal, income: revenueTotal - expenseTotal },
    unset,
    unknown,
    partial: unset + unknown > 0,
  };
}

/* -------------------------------------------- */
/*  The realm and what it holds                  */
/* -------------------------------------------- */

/** A plain domain record, the shape the realm walks read. */
export function domainRecord(doc) {
  const sys = doc?.system ?? {};
  return {
    uuid: doc?.uuid ?? "",
    name: doc?.name ?? "",
    parentUuid: sys.parentUuid ?? "",
    rulerUuid: sys.rulerUuid ?? "",
    tributeGp: figure(sys.tributeGp),
    holdings: rowsOf(sys.holdings).map((r) => r?.toObject?.() ?? r),
  };
}

/** Does this record hold exactly this place? */
export const holdsIn = (record, placeUuid) => Boolean(placeUuid) && rowsOf(record?.holdings).some((h) => h?.uuid === placeUuid);

/**
 * The domain a place belongs to: the one holding the place itself, else the
 * one holding the nearest place it is inside of. `chain` is the place's uuid
 * followed by its ancestors, nearest first.
 */
export function domainHolding(records, chain) {
  for (const uuid of chain ?? []) {
    const found = (records ?? []).find((r) => holdsIn(r, uuid));
    if (found) return found;
  }
  return null;
}

/** The record already holding a place, other than `domainUuid` — the one a second hold would collide with. */
export function holdConflict(records, domainUuid, placeUuid) {
  return (records ?? []).find((r) => r.uuid !== domainUuid && holdsIn(r, placeUuid)) ?? null;
}

/* -------------------------------------------- */
/*  The realm on the map                         */
/* -------------------------------------------- */

/**
 * A domain's realm, its sovereign first and the domain last: the lieges above
 * it that are domains of the index, then itself. A domain the index does not
 * hold is a realm of its own; a liege that is gone ends the walk, so the
 * domain under it reads as a sovereign. Cycle-safe (`ancestorUuids`).
 * @param {Map<string, {parentUuid: string}>} index domain records by uuid (`indexPlaces`)
 */
export function realmChain(uuid, index) {
  if (!index?.has?.(uuid)) return [uuid];
  return [...ancestorUuids(uuid, index).filter((u) => index.has(u)).reverse(), uuid];
}

/**
 * How high in the realm a border between two domains runs: 0 where they
 * answer to different sovereigns or `across` is null (no domain on the far
 * side), and otherwise how many lieges, from the top, their realm chains share
 * — 1 between two vassals of one sovereign, or a sovereign and its vassal.
 */
export function borderTier(uuid, across, index) {
  if (!across) return 0;
  const a = realmChain(uuid, index);
  const b = realmChain(across, index);
  let shared = 0;
  while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
  return shared;
}

const byName = (a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")) || String(a.uuid).localeCompare(String(b.uuid));

/**
 * Domain uuids in realm order: each sovereign by name, followed by its vassals
 * depth first, each level by name. A domain caught in a loop of lieges, which
 * no sovereign reaches, comes last.
 * @param {Array<{uuid: string, parentUuid: string, name?: string}>} records
 */
export function realmOrder(records) {
  const index = indexPlaces(records);
  const under = new Map();
  for (const r of records ?? []) {
    if (!index.has(r.parentUuid) || r.parentUuid === r.uuid) continue;
    if (!under.has(r.parentUuid)) under.set(r.parentUuid, []);
    under.get(r.parentUuid).push(r);
  }
  const out = [];
  const seen = new Set();
  const walk = (r) => {
    if (seen.has(r.uuid)) return;
    seen.add(r.uuid);
    out.push(r.uuid);
    for (const v of (under.get(r.uuid) ?? []).sort(byName)) walk(v);
  };
  for (const r of [...(records ?? [])].filter((r) => realmChain(r.uuid, index).length === 1).sort(byName)) walk(r);
  for (const r of [...(records ?? [])].sort(byName)) walk(r);
  return out;
}

/**
 * A colour per domain, as `#rrggbb`: a sovereign's from `base` (a hash of its
 * uuid, so the same on every client), and a vassal's its liege's lightened by
 * its place among the liege's vassals, ordered by uuid so a rename moves no
 * colour. The first of n vassals is lightened `step / (n + 1)`, never zero, so
 * no vassal takes its liege's own colour.
 * @param {Array<{uuid: string, parentUuid: string}>} records
 * @param {{base?: (uuid: string) => string, step?: number}} [opts]
 * @returns {Map<string, string>}
 */
export function domainColors(records, { base = hashedColor, step = 0.5 } = {}) {
  const index = indexPlaces(records);
  const kin = new Map();
  for (const r of records ?? []) {
    if (!index.has(r.parentUuid)) continue;
    if (!kin.has(r.parentUuid)) kin.set(r.parentUuid, []);
    kin.get(r.parentUuid).push(r.uuid);
  }
  for (const list of kin.values()) list.sort();
  const colors = new Map();
  for (const r of records ?? []) {
    const chain = realmChain(r.uuid, index);
    let color = base(chain[0]);
    for (let k = 1; k < chain.length; k++) {
      const siblings = kin.get(chain[k - 1]) ?? [chain[k]];
      color = lighten(color, ((siblings.indexOf(chain[k]) + 1) / (siblings.length + 1)) * step);
    }
    colors.set(r.uuid, color);
  }
  return colors;
}

const mapKeyOf = (map) => `${map?.sceneUuid ?? ""}|${map?.key ?? ""}`;
const isMapped = (row) => Boolean(row?.map?.sceneUuid || row?.map?.key);

/**
 * A domain's territory with the map read in. Every stored row comes first, in
 * its stored order with its stored `index`, and `mapState` says where its hex
 * stands: "painted" where the hex its `map` names is still painted into this
 * domain, "stale" where it is not (erased, painted to another domain, or its
 * scene gone), "unmapped" where it names none. Then one row READ from the map
 * (`stored: false`, `mapState: "read"`, no index) for each painted hex no
 * stored row names: one hex and no families. The stored row wins its hex, and
 * an erased hex leaves its row standing.
 * @param {object[]} stored the record's territory rows
 * @param {Array<{sceneUuid: string, key: string, label: string, sceneName?: string}>} painted
 *   the hexes painted into this domain, on every scene
 */
export function territoryRows(stored, painted = []) {
  const paintedKeys = new Set((painted ?? []).map(mapKeyOf));
  const rows = rowsOf(stored).map((raw, index) => {
    const row = raw?.toObject?.() ?? raw;
    const mapState = !isMapped(row) ? "unmapped" : paintedKeys.has(mapKeyOf(row.map)) ? "painted" : "stale";
    return { ...row, index, stored: true, mapState };
  });
  const claimed = new Set(rows.filter(isMapped).map((r) => mapKeyOf(r.map)));
  for (const hex of painted ?? []) {
    const key = mapKeyOf(hex);
    if (claimed.has(key)) continue;
    claimed.add(key);
    const row = normalizeTerritoryRow({
      id: `map.${hex.sceneUuid}.${hex.key}`,
      hexLabels: [hex.label],
      count: 1,
      map: { sceneUuid: hex.sceneUuid, key: hex.key },
    });
    rows.push({ ...row, sceneName: text(hex.sceneName), index: null, stored: false, mapState: "read" });
  }
  return rows;
}

/**
 * The stored rows a painted hex may be kept as instead of a new row: those
 * naming no hex on a map and covering one hex at most, so a record's row for
 * a hex is tied to the hex painted for it rather than counted beside it.
 * A row is named by its id, so a row added or removed while a picker is open
 * moves no other; a row with no id (written before rows had them) is not offered.
 * @returns {Array<{row: object}>}
 */
export function keepCandidates(stored) {
  return rowsOf(stored)
    .map((raw) => ({ row: raw?.toObject?.() ?? raw }))
    .filter(({ row }) => {
      if (!row?.id || isMapped(row)) return false;
      const n = hexCountOf([row]);
      return n.unknown === 0 && n.total <= 1;
    });
}

/**
 * The territory rows with a painted hex kept: tied to the row with this id
 * where that row is one of `keepCandidates`, else added as a row of its own
 * naming the hex (also where the row has since gone or been tied). Every other
 * row is unchanged.
 * @param {object[]} stored
 * @param {{sceneUuid: string, key: string, label: string}} hex
 * @param {string|null} [rowId]
 * @returns {object[]}
 */
export function keepPaintedRow(stored, hex, rowId = null, makeId = defaultId) {
  const rows = rowsOf(stored).map((raw) => ({ ...(raw?.toObject?.() ?? raw) }));
  const map = { sceneUuid: text(hex?.sceneUuid), key: text(hex?.key) };
  const at = rowId ? rows.findIndex((r) => r.id === rowId) : -1;
  if (at >= 0 && keepCandidates(rows).some((c) => c.row.id === rowId)) {
    rows[at] = { ...rows[at], map };
  } else {
    rows.push(normalizeTerritoryRow({ id: makeId(), hexLabels: hex?.label ? [hex.label] : [], count: 1, map }, makeId));
  }
  return rows;
}
