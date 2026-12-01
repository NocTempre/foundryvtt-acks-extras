/* global foundry */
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
 * `SecretsMixin` makes core's Reveal work on a text a sheet draws outside a
 * `<prose-mirror>`. Foundry-free except where the mixin calls up its base.
 *
 * Foundry replicates a document's source to every seat that owns it, so a
 * secret is hidden from the sheet and not from the data. An editor on an item's
 * or actor's sheet is handed the stripped text on a seat that reads no secrets
 * (`hideEditorSecrets`), and what that seat writes keeps the stored blocks
 * (`keepHiddenSecrets`).
 */

/** Every `<section …>` and `</section>` tag, in document order. */
const SECTION_TAGS = /<section\b[^>]*>|<\/section\s*>/gi;

/** The value of attribute `name` in one opening tag, or null. */
function attrOf(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[1] ?? m[2]) : null;
}

/** The class tokens of one opening tag. */
const classesOf = (tag) => (attrOf(tag, "class") ?? "").split(/\s+/).filter(Boolean);

/**
 * Every section in `html`, outer before inner, as the offsets of its tags. A
 * section with no closing tag runs to the end of the text, as the parser
 * would close it.
 */
function sections(html) {
  const out = [];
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
 * Whether the seat reads secret blocks: the system's own sheets pass
 * `game.user.isGM`, and a sheet of this module that replaces one of the
 * system's reads secrets the same way.
 * @returns {boolean}
 */
export function seesSecrets() {
  return !!globalThis.game?.user?.isGM;
}

/**
 * Core's `enrichHTML` for a text of `doc`: links resolve relative to the
 * document and unrevealed Secret blocks show to the seat that `seesSecrets`.
 * Without `secrets` core strips every unrevealed block, the Judge's own
 * included. `options` pass through to core and may override either default.
 * @param {Document} doc
 * @param {string} html
 * @param {object} [options] core's enrichment options
 * @returns {Promise<string>}
 */
export function enrichFor(doc, html, options = {}) {
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", { relativeTo: doc, secrets: seesSecrets(), ...options });
}

/**
 * A fresh block id in the form core mints: `secret-` and 16 letters and digits.
 * @returns {string}
 */
export function newSecretId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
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
 * @param {string} html
 * @param {string} id
 * @returns {string|null}
 */
export function secretInner(html, id) {
  const text = String(html ?? "");
  const s = id ? sections(text).find((x) => attrOf(x.tag, "id") === id) : null;
  return s ? text.slice(s.innerStart, s.innerEnd) : null;
}

/**
 * The text with every unrevealed secret block removed, as core's enrichment
 * removes them for a seat that is not shown secrets. A revealed block stays.
 * An unrevealed block inside another block goes with it.
 * @param {string} html
 * @returns {string}
 */
export function stripSecrets(html) {
  const text = String(html ?? "");
  if (!/secret/i.test(text)) return text;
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
 * @param {string} next the text as written by a seat that was shown none of the blocks
 * @param {string} stored
 * @returns {string}
 */
export function restoreSecretBlocks(next, stored) {
  let out = String(next ?? "");
  const text = String(stored ?? "");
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
 * @param {ApplicationV2} app
 * @param {HTMLElement} element
 */
export function hideEditorSecrets(app, element) {
  if (seesSecrets() || !["Item", "Actor"].includes(app?.document?.documentName)) return;
  for (const editor of element?.querySelectorAll?.("prose-mirror") ?? []) {
    const shown = stripSecrets(editor.value);
    if (shown !== editor.value) editor._setValue(shown);
  }
}

/**
 * Put the unrevealed blocks of a document's stored texts back into an update
 * made by a seat that reads no secrets. Mutates `changes`.
 * @param {Document} document
 * @param {object} changes
 * @param {object} options the update's options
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

/**
 * Whether HTML says nothing: no text once tags and spaces are gone, and no picture.
 * @param {string} html
 * @returns {boolean}
 */
export function blankHTML(html) {
  const text = String(html ?? "");
  return !/<img\b/i.test(text) && text.replace(/<[^>]*>|&nbsp;|\s+/gi, "") === "";
}

/**
 * A sheet class whose core Reveal button works on a text the sheet draws
 * outside a `<prose-mirror>`: the wrapper carries `data-secret-field="<path>"`
 * (the document path the text is stored at), and a press on its block writes
 * that field. A named `<prose-mirror>` still wins, as in core. The buttons
 * show only to a seat that reads secrets and may edit the document.
 * @param {Function} Base a DocumentSheetV2 subclass
 * @returns {Function}
 */
export function SecretsMixin(Base) {
  return class SecretsSheet extends Base {
    /** @override */
    async _onRender(context, options) {
      await super._onRender(context, options);
      const revealable = this.isEditable && seesSecrets();
      for (const block of this.element?.querySelectorAll?.("secret-block") ?? []) block.revealable = revealable;
    }

    /** @override */
    _onRevealSecret(event) {
      if (!this.isEditable || !seesSecrets()) return;
      const name = event.target.closest("prose-mirror")?.name || event.target.closest("[data-secret-field]")?.dataset.secretField;
      if (!name) return;
      const content = String(foundry.utils.getProperty(this.document, name) ?? "");
      return this.document.update({ [name]: event.target.toggleRevealed(content) });
    }
  };
}
