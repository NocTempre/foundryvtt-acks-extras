/**
 * A place two books print, kept as one actor — the Foundry-free half.
 *
 * The earlier book's row names the later book's (`meta.sameAs`) and lists the
 * paragraphs only it prints (`meta.unique`, 1-based in printed order). Whichever
 * book lands second meets the place the other made: the later book takes it
 * over (`takeoverPatch`), the earlier one binds onto it (`bindPatch`). Both
 * orders end in the same place: the later book's id, book and read name, its
 * text block followed by the earlier book's unique paragraphs, and the earlier
 * id among those the place answers for. A place three books print is a group of
 * pairs (`placePairs`): each member is the place its row stands on, so a book
 * between the others need not be held for the other two to be one place. The
 * rulings are docs/importer/DECISIONS.md, "Later books supersede, by the year
 * their printing carries" and "The earlier printing's unique paragraphs follow
 * the later one's".
 */
import { MODULE_ID } from "./constants.mjs";
import { isPlaceRole } from "../location/constants.mjs";
import { blockDigest, blockSums, bookTextBlock, insertBookTextAfter, keepParagraphs, sumKey, swapBookText } from "./prose.mjs";
import { heldErratumNotes } from "./market-profile-binding.mjs";
import { marketPlaceId, regionSiteClaim } from "./poi-binding.mjs";
import { laterBook } from "./books.mjs";
import { decides, heldEdit } from "./held-edits.mjs";
import { handWrittenProse } from "./refresh.mjs";

/** A stamped block's opening tag: notes that carry one hold some row's text. */
const BLOCK_MARK = /data-acks-entry=/i;

/** Every id a stamped document answers for: its own, then those merged into it. */
export const claimIds = (flag) => [flag?.id, ...(flag?.merged ?? [])].filter(Boolean);

/** Whether a stamped document answers for `id`, as its own or a merged one. */
export const answersFor = (flag, id) => Boolean(id) && claimIds(flag).includes(id);

/** The book id a cookbook id opens with, or "" when it has no stop. */
const bookOfId = (id) => id.slice(0, Math.max(0, id.indexOf(".")));

/**
 * The place pairs the cookbooks declare, reachable from the id of either side,
 * and the group each belongs to. A pair is declared on the earlier book's row,
 * so the later row's cookbook need not be loaded for its own side to be found.
 *
 * A side is the place a row stands on, the id its place is claimed under: a
 * site's own claim (`regionSiteClaim`), and for a market grid's column
 * (`meta.markets`, which prints no paragraphs) the place the market stands on
 * (`marketPlaceId`), so a market that stands on the book's own settlement or on
 * a site pairs as that place. A later side names the id its own book's step
 * claims it under.
 *
 * A place that is the later side of one pair and the earlier side of another
 * answers with the pair it declares. A group is the closure of every pair
 * (`group`: the claim ids of its members, earliest printing first, by
 * `laterBook`), so any member's pair names every member, and a member another
 * book's row names is found even where the book between them is not held.
 * @param {Iterable<[string, {entries?: object}]>} books each book's compiled cookbook, by book id
 * @returns {Map<string, {earlier: string, later: string, unique: number[], group: string[]}>}
 */
export function placePairs(books) {
  const edges = [];
  for (const [bookId, cb] of books) {
    const entries = cb?.entries ?? {};
    for (const [id, e] of Object.entries(entries)) {
      if (e?.meta?.sameAs) edges.push({ earlier: regionSiteClaim(bookId, e, id, entries).claimId, later: e.meta.sameAs, unique: e.meta.unique ?? [] });
      for (const [market, col] of Object.entries(e?.meta?.markets ?? {})) {
        if (col?.sameAs) edges.push({ earlier: marketPlaceId(bookId, market, entries), later: col.sameAs, unique: [] });
      }
    }
  }
  const near = new Map(); // claim id -> the claim ids a pair joins it to
  const link = (a, b) => (near.get(a) ?? near.set(a, new Set()).get(a)).add(b);
  for (const { earlier, later } of edges) {
    link(earlier, later);
    link(later, earlier);
  }
  const byRank = (a, b) => {
    const later = laterBook(bookOfId(a), bookOfId(b));
    return later === null ? 0 : later === bookOfId(a) ? 1 : -1;
  };
  const groups = new Map(); // claim id -> its group, shared by every member
  for (const start of near.keys()) {
    if (groups.has(start)) continue;
    const seen = new Set([start]);
    const queue = [start];
    for (const id of queue) for (const next of near.get(id)) if (!seen.has(next)) seen.add(next), queue.push(next);
    const group = Object.freeze([...seen].sort(byRank));
    for (const id of seen) groups.set(id, group);
  }
  const out = new Map();
  const declared = new Set(edges.map((e) => e.earlier));
  for (const { earlier, later, unique } of edges) {
    const pair = Object.freeze({ earlier, later, unique: Object.freeze([...unique]), group: groups.get(earlier) });
    out.set(earlier, pair);
    if (!declared.has(later)) out.set(later, pair);
  }
  return out;
}

