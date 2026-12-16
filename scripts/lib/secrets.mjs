// @ts-check
/* global foundry, game */
/**
 * Core's Secret block, as this module reads and writes it: hidden text in an
 * HTML field is `<section class="secret" id="secret-…">…</section>`, which
 * core's editor draws with a Reveal button and core's enrichment removes for a
 * seat that is not shown secrets until the block is revealed.
 *
 * The string helpers are pure (no DOM): they find a block by its id and strip
 * the unrevealed ones, counting `<section>` and `</section>` so a block that
 * holds another is taken whole, and they accept the editor's own re-serialised
 * tags (either attribute order, either quote). `seesSecrets` is the one
 * answer to "does this seat read secrets", the system's own: a Judge.
 * `SecretsMixin` limits core's Reveal on a sheet to a seat that reads secrets
 * and may edit. Foundry-free except where the mixin calls up its base.
 *
 * Foundry replicates a document's source to every seat that owns it, so a
 * secret is hidden from the sheet and not from the data. An editor on an item's
 * or actor's sheet is handed the stripped text on a seat that reads no secrets
 * (`hideEditorSecrets`), and what that seat writes keeps the stored blocks
 * (`keepHiddenSecrets`).
 */
import { isRecord } from "./sheet-rows.mjs";

/** Every `<section …>` and `</section>` tag, in document order. */
const SECTION_TAGS = /<section\b[^>]*>|<\/section\s*>/giu;

/**
 * The value of attribute `name` in one opening tag, or null.
 * @param {string} tag
 * @param {string} name
 * @returns {string | null}
 */
function attrOf(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "iu").exec(tag);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

/**
 * The class tokens of one opening tag.
 * @param {string} tag
 * @returns {string[]}
 */
const classesOf = (tag) => (attrOf(tag, "class") ?? "").split(/\s+/u).filter(Boolean);

/**
 * @typedef {object} Section  One `<section>` as the offsets of its tags.
 * @property {string} tag  the opening tag
 * @property {number} start
 * @property {number} innerStart
 * @property {number} innerEnd
 * @property {number} end
 */

/**
 * Every section in `html`, outer before inner, as the offsets of its tags. A
 * section with no closing tag runs to the end of the text, as the parser
 * would close it.
 * @param {string} html
 * @returns {Section[]}
 */
function sections(html) {
  /** @type {Section[]} */
  const out = [];
  /** @type {Section[]} */
  const open = [];
  for (const m of html.matchAll(SECTION_TAGS)) {
    if (m[0][1] === "/") {
      const s = open.pop();
      if (s) {
        s.innerEnd = m.index;
        s.end = m.index + m[0].length;
      }
    } else {
      const s = { tag: m[0], start: m.index, innerStart: m.index + m[0].length, innerEnd: html.length, end: html.length };
      open.push(s);
      out.push(s);
    }
  }
  return out;
}

/**
 * The current user, null while the game is not loaded.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * Whether the seat reads secret blocks: the system's own sheets pass
 * `game.user.isGM`, and a sheet of this module that replaces one of the
 * system's reads secrets the same way.
 * @returns {boolean}
 */
export function seesSecrets() {
  return Boolean(seatUser()?.isGM);
}

/**
 * Core's `enrichHTML` for a text of `doc`: links resolve relative to the
 * document and unrevealed Secret blocks show to the seat that `seesSecrets`.
 * Without `secrets` core strips every unrevealed block, the Judge's own
 * included. `options` pass through to core and may override either default.
 * @param {foundry.abstract.Document.Any} doc
 * @param {string | null | undefined} html
 * @param {foundry.applications.ux.TextEditor.EnrichmentOptions} [options] core's enrichment options
 * @returns {Promise<string>}
 */
export function enrichFor(doc, html, options = {}) {
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", { relativeTo: doc, secrets: seesSecrets(), ...options });
}

/** How many letters and digits core's block id carries after `secret-`. */
const SECRET_ID_LENGTH = 16;

