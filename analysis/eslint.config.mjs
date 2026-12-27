// @ts-check
/**
 * The lint and style rules, as strict as the published sets go: every rule
 * ESLint core has, typescript-eslint's strict and style sets with types, the
 * stylistic set, JSDoc's, SonarJS's, and the Unicorn rules that fix themselves. Its paths are read from the working directory, so
 * it runs from the repository root (`gate.mjs` beside it); from here it matches nothing.
 *
 * A rule is off or loosened here for one of three reasons, named at its group:
 * it contradicts another rule, it contradicts what Foundry makes a module
 * write, or the whole codebase already writes the other style.
 */
import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import jsdoc from "eslint-plugin-jsdoc";
import sonarjs from "eslint-plugin-sonarjs";
import unicorn from "eslint-plugin-unicorn";
import ts from "typescript-eslint";
import { builtKeys } from "./built-keys.mjs";

/** @typedef {import("eslint").Linter.RulesRecord} Rules */

/**
 * The rules of a published set, its parts merged in order.
 *
 * @param {readonly { rules?: Partial<Rules> | undefined }[]} configs
 * @returns {Rules}
 */
const rulesOf = (configs) => {
  /** @type {Rules} */
  const rules = {};
  for (const config of configs) Object.assign(rules, config.rules);
  return rules;
};

const CONTRADICTED = {
  // eslint.tree.config.mjs holds it over every file, with Foundry's globals known.
  "no-undef": "off",
  // no-useless-assignment refuses the starting value this one asks for.
  "init-declarations": "off",
  // no-floating-promises takes `void` as the mark of a promise left on purpose.
  "no-void": ["error", { allowAsStatement: true }],
  // A JSDoc cast stands inside the line it types.
  "no-inline-comments": "off",
  // The type check reads a parameter's type from its use or asks for one; a sentence per parameter is not asked for.
  "jsdoc/require-param": "off",
  "jsdoc/require-param-description": "off",
  "jsdoc/require-returns": "off",
  "jsdoc/require-returns-description": "off",
  "jsdoc/require-property-description": "off",
};

const FOUNDRY = {
  // Document writes to one parent go in order; side by side they race.
  "no-await-in-loop": "off",
  // An action handler is a static function Foundry calls with `this` set to the window; noImplicitThis types it.
  "no-invalid-this": "off",
  "@typescript-eslint/unbound-method": "off",
  "class-methods-use-this": "off",
  "no-underscore-dangle": "off",
  "new-cap": ["error", { capIsNew: false }],
};

const HOUSE = {
  "arrow-body-style": "off",
  "capitalized-comments": "off",
  "curly": ["error", "multi-line"],
  "eqeqeq": ["error", "always", { null: "ignore" }],
  "func-style": ["error", "declaration", { allowArrowFunctions: true }],
  "id-length": "off",
  "no-continue": "off",
  "no-eq-null": "off",
  "no-negated-condition": "off",
  "no-plusplus": "off",
  "no-ternary": "off",
  "no-undefined": "off",
  "one-var": ["error", { initialized: "never" }],
  "prefer-destructuring": "off",
  "sort-imports": "off",
  "sort-keys": "off",
  "sort-vars": "off",
  "@stylistic/multiline-ternary": "off",
  // Lists are packed on a line.
  "@stylistic/list-style": "off",
  "@stylistic/quotes": ["error", "double", { avoidEscape: true, allowTemplateLiterals: "always" }],
  "@stylistic/quote-props": ["error", "consistent-as-needed"],
  "jsdoc/tag-lines": "off",
};

const SONAR = {
  // Each is held here already by a rule of another set.
  "sonarjs/cognitive-complexity": "off",
  "sonarjs/concise-regex": "off",
  "sonarjs/no-control-regex": "off",
  "sonarjs/no-nested-conditional": "off",
  "sonarjs/no-regex-spaces": "off",
  "sonarjs/no-unused-vars": "off",
  "sonarjs/prefer-regexp-exec": "off",
  "sonarjs/super-linear-regex": "off",
  "sonarjs/todo-tag": "off",
  "sonarjs/unused-import": "off",
  // `no-void` above keeps `void` as the mark of a promise left on purpose.
  "sonarjs/void-use": "off",
  // Markup is built from templates inside templates.
  "sonarjs/no-nested-template-literals": "off",
};

/**
 * The Unicorn rules taken: each carries its own fix, and the fix cannot change a result here. The set holds
 * others whose fix does: it reads a creature's `size` as a count, `globalThis.game` as a `game` that is
 * always there, and Foundry's null as undefined.
 */
