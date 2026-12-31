/**
 * Importing runtime: a gazetteer's domain records, as domain actors.
 *
 * `cookbookImportDomains` reads every domain row of the open books once and
 * makes one `acks-extras.domain` actor for each, a liege before its vassals,
 * holding the place its market stands on (`marketPlaceId`) in `holdings[0]`.
 * A held domain is topped up and never rewritten, except under a repair, which
 * writes the build over it a figure at a time (`keptEdits`). The links between
 * a liege and its vassals are reconciled in one pass once every domain exists
 * (`reconcileLinks`). `domain-record-binding.mjs` holds the reading and the
 * decisions; this file reads the world and writes it.
 * See docs/importer/DECISIONS.md, "A domain record is a register row read into a domain actor".
 */
import { pausePoint } from "../import-run.mjs";
import { noteLost } from "../blank-reads.mjs";
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { entryText } from "../prose.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { placeName } from "../market-profile-binding.mjs";
import { pressEntry } from "../entry-press.mjs";
import { progressBar } from "../../lib/progress.mjs";
import {
  isDomainRow, domainPlan, liegesFirst, domainRecordData, promotedFrom, vassalRowOf, linkVerdict, seededRowId,
} from "../domain-record-binding.mjs";
import { ENTRIES, domainRead } from "../transforms/domain-records.mjs";
import { isRecord } from "../../lib/sheet-rows.mjs";
import { DOMAIN_TYPE } from "../../lib/realm.mjs";
import { domainRecord, holdConflict, holdsIn, ROW_LISTS } from "../../domains/domain-logic.mjs";
import { sameValue } from "../held-edits.mjs";
import { lineOf, data, ctx, bookLabel } from "./state.mjs";
import {
  isRewriting, keepsJudgeFigure, keepsJudgeProse, claimActorImport, importedActor, importedActorsOfType, createDoc, ensureFolderPath,
} from "./target.mjs";
import { marketPlaceId } from "./adventure-places.mjs";
import { heldStructures, withStructureItems } from "./domain-structures.mjs";

/** The domains feature's own labels, the words a row's note names a column by. */
const domainLabel = (key) => game.i18n.localize(`ACKS-DOMAINS.${key}`);

/** The domain rows already warned about as unlisted in `transforms/domain-records.mjs`, so a run says each once. */
const warnedUnlisted = new Set();

/**
 * A built row with what a Judge typed beside it: each key the stored row holds
 * that the build has no value for, and that is not the model's own starting
 * value, is a listed edit (`keepsJudgeFigure`, the build's side being unset) and
 * is kept where the decision keeps it. A list is written whole, so a key left
 * out of the row would otherwise be blanked. A nested record is read the same way.
 * @param {object} built the build's row, or its nested record
 * @param {object} stored the stored row with the same seeded id
 * @param {object} base the model's blank row, the starting value of an unset key
 * @param {string} path the edit's path so far
 * @param {Actor} held
 * @param {string} cite
 */
function restoreUnset(built, stored, base, path, held, cite) {
  const out = { ...built };
  for (const [key, was] of Object.entries(stored ?? {})) {
    if (key === "id") continue;
    const at = `${path}.${key}`;
    if (isRecord(was)) {
      const sub = restoreUnset(isRecord(built[key]) ? built[key] : {}, was, base?.[key], at, held, cite);
      if (key in built || Object.keys(sub).length) out[key] = sub;
      continue;
    }
    if (key in built && built[key] !== null) continue;
    if (sameValue(was, key in built ? built[key] : base?.[key])) continue;
    if (keepsJudgeFigure(held, at, was, null, cite)) out[key] = was;
  }
  return out;
}

/**
 * Under a repair that carries a decision, the build with each figure a Judge
 * changed since the import left out of it, so the write that follows puts back
 * only what the page still says (`keepsJudgeFigure`, `keepsJudgeProse` list
 * what is kept). A list that stays is written whole, so each of its rows takes
 * from the stored row with its seeded id what the page left unset
 * (`restoreUnset`). Outside a decision, or on a forced repair, the build is returned as it was.
 * @param {Actor} held the domain the repair writes over
 * @param {object} built `domainRecordData`'s answer
 * @param {string} cite the row's page reference, which a listed edit names
 */
