// @ts-check
/**
 * The rules held over every file, whatever the change writes: an identifier
 * nothing binds, an import of a name or a file that is not there, files that
 * import each other in a ring, a pattern that can hang or cannot match, markup
 * written unescaped, a
 * comment that points at a file or a section that is not there, a
 * core method wrapped twice, a book table read before it is loaded, a market's list written outside its acts, a word a reader sees outside `lang/en.json`, and the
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
import { overTabs } from "./above-tabs-rule.mjs";
import { automations } from "./automations.mjs";
import { coldTables } from "./cold-tables.mjs";
import globals from "./globals.json" with { type: "json" };
import { errataNamed } from "./errata-notes.mjs";
import { iconNames } from "./icon-names.mjs";
import { marketLists } from "./market-lists.mjs";
import { noticeWords } from "./notice-words.mjs";
import { oneOwner } from "./one-owner.mjs";
import { pointerResolves } from "./pointers.mjs";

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

/** Each roller of a throw, a helper that hands its own option on to one included, and the options that carry what the person throwing typed. */
const ASKED = { rollThrow: ["asked"], saveThrow: ["situational"], rollCheckFor: ["extra", "edit"], bashAttempt: ["extra", "edit"], attemptDisarm: ["extra"] };
/** @type {Refusal[]} */
export const THROWS = Object.entries(ASKED).map(([roller, options]) => ({
  selector: `CallExpression:matches([callee.name='${roller}'], [callee.property.name='${roller}']):not(:has(Property[key.name=/^(?:${options.join("|")})$/]))`,
  message: `A throw takes the modifier its thrower typed (.claude/rules/judge-surfaces.md, "Filled in, never fixed"). Ask on the right-click board (scripts/lib/throw-dialog.mjs) and pass the answer to ${roller} as "${options.join('" or "')}"`,
}));

/** The actor sheets about one body or a count of them, whose title bar is the plain one. */
const CONCRETE = new Set(["AcksCharacterSheet", "FollowerCardSheet", "GroupSheet", "TemplateSheet", "VehicleSheet"]);

const SIZED = "A window opens at a size of the style control board, named by an acks-extras-win-- class (styles/lib-parts.css)";
const FRAMED = "The style control board says which windows have a frame (scripts/lib/window-frame.mjs): a window names acks-extras-holder where it holds objects in play, and sets no frame of its own";

/**
 * Refuses a window in the module's look and without its name, which none of the
 * shared parts reach. A rule of its own, so that its record leaves no room for
 * another refusal's finding.
 *
 * @type {import("eslint").Rule.RuleModule}
 */