const UNICORN = [
  "catch-error-name", "consistent-empty-array-spread", "consistent-existence-index-check", "empty-brace-spaces", "escape-case",
  "new-for-builtins", "no-console-spaces", "no-instanceof-builtins", "no-lonely-if", "no-negated-array-predicate",
  "no-unnecessary-array-flat-depth", "no-unnecessary-array-splice-count", "no-unnecessary-slice-end", "no-useless-collection-argument",
  "no-useless-fallback-in-spread", "no-useless-length-check", "no-useless-promise-resolve-reject", "no-zero-fractions",
  "number-literal-case", "numeric-separators-style", "prefer-array-find", "prefer-array-flat-map", "prefer-array-index-of", "prefer-at",
  "prefer-date-now", "prefer-modern-math-apis", "prefer-negative-index", "prefer-node-protocol",
  "prefer-number-properties", "prefer-optional-catch-binding", "prefer-set-has", "prefer-split-limit",
  "prefer-string-replace-all", "prefer-string-slice", "prefer-string-trim-start-end", "prefer-unicode-code-point-escapes",
  "text-encoding-identifier-case", "throw-new-error",
];

const TUNED = {
  "complexity": ["error", 20],
  "max-depth": ["error", 4],
  "max-lines": ["error", 1500],
  "max-lines-per-function": ["error", { max: 100, skipBlankLines: true, skipComments: true }],
  "max-params": ["error", 5],
  "max-statements": ["error", 40],
  "no-console": ["error", { allow: ["warn", "error", "info", "debug"] }],
  "no-magic-numbers": ["error", { ignore: [-1, 0, 1, 2, 10, 100, 1000], ignoreArrayIndexes: true, ignoreDefaultValues: true, enforceConst: true }],
  "no-shadow": ["error", { allow: ["event", "name", "status"] }],
  "no-use-before-define": ["error", { functions: false, classes: false, variables: false }],
  // A property written after an await, on an object the function built (a context, a card), is the rule's known false report; a variable written from a read taken before the await stays an error.
  "require-atomic-updates": ["error", { allowProperties: true }],
  "@typescript-eslint/no-unused-vars": ["error", { args: "after-used", argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true, caughtErrorsIgnorePattern: "^_" }],
  "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true, allowBoolean: true }],
  "@typescript-eslint/ban-ts-comment": ["error", { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true, "minimumDescriptionLength": 10 }],
  "jsdoc/require-jsdoc": ["error", { publicOnly: true, require: { ClassDeclaration: true, FunctionDeclaration: true } }],
};

/** A check's own figures are its data, and it runs long. */
const CHECKS = { "no-magic-numbers": "off", "max-lines-per-function": "off", "max-statements": "off", "max-lines": "off", "complexity": "off", "no-console": "off" };

export default [
  { ignores: ["**/vendor/**", "**/node_modules/**"] },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  {
    files: ["**/*.mjs"],
    plugins: { "@typescript-eslint": ts.plugin, "@stylistic": stylistic, jsdoc, sonarjs, unicorn },
    languageOptions: { parser: ts.parser, parserOptions: { project: "./tsconfig.json", tsconfigRootDir: import.meta.dirname } },
    rules: {
      ...js.configs.all.rules,
      ...rulesOf(ts.configs.strictTypeChecked),
      ...rulesOf(ts.configs.stylisticTypeChecked),
      ...stylistic.configs.customize({ semi: true, quotes: "double", indent: 2, arrowParens: true, braceStyle: "1tbs" }).rules,
      ...jsdoc.configs["flat/recommended-typescript-flavor-error"].rules,
      ...sonarjs.configs.recommended.rules,
      ...Object.fromEntries(UNICORN.map((rule) => [`unicorn/${rule}`, "error"])),
      ...CONTRADICTED,
      ...FOUNDRY,
      ...HOUSE,
      ...SONAR,
      ...TUNED,
    },
  },
  { files: ["scripts/**/*.mjs", "analysis/*.mjs"], languageOptions: { parserOptions: { project: "./tsconfig.scripts.json", tsconfigRootDir: import.meta.dirname } } },
  { files: ["scripts/**/*.mjs"], plugins: { own: { rules: { "built-keys": builtKeys } } }, rules: { "own/built-keys": "error" } },
  { files: ["tools/**/*.mjs", ".claude/**/*.mjs", "analysis/*.mjs"], rules: { "no-console": "off" } },
  // A rule's limit is the figure it is given.
  { files: ["analysis/eslint.config.mjs"], rules: { "no-magic-numbers": "off" } },
  { files: ["tools/**/test-*.mjs", "tools/e2e/**/*.mjs", "tools/rules-tests/**/*.mjs"], rules: CHECKS },
];
