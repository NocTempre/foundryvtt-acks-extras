/**
 * A post's body as ordered text blocks, the sections a map row addresses in it,
 * and a SHA-256. Dependency-free and never inserted into a DOM, so one code
 * runs on a server-side check and in a browser seat alike.
 *
 * `normaliseBody` keeps the text of headings (h1-h6), paragraphs and list
 * items, in reading order, as `{tag, text}` blocks: a paragraph inside a list
 * item joins the item, a line break starts a new block of the same tag,
 * entities are decoded and whitespace is folded. Typographic quotes and dashes
 * fold to their ASCII forms, zero-width and soft-hyphen characters are
 * dropped and the text is NFC, so a retypeset page reads as it did. A figure,
 * picture, button, form, svg, script or style is dropped with everything inside
 * it, and so is a div, paragraph or link whose class marks a widget (an embed,
 * a subscribe box, an image holder, a button), so widget markup never reaches
 * a block. Every other element, a plain div included, is read through: its
 * text belongs to the block it sits in.
 *
 * A section runs from a heading, found by the `printKey` of its text, to the
 * end the row states. Nothing here scans for a word: the file is characters
 * and codes (`docs/importer/PIPELINE.md`, principle 2; the importer ratchet's
 * parse rule).
 */
import { printKey } from "../printed-name.mjs";

/** The blocks' tags, by heading level (0 for a block that is no heading). */
const LEVEL = Object.freeze({ h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 });

/** Tags that open a block of text. */
const BLOCK = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li"]);

/** Inline tags that set their text bold. */
const BOLD = new Set(["strong", "b"]);

/** Elements whose whole content is dropped. */
const DROPPED = new Set(["figure", "picture", "button", "form", "svg", "script", "style"]);

/** The elements a widget class can mark; any other element is read through whatever its class. */
const WIDGETABLE = new Set(["div", "p", "a"]);

/** Fragments of a class name that mark a widget: an embed, a subscribe box, an image holder, a button. */
const WIDGET_CLASS_PARTS = ["widget", "embed", "image", "button", "captioned", "subscribe", "pencraft", "cta", "fake-"];

/** The named entities a post's text uses, and the common typographic ones. */
const NAMED = Object.freeze({
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u{A0}",
  mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
});

/** Whether a character code is whitespace, the no-break space included. */
const isSpace = (c) => c === 32 || (c >= 9 && c <= 13) || c === 160 || c === 0x20_28 || c === 0x20_29 || c === 0xFE_FF;

/** Whether a character is one a tag name is made of. */
const isNameChar = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45 || c === 58;

/** Whether a character code is invisible: a zero-width character or the soft hyphen. */
const isInvisible = (c) => c === 0xAD || (c >= 0x20_0B && c <= 0x20_0D) || c === 0x20_60;

/** The ASCII form of a typographic quote or dash, or the character itself. */
function ascii(code, ch) {
  if (code === 0x20_18 || code === 0x20_19 || code === 0x20_1A || code === 0x20_1B) return "'";
  if (code === 0x20_1C || code === 0x20_1D || code === 0x20_1E) return '"';
  if ((code >= 0x20_10 && code <= 0x20_15) || code === 0x22_12) return "-";
  return ch;
}

/**
 * Text as a block holds it: every run of whitespace folded to one space and the
 * ends trimmed, invisible characters dropped, typographic quotes and dashes
 * folded to ASCII, and the result NFC.
 */
function fold(text) {
  let out = "";
  let gap = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (isInvisible(code)) continue;
    if (isSpace(code)) {
      gap = out.length > 0;
    } else {
      if (gap) out += " ";
      gap = false;
      out += ascii(code, text[i]);
    }
  }
  return out.normalize("NFC");
}

/** The character an entity body (the text between `&` and `;`) stands for, or null when it names none. */
function entityChar(body) {
  if (body.length > 1 && body[0] === "#") {
    const hex = body[1] === "x" || body[1] === "X";
    const digits = body.slice(hex ? 2 : 1);
    if (!digits.length) return null;
    let n = 0;
    for (let i = 0; i < digits.length; i++) {
      const c = digits.charCodeAt(i);
      const d = c >= 48 && c <= 57 ? c - 48 : hex && c >= 97 && c <= 102 ? c - 87 : hex && c >= 65 && c <= 70 ? c - 55 : -1;
      if (d < 0) return null;
      n = n * (hex ? 16 : 10) + d;
    }
    return n > 0 && n <= 0x10_FF_FF ? String.fromCodePoint(n) : null;
  }
  return Object.hasOwn(NAMED, body) ? NAMED[body] : null;
}

