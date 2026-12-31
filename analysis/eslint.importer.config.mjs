// @ts-check
/**
 * Where a book's own importer code may stand, as ESLint's rules over the whole
 * tree: a book's facts in its folder, no folder reading another, and no picture
 * worked out at import. The order of the feature folders is held here too, since
 * one rule takes both. `eslint.tree.config.mjs` takes these in. The ids are the
 * registry's, so a book added to it is held with no edit here.
 */
import { REGISTRY } from "../scripts/lib/books.mjs";
import FOLDER_ORDER from "./folder-order.json" with { type: "json" };

/** @typedef {{ selector: string, message: string }} Refusal */

const BOOKS = "scripts/importer/books";
const ids = Object.keys(REGISTRY);
const ID = `/^(?:${ids.join("|")})$/`;
/** A `.book` on either side of a comparison, its chain optional or its name quoted. */
const COMPARED = ["left", "right"].flatMap((side) => [`[${side}.property.name='book']`, `[${side}.property.value='book']`, `[${side}.expression.property.name='book']`]).join(", ");

const ROLE = "A book's id is named outside its folder. Put the book's code in scripts/importer/books/<id>/";
/**
 * A book's id used as a book: a `book:` value, or what a `.book` is compared with. Never the bare word, which is also a form field.
 *
 * @type {Refusal[]}
 */
export const BOOK_ROLES = [
  { selector: `Property[computed=false][shorthand=false]:matches([key.name='book'], [key.value='book']) > Literal.value[value=${ID}]`, message: ROLE },
  { selector: `Property[computed=false][shorthand=false]:matches([key.name='book'], [key.value='book']) > TemplateLiteral.value[expressions.length=0][quasis.0.value.cooked=${ID}]`, message: ROLE },
  { selector: `BinaryExpression[operator=/^[!=]==?$/]:matches(${COMPARED}) > Literal[value=${ID}]`, message: ROLE },
  { selector: `SwitchStatement:matches([discriminant.property.name='book'], [discriminant.expression.property.name='book']) > SwitchCase > Literal.test[value=${ID}]`, message: ROLE },
];

const READER = "What a picture shows is worked out in tools/importer/ and shipped as points the import replays";
/**
 * A picture's pixels read, or a function named for a flood, a component, a morphology pass or a solver.
 *
 * @type {Refusal[]}
 */
export const MAP_READERS = [
  { selector: ":matches(FunctionDeclaration, VariableDeclarator[init.type=/Function/])[id.name=/flood|component|morph|dilat|erod|skelet|(?<!re)solve/i]", message: READER },
  { selector: "MemberExpression[computed=false][property.name='getImageData']", message: READER },
];

/**
 * The computed import, which no tool can follow: knip calls what it loads unused.
 *
 * @type {Refusal}
 */
export const COMPUTED = { selector: "ImportExpression[source.type!='Literal']", message: "An import whose path is computed can reach any file. Name the file" };

const OTHER_GAME = "Code for another game's books stays on its parked branch";
/**
 * Another game's ids, and the computed import that could reach its files.
 *
 * @type {Refusal[]}
 */
export const PARKED = [
  { selector: String.raw`Literal[value=/^ose(?:\.|$)|^kind\.ose(?:Monster|Location)$/]`, message: OTHER_GAME },
  { selector: String.raw`TemplateElement[value.cooked=/^ose(?:\.|$)|^kind\.ose(?:Monster|Location)$/]`, message: OTHER_GAME },
  COMPUTED,
];

/**
 * Refuse an import from any of these books' folders.
 *
 * @param {string} target the folder the refusal holds in
 * @param {string[]} books
 * @returns {import("eslint").Linter.RulesRecord}
 */
const closedTo = (target, books) => ({ "import-x/no-restricted-paths": ["error", { zones: [{ target, from: books.map((id) => `./${BOOKS}/${id}`), message: "Only scripts/importer/books/index.mjs imports a book's folder" }] }] });

/**
 * The feature folders in order, `lib` first, and the files of a later folder that one still reads. A row goes when its import is turned round, and none is added.
 *
 * @type {{ order: string[], stillRead: Record<string, Record<string, string[]>> }}
 */
const { order, stillRead } = FOLDER_ORDER;

/** A folder reads itself and the ones before it, so no two come to import each other. */
const ordered = order.flatMap((folder, i) => order.slice(i + 1).map((later) => ({
  target: `./scripts/${folder}`,
  from: `./scripts/${later}`,
  except: stillRead[folder]?.[later] ?? [],
  message: `scripts/${folder} comes before scripts/${later} (analysis/folder-order.json). Move what both use to scripts/lib`,
})));

/**
 * The importer is loaded when a Judge asks for it, so the rest of the module reads what it stored and never its code.
 *
 * @type {import("eslint").Linter.RulesRecord}
 */
const closedToImporter = { "import-x/no-restricted-paths": ["error", { zones: [{ target: "./scripts", from: "./scripts/importer", message: "Only scripts/importer-stub/loader.mjs loads the importer. Move what both sides use to scripts/lib or the feature" }, ...ordered] }] };

/**
 * The import refusals, a block for each set of files. They need `import-x` registered beside them.
 *
 * @type {import("eslint").Linter.Config[]}
 */
export const folders = [
  { files: ["scripts/**/*.mjs"], ignores: [`${BOOKS}/*/**`, `${BOOKS}/index.mjs`], rules: closedTo("./scripts", ids) },
  { files: ["scripts/**/*.mjs"], ignores: ["scripts/importer/**", "scripts/importer-stub/loader.mjs"], rules: closedToImporter },
  ...ids.map((id) => ({ files: [`${BOOKS}/${id}/**/*.mjs`], rules: closedTo(`./${BOOKS}/${id}`, ids.filter((other) => other !== id)) })),
];