const windowClass = {
  meta: { type: "problem", schema: [] },
  create: (context) => ({
    'Property[key.name="classes"] > ArrayExpression:has(> Literal[value="acks-ui"]):not(:has(> Literal[value="acks-extras"]))': (/** @type {import("estree").Node} */ node) => {
      context.report({ node, message: 'A window of the module names "acks-extras" beside "acks-ui": styles/lib-parts.css dresses its buttons and tick boxes by the pair' });
    },
    'Property[key.name="window"] > ObjectExpression:not(:has(> Property[key.name="positioned"])) > Property:matches([key.name=/^(?:frame|minimizable)$/], [key.name="resizable"][value.value=false])': (/** @type {import("estree").Node} */ node) => {
      context.report({ node, message: FRAMED });
    },
    'Property[key.name="actions"] > ObjectExpression > Property:matches([key.name=/^(?:close|tab|toggleControls)$/], [key.value=/^(?:close|tab|toggleControls)$/])': (/** @type {import("estree").Node} */ node) => {
      context.report({ node, message: "Foundry answers a press named close, tab or toggleControls itself, on the whole window, and never calls a handler of that name: name the action otherwise" });
    },
    'PropertyDefinition[key.name="DEFAULT_OPTIONS"]:has(Property[key.name="submitOnChange"][value.value=true])': (/** @type {import("estree").Node} */ node) => {
      const names = /classes: \[(?<names>[^\]]*)\]/u.exec(context.sourceCode.getText(node))?.groups?.["names"] ?? "";
      if (!/acks-extras|MODULE_ID/u.test(names)) context.report({ node, message: 'A form sent on change names a class of the module, "acks-extras": the shared part that keeps a press across its redraw goes by it (scripts/lib/press-safe-change.mjs)' });
    },
    ':matches(CallExpression[callee.property.name="addEventListener"][arguments.0.value="change"], CallExpression[callee.name="writeOnChange"]) :matches(CallExpression[callee.property.name=/^(?:replaceChildren|replaceWith)$/], AssignmentExpression[left.property.name="innerHTML"])': (/** @type {import("estree").Node} */ node) => {
      if (context.sourceCode.getAncestors(node).some((each) => each.type === "CallExpression" && each.callee.type === "Identifier" && each.callee.name === "calm")) return;
      context.report({ node, message: "What a change draws by hand waits for the press that left the field, or that press is lost: const calm = afterPress(root), then calm(() => the redraw) (scripts/lib/press-safe-change.mjs)" });
    },
    'ClassBody > MethodDefinition[key.name="_renderFrame"]': (/** @type {import("estree").Node} */ node) => {
      context.report({ node, message: FRAMED });
    },
    // A window the first refusal names is not named for its size too.
    'Property[key.name="position"] > ObjectExpression > Property[key.name=/^(?:width|height)$/] > Literal[value>0]': (/** @type {import("estree").Node} */ node) => {
      const [, win] = context.sourceCode.getAncestors(node).filter((each) => each.type === "ObjectExpression").toReversed();
      const names = /classes: \[(?<names>[^\]]*)\]/u.exec(context.sourceCode.getText(win))?.groups?.["names"];
      if (names?.includes('"acks-ui"') && !names.includes('"acks-extras"')) return;
      context.report({ node, message: `${SIZED}, never in px of its own` });
    },
    'ClassBody:not(:has(> PropertyDefinition[key.name="TAB_GROUPS"])) > PropertyDefinition[key.name="TABS"] Property[key.name="tabs"] > ArrayExpression[elements.length>7]': (/** @type {import("estree").Node} */ node) => {
      context.report({ node, message: "A sheet with eight or more tabs groups them down the side: name its TAB_GROUPS and extend TabGroupsMixin (scripts/lib/tab-groups.mjs)" });
    },
    "ClassDeclaration": (/** @type {import("estree").ClassDeclaration} */ node) => {
      if (!node.superClass || !context.sourceCode.getText(node.superClass).includes("ActorSheetV2") || CONCRETE.has(node.id.name) || context.sourceCode.getText(node).includes("abstractHead(")) return;
      context.report({ node: node.id, message: "An actor that stands for no single body has the thick title bar and its scene: spread abstractHead (scripts/lib/scene-art.mjs) into the context, or name the sheet in CONCRETE" });
    },
    'PropertyDefinition[key.name="PARTS"] > ObjectExpression': (/** @type {import("estree").ObjectExpression} */ node) => {
      const text = context.sourceCode.getText();
      const tabs = node.properties.findIndex((part) => /^(?:tabs|nav):/u.test(context.sourceCode.getText(part)));
      // The parts of each mode of a window that has modes: a part no mode draws with the tabs stands over none.
      const modes = [...(/static MODE_PARTS = \{(?<modes>[^}]*)\}/u.exec(text)?.groups?.["modes"] ?? "").matchAll(/\[(?<parts>[^\]]*)\]/gu)].map(({ groups }) => groups?.["parts"] ?? "");
      for (const part of node.properties.slice(0, Math.max(tabs, 0))) {
        const drawn = modes.filter((parts) => parts.includes(`"${/^\w+/u.exec(context.sourceCode.getText(part))?.[0] ?? ""}"`));
        if (drawn.length && drawn.every((parts) => !/"(?:tabs|nav)"/u.test(parts))) continue;
        const written = /template: [`"](?:\$\{(?<folder>\w+)\})?(?<file>[^`"]*)/u.exec(context.sourceCode.getText(part))?.groups ?? {};
        const root = new RegExp(`const ${written["folder"] ?? ""} = \`(?<root>[^\`]*)\``, "u").exec(text)?.groups?.["root"] ?? "";
        if (overTabs(root + (written["file"] ?? ""))) continue;
        context.report({ node: part, message: "Only the picture, the name and the figures of play stand over a window's tabs: draw the head with templates/lib/window-head.hbs, and put the rest on the tab it belongs to" });
      }
    },
    'ClassBody:not(:has(> PropertyDefinition[key.name="TAB_GROUPS"])) > PropertyDefinition[key.name="TABS"] Property[key.name="tabs"][value.type="CallExpression"]': (/** @type {import("estree").Node} */ node) => {
      context.report({ node, message: "A list of tabs built by code can't be counted here: write it out, or name its TAB_GROUPS" });
    },
    "Literal[value=/^acks-extras-win--(?!(?:slim|prompt|form|board|sheet|wide|low|tall)$)/]": (/** @type {import("estree").Node} */ node) => {
      context.report({ node, message: `${SIZED}, and it holds no such size` });
    },
  }),
};

