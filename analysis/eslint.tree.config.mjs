// @ts-check
/**
 * The names check, over every file whatever the change writes: an identifier
 * nothing binds, and an import of a name or a file that is not there. Either
 * is legal to `node --check` and throws only in a running world.
 *
 * No finding is recorded or waived: `gate.mjs` passes no suppressions file and
 * has inline comments ignored. `globals.json` names what the browser, Foundry
 * and Node supply beyond the language, and an entry is never a way to quiet a finding.
 */
import { createNodeResolver, importX } from "eslint-plugin-import-x";
import globals from "./globals.json" with { type: "json" };

/**
 * Globals a file may read and not write.
 *
 * @param {string[]} names
 * @returns {Record<string, "readonly">}
 */
const readable = (names) => Object.fromEntries(names.map((name) => [name, "readonly"]));

export default [
  // A workflow script's body is a function's: its `return` stands at the top level.
  { ignores: ["**/*.workflow.mjs"] },
  {
    files: ["**/*.mjs"],
    plugins: { "import-x": importX },
    languageOptions: { globals: readable(globals.shared) },
    settings: { "import-x/resolver-next": [createNodeResolver()] },
    rules: {
      "no-undef": ["error", { typeof: true }],
      "import-x/default": "error",
      "import-x/export": "error",
      "import-x/named": "error",
      "import-x/namespace": ["error", { allowComputed: true }],
      // A path from the site's root is a URL a page loads, and no file of that path exists.
      "import-x/no-unresolved": ["error", { ignore: ["^/"] }],
    },
  },
  { files: ["scripts/**/*.mjs"], languageOptions: { globals: readable(globals.scripts) } },
  { files: ["tools/**/*.mjs", ".claude/**/*.mjs", "analysis/*.mjs"], languageOptions: { globals: readable(globals.tools) } },
];
