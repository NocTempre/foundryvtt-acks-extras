// @ts-check
/**
 * The stylesheet rules: stylelint's standard set over the module's own sheets,
 * and the module's few, one of them over the vendored design layer too. What
 * stands today is in `stylelint-suppressions.json`, and a count above it fails.
 * Paths are read from this folder. A disable comment names its rule and gives
 * its reason after `--`.
 */

/** Capitals the System style cannot hand back. */
const CAPITALS = { "text-transform": ["/^uppercase$/i"] };
/** A size in px or rem, which the type knob does not reach. */
const FIXED_SIZE = ["/^[^(]*\\b[\\d.]+(?:px|rem)\\b/i", "/^(?:clamp|max|min)\\(.*\\b[\\d.]+(?:px|rem)\\b/i", "/^\\.\\d+(?:px|rem)\\b/i"];
/** A design token read with a fallback, which hides a missing one. The caps tokens are declared by one look only. */
const FALLBACK = ["/var\\(--acks-(?!caps-(?:font|tracking|variant|weight)\\b|extras-)[\\w-]+\\s*,/"];

/**
 * What a refused value is answered with.
 *
 * @param {string} property
 * @returns {string}
 */
const refusal = (property) => {
  if (property === "text-transform") return "A literal uppercase holds capitals under the System style too: use var(--acks-caps)";
  if (property === "font-size" || property === "font") return "The size answers to the type knob: use a bare var(--acks-fs-*), or an em off a parent that rides one";
  return `"${property}" reads a design token bare, so that a missing one shows`;
};

/** @type {import("stylelint").Config} */
export default {
  reportDescriptionlessDisables: true,
  reportInvalidScopeDisables: true,
  reportNeedlessDisables: true,
  reportUnscopedDisables: true,
  // What the design layer publishes, and what Foundry or a template's style attribute sets.
  referenceFiles: ["../vendor/acks-design/*.css", "../styles/*.css", "runtime-properties.css"],
  rules: { "declaration-property-value-disallowed-list": [CAPITALS, { message: refusal }] },
  overrides: [
    {
      files: ["../styles/**/*.css"],
      extends: ["stylelint-config-standard"],
      rules: {
        "declaration-property-value-disallowed-list": [{ ...CAPITALS, "font-size": FIXED_SIZE, "font": FIXED_SIZE, "/./": FALLBACK }, { message: refusal }],
        "no-unknown-custom-properties": true,
        "selector-class-pattern": null,
        "selector-disallowed-list": [["/^\\.(?!acks-)/"], { splitList: true, message: "A selector that opens with a class opens with one of the module's, acks-*" }],
      },
    },
  ],
};
