// @ts-check
/** html-validate's `acks/documents` rule (`html-validate.config.mjs`): a field that picks a document is a socket. */
import { Rule } from "html-validate";

/** An option named by a thing's `name` and valued by its `id`, as far as its words. */
const OPTION = /<option\b(?<attributes>(?:\{\{[^{}]*\}\}|[^>{])*)>\s*\{\{\s*(?:this\.)?name\s*\}\}/gu;

/**
 * Refuses an option that shows a document and does not say which: with its uuid the drop down is drawn as a socket
 * (`scripts/lib/select-socket.mjs`). It reads the template itself, since the names of its tags say what they print.
 */
export class Documents extends Rule {
  setup() {
    this.on("source:ready", ({ source }) => {
      const template = source.originalData ?? source.data;
      for (const { index, groups } of template.matchAll(OPTION)) {
        const attributes = groups?.["attributes"] ?? "";
        if (!/\bvalue="\{\{\s*(?:this\.)?_?id\s*\}\}"/u.test(attributes) || attributes.includes("data-uuid=")) continue;
        const before = template.slice(0, index).split("\n");
        const location = { filename: source.filename, offset: index, line: before.length, column: (before.at(-1)?.length ?? 0) + 1, size: 7 };
        this.report({ node: null, location, message: "picks a document from a drop down: give the option its data-uuid, and it is drawn as a socket" });
      }
    });
  }
}
