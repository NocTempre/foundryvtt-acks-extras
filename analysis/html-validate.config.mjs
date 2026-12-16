// @ts-check
/**
 * html-validate's recommended set over every template, with two of the
 * module's own rules stated through its element metadata: nothing a visitor
 * operates stands inside a `<summary>`, and an id is never a literal.
 *
 * html-validate reads HTML, so the transformer answers each template with its
 * Handlebars tags replaced, each by text of the same length: every line and
 * column stays the template's own. `gate.mjs` holds the findings to
 * `template-suppressions.json`.
 */
import { defineConfig, definePlugin, DynamicValue } from "html-validate";
import { BLANK, toHtml } from "./handlebars-html.mjs";

/** @typedef {import("html-validate").AttributeData} AttributeData */

/**
 * An attribute as the checks see it: one the template computes has a value they cannot read.
 *
 * @param {AttributeData} attr
 * @yields {AttributeData}
 */
function* computed(attr) {
  if (attr.key.includes(BLANK)) return;
  const dynamic = typeof attr.value === "string" && attr.value.includes(BLANK);
  yield dynamic ? { ...attr, value: new DynamicValue(String(attr.value)) } : attr;
}

/** @type {import("html-validate").Transformer} */
const handlebars = (source) => [{ ...source, data: toHtml(source.data), originalData: source.originalData ?? source.data, hooks: { processAttribute: computed } }];
handlebars.api = 1;

export default defineConfig({
  root: true,
  extends: ["html-validate:recommended"],
  // A tag that prints nothing leaves spaces behind it.
  rules: { "no-trailing-whitespace": "off" },
  plugins: [definePlugin({ name: "handlebars", transformer: handlebars })],
  transform: { [String.raw`^.*\.hbs$`]: "handlebars" },
  elements: [
    "html5",
    {
      "*": { attributes: { id: { enum: ["/(?!)/"] } } },
      "summary": { permittedDescendants: [{ exclude: ["@interactive", "a"] }] },
    },
  ],
});
