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
import { FACTION_KINDS, FACTION_TYPE, RELATION_STANCES } from "../factions/constants.mjs";
import { districtPlaceId, poiGroupOf } from "./poi-binding.mjs";
import { caseCarriesNothing, titleCaseHeading } from "./printed-name.mjs";

/** Whether a cookbook entry is an authored organisation. */
export const isOrganisationRow = (entry) => entry?.kind === "kind.organisation" && !!entry?.organisation && typeof entry.organisation === "object";

/**
 * An authored organisation's block, read defensively: the kind and every
 * stance held to this module's vocabulary, every list an array of ids, and
 * each quarter it controls turned into the id of that quarter's own place.
 *
 * A member is an id, or `{id, hidden}` where the page keeps the tie secret.
 * `hidden` gates display, never access (`occupantField`).
 * @param {string} book
 * @param {object} entry the organisation's cookbook entry
 * @param {Record<string, object>} entries the book's cookbook entries
 * @returns {{kind: string, namedAfterSeat: boolean, seat: string, seatQuarter: string, holdings: string[], leader: string,
 *   members: {id: string, hidden: boolean}[], controls: string[], relations: {to: string, stance: string, hidden: boolean}[]}}
 */
export function organisationPlan(book, entry, entries = {}) {
  const o = entry?.organisation ?? {};
  const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x) : []);
  const quarterOf = (id) => poiGroupOf(entries[id]?.meta?.group)?.district ?? "";
  const person = (v) => {
    const id = typeof v === "string" ? v : typeof v?.id === "string" ? v.id : "";
    return id ? { id, hidden: (typeof v === "object" && v?.hidden === true) } : null;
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
  return {
    kind: FACTION_KINDS.includes(o.kind) ? o.kind : "other",
    // The entry's name is the seat's keyed heading, and the key number is the place's.
    namedAfterSeat: o.nameFrom === "seat",
    seat: typeof o.seat === "string" ? o.seat : "",
    // Where the organisation is seated until its own keyed place is imported.
    seatQuarter: quarterOf(o.seat),
    holdings: ids(o.holdings),
    leader,
    // The leader belongs to it, first; a secret leader is rostered secret.
    members,
    controls: [...new Set(ids(o.controls).map(quarterOf).filter(Boolean).map((q) => districtPlaceId(book, q)))],
    relations: (Array.isArray(o.relations) ? o.relations : [])
      .filter((r) => typeof r?.to === "string" && r.to && RELATION_STANCES.includes(r?.stance))
      .map((r) => ({ to: r.to, stance: r.stance, hidden: r.hidden === true })),
  };
}

/**
 * Actor data for one AUTHORED organisation, claimed under its entry's own id.
 * The quarters it controls ride on the flag as the ids of those quarters'
 * places: a Region only exists once a map does, so the map step turns them
 * into the regions it draws (`controlledRegions`).
 * @param {object} p
 * @param {string} p.entryId the organisation's cookbook id
 * @param {string} p.name as read off the page, or the entry's label
 * @param {string} [p.gmNotes] materialized book text
 * @param {{uuid: string, name: string}[]} [p.holdings]
 * @param {string[]} [p.controls] ids of the quarters' places
 */
export function organisationData({
  entryId, book, bookLabel = "", name, kind = "other", gmNotes = "", seatUuid = "", leaderUuid = "", holdings = [], controls = [], folderId = null,
}) {
  return {
    name,
    type: FACTION_TYPE,
    img: "icons/svg/hanging-sign.svg",
    folder: folderId,
    system: {
      kind: FACTION_KINDS.includes(kind) ? kind : "other",
      seatUuid,
      leaderUuid,
      // The overview is the Judge's, so it lands in `gmNotes`; the public
      // `notes` stays empty, since a description could name a hidden head.
      notes: "",
      gmNotes,
      holdings: holdings.filter((h) => h?.uuid).map((h) => ({ uuid: h.uuid, name: h.name ?? "", note: "", hidden: false })),
      members: [],
    },
    flags: {
      [MODULE_ID]: {
        cookbook: { id: entryId, book, kind: "kind.faction", unaudited: true, bookLabel, ...(controls.length ? { controls } : {}) },
      },
    },
  };
}

/** Whether a cookbook entry is an authored strength grid. */
export const isStrengthGridRow = (entry) =>
  entry?.kind === "kind.strengthGrid" && !!entry?.strength?.columns && typeof entry.strength.columns === "object";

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

/**
 * The relation rows an organisation is still owed: one per planned relation
 * whose other end exists and which the sheet does not already carry. A row the
 * Judge has rewritten is the Judge's, so a held uuid is never touched.
 * @param {{uuid: string}[]} held the faction's current relation rows
 * @param {{to: string, stance: string, hidden: boolean}[]} planned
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
    rows.push({ uuid: other.uuid, name: other.name ?? "", stance: r.stance, note, hidden: r.hidden });
  }
  return rows;
}

/**
 * The holdings and relation rows an import writes onto an organisation, without
 * their uuids: what `organisationData` and `owedRelations` build from the plan.
 * Clear Unused reads a world organisation against these, so a row the import
 * grew onto it since its Adventure was stored is not a Judge's edit. A target
 * the world holds no document for is skipped, as the import skips it.
 * @param {ReturnType<typeof organisationPlan>} plan
 * @param {(id: string) => string|null} nameOf the name of the world document built for a cookbook id
 * @param {string} [note] the page reference the relation rows carry
 * @returns {{holdings: {name: string, note: string, hidden: boolean}[], relations: {name: string, stance: string, note: string, hidden: boolean}[]}}
 */
export function writtenRows(plan, nameOf, note = "") {
  const named = (id) => {
    const name = nameOf(id);
    return typeof name === "string" ? name : null;
  };
  return {
    holdings: (plan?.holdings ?? []).map(named).filter((name) => name !== null).map((name) => ({ name, note: "", hidden: false })),
    relations: (plan?.relations ?? [])
      .map((r) => ({ name: named(r.to), stance: r.stance, note, hidden: r.hidden }))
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
