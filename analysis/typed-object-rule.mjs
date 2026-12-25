// @ts-check
/** html-validate's `acks/typed-object` rule (`html-validate.config.mjs`): a document is held in a socket, never typed. */
import { Rule } from "html-validate";

/** @typedef {import("html-validate").HtmlElement} Field */

/** The input types a reader writes words in: a hidden one is not typed. */
const TYPED = new Set(["", "text", "search"]);
/** The attributes that name what a field writes: its form path, or a row's own binding (`data-battle-field`, `data-senate`). */
const BINDING = /^(?:name|data-field|data-\w+-field|data-senate|data-syndicate)$/u;
/** A document's address, and the lists whose every entry is one. */
const ADDRESS = /(?:^|\.)(?:ref|uuid|\w+Uuid)$|\.(?:classProfs|granted|powers|refs|skills|spellList)\.[^.\w]+$/u;
/** Another thing's name: one step below the document the window edits, or a named role on it. */
const OTHER = /\.name$|(?:^|\.)(?!display|true|reversed)[a-z]+Name$/u;
/** What a row calls the thing it holds, where the row and not the path says which. */
const ROW_NAME = /^(?:name|what)$/u;
const ROW = "tr, li, [data-row]";

/**
 * What a field types that a socket should hold, or null.
 *
 * @param {Field} field
 * @returns {string | null}
 */
function typed(field) {
  if (field.is("input") && !TYPED.has(String(field.getAttribute("type")?.value ?? ""))) return null;
  for (const { key, value } of field.attributes) {
    if (!BINDING.test(key)) continue;
    const path = String(value ?? "");
    if (ADDRESS.test(path)) return "id";
    if (OTHER.test(path) || (key !== "name" && ROW_NAME.test(path) && field.closest(ROW))) return "name";
  }
  return null;
}

/**
 * Refuses a field that types a document's id or name, where a socket or an inventory row (`lib/document-socket.mjs`,
 * `lib/bucket.hbs`, `equipment/gear-row.hbs`) holds the document itself. Words that stand for no document are a `label`.
 */
export class TypedObject extends Rule {
  setup() {
    this.on("dom:ready", ({ document }) => {
      for (const field of document.querySelectorAll("input, textarea")) {
        const what = typed(field);
        if (what) this.report({ node: field, message: `types the ${what} of a thing: a socket or an inventory row holds the thing itself, and words that stand for none are a \`label\`` });
      }
    });
  }
}