/** Text with its entities decoded; an `&` that names none stays as written. */
function decode(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "&") {
      const end = text.indexOf(";", i + 1);
      const ch = end > i && end - i <= 10 ? entityChar(text.slice(i + 1, end)) : null;
      if (ch !== null) {
        out += ch;
        i = end;
        continue;
      }
    }
    out += text[i];
  }
  return out;
}

/**
 * Read a tag that starts at `from` (`html[from] === "<"`): its name, whether it
 * closes, whether it self-closes, the text of its attributes and where it ends.
 * Quoted attribute values may hold a `>`. A `<` that opens no tag answers null.
 */
function readTag(html, from) {
  let i = from + 1;
  const closing = html[i] === "/";
  if (closing) i++;
  const start = i;
  while (i < html.length && isNameChar(html.charCodeAt(i))) i++;
  if (i === start) return null;
  const name = html.slice(start, i).toLowerCase();
  const nameEnd = i;
  let quote = "";
  for (; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return { name, closing, selfClosing: html[i - 1] === "/", attrs: html.slice(nameEnd, i), end: i + 1 };
    }
  }
  return null;
}

/** The class names an opening tag's attribute text holds, scanned by character. */
function classesOf(attrs) {
  let at = attrs.indexOf("class");
  while (at >= 0) {
    let i = at + 5;
    while (i < attrs.length && isSpace(attrs.charCodeAt(i))) i++;
    const named = at === 0 || isSpace(attrs.charCodeAt(at - 1));
    if (named && attrs[i] === "=") {
      i++;
      while (i < attrs.length && isSpace(attrs.charCodeAt(i))) i++;
      const quote = attrs[i] === '"' || attrs[i] === "'" ? attrs[i] : "";
      if (quote) i++;
      const names = [];
      let word = "";
      for (; i < attrs.length && (quote ? attrs[i] !== quote : !isSpace(attrs.charCodeAt(i))); i++) {
        if (isSpace(attrs.charCodeAt(i))) {
          if (word) names.push(word);
          word = "";
        } else word += attrs[i];
      }
      if (word) names.push(word);
      return names;
    }
    at = attrs.indexOf("class", at + 5);
  }
  return [];
}

/** Whether an opening tag is a widget: a div, paragraph or link with a class that names one. */
const isWidget = (tag) => WIDGETABLE.has(tag.name) && classesOf(tag.attrs).some((c) => WIDGET_CLASS_PARTS.some((part) => c.includes(part)));

/**
 * Where the content of a dropped element ends: just past its matching closing
 * tag, with nested elements of the same name counted. A script or style runs to
 * its own closing tag whatever it holds. An unclosed element runs to the end.
 */
function skipElement(html, from, name) {
  let depth = 1;
  let i = from;
  const raw = name === "script" || name === "style";
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) return html.length;
    if (!raw && html.startsWith("<!--", lt)) {
      const close = html.indexOf("-->", lt + 4);
      i = close === -1 ? html.length : close + 3;
      continue;
    }
    const tag = readTag(html, lt);
    if (!tag) {
      i = lt + 1;
      continue;
    }
    i = tag.end;
    if (tag.name !== name || tag.selfClosing) continue;
    if (raw) {
      if (tag.closing) return i;
      continue;
    }
    depth += tag.closing ? -1 : 1;
    if (depth === 0) return i;
  }
  return html.length;
}

/**
 * Read a post's `body_html` into blocks.
 *
 * A block every printed character of which is set bold carries `bold: true`:
 * a post whose names stand as bold paragraphs, with no heading tag, is
 * sectioned by them (`findBoldSection`). A block with any plain text carries
 * no `bold` key, so the blocks of a post set in heading tags are as they were.
 *
 * @param {string} html
 * @returns {{tag: string, text: string, bold?: true}[]} the non-empty blocks in reading order
 */