const WORDS = "Words a reader sees live in lang/en.json alone. Name a key and localize it";
const SENTENCE = String.raw`[value=/^[A-Z][a-z]+(?:[ .,]|$)/]`;
/** @type {Refusal[]} */
const SPOKEN = [
  { selector: `Property[key.name=/^(?:title|hint|placeholder|tooltip)$/] > Literal.value${SENTENCE}`, message: WORDS },
  { selector: String.raw`TemplateElement[value.raw=/<(?:p|li|h[1-6]|b|strong|em|label|button|span|th|td)(?: [^>]*)?>\s*[A-Z][a-z]+ [a-z]/]`, message: WORDS },
];
/** @type {Refusal[]} In the importer a label is also what a printed row is matched by, so it is held elsewhere. */
const LANGUAGE = [...SPOKEN, { selector: `Property[key.name='label'] > Literal.value${SENTENCE}`, message: WORDS }];

const PRINTED = "What the page said is kept under cookbook.read as the import read it, and only the importer writes it. An edit goes in the document's own field";
/** @type {Refusal[]} */
const READ_RECORD = [
  { selector: "CallExpression[callee.property.name=/^(?:un)?setFlag$/] > Literal.arguments[value=/^cookbook\\.read/]", message: PRINTED },
  { selector: "Property[key.name='cookbook'] > ObjectExpression.value > Property[key.name='read']", message: PRINTED },
  { selector: "Property > Literal.key[value=/cookbook\\.read/]", message: PRINTED },
  { selector: "Property[computed=true] > TemplateLiteral.key:has(TemplateElement[value.raw=/cookbook\\.read/])", message: PRINTED },
  { selector: "AssignmentExpression > MemberExpression.left[property.name='read'][object.property.name='cookbook']", message: PRINTED },
];

const DRAWN = "While a client draws a move, a token's own x, y and rotation run through the animation, so a hook on the move reads the place being left. Read settled(token) or storedPosition(token) from scripts/lib/token-centre.mjs";
const MOVING = "/^(?:x|y|rotation)$/";
const TOKEN = "/^(?:token|tokenDoc)$/";
/** @type {Refusal[]} */
const DRAWN_PLACE = [
  { selector: `MemberExpression[computed=false][property.name=${MOVING}][object.name=${TOKEN}]`, message: DRAWN },
  { selector: `VariableDeclarator[init.name=${TOKEN}] > ObjectPattern.id > Property[key.name=${MOVING}]`, message: DRAWN },
];

