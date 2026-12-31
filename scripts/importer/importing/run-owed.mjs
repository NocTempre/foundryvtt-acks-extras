// @ts-check
/**
 * What an import owed and can now fill: a book connected while it stood
 * still gives its pictures, its entries and its tables, and a creature that
 * arrived gives the places that waited for it their rows. Only what is missing
 * is written; what a Judge changed stands.
 */
import { MODULE_ID } from "../constants.mjs";
import { REGISTRY } from "../books.mjs";
import { dropOwed, liveRun, notingOwed } from "../import-run.mjs";
import { otherFormOf } from "../creature-forms.mjs";
import { leaderTemplateId, overviewIsLore } from "../leader-roles.mjs";
import { writeAsImport } from "../refresh.mjs";
import { TEMPLATE_TYPE } from "../../lib/constants.mjs";
import { variantByStamp } from "../../lib/template-variants.mjs";
import { entryPicture, hasDefaultArtwork } from "./monster.mjs";
import { rosterLinkRows } from "./roster-links.mjs";
import { bookOf, cookbookEntry, ctx } from "./state.mjs";
import { creatureHeld, importedActor, importedActorsOfType } from "./target.mjs";

/** @typedef {import("../../lib/saved-import.mjs").OwedRow} OwedRow */
/** @typedef {{id: string, pdf: boolean}} BookHere */
/** @typedef {{flags?: Record<string, {cookbook?: {id?: string}}>, key: string, art?: string}} Option */
/** @typedef {{img: string, prototypeToken?: {texture?: {src?: string}}, system: {axes?: {options?: Option[]}[], roster?: {uuid: string}[]}, getFlag: (scope: string, key: string) => {id?: string}|undefined, update: (change: object) => Promise<unknown>, toObject: () => object}} Held */
/** @typedef {{cb: {entries: Record<string, object>}, entry: {name: string, family?: {name: string, members: {id: string, variant?: string}[]}}}} Found */

/**
 * The books this seat reads now, each with whether its PDF is within reach.
 * @returns {Promise<BookHere[]>}
 */
export async function booksHere() {
  const { sessionDocs, pdfBooks } = /** @type {{sessionDocs?: Map<string, unknown>, pdfBooks?: () => Promise<Set<string>>}} */ (/** @type {unknown} */ (ctx));
  const pdfs = await pdfBooks?.();
  return [...(sessionDocs?.keys() ?? [])].map((id) => ({ id, pdf: pdfs?.has(id) ?? true }));
}

/**
 * The books an import started with that this seat cannot give it: closed here, or with no PDF that opens where it had one.
 * A book switched off since is not waited for.
 * @param {{books: BookHere[]}} saved
 * @returns {Promise<string[]>} their ids
 */
export async function booksMissing({ books }) {
  const { pdfAnswers } = /** @type {{pdfAnswers?: (id: string) => Promise<boolean>}} */ (/** @type {unknown} */ (ctx));
  const here = new Map((await booksHere()).map(({ id, pdf }) => [id, pdf]));
  const known = /** @type {Record<string, {off?: boolean}|undefined>} */ (REGISTRY);
  const wanted = books.filter(({ id }) => !known[id]?.off);
  const gives = await Promise.all(wanted.map(async ({ id, pdf }) => here.has(id) && (!pdf || ((await pdfAnswers?.(id)) ?? here.get(id)))));
  return wanted.filter((_book, i) => !gives[i]).map(({ id }) => id);
}

/** @type {(id: string) => Promise<Held|null>} */
const actorOf = async (id) => /** @type {Held|null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));

/**
 * Puts a picture on a creature or a template that still holds Foundry's own.
 * @type {(held: Held|null, img: string) => Promise<boolean>}
 */
async function drawOn(held, img) {
  if (!held || !hasDefaultArtwork(held)) return Boolean(held);
  const token = held.prototypeToken?.texture?.src;
  await held.update({ img, ...(!token || token === held.img ? { "prototypeToken.texture.src": img } : {}) });
  return true;
}

/**
 * Puts the picture of entry `id` on every variant of a held template that lacks it, and on the template whose overview the entry is.
 * @param {string} id
 * @param {string} field
 * @param {string} img
 * @returns {Promise<boolean>} whether a template answers for the entry
 */
