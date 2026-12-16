// @ts-check
/**
 * The rules held over every file, whatever the change writes: an identifier
 * nothing binds, an import of a name or a file that is not there, files that
 * import each other in a ring, a pattern that can hang or cannot match, markup
 * written unescaped, and the
 * module's own refusals in `scripts/`, the importer's among them
 * (`eslint.importer.config.mjs`). Each is legal to `node --check` and
 * shows only in a running world.
 *
 * `gate.mjs` has inline comments ignored. `eslint-tree-suppressions.json` holds
 * the refusals with uses still standing, and fails when a count falls until it
 * is pruned. `globals.json` names what the browser, Foundry and Node supply
 * beyond the language, and an entry is never a way to quiet a finding.
 */
import { createNodeResolver, importX } from "eslint-plugin-import-x";
import noUnsanitized from "eslint-plugin-no-unsanitized";
import * as regexp from "eslint-plugin-regexp";
import { BOOK_ROLES, COMPUTED, folders, MAP_READERS, PARKED } from "./eslint.importer.config.mjs";
import globals from "./globals.json" with { type: "json" };

/** @typedef {import("./eslint.importer.config.mjs").Refusal} Refusal */

/**
 * Globals a file may read and not write.
 *
 * @param {string[]} names
 * @returns {Record<string, "readonly">}
 */
const readable = (names) => Object.fromEntries(names.map((name) => [name, "readonly"]));

/** The DOM's node interfaces. `Document` is the document base class far more often than the DOM's. */
const NODE_INTERFACE = String.raw`/^(?:Node|Element|CharacterData|Text|Comment|DocumentFragment|ShadowRoot|MathMLElement|(?:HTML|SVG)\w*Element)$/`;
const REALM = "Another browser window's document builds nodes that are no instance of this window's interfaces. Tell an element by nodeType === 1 and a control by matches()";
/** @type {Refusal[]} */
const REALMS = [
  { selector: `BinaryExpression[operator='instanceof'][right.name=${NODE_INTERFACE}]`, message: REALM },
  { selector: `BinaryExpression[operator='instanceof'][right.object.name=/^(?:window|globalThis|self)$/][right.property.name=${NODE_INTERFACE}]`, message: REALM },
];

const READER = "/^(?:libraryItems|libraryActors|libraryDocs|whenReady)$/";
const SHELF = "A whole-shelf reader answers only what is loaded, and nothing loads a shelf on a read. Read the index (libraryRows, libraryHeld) or await libraryDocsWhere";
/** @type {Refusal[]} */
const SHELVES = [
  { selector: `CallExpression[callee.name=${READER}]`, message: SHELF },
  { selector: `CallExpression[callee.property.name=${READER}]`, message: SHELF },
];

const ON_NOTIFICATIONS = "MemberExpression:matches([object.name='notifications'], [object.property.name='notifications'])";
const NOTICE = "A warning or error on ui.notifications also writes the console, which the e2e gate fails on. Use notifyGuidance or notifyFault from scripts/lib/notify.mjs";
/** @type {Refusal[]} */
const NOTICES = [
  { selector: `${ON_NOTIFICATIONS}[computed=false][property.name=/^(?:error|warn)$/]`, message: NOTICE },
  { selector: `${ON_NOTIFICATIONS}[computed=true]`, message: NOTICE },
];

const CATALOG_KIND = "A catalog file holds literals only: no function, call, import, spread, template or expression, so nothing in it computes a figure";
const CATALOG_NUMBER = "A catalog file holds no number: every figure read off a page arrives through the importer (.claude/rules/ip-doctrine.md)";
/** @type {Refusal[]} */
const CATALOG = [
  { selector: ":not(Program, VariableDeclaration, VariableDeclarator, ExportDefaultDeclaration, ObjectExpression, ArrayExpression, Property, Identifier, Literal)", message: CATALOG_KIND },
  { selector: "Literal[value=type(number)]", message: CATALOG_NUMBER },
  { selector: "Literal[bigint]", message: CATALOG_NUMBER },
  { selector: "Literal[regex]", message: CATALOG_KIND },
  { selector: "VariableDeclaration[kind!='const']", message: CATALOG_KIND },
  { selector: "Property[computed=true]", message: CATALOG_KIND },
  { selector: "Property[shorthand=true]", message: CATALOG_KIND },
  { selector: "Property > Identifier.value", message: CATALOG_KIND },
  { selector: "ArrayExpression > Identifier", message: CATALOG_KIND },
];

export default [
  // A workflow script's body is a function's: its `return` stands at the top level.
  // `tools/rules-tests/` is this machine's own (gitignored): it quotes the book, and no record may name it.
  { ignores: ["**/*.workflow.mjs", "tools/rules-tests/**"] },
  {
    files: ["**/*.mjs"],
    plugins: { "import-x": importX, "no-unsanitized": noUnsanitized, regexp },
    languageOptions: { globals: readable(globals.shared) },
    settings: { "import-x/resolver-next": [createNodeResolver()] },
    rules: {
      ...regexp.configs["flat/recommended"].rules,
      "no-unsanitized/method": "error",
      "no-unsanitized/property": "error",
      "no-undef": ["error", { typeof: true }],
      "import-x/default": "error",
      "import-x/export": "error",
      "import-x/named": "error",
      "import-x/no-cycle": "error",
      "import-x/namespace": ["error", { allowComputed: true }],
      // A path from the site's root is a URL a page loads, and no file of that path exists.
      "import-x/no-unresolved": ["error", { ignore: ["^/"] }],
    },
  },
  { files: ["scripts/**/*.mjs"], languageOptions: { globals: readable(globals.scripts) }, rules: { "no-restricted-syntax": ["error", ...REALMS, ...SHELVES, ...NOTICES, ...PARKED] } },
  { files: ["scripts/lib/notify.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...SHELVES, ...PARKED] } },
  // The library itself, and two whose actions await `loadLibrary` before each read.
  { files: ["scripts/lib/library.mjs", "scripts/classes/template-packages.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...NOTICES, ...PARKED] } },
  { files: ["scripts/importer/**/*.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...NOTICES, ...PARKED, ...MAP_READERS, ...BOOK_ROLES] } },
  // A book's own folder, and the registry that declares the ids.
  { files: ["scripts/importer/books/**/*.mjs", "scripts/importer/books.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...NOTICES, ...PARKED, ...MAP_READERS] } },
  // The table catalog's data files (`scripts/lib/rules/catalog.mjs` builds the codecs from them).
  { files: ["scripts/lib/rules/catalog/**/*.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...SHELVES, ...NOTICES, ...PARKED, ...CATALOG] } },
  { files: ["tools/**/*.mjs", ".claude/**/*.mjs"], rules: { "no-restricted-syntax": ["error", COMPUTED] } },
  { files: ["tools/importer/compile-cookbook.mjs"], rules: { "no-restricted-syntax": ["error", COMPUTED, ...BOOK_ROLES] } },
  { files: ["tools/**/*.mjs", ".claude/**/*.mjs", "analysis/*.mjs"], languageOptions: { globals: readable(globals.tools) } },
  ...folders,
];