/**
 * What the later book writes onto the place the earlier book made. Its id,
 * book and read name become the place's; the earlier id joins `merged`, so a
 * lookup by it still finds the place. The name is written only while it is
 * still the one the earlier build printed: a Judge's rename stands. The
 * earlier block in the notes gives way to the later block followed by the
 * earlier block's unique paragraphs, and every byte outside it stays. The
 * parent and region follow the later build only while they still hold what the
 * earlier build wrote; a role is written only where none is set. Ownership,
 * folder, image, roster and every play field stay.
 *
 * @param {object} source the held place's stored data (`toObject()`)
 * @param {{id: string, book: string, name: string, notes: string, parentUuid?: string, region?: string, role?: string}} later
 *   the later row's build
 * @param {{id: string, parentUuid?: string, region?: string, unique?: number[]}} earlier
 *   the earlier row, what its build wrote for parent and region, and its unique paragraphs
 * @returns {object} an update payload
 */
export function takeoverPatch(source, later, earlier) {
  const flag = source?.flags?.[MODULE_ID]?.cookbook ?? {};
  const sys = source?.system ?? {};
  const merged = [...new Set([...claimIds(flag), earlier.id])].filter((id) => id !== later.id);
  const patch = {
    [`flags.${MODULE_ID}.cookbook.id`]: later.id,
    [`flags.${MODULE_ID}.cookbook.book`]: later.book,
    [`flags.${MODULE_ID}.cookbook.merged`]: merged,
  };
  if (later.name) {
    patch[`flags.${MODULE_ID}.cookbook.printed`] = later.name;
    if (flag.printed !== undefined && source.name === flag.printed) patch.name = later.name;
  }
  const kept = keepParagraphs(bookTextBlock(sys.notes, earlier.id), earlier.unique ?? []);
  patch["system.notes"] = swapBookText(sys.notes, earlier.id, `${later.notes ?? ""}${kept}`);
  // The two blocks it wrote are stamped as written, so the earlier id's old sum
  // does not read the kept block as an edit.
  for (const [key, sum] of Object.entries(blockSums(`${later.notes ?? ""}${kept}`, "system.notes"))) patch[`flags.${MODULE_ID}.cookbook.sums.${key}`] = sum;
  const stillEarlier = (stored, built) => !stored || stored === (built ?? "");
  if (later.parentUuid && stillEarlier(sys.parentUuid, earlier.parentUuid) && later.parentUuid !== source?.uuid) {
    patch["system.parentUuid"] = later.parentUuid;
  }
  if (later.region && stillEarlier(sys.region, earlier.region)) patch["system.region"] = later.region;
  if (isPlaceRole(later.role) && !sys.role) patch["system.role"] = later.role;
  return patch;
}

/**
 * What the earlier book writes onto the place the later book made: its id
 * joins `merged`, and its unique paragraphs follow the later block. Nothing
 * else of the place is written over; a parent, role or roster is filled only
 * where the place holds none. A second run finds its block and adds nothing.
 *
 * @param {object} target the held place's stored data (`toObject()`)
 * @param {{id: string, notes: string, parentUuid?: string, role?: string, roster?: object[]}} earlier
 *   the earlier row, its block already kept to its unique paragraphs (`keepParagraphs`)
 * @returns {object} an update payload, empty when nothing is owed
 */
export function bindPatch(target, earlier) {
  const flag = target?.flags?.[MODULE_ID]?.cookbook ?? {};
  const sys = target?.system ?? {};
  const patch = {};
  if (!answersFor(flag, earlier.id)) patch[`flags.${MODULE_ID}.cookbook.merged`] = [...(flag.merged ?? []), earlier.id];
  if (earlier.notes && !bookTextBlock(sys.notes, earlier.id)) {
    patch["system.notes"] = insertBookTextAfter(sys.notes, flag.id, earlier.notes);
    for (const [key, sum] of Object.entries(blockSums(earlier.notes, "system.notes"))) patch[`flags.${MODULE_ID}.cookbook.sums.${key}`] = sum;
  }
  if (earlier.parentUuid && !sys.parentUuid && earlier.parentUuid !== target?.uuid) patch["system.parentUuid"] = earlier.parentUuid;
  if (isPlaceRole(earlier.role) && !sys.role) patch["system.role"] = earlier.role;
  if (earlier.roster?.length && !sys.roster?.length) patch["system.roster"] = earlier.roster;
  return patch;
}