async function drawOnTemplates(id, field, img) {
  let met = false;
  for (const template of /** @type {Held[]} */ (/** @type {unknown} */ (await importedActorsOfType(TEMPLATE_TYPE)))) {
    const own = template.getFlag(MODULE_ID, "cookbook")?.id ?? "";
    const { cb, entry } = /** @type {Partial<Found>} */ (/** @type {unknown} */ (cookbookEntry(own)) ?? {});
    const member = entry?.family?.members.find((one) => one.id === id);
    if (member && entry?.family && overviewIsLore(member, entry.family.members, entry.family.name, (/** @type {string} */ one) => cb?.entries[one])) {
      met = true;
      if (field === "art") await drawOn(template, img);
      else if (!template.getFlag(MODULE_ID, field)) await template.update({ [`flags.${MODULE_ID}.${field}`]: img });
      continue;
    }
    const axes = structuredClone(template.system.axes ?? []);
    // ratchet-ok: the module's own name of a picture field, no words of a book
    const optionKey = own === id ? field.replace(/^art\.?/u, "") : "";
    const bare = axes.flatMap(({ options = [] }) => options).filter((option) => option.flags?.[MODULE_ID]?.cookbook?.id === id || (optionKey && option.key === optionKey));
    if (!bare.length) continue;
    met = true;
    const blank = bare.filter((option) => !option.art);
    if (!blank.length) continue;
    for (const option of blank) option.art = img;
    await writeAsImport(/** @type {Parameters<typeof writeAsImport>[0]} */ (/** @type {unknown} */ (template)), () => template.update({ "system.axes": axes }));
  }
  return met;
}

/**
 * Fills one owed picture where it goes.
 * @param {OwedRow} row
 * @returns {Promise<boolean>} whether something held stands for it; its own step makes the rest
 */
async function fillPicture({ id, field = "art" }) {
  const found = /** @type {Found|null} */ (cookbookEntry(id));
  if (!found) return false;
  // ratchet-ok: the module's own name of a picture field, no words of a book
  const file = field === "art" ? id : `${id}${field === "plate" ? "." : "-"}${field.replace(/^art\./u, "")}`;
  /** @type {unknown} */
  const read = await entryPicture(id, found.entry, { fields: {} }, bookOf(found), { field, file });
  const img = /** @type {string|null} */ (read);
  if (!img) return true;
  let met = await drawOnTemplates(id, field, img);
  if (field !== "art") return met;
  const other = /** @type {string|null} */ (otherFormOf(found));
  for (const claim of [id, other, leaderTemplateId(id)]) if (claim) met = (await drawOn(await actorOf(claim), img)) || met;
  return met;
}

/**
 * Adds the creature a place waited for to its roster.
 * @param {OwedRow} row
 * @returns {Promise<boolean>} whether the creature has come
 */
async function fillRoster({ id, creature = "" }) {
  if (!((await creatureHeld(creature)) ?? (await variantByStamp(creature)))) return false;
  const place = await actorOf(id);
  if (!place) return true;
  const roster = (/** @type {{system: {roster?: {uuid: string}[]}}} */ (place.toObject())).system.roster ?? [];
  const rows = await rosterLinkRows({ meta: { roster: [creature] } }, roster, {});
  if (rows.length) await place.update({ "system.roster": [...roster, ...rows] });
  return true;
}

/**
 * Fills what the import under way owed and this seat can now give. A book connected since it started has its steps run
 * again, each of which makes only what is missing.
 * @param {(key: string) => Promise<void>} rerun runs one step of the chain again
 * @returns {Promise<boolean>} whether a book had come
 */
export async function fillOwed(rerun) {
  const saved = liveRun();
  if (!saved) return false;
  const had = new Map(saved.books.map(({ id, pdf }) => [id, pdf]));
  const here = await booksHere();
  const fresh = here.filter(({ id }) => !had.has(id));
  const gained = new Set(here.filter(({ id, pdf }) => !had.has(id) || (pdf && !had.get(id))).map(({ id }) => id));
  const rows = saved.owed.filter(({ what, book }) => what !== "roster" && gained.has(book));
  const noted = notingOwed();
  /** @type {Set<string>} */
  const again = new Set();
  for (const row of rows.filter(({ what }) => what === "picture")) if (!row.id || !(await fillPicture(row))) again.add(row.step);
  // A later step may stand on an entry an earlier one could not make, so every step from that one on runs again.
  const starts = rows.filter(({ what }) => what === "entry" || what === "tables").map(({ step }) => saved.steps.indexOf(step));
  const from = fresh.length ? 0 : Math.min(...starts);
  const keys = saved.steps.filter((key, i) => saved.done.includes(key) && (i >= from || again.has(key)));
  for (const key of keys) await rerun(key);
  dropOwed(rows.filter((row) => !noted(row)));
  saved.books = [...saved.books.map(({ id, pdf }) => ({ id, pdf: pdf || gained.has(id) })), ...fresh];
  for (const row of saved.owed.filter(({ what }) => what === "roster")) if (await fillRoster(row)) dropOwed([row]);
  return gained.size > 0;
}