export function normaliseBody(html) {
  const source = String(html ?? "");
  const blocks = [];
  /** The block being read: a block tag opened it, or loose text outside every block did (`implicit`). */
  let cur = null;
  /** The open list items, so loose text after a nested list belongs to its item again. */
  let items = 0;
  /** The paragraphs open inside a list item, which join the item's block. */
  let merged = 0;
  /** The bold elements open around the text being read. */
  let bold = 0;
  const flush = () => {
    if (cur) {
      const text = fold(cur.text);
      if (text) blocks.push(cur.plain ? { tag: cur.tag, text } : { tag: cur.tag, text, bold: true });
    }
    cur = null;
  };
  const take = (text) => {
    if (!text) return;
    if (!cur) cur = { tag: items > 0 ? "li" : "p", text: "", implicit: true, plain: false };
    cur.text += text;
    if (!bold && fold(text)) cur.plain = true;
  };

  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf("<", i);
    if (lt === -1) {
      take(decode(source.slice(i)));
      break;
    }
    take(decode(source.slice(i, lt)));
    if (source.startsWith("<!--", lt)) {
      const close = source.indexOf("-->", lt + 4);
      i = close === -1 ? source.length : close + 3;
      continue;
    }
    const tag = readTag(source, lt);
    if (!tag) {
      take("<");
      i = lt + 1;
      continue;
    }
    i = tag.end;
    const { name } = tag;
    if (DROPPED.has(name) || (!tag.closing && isWidget(tag))) {
      if (tag.closing) continue;
      if (cur?.implicit && name !== "svg" && name !== "button") flush();
      if (!tag.selfClosing) i = skipElement(source, i, name);
      continue;
    }
    if (name === "div") {
      if (cur?.implicit) flush();
      continue;
    }
    if (name === "br") {
      if (cur && !cur.implicit) {
        const { tag: held } = cur;
        flush();
        cur = { tag: held, text: "", implicit: false, plain: false };
      } else {
        flush();
      }
      continue;
    }
    if (BOLD.has(name)) {
      if (!tag.selfClosing) bold = Math.max(0, bold + (tag.closing ? -1 : 1));
      continue;
    }
    if (!BLOCK.has(name)) continue;
    if (!tag.closing) {
      if (name === "p" && cur && cur.tag === "li" && !cur.implicit) {
        merged++;
        cur.text += " ";
        continue;
      }
      flush();
      if (name === "li") items++;
      cur = { tag: name, text: "", implicit: false, plain: false };
    } else if (name === "p" && merged > 0) {
      merged--;
      cur.text += " ";
    } else {
      if (name === "li" && items > 0) items--;
      merged = 0;
      flush();
    }
  }
  flush();
  return blocks;
}

/**
 * The first block of a heading whose text has the print key, and the ones after
 * it, found where the row says. `nth` is 1-based among the headings of that key.
 *
 * @param {{tag: string, text: string}[]} blocks
 * @param {object} head
 * @param {string} head.key the heading's `printKey`
 * @param {number} [head.nth] which of several headings of one key a row means; without it the heading must be the only one
 * @returns {{index: number}|{error: "missing"|"ambiguous"}}
 */
function findHeading(blocks, { key, nth = 0 }) {
  const found = [];
  blocks.forEach((b, i) => {
    if (LEVEL[b.tag] && key && printKey(b.text) === key) found.push(i);
  });
  if (!found.length || nth > found.length) return { error: "missing" };
  if (nth > 0) return { index: found[nth - 1] };
  return found.length === 1 ? { index: found[0] } : { error: "ambiguous" };
}

/**
 * The section a row addresses: from its heading to its stated end, the heading
 * included. The end is `end.blocks` (a count of blocks after the heading) when
 * the row states one, else the block before the next heading of the same or a
 * higher level, else the post's last block.
 *
 * @param {{tag: string, text: string}[]} blocks `normaliseBody`'s answer
 * @param {{key: string, nth?: number}} head the heading, by `printKey`
 * @param {{blocks?: number}} [end] a stated length, in blocks after the heading
 * @returns {{from: number, to: number, blocks: {tag: string, text: string}[]}|{error: "missing"|"ambiguous"}}
 *   `to` is exclusive; a heading not found, or found more than once where the row names none of them, is an error
 */
export function findSection(blocks, head, end = {}) {
  const at = findHeading(blocks, head);
  if (at.error) return at;
  const level = LEVEL[blocks[at.index].tag];
  let to = blocks.length;
  if (Number.isInteger(end?.blocks) && end.blocks >= 0) {
    to = Math.min(blocks.length, at.index + 1 + end.blocks);
  } else {
    for (let i = at.index + 1; i < blocks.length; i++) {
      if (LEVEL[blocks[i].tag] && LEVEL[blocks[i].tag] <= level) {
        to = i;
        break;
      }
    }
  }
  return { from: at.index, to, blocks: blocks.slice(at.index, to) };
}