/**
 * The claim id of the group member whose read name a place's `printed` holds,
 * "" where `printed` is a neutral label. A place with no `printedBy` stamp is
 * read as the writer it had before the stamp existed: nobody where `printed` is
 * unset or is one of the place's neutral `labels`, else the place's own id.
 * @param {object} flag the place's `flags[MODULE_ID].cookbook`
 * @param {string[]} [labels] the neutral labels the place may hold
 */
export const nameOwner = (flag, labels = []) =>
  flag?.printedBy ?? (flag?.printed === undefined || labels.includes(flag.printed) ? "" : flag?.id ?? "");

/**
 * What the member claimed under `id` writes of a place's name, the one rule
 * every writer that names a place goes by. A member that read no name writes
 * none. A read name is written where no member owns the place's name, or where
 * the owner is printed earlier (`group`, earliest first); at equal rank the
 * same member's other step replaces the name unless it `yields`. An owner
 * outside the group is never replaced. A write sets `printed` and `printedBy`,
 * and the name follows only while the place still holds `printed`, so a
 * Judge's rename stands. A place with no `printed` stamp is left alone by a
 * member that does not outrank the id it stands under.
 * @param {object} source the held place's stored data (`toObject()`)
 * @param {{id: string, name?: string|null, group?: string[], labels?: string[], yields?: boolean}} claim
 *   `id` the claim the member writes under, `name` its read name, `labels` the place's neutral labels
 * @returns {object} an update payload, empty when nothing is owed
 */
export function nameClaim(source, { id, name, group, labels = [], yields = false }) {
  const flag = source?.flags?.[MODULE_ID]?.cookbook ?? {};
  const ranks = group?.length ? group : [id];
  const rank = (claim) => ranks.indexOf(claim);
  if (!name || (flag.printed === undefined && !(rank(id) > rank(flag.id)))) return {};
  const owner = nameOwner(flag, labels);
  if (owner && (!ranks.includes(owner) || rank(id) < rank(owner) || (rank(id) === rank(owner) && (yields || flag.printed === name)))) return {};
  const patch = { [`flags.${MODULE_ID}.cookbook.printed`]: name, [`flags.${MODULE_ID}.cookbook.printedBy`]: id };
  if (source.name === flag.printed) patch.name = name;
  return patch;
}

/** The stamp ids of the book-text blocks a place's notes hold, in the order they stand. */
const blockIdsOf = (html) => [...String(html ?? "").matchAll(/<div\b[^>]*\bdata-acks-entry="([^"]*)"/gi)].map((m) => m[1]);

/**
 * What a member of a place's group writes onto the place another member made,
 * whichever of its members arrived first: the place is a function of which
 * members are held, not of the order they landed in.
 *
 * `takeoverPatch` and `bindPatch` write the identity (id and book, the role, a
 * roster); this answers the rest by the group's order (`placePairs`, earliest
 * printing first):
 * - the later member's id and book become the place's; the name is `nameClaim`'s:
 *   the latest member that read one owns it (`printedBy`), whatever the arrival
 *   order, and a Judge's rename stands. A member that read none changes only
 *   which neutral label stands, and only while no member has read a name: its
 *   `built.label` replaces the one the place holds, on a takeover;
 * - `merged` lists the other members, latest printing first;
 * - the blocks stand latest printing first; a block is kept to the paragraphs
 *   only it prints (`meta.unique` of the pair its row declares) while the twin
 *   that pair names is held, else whole, so a twin arriving later trims the
 *   block it finds;
 * - the parent and the region follow the latest printing that wrote one: a
 *   member writes its own over the place's only where the place holds none or
 *   holds what an earlier member wrote, so a Judge's move stands.
 *
 * @param {object} o
 * @param {Map<string, {group: string[]}>} o.pairs `placePairs`
 * @param {object} o.source the held place's stored data (`toObject()`), with its `uuid`
 * @param {{id: string, book: string, name?: string|null, label?: string, market?: string, notes?: string, parentUuid?: string, region?: string, role?: string, roster?: object[]}} o.built
 *   the arriving member's build: the id it is claimed under, its stamped block as `notes`, its read
 *   `name` (null where it read none), its neutral `label`, and `market` where it is a site bound
 *   onto a market, whose heading yields to the market step's name at equal rank
 * @param {(id: string) => string} [o.parentOf] the parent uuid the member claimed under `id` writes, "" for none
 * @param {(id: string) => string} [o.regionOf] the region label the member claimed under `id` writes
 * @param {string[]} [o.placeholders] the neutral labels a place may hold: its own row's where that row reads no name, a market's
 * @returns {object} an update payload, empty when nothing is owed
 */