function keptEdits(held, built, cite) {
  const structures = heldStructures(held, built);
  const stored = { ...held.toObject().system, structures };
  const system = { ...built.system };
  for (const key of Object.keys(system)) {
    if (key === "structures" && !structures) continue;
    const kept = key === "gmNotes"
      ? keepsJudgeProse(/** @type {Parameters<typeof keepsJudgeProse>[0]} */ (/** @type {unknown} */ (held)), "system.gmNotes", stored.gmNotes ?? "", system.gmNotes, cite)
      : keepsJudgeFigure(held, `system.${key}`, stored[key], system[key], cite);
    if (kept) delete system[key];
  }
  for (const [list, normalize] of Object.entries(ROW_LISTS)) {
    if (!Array.isArray(system[list])) continue;
    const base = normalize({}, () => "");
    system[list] = system[list].map((row, i) => {
      const was = (stored[list] ?? []).find((r) => r.id === row.id);
      return was ? restoreUnset(row, was, base, `system.${list}.${i}`, held, cite) : row;
    });
  }
  return { ...built, system };
}

/**
 * Domain records as DOMAIN actors. Presence is asked by cookbook id before the
 * page is read for the actor, so a re-run tops up only what is absent: the
 * ruler's person and the market's place where the row holds none. A row whose
 * read fails is refused. One notice says what the run made; a run over a book
 * with no domain row returns its counts and says nothing.
 * @param {{books?: string[]|null}} [opts] `books` scopes the run to those book ids
 * @returns {Promise<{made: number, rewritten: number, already: number, parented: number, restored: number,
 *   retired: number, kept: number, waiting: number, refused: number}|null>}
 */
export async function cookbookImportDomains({ books = null } = {}) {
  if (!game.user.isGM) return null;
  const counts = { made: 0, rewritten: 0, already: 0, parented: 0, restored: 0, retired: 0, kept: 0, waiting: 0, refused: 0 };
  const todo = [];
  for (const bookId of [...data.books.keys()].filter((b) => ctx.sessionDocs.has(b) && (!books || books.includes(b)))) {
    const entries = data.books.get(bookId).entries;
    const rows = Object.entries(entries).filter(([id, e]) => {
      if (!isDomainRow(e)) return false;
      if (ENTRIES.has(id)) return true;
      noteLost(id);
      if (!warnedUnlisted.has(id)) {
        warnedUnlisted.add(id);
        console.warn(`${MODULE_ID} | ${id}: a domain row not listed in transforms/domain-records.mjs, not imported`);
      }
      return false;
    }).map(([id, e]) => ({ id, e, plan: domainPlan(e) }));
    if (rows.length) todo.push({ bookId, entries, rows });
  }
  if (!todo.length) return counts;
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressDomains`), todo.reduce((n, b) => n + b.rows.length, 0));
  try {
    for (const book of todo) await importBook(book, counts, bar);
  } finally {
    bar.finish();
  }
  ui.notifications.info(`${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.domainsDone`, counts)}`);
  return counts;
}

