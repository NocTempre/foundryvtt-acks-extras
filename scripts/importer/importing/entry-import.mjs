/**
 * Importing runtime: the shared loop that imports and repairs one kind of cookbook
 * entry as items, from the staging records the entry press puts
 * (`entry-press.mjs` `pressEntry`) and the kind's transform (`transforms/*-records.mjs`).
 * It opens no book and matches no word: the press reads, the spec's `node` folds
 * the records, the spec's `build` binds the item.
 *
 * A spec is `{label, noun, type, entries, serves, node, build, policy, partial?, folder?, left?}`:
 * `label` names the kind in the closing notice, `noun` in the missing-type
 * notice, `type` is the item sub-type `importEntries` requires to be registered
 * (a spec for `importEntry` alone leaves it null), `entries()` yields `[id, entry]`, `serves(id)` is the transform's
 * list of the books it stands for, `folder(id)` the folder its items file in where that is not the claim's shelf, `node(press, id)` is its fold, `build(entry,
 * node, id)` makes the item data, `policy` is the kind's `REPAIR` entry, and `left()` the closing notice's clause for what the run left unread. An
 * entry the transform does not list is warned about once on the console, is not
 * imported, and is counted among the entries the run lost (`noteLost`).
 */
import { MODULE_ID } from "../constants.mjs";
import { repairWrite, countRepair } from "../refresh.mjs";
import { pressEntry } from "../entry-press.mjs";
import { noteLost } from "../blank-reads.mjs";
import { nodeOfPress } from "../transforms/records.mjs";
import { counted } from "../progress.mjs";
import { passedOver } from "./read.mjs";
import { createDoc, claimImport, importedItem, ensureItemFolder, noteUnwritten } from "./target.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { importNotice, notice, said } from "../notice.mjs";

/** The entries already warned about as unlisted in their kind's transform, so a run says each once. */
const warnedUnlisted = new Set();

/** The press of `id`, with a read that throws logged and counted as a page that no longer matches, so one entry does not end the run. */
const pressed = (id, spec, opts = {}) =>
  pressEntry(id, { partial: spec.partial === true, opts }).catch((error) => {
    console.error(`${MODULE_ID} | ${id}: the read failed`, error);
    return { records: [], reason: "no-match", misses: 0 };
  });

/** The id of the folder an entry's item files in: the spec's own, else its claim's shelf. */
const folderFor = async (/** @type {unknown} */ spec, /** @type {unknown} */ id) => {
  const { folder } = /** @type {{folder?: (id: unknown) => Promise<unknown>}} */ (spec);
  /** @type {unknown} */
  const made = await (folder ? folder(id) : ensureItemFolder(id));
  return /** @type {{id: string}|null} */ (made)?.id ?? null;
};

/**
 * Whether the spec's transform lists `id`; an entry it does not list is warned
 * about once and noted lost (`noteLost`), and a loop that holds its own entries skips it as `importEntries` does.
 */
export function listed(spec, id) {
  if (spec.serves(id)) return true;
  noteLost(id);
  const key = `${spec.label}:${id}`;
  if (!warnedUnlisted.has(key)) {
    warnedUnlisted.add(key);
    console.warn(`${MODULE_ID} | ${id}: a ${spec.noun ?? spec.label} entry whose book its transform does not list, not imported`);
  }
  return false;
}

/**
 * The `[id, entry]` rows a run takes: those `only` names (every one when null) that the spec's transform lists.
 * @template {[string, unknown]} T
 * @param {unknown} spec
 * @param {Iterable<T>} rows
 * @param {Set<string> | null} only
 * @returns {T[]}
 */
export const wanted = (spec, rows, only) => [...rows].filter(([id]) => (!only || only.has(id)) && listed(spec, id));

/**
 * The node of one entry for a loop that keeps its own body: press `id`, fold it
 * with the spec's `node`, and say why it came back empty. `reason` is `press.reason`
 * (null, `book-closed`, `needs-pdf` or `no-match`; a read that threw is `no-match`).
 * @param {string} id the entry's cookbook id
 * @param {object} spec the kind's spec (`node`, `partial?`)
 * @param {{opts?: object}} [options] `opts` is `executeEntry`'s options (`skipOps`), which read the entry apart from the hold
 * @returns {Promise<{node: object|null, reason: string|null, refusal: string|null}>} `refusal` is the book's own message where `reason` is `book-closed` and its handle gave one
 */