export function groupJoin({ pairs, source, built, parentOf = () => "", regionOf = () => "", placeholders = [] }) {
  const flag = source?.flags?.[MODULE_ID]?.cookbook ?? {};
  const sys = source?.system ?? {};
  const group = pairs?.get(built.id)?.group ?? [];
  const rank = (id) => group.indexOf(id);
  const takesOver = rank(built.id) > rank(flag.id);
  const claims = [...new Set([...claimIds(flag), built.id])];
  const bare = { ...built, name: null, notes: "", parentUuid: "", region: "" };
  const patch = takesOver ? takeoverPatch(source, bare, { id: flag.id, unique: [] }) : bindPatch(source, bare);
  const sums = `flags.${MODULE_ID}.cookbook.sums.`;
  for (const key of Object.keys(patch)) if (key === "system.notes" || key.startsWith(sums)) delete patch[key];

  const printedKey = `flags.${MODULE_ID}.cookbook.printed`;
  const ownerKey = `flags.${MODULE_ID}.cookbook.printedBy`;
  Object.assign(patch, nameClaim(source, { id: built.id, name: built.name, group, labels: placeholders, yields: Boolean(built.market) }));
  if (takesOver && !(ownerKey in patch)) {
    // No read name arrives: the owner and its name carry forward, and where no
    // member has read one the arriving member's neutral label stands while unrenamed.
    const owner = nameOwner(flag, placeholders);
    if (!owner && built.label && flag.printed !== undefined && source.name === flag.printed) {
      Object.assign(patch, { name: built.label, [printedKey]: built.label, [ownerKey]: "" });
    } else {
      patch[ownerKey] = owner;
      if (flag.printed !== undefined) patch[printedKey] = flag.printed;
    }
  }

  const mergedKey = `flags.${MODULE_ID}.cookbook.merged`;
  const standing = takesOver ? built.id : flag.id;
  const merged = claims.filter((id) => id !== standing).sort((a, b) => rank(b) - rank(a));
  const held = flag.merged ?? [];
  if (merged.length === held.length && merged.every((id, i) => id === held[i])) delete patch[mergedKey];
  else patch[mergedKey] = merged;

  // A block is kept to its own paragraphs once the twin its row's pair names is held:
  // the arriving block is cut when it lands beside the twin, a block already in the
  // notes when the twin arrives. Ordinals count the printed paragraphs, so a block is cut once.
  const trimmed = (stamp, block, twin) => {
    const pair = pairs?.get(stamp);
    return pair?.earlier === stamp && twin(pair.later) ? keepParagraphs(block, pair.unique) : block;
  };
  // A block stands where its row's place does in the group: its own id, else its book's member.
  const place = (stamp) => (group.includes(stamp) ? rank(stamp) : group.findIndex((id) => bookOfId(id) === bookOfId(stamp)));
  const later = (a, b) => place(a) > place(b);
  let notes = String(sys.notes ?? "");
  const written = [];
  const stamp = blockIdsOf(built.notes)[0] ?? "";
  for (const id of blockIdsOf(notes)) {
    if (id === stamp) continue;
    const block = bookTextBlock(notes, id);
    const kept = trimmed(id, block, (later) => later === built.id);
    if (kept === block) continue;
    notes = notes.replace(block, () => kept);
    written.push(kept);
  }
  if (stamp && !bookTextBlock(notes, stamp)) {
    const block = trimmed(stamp, built.notes, (later) => claims.includes(later));
    const ids = blockIdsOf(notes);
    const nearest = (list, closer) => list.reduce((best, id) => (!best || closer(id, best) ? id : best), "");
    // The block goes after the nearest later printing's, else before the nearest earlier one's, else leads.
    const after = nearest(ids.filter((id) => later(id, stamp)), (a, b) => later(b, a));
    const before = nearest(ids.filter((id) => later(stamp, id)), (a, b) => later(a, b));
    if (after) notes = insertBookTextAfter(notes, after, block);
    else if (before) notes = notes.replace(bookTextBlock(notes, before), (held) => `${block}${held}`);
    else notes = `${block}${notes}`;
    written.push(block);
  }
  if (notes !== String(sys.notes ?? "")) {
    patch["system.notes"] = notes;
    for (const [key, sum] of Object.entries(blockSums(written.join(""), "system.notes"))) patch[`${sums}${key}`] = sum;
  }

  const supersedes = (stored, writes) => !stored || claims.some((id) => id !== built.id && rank(id) < rank(built.id) && writes(id) === stored);
  if (built.parentUuid && built.parentUuid !== source?.uuid && supersedes(sys.parentUuid, parentOf)) patch["system.parentUuid"] = built.parentUuid;
  if (built.region && supersedes(sys.region, regionOf)) patch["system.region"] = built.region;
  return patch;
}

