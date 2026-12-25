/**
 * Validate's i18n check (§6), apart from the rest so it runs in seconds:
 * every ACKS-family key referenced in scripts/, templates/, ruledata/ and
 * tools/ exists in lang/en.json, and Foundry loses none of that file's keys
 * when it expands them. `validate.mjs` calls `checkLangKeys` as its
 * section 6; run alone, the check a land's gate reaches minutes in answers in
 * seconds. A change here runs tools/toolchain-tests/test-validate.mjs.
 *
 * Usage:  npm run validate:lang     (exit 1 on any failure)
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

/**
 * The family's lang-key prefix. Section 6 and validate's namespacing check
 * (7a) read it from here, so the keys one checks are the keys the other
 * admits.
 */
export const LANG_FAMILY = "ACKS-";

function walk(dir, cb) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, cb);
    else cb(full);
  }
}

// The file a relative import specifier names, or null for a bare or absolute
// one — those are not this module's files to walk.
function resolveSpecifier(fromFile, specifier) {
  if (!specifier.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const candidate of [base, `${base}.mjs`, `${base}.js`, path.join(base, "index.mjs")]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** @typedef {{[key: string]: unknown}} Tree */

/**
 * Every string of a lang file by its dotted path, in file order.
 * @param {Tree} tree
 * @param {string} [prefix]
 * @returns {[string, unknown][]}
 */
const leaves = (tree, prefix = "") => Object.entries(tree).flatMap(([k, v]) =>
  (v && typeof v === "object" ? leaves(/** @type {Tree} */ (v), `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));

/**
 * A lang file as Foundry's `expandObject` reads it: dotted keys open into blocks in file order, and a later
 * block of the same name replaces what stands there.
 * @param {Tree} tree
 * @returns {Tree}
 */
function expanded(tree) {
  /** @type {Tree} */
  const out = {};
  for (const [key, value] of Object.entries(tree)) {
    const parts = key.split(".");
    const last = /** @type {string} */ (parts.pop());
    /** @type {Tree | null} */
    let at = out;
    for (const part of parts) {
      if (at) at[part] ??= {};
      const next = at?.[part];
      at = next && typeof next === "object" ? /** @type {Tree} */ (next) : null;
    }
    if (at) at[last] = value && typeof value === "object" ? expanded(/** @type {Tree} */ (value)) : value;
  }
  return out;
}

/**
 * The keys whose text Foundry never shows, because a later entry of the file replaces it.
 * @param {Tree} tree
 * @returns {string[]}
 */
function lostKeys(tree) {
  const kept = new Map(leaves(expanded(tree)));
  return leaves(tree).filter(([key, value]) => kept.get(key) !== value).map(([key]) => key);
}

/**
 * Check every family key the module's sources reference against
 * `<root>/lang/en.json`, reporting each miss through `fail(file, message)`
 * and printing the count of keys checked.
 *
 * @param {string} root
 * @param {(file: string, message: string) => void} fail
 */
export function checkLangKeys(root, fail) {
  const rel = (full) => path.relative(root, full).replaceAll(path.sep, "/");
  const lang = /** @type {Tree} */ (JSON.parse(fs.readFileSync(path.join(root, "lang", "en.json"), "utf8")));
  const langKeys = leaves(lang).map(([key]) => key);
  const lost = lostKeys(lang);
  if (lost.length) fail("lang/en.json", `Foundry drops ${lost.length} key(s) a later entry replaces; put a dotted key after its root's block, or inside it: ${lost.join(", ")}`);
  /* Any ACKS-family lang root, not just this module's own. A merged module
   * carries the roots of everything folded into it (ACKS-EQUIPMENT.*,
   * ACKS-HENCHMEN.*, ...), and those roots stay put — re-prefixing thousands
   * of keys to match the new id buys nothing and risks collisions.
   *
   * This MUST stay in step with validate's 7a. Keyed to the module id it would
   * match none of a merged module's keys, so `referenced` would come back
   * empty and this check would print OK having checked nothing. */
  const keyRe = new RegExp(`${LANG_FAMILY}[A-Z0-9]+\\.[A-Za-z0-9._-]+`, "g");

  /* Most code names its lang root through a constant — `${LANG_PREFIX}.ui.x`,
   * the shape the scaffold itself seeds — so a scanner that only reads quoted
   * literals sees NO keys in such a repo and prints OK having checked nothing.
   * Resolving the interpolation is what makes this check cover the family's
   * own idiom. Resolution is per file: local `const NAME = "…"` plus named
   * imports followed through relative specifiers. It can never be a repo-wide
   * name→value map — one merged module legitimately declares several different
   * LANG_PREFIX constants (ACKS-LIB, ACKS-LOCATION, …), and flattening them
   * would attribute keys to the wrong root. */
  const CONST_RE = /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(["'`])([^"'`\\\n]*)\2/g;
  const IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  const INTERP_RE = /\$\{\s*([A-Z_$][\w$]*)\s*\}/gi;
  /* The same root, one indirection further out: a factory handed a lang root
   * returns a bound localizer, and every `loc("some.key")` after it names a key
   * no literal scan can see. Matched on shape, not on the helper's name — a
   * value that reaches a factory as a lang root and comes back callable with
   * dotted strings IS a localizer, whatever the repo calls it. */
  const BINDER_RE = /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*[A-Za-z_$][\w$]*\s*\(\s*(?:(["'`])([^"'`\\\n]*)\2|([A-Za-z_$][\w$]*))\s*\)/g;
  /* Only a value shaped like a lang root (or a dot-path under one) is ever
   * substituted, so an unrelated `${…}` can never be rewritten into something
   * that merely looks like a key — including this file's own LANG_FAMILY,
   * which is scanned like any other source. */
  const LANG_ROOT_RE = new RegExp(`^${LANG_FAMILY}[A-Z0-9]+(?:\\.[A-Za-z0-9._-]+)?$`);
  /* An i18n call whose key STARTS with an interpolation this pass could not
   * resolve is a key the check cannot see at all. That silence is the defect
   * — it reads as "no problems found" — so it fails instead. Only a root named
   * by something constant-shaped counts: a generic factory interpolating its
   * own `prefix` parameter is unknowable by construction, and its call sites
   * are reached through the binder pass rather than here. */
  const OPAQUE_I18N_RE = /\bi18n\s*\.\s*(?:localize|format|has)\(\s*`\$\{([^}`]*)\}/g;
  const CONSTANTISH = /[A-Z][A-Z0-9_]{2,}/;

  const files = [];
  for (const dir of ["scripts", "templates", "ruledata", "tools"]) {
    walk(path.join(root, dir), (full) => {
      if (/\.(mjs|hbs|json)$/.test(full)) files.push(full);
    });
  }
  const sources = new Map(files.map((full) => [full, fs.readFileSync(full, "utf8")]));

  const substitute = (text, scope) =>
    text.replaceAll(INTERP_RE, (whole, name) => {
      const value = scope.get(name);
      return value !== undefined && LANG_ROOT_RE.test(value) ? value : whole;
    });

  // Module-level string constants per file, plus the named-import edges that
  // carry them between files.
  const constsOf = new Map();
  const importsOf = new Map();
  for (const full of files) {
    if (!full.endsWith(".mjs")) continue;
    const local = new Map();
    for (const m of sources.get(full).matchAll(CONST_RE)) local.set(m[1], m[3]);
    constsOf.set(full, local);
    const edges = [];
    for (const m of sources.get(full).matchAll(IMPORT_RE)) {
      const source = resolveSpecifier(full, m[2]);
      if (!constsOf.has(source) && !files.includes(source)) continue;
      for (const specifier of m[1].split(",")) {
        const [imported, alias] = specifier.trim().split(/\s+as\s+/, 2);
        if (imported) edges.push({ source, imported, local: alias ?? imported });
      }
    }
    importsOf.set(full, edges);
  }
  const scopeFor = (full) => {
    const scope = new Map(constsOf.get(full));
    for (const edge of importsOf.get(full) ?? []) {
      const value = constsOf.get(edge.source)?.get(edge.imported);
      if (value !== undefined) scope.set(edge.local, value);
    }
    return scope;
  };
  /* A root composed from another constant — `const SUB = `${LANG_PREFIX}.ui`` —
   * only resolves once the constant it chains off has, and that one usually
   * arrives by import. So the fixed point runs across ALL files rather than
   * within each: resolving one file's constants can unblock another's. */
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const [full, local] of constsOf) {
      const scope = scopeFor(full);
      for (const [name, value] of local) {
        const next = substitute(value, scope);
        if (next !== value) (local.set(name, next), (changed = true));
      }
    }
    if (!changed) break;
  }

  /* referenced: key -> truncated. `truncated` stays true only while EVERY
   * capture of the key was cut short — at a `${…}` interpolation or a trailing
   * dot (a concat prefix; a whole key never ends in a dot) — or sat unquoted
   * in prose (a comment naming a key family). Those get the dynamic-family
   * tolerance: any longer sibling satisfies them. One capture of the whole key
   * inside quotes pins it exact for good — an exact literal must match an
   * exact key, because prefix tolerance lets a deleted `foo` hide behind its
   * own `fooHint`, and roughly a tenth of a real repo's keys are strict
   * prefixes of a sibling under the foo/fooHint labelling convention. */
  const referenced = new Map();
  /* The files each key is captured in, those that pinned it exact first, so a
   * failure names where to look. */
  const where = new Map();
  const literal = new Set(); // what a quoted-literal-only scan would have seen
  const QUOTE_RE = /["'`]/;
  /* A quoted WHOLE literal handed to something that names itself a prefix —
   * `static LOCALIZATION_PREFIXES = ["…"]`, `labelPrefix: "…"` — is a prefix
   * by API contract, not a key, and keeps the dynamic-family tolerance. So is
   * the first argument of lib's `countKey(base, n)`, which appends the plural
   * category to it. */
  const PREFIX_CTX_RE = /(?:prefix(?:es)?\s*[:=]\s*\[?|\bcountKey\()\s*$/i;
  const addRef = (key, truncated, full) => {
    referenced.set(key, (referenced.get(key) ?? true) && truncated);
    const seen = where.get(key) ?? { exact: new Set(), cut: new Set() };
    (truncated ? seen.cut : seen.exact).add(rel(full));
    where.set(key, seen);
  };
  const collectLiteral = (text) => {
    for (const match of text.matchAll(keyRe)) literal.add(match[0].replace(/[.,]$/, ""));
  };
  const collectRefs = (text, full) => {
    for (const match of text.matchAll(keyRe)) {
      const key = match[0].replace(/[.,]$/, "");
      const truncated
        = key !== match[0]
          || text.startsWith("${", match.index + match[0].length)
          || !QUOTE_RE.test(text[match.index - 1] ?? "")
          || PREFIX_CTX_RE.test(text.slice(Math.max(0, match.index - 64), match.index - 1));
      addRef(key, truncated, full);
    }
  };
  for (const full of files) {
    collectLiteral(sources.get(full));
    if (!full.endsWith(".mjs")) {
      collectRefs(sources.get(full), full);
      continue;
    }
    const scope = scopeFor(full);
    const resolved = substitute(sources.get(full), scope);
    collectRefs(resolved, full);
    for (const m of resolved.matchAll(OPAQUE_I18N_RE)) {
      if (!CONSTANTISH.test(m[1])) continue;
      fail(rel(full), `i18n key starts with unresolvable \${${m[1]}} — declare the root as a module-level string const so this check can read the key`);
    }
    for (const m of resolved.matchAll(BINDER_RE)) {
      const root = m[3] ?? scope.get(m[4]);
      if (root === undefined || !LANG_ROOT_RE.test(root)) continue;
      const callRe = new RegExp(`\\b${m[1]}\\(\\s*(["'\`])([A-Za-z0-9._-]+)\\1`, "g");
      for (const call of resolved.matchAll(callRe)) addRef(`${root}.${call[2]}`, false, full);
    }
  }
  // One file holds a language's strings: a second one for the same language would hide keys from every check that reads the first.
  /** @type {unknown} */
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "module.json"), "utf8"));
  const { languages: named = [] } = /** @type {{languages?: Array<{lang: string, path: string}>}} */ (manifest);
  for (const { lang: code, path: file } of named.filter((entry, i) => named.findIndex((other) => other.lang === entry.lang) !== i)) {
    fail("module.json", `languages names a second file for "${code}" (${file}); a language's strings stay in its one file`);
  }
  const langKeySet = new Set(langKeys);
  for (const [key, truncated] of referenced) {
    // Dynamic families: code builds `PREFIX.${value}` — the captured prefix is
    // fine as long as some real key extends it. Only a TRUNCATED capture gets
    // that tolerance; an exact literal reference demands the exact key.
    if (truncated ? langKeys.some((k) => k.startsWith(key)) : langKeySet.has(key)) continue;
    const sibling = truncated ? undefined : langKeys.find((k) => k !== key && k.startsWith(`${key}.`)) ?? langKeys.find((k) => k !== key && k.startsWith(key));
    const files = [...new Set([...where.get(key).exact, ...where.get(key).cut])];
    /* A sibling one dot down means the reference is a ROOT that was read as a
     * key: a root written whole in quotes, or bound to a name this check does
     * not read as a prefix, is held to the exact key. */
    const asRoot = sibling?.startsWith(`${key}.`)
      ? `; if it is a root, hold it in a const whose name ends in PREFIX (const X_PREFIX = \`\${LANG_PREFIX}.x\`) and hand that on, makeLoc(X_PREFIX) included`
      : "";
    fail(
      "lang/en.json",
      `missing key referenced in code: ${key}, in ${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}${
        sibling ? ` (a longer sibling "${sibling}" exists, but an exact literal reference requires the exact key${asRoot})` : ""}`,
    );
  }
  /* Always report the count. A silent OK cannot distinguish "found no problems"
   * from "found no keys", and it was the second that let a missing key ship. */
  const recovered = referenced.size - literal.size;
  console.log(
    `validate: i18n checked ${referenced.size} referenced key${referenced.size === 1 ? "" : "s"} `
    + `across ${files.length} file${files.length === 1 ? "" : "s"}${
      recovered > 0 ? ` (${recovered} invisible to a quoted-literal scan: constant roots and bound localizers)` : ""
    } against ${langKeys.length} in lang/en.json`,
  );
  const familyKeys = langKeys.filter((k) => k.startsWith(LANG_FAMILY));
  if (familyKeys.length && !referenced.size) {
    console.warn(`WARN lang/en.json: ${familyKeys.length} ${LANG_FAMILY}* keys defined but not one is referenced in code — this check verified nothing`);
  }
}

if (process.argv[1] && url.pathToFileURL(path.resolve(process.argv[1])).href.toLowerCase() === import.meta.url.toLowerCase()) {
  const root = path.dirname(path.dirname(url.fileURLToPath(import.meta.url)));
  const moduleFile = path.join(root, "module.json");
  const id = fs.existsSync(moduleFile) ? JSON.parse(fs.readFileSync(moduleFile, "utf8")).id : undefined;
  if (!id || !fs.existsSync(path.join(root, "lang", "en.json"))) {
    console.log("validate: i18n skipped — no module id or no lang/en.json");
    process.exit(0);
  }
  let failed = false;
  checkLangKeys(root, (file, message) => {
    console.error(`FAIL ${file}: ${message}`);
    failed = true;
  });
  process.exit(failed ? 1 : 0);
}
