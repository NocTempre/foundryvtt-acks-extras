/**
 * Organisations in a settlement book — the Foundry-free half of binding them
 * to FACTIONS.
 *
 * A body becomes a faction one way: an authored `kind.organisation` row. The
 * row ships no word of the body's printed name (the faction is named from the
 * Judge's page when it is built) and says the rest by id: its seat, holdings,
 * leader, members, controlled quarters and relations, with this module's own
 * words for its kind (`FACTION_KINDS`) and each stance (`RELATION_STANCES`).
 * A person's `meta.group` is never read for membership.
 *
 * A body's unnamed people arrive by a second row, `kind.strengthGrid`, whose
 * neutral columns name by id the organisation each belongs to; its figures and
 * header words land as the faction's `strength`.
 * See docs/importer/DECISIONS.md, "An organisation the book introduces by name is an authored row".
 */
import { MODULE_ID } from "./constants.mjs";
import { FACTION_INKS, FACTION_KINDS, RELATION_STANCES } from "../factions/constants.mjs";
import { FACTION_TYPE } from "../lib/faction-kind.mjs";
import { districtPlaceId, poiGroupOf } from "./poi-binding.mjs";
import { caseCarriesNothing, printKey, titleCaseHeading } from "./printed-name.mjs";

/** Whether a cookbook entry is an authored organisation. */
export const isOrganisationRow = (entry) => entry?.kind === "kind.organisation" && Boolean(entry?.organisation) && typeof entry.organisation === "object";

/**
 * The colour an organisation's `ink` word names, or null.
 * @param {{ink?: string}} organisation
 * @returns {string | null}
 */
const inkOf = ({ ink = "" }) => Object.entries(FACTION_INKS).find(([word]) => word === ink)?.[1] ?? null;

/**
 * An authored organisation's block, read defensively: the kind and every
 * stance held to this module's vocabulary, every list an array of ids, and
 * each quarter it controls turned into the id of that quarter's own place.
 *
 * A member is an id, or `{id, hidden}` where the page keeps the tie secret.
 * `hidden` gates display, never access (`occupantField`). A member's `title`, a
 * relation's `source` and a senator's `name` and `party` are cuts (`cutText`);
 * a member's `count` names the read field that counts them.
 * @param {string} book
 * @param {object} entry the organisation's cookbook entry
 * @param {Record<string, object>} entries the book's cookbook entries
 * @returns {{kind: string, color: string | null, namedAfterSeat: boolean, nameCut?: Cut, seat: string, seatQuarter: string, holdings: string[], unheld: string[], leader: string,
 *   members: {id: string, hidden: boolean, title?: Cut, count?: string}[], controls: string[],
 *   relations: {to: string, stance: string, hidden: boolean, source?: Cut}[], aims: {text: Cut, when?: Cut, hidden: boolean}[], senators: {id: string, name?: Cut, party?: Cut}[]}}
 */
