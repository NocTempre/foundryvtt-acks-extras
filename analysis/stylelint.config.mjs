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
/** A size that is no name of the style control board's or the book's ramp. A page drawn as print is in its own points. */
const UNNAMED_SIZE = ["/^(?!inherit$|var\\(--acks-(?:extras-)?(?:fs|button-size)[\\w-]*\\)$|calc\\([\\d.]+ \\* var\\(--pt\\)(?: \\* var\\(--squeeze, 1\\))?\\)$)/"];
/** The properties that hold things apart, and a gap written as a number. */
const APART = "/^(?:gap|(?:row|column)-gap|(?:padding|margin)(?:-[a-z-]+)?)$/";
const UNNAMED_GAP = ["/(?:^|\\s)-?(?=[\\d.]*[1-9])[\\d.]+(?:px|r?em)(?=\\s|$)/i", "/calc\\([\\d.]+(?:px|r?em) /i"];
/** A fade written as a number, which takes any ink on it under the contrast floor. */
const FADED = ["/^(?:0?\\.\\d*[1-9]\\d*|[1-9]\\d?(?:\\.\\d+)?%)$/"];
/** The icon font by its own name, which changes with Foundry's version: the wrong one draws an empty box. */
const ICON_FONT = ["/font ?awesome \\d/i"];
/** A design token read with a fallback, which hides a missing one. The caps tokens are declared by one look only. */
const FALLBACK = ["/var\\(--acks-(?!caps-(?:font|tracking|variant|weight)\\b|extras-)[\\w-]+\\s*,/"];

/** A meaning's colour, which `lib-parts.css` alone gives; every other sheet reads the meaning's own `--acks-extras-*` name. */
const MEANING = ["/var\\(--acks-gold/"];
const GROUND = ["/var\\(--acks-(?:burgundy|burgundy-ink|banner)\\)(?!\\s*\\d)/"];

/**
 * What a refused value is answered with.
 *
 * @param {string} property
 * @returns {string}
 */
const refusal = (property) => {
  if (property === "text-transform") return "A literal uppercase holds capitals under the System style too: use var(--acks-caps)";
  if (property === "font-family") return "Foundry names its icon font: var(--font-awesome)";
  if (property === "font-size" || property === "font") return "The size answers to the type knob and is picked by name: a bare var(--acks-fs-*), or a var(--acks-extras-fs-*) of styles/lib-parts.css";
  if (/^(?:padding|margin)|gap$/u.test(property)) return "A gap is a step of the design system's: var(--acks-sp-1) to var(--acks-sp-9)";
  if (property.startsWith("background")) return "A ground says what it means: read the --acks-extras-*-fill of styles/lib-parts.css (.claude/rules/design-language.md)";
  return `"${property}" reads a design token bare, so that a missing one shows, and gold through the --acks-extras-given-* names`;
};

/** A rule on every button, which also reaches the ones that are themselves a glyph: a font named there draws an empty box. */
const ANY_BUTTON = "/(?<![\\w.#-])button(?![\\w.-]|:is\\(\\.)(?![^,]*:not\\(\\[class\\*=\"fa-\"\\]\\))/";
const GLYPH_FONT = "A button can be a Font Awesome glyph itself, and this font draws it as an empty box: leave those out with :where(:not([class*=\"fa-\"]))";
/** A window's own header, the title band in it, or its body, in a sheet other than the two that dress every window. */
const WINDOW_GROUND = "/^(?!body\\.acks-lib-sheet-theme\\b).*\\.(?:window-(?:header|content)|acks-extras-(?:frame|[\\w-]+-sheet)__band)(?![\\w-])[^\\s,]*(?=,|$)/";
const GROUND_SHARED = "Every window has the same header and stands on the same paper (styles/lib-parts.css, styles/lib-sheet-theme.css): no sheet gives its own a ground";

const OPENS = ["/^\\.(?!acks-)/", "/input:not\\(\\[type=\"checkbox\"\\]\\)/"];
const OPENS_SAYS = "A selector that opens with a class opens with one of the module's, acks-*, and one that spares a checkbox spares a radio too";
/** A part of the window's frame, or its tab row, as what a selector dresses; what stands inside one is the feature's own. */
const FRAME = "/(?:\\.(?:window-(?:header|content|title|icon|resize-handle)|header-control|sheet-tabs)|nav\\.tabs)(?![\\w-])[^\\s>]*$/";
const FRAME_SHARED = "One sheet dresses every window's frame and tab row, from the style control board (styles/lib-parts.css): name acks-extras-flush, -scroll, -panes or a size in the window's classes instead";
/** A window's own size, which the board gives by name. */
const ROOT_SIZE = "/\\.application(?![\\w-])[^\\s>]*(?=,|$)/";

const FONTS = ["font", "font-family", "font-weight"];
/** Anything on or picked. */
const PICKED = "/\\.(?:is-on|is-active|is-picked|active)\\b|aria-(?:pressed|selected)=\"true\"/";

/**
 * What a rule that leaves the shared look is answered with.
 *
 * @param {string} selector
 * @param {string} property
 * @returns {string}
 */
const oneLook = (selector, property) => {
  if (/(?:width|height)$/u.test(property)) return FRAME_SHARED;
  if (/^(?:background|box-shadow)/u.test(property)) return GROUND_SHARED;
  return property.startsWith("font") && !/is-|active|aria-/u.test(selector) ? GLYPH_FONT : "On and picked look one way: the on and pick names of styles/lib-parts.css";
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
        "declaration-property-value-disallowed-list": [{ ...CAPITALS, "font-size": FIXED_SIZE, "font": FIXED_SIZE, "font-family": ICON_FONT, "/./": FALLBACK }, { message: refusal }],
        "function-url-scheme-disallowed-list": ["data"],
        "no-unknown-custom-properties": true,
        "rule-selector-property-disallowed-list": [{ [ANY_BUTTON]: FONTS }, { message: GLYPH_FONT }],
        "selector-class-pattern": null,
        "selector-disallowed-list": [OPENS, { splitList: true, message: OPENS_SAYS }],
      },
    },
    {
      files: ["../styles/!(lib-parts).css"],
      rules: {
        "declaration-property-value-disallowed-list": [{ ...CAPITALS, "font-size": UNNAMED_SIZE, "font": FIXED_SIZE, "font-family": ICON_FONT, [APART]: UNNAMED_GAP, "opacity": FADED, "/^background/": GROUND, "/./": [...FALLBACK, ...MEANING] }, { message: refusal }],
        "rule-selector-property-disallowed-list": [{ [ANY_BUTTON]: FONTS, [WINDOW_GROUND]: ["/^background/", "box-shadow"], [ROOT_SIZE]: ["/^(?:min-|max-)?(?:width|height)$/"], [PICKED]: ["font-weight", "outline", "text-decoration"] }, { message: oneLook }],
      },
    },
    {
      files: ["../styles/!(lib-parts|lib-sheet-theme).css"],
      rules: { "selector-disallowed-list": [[...OPENS, FRAME], { splitList: true, message: (/** @type {string} */ selector) => (new RegExp(FRAME.slice(1, -1), "u").test(selector) ? FRAME_SHARED : OPENS_SAYS) }] },
    },
  ],
};
