// @ts-check
/**
 * The members of a creature family a book's places name. A book import makes a family's template and not its members, so
 * a place that names one has nobody to hold; the template the library holds makes each named member once, filed and
 * stamped as an import of the member's own entry is. It opens no book.
 */
import { noteLost } from "../blank-reads.mjs";
import { CREATURE_REPLACEMENTS, replacementOf } from "../poi-binding.mjs";
import { stampPlay } from "../refresh.mjs";
import { MODULE_ID, TEMPLATE_TYPE } from "../../lib/constants.mjs";
import { creatureKeys, nameKeys } from "../../lib/vocab.mjs";
import { makeVariant, variantKeyOf } from "../../lib/template-variants.mjs";
import { cookbookEntry, data, stampForEntry } from "./state.mjs";
import { actorFolderFor, claimActorImport, createDoc, creatureHeld, familyMemberIds, importedActor, importedActorsOfType, primaryTypeOf } from "./target.mjs";

/** @typedef {{occupantRefs?: Record<string, string|null>, occupantsInText?: {ref?: string}[], brings?: Record<string, import("../transforms/encounter-people.mjs").RowPeople>, meta?: {roster?: string[]}}} PlaceRow */
/** @typedef {{ref: string, books?: string[]}} Replacement */
/** @typedef {{flags: Record<string, {generated?: unknown, cookbook?: {id: string, cite: string}, extras?: {types?: string[]}}>}} MemberData what a template makes */

/**
 * The creatures a book's places name by id: by a stat line, in the prose, in a roster, or through a label registered to one; and those the rows of its encounter tables bring.
 * @param {string} bookId
 * @param {Record<string, PlaceRow>} entries the book's own
 * @param {Record<string, Replacement>} replacements the register's `creatureReplacement`
 * @returns {Set<string>}
 */
export function creaturesNamed(bookId, entries, replacements) {
  const stated = Object.values(entries).flatMap(({ occupantRefs = {}, occupantsInText = [], meta }) => [...Object.values(occupantRefs), ...occupantsInText.map(({ ref }) => ref), ...(meta?.roster ?? [])]);
  const brought = Object.values(entries).flatMap(({ brings = {} }) => Object.values(brings)).flatMap(({ who = [], outcomes = [] }) => [who, ...outcomes.map((one) => one.who)].flat().map(({ ref }) => ref));
  const registered = Object.values(replacements).filter(({ books }) => books?.includes(bookId)).map(({ ref }) => ref);
  return new Set([...stated, ...brought, ...registered].flatMap((id) => (id ? [id] : [])));
}

/**
 * Write what a template makes as the library's own creature `id`: on its entry's shelf, with no mark of a generated copy.
 * @param {string} id
 * @param {Actor.CreateData} made
 * @returns {Promise<Actor.Stored | null>}
 */
async function writeMember(id, made) {
  const { flags, ...rest } = /** @type {MemberData} */ (made);
  const marks = flags[/** @type {string} */ (MODULE_ID)] ?? {};
  const { generated: _generated, ...own } = marks;
  const found = /** @type {{cb: unknown, entry: unknown, id: string} | null} */ (cookbookEntry(id));
  /** @type {unknown} */
  const type = primaryTypeOf({ fields: { stats: { type: { keys: own.extras?.types ?? [] } } } });
  const folder = /** @type {{id: string} | null} */ (await actorFolderFor(id, found, { type }));
  const stamp = /** @type {object} */ (stampForEntry(found ?? {}, { ...marks.cookbook, ...(type ? { type } : {}) }));
  /** @type {unknown} */
  const written = await createDoc(Actor, { ...rest, folder: folder?.id ?? null, flags: { ...flags, [MODULE_ID]: { ...own, cookbook: stamp } } }, { unfinished: true });
  await stampPlay(/** @type {Parameters<typeof stampPlay>[0]} */ (written));
  return /** @type {Actor.Stored | null} */ (written);
}

/**
 * The library's creature `id`, made from the family's template where the library lacks it; null where no template it holds has it.
 * @param {string} id
 * @returns {Promise<object | null>}
 */