/**
 * A fresh block id in the form core mints: `secret-` and 16 letters and digits.
 * @returns {string}
 */
export function newSecretId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(SECRET_ID_LENGTH));
  return `secret-${Array.from(bytes, (b) => chars[b % chars.length]).join("")}`;
}

/**
 * One unrevealed secret block around `inner`. The class comes before the id,
 * the order core's Reveal rewrites the tag by.
 * @param {string} id
 * @param {string} inner
 * @returns {string}
 */
export function secretBlock(id, inner) {
  return `<section class="secret" id="${id}">${inner}</section>`;
}

/**
 * The HTML inside the block with this id, or null when the text holds none.
 * @param {string | null | undefined} html
 * @param {string} id
 * @returns {string|null}
 */
export function secretInner(html, id) {
  const text = html ?? "";
  const s = id ? sections(text).find((x) => attrOf(x.tag, "id") === id) : null;
  return s ? text.slice(s.innerStart, s.innerEnd) : null;
}

/**
 * The text with every unrevealed secret block removed, as core's enrichment
 * removes them for a seat that is not shown secrets. A revealed block stays.
 * An unrevealed block inside another block goes with it.
 * @param {string | null | undefined} html
 * @returns {string}
 */
export function stripSecrets(html) {
  const text = html ?? "";
  if (!/secret/iu.test(text)) return text;
  let out = "";
  let at = 0;
  for (const s of sections(text)) {
    if (s.start < at) continue;
    const classes = classesOf(s.tag);
    if (!classes.includes("secret") || classes.includes("revealed")) continue;
    out += text.slice(at, s.start);
    at = s.end;
  }
  return out + text.slice(at);
}

/**
 * `next` with every unrevealed block of `stored` it no longer holds put back:
 * at the front where the block led the text, else at the end. A block is
 * matched by its id, or by its whole markup where it carries none.
 * @param {string | null | undefined} next the text as written by a seat that was shown none of the blocks
 * @param {string | null | undefined} stored
 * @returns {string}
 */
export function restoreSecretBlocks(next, stored) {
  let out = next ?? "";
  const text = stored ?? "";
  if (out === stripSecrets(text)) return text;
  const held = new Set(sections(out).map((s) => attrOf(s.tag, "id")).filter(Boolean));
  let front = "";
  let at = 0;
  for (const s of sections(text)) {
    if (s.start < at) continue;
    const classes = classesOf(s.tag);
    if (!classes.includes("secret") || classes.includes("revealed")) continue;
    at = s.end;
    const id = attrOf(s.tag, "id");
    const block = text.slice(s.start, s.end);
    if (id ? held.has(id) : out.includes(block)) continue;
    if (blankHTML(stripSecrets(text.slice(0, s.start)))) front += block;
    else out += block;
  }
  return front + out;
}

/** The update option under which a write takes a Secret block out of its text on purpose (a reveal). */
export const OPENS_SECRETS = { acksExtrasOpensSecrets: true };

/**
 * On a seat that reads no secrets, hand each editor of a rendered item or actor
 * sheet the stored text without its unrevealed blocks. The editors are toggled,
 * so the text is replaced before one opens. `_setValue` and not `value`, whose
 * change event would submit the form.
 * @param {unknown} app  the rendered application; one without a document is left alone
 * @param {HTMLElement | null | undefined} element
 */
export function hideEditorSecrets(app, element) {
  const document = isRecord(app) ? app["document"] : null;
  const name = isRecord(document) ? document["documentName"] : null;
  if (seesSecrets() || typeof name !== "string" || !["Item", "Actor"].includes(name)) return;
  /** @type {NodeListOf<foundry.applications.elements.HTMLProseMirrorElement> | never[]} */
  const editors = element?.querySelectorAll("prose-mirror") ?? [];
  for (const editor of editors) {
    const shown = stripSecrets(editor.value);
    // @ts-expect-error -- core's protected `_setValue`: unlike the `value` setter it fires no change event, which would submit the form
    if (shown !== editor.value) editor._setValue(shown);
  }
}

