// @ts-check
/**
 * One stored form for what an import writes and what a sheet saves. A sheet runs its flag through the feature's schema,
 * which writes every field with its default; an import states only what it read. `storedForm` fills the rest in, so
 * opening an imported document and saving it changes nothing. Its formatted text goes through the text editor's own
 * reader and writer for the same reason (`editorText`).
 */
import { MODULE_ID } from "./constants.mjs";
import { getPath } from "./dotted-path.mjs";

/** @typedef {Record<string, unknown>} Plain */

/** @typedef {{flag: string, whole: (raw: unknown) => unknown}} Form */

/**
 * The flag each document type keeps its fields in, and the schema its sheet saves them through. Each feature states
 * its own as it loads (`stateForm`), so this file needs no schema.
 * @type {Map<string, Form>}
 */
const FORMS = new Map();

/** @type {(type: string, flag: string, whole: Form["whole"]) => void} */
export const stateForm = (type, flag, whole) => {
  FORMS.set(type, { flag, whole });
};

/**
 * @param {unknown} value
 * @returns {value is Plain}
 */
const isPlain = (value) => Object.prototype.toString.call(value) === "[object Object]";

/**
 * `have` with every field of `whole` it lacks. A field the schema does not know stays, and a list whose length the
 * schema changed is left as read.
 * @param {unknown} have
 * @param {unknown} whole
 * @returns {unknown}
 */
function filled(have, whole) {
  if (have === undefined) return whole;
  if (Array.isArray(have)) {
    /** @type {unknown[]} */
    const rows = have;
    /** @type {unknown[]} */
    const wide = Array.isArray(whole) ? whole : [];
    return wide.length === rows.length ? rows.map((row, i) => filled(row, wide[i])) : rows;
  }
  if (!isPlain(have) || !isPlain(whole)) return have;
  return Object.fromEntries([...new Set([...Object.keys(whole), ...Object.keys(have)])].map((key) => [key, filled(have[key], whole[key])]));
}

/**
 * The flags a write over `held` carries: the ones its policy names, and the sheet's own where `held` never had one.
 * @param {unknown} named the policy's list
 * @param {unknown} held the stored document's source
 * @returns {string[]}
 */
export function flagsOver(named, held) {
  const list = /** @type {string[]} */ (named ?? []);
  const own = FORMS.get(String(getPath(held, "type")))?.flag;
  return own && !list.includes(own) && !getPath(held, ["flags", MODULE_ID, own]) ? [...list, own] : list;
}

/** The field names that hold formatted text, wherever in a document they stand. */
const TEXT_KEYS = new Set(["description", "biography", "notes", "gmNotes", "html", "content", "appearance", "combat", "ecology", "encounterText", "lore"]);

/**
 * What a reader gets from a piece of formatted text: its words with no spacing, its links and its pictures.
 * @param {string} html
 * @returns {string}
 */
function gist(html) {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const kept = [...body.querySelectorAll("a[href], img[src]")].map((el) => el.getAttribute("href") ?? el.getAttribute("src"));
  return JSON.stringify([body.textContent.replaceAll(/\s+/gu, ""), kept]);
}

/**
 * Formatted text as the text editor saves it. Text with no tag is no formatted text, and one the editor would lose a
 * word, a link or a picture of stays as written.
 * @param {string} html
 * @returns {string}
 */
function editorText(html) {
  const dom = /** @type {typeof foundry.prosemirror.dom | undefined} */ (getPath(globalThis, "foundry.prosemirror.dom"));
  if (!dom || !/<[a-z][^>]*>/iu.test(html)) return html;
  const saved = dom.serializeString(dom.parseString(html));
  return saved === html || gist(saved) === gist(html) ? saved : html;
}

/**
 * `value` with the text in it as the editor saves it. An object that is no plain one (an update operator) stays, and
 * so does a printed table's `row`.
 * @param {unknown} value
 * @param {string} [key] the field that holds it
 * @returns {unknown}
 */
function withEditorText(value, key = "") {
  if (typeof value === "string") return TEXT_KEYS.has(key) ? editorText(value) : value;
  if (Array.isArray(value)) return value.map((entry) => withEditorText(entry));
  if (!isPlain(value) || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).map(([name, held]) => [name, name === "row" ? held : withEditorText(held, name)]));
}

/**
 * A build with its flag in the form the sheet stores and its text in the form the editor does, its embedded items
 * included. Where the build states nothing of its flag, it gets the blank one a first save writes, unless the document
 * it is written over (`held`) has fields of its own there.
 * @template {{type?: string, system?: unknown, text?: unknown, pages?: unknown[], flags?: Record<string, Plain>, items?: unknown[]} | null | undefined} T
 * @param {T} data
 * @param {{flags?: Record<string, Plain | undefined>} | null} [held]
 * @returns {T}
 */
export function storedForm(data, held = null) {
  if (!data) return data;
  const form = FORMS.get(data.type ?? "");
  const mine = data.flags?.[MODULE_ID];
  const have = form && (mine?.[form.flag] ?? (held?.flags?.[MODULE_ID]?.[form.flag] ? undefined : {}));
  const whole = form && isPlain(have) ? { [form.flag]: filled(have, form.whole(have)) } : {};
  const flags = mine || Object.keys(whole).length ? { flags: { ...data.flags, [MODULE_ID]: { .../** @type {Plain} */ (withEditorText({ ...mine, ...whole })) } } } : {};
  const items = Array.isArray(data.items) ? { items: data.items.map((item) => (isPlain(item) ? storedForm(item) : item)) } : {};
  const texts = Object.fromEntries(["system", "text", "pages"].filter((key) => key in data).map((key) => [key, withEditorText(data[/** @type {"system"} */ (key)])]));
  return { ...data, ...texts, ...flags, ...items };
}

/**
 * `whole` without the fields `said` leaves out and `held` has.
 * @param {Plain} whole
 * @param {Plain} said
 * @param {Plain} held
 * @returns {Plain}
 */
const withoutHeld = (whole, said, held) => Object.fromEntries(Object.entries(whole).filter(([key]) => key in said || !(key in held)).map(([key, value]) => {
  const [mine, theirs] = [said[key], held[key]];
  return [key, isPlain(value) && isPlain(mine) && isPlain(theirs) ? withoutHeld(value, mine, theirs) : value];
}));

/**
 * `storedForm` for a write that merges into `held`: a field of the sheet's that the build does not state is left out
 * where `held` has it, so the write puts no blank over a pick, a link or a figure made after the import.
 * @template {Parameters<typeof storedForm>[0]} T
 * @param {T} data
 * @param {{flags?: Record<string, Plain | undefined>} | null} held
 * @returns {T}
 */
export function storedOver(data, held) {
  const built = storedForm(data, held);
  const flag = FORMS.get(data?.type ?? "")?.flag ?? "";
  const [mine, said, theirs] = [built, data, held].map((doc) => doc?.flags?.[MODULE_ID]?.[flag]);
  if (!built || !isPlain(mine) || !isPlain(said) || !isPlain(theirs)) return built;
  return { ...built, flags: { ...built.flags, [MODULE_ID]: { ...built.flags?.[MODULE_ID], [flag]: withoutHeld(mine, said, theirs) } } };
}