async function memberOf(id) {
  const held = /** @type {object | null} */ (await importedActor(id, { copies: false }));
  if (held) return held;
  const templates = /** @type {import("../../lib/library.mjs").LibraryDoc[]} */ (await importedActorsOfType(TEMPLATE_TYPE));
  const template = templates.find((one) => variantKeyOf(one, id));
  if (!template) return null;
  const row = { uuid: template.uuid, variant: variantKeyOf(template, id) };
  const claim = /** @type {(id: string, build: () => Promise<unknown>) => Promise<object | null>} */ (claimActorImport);
  const made = await claim(id, () => makeVariant(row, (creature) => writeMember(id, creature))).catch((/** @type {unknown} */ error) => {
    noteLost(id);
    console.error(`${MODULE_ID} | ${id}: its family's template made no creature`, error);
  });
  return made ?? null;
}

/**
 * The library's creature a row names by id: its own, the later printing imported in its stead, else the one its family's template makes.
 * @param {string} id
 * @returns {Promise<object | null>}
 */
export const creatureOf = async (id) => (await creatureHeld(id)) ?? memberOf(id);

/**
 * Make each family member a book's places name that the library lacks, from the family's template. One whose template the
 * library does not hold is left out.
 * @param {string} bookId
 * @returns {Promise<void>}
 */
export async function makeNamedMembers(bookId) {
  const { books, registers } = /** @type {{books: Map<string, {entries?: Record<string, PlaceRow>}>, registers?: {tables?: Record<string, Record<string, Replacement>>} | null}} */ (/** @type {unknown} */ (data));
  const members = /** @type {Set<string>} */ (familyMemberIds());
  const wanted = [...creaturesNamed(bookId, books.get(bookId)?.entries ?? {}, registers?.tables?.[CREATURE_REPLACEMENTS] ?? {})].filter((id) => members.has(id));
  await Promise.all(wanted.map((id) => memberOf(id)));
}

/**
 * Make again, from its family's template, each of these creatures that is a family member the library lacks. Only the
 * places that name a member make it, and a place that stands is not imported again.
 * @param {string[]} ids
 * @returns {Promise<void>}
 */
export async function remakeMembers(ids) {
  const members = /** @type {Set<string>} */ (familyMemberIds());
  for (const id of ids) if (members.has(id)) await memberOf(id);
}

/** The register's `creatureReplacement` table. */
const replacements = () => /** @type {{registers?: {tables?: Record<string, Record<string, Replacement & {books: string[]}>>} | null}} */ (/** @type {unknown} */ (data)).registers?.tables?.[CREATURE_REPLACEMENTS];

/**
 * The library's creature a stat line's label names: the one the register's table answers, else a family member of the
 * book's own by its name (`creatureKeys`); null for a label of none, for a line whose row states its creature (`ref`)
 * and for a label registered to another. One the library lacks is made from its family's template.
 * @param {string} bookId
 * @param {{name: {text: string, ref?: string|null}, stats?: unknown, ref?: string|null}} line
 * @returns {Promise<object | null>}
 */
export async function memberLabelled(bookId, { name, stats, ref }) {
  if (!stats || ref !== undefined || replacementOf(name.text, replacements(), bookId)) return null;
  const answered = name.ref ? await creatureOf(name.ref) : null;
  if (answered) return answered;
  const keys = creatureKeys(name.text);
  const entryAt = (/** @type {string} */ id) => /** @type {{entry?: {name: string, meta?: {revisedBy?: string}}}|null} */ (cookbookEntry(id))?.entry;
  const id = [.../** @type {Set<string>} */ (familyMemberIds())].find((one) => one.startsWith(`${bookId}.`) && [...nameKeys(entryAt(one)?.name)].some((key) => keys.has(key)));
  if (!id) return null;
  const later = entryAt(id)?.meta?.revisedBy;
  return (await creatureHeld(id)) ?? (later ? await memberOf(later) : null) ?? (await memberOf(id));
}