export function organisationPlan(book, entry, entries = {}) {
  const o = entry?.organisation ?? {};
  const ids = (v) => /** @type {string[]} */ (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x) : []);
  const quarterOf = (id) => poiGroupOf(entries[id]?.meta?.group)?.district ?? "";
  const person = (/** @type {string | {id?: unknown, hidden?: unknown, title?: Cut, count?: string} | null | undefined} */ v) => {
    const said = typeof v === "object" && v !== null ? v : {};
    const id = typeof v === "string" ? v : typeof v?.id === "string" ? v.id : "";
    return id ? { id, hidden: said.hidden === true, ...(said.title ? { title: said.title } : {}), ...(said.count ? { count: said.count } : {}) } : null;
  };
  const head = person(o.leader);
  // One row per person; a tie is concealed when any spelling of it says so.
  const members = [];
  for (const p of [head, ...(Array.isArray(o.members) ? o.members : []).map(person)]) {
    if (!p) continue;
    const held = members.find((m) => m.id === p.id);
    if (held) held.hidden ||= p.hidden;
    else members.push(p);
  }
  const leader = head?.id ?? "";
  const ground = /** @type {{holdings?: unknown, unheld?: unknown}} */ (/** @type {unknown} */ (o));
  return {
    kind: FACTION_KINDS.includes(o.kind) ? o.kind : "other",
    color: inkOf(o),
    // The entry's name is the seat's keyed heading, and the key number is the place's.
    namedAfterSeat: o.nameFrom === "seat",
    // The name stands inside a sentence and is cut from it.
    ...(typeof o.nameFrom === "object" ? { nameCut: /** @type {Cut} */ (o.nameFrom) } : {}),
    seat: typeof o.seat === "string" ? o.seat : "",
    // Where the organisation is seated until its own keyed place is imported.
    seatQuarter: quarterOf(o.seat),
    holdings: ids(ground.holdings),
    // Places inside a holding that the page says are not the body's.
    unheld: ids(ground.unheld),
    leader,
    // The leader belongs to it, first; a secret leader is rostered secret.
    members,
    controls: [...new Set(ids(o.controls).map(quarterOf).filter(Boolean).map((q) => districtPlaceId(book, q)))],
    relations: /** @type {({to: string, stance: string, hidden?: unknown, source?: Cut} | null)[]} */ (Array.isArray(o.relations) ? o.relations : [])
      .flatMap((r) => (typeof r?.to === "string" && r.to && RELATION_STANCES.includes(r.stance)
        ? [{ to: r.to, stance: r.stance, hidden: r.hidden === true, ...(r.source ? { source: r.source } : {}) }] : [])),
    aims: /** @type {{text: Cut, when?: Cut, hidden?: boolean}[]} */ (Array.isArray(o.aims) ? o.aims : []).map((aim) => ({ ...aim, hidden: aim.hidden === true })),
    senators: /** @type {{id?: unknown, name?: Cut, party?: Cut}[]} */ (Array.isArray(o.senators) ? o.senators : []).map((s) => ({ ...s, id: ids([s.id])[0] ?? "" })),
  };
}

/**
 * A stretch of one of the organisation's own read fields: from and to a letter
 * of it, with the `printKey` of the words and the page they stand on.
 * @typedef {{field: string, at: [number, number], key: string, cite?: string}} Cut
 */

/** @typedef {{fields?: Record<string, unknown>}} Node an executed entry */

/** @type {(node: Node | null | undefined, cut: Cut | undefined) => string} The words a cut takes from an executed node, opening on a capital; "" where the page reads anything but what was cut. */
export function cutText(node, cut) {
  if (!cut) return "";
  const read = node?.fields?.[cut.field];
  const { text, title, caps } = /** @type {{text?: string, title?: string | null, caps?: boolean}} */ (typeof read === "string" ? { text: read } : (Array.isArray(read) ? read[0] : read) ?? {});
  const words = (text ?? title ?? "").slice(...cut.at).trim();
  if (!words || printKey(words) !== cut.key) return "";
  return caps === true ? titleCaseHeading(words) : `${words[0].toUpperCase()}${words.slice(1)}`;
}

/** @type {(node: Node | null | undefined, terms: {title?: Cut, count?: string}) => {title: string, quantity: number | null}} What a member's row is told by the page: the title, and the count where one whole number is printed. */
export function memberTerms(node, { title, count }) {
  const n = count ? node?.fields?.[count] : null;
  return { title: cutText(node, title), quantity: typeof n === "number" && Number.isInteger(n) ? n : null };
}

/** @type {(node: Node | null | undefined, tie: {source?: Cut}, cite?: string) => string} A relation's note: the sentence that states the tie and its page, or the organisation's own page. */
export function relationNote(node, { source }, cite = "") {
  const words = cutText(node, source);
  return words ? `${words} (${source?.cite})` : cite;
}

/** @type {(node: Node | null | undefined, aims: {text: Cut, when?: Cut, hidden: boolean}[]) => {text: string, when: string, page: string, hidden: boolean}[]} What a body wants, as its sheet's own dialog writes it; an aim the page no longer reads so is left out. */
export const aimsData = (node, aims) => aims.map(({ text, when, hidden }) => ({ text: cutText(node, text), when: cutText(node, when), page: text.cite ?? "", hidden })).filter(({ text }) => text);

/** @type {(part: unknown) => Cut[]} Every cut a part of an organisation's block holds, however deep. */
export const cutsIn = (part) => {
  if (part === null || typeof part !== "object") return [];
  return "field" in part && "key" in part ? [/** @type {Cut} */ (part)] : /** @type {unknown[]} */ (Object.values(part)).flatMap(cutsIn);
};