/**
 * One row's text written over in place on a place it shares: a place two
 * books print, a market or settlement a site is bound onto, a quarter or
 * region its overview describes. Entry `row.id`'s stamped block is replaced by
 * the fresh `row.notes`, every other byte of the notes kept (the other book's
 * block, an erratum note, a Judge's text); a row with no block yet has it set
 * after `row.after`'s block, else the place's own, else leading. Where the
 * row is the place's own (`flags.cookbook.id`) or the member whose read name
 * the place holds (`printedBy`), its read name becomes `printed`, and the
 * place's name follows only while it is still the printed one. The id,
 * `merged`, parent, role, roster and every play field are never written.
 *
 * Each block written records its digest (`blockDigest`) in the stamp's
 * `sums`, the read stamp a later write compares the stored block with. A
 * block that no longer digests to its stamp, and a name that is no longer the
 * printed one, are a Judge's edits: each is reported in `edits` and written
 * only where `decision` takes it (`decides`; none keeps). A block that digests
 * as the page's reads as unedited whatever markup the editor gave it, and so
 * does a block with no digest recorded: it is written and stamped.
 * A missing block is an edit where a stamp is recorded (the Judge took it out), or where the notes hold
 * anything but erratum notes: the Judge's own text, or another row's block,
 * beside which the import writes nothing. Notes empty but for erratum notes
 * take it.
 *
 * @param {object} target the held place's stored data (`toObject()`), with its `uuid`
 * @param {{id: string, notes?: string, name?: string, after?: string, cite?: string}} row the row's
 *   fresh build, an earlier pair row's block already kept to its unique paragraphs (`keepParagraphs`)
 * @param {{decision?: Parameters<typeof decides>[0]}} [opts]
 * @returns {{update: object, edits: ReturnType<typeof heldEdit>[]}} `update` is empty when the
 *   place already holds the build or every difference is a kept edit
 */
export function rowBlockPatch(target, row, { decision = null } = {}) {
  const flag = target?.flags?.[MODULE_ID]?.cookbook ?? {};
  const stored = String(target?.system?.notes ?? "");
  const uuid = String(target?.uuid ?? "");
  const update = {};
  const edits = [];
  const held = (path, current, page) => {
    const edit = heldEdit({ uuid, name: target?.name ?? "", path, current, page, cite: row.cite ?? "" });
    if (decides(decision, edit.key) === "take") return false;
    edits.push(edit);
    return true;
  };
  if (row.notes) {
    const block = bookTextBlock(stored, row.id);
    const key = sumKey("system.notes", row.id);
    const sum = flag.sums?.[key];
    const page = blockDigest(row.notes);
    // Without a block, what the notes hold besides their erratum notes decides:
    // the Judge's text, or another row's block, which the import never writes beside.
    const beside = block ? "" : heldErratumNotes(stored, claimIds(flag)).rest;
    const here = block ? blockDigest(block) : "";
    // A block with no digest recorded reads as unedited.
    const unedited = !sum || here === sum || here === page;
    const edited = block ? !unedited : Boolean(sum) || handWrittenProse(beside) || BLOCK_MARK.test(beside);
    if (!(edited && held(`system.notes#${row.id}`, block ?? "", row.notes))) {
      const notes = block ? swapBookText(stored, row.id, row.notes) : insertBookTextAfter(stored, row.after ?? flag.id, row.notes);
      if (notes !== stored) update["system.notes"] = notes;
      if (sum !== page) update[`flags.${MODULE_ID}.cookbook.sums.${key}`] = page;
    }
  }
  if (row.name && (row.id === flag.id || row.id === flag.printedBy) && flag.printed !== row.name) {
    // A held rename leaves `printed` as it was, so the next run still meets
    // the read name as new and can write it once a decision takes it.
    const renamed = flag.printed !== undefined && target?.name !== flag.printed;
    if (!renamed || !held("name", target?.name ?? "", row.name)) {
      update[`flags.${MODULE_ID}.cookbook.printed`] = row.name;
      if (flag.printedBy !== undefined && flag.printedBy !== row.id) update[`flags.${MODULE_ID}.cookbook.printedBy`] = row.id;
      if (flag.printed !== undefined) update.name = row.name;
    }
  }
  return { update, edits };
}