const PRINTED_DICE = "Dice a book prints arrive through the importer (.claude/rules/ip-doctrine.md). The system's own throws are d20, d100 and 2d6, and its creature's stock dice stand in scripts/lib/stock-dice.mjs";
const DICE = String.raw`/^(?!(?:1d20x?|1d100|2d6)$)\d+d\d+(?: ?[-+*\/] ?[\dd]+)*$/`;
/** @type {Refusal[]} A `locate` is the words a page is found by, never thrown. */
const TYPED_DICE = [
  { selector: `Literal[value=${DICE}]:not(Property[key.name='locate'] > Literal)`, message: PRINTED_DICE },
  { selector: `TemplateElement[value.raw=${DICE}]`, message: PRINTED_DICE },
];

const RUNG_HOST = "wireRungs calls its window back: hand it `this`, from a class with rungCite, rungWrite and rungRedraw (scripts/lib/rung-view.mjs)";
/** @type {Refusal[]} */
const RUNG_WINDOWS = [
  { selector: "CallExpression[callee.name='wireRungs']:not([arguments.0.type='ThisExpression'])", message: RUNG_HOST },
  ...["rungCite", "rungWrite", "rungRedraw"].map((name) => ({ selector: `ClassBody:has(CallExpression[callee.name='wireRungs']):not(:has(> MethodDefinition[key.name='${name}']))`, message: RUNG_HOST })),
];

const DOCUMENTS = "A field that picks a document is a socket, never a drop down (scripts/lib/select-socket.mjs). Give its option the document's uuid: `uuid` in an option object, `data-uuid` in markup";
/** Core locks a reader's form at the end of its own render pass: what a window opens again before that is over stays locked. */
const RENDER_PASS = [{
  selector: 'ExpressionStatement > :matches(CallExpression, ChainExpression) > MemberExpression[object.type="Super"][property.name="_onRender"], ExpressionStatement > ChainExpression > CallExpression > MemberExpression[object.type="Super"][property.name="_onRender"]',
  message: "Await super._onRender: core locks a reader's form at the end of its own pass, after what is done before it.",
}];
/** @type {Refusal[]} */
const DROP_DOWNS = [
  { selector: "ObjectExpression:has(> Property[key.name='value'][value.property.name=/^_?id$/]):has(> Property[key.name='label'][value.property.name='name']):not(:has(> Property[key.name='uuid']))", message: DOCUMENTS },
  { selector: "TemplateLiteral[quasis.0.value.raw=/<option [^>]*value=.$/]:not(:has(> TemplateElement[value.raw=/data-uuid=/])):matches(:has(> MemberExpression[property.name=/^_?id$/]), :has(> CallExpression[arguments.0.property.name=/^_?id$/])):matches(:has(> MemberExpression[property.name='name']), :has(> CallExpression[arguments.0.property.name='name']))", message: DOCUMENTS },
];