/** @type {(words: string) => number | null} The figure a cut's words print, its sign and thousands read. */
function figureIn(words) {
  const [printed] = /[-+]?\d[\d,]*(?:\.\d+)?/u.exec(words.replace(/[\u{2212}\u{2013}]/u, "-")) ?? [];
  return printed ? Number(printed.replaceAll(",", "")) : null;
}

/** The dealings' fields that hold a figure; every other cut is words. */
const FIGURES = new Set(["percent", "friendPercent", "fee", "target", "value"]);
/** What a page's reaction roll is thrown on. */
const REACTION_DICE = "2d6";

/** @typedef {{text?: string, who?: string, label?: string, page?: string}} DealingRow */

/**
 * What a body does for outsiders, how it is joined and what its members owe and
 * get, as its sheet's own boards write them. A line the page no longer reads is
 * left out; a figure it no longer reads is blank. The table of outcomes is
 * linked once it is imported (`fillOutcomes`).
 * @param {Node | null | undefined} node the executed organisation
 * @param {unknown} organisation the authored block
 */
export function dealingsData(node, organisation) {
  const { services = [], joining, duties = [] } = /** @type {{services?: object[], joining?: {parts?: object[], outcomes?: object[], table?: string, dice?: unknown}, duties?: object[]}} */ (organisation);
  const said = (/** @type {object} */ row) => {
    const [first] = cutsIn(row);
    const read = /** @type {[string, unknown][]} */ (Object.entries(row)).map(([key, value]) => {
      const [cut] = cutsIn(value);
      if (!cut) return [key, value];
      const words = cutText(node, cut);
      return [key, FIGURES.has(key) ? figureIn(words) : words];
    });
    return /** @type {DealingRow} */ ({ ...Object.fromEntries(read), ...(first?.cite ? { page: first.cite } : {}) });
  };
  const { parts = [], outcomes = [], table = "", dice, ...terms } = joining ?? {};
  return {
    services: services.map(said).filter(({ text }) => text),
    duties: duties.map(said).filter(({ text }) => text),
    ...(joining ? { joining: {
      ...said({ ...terms, ...(typeof dice === "object" ? { dice } : {}) }), ...(dice === "reaction" ? { dice: REACTION_DICE } : {}),
      parts: parts.map(said).filter(({ label }) => label).map(({ page: _page, ...part }) => part),
      outcomes: table ? outcomes.map(said).map(({ page: _page, ...outcome }) => outcome) : [],
    } } : {}),
  };
}

/** @type {(note: string, source: Cut | undefined, cite: string) => boolean} Whether a stored note is the one an import wrote for this relation, told by the sentence's key. */
const isWrittenNote = (note, source, cite) => {
  const tail = source ? ` (${source.cite})` : "";
  return note === cite || (Boolean(source) && note.endsWith(tail) && printKey(note.slice(0, -tail.length)) === source?.key);
};

/**
 * A council's seats: one row per senator the page names, tied to the person's
 * actor where there is one, and as many seats as rows. Null where it seats nobody.
 * @param {object|null} node the executed organisation
 * @param {{id: string, name?: Cut, party?: Cut}[]} senators
 * @param {(id: string) => {uuid: string, level: number}|null} actorOf the person's actor and level, as the tab's own picker writes them
 */
export function senateData(node, senators, actorOf) {
  const rows = senators
    .map((s, i) => ({ id: `seat${i + 1}`, uuid: "", ...actorOf(s.id), name: cutText(node, s.name), party: cutText(node, s.party) }))
    .filter((s) => s.uuid || s.name);
  return rows.length ? { senate: { seats: rows.length }, senators: rows } : null;
}

/**
 * Actor data for one AUTHORED organisation, claimed under its entry's own id.
 * The writer states the `cookbook` stamp (`stampForEntry`, importing/state.mjs),
 * which keeps this file free of Foundry; it carries the organisation's id, its
 * book and kind, and the quarters it controls as the ids of those quarters'
 * places: a Region only exists once a map does, so the map step turns them
 * into the regions it draws (`controlledRegions`).
 * @param {object} p
 * @param {string} p.name as read off the page, or the entry's label
 * @param {string} [p.kind]
 * @param {string | null} [p.color]
 * @param {string} [p.gmNotes] materialized book text
 * @param {{uuid: string, name: string}[]} [p.holdings]
 * @param {ReturnType<typeof aimsData>} [p.aims]
 * @param {object} [p.dealings] its dealings' fields (`dealingsData`)
 * @param {object|null} [p.council] a council's fields (`senateData`)
 * @param {object} p.stamp the document's `cookbook` flag
 */
