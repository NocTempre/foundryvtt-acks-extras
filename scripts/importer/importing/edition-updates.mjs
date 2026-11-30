/* global foundry */
/**
 * Importing runtime, stage 2 of the official ACKS I updates: from staging
 * records (`books/<id>/class-updates.mjs`, put by `edition-updates-run.mjs`),
 * add one level-1 award to each stored class document of the ACKS I edition
 * whose printed name a record names. It reads records and the world's own
 * documents and opens no book.
 *
 * A record entry names its classes by `printKey` and carries either its options
 * as printed or an open offer. One option is a fixed award, several are a
 * choice among them, and an open offer is the choice of any class proficiency.
 * An option the world's abilities do not name, or that prints a selection, is
 * kept as a name-only award (a sheet lists it and a grant skips it), and a
 * choice with such an option is the same name-only award, so a pick is never
 * offered short. The award carries the record's page cite as its note, and a
 * class that already holds a level-1 award with that note is stepped over, so a
 * second run adds none. A class repair rewrites a class's awards whole, so this
 * runs after it; an award a Judge removed is added again by the next run. Documents of the community edition are never touched.
 */
import { MODULE_ID } from "../constants.mjs";
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { printKey } from "../printed-name.mjs";
import { slug } from "../../lib/vocab.mjs";
import { abilitySurfaceIndex, editionName } from "./classes.mjs";
import { importedDocs } from "./target.mjs";

/** The edition flag of the class documents the updates reach. */
export const UPDATED_EDITION = "acks1";

/**
 * The award one record entry makes. `printed` is the options as printed, `open`
 * the offer an open pick makes, `resolve` maps an option's name to an ability
 * ref (blank where none).
 */
function awardOf({ id, note, printed, open }, resolve) {
  const base = { atLevel: 1, ref: "", name: "", note };
  if (open) {
    return { ...base, kind: "choice", choice: { from: open.from, filter: open.filter, count: 1, refs: [], label: open.label, note: "", key: id } };
  }
  const refs = printed.map((name) => (name.includes("(") ? "" : resolve(name)));
  if (refs.length === 1 && refs[0]) return { ...base, kind: "fixed", ref: refs[0] };
  if (refs.length > 1 && refs.every(Boolean)) {
    return { ...base, kind: "choice", choice: { from: "custom", filter: "any", count: 1, refs: [...new Set(refs)], label: "", note: "", key: id } };
  }
  return { ...base, kind: "fixed", name: printed.join(" / ") };
}

/** The record entries of a list of staging records, each `{id, note, keys, printed, open}`; an entry that names no class or no option is left out. */
function entriesOf(records) {
  const byId = new Map();
  for (const r of Array.isArray(records) ? records : []) {
    const id = `${r?.source}.${r?.entry}`;
    if (!byId.has(id)) byId.set(id, { id, note: String(r?.in ?? ""), keys: [], printed: [], open: null });
    const e = byId.get(id);
    if (r.field === "class" && Array.isArray(r.value)) e.keys = r.value;
    else if (r.field === "option" && Array.isArray(r.value)) e.printed = r.value;
    else if (r.field === "open" && r.value && typeof r.value === "object") e.open = r.value;
  }
  return [...byId.values()].filter((e) => e.keys.length && (e.printed.length || e.open));
}

/**
 * The awards each class document is to hold, from the staging records and the
 * classes the world has, as plain data: no document is read or written here.
 *
 * @param {object} o
 * @param {object[]} o.records the staging records
 * @param {{id: string, key: string, awards: object[]}[]} o.classes the stored ACKS I classes: `key` the `printKey` of the printed name, `awards` the document's awards as held
 * @param {(name: string) => string} o.resolve an ability name to its ref, blank where the world names none
 * @returns {{patches: {id: string, awards: object[]}[], present: number}} the classes to rewrite with their whole awards, and how many a record reached that already held its award
 */
export function planEditionUpdates({ records, classes, resolve }) {
  const awards = new Map(classes.map((c) => [c.id, c.awards.map((a) => ({ ...a }))]));
  const changed = new Set();
  let present = 0;
  for (const entry of entriesOf(records)) {
    const award = awardOf(entry, resolve);
    for (const c of classes.filter((x) => entry.keys.includes(x.key))) {
      const held = awards.get(c.id);
      if (held.some((a) => a.atLevel === 1 && a.note === entry.note)) {
        present++;
        continue;
      }
      // Appended: an award is known by its place in the list, and a held character has answered by it.
      held.push(award.choice ? { ...award, choice: { ...award.choice } } : { ...award });
      changed.add(c.id);
    }
  }
  return { patches: [...changed].map((id) => ({ id, awards: awards.get(id) })), present };
}

/** A class document's printed name: its name less the edition's tail. */
function printedName(item) {
  const tail = editionName("", UPDATED_EDITION).trimEnd();
  return tail && item.name.endsWith(tail) ? item.name.slice(0, -tail.length).trimEnd() : item.name;
}

/**
 * GM: add the staged updates' awards to the stored ACKS I classes. Abilities
 * are matched by the world's own surface index; a class is matched by the
 * `printKey` of its printed name.
 *
 * @param {object[]} records the staging records
 * @returns {Promise<{updated: number, present: number, matched: number}>} the documents written, the awards already held, and the stored ACKS I classes there were to match
 */
export async function applyEditionUpdates(records) {
  const index = abilitySurfaceIndex();
  const resolve = (name) => (index.byKey.get(slug(name)) ?? index.byPrintKey.get(printKey(name)))?.ref ?? "";
  const items = (await importedDocs("Item")).filter((i) => i.type === CLASS_TYPE && i.flags?.[MODULE_ID]?.cookbook?.edition === UPDATED_EDITION);
  const classes = items.map((i) => ({ id: i.uuid, key: printKey(printedName(i)), awards: foundry.utils.deepClone(i.toObject().system.awards ?? []) }));
  const { patches, present } = planEditionUpdates({ records, classes, resolve });
  for (const patch of patches) await items.find((i) => i.uuid === patch.id).update({ "system.awards": patch.awards });
  return { updated: patches.length, present, matched: classes.length };
}