const MOVED = "A walk moves no window by code: a user presses its title bar or drags it (`pressTitle`, `dragTitle` in tools/e2e/helpers.mjs), and a window nobody can reach is the module's fault";
// `bringToFront` on a browser page of its own is Playwright's, and stands outside what runs in the page. A walk that tests a window's sizes says so with a disable line.
/** @type {Refusal[]} */
const MOVED_WINDOWS = [
  { selector: "CallExpression[callee.property.name='setPosition']", message: MOVED },
  { selector: "CallExpression[callee.property.name=/^(?:evaluate|evaluateAll|evaluateHandle|waitForFunction|addInitScript)$/] CallExpression[callee.property.name='bringToFront']", message: MOVED },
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
    plugins: { "import-x": importX, "no-unsanitized": noUnsanitized, "own": { rules: { automations, "cold-tables": coldTables, "errata-named": errataNamed, "icon-names": iconNames, "market-lists": marketLists, "notice-words": noticeWords, "one-owner": oneOwner, "pointer-resolves": pointerResolves, "window-class": windowClass } }, regexp },
    languageOptions: { globals: readable(globals.shared) },
    settings: { "import-x/resolver-next": [createNodeResolver()] },
    rules: {
      ...regexp.configs["flat/recommended"].rules,
      "no-warning-comments": ["error", { terms: ["todo", "fixme"], location: "start" }],
      "own/errata-named": "error",
      "own/pointer-resolves": "error",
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
  { files: ["scripts/**/*.mjs"], languageOptions: { globals: readable(globals.scripts) }, rules: { "no-restricted-syntax": ["error", ...REALMS, ...THROWS, ...DRAWN_PLACE, ...READ_RECORD, ...SHELVES, ...NOTICES, ...LANGUAGE, ...PARKED, ...RENDER_PASS, ...RUNG_WINDOWS, ...DROP_DOWNS, ...TYPED_DICE] } },
  { files: ["scripts/**/*.mjs"], rules: { "own/automations": "error", "own/cold-tables": "error", "own/icon-names": "error", "own/market-lists": "error", "own/notice-words": "error", "own/one-owner": "error", "own/window-class": "error" } },
  { files: ["scripts/lib/notify.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...THROWS, ...DRAWN_PLACE, ...READ_RECORD, ...SHELVES, ...LANGUAGE, ...PARKED, ...RENDER_PASS, ...RUNG_WINDOWS, ...DROP_DOWNS, ...TYPED_DICE] } },
  // The library itself, and two whose actions await `loadLibrary` before each read.
  { files: ["scripts/lib/library.mjs", "scripts/classes/template-packages.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...THROWS, ...DRAWN_PLACE, ...READ_RECORD, ...NOTICES, ...LANGUAGE, ...PARKED, ...RENDER_PASS, ...RUNG_WINDOWS, ...DROP_DOWNS, ...TYPED_DICE] } },
  { files: ["scripts/lib/stock-dice.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...THROWS, ...DRAWN_PLACE, ...READ_RECORD, ...SHELVES, ...NOTICES, ...LANGUAGE, ...PARKED, ...RENDER_PASS, ...RUNG_WINDOWS, ...DROP_DOWNS] } },
  { files: ["scripts/importer/**/*.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...THROWS, ...DRAWN_PLACE, ...NOTICES, ...SPOKEN, ...PARKED, ...RENDER_PASS, ...RUNG_WINDOWS, ...DROP_DOWNS, ...TYPED_DICE, ...MAP_READERS, ...BOOK_ROLES] } },
  // A book's own folder, and the registry that declares the ids.
  { files: ["scripts/importer/books/**/*.mjs", "scripts/lib/books.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...THROWS, ...DRAWN_PLACE, ...NOTICES, ...SPOKEN, ...PARKED, ...RENDER_PASS, ...RUNG_WINDOWS, ...DROP_DOWNS, ...TYPED_DICE, ...MAP_READERS] } },
  // The table catalog's data files (`scripts/lib/rules/catalog.mjs` builds the codecs from them).
  { files: ["scripts/lib/rules/catalog/**/*.mjs"], rules: { "no-restricted-syntax": ["error", ...REALMS, ...THROWS, ...DRAWN_PLACE, ...READ_RECORD, ...SHELVES, ...NOTICES, ...LANGUAGE, ...PARKED, ...RENDER_PASS, ...RUNG_WINDOWS, ...DROP_DOWNS, ...TYPED_DICE, ...CATALOG] } },
  { files: ["tools/**/*.mjs", ".claude/**/*.mjs"], rules: { "no-restricted-syntax": ["error", COMPUTED] } },
  { files: ["tools/e2e/**/*.mjs"], rules: { "no-restricted-syntax": ["error", COMPUTED, ...MOVED_WINDOWS] } },
  { files: ["tools/importer/compile-cookbook.mjs"], rules: { "no-restricted-syntax": ["error", COMPUTED, ...BOOK_ROLES] } },
  { files: ["tools/**/*.mjs", ".claude/**/*.mjs", "analysis/*.mjs"], languageOptions: { globals: readable(globals.tools) } },
  ...folders,
];
