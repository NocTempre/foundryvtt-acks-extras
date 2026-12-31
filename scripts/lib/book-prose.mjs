// @ts-check
/** Imported book text read back out of a stored field: its stamped blocks, and the words a reader sees. Pure. */
import { printedText } from "./words.mjs";

/** The closing line: which book and page the text above was read from. */
export const CITE_CLASS = "acks-extras-importer-cite";

/**
 * The citation as a link: `data-book` names the register book and `data-page`
 * the PDF page the text was read from, so a click can open the shelved copy at
 * that page. A real anchor with an href, so it is reachable from the keyboard.
 */
export const CITE_LINK_CLASS = "acks-extras-importer-cite-link";

/** The entry a page link stands for, on the link: pressed once that entry is imported, it opens the document. */
export const REF_ENTRY_ATTR = "data-entry";

/** Matches a stamped block of imported book text. */
export const BOOK_TEXT_BLOCK = /<div\b[^>]+\bdata-acks-entry=[^>]*>[\s\S]*?<\/div>/giu;

/** @type {Readonly<Record<string, string|undefined>>} */
const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The last code point there is, and the base a hexadecimal entity counts in. */
const LAST_POINT = 0x10_FF_FF;
const HEX = 16;

/**
 * The character an entity's code stands for, or `whole` where it stands for none.
 * @param {string} whole
 * @param {string} code
 * @returns {string}
 */
function entity(whole, code) {
  if (!code.startsWith("#")) return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  const point = /^#x/iu.test(code) ? Number.parseInt(code.slice(2), HEX) : Number(code.slice(1));
  return Number.isInteger(point) && point > 0 && point <= LAST_POINT ? String.fromCodePoint(point) : whole;
}

/**
 * What a reader sees of a block, as one line: tags dropped (an image keeps its
 * source), entities decoded, runs of whitespace collapsed. Everything the
 * editor re-serializes without changing a word falls away: attribute order and
 * quoting, a cell's text wrapped in a paragraph, a reflowed line, an
 * `&nbsp;`. Tags go before entities are decoded, so escaped angle brackets stay
 * text.
 * @param {unknown} html
 * @returns {string}
 */
export function readableText(html) {
  return printedText(html)
    .replaceAll(/<img\b[^>]+?\bsrc\s*=\s*(?:"(?<double>[^"\n]*)"|'(?<single>[^'\n]*)')[^>]*>/giu, " [image $<double>$<single>] ")
    .replaceAll(/<[^>]*>/gu, " ")
    .replaceAll(/&(?<code>#x[0-9a-f]+|#\d+|[a-z]+);/giu, entity)
    .replaceAll(/\s+/gu, " ")
    .trim();
}

const BLOCK_ID = /\bdata-acks-entry=(?<quote>["'])(?<id>.*?)\k<quote>/iu;

/** @type {(value: string) => string} */
const unescapeAttr = (value) =>
  value.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/**
 * The stamped blocks a stored string holds, by entry id: every block of one id
 * joined in order, since one field can carry two (a character's biography has
 * the page's text and its "as printed" block under the same id).
 * @param {unknown} html
 * @returns {Map<string, string>}
 */
export function stampedBlocks(html) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const block of printedText(html).match(BOOK_TEXT_BLOCK) ?? []) {
    const id = unescapeAttr(BLOCK_ID.exec(block)?.groups?.["id"] ?? "");
    out.set(id, `${out.get(id) ?? ""}${block}`);
  }
  return out;
}

/**
 * A stamped block kept to the paragraphs `ordinals` names, 1-based in the
 * order they were printed, with its citation line. "" when there is no block.
 * @param {unknown} block
 * @param {unknown} ordinals
 * @returns {string}
 */
export function keepParagraphs(block, ordinals) {
  const { open, body = "" } = /^(?<open><div\b[^>]*>)(?<body>[\s\S]*)<\/div>$/u.exec(printedText(block))?.groups ?? {};
  if (!open) return "";
  const keep = new Set(/** @type {Iterable<unknown>} */ (ordinals));
  const cite = `<p class="${CITE_CLASS}">`;
  let n = 0;
  const kept = (body.match(/<p\b[^>]*>[\s\S]*?<\/p>/gu) ?? []).filter((p) => p.startsWith(cite) || keep.has(++n));
  return `${open}${kept.join("")}</div>`;
}