/** One book's domain rows: read, made liege first, then the links between them reconciled. */
async function importBook({ bookId, entries, rows }, counts, bar) {
  const reads = new Map();
  for (const { id, e } of rows) {
    const { records, reason } = await pressEntry(id).catch(() => ({ records: [], reason: "no-match" }));
    if (reason) {
      counts.refused++;
      continue;
    }
    const { read, node } = domainRead(records, id, { label: domainLabel });
    // A line whose printed total its own factors do not reproduce is the page's arithmetic, kept as read with the printed figure in the line's note: a count for the console, no fault.
    if (read.warnings.length) console.debug(`${MODULE_ID} | ${id}: ${read.warnings.length} line(s) do not reproduce their printed totals — ${read.warnings.join("; ")}`);
    if (read.unknown.length) console.warn(`${MODULE_ID} | ${id}: lines no field takes: ${read.unknown.join(", ")}`);
    reads.set(id, { node, read, e });
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const { order, liegeOf } = liegesFirst(rows);
  const docs = new Map();
  let folder;
  const folderId = async () => (folder ??= (await ensureFolderPath("Actor", [bookLabel(bookId), "Domains"], lineOf(bookId)))?.id ?? null);
  const held = (id) => docs.get(id) ?? importedActor(id, { copies: false });

  for (const id of order) {
    await pausePoint();
    const { plan, e } = byId.get(id);
    bar.step(e.name);
    const got = reads.get(id);
    if (!got) continue;
    const { node, read } = got;
    const above = liegeOf.get(id);
    const stands = plan.market ? await importedActor(marketPlaceId(bookId, plan.market, entries), { copies: false }) : null;
    const ruler = plan.ruler ? await importedActor(plan.ruler, { copies: false }) : null;
    const rewriting = isRewriting(id);
    const existing = await importedActor(id, { copies: false });
    const place = (await heldElsewhere(existing, stands)) ? null : stands;
    if (existing && !rewriting) {
      counts.already++;
      await topUp(existing, id, { place, ruler });
      docs.set(id, existing);
      continue;
    }
    // A vassal with a domain of its own is left off its liege's rows, and takes from that row what only it printed.
    const linked = new Set(plan.vassals.filter((v) => reads.has(v.id)).map((v) => v.key));
    const taken = above && reads.has(above.id) ? promotedFrom(above.id, above.key, reads.get(above.id).read, domainLabel) : null;
    const liege = above ? await held(above.id) : null;
    let built = domainRecordData({
      entryId: id, book: bookId, name: placeName(printedNameOf(node, e.name)), placeLabel: placeName(printedNameOf(node, "")),
      read, gmNotes: entryText(node, id, e.cite), place, rulerUuid: ruler?.uuid ?? "",
      // A repair never writes the link: the reconcile owns it.
      liege: rewriting ? null : liege, folderId: existing ? null : await folderId(), linked, taken,
    });
    if (existing) built = keptEdits(existing, built, e.cite ?? "");
    const doc = await claimActorImport(id, () => createDoc(Actor, withStructureItems(built)));
    if (!doc) {
      counts.refused++;
      continue;
    }
    counts[rewriting ? "rewritten" : "made"]++;
    if (!stands && plan.market) counts.waiting++;
    docs.set(id, doc);
  }
  await reconcileLinks({ rows, reads, docs, held, counts });
}

/**
 * Whether another imported domain holds the place already, as where two books print one town and each its own record of
 * the domain. A settlement counts in one domain (`hold`), so the first keeps it and the other's row stays without a place,
 * with its own printed figures.
 * @param {Actor|null} domain
 * @param {Actor|null} place
 */
async function heldElsewhere(domain, place) {
  if (!place) return false;
  return Boolean(holdConflict((await importedActorsOfType(DOMAIN_TYPE)).map(domainRecord), domain?.uuid ?? "", place.uuid));
}

/** What a held domain is owed and lacks: the ruler's person, and the market's place on its unplaced settlement row. */
async function topUp(doc, id, { place, ruler }) {
  const stored = doc.toObject().system ?? {};
  const patch = {};
  if (ruler && !stored.rulerUuid) patch["system.rulerUuid"] = ruler.uuid;
  if (place && !holdsIn(stored, place.uuid)) {
    const seeded = seededRowId(id, "holdings", "settlement");
    const holdings = (stored.holdings ?? []).map((h) => ({ ...h }));
    const row = holdings.find((h) => h.id === seeded && h.role === "settlement" && !h.uuid);
    if (row) {
      row.uuid = place.uuid;
      patch["system.holdings"] = holdings;
    }
  }
  if (Object.keys(patch).length) await doc.update(patch);
}

/**
 * The liege and vassal links of one book, in one pass once every domain
 * exists. A vassal with an actor is parented to its liege where it holds no
 * liege, and the liege's seeded row for it goes if it is still as the page
 * builds it; a vassal with no actor has its row put back. A row a Judge
 * changed is left beside the actor and reported (`linkVerdict`).
 */
async function reconcileLinks({ rows, reads, docs, held, counts }) {
  for (const { id, plan } of rows) {
    if (!plan.vassals.length) continue;
    const liege = await held(id);
    if (!liege) continue;
    const have = (liege.toObject().system?.vassalRows ?? []).map((r) => ({ ...r }));
    let list = have;
    for (const { key, id: vassalId } of plan.vassals) {
      const vassal = await held(vassalId);
      if (vassal && !vassal.system?.parentUuid) {
        await vassal.update({ "system.parentUuid": liege.uuid, "system.liegeName": liege.name });
        counts.parented++;
      }
      const seeded = seededRowId(id, "vassalRows", key);
      const built = reads.has(id) ? vassalRowOf(id, key, reads.get(id).read) : null;
      const verdict = linkVerdict({
        stored: list.find((r) => r.id === seeded), built, vassalPresent: Boolean(vassal), vassalLiege: vassal?.system?.parentUuid ?? "", liegeUuid: liege.uuid,
      });
      if (verdict === "restore") {
        list = [...list, built];
        counts.restored++;
      } else if (verdict === "retire") {
        list = list.filter((r) => r.id !== seeded);
        counts.retired++;
      } else if (verdict === "warn") {
        console.warn(`${MODULE_ID} | ${id}: the row for ${vassalId} was changed since the import and stays beside its domain`);
        counts.kept++;
      }
    }
    if (list !== have) await liege.update({ "system.vassalRows": list });
  }
}
