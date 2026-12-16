// @ts-check
/**
 * Where a book's own importer code may stand, as ESLint's rules over the whole
 * tree: a book's facts in its folder, no folder reading another, and no picture
 * worked out at import. `eslint.tree.config.mjs` takes these in. The ids are the
 * registry's, so a book added to it is held with no edit here.
 */
import { REGISTRY } from "../scripts/importer/books.mjs";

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
 * The import refusals, a block for each set of files. They need `import-x` registered beside them.
 *
 * @type {import("eslint").Linter.Config[]}
 */
export const folders = [
  { files: ["scripts/**/*.mjs"], ignores: [`${BOOKS}/*/**`, `${BOOKS}/index.mjs`], rules: closedTo("./scripts", ids) },
  ...ids.map((id) => ({ files: [`${BOOKS}/${id}/**/*.mjs`], rules: closedTo(`./${BOOKS}/${id}`, ids.filter((other) => other !== id)) })),
];