/**
 * The section a row addresses in a post whose headings are bold paragraphs:
 * from the bold block of the heading's key to the block before the next bold
 * block, else the post's last block, or to the end the row states. The key and
 * `nth` work as in `findSection`, among bold blocks only.
 *
 * @param {{tag: string, text: string, bold?: true}[]} blocks `normaliseBody`'s answer
 * @param {{key: string, nth?: number}} head the heading, by `printKey`
 * @param {{blocks?: number}} [end] a stated length, in blocks after the heading
 * @returns {{from: number, to: number, blocks: object[]}|{error: "missing"|"ambiguous"}}
 */
export function findBoldSection(blocks, head, end = {}) {
  const { key, nth = 0 } = head ?? {};
  const found = [];
  blocks.forEach((b, i) => {
    if (b.bold && key && printKey(b.text) === key) found.push(i);
  });
  if (!found.length || nth > found.length) return { error: "missing" };
  if (!nth && found.length > 1) return { error: "ambiguous" };
  const at = nth ? found[nth - 1] : found[0];
  let to = blocks.length;
  if (Number.isInteger(end?.blocks) && end.blocks >= 0) to = Math.min(blocks.length, at + 1 + end.blocks);
  else {
    const next = blocks.findIndex((b, i) => i > at && b.bold);
    if (next > 0) to = next;
  }
  return { from: at, to, blocks: blocks.slice(at, to) };
}

/** The SHA-256 round constants. */
const K = Uint32Array.from([
  0x42_8A_2F_98, 0x71_37_44_91, 0xB5_C0_FB_CF, 0xE9_B5_DB_A5, 0x39_56_C2_5B, 0x59_F1_11_F1, 0x92_3F_82_A4, 0xAB_1C_5E_D5,
  0xD8_07_AA_98, 0x12_83_5B_01, 0x24_31_85_BE, 0x55_0C_7D_C3, 0x72_BE_5D_74, 0x80_DE_B1_FE, 0x9B_DC_06_A7, 0xC1_9B_F1_74,
  0xE4_9B_69_C1, 0xEF_BE_47_86, 0x0F_C1_9D_C6, 0x24_0C_A1_CC, 0x2D_E9_2C_6F, 0x4A_74_84_AA, 0x5C_B0_A9_DC, 0x76_F9_88_DA,
  0x98_3E_51_52, 0xA8_31_C6_6D, 0xB0_03_27_C8, 0xBF_59_7F_C7, 0xC6_E0_0B_F3, 0xD5_A7_91_47, 0x06_CA_63_51, 0x14_29_29_67,
  0x27_B7_0A_85, 0x2E_1B_21_38, 0x4D_2C_6D_FC, 0x53_38_0D_13, 0x65_0A_73_54, 0x76_6A_0A_BB, 0x81_C2_C9_2E, 0x92_72_2C_85,
  0xA2_BF_E8_A1, 0xA8_1A_66_4B, 0xC2_4B_8B_70, 0xC7_6C_51_A3, 0xD1_92_E8_19, 0xD6_99_06_24, 0xF4_0E_35_85, 0x10_6A_A0_70,
  0x19_A4_C1_16, 0x1E_37_6C_08, 0x27_48_77_4C, 0x34_B0_BC_B5, 0x39_1C_0C_B3, 0x4E_D8_AA_4A, 0x5B_9C_CA_4F, 0x68_2E_6F_F3,
  0x74_8F_82_EE, 0x78_A5_63_6F, 0x84_C8_78_14, 0x8C_C7_02_08, 0x90_BE_FF_FA, 0xA4_50_6C_EB, 0xBE_F9_A3_F7, 0xC6_71_78_F2,
]);

/**
 * The SHA-256 of a text's UTF-8 bytes, as 64 lowercase hex digits. Written out
 * because `crypto.subtle` is absent on a seat served over plain http, and a
 * digest must not depend on where the seat is served.
 *
 * @param {string} text
 * @returns {string}
 */
export function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text ?? ""));
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((data.length * 8) / 0x1_00_00_00_00));
  view.setUint32(padded.length - 4, (data.length * 8) >>> 0);
  const h = Uint32Array.from([0x6A_09_E6_67, 0xBB_67_AE_85, 0x3C_6E_F3_72, 0xA5_4F_F5_3A, 0x51_0E_52_7F, 0x9B_05_68_8C, 0x1F_83_D9_AB, 0x5B_E0_CD_19]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(off + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  let out = "";
  for (const word of h) out += word.toString(16).padStart(8, "0");
  return out;
}