export async function pressedNode(id, spec, { opts = {} } = {}) {
  const press = await pressed(id, spec, opts);
  if (press.reason) noteUnwritten(id, press.reason);
  return { node: spec.node(press, id), reason: press.reason, refusal: press.refusal ?? null };
}

/**
 * Write a fresh press of `id` over one imported document: press the entry, fold
 * it with `node` (the kind's transform), bind it with `build(node)`, and write the
 * build under `policy` (`repairWrite`). Resolves to the written plan, or to why
 * nothing was written: `book-closed` when the entry's book is not open here or its
 * file cannot be opened, `needs-pdf` when its text is read from a picture and no
 * PDF is here, `no-match` when its page no longer matches or the read threw,
 * `error` when the binding threw.
 * @param {object} doc the imported document
 * @param {string} id the entry's cookbook id
 * @param {function(object): *} build the item data from the node, sync or async
 * @param {object} policy the kind's `REPAIR` entry
 * @param {object|null} [tally] the run's repair tally
 * @param {function(object, string): object|null} [node] the transform's fold of a press into a node
 */
export async function repairFromPress(doc, id, build, policy, tally = null, node = nodeOfPress) {
  const press = await pressEntry(id).catch(() => null);
  if (!press) return "no-match";
  const read = node(press, id);
  if (!read) return press.reason === "book-closed" ? "book-closed" : press.reason === "needs-pdf" ? "needs-pdf" : "no-match";
  let built;
  try {
    built = await build(read);
  } catch (error) {
    console.error(`${MODULE_ID} | repair ${id}: the binding failed`, error);
    return "error";
  }
  return repairWrite(doc, built, policy, tally);
}

/**
 * The item for one entry of the spec's kind: the one already imported, the one
 * another caller is building, or a fresh one pressed off the seat's own book and
 * filed on the library shelf. An entry the spec's transform does not list builds
 * nothing. A book that is not open on this seat, or a page that no longer matches,
 * builds nothing and is counted into `passed` where a tally is given.
 * @param {string} id the cookbook id
 * @param {object} entry the entry
 * @param {object} spec the kind's spec
 * @param {{passed?: {count: (reason: string) => null}|null}} [options] `passed` is the run's tally of what it passed over
 * @returns {Promise<object|null>}
 */
export async function importEntry(id, entry, spec, { passed = null } = {}) {
  if (!listed(spec, id)) return null;
  return claimImport(id, async () => {
    const press = await pressed(id, spec);
    const node = spec.node(press, id);
    if (!node) return passed?.count(press.reason) ?? null;
    const folder = await folderFor(spec, id);
    return createDoc(Item, { ...(await spec.build(entry, node, id)), folder });
  });
}

/**
 * Import every entry of the spec's kind, one document each. GM only, and only
 * where the spec's item sub-type is registered. An entry this world already holds
 * is passed over, or with `repair`, a tally, written over in place under the
 * spec's policy. One notice says what the run made.
 * @param {object} spec the kind's spec
 * @param {{only?: Set<string>|null, repair?: object|null}} [options] `only` scopes the run to those ids
 * @returns {Promise<object[]>} the documents the run created
 */
export async function importEntries(spec, { only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmItems"));
  if (!CONFIG.Item.dataModels?.[spec.type]) {
    notifyFault("warn", notice("typeMissing", { kind: said(`kind.${spec.label}`) }));
    return [];
  }
  const { left } = /** @type {{left?: () => string}} */ (spec);
  const made = [];
  let skipped = 0;
  const passed = passedOver();
  for await (const [id, entry] of counted(spec.label, wanted(spec, spec.entries(), only))) {
    const have = await importedItem(id);
    if (have) {
      skipped++;
      if (repair) countRepair(repair, await repairFromPress(have, id, (node) => spec.build(entry, node, id), spec.policy, repair, spec.node));
      continue;
    }
    const doc = await importEntry(id, entry, spec, { passed });
    if (doc) made.push(doc);
  }
  ui.notifications?.info(
    importNotice(spec.label, made.length, skipped, [repair ? said("repaired") : "", ...passed.lines, left?.() ?? ""]),
  );
  return made;
}