export function organisationData({
  name, kind = "other", color = null, gmNotes = "", seatUuid = "", leaderUuid = "", holdings = [], aims = [], dealings = {}, council = null, folderId = null, stamp,
}) {
  return {
    name,
    type: FACTION_TYPE,
    img: "icons/svg/hanging-sign.svg",
    folder: folderId,
    system: {
      kind: FACTION_KINDS.includes(kind) ? kind : "other",
      color,
      seatUuid,
      leaderUuid,
      // The overview is the Judge's, so it lands in `gmNotes`; the public
      // `notes` stays empty, since a description could name a hidden head.
      notes: "",
      gmNotes,
      holdings: holdings.filter((h) => h?.uuid).map((h) => ({ uuid: h.uuid, name: h.name ?? "", note: "", hidden: false })),
      members: [],
      aims,
      ...dealings,
      ...council,
    },
    flags: {
      [MODULE_ID]: {
        cookbook: stamp,
      },
    },
  };
}

/** Whether a cookbook entry is an authored strength grid. */
export const isStrengthGridRow = (entry) =>
  entry?.kind === "kind.strengthGrid" && Boolean(entry?.strength?.columns) && typeof entry.strength.columns === "object";

/**
 * Whose columns a strength grid's are: the `columns` block maps each neutral
 * column key to an organisation id, and a body may own several. The revenue
 * column belongs to a body only when every column is that body's.
 * @param {object} entry the grid's cookbook entry
 * @returns {{owners: Map<string, string[]>, revenue: string}} organisation id to its column keys, in grid order
 */
export function strengthPlan(entry) {
  const block = entry?.strength ?? {};
  const owners = new Map();
  for (const [key, id] of Object.entries(block.columns ?? {})) {
    if (typeof id !== "string" || !id || typeof key !== "string" || !key) continue;
    (owners.get(id) ?? owners.set(id, []).get(id)).push(key);
  }
  const revenue = owners.size === 1 && typeof block.revenue === "string" ? block.revenue : "";
  return { owners, revenue };
}

const LEVEL_LABEL = /^(\d+)(?:st|nd|rd|th)$/iu;
const TOTAL_LABEL = /^total$/iu;

/**
 * A body's strength block from a grid read off the page: its columns' header
 * words, one row per level with the count under each of its columns and the
 * revenue where the grid states it. The grid's total row is never stored; it
 * is checked against the column sums and a disagreeing column is reported as a
 * mis-cut. A header set in small capitals is set as a name.
 * @param {{rows: {label: string, cells: object}[], header?: object}} grid the executed grid
 * @param {string[]} colKeys the body's columns, in grid order
 * @param {{revenue?: string, note?: string}} [opts] the revenue column's key; the page reference
 * @returns {{strength: object, problems: string[]}|null} null when the grid has no level row
 */
export function strengthFromGrid(grid, colKeys, { revenue = "", note = "" } = {}) {
  const nameOf = (s) => (caseCarriesNothing(s) ? titleCaseHeading(s) : s);
  const keys = (colKeys ?? []).filter((k) => typeof k === "string" && k);
  if (!keys.length) return null;
  const rows = [];
  let total = null;
  for (const r of grid?.rows ?? []) {
    const label = String(r?.label ?? "").trim();
    const cells = r?.cells ?? {};
    if (TOTAL_LABEL.test(label)) {
      total = keys.map((k) => (Number.isFinite(Number(cells[k])) ? Number(cells[k]) : null));
      continue;
    }
    const m = LEVEL_LABEL.exec(label);
    if (!m) continue;
    const rev = revenue ? cells[revenue] : undefined;
    rows.push({
      level: Number(m[1]),
      label: "",
      counts: keys.map((k) => (Number.isFinite(Number(cells[k])) ? Number(cells[k]) : 0)),
      revenue: revenue && Number.isFinite(Number(rev)) && rev !== null && rev !== "" ? Number(rev) : null,
    });
  }
  if (!rows.length) return null;
  const problems = [];
  if (total) {
    keys.forEach((k, i) => {
      const sum = rows.reduce((s, r) => s + r.counts[i], 0);
      if (total[i] !== null && total[i] !== sum) problems.push(`column ${k} sums to ${sum}, the page's total row says ${total[i]}`);
    });
  }
  const columns = keys.map((k) => ({ label: nameOf(String(grid?.header?.[k] ?? "").trim()) }));
  return { strength: { columns, rows, note, hidden: false }, problems };
}