/**
 * Put the unrevealed blocks of a document's stored texts back into an update
 * made by a seat that reads no secrets. Mutates `changes`.
 * @param {foundry.abstract.Document.Any} document
 * @param {object} changes
 * @param {{acksExtrasOpensSecrets?: boolean} | null | undefined} options the update's options
 */
export function keepHiddenSecrets(document, changes, options) {
  if (seesSecrets() || options?.acksExtrasOpensSecrets) return;
  for (const [path, value] of Object.entries(foundry.utils.flattenObject(changes))) {
    if (typeof value !== "string") continue;
    const stored = foundry.utils.getProperty(document._source, path);
    if (typeof stored !== "string" || stripSecrets(stored) === stored) continue;
    foundry.utils.setProperty(changes, path, restoreSecretBlocks(value, stored));
  }
}

/** @type {Readonly<Record<string, string>>} */
const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

/** The code point of a non-breaking space, which reads as a plain space. */
const NBSP_CODE_POINT = 160;

/** The last code point Unicode defines. */
const MAX_CODE_POINT = 0x10ffff;

/**
 * A text with its HTML entities decoded, the named five and a non-breaking
 * space (named or numeric, both a plain space), and any other numeric one. An
 * entity it does not know stays as written.
 * @param {string | null | undefined} text
 * @returns {string}
 */
export function decodeEntities(text) {
  return (text ?? "").replace(/&(?<code>#x[0-9a-f]+|#\d+|[a-z]+);/giu, (/** @type {string} */ whole, /** @type {string} */ code) => {
    if (code.startsWith("#")) {
      const point = /^#x/iu.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      if (point === NBSP_CODE_POINT) return " ";
      return Number.isInteger(point) && point > 0 && point <= MAX_CODE_POINT ? String.fromCodePoint(point) : whole;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/**
 * The words of an HTML field as one line: a line break or the end of a block
 * becomes a space, any other tag goes, entities are decoded after the tags (so
 * an escaped `<` stays a character), runs of whitespace fold to one space and
 * the ends are trimmed. The picture of an `<img>` is not text.
 * @param {string | null | undefined} html
 * @returns {string}
 */
export function htmlText(html) {
  return decodeEntities(
    (html ?? "")
      .replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|tr|td|th|blockquote)>/giu, " ")
      .replace(/<[^>]*>/gu, ""),
  )
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * Whether HTML says nothing: no text once tags and spaces are gone, and no picture.
 * @param {string | null | undefined} html
 * @returns {boolean}
 */
export function blankHTML(html) {
  const text = html ?? "";
  return !/<img\b/iu.test(text) && htmlText(text) === "";
}

// eslint-disable-next-line jsdoc/reject-any-type -- TypeScript requires a mixin's base constructor to take `any[]` (TS2545)
/** @typedef {new (...args: any[]) => foundry.applications.api.DocumentSheetV2.Any} SheetBase  A DocumentSheetV2 subclass. */

/**
 * A sheet class whose core Reveal buttons show only to a seat that reads
 * secrets and may edit the document, and whose reveal core writes (a named
 * `<prose-mirror>` holds the field) only for such a seat; any other seat's
 * reveal is dropped.
 * @template {SheetBase} TBase
 * @param {TBase} Base
 */
export function SecretsMixin(Base) {
  return class SecretsSheet extends Base {
    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _onRender(context, options) {
      await super._onRender(context, options);
      const revealable = this.isEditable && seesSecrets();
      /** @type {NodeListOf<foundry.applications.elements.HTMLSecretBlockElement>} */
      const blocks = this.element.querySelectorAll("secret-block");
      for (const block of blocks) block.revealable = revealable;
    }

    /**
     * @override
     * @param {Event} event
     */
    _onRevealSecret(event) {
      if (!this.isEditable || !seesSecrets()) return;
      super._onRevealSecret(event);
    }
  };
}