/** @typedef {{holdings?: string[], members?: string[], relations?: string[]}} Given the cookbook ids of the rows an import has once given a body, kept under its `cookbook.given` */

/**
 * What a later import may still give a body: a row it was given before and no longer holds was taken off by hand.
 * @template {{id: string}} T
 * @param {T[]} rows
 * @param {string[]} [given]
 */
export const notYetGiven = (rows, given = []) => rows.filter(({ id }) => !given.includes(id));

/**
 * The relation rows an organisation is still owed: one per planned relation
 * whose other end exists and which the sheet does not already carry. A row the
 * Judge has rewritten is the Judge's, so a held uuid is never touched.
 * @param {{uuid: string}[]} held the faction's current relation rows
 * @param {{to: string, stance: string, hidden: boolean, note?: string}[]} planned a row's own `note` stands before the shared one
 * @param {Map<string, {uuid: string, name: string}>} factions built organisations by cookbook id
 * @param {string} [note] a page reference for the row
 */
export function owedRelations(held, planned, factions, note = "") {
  const have = new Set((held ?? []).map((r) => r?.uuid).filter(Boolean));
  const rows = [];
  for (const r of planned ?? []) {
    const other = factions.get(r.to);
    if (!other?.uuid || have.has(other.uuid)) continue;
    have.add(other.uuid);
    rows.push({ uuid: other.uuid, name: other.name ?? "", stance: r.stance, note: r.note ?? note, hidden: r.hidden });
  }
  return rows;
}

/**
 * The holdings and relation rows an import writes onto an organisation, without
 * their uuids: what `organisationData` and `owedRelations` build from the plan.
 * Clear Unused reads a world organisation against these, so a row the import
 * grew onto it since its Adventure was stored is not a Judge's edit. A target
 * the world holds no document for is skipped, as the import skips it. A
 * relation's `note` is a test, since its words are the page's.
 * @param {ReturnType<typeof organisationPlan>} plan
 * @param {(id: string) => string|null} nameOf the name of the world document built for a cookbook id
 * @param {string} [note] the page reference the relation rows carry
 * @returns {{holdings: {name: string, note: string, hidden: boolean}[], relations: {name: string, stance: string, note: (note: string) => boolean, hidden: boolean}[]}}
 */
export function writtenRows(plan, nameOf, note = "") {
  const named = (id) => {
    const name = nameOf(id);
    return typeof name === "string" ? name : null;
  };
  return {
    holdings: (plan?.holdings ?? []).map(named).filter((name) => name !== null).map((name) => ({ name, note: "", hidden: false })),
    relations: (plan?.relations ?? [])
      .map((r) => ({ name: named(r.to), stance: r.stance, note: (/** @type {string} */ told) => isWrittenNote(told, r.source, note), hidden: r.hidden }))
      .filter((r) => r.name !== null),
  };
}

/**
 * The Regions a faction controls once a map is drawn: what it already held
 * that still exists, and the region of every quarter its flag names.
 * @param {string[]} held the faction's current `controls`
 * @param {string[]} quarterIds the quarters' place ids off the faction's flag
 * @param {Map<string, string>} regionOf quarter place id to the new map's Region uuid
 * @param {(uuid: string) => boolean} exists whether a held Region is still a document
 * @returns {string[]|null} the list to write, or null when it would not change
 */
export function controlledRegions(held, quarterIds, regionOf, exists) {
  const kept = (held ?? []).filter((uuid) => exists(uuid));
  const next = [...new Set([...kept, ...(quarterIds ?? []).map((q) => regionOf.get(q)).filter(Boolean)])];
  const same = next.length === (held ?? []).length && next.every((uuid, i) => uuid === held[i]);
  return same ? null : next;
}
