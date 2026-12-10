/**
 * Canonical pre-release validation for ACKS module repos. A change here runs
 * tools/toolchain-tests/test-validate.mjs. Pure-logic module tests belong in
 * tools/test-logic.mjs (run via `npm test`); a module that needs an extra
 * check to run as PART of validation (e.g. an IP-safety lint) drops a
 * tools/validate-extra.mjs — this validator auto-runs it (section 11), so
 * `npm run validate` stays the single canonical entry point everywhere.
 *
 * Checks (each section skips cleanly when the dir/file doesn't exist):
 *   1. JS syntax (node --check) of every .mjs under scripts/ and tools/.
 *   2. Handlebars compilation of every .hbs under templates/ (parse errors
 *      otherwise only surface at render time inside Foundry).
 *   2b. Handlebars helpers: every helper a template calls is one Foundry core
 *      registers (a list captured from a live server, versioned beside it) or
 *      one this module registers in scripts/. Compilation resolves no helper
 *      names, so a call to anything else compiles, passes every mocked test,
 *      and throws "Missing helper" on the window's first render.
 *   3. JSON validity: module.json, package.json, lang/*.json, ruledata/**
 *      (which must carry an `id`), packs/_source/**.
 *   4. Pack-source invariants: 16-char alphanumeric _id, _key ending in _id,
 *      no duplicate _id within a pack.
 *   5. module.json invariants: a version of three or four dot-separated
 *      numbers with no leading zero and no fourth part of 0 (the shape Foundry
 *      can order; the release preflight owns the date rules),
 *      compatibility.minimum present,
 *      declared esmodules/scripts/styles/languages/packs paths exist (checked
 *      CASE-SENSITIVELY against the real directory entries, since existsSync
 *      follows the local filesystem's case rules and NTFS lets a mismatch
 *      pass locally that case-sensitive CI rejects), every
 *      relationships.requires entry carries a reason and
 *      compatibility.minimum, manifest/download point at
 *      releases/latest/download.
 *   6. i18n: every ACKS-family key referenced in scripts/templates/ruledata/
 *      tools exists in lang/en.json. Roots written as `${LANG_PREFIX}.x` are
 *      resolved from module-level string constants, following named imports;
 *      a root that stays unresolvable fails. A reference captured WHOLE (a
 *      quoted literal) must match a key exactly; only a reference truncated
 *      at an interpolation (`PREFIX.${value}`) is dynamic-suffix tolerant —
 *      exact literals shielded by a longer sibling (foo passing because
 *      fooHint exists) are the miss this distinction exists to catch. The
 *      count of keys actually checked is always printed.
 *   6b. Foreign lang keys: every quoted `ACKS.` (system) or Foundry-core-root
 *      lang key in scripts/ and templates/ is listed in
 *      tools/foreign-lang-keys.json, which is checked against the installed
 *      core lang and the system's release tag where those can be read.
 *   7. Namespacing (one form per registry, no legacy exceptions — the
 *      2026-07-15 migration brought every module into conformance):
 *      globalThis exposures, custom hooks, and Handlebars helpers start with
 *      the camelCased module id; lang keys with "<ID-UPPERCASED>."
 *      (Foundry-owned roots like TYPES.* allowlisted); top-level CSS classes
 *      with the module id; top-level pack _ids with the mandatory
 *      module.json `flags.<id>.idPrefix` short key. Global, hook and helper
 *      names are read where they are written — a global or hook name through
 *      the consts, object members and imports that carry it — and one that
 *      cannot be read fails; a hook call may state why with `hook-ok: <reason>`.
 *   8. The window contract: every window a module opens stays reachable,
 *      resizable, and legible at the user's chosen type size, and behaves when
 *      two copies of it are open at once — scroll-contract membership, dead
 *      scroll retention, a type size the size knob can't reach, interactive
 *      content nested inside <summary>, a <label> no runtime pass could ever
 *      rescue, and a literal id= that collides the moment a second copy of the
 *      sheet is open.
 *   9. Legacy update keys: Foundry 14 retires the `-=key` (forced deletion)
 *      and `==key` (forced replacement) spellings of an update key and logs a
 *      compatibility warning for each one written. A string or template
 *      literal that spells one fails where it is written, and where nothing
 *      written beside it says what becomes of it, in scripts/ and in the
 *      command of every script macro under packs/_source; one that only
 *      tests, compares or looks the key up passes, and either failure may
 *      state why with `legacy-key-ok: <reason>`.
 *   9b. The retired `{ value, max }` item quantity: an object literal of that
 *      shape as a `quantity` value, a `.value` or `.max` read off a `quantity`,
 *      or a `quantity.value` / `quantity.max` path string, in scripts/ and
 *      tools/ (the unit suites and tools/e2e included), where core now keeps
 *      a plain whole number. Any of them may state why with
 *      `quantity-shape-ok: <reason>`.
 *   10. IP leak scan (tools/ip-scan.mjs): local-only rules extracts, extraction
 *      pipeline state, and publisher attribution inside data files. Not run
 *      when ACKS_IP_SCAN_VERDICT is exactly `clean`, the verdict the release
 *      workflow's own tree scan passes in.
 *   11. Optional module-owned tools/validate-extra.mjs — run last if present;
 *      a non-zero exit fails validation.
 *
 * Usage:  npm run validate
 */
import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import url from "node:url";
import Handlebars from "handlebars";

const ROOT = path.dirname(path.dirname(url.fileURLToPath(import.meta.url)));

/* Namespacing is enforced at the FAMILY level, not the module level (sections
 * 6, 7a, 7d). The job of these prefixes is to keep the family clear of core
 * Foundry and of the `acks` system; "acks-" does that completely. Pinning them
 * to the module id would additionally have prevented one acks-* module from
 * colliding with another — which stopped being a risk when the family merged
 * into single modules, and which in exchange would force every folded-in
 * feature's lang keys and CSS classes to be re-prefixed for no visible gain.
 * Feature-level roots (ACKS-EQUIPMENT.*, .acks-henchmen-row) stay as authored
 * and remain collision-proof by construction.
 *
 * 7b (pack _id prefix) and 7c (globals/hooks/helpers) are deliberately NOT
 * relaxed: 7b costs nothing since every existing prefix already starts "acks",
 * and 7c is what forbids a compat-alias global. */
const LANG_FAMILY = "ACKS-";
const CSS_FAMILY = "acks-";

let failed = false;
const fail = (file, message) => {
  console.error(`FAIL ${file}: ${message}`);
  failed = true;
};
const rel = (full) => path.relative(ROOT, full).replaceAll(path.sep, "/");

/* fs.existsSync follows the local filesystem's case rules — NTFS and APFS are
 * case-insensitive, so a declared path whose case mismatches the repo passes
 * on a dev machine and fails on case-sensitive CI. Verify each segment against
 * the parent directory's real entries instead. */
function existsExact(relPath) {
  let dir = ROOT;
  for (const segment of String(relPath).split(/[\\/]/)) {
    if (!segment || segment === ".") continue;
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return false;
    }
    if (!entries.includes(segment)) return false;
    dir = path.join(dir, segment);
  }
  return true;
}

/* null when relPath exists with exactly this case; otherwise the reason —
 * naming the case mismatch when the path exists only under different casing. */
function pathProblem(relPath) {
  if (existsExact(relPath)) return null;
  return fs.existsSync(path.join(ROOT, relPath))
    ? "exists only under a different case — case-sensitive CI will not find it"
    : "does not exist";
}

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

/* The IP scan (§10) and the module's own validator (§11) are processes of
 * their own that read what the checks here read and write none of it. Both
 * are started now and run beside those checks; what each printed is shown at
 * its place below, whole, and its exit status counted there. The IP scan is
 * not started at all when the caller already holds a clean verdict on this
 * tree: only the exact string `clean` in ACKS_IP_SCAN_VERDICT stands it down. */
function runApart(script) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (text) => (output += text));
    }
    child.on("error", (err) => resolve({ status: null, output: `${output}${err.message}\n` }));
    child.on("close", (status) => resolve({ status, output }));
  });
}
const ipScan = path.join(ROOT, "tools", "ip-scan.mjs");
const extraValidator = path.join(ROOT, "tools", "validate-extra.mjs");
const scanStandsDown = process.env.ACKS_IP_SCAN_VERDICT === "clean";
const scanning = fs.existsSync(ipScan) && !scanStandsDown ? runApart(ipScan) : null;
const validatingExtra = fs.existsSync(extraValidator) ? runApart(extraValidator) : null;

/* 1. JS syntax of every script/tool module. Each file is checked by a node of
 *    its own, several at a time, and a failure is reported in the order the
 *    files were walked, whichever check ended first. */
{
  const modules = [];
  for (const dir of ["scripts", "tools"]) {
    walk(path.join(ROOT, dir), (full) => {
      if (full.endsWith(".mjs")) modules.push(full);
    });
  }
  const problems = new Array(modules.length).fill(null);
  const check = (full) =>
    new Promise((resolve) => {
      execFile(process.execPath, ["--check", full], (err, _stdout, stderr) => {
        resolve(err ? String(stderr || err.message).trim().split("\n")[0] : null);
      });
    });
  let next = 0;
  const worker = async () => {
    while (next < modules.length) {
      const n = next++;
      problems[n] = await check(modules[n]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, os.availableParallelism(), modules.length) }, worker));
  modules.forEach((full, n) => {
    if (problems[n] !== null) fail(rel(full), problems[n]);
  });
}

/* 2. Handlebars templates precompile. */
walk(path.join(ROOT, "templates"), (full) => {
  if (!full.endsWith(".hbs")) return;
  try {
    Handlebars.precompile(fs.readFileSync(full, "utf8"));
  } catch (err) {
    fail(rel(full), err.message.split("\n").slice(0, 2).join(" "));
  }
});

/* 2b. Every helper a template CALLS is registered by something that runs:
 *    Foundry core, or this module's own scripts/. A call is what Handlebars'
 *    compiler treats as one — a block, or a mustache or sub-expression given
 *    arguments — on a path that is one plain name: not a block param, not an
 *    @data variable. So a bare {{name}} (a property lookup) is never flagged,
 *    and a path such as this.format or a.b given arguments — a function held
 *    on the render context, which only a render can see — is counted and left
 *    alone.
 *
 *    A block with NO arguments is flagged like any other call. Handlebars runs
 *    it as a section over the context property of that name until a system or
 *    module registers a helper under that name, which then takes the block
 *    over, silently.
 *
 *    The game system's helpers are on neither list: a call to one fails as
 *    unknown, and its escape says whose helper it is. The template side is a
 *    parse (the handlebars package's own parser); the registration side is a
 *    source-text match (readHelperRegistrations). Escape:
 *    `{{!-- helper-ok: <reason> --}}` on or just above the call. */

/* The helpers Foundry core registers before any system or module loads:
 * Handlebars' built-ins, HandlebarsIntl's, and foundry.applications.handlebars
 * initialize()'s. Captured with Object.keys(Handlebars.helpers) on a live
 * server's /join page, the one page whose registry holds core and nothing
 * else (a world page adds the system's and every active module's). One build's
 * snapshot — a helper a later build drops keeps passing here and throws there,
 * so it is recaptured whenever `compatibility.verified` is raised (TOOLCHAIN
 * §5). */
const FOUNDRY_CORE_HELPERS = {
  version: "14.367",
  names: new Set([
    "and", "blockHelperMissing", "checked", "concat", "disabled", "each", "editor", "eq",
    "filePicker", "formField", "formGroup", "formInput", "formatDate", "formatHTMLMessage",
    "formatMessage", "formatNumber", "formatRelative", "formatTime", "gt", "gte", "helperMissing",
    "if", "ifThen", "intl", "intlDate", "intlGet", "intlHTMLMessage", "intlMessage", "intlNumber",
    "intlTime", "localize", "log", "lookup", "lt", "lte", "ne", "not", "numberFormat",
    "numberInput", "object", "or", "radioBoxes", "rangePicker", "selectOptions", "timeSince",
    "unless", "with",
  ]),
};

/* A JavaScript tokenizer just deep enough to read what a module registers and
 * exposes: comments, strings, regex literals and the text of template literals
 * are consumed whole, so a name mentioned inside one is never read as code. A
 * template with ${} holes is a `template` token holding the text before its
 * first hole, then each hole's own tokens, each followed by a `templateMiddle`
 * or `templateTail` token holding the text after it.
 *
 * Whether a `/` opens a regex is decided from the token before it. It opens
 * one at the start of the source or of a hole, after punctuation other than
 * `)`, `]`, `}`, `x++` and `x--`, after a word in REGEX_AFTER_WORD that is not
 * a property name, and after the `)` closing the head of an `if`, `while`,
 * `for` or `with`. Everywhere else it divides, which misreads a statement
 * that opens with a regex straight after a block's `}`. A `/` read as opening
 * a regex that meets a line end before its closing `/` is division instead,
 * so a misjudged one stays inside its own line. */
const REGEX_AFTER_WORD = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);
const HEAD_WORDS = new Set(["if", "while", "for", "with"]);
const LINE_END = /[\n\r\p{Zl}\p{Zp}]/u;
function tokenizeJs(src) {
  const tokens = [];
  const holes = []; // open ${} holes: brace depth inside each
  const parens = []; // open parentheses: whether each opens an if/while/for/with head
  let headClose = -1; // the index of the last `)` that closed such a head
  let i = 0;
  // Advances through template-literal text; "hole" when it stops at a `${`.
  const templateText = () => {
    while (i < src.length) {
      if (src[i] === "\\") i += 2;
      else if (src[i] === "`") return (i++, "end");
      else if (src[i] === "$" && src[i + 1] === "{") return ((i += 2), "hole");
      else i++;
    }
    return "end";
  };
  const regexMayStart = () => {
    const k = tokens.length - 1;
    const prev = tokens[k];
    if (!prev || prev.type === "template" || prev.type === "templateMiddle") return true;
    if (prev.type === "ident") return REGEX_AFTER_WORD.has(prev.value) && !punctAt(tokens, k - 1, ".");
    if (prev.type !== "punct") return false;
    if (prev.value === ")") return k === headClose;
    if (prev.value === "]" || prev.value === "}") return false;
    if (prev.value !== "+" && prev.value !== "-") return true;
    // A run of `+` or `-` pairs off from its start, so an even run ends in
    // `++` or `--` and an odd one in an operator: `a+++/x/` is `a++ + /x/`.
    let run = 1;
    while (src[prev.start - run] === prev.value) run++;
    return run % 2 === 1;
  };
  // The index past the flags of the regex opening at i, or -1 when a line ends
  // before its closing `/`.
  const regexEnd = () => {
    let inClass = false;
    for (let j = i + 1; j < src.length && !LINE_END.test(src[j]); j++) {
      if (src[j] === "\\" && !LINE_END.test(src[j + 1] ?? "")) j++;
      else if (src[j] === "[") inClass = true;
      else if (src[j] === "]") inClass = false;
      else if (src[j] === "/" && !inClass) {
        for (j++; /[a-z]/i.test(src[j] ?? ""); j++);
        return j;
      }
    }
    return -1;
  };
  while (i < src.length) {
    const c = src[i];
    const start = i;
    let end;
    if (/\s/.test(c)) i++;
    else if (c === "/" && src[i + 1] === "/") i = src.indexOf("\n", i) < 0 ? src.length : src.indexOf("\n", i);
    else if (c === "/" && src[i + 1] === "*") i = src.indexOf("*/", i + 2) < 0 ? src.length : src.indexOf("*/", i + 2) + 2;
    else if (c === '"' || c === "'") {
      let value = "";
      for (i++; i < src.length && src[i] !== c && src[i] !== "\n"; i++) value += src[i] === "\\" ? src[++i] : src[i];
      i++;
      tokens.push({ type: "string", value, start });
    } else if (c === "`") {
      i++;
      const textStart = i;
      if (templateText() === "hole") {
        holes.push(0);
        tokens.push({ type: "template", value: src.slice(textStart, i - 2), start });
      } else tokens.push({ type: "string", value: src.slice(textStart, i - 1), start });
    } else if (c === "}" && holes.length && holes[holes.length - 1] === 0) {
      holes.pop();
      i++;
      const textStart = i;
      const hole = templateText() === "hole";
      if (hole) holes.push(0);
      tokens.push({ type: hole ? "templateMiddle" : "templateTail", value: src.slice(textStart, i - (hole ? 2 : 1)), start });
    } else if (c === "/" && regexMayStart() && (end = regexEnd()) >= 0) {
      i = end;
      tokens.push({ type: "regex", value: null, start });
    } else if (/[A-Za-z_$]/.test(c)) {
      while (/[\w$]/.test(src[i] ?? "")) i++;
      tokens.push({ type: "ident", value: src.slice(start, i), start });
    } else if (/\d/.test(c)) {
      while (/[\w.]/.test(src[i] ?? "")) i++;
      tokens.push({ type: "number", value: src.slice(start, i), start });
    } else if (src.startsWith("...", i)) {
      i += 3;
      tokens.push({ type: "punct", value: "...", start });
    } else {
      if (holes.length && c === "{") holes[holes.length - 1]++;
      if (holes.length && c === "}") holes[holes.length - 1]--;
      if (c === "(") {
        const word = tokens[tokens.length - 1];
        parens.push(word?.type === "ident" && HEAD_WORDS.has(word.value) && !punctAt(tokens, tokens.length - 2, "."));
      } else if (c === ")" && parens.pop()) headClose = tokens.length;
      i++;
      tokens.push({ type: "punct", value: c, start });
    }
  }
  return tokens;
}

function punctAt(tokens, k, value) {
  return tokens[k]?.type === "punct" && tokens[k].value === value;
}

// The keys of the object literal opening at tokens[open], the index of its
// closing brace, and for each key its token index and the token range
// [from, to) of its value — the key itself for a shorthand. Null when a key is
// not literal: a spread or a computed [key] names nothing readable.
function objectLiteralKeys(tokens, open) {
  const keys = [];
  const values = [];
  let depth = 1;
  let expectKey = true;
  const endValue = (k) => {
    if (values.length) values[values.length - 1].to = k;
  };
  for (let k = open + 1; k < tokens.length; k++) {
    const tk = tokens[k];
    const p = tk.type === "punct" ? tk.value : null;
    if (depth === 1 && expectKey) {
      if (p === "}") return { keys, values, end: k };
      // `async foo() {}`, `get foo() {}`, `*foo() {}` — unless the word is itself the key.
      const modifier = p === "*" || (tk.type === "ident" && ["async", "get", "set"].includes(tk.value));
      if (modifier && ![":", "(", ",", "}"].includes(tokens[k + 1]?.value)) continue;
      if (!["ident", "string", "number"].includes(tk.type)) return null;
      keys.push(tk.value);
      values.push({ key: k, from: punctAt(tokens, k + 1, ":") ? k + 2 : k, to: k + 1 });
      expectKey = false;
      continue;
    }
    if (p === "(" || p === "[" || p === "{") depth++;
    else if (p === ")" || p === "]" || p === "}") {
      if (--depth === 0) {
        endValue(k);
        return { keys, values, end: k };
      }
    } else if (p === "," && depth === 1) {
      endValue(k);
      expectKey = true;
    }
  }
  return null;
}

/**
 * Helper names a module's source registers: `registerHelper("name", fn)` and
 * `registerHelper({ name: fn, other() {} })`, or either argument held in a
 * same-file `const`/`let`/`var`. A SOURCE-TEXT match, not a parse — it reads
 * what a registration SAYS, never whether it runs. `unreadable` holds the
 * offset of every call whose names it cannot read (a parameter, an import, an
 * interpolated name, a spread), so a template calling one of those helpers
 * fails as unknown and the report can say why.
 * @returns {{ names: string[], unreadable: number[] }}
 */
function readHelperRegistrations(src) {
  const tokens = tokenizeJs(src);
  const names = [];
  const unreadable = [];
  const punct = (k, value) => tokens[k]?.type === "punct" && tokens[k].value === value;
  // Same-file bindings a registration may name instead of a literal.
  const bindings = new Map();
  for (let k = 0; k + 3 < tokens.length; k++) {
    if (tokens[k].type !== "ident" || !["const", "let", "var"].includes(tokens[k].value)) continue;
    if (tokens[k + 1].type === "ident" && punct(k + 2, "=")) bindings.set(tokens[k + 1].value, k + 3);
  }
  // A value is only the name it looks like when nothing continues the
  // expression after it: `"acks" + suffix` is not the helper "acks". At the
  // call itself the argument must end at `,` or `)`.
  const complete = (k, atCall) =>
    atCall ? punct(k, ",") || punct(k, ")") : !(tokens[k]?.type === "punct" && "+-*/%.[(?|&<>=".includes(tokens[k].value));
  const readArgument = (at, atCall) => {
    const arg = tokens[at];
    if (arg?.type === "string") return complete(at + 1, atCall) ? [arg.value] : null;
    if (punct(at, "{")) {
      const literal = objectLiteralKeys(tokens, at);
      return literal && complete(literal.end + 1, atCall) ? literal.keys : null;
    }
    if (arg?.type === "ident" && bindings.has(arg.value) && complete(at + 1, atCall)) {
      const bound = bindings.get(arg.value);
      bindings.delete(arg.value); // a binding naming itself is read once, never looped on
      const read = readArgument(bound, false);
      bindings.set(arg.value, bound);
      return read;
    }
    return null;
  };
  for (let t = 0; t < tokens.length; t++) {
    if (tokens[t].type !== "ident" || tokens[t].value !== "registerHelper") continue;
    if (tokens[t - 1]?.value === "function") continue; // a definition, not a call
    let open = t + 1;
    if (tokens[open]?.value === "?" && tokens[open + 1]?.value === ".") open += 2;
    if (tokens[open]?.value !== "(") continue;
    // A method or function DEFINITION is a parameter list followed by a body.
    let close = open;
    for (let depth = 0; close < tokens.length; close++) {
      if (punct(close, "(") || punct(close, "[") || punct(close, "{")) depth++;
      else if ((punct(close, ")") || punct(close, "]") || punct(close, "}")) && --depth === 0) break;
    }
    if (punct(close + 1, "{")) continue;
    const read = readArgument(open + 1, true);
    if (read) names.push(...read);
    else unreadable.push(tokens[t].start);
  }
  return { names, unreadable };
}

/* Every registerHelper call in scripts/ (.mjs and .js), read once: 2b checks
 * what templates call against these names, 7c checks each name against the
 * module namespace. Both read this one list, so they never disagree about what
 * counts as a registration. One entry per file that registers anything;
 * `unreadable` holds the line of each call whose names cannot be read. */
const HELPER_REGISTRATIONS = [];
walk(path.join(ROOT, "scripts"), (full) => {
  if (!/\.m?js$/.test(full)) return;
  const src = fs.readFileSync(full, "utf8");
  const { names, unreadable } = readHelperRegistrations(src);
  if (!names.length && !unreadable.length) return;
  const lineAt = (index) => src.slice(0, index).split("\n").length;
  HELPER_REGISTRATIONS.push({ file: rel(full), names, unreadable: unreadable.map(lineAt) });
});

{
  const registered = new Set(HELPER_REGISTRATIONS.flatMap((entry) => entry.names));
  const unreadable = HELPER_REGISTRATIONS.flatMap((entry) => entry.unreadable.map((line) => `${entry.file}:${line}`));
  for (const where of unreadable) {
    console.warn(`WARN ${where}: registerHelper call whose helper name this check cannot read — pass it a string literal, an object literal of helpers, or a same-file const holding one; until then a template calling that helper fails as unknown`);
  }
  const unreadableNote = unreadable.length
    ? ` (${unreadable.length} registerHelper call${unreadable.length === 1 ? "" : "s"} in scripts/ could not be read — see the WARN above)`
    : "";

  let templates = 0;
  let calls = 0;
  let contextCalls = 0;
  const called = new Set();
  walk(path.join(ROOT, "templates"), (full) => {
    if (!full.endsWith(".hbs")) return;
    const source = fs.readFileSync(full, "utf8");
    let ast;
    try {
      ast = Handlebars.parse(source);
    } catch {
      return; // section 2 has already failed this file
    }
    templates++;
    const lines = source.split("\n");
    const escaped = (lineNo) => lines[lineNo - 1]?.includes("helper-ok:") || lines[lineNo - 2]?.includes("helper-ok:");

    const check = (node, blockParams) => {
      const path_ = node.path;
      // A literal in path position (`{{"name" x}}`) is looked up by its text.
      const name = path_.parts ? path_.parts[0] : String(path_.original);
      const plain = !path_.parts || (path_.parts.length === 1 && !path_.depth && !/^\.|this\b/.test(path_.original));
      const positional = node.params?.length ?? 0;
      const hasArgs = node.type === "SubExpression" || positional > 0 || !!node.hash;
      if (path_.data || (plain && blockParams.has(name))) return;
      if (!plain) {
        if (hasArgs) contextCalls++;
        return;
      }
      if (!hasArgs && node.type !== "BlockStatement") return; // a property lookup
      calls++;
      called.add(name);
      if (FOUNDRY_CORE_HELPERS.names.has(name) || registered.has(name)) return;
      const lineNo = node.loc.start.line;
      if (escaped(lineNo)) return;
      const shape = node.type === "SubExpression" ? `(${name} …)` : node.type === "BlockStatement" ? `{{#${name}}}` : `{{${name} …}}`;
      const effect = !hasArgs
        ? `with no arguments Handlebars runs this block as a section over the context property "${name}", and the first system or module to register a helper under that name takes it over, silently. Write {{#if ${name}}}, {{#each ${name}}} or {{#with ${name}}} for a section`
        : positional > 0
          ? `the template compiles and every offline check passes, then its first render throws "Missing helper: ${name}" and the window or card built from it never appears`
          : "with no positional argument a missing helper renders nothing, silently — the call is dead rather than loud";
      fail(
        rel(full),
        `line ${lineNo}: ${shape} calls a helper nothing registers — not Foundry ${FOUNDRY_CORE_HELPERS.version} core, not this module's scripts/ — ${effect}. Use a core helper, register it in scripts/ with Handlebars.registerHelper, or state why not with "{{!-- helper-ok: <reason> --}}"${unreadableNote}`,
      );
    };

    const visit = (node, blockParams) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach((n) => visit(n, blockParams));
      switch (node.type) {
        case "Program":
          return visit(node.body, blockParams);
        case "MustacheStatement":
        case "SubExpression":
        case "BlockStatement":
          check(node, blockParams);
          break;
        case "PartialStatement":
        case "PartialBlockStatement":
          if (node.name?.type === "SubExpression") visit(node.name, blockParams); // {{> (whichPartial) }}
          break;
        case "DecoratorBlock":
        case "Decorator":
          break; // decorators (`{{#*inline}}`) live in their own registry
        default:
          return;
      }
      visit(node.params, blockParams);
      visit(node.hash?.pairs.map((pair) => pair.value), blockParams);
      if (node.program) visit(node.program, new Set([...blockParams, ...(node.program.blockParams ?? [])]));
      if (node.inverse) visit(node.inverse, blockParams);
    };
    visit(ast, new Set());
  });
  if (templates) {
    console.log(
      `validate: helpers checked ${calls} call${calls === 1 ? "" : "s"} to ${called.size} distinct helper${called.size === 1 ? "" : "s"} ` +
        `across ${templates} template${templates === 1 ? "" : "s"}, against Foundry ${FOUNDRY_CORE_HELPERS.version} core (${FOUNDRY_CORE_HELPERS.names.size}) ` +
        `+ ${registered.size} registered in scripts/` +
        (contextCalls ? `; ${contextCalls} call${contextCalls === 1 ? "" : "s"} on a context path (this.x, a.b) left to the render` : ""),
    );
  }
}

/* 3. JSON validity — plus the two silent manifest corruptions (TOOLCHAIN
 * §10n): a UTF-8 BOM (PowerShell's `utf8` writes one; CI's JSON gate rejects
 * it while a BOM-tolerant local parse would not), and the cp1252→UTF-8
 * double-encoding signature (bytes c3 a2 e2 82 ac — valid UTF-8, valid JSON,
 * garbled to every reader; only a byte check catches it). */
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
let module_ = null;
for (const file of ["module.json", "package.json"]) {
  try {
    const bytes = fs.readFileSync(path.join(ROOT, file));
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      fail(file, "starts with a UTF-8 BOM — write JSON via the Edit tool or node, never PowerShell redirection");
    }
    if (bytes.includes(Buffer.from([0xc3, 0xa2, 0xe2, 0x82, 0xac]))) {
      fail(file, "carries the cp1252 double-encoding signature (c3 a2 e2 82 ac) — an em dash became â€”; rewrite from a clean source");
    }
    const parsed = readJson(file);
    if (file === "module.json") module_ = parsed;
  } catch (err) {
    fail(file, err.message);
  }
}
walk(path.join(ROOT, "lang"), (full) => {
  if (!full.endsWith(".json")) return;
  try {
    const lang = JSON.parse(fs.readFileSync(full, "utf8"));
    /* Foundry expands the flat file with expandObject: a key that is BOTH a
     * leaf and a prefix of other keys either silently eats every child (branch
     * first) or throws and drops the module's WHOLE translation file (leaf
     * first). Suffix the label instead (`nounLabel`, `methods.<key>`). */
    const keys = Object.keys(lang).filter((k) => typeof lang[k] === "string");
    const keySet = new Set(Object.keys(lang));
    for (const k of keys) {
      const clash = [...keySet].find((other) => other !== k && other.startsWith(`${k}.`));
      if (clash) fail(rel(full), `key "${k}" is both a value and a prefix of "${clash}" — expandObject collision kills the translation file`);
    }
  } catch (err) {
    fail(rel(full), err.message);
  }
});
walk(path.join(ROOT, "ruledata"), (full) => {
  if (!full.endsWith(".json")) return;
  try {
    const doc = JSON.parse(fs.readFileSync(full, "utf8"));
    if (!doc.id) fail(rel(full), "ruledata document missing `id`");
  } catch (err) {
    fail(rel(full), err.message);
  }
});

/* 3b. Stray C0 control bytes in source. A tool that writes a file through a
 * shell-quoted string can land a real control character where an escape was
 * meant: `\b` inside a JS string literal is BACKSPACE, so a word-boundary regex
 * written that way becomes /…\x08/ and matches nothing, forever. The byte is
 * invisible in every editor and every diff, the file parses, the suite passes,
 * and the rule around it is simply dead. Tab, newline and carriage return are
 * the only control characters source has any business carrying. */
const CONTROL_OK = new Set([9, 10, 13]);
for (const dir of ["scripts", "tools", "templates", "styles", "lang"]) {
  walk(path.join(ROOT, dir), (full) => {
    if (!/\.(mjs|js|json|hbs|css)$/.test(full)) return;
    const text = fs.readFileSync(full, "utf8");
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if ((code >= 32 || CONTROL_OK.has(code)) && code !== 127) continue;
      const line = text.slice(0, i).split("\n").length;
      fail(
        rel(full),
        `line ${line} carries control byte 0x${code.toString(16).padStart(2, "0")} — an escape such as \\b was written as a literal character; whatever rule contains it is dead`,
      );
      return;
    }
  });
}

/* 4. Pack-source document invariants, including embedded documents (items /
 *    effects / results / pages, recursively — items can nest effects).
 *    Foundry's DocumentIdField requires exactly 16 alphanumerics everywhere. */
const ID_RE = /^[A-Za-z0-9]{16}$/;
const EMBEDDED_COLLECTIONS = ["items", "effects", "results", "pages"];
function checkDoc(fileRel, doc, ids, context) {
  if (doc._id !== undefined) {
    if (!ID_RE.test(doc._id)) fail(fileRel, `${context}_id "${doc._id}" is not 16 alphanumerics`);
    if (doc._key !== undefined && !String(doc._key).endsWith(doc._id)) fail(fileRel, `${context}_key does not end with _id`);
    if (ids.has(doc._id)) fail(fileRel, `${context}duplicate _id ${doc._id}`);
    ids.add(doc._id);
  }
  for (const collection of EMBEDDED_COLLECTIONS) {
    if (!Array.isArray(doc[collection])) continue;
    const childIds = new Set(); // same child id under different parents is legal
    for (const child of doc[collection]) {
      if (child && typeof child === "object") checkDoc(fileRel, child, childIds, `${collection}: `);
    }
  }
}
const sourceRoot = path.join(ROOT, "packs", "_source");
if (fs.existsSync(sourceRoot)) {
  for (const packDir of fs.readdirSync(sourceRoot, { withFileTypes: true })) {
    if (!packDir.isDirectory()) continue;
    const ids = new Set();
    walk(path.join(sourceRoot, packDir.name), (full) => {
      if (!full.endsWith(".json")) return;
      let doc;
      try {
        doc = JSON.parse(fs.readFileSync(full, "utf8"));
      } catch (err) {
        fail(rel(full), err.message);
        return;
      }
      checkDoc(rel(full), doc, ids, "");
    });
  }
}

/* 5. module.json invariants. */
if (module_) {
  const m = module_;
  if (!m.id) fail("module.json", "missing id");
  // Only the shape Foundry can order; the date rules belong to the release preflight.
  if (!/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}(\.[1-9]\d*)?$/.test(m.version ?? "")) fail("module.json", `version "${m.version}" is not a version Foundry can order — YYYY.M.D, with an optional .N from 1 for a later release that day, and no leading zeros`);
  if (!m.compatibility?.minimum) fail("module.json", "missing compatibility.minimum");
  for (const field of ["esmodules", "scripts", "styles"]) {
    for (const p of m[field] ?? []) {
      const problem = pathProblem(p);
      if (problem) fail("module.json", `${field} entry "${p}" ${problem}`);
    }
  }
  for (const l of m.languages ?? []) {
    const problem = pathProblem(l.path);
    if (problem) fail("module.json", `language "${l.lang}" path "${l.path}" ${problem}`);
  }
  for (const p of m.packs ?? []) {
    if (existsExact(p.path) || existsExact(`packs/_source/${p.name}`)) continue;
    const caseHit = [p.path, `packs/_source/${p.name}`].find((c) => fs.existsSync(path.join(ROOT, c)));
    fail(
      "module.json",
      caseHit
        ? `declared pack "${p.name}": "${caseHit}" exists only under a different case — case-sensitive CI will not find it`
        : `declared pack "${p.name}" has neither ${p.path} nor packs/_source/${p.name}`
    );
  }
  /* Every relationships.requires entry carries a human reason; third-party
   * entries also carry compatibility.minimum. Intra-family (acks-*) entries are
   * exempt from the minimum by the §3 waiver — sibling modules co-develop at
   * current versions, so a computed floor there is development-tracking noise,
   * not a contract. The count is printed so a green line cannot mean the check
   * read nothing. */
  const requires = m.relationships?.requires ?? [];
  for (const entry of requires) {
    const who = entry.id ?? "(entry without id)";
    if (!entry.id) fail("module.json", "relationships.requires entry is missing its id");
    if (typeof entry.reason !== "string" || !entry.reason.trim()) {
      fail("module.json", `relationships.requires "${who}" is missing its reason`);
    }
    const intraFamily = typeof entry.id === "string" && entry.id.startsWith("acks-");
    if (!intraFamily && !entry.compatibility?.minimum) {
      fail("module.json", `relationships.requires "${who}" is missing compatibility.minimum`);
    }
  }
  console.log(`validate: module.json relationships.requires checked ${requires.length} entr${requires.length === 1 ? "y" : "ies"}`);
  for (const [field, suffix] of [["manifest", "module.json"], ["download", "module.zip"]]) {
    if (m[field] && !m[field].endsWith(`/releases/latest/download/${suffix}`)) {
      fail("module.json", `${field} should end with /releases/latest/download/${suffix}`);
    }
  }
  if (m.id && path.basename(ROOT) !== m.id) {
    console.warn(`WARN module.json: id "${m.id}" does not match directory name "${path.basename(ROOT)}"`);
  }
}

/* 6. Every localization key referenced in code should exist in lang/en.json. */
if (module_?.id && fs.existsSync(path.join(ROOT, "lang", "en.json"))) {
  const lang = readJson("lang/en.json");
  // Support flat and nested key styles by flattening to dot-paths.
  const langKeys = [];
  (function flatten(obj, prefix) {
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object") flatten(v, key);
      else langKeys.push(key);
    }
  })(lang, "");
  /* Any ACKS-family lang root, not just this module's own. A merged module
   * carries the roots of everything folded into it (ACKS-EQUIPMENT.*,
   * ACKS-HENCHMEN.*, ...), and those roots stay put — re-prefixing thousands
   * of keys to match the new id buys nothing and risks collisions.
   *
   * This MUST stay in step with 7a below. Keyed to `module_.id` it would match
   * none of a merged module's keys, so `referenced` would come back empty and
   * this section would print OK having checked nothing. */
  const keyRe = new RegExp(`${LANG_FAMILY}[A-Z0-9]+\\.[A-Za-z0-9._-]+`, "g");

  /* Most code names its lang root through a constant — `${LANG_PREFIX}.ui.x`,
   * the shape the scaffold itself seeds — so a scanner that only reads quoted
   * literals sees NO keys in such a repo and prints OK having checked nothing.
   * Resolving the interpolation is what makes this section cover the family's
   * own idiom. Resolution is per file: local `const NAME = "…"` plus named
   * imports followed through relative specifiers. It can never be a repo-wide
   * name→value map — one merged module legitimately declares several different
   * LANG_PREFIX constants (ACKS-LIB, ACKS-LOCATION, …), and flattening them
   * would attribute keys to the wrong root. */
  const CONST_RE = /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(["'`])([^"'`\\\n]*)\2/g;
  const IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  const INTERP_RE = /\$\{\s*([A-Za-z_$][\w$]*)\s*\}/g;
  /* The same root, one indirection further out: a factory handed a lang root
   * returns a bound localizer, and every `loc("some.key")` after it names a key
   * no literal scan can see. Matched on shape, not on the helper's name — a
   * value that reaches a factory as a lang root and comes back callable with
   * dotted strings IS a localizer, whatever the repo calls it. */
  const BINDER_RE = /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*[A-Za-z_$][\w$]*\s*\(\s*(?:(["'`])([^"'`\\\n]*)\2|([A-Za-z_$][\w$]*))\s*\)/g;
  /* Only a value shaped like a lang root (or a dot-path under one) is ever
   * substituted, so an unrelated `${…}` can never be rewritten into something
   * that merely looks like a key — including this validator's own LANG_FAMILY,
   * which lives one directory below and is scanned like any other source. */
  const LANG_ROOT_RE = new RegExp(`^${LANG_FAMILY}[A-Z0-9]+(?:\\.[A-Za-z0-9._-]+)?$`);
  /* An i18n call whose key STARTS with an interpolation this pass could not
   * resolve is a key the section cannot see at all. That silence is the defect
   * — it reads as "no problems found" — so it fails instead. Only a root named
   * by something constant-shaped counts: a generic factory interpolating its
   * own `prefix` parameter is unknowable by construction, and its call sites
   * are reached through the binder pass rather than here. */
  const OPAQUE_I18N_RE = /\bi18n\s*\.\s*(?:localize|format|has)\(\s*`\$\{([^}`]*)\}/g;
  const CONSTANTISH = /[A-Z][A-Z0-9_]{2,}/;

  const files = [];
  for (const dir of ["scripts", "templates", "ruledata", "tools"]) {
    walk(path.join(ROOT, dir), (full) => {
      if (/[.](mjs|hbs|json)$/.test(full)) files.push(full);
    });
  }
  const sources = new Map(files.map((full) => [full, fs.readFileSync(full, "utf8")]));

  const substitute = (text, scope) =>
    text.replace(INTERP_RE, (whole, name) => {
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
        const [imported, alias] = specifier.trim().split(/\s+as\s+/);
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
  const literal = new Set(); // what a quoted-literal-only scan would have seen
  const QUOTE_RE = /["'`]/;
  /* A quoted WHOLE literal handed to something that names itself a prefix —
   * `static LOCALIZATION_PREFIXES = ["…"]`, `labelPrefix: "…"` — is a prefix
   * by API contract, not a key, and keeps the dynamic-family tolerance. So is
   * the first argument of lib's `countKey(base, n)`, which appends the plural
   * category to it. */
  const PREFIX_CTX_RE = /(?:prefix(?:es)?\s*[:=]\s*\[?|\bcountKey\(\s*)\s*$/i;
  const addRef = (key, truncated) => referenced.set(key, (referenced.get(key) ?? true) && truncated);
  const collectLiteral = (text) => {
    for (const match of text.matchAll(keyRe)) literal.add(match[0].replace(/[.,]$/, ""));
  };
  const collectRefs = (text) => {
    for (const match of text.matchAll(keyRe)) {
      const key = match[0].replace(/[.,]$/, "");
      const truncated =
        key !== match[0] ||
        text.startsWith("${", match.index + match[0].length) ||
        !QUOTE_RE.test(text[match.index - 1] ?? "") ||
        PREFIX_CTX_RE.test(text.slice(Math.max(0, match.index - 64), match.index - 1));
      addRef(key, truncated);
    }
  };
  for (const full of files) {
    collectLiteral(sources.get(full));
    if (!full.endsWith(".mjs")) {
      collectRefs(sources.get(full));
      continue;
    }
    const scope = scopeFor(full);
    const resolved = substitute(sources.get(full), scope);
    collectRefs(resolved);
    for (const m of resolved.matchAll(OPAQUE_I18N_RE)) {
      if (!CONSTANTISH.test(m[1])) continue;
      fail(rel(full), `i18n key starts with unresolvable \${${m[1]}} — declare the root as a module-level string const so this check can read the key`);
    }
    for (const m of resolved.matchAll(BINDER_RE)) {
      const root = m[3] ?? scope.get(m[4]);
      if (root === undefined || !LANG_ROOT_RE.test(root)) continue;
      const callRe = new RegExp(`\\b${m[1]}\\(\\s*(["'\`])([A-Za-z0-9._-]+)\\1`, "g");
      for (const call of resolved.matchAll(callRe)) addRef(`${root}.${call[2]}`, false);
    }
  }
  const langKeySet = new Set(langKeys);
  for (const [key, truncated] of referenced) {
    // Dynamic families: code builds `PREFIX.${value}` — the captured prefix is
    // fine as long as some real key extends it. Only a TRUNCATED capture gets
    // that tolerance; an exact literal reference demands the exact key.
    if (truncated ? langKeys.some((k) => k.startsWith(key)) : langKeySet.has(key)) continue;
    const sibling = truncated ? undefined : langKeys.find((k) => k !== key && k.startsWith(key));
    fail(
      "lang/en.json",
      `missing key referenced in code: ${key}` +
        (sibling ? ` (a longer sibling "${sibling}" exists, but an exact literal reference requires the exact key)` : "")
    );
  }
  /* Always report the count. A silent OK cannot distinguish "found no problems"
   * from "found no keys", and it was the second that let a missing key ship. */
  const recovered = referenced.size - literal.size;
  console.log(
    `validate: i18n checked ${referenced.size} referenced key${referenced.size === 1 ? "" : "s"} ` +
      `across ${files.length} file${files.length === 1 ? "" : "s"}` +
      (recovered > 0 ? ` (${recovered} invisible to a quoted-literal scan: constant roots and bound localizers)` : "") +
      ` against ${langKeys.length} in lang/en.json`
  );
  const familyKeys = langKeys.filter((k) => k.startsWith(LANG_FAMILY));
  if (familyKeys.length && !referenced.size) {
    console.warn(`WARN lang/en.json: ${familyKeys.length} ${LANG_FAMILY}* keys defined but not one is referenced in code — this check verified nothing`);
  }
}

/* 6b. Foreign lang keys. Section 6 reads only this family's own roots. A quoted
 * literal that starts with `ACKS.` (the system's keys) or with a Foundry core
 * root and a dot (`EFFECT.`, `CHAT.`, …) names a key some other package owns,
 * and neither package is installed where this runs: CI has no Foundry and the
 * system repo is private. So the keys are kept as names in
 * tools/foreign-lang-keys.json — { foundry: { build, roots, keys }, acks:
 * { version, keys }, unresolved } — and every such literal in scripts/ and
 * templates/ must be listed there; a miss prints the line to add. `TYPES.` keys
 * this module's own lang/en.json defines are its own. A literal ending in a dot,
 * or cut off at an interpolation, is a prefix: listed as written, satisfied by
 * any key that extends it. `unresolved` holds keys no source defines, tolerated
 * with a warning. Where a source can be read — core's lang from the local
 * install (FOUNDRY_LANG_FILE overrides the path), the system's from the
 * `release-<acks.version>` tag of its repo (CORE_REPO, else the sibling folder of
 * the tree ACKS_MAIN_TREE names, else of this one)
 * — each listed key and root is checked against it; an unreadable source is
 * reported as skipped and never fails. A source-text match, not a parse: a key
 * assembled from pieces is invisible to it. */
{
  const LIST = "tools/foreign-lang-keys.json";
  const flattenLang = (obj, prefix = "", out = new Set()) => {
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object") flattenLang(v, key, out);
      else out.add(key);
    }
    return out;
  };
  const isPrefix = (key, closed) => !closed || key.endsWith(".");
  const defined = (set, key, prefix) => (prefix ? [...set].some((k) => k.startsWith(key)) : set.has(key));

  let list = null;
  if (fs.existsSync(path.join(ROOT, LIST))) {
    try {
      list = readJson(LIST);
    } catch (err) {
      fail(LIST, err.message);
    }
  }
  const foundryRoots = list?.foundry?.roots ?? [];
  const listed = {
    foundry: new Set(list?.foundry?.keys ?? []),
    acks: new Set(list?.acks?.keys ?? []),
    unresolved: new Set(list?.unresolved ?? []),
  };
  const ownLang = fs.existsSync(path.join(ROOT, "lang", "en.json")) ? flattenLang(readJson("lang/en.json")) : new Set();
  const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const refRe = new RegExp(`(?<![.\\w$-])(["'\`])((?:${["ACKS", ...foundryRoots].map(escaped).join("|")})\\.[A-Za-z0-9._-]*)`, "g");

  /* key -> { prefix, at } for each distinct literal, first place written. */
  const found = new Map();
  for (const dir of ["scripts", "templates"]) {
    walk(path.join(ROOT, dir), (full) => {
      if (!/[.](mjs|hbs)$/.test(full)) return;
      const text = fs.readFileSync(full, "utf8");
      for (const m of text.matchAll(refRe)) {
        const key = m[2];
        if (found.has(key)) continue;
        const closed = /["'`]/.test(text[m.index + 1 + key.length] ?? "");
        const prefix = isPrefix(key, closed);
        if (key.startsWith("TYPES.") && defined(ownLang, key, prefix)) continue;
        found.set(key, { prefix, at: `${rel(full)}:${text.slice(0, m.index).split("\n").length}` });
      }
    });
  }

  const warned = [];
  for (const [key, info] of [...found].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const bucket = key.startsWith("ACKS.") ? "acks" : "foundry";
    if (listed[bucket].has(key)) continue;
    if (listed.unresolved.has(key)) {
      warned.push(`${key} (${info.at})`);
      continue;
    }
    fail(LIST, `${info.at} names ${key.startsWith("ACKS.") ? "the system's" : "a Foundry"} lang key not listed — add to ${bucket}.keys: ${JSON.stringify(key)},`);
  }
  for (const entry of warned) console.warn(`WARN ${LIST}: unresolved key referenced, no source defines it: ${entry}`);

  const acksVersion = list?.acks?.version;
  const manifestMin = module_?.relationships?.systems?.find((s) => s.id === "acks")?.compatibility?.minimum;
  if (list && manifestMin && acksVersion !== manifestMin) {
    fail(LIST, `acks.version "${acksVersion}" differs from module.json's acks system minimum "${manifestMin}" — re-read the system's keys at that release and update both`);
  }

  const read = [];
  const skipped = [];
  if (list) {
    const foundryFile = [
      process.env.FOUNDRY_LANG_FILE,
      "C:/Program Files/Foundry Virtual Tabletop/resources/app/public/lang/en.json",
      "/Applications/FoundryVTT.app/Contents/Resources/app/public/lang/en.json",
    ].find((p) => p && fs.existsSync(p));
    let foundryLang = null;
    if (foundryFile) {
      try {
        foundryLang = flattenLang(JSON.parse(fs.readFileSync(foundryFile, "utf8")));
      } catch (err) {
        skipped.push(`foundry (${err.message})`);
      }
    } else skipped.push("foundry (no install found)");
    if (foundryLang) {
      read.push("foundry install lang");
      const rootsSeen = new Set([...foundryLang].map((k) => k.split(".")[0]));
      for (const root of foundryRoots) if (!rootsSeen.has(root)) fail(LIST, `foundry root "${root}" is not in the installed core lang`);
      for (const key of listed.foundry) if (!defined(foundryLang, key, key.endsWith("."))) fail(LIST, `foundry key ${JSON.stringify(key)} is not in the installed core lang`);
    }

    /* A gate runs in a scratch clone, where no sibling folder exists; the gate
     * tools name the tree the clone was made from in ACKS_MAIN_TREE. */
    const coreRepo = process.env.CORE_REPO ?? path.join(process.env.ACKS_MAIN_TREE || ROOT, "..", "foundryvtt-acks-core");
    let systemLang = null;
    if (!acksVersion) skipped.push("system (acks.version unset)");
    else if (!fs.existsSync(coreRepo)) skipped.push(`system (no repo at ${coreRepo})`);
    else {
      const show = spawnSync("git", ["-C", coreRepo, "show", `release-${acksVersion}:src/lang/en.json`], { encoding: "utf8", maxBuffer: 1 << 26 });
      try {
        if (show.status !== 0) throw new Error(`no release-${acksVersion} tag`);
        systemLang = flattenLang(JSON.parse(show.stdout));
      } catch (err) {
        skipped.push(`system (${err.message})`);
      }
    }
    if (systemLang) {
      read.push(`system lang at release-${acksVersion} (${coreRepo})`);
      for (const key of listed.acks) if (!defined(systemLang, key, key.endsWith("."))) fail(LIST, `system key ${JSON.stringify(key)} is not in the system's lang at release-${acksVersion}`);
    }
  }
  console.log(
    `validate: foreign lang keys checked ${found.size} referenced against ${listed.foundry.size} foundry + ${listed.acks.size} system listed in ${LIST}` +
      (list ? `; sources read: ${read.join(", ") || "none"}${skipped.length ? `; source check skipped: ${skipped.join(", ")}` : ""}` : `; ${LIST} absent`)
  );
}

/* Reading a name where a module writes it. 7c checks the names of what a module
 * exposes on globalThis and the hooks it fires, and modules name both through
 * constants: an object of hook names published on the module's API (TOOLCHAIN
 * §5b), imported wherever a hook fires and often built from a NAMESPACE const.
 * So a name is read from source text, never by running anything, through
 * every shape that hands a string along unchanged — a string or template
 * literal, a const, an object member, a named import or re-export, either arm
 * of a conditional. A call, an operator or a parameter ends the reading. */

/* The module-level surface of one source file: each `const` declared outside
 * every block and parameter list, what the file imports and exports, and every
 * name it binds any other way. A name bound any other way may be shadowed where
 * it is used, so it is never read: a parameter sharing a module const's name
 * reads as the parameter it is. Cached per file. */
const JS_MODULES = new Map();
const CONTROL_WORDS = new Set(["if", "for", "while", "switch", "with"]);
function jsModule(full) {
  if (JS_MODULES.has(full)) return JS_MODULES.get(full);
  let src;
  try {
    src = fs.readFileSync(full, "utf8");
  } catch {
    JS_MODULES.set(full, null);
    return null;
  }
  const t = tokenizeJs(src);
  const mod = { file: full, src, tokens: t, consts: new Map(), imports: new Map(), exports: new Map(), reexports: new Map(), stars: [], bound: new Set() };
  JS_MODULES.set(full, mod);
  const fileAt = (k) => (t[k]?.type === "string" ? resolveSpecifier(full, t[k].value) : null);
  let depth = 0;
  // Each name a parameter list or destructuring pattern binds: every
  // identifier but a key before `:`, with default values skipped.
  const bindAll = (from, to) => {
    for (let k = from; k < to; k++) {
      if (t[k].type === "ident" && !punctAt(t, k + 1, ":") && !punctAt(t, k - 1, ".")) mod.bound.add(t[k].value);
      else if (punctAt(t, k, "=") && !arrowAt(t, k)) k = Math.min(expressionEnd(t, k + 1), to) - 1;
    }
  };
  const declare = (k) => {
    const exported = t[k - 1]?.value === "export";
    for (let j = k + 1; ; j++) {
      let name = null;
      if (t[j]?.type === "ident") name = t[j++].value;
      else if (punctAt(t, j, "{") || punctAt(t, j, "[")) {
        const close = closerOf(t, j);
        bindAll(j + 1, close);
        j = close + 1;
      } else return;
      const init = punctAt(t, j, "=") && !punctAt(t, j + 1, "=") ? j + 1 : -1;
      if (name !== null) {
        if (t[k].value === "const" && depth === 0 && init >= 0) mod.consts.set(name, init);
        else mod.bound.add(name);
        if (exported) mod.exports.set(name, name);
      }
      if (init >= 0) j = expressionEnd(t, init);
      if (!punctAt(t, j, ",")) return;
    }
  };
  // `{ a, b as c }` of an import or export clause: [name, local] pairs, where
  // `name` is the imported or exported one.
  const clause = (open, close, importing) => {
    const pairs = [];
    for (let e = open + 1; e < close; e++) {
      if (t[e].type !== "ident" && t[e].type !== "string") continue;
      const aliased = t[e + 1]?.value === "as";
      pairs.push(importing ? [t[e].value, aliased ? t[e + 2]?.value : t[e].value] : [aliased ? t[e + 2]?.value : t[e].value, t[e].value]);
      if (aliased) e += 2;
    }
    return pairs;
  };
  for (let k = 0; k < t.length; k++) {
    const tk = t[k];
    if (tk.type === "punct") {
      // A parameter list is a group a body or an arrow follows, unless a
      // control keyword owns it; `catch (err) {` binds like one.
      if (tk.value === "(") {
        const close = closerOf(t, k);
        const owner = t[k - 1];
        if ((punctAt(t, close + 1, "{") || arrowAt(t, close + 1)) && !(owner?.type === "ident" && CONTROL_WORDS.has(owner.value))) bindAll(k + 1, close);
      }
      if ("([{".includes(tk.value)) depth++;
      else if (")]}".includes(tk.value)) depth--;
      continue;
    }
    if (tk.type !== "ident" || punctAt(t, k - 1, ".")) continue;
    if (arrowAt(t, k + 1)) mod.bound.add(tk.value);
    else if (["const", "let", "var"].includes(tk.value)) declare(k);
    else if (depth === 0 && tk.value === "import" && !punctAt(t, k + 1, "(") && !punctAt(t, k + 1, ".")) {
      // import D from "s" · import * as N from "s" · import { a, b as c } from "s"
      let j = k + 1;
      const pairs = [];
      if (t[j]?.type === "ident") {
        mod.bound.add(t[j++].value); // a default import is not followed
        if (punctAt(t, j, ",")) j++;
      }
      if (punctAt(t, j, "*") && t[j + 1]?.value === "as") (pairs.push(["*", t[j + 2]?.value]), (j += 3));
      else if (punctAt(t, j, "{")) {
        const close = closerOf(t, j);
        pairs.push(...clause(j, close, true));
        j = close + 1;
      }
      const from = fileAt(t[j]?.value === "from" ? j + 1 : j);
      for (const [name, local] of pairs) if (local) mod.imports.set(local, { from, name });
    } else if (depth === 0 && tk.value === "export") {
      // export { a, b as c } · export { a as b } from "s" · export * from "s" ·
      // export * as n from "s". An `export const` is read by declare().
      if (punctAt(t, k + 1, "*")) {
        const alias = t[k + 2]?.value === "as" ? t[k + 3]?.value : null;
        const fromAt = alias ? k + 4 : k + 2;
        if (t[fromAt]?.value !== "from") continue;
        const from = fileAt(fromAt + 1);
        if (alias) mod.reexports.set(alias, { from, name: "*" });
        else if (from) mod.stars.push(from);
      } else if (punctAt(t, k + 1, "{")) {
        const close = closerOf(t, k + 1);
        const from = t[close + 1]?.value === "from" ? fileAt(close + 2) : undefined;
        for (const [exported, local] of clause(k + 1, close, false)) {
          if (from === undefined) mod.exports.set(exported, local);
          else mod.reexports.set(exported, { from, name: local });
        }
      }
    }
  }
  return mod;
}

// The index of the bracket closing the one opened at tokens[open].
function closerOf(tokens, open) {
  for (let depth = 0, k = open; k < tokens.length; k++) {
    if (tokens[k].type !== "punct") continue;
    if ("([{".includes(tokens[k].value)) depth++;
    else if (")]}".includes(tokens[k].value) && --depth === 0) return k;
  }
  return tokens.length;
}

// Whether an arrow `=>` starts at tokens[k]: the tokenizer splits operators into
// single characters, and adjacent ones are rejoined by position.
function arrowAt(tokens, k) {
  return punctAt(tokens, k, "=") && punctAt(tokens, k + 1, ">") && tokens[k + 1].start === tokens[k].start + 1;
}

const ASSIGNMENT_OPERATORS = new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "<<=", ">>=", ">>>=", "&=", "|=", "^=", "&&=", "||=", "??="]);
function assignmentAt(tokens, k) {
  let op = "";
  for (let j = k; tokens[j]?.type === "punct" && "=+-*/%<>&|^?".includes(tokens[j].value) && (j === k || tokens[j].start === tokens[j - 1].start + 1); j++) {
    op += tokens[j].value;
  }
  for (let n = op.length; n > 0; n--) {
    if (ASSIGNMENT_OPERATORS.has(op.slice(0, n))) return op[n] !== "=" && op[n] !== ">"; // not `==`, not `=>`
  }
  return false;
}

/* The index just past the expression starting at tokens[from]: the first `,`
 * or `;` outside every bracket and template, the closer of a bracket opened
 * before it, or a second operand following the first with no operator between
 * — the point automatic semicolon insertion ends a statement. */
function expressionEnd(tokens, from) {
  const endsOperand = (tk) =>
    tk.type === "ident" ? !REGEX_AFTER_WORD.has(tk.value) : tk.type === "punct" ? ")]}".includes(tk.value) : tk.type !== "template" && tk.type !== "templateMiddle";
  const startsOperand = (tk) =>
    tk.type === "ident" ? !["in", "of", "instanceof"].includes(tk.value) : ["string", "number", "regex", "template"].includes(tk.type);
  for (let depth = 0, templates = 0, k = from; k < tokens.length; k++) {
    const tk = tokens[k];
    if (!depth && !templates) {
      if (tk.type === "punct" && [",", ";", ")", "]", "}"].includes(tk.value)) return k;
      if (k > from && endsOperand(tokens[k - 1]) && startsOperand(tk)) return k;
    }
    if (tk.type === "template") templates++;
    else if (tk.type === "templateTail") templates--;
    else if (tk.type === "punct" && "([{".includes(tk.value)) depth++;
    else if (tk.type === "punct" && ")]}".includes(tk.value)) depth--;
  }
  return tokens.length;
}

// The `?` and `:` of a conditional at the top level of tokens[from, to), or
// null. `?.` and `??` are not conditionals.
function conditionalAt(tokens, from, to) {
  let question = -1;
  let inner = 0;
  for (let depth = 0, templates = 0, k = from; k < to; k++) {
    const tk = tokens[k];
    if (tk.type === "template") templates++;
    else if (tk.type === "templateTail") templates--;
    if (tk.type !== "punct" || templates) continue;
    if ("([{".includes(tk.value)) depth++;
    else if (")]}".includes(tk.value)) depth--;
    else if (depth) continue;
    else if (tk.value === "?" && !punctAt(tokens, k + 1, ".") && !punctAt(tokens, k + 1, "?") && !punctAt(tokens, k - 1, "?")) {
      if (question < 0) question = k;
      else inner++;
    } else if (tk.value === ":" && question >= 0) {
      if (!inner) return { question, colon: k };
      inner--;
    }
  }
  return null;
}

// The token range [from, to) of each argument of the call opening at tokens[open].
function argumentsOf(tokens, open) {
  const close = closerOf(tokens, open);
  const ranges = [];
  for (let from = open + 1; from < close; ) {
    const to = Math.min(expressionEnd(tokens, from), close);
    ranges.push([from, to]);
    from = to + 1;
  }
  return ranges;
}

/**
 * What the expression tokens[from, to) of `mod` holds, read from source text.
 * @returns {{ names: { text: string, complete: boolean, mod: object, at: number }[] }
 *   | { object: { mod: object, literal: object } } | { namespace: object } | null}
 *   `names` — each string it may be, with the module and token index where it
 *   is written; a template literal is complete only if every hole reads as one
 *   complete string, and otherwise keeps its text up to the first hole that
 *   does not. `object` — an object literal (objectLiteralKeys). `namespace` —
 *   an `import * as` module. Null — nothing here can be read.
 */
function readValue(mod, from, to, depth = 0) {
  const t = mod.tokens;
  if (depth > 32 || from >= to) return null;
  const branch = conditionalAt(t, from, to);
  if (branch) {
    const yes = readValue(mod, branch.question + 1, branch.colon, depth + 1);
    const no = readValue(mod, branch.colon + 1, to, depth + 1);
    return yes?.names && no?.names ? { names: [...yes.names, ...no.names] } : null;
  }
  let k = from;
  let value = null;
  if (t[k].type === "string") {
    value = { names: [{ text: t[k].value, complete: true, mod, at: k }] };
    k++;
  } else if (t[k].type === "template") {
    ({ value, end: k } = readTemplate(mod, k, depth + 1));
  } else if (punctAt(t, k, "(")) {
    const close = closerOf(t, k);
    value = readValue(mod, k + 1, close, depth + 1);
    k = close + 1;
  } else if (punctAt(t, k, "{")) {
    const literal = objectLiteralKeys(t, k);
    if (!literal) return null;
    value = { object: { mod, literal } };
    k = literal.end + 1;
  } else if (t[k].value === "Object" && t[k].type === "ident" && punctAt(t, k + 1, ".") && t[k + 2]?.value === "freeze" && punctAt(t, k + 3, "(")) {
    const close = closerOf(t, k + 3);
    value = readValue(mod, k + 4, close, depth + 1);
    k = close + 1;
  } else if (t[k].type === "ident") {
    value = readBinding(mod, t[k].value, depth + 1);
    k++;
  }
  // Members: `.key`, `?.key`, `[key]`, `?.[key]`. Anything else — a call, an
  // operator — computes a value this does not read.
  while (value && k < to) {
    if (punctAt(t, k, "?") && punctAt(t, k + 1, ".")) k += punctAt(t, k + 2, "[") ? 2 : 1;
    let key;
    if (punctAt(t, k, ".") && t[k + 1]?.type === "ident") {
      key = t[k + 1].value;
      k += 2;
    } else if (punctAt(t, k, "[")) {
      const close = closerOf(t, k);
      const inner = readValue(mod, k + 1, close, depth + 1)?.names;
      if (inner?.length !== 1 || !inner[0].complete) return null;
      key = inner[0].text;
      k = close + 1;
    } else return null;
    value = memberOf(value, key, depth + 1);
  }
  return k === to ? value : null;
}

// The template literal opening at tokens[at]: its text, with each hole that
// reads as one string spliced in, up to the first hole that does not.
function readTemplate(mod, at, depth) {
  const t = mod.tokens;
  let text = t[at].value;
  let complete = true;
  for (let hole = at + 1; ; ) {
    let close = hole;
    for (let nested = 0; close < t.length; close++) {
      const type = t[close].type;
      if (type === "template") nested++;
      else if (type === "templateTail" && nested) nested--;
      else if ((type === "templateTail" || type === "templateMiddle") && !nested) break;
    }
    if (complete) {
      const read = readValue(mod, hole, close, depth)?.names;
      const one = read?.length === 1 ? read[0] : null;
      if (one) text += one.text;
      if (one?.complete) text += t[close]?.value ?? "";
      else complete = false;
    }
    if (close >= t.length || t[close].type === "templateTail") return { value: { names: [{ text, complete, mod, at }] }, end: close + 1 };
    hole = close + 1;
  }
}

// A name at module scope in `mod`: its const's initializer, or what it imports.
function readBinding(mod, name, depth) {
  if (mod.bound.has(name)) return null;
  if (mod.consts.has(name)) {
    const at = mod.consts.get(name);
    return readValue(mod, at, expressionEnd(mod.tokens, at), depth);
  }
  const imported = mod.imports.get(name);
  const source = imported?.from ? jsModule(imported.from) : null;
  if (!source) return null;
  return imported.name === "*" ? { namespace: source } : readExport(source, imported.name, depth + 1);
}

// What `mod` exports under `name`, followed through its re-exports.
function readExport(mod, name, depth) {
  if (depth > 32) return null;
  if (mod.exports.has(name)) return readBinding(mod, mod.exports.get(name), depth + 1);
  const relay = mod.reexports.get(name);
  if (relay) {
    const source = relay.from ? jsModule(relay.from) : null;
    if (!source) return null;
    return relay.name === "*" ? { namespace: source } : readExport(source, relay.name, depth + 1);
  }
  for (const from of mod.stars) {
    const source = jsModule(from);
    const value = source && readExport(source, name, depth + 1);
    if (value) return value;
  }
  return null;
}

// The member `key` of a value readValue returned. A string's members
// (`.length`, `.replace`) are not names.
function memberOf(value, key, depth) {
  if (value.object) {
    const { mod, literal } = value.object;
    const i = literal.keys.lastIndexOf(key);
    return i < 0 ? null : readValue(mod, literal.values[i].from, literal.values[i].to, depth);
  }
  if (value.namespace) return readExport(value.namespace, key, depth);
  return null;
}

/* 7. Namespacing: shared-registry identifiers carry the module key. */
if (module_?.id) {
  const id = module_.id;
  const camelNs = id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
  const idPrefix = module_.flags?.[id]?.idPrefix;
  const warn = (file, message) => console.warn(`WARN ${file}: ${message}`);

  // 7a. lang keys carry a family root (Foundry-owned roots allowlisted).
  const FOUNDRY_LANG_ROOTS = ["TYPES"];
  if (fs.existsSync(path.join(ROOT, "lang", "en.json"))) {
    const lang = readJson("lang/en.json");
    for (const key of Object.keys(lang)) {
      const ok =
        key.startsWith(LANG_FAMILY) ||
        FOUNDRY_LANG_ROOTS.some((root) => key === root || key.startsWith(`${root}.`));
      if (!ok) fail("lang/en.json", `key "${key}" is not prefixed "${LANG_FAMILY}" (Foundry-owned roots: ${FOUNDRY_LANG_ROOTS.join(", ")})`);
    }
  }

  // 7b. top-level pack _ids start with the declared idPrefix.
  if (fs.existsSync(sourceRoot)) {
    if (!idPrefix) {
      fail("module.json", `modules with packs must declare flags["${id}"].idPrefix (short key prefixing every pack document _id)`);
    } else {
      walk(sourceRoot, (full) => {
        if (!full.endsWith(".json")) return;
        let doc;
        try {
          doc = JSON.parse(fs.readFileSync(full, "utf8"));
        } catch {
          return; // JSON validity already reported in section 3/4
        }
        if (doc._id !== undefined && !String(doc._id).startsWith(idPrefix)) {
          fail(rel(full), `_id "${doc._id}" does not start with declared idPrefix "${idPrefix}"`);
        }
      });
    }
  }

  // 7c. runtime registrations in scripts/: globals, custom hooks, HB helpers.
  /* Globals and hooks: every assignment to a property of globalThis itself,
   * every Object.assign/defineProperty/Reflect.set aimed at it, and every
   * Hooks.call/callAll, in scripts/ (.mjs and .js) — found in 2b's tokens and
   * named through readValue. A name it cannot read FAILS, as an unreadable
   * helper does: the name is the whole of what this checks. A hook call alone
   * may state why with `hook-ok: <reason>` on or just above it — a generic
   * emitter fires whatever name its caller hands it, which nothing written at
   * the call can say, while every global write has a spelling this reads. */
  let globalWrites = 0;
  let hookCalls = 0;
  let hookExcused = 0;
  const reported = new Set();
  const REMEDY = {
    global: "write globalThis.<name>, or name it with a string literal or a const or import this check can follow back to one",
    hook: 'name it with a string literal, or a const, object member or import this check can follow back to one, or state why not with "// hook-ok: <reason>" on or just above the call',
  };
  walk(path.join(ROOT, "scripts"), (full) => {
    if (!/\.m?js$/.test(full)) return;
    const mod = jsModule(full);
    if (!mod) return;
    const t = mod.tokens;
    const file = rel(full);
    const lines = mod.src.split("\n");
    const lineOf = (m, k) => m.src.slice(0, m.tokens[k].start).split("\n").length;
    const verdict = (name) =>
      name.text.startsWith(camelNs) ? "ok" : !name.complete && camelNs.startsWith(name.text) ? "unreadable" : /^acks/i.test(name.text) ? "foreign" : "outside";
    const check = (kind, names, k) => {
      const line = lineOf(mod, k);
      if (!names || names.some((name) => verdict(name) === "unreadable")) {
        if (kind === "hook" && `${lines[line - 2] ?? ""}\n${lines[line - 1]}`.includes("hook-ok:")) hookExcused++;
        else fail(file, `line ${line}: ${kind === "hook" ? "hook call" : "globalThis write"} whose name this check cannot read, so whether it starts with "${camelNs}" is unchecked — ${REMEDY[kind]}`);
      }
      for (const name of names ?? []) {
        const v = verdict(name);
        const key = `${file}\0${kind}\0${name.text}`;
        if (v === "ok" || v === "unreadable" || reported.has(key)) continue;
        reported.add(key);
        // A name held in a const or an import is fixed where it is written.
        const at = lineOf(name.mod, name.at);
        const text = `${name.text}${name.complete ? "" : "…"}`;
        const where = name.mod === mod && at === line ? "" : ` (named at ${rel(name.mod.file)}:${at})`;
        if (kind === "global") fail(file, `line ${line}: globalThis.${text}${where} must start with "${camelNs}"`);
        else if (v === "foreign") warn(file, `line ${line}: hook "${text}"${where} fires under a foreign acks-* namespace — fine only if it's a deliberate cross-module call`);
        else fail(file, `line ${line}: custom hook "${text}"${where} must start with "${camelNs}"`);
      }
    };
    const namesAt = (range) => (range ? (readValue(mod, range[0], range[1])?.names ?? null) : null);
    const keysOf = (value) =>
      value?.object ? value.object.literal.keys.map((text, i) => ({ text, complete: true, mod: value.object.mod, at: value.object.literal.values[i].key })) : null;
    for (let k = 0; k < t.length; k++) {
      if (t[k].type !== "ident") continue;
      if (t[k].value === "Hooks") {
        // Hooks.call(…) / Hooks.callAll(…), `?.` allowed at each step.
        let j = k + (punctAt(t, k + 1, "?") ? 2 : 1);
        if (!punctAt(t, j, ".") || !["call", "callAll"].includes(t[j + 1]?.value)) continue;
        j += punctAt(t, j + 2, "?") && punctAt(t, j + 3, ".") ? 4 : 2;
        if (!punctAt(t, j, "(")) continue;
        hookCalls++;
        check("hook", namesAt(argumentsOf(t, j)[0]), k);
        continue;
      }
      if (punctAt(t, k - 1, ".")) continue;
      if (t[k].value === "globalThis") {
        // globalThis.name = …, globalThis[name] ??= …: a property of globalThis
        // itself assigned. A write into one (globalThis.acksX.lib = …) is not.
        let names;
        let after;
        if (punctAt(t, k + 1, ".") && t[k + 2]?.type === "ident") {
          names = [{ text: t[k + 2].value, complete: true, mod, at: k + 2 }];
          after = k + 3;
        } else if (punctAt(t, k + 1, "[")) {
          after = closerOf(t, k + 1) + 1;
          names = namesAt([k + 2, after - 1]);
        } else continue;
        if (!assignmentAt(t, after)) continue;
        globalWrites++;
        check("global", names, k);
      } else if ((t[k].value === "Object" || t[k].value === "Reflect") && punctAt(t, k + 1, ".") && punctAt(t, k + 3, "(")) {
        // Object.assign / defineProperty / defineProperties and Reflect.set /
        // defineProperty with globalThis itself as the target.
        const method = `${t[k].value}.${t[k + 2].value}`;
        const [target, ...rest] = argumentsOf(t, k + 3);
        if (!target || target[1] - target[0] !== 1 || t[target[0]].value !== "globalThis" || t[target[0]].type !== "ident") continue;
        if (method === "Object.assign" || method === "Object.defineProperties") {
          globalWrites++;
          const sources = (method === "Object.assign" ? rest : rest.slice(0, 1)).map(([from, to]) => keysOf(readValue(mod, from, to)));
          if (sources.includes(null)) check("global", null, k);
          check("global", sources.filter(Boolean).flat(), k);
        } else if (["Object.defineProperty", "Reflect.set", "Reflect.defineProperty"].includes(method)) {
          globalWrites++;
          check("global", namesAt(rest[0]), k);
        }
      }
    }
  });
  console.log(
    `validate: global and hook namespacing checked ${globalWrites} globalThis write${globalWrites === 1 ? "" : "s"} and ` +
      `${hookCalls} hook call${hookCalls === 1 ? "" : "s"} in scripts/ against "${camelNs}"` +
      (hookExcused ? `; ${hookExcused} hook call${hookExcused === 1 ? "" : "s"} whose name it cannot read passed on hook-ok` : ""),
  );
  /* Helpers: every name 2b's reader found. A registerHelper call it cannot
   * read FAILS here, where 2b only warns: 2b's backstop is that each template
   * calling the helper still fails, and this check has none — the name is the
   * whole of what it checks. */
  let helperNames = 0;
  for (const { file, names, unreadable } of HELPER_REGISTRATIONS) {
    for (const name of new Set(names)) {
      helperNames++;
      if (name.startsWith(camelNs)) continue;
      if (/^acks/i.test(name)) warn(file, `helper "${name}" uses a foreign acks-* namespace`);
      else fail(file, `Handlebars helper "${name}" must start with "${camelNs}"`);
    }
    for (const line of unreadable) {
      fail(
        file,
        `line ${line}: registerHelper call whose helper name this check cannot read, so whether it starts with "${camelNs}" is unchecked — pass it a string literal, an object literal of helpers, or a same-file const holding one`,
      );
    }
  }
  console.log(`validate: helper namespacing checked ${helperNames} name${helperNames === 1 ? "" : "s"} registered in scripts/ against "${camelNs}"`);

  // 7d. top-level CSS classes carry the module id (kebab, like the id itself).
  const cssSeen = new Set();
  walk(path.join(ROOT, "styles"), (full) => {
    if (!full.endsWith(".css")) return;
    for (const line of fs.readFileSync(full, "utf8").split("\n")) {
      const m = /^\s*\.([a-zA-Z][\w-]*)/.exec(line);
      if (!m) continue;
      const cls = m[1];
      if (!cls.startsWith(CSS_FAMILY) && !cssSeen.has(cls)) {
        cssSeen.add(cls);
        fail(rel(full), `top-level class ".${cls}" must start with "${CSS_FAMILY}"`);
      }
    }
  });
}

/* 8. The window contract — every window a module opens stays reachable and
 *    legible on a small display, at the type size its user chose, and behaves
 *    when a second copy of it is open at the same time, or when it is first
 *    rendered in another browser window. Eight failure modes are decidable
 *    from the source, and all eight are invisible to every other check because
 *    they need a real viewport, a real setting, a second open window, or a
 *    second browser window:
 *
 *    a. A window outside the scroll contract. Core caps an application frame at
 *       the viewport height and gives `.window-content` `overflow: hidden`, so a
 *       window taller than the cap is amputated — trailing footer first — with
 *       no scrollbar to say so. The contract is the class `<id>-scroll`, and
 *       membership in it is the whole of the fix. A dialog takes its classes
 *       per call, so a `DialogV2` call that names none has no array to read
 *       and is held to the same contract by its call.
 *    b. Scroll retention that can never fire. ApplicationV2 restores a part's
 *       scroll position by resolving `selector === "" ? partRoot :
 *       partRoot.querySelector(selector)`, and querySelector searches
 *       DESCENDANTS ONLY — so a part naming its own root element retains
 *       nothing while reading as entirely correct.
 *    c. A type size the knob cannot reach. A bare px or rem font-size renders
 *       correctly on the machine it was written on and ignores the user's size
 *       setting everywhere else — the accessibility knob is present, and inert.
 *    d. Interactive content nested inside a <summary>. A summary is the
 *       disclosure toggle; a control inside it is reached inconsistently by
 *       keyboard and assistive technology (Chrome reports it as
 *       InteractiveContentSummaryDescendant). An <a> with no href inside a
 *       <summary> gets a separate diagnosis: it is not focusable at all, and
 *       its click is traded with the toggle.
 *    e. A <label> that can never name anything — NOT a label without `for`,
 *       which is the conformant source shape in this family (bound at runtime
 *       by scripts/lib/a11y.mjs downstream): only a label with no `for`,
 *       wrapping no control, and with every control between its close tag and
 *       the close of its own parent already wrapped by a label of its own. The
 *       runtime pass skips a control another label has claimed, so no pass can
 *       ever rescue that one — it reaches a user as a caption that announces
 *       nothing beside a control that already has a name.
 *    f. A literal id= in a template. A part renders once per open window, so a
 *       literal id is a duplicate the moment two copies of that sheet are
 *       open — every for=/list= naming it then resolves to the first window's
 *       element. `{{@root.partId}}` (Foundry sets it to `<app id>-<part id>`
 *       on every HandlebarsApplicationMixin part context) is the fix for the
 *       cases that genuinely need an explicit id, such as a <datalist>.
 *    g. A DOM node told by `instanceof`. Core builds a window's frame with the
 *       document of the browser window that hosts it, so a window first
 *       rendered inside a detached one has a root that window's document
 *       built: an instance of THAT window's `HTMLElement` and of none in the
 *       main one, as is every node reached through it and the target of every
 *       event inside it. `element instanceof HTMLElement ? element :
 *       element?.[0]` then takes its second arm, which is nothing for most
 *       roots and a form's first control for a `<form>`, since a form indexes
 *       its controls. The hook that asked passes the window by or works on
 *       one of its controls, and reports neither. An element is told by
 *       `nodeType === 1` and a control by `matches`.
 *    h. A literal capital. `text-transform: uppercase` in `styles/` or
 *       `vendor/acks-design/` holds a label in capitals under the System style
 *       too, where the `--acks-caps` token is `none` so labels read as written.
 *       A label reads `var(--acks-caps)`. Opt-in per repo, on a declared
 *       `--acks-caps`, as c is on the type ramp.
 *
 *    A window that must sit outside the contract says so where it is declared:
 *    `// no-scroll: <reason>` on or just above its `classes:` line; a size that
 *    must not move says `/* px-ok: <reason> *\/` beside itself; a capital that
 *    must stay in both looks says `/* caps-ok: <reason> *\/` on or just above
 *    the declaration; d/e/f each carry
 *    their own escape, on or just above the offending line:
 *    `{{!-- summary-ok: <reason> --}}`, `{{!-- label-ok: <reason> --}}`,
 *    `{{!-- id-ok: <reason> --}}`; a node only the window the script runs in
 *    can have built says `// realm-ok: <reason>` on or just above its test.
 *
 *    d/e/f strip Handlebars ({{!-- … --}}) and HTML (<!-- … -->) comments
 *    before matching — an existing family gate's known blind spot is matching
 *    INSIDE comments, and it is not reproduced here — but the escape comments
 *    themselves are read from the ORIGINAL text first, since stripping would
 *    blind the check to its own escape hatch. */
if (module_?.id) {
  const id = module_.id;
  const SCROLL_CLASS = `${id}-scroll`;
  const DIALOG_CALLS = new Set(["wait", "prompt", "confirm", "input", "query"]);

  // Which classes actually CARRY a scroll contract, read from the stylesheets
  // rather than assumed: a rule that claims the `.window-content` box for a
  // class is that class taking responsibility for the window's overflow. The
  // shared `<id>-scroll` is the common one, and a subsystem may own another
  // (an importer dialog, a battlemap panel) without being wrong. The class read
  // is the one directly before `.application`: `.<id>.<id>-sheet.application`
  // is the sheet's contract, and reading its first class would hand the
  // contract to every window wearing the bare module class.
  //
  // Opt-in per repo: a module whose styles claim no window-content box has no
  // contract to join, so 8a stays silent rather than inventing one.
  const contracts = new Set();
  walk(path.join(ROOT, "styles"), (full) => {
    if (!full.endsWith(".css")) return;
    const css = fs.readFileSync(full, "utf8");
    for (const m of css.matchAll(/\.([A-Za-z][\w-]*)\.application\s+\.window-content/g)) contracts.add(m[1]);
  });
  const contractDefined = contracts.size > 0;

  // The classes on the FIRST element of each template — exactly the selectors a
  // part must not name in `scrollable`.
  const rootClasses = new Set();
  walk(path.join(ROOT, "templates"), (full) => {
    if (!full.endsWith(".hbs")) return;
    const m = /<[a-zA-Z][^>]*\sclass="([^"{]+)"/.exec(fs.readFileSync(full, "utf8"));
    if (m) for (const c of m[1].split(/\s+/).filter(Boolean)) rootClasses.add(c);
  });

  const lineOf = (text, index) => text.slice(0, index).split("\n").length;

  walk(path.join(ROOT, "scripts"), (full) => {
    if (!full.endsWith(".mjs")) return;
    const text = fs.readFileSync(full, "utf8");
    const lines = text.split("\n");

    // 8a. every declared `classes` array joins the scroll contract.
    if (contractDefined) {
      // The declaration itself, plus the contiguous comment block above it —
      // a reason worth stating is usually longer than one line, and a waiver
      // that has to fit on one encourages a reason that explains nothing.
      const waivedAt = (lineNo) => {
        const i = lineNo - 1; // 0-based index of the declaration line
        let waived = lines[i]?.includes("no-scroll:") ?? false;
        for (let j = i - 1; j >= 0 && /^\s*(\/\/|\*|\/\*)/.test(lines[j] ?? ""); j--) {
          if (lines[j].includes("no-scroll:")) waived = true;
        }
        return waived;
      };
      for (const m of text.matchAll(/classes:\s*\[([^\]]*)\]/g)) {
        const declared = [...m[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((c) => c[1]);
        if (declared.some((c) => contracts.has(c))) continue;
        const lineNo = lineOf(text, m.index);
        if (waivedAt(lineNo)) continue;
        fail(
          rel(full),
          `line ${lineNo}: classes array joins no scroll contract — a window outside one clips its own content on a short display, with no scrollbar to say so. Add "${SCROLL_CLASS}" (or another contract class: ${[...contracts].join(", ")}), or state why not with "// no-scroll: <reason>"`,
        );
      }

      // A dialog call with no `classes` key. The dialog is read at its call,
      // under whatever name it goes by here, and a bag holding a spread or
      // passed by name says nothing readable, so it is left alone.
      const tokens = /\bDialog(?:V2)?\b/.test(text) ? tokenizeJs(text) : [];
      for (let t = 0; t < tokens.length; t++) {
        if (tokens[t].type !== "ident" || !/^Dialog(?:V2)?$/.test(tokens[t].value)) continue;
        let head = t; // the first word of a dotted path to the name
        while (punctAt(tokens, head - 1, ".") && tokens[head - 2]?.type === "ident") head -= 2;
        const built = tokens[head - 1]?.value === "new";
        if (!built && !(punctAt(tokens, t + 1, ".") && DIALOG_CALLS.has(tokens[t + 2]?.value))) continue;
        const call = built ? t + 1 : t + 3;
        if (!punctAt(tokens, call, "(") || !punctAt(tokens, call + 1, "{")) continue;
        const bag = objectLiteralKeys(tokens, call + 1);
        if (!bag || bag.keys.includes("classes")) continue;
        const lineNo = lineOf(text, tokens[t].start);
        if (waivedAt(lineNo)) continue;
        fail(
          rel(full),
          `line ${lineNo}: dialog declares no classes, so it joins no scroll contract and a tall one clips its own footer with no scrollbar to say so. Add classes with "${SCROLL_CLASS}" (or another contract class: ${[...contracts].join(", ")}), or state why not with "// no-scroll: <reason>"`,
        );
      }
    }

    // 8b. no part names its own root element as its scroll target.
    for (const m of text.matchAll(/scrollable:\s*\[([^\]]*)\]/g)) {
      for (const sel of m[1].matchAll(/["'`]([^"'`]*)["'`]/g)) {
        if (!sel[1].startsWith(".")) continue;
        const cls = sel[1].slice(1);
        if (!rootClasses.has(cls)) continue;
        fail(
          rel(full),
          `line ${lineOf(text, m.index)}: scrollable names ".${cls}", which is a template ROOT element — querySelector searches descendants only, so this part retains no scroll position. Use scrollable: [""] to address the part's own root`,
        );
      }
    }
  });

  // 8c. every type size answers to the type knob. A bare px or rem font-size
  // does not: px is deaf outright, and rem reads the root size alone, so it
  // misses the density step `--acks-fs-base` carries on top of Foundry's Font
  // Size. Both render correctly on the machine they
  // were written on and ignore the setting everywhere else — the reason this is
  // a gate is that it recurred, at scale, in files that read as finished.
  //
  // Two conformant expressions, and the check only has to reject the literal:
  // a ramp step (`var(--acks-fs-*)`), or a base-derived local ratio
  // (`calc(<n>px * var(--<id>-k))`) for a surface transcribed from a px design
  // canvas. `em` is conformant too and deliberately unflagged — it resolves
  // against whatever its parent computed, so it inherits the knob through the
  // chain.
  //
  // Escape: `/* px-ok: <reason> */` on or just above the declaration, for a
  // size that genuinely must not move.
  //
  // Opt-in per repo, on the same principle as 8a: a module that has not adopted
  // the ACKS type ramp has no knob for a size to answer to, and demanding
  // `var(--acks-fs-*)` there would trade a size that ignores the setting for a
  // variable that resolves to nothing. Adoption is read from the styles
  // themselves — the first ramp reference turns the check on for the repo.
  const styleFiles = [];
  walk(path.join(ROOT, "styles"), (full) => {
    if (full.endsWith(".css")) styleFiles.push(full);
  });
  const onTheRamp = styleFiles.some((f) => /--acks-fs-/.test(fs.readFileSync(f, "utf8")));

  for (const full of onTheRamp ? styleFiles : []) {
    const text = fs.readFileSync(full, "utf8");
    const lines = text.split("\n");
    for (const m of text.matchAll(/font-size:\s*([\d.]+)(px|rem)\b/g)) {
      const lineNo = lineOf(text, m.index);
      if (lines[lineNo - 1]?.includes("px-ok:") || lines[lineNo - 2]?.includes("px-ok:")) continue;
      const why =
        m[2] === "rem"
          ? "rem tracks the root size alone and misses the density step --acks-fs-base carries"
          : "a literal px never moves";
      // The canvas-ratio form is only offered for px: it multiplies a MEASURED
      // figure, and a rem was never one.
      const fix =
        m[2] === "rem"
          ? "Use a ramp step (var(--acks-fs-*)) or an em off a parent that rides one"
          : `Use a ramp step (var(--acks-fs-*)), an em off a parent that rides one, or calc(${m[1]}px * var(--${id}-k)) for a surface transcribed from a px design canvas`;
      fail(
        rel(full),
        `line ${lineNo}: font-size ${m[1]}${m[2]} does not answer to the type knob — ${why}. ${fix}; or state why not with "/* px-ok: <reason> */"`,
      );
    }
  }

  // 8h. no label holds capitals under both looks. The System style sets
  // `--acks-caps` to `none`; a literal `text-transform: uppercase` ignores it.
  // Comments are blanked (newlines kept) so a mention in one is no declaration,
  // and the escape is read from the ORIGINAL lines, since blanking would hide it.
  // Opt-in on a declared `--acks-caps`: a repo with no such token has nothing
  // for a literal to bypass.
  const capsFiles = [...styleFiles];
  walk(path.join(ROOT, "vendor", "acks-design"), (full) => {
    if (full.endsWith(".css")) capsFiles.push(full);
  });
  const blankComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const capsTexts = capsFiles.map((full) => ({ full, text: fs.readFileSync(full, "utf8") }));
  const capsToken = capsTexts.some(({ text }) => /--acks-caps\s*:/.test(blankComments(text)));
  for (const { full, text } of capsToken ? capsTexts : []) {
    const lines = text.split("\n");
    for (const m of blankComments(text).matchAll(/text-transform\s*:\s*uppercase\b/g)) {
      const lineNo = lineOf(text, m.index);
      if (lines[lineNo - 1]?.includes("caps-ok:") || lines[lineNo - 2]?.includes("caps-ok:")) continue;
      fail(
        rel(full),
        `line ${lineNo}: a literal uppercase holds capitals under the System style too, where --acks-caps is none. Use text-transform: var(--acks-caps); or state why the capitals must stay with "/* caps-ok: <reason> */"`,
      );
    }
  }
}

// 8d/8e/8f run independent of module_.id — they check template markup, not
// anything keyed by the module's identity.
const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);
// Foundry's form-associated custom elements, alongside the native labelable
// set (https://html.spec.whatwg.org/#category-label) minus <input type=hidden>.
const LABELABLE_ELEMENTS = new Set([
  "select", "textarea", "meter", "output", "progress", "button",
  "prose-mirror", "multi-select", "multi-checkbox", "string-tags", "file-picker",
  "color-picker", "range-picker", "document-tags", "formula-input", "hue-slider",
  "autocomplete-tags", "code-mirror",
]);
const isLabelable = (name, attrs) =>
  name === "input" ? !/\btype\s*=\s*["']?hidden["']?/i.test(attrs) : LABELABLE_ELEMENTS.has(name);

// Blanks comment bodies to spaces (newlines kept, so indices and line numbers
// still line up with the original text) — matching inside a comment is the
// blind spot this deliberately does not reproduce.
const stripComments = (text) =>
  text
    .replace(/\{\{!--[\s\S]*?--\}\}/g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));

const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>])*)>/g;
const tokenizeTags = (text) =>
  [...text.matchAll(TAG_RE)].map((m) => {
    const name = m[2].toLowerCase();
    return {
      closing: m[1] === "/",
      name,
      attrs: m[3],
      selfClosing: VOID_ELEMENTS.has(name) || /\/\s*$/.test(m[3]),
      index: m.index,
    };
  });

// The token closing the element opened at tokens[i], or -1 when the nesting
// cannot be followed that far. Handlebars branches routinely open a tag in one
// arm and close it in another, so an unfollowable extent is normal markup, not
// a defect — every caller stays silent on -1.
const matchingClose = (tokens, i) => {
  const stack = [tokens[i].name];
  for (let j = i + 1; j < tokens.length; j++) {
    const tk = tokens[j];
    if (tk.selfClosing) continue;
    if (!tk.closing) {
      stack.push(tk.name);
      continue;
    }
    if (stack[stack.length - 1] !== tk.name) return -1;
    stack.pop();
    if (stack.length === 0) return j;
  }
  return -1;
};

walk(path.join(ROOT, "templates"), (full) => {
  if (!full.endsWith(".hbs")) return;
  const original = fs.readFileSync(full, "utf8");
  const originalLines = original.split("\n");
  const text = stripComments(original);
  const lineOf = (index) => text.slice(0, index).split("\n").length;
  const escaped = (lineNo, token) => originalLines[lineNo - 1]?.includes(token) || originalLines[lineNo - 2]?.includes(token);
  const tokens = tokenizeTags(text);

  // 8d. No interactive content nested inside <summary> — a summary is the
  // disclosure toggle, and a control inside it is reached inconsistently by
  // keyboard and assistive technology (Chrome: InteractiveContentSummaryDescendant).
  // An <a> with no href is a separate diagnosis: not focusable at all, its
  // click traded with the toggle.
  let inSummary = false;
  for (const t of tokens) {
    if (!t.closing && t.name === "summary") {
      inSummary = true;
      continue;
    }
    if (t.closing && t.name === "summary") {
      inSummary = false;
      continue;
    }
    if (!inSummary || t.closing) continue;
    const lineNo = lineOf(t.index);
    if (escaped(lineNo, "summary-ok:")) continue;
    if (t.name === "a" && !/\bhref\s*=/i.test(t.attrs)) {
      fail(
        rel(full),
        `line ${lineNo}: <a> with no href inside <summary> — it is not focusable at all, and its click is traded with the disclosure toggle. Give it an href, move it out of the summary, or state why not with "{{!-- summary-ok: <reason> --}}"`,
      );
      continue;
    }
    const isInteractive =
      (t.name === "a" && /\bhref\s*=/i.test(t.attrs)) ||
      ["button", "label", "select", "textarea", "details"].includes(t.name) ||
      (t.name === "input" && !/\btype\s*=\s*["']?hidden["']?/i.test(t.attrs));
    if (!isInteractive) continue;
    fail(
      rel(full),
      `line ${lineNo}: <${t.name}> inside <summary> — a summary is the disclosure toggle, and a control inside it is reached inconsistently by keyboard and assistive technology (Chrome reports it as InteractiveContentSummaryDescendant). Move it out of the summary, or state why not with "{{!-- summary-ok: <reason> --}}"`,
    );
  }

  // 8e. A <label> with no for=, wrapping no control, and with every control
  // before the close of its own parent already wrapped by a label of its own —
  // no runtime binding pass could ever rescue it. Conservative throughout:
  // whenever the surrounding structure can't be pinned down, this stays
  // silent rather than failing markup that may be entirely correct.
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.closing || t.name !== "label" || /\bfor\s*=/i.test(t.attrs)) continue;

    // The immediate parent, read off the tag stack up to this point. A
    // mismatch anywhere in that history, or no parent at all, means the
    // stack can't be trusted here — skip rather than guess.
    const stack = [];
    let sound = true;
    for (let k = 0; k < i; k++) {
      const tk = tokens[k];
      if (tk.selfClosing) continue;
      if (!tk.closing) {
        stack.push(tk.name);
        continue;
      }
      if (stack.length === 0 || stack[stack.length - 1] !== tk.name) {
        sound = false;
        break;
      }
      stack.pop();
    }
    if (!sound || stack.length === 0) continue;
    const parentName = stack[stack.length - 1];

    // Does the label wrap a control anywhere before its OWN close tag?
    const closeIndex = matchingClose(tokens, i);
    if (closeIndex < 0) continue; // extent undetermined — stay silent
    let wraps = false;
    for (let j = i + 1; j < closeIndex; j++) {
      const tk = tokens[j];
      if (!tk.closing && isLabelable(tk.name, tk.attrs)) {
        wraps = true;
        break;
      }
    }
    if (wraps) continue; // rescued by wrapping

    // No wrap — scan forward for a control the runtime pass could still bind
    // to, stopping at the close of the parent found above. A later <label> is
    // not a boundary, and nothing inside it is a rescue: a control already
    // wrapped by a label of its own is spoken for, and the runtime pass skips
    // it (scripts/lib/a11y.mjs `controlFor`), so the whole subtree is skipped
    // here too. That distinction is the whole check — a caption stranded
    // beside a wrapped checkbox is exactly the shape that reaches a user as
    // two names for one control, one of which announces nothing.
    let depth = 0;
    let rescued = null;
    for (let k = closeIndex + 1; k < tokens.length; k++) {
      const tk = tokens[k];
      if (!tk.closing && tk.name === "label") {
        const skipTo = matchingClose(tokens, k);
        if (skipTo < 0) break; // extent undetermined — stay silent
        k = skipTo;
        continue;
      }
      if (!tk.closing && isLabelable(tk.name, tk.attrs)) {
        rescued = true;
        break;
      }
      if (tk.closing && depth === 0) {
        rescued = tk.name === parentName ? false : null; // parent closed, or a stray close we can't trust
        break;
      }
      if (!tk.closing && !tk.selfClosing) depth++;
      else if (tk.closing) depth--;
    }
    if (rescued !== false) continue; // rescued, or undetermined — either way, no fail

    const lineNo = lineOf(t.index);
    if (escaped(lineNo, "label-ok:")) continue;
    fail(
      rel(full),
      `line ${lineNo}: <label> has no for=, wraps no control, and every control before the close of its parent is already wrapped by a label of its own — no runtime binding pass can ever rescue it. Wrap a control, add for=, drop it to a <span> if it is decorative, or state why not with "{{!-- label-ok: <reason> --}}"`,
    );
  }

  // 8f. A literal id= (a value with no "{{") is a duplicate the instant two
  // copies of the sheet are open — every for=/list= naming it then resolves
  // to the first window's element.
  for (const m of text.matchAll(/(^|\s)id\s*=\s*(["'])([^"']*)\2/gi)) {
    const value = m[3];
    if (value.includes("{{")) continue;
    const lineNo = lineOf(m.index + m[1].length);
    if (escaped(lineNo, "id-ok:")) continue;
    fail(
      rel(full),
      `line ${lineNo}: literal id="${value}" — a template renders once per open window, so this collides the instant a second copy of the sheet is open, and every for=/list= naming it then resolves to the first window's element. Use {{@root.partId}} (Foundry sets it to "<app id>-<part id>" on every HandlebarsApplicationMixin part context), or state why not with "{{!-- id-ok: <reason> --}}"`,
    );
  }
});

// 8g. No `instanceof` against a DOM node interface in scripts/ (.mjs and .js),
// read from 2b's tokens, so a test written in a comment or a string is not
// one. The right-hand side is read as written: an interface named bare, or
// off `window`, `globalThis` or `self`. A file that binds the bare name
// itself, by an import, a declaration or a parameter, is testing a class of
// its own and is passed by. `Document` is not on the list: in a module the
// bare word is the document base class far more often than the DOM's.
const DOM_NODE_INTERFACE = /^(?:Node|Element|CharacterData|Text|Comment|DocumentFragment|ShadowRoot|MathMLElement|(?:HTML|SVG)\w*Element)$/;
const WINDOW_GLOBALS = new Set(["window", "globalThis", "self"]);
let instanceofTests = 0;
let realmExcused = 0;
walk(path.join(ROOT, "scripts"), (full) => {
  if (!/\.m?js$/.test(full)) return;
  const mod = jsModule(full);
  if (!mod) return;
  const t = mod.tokens;
  const lines = mod.src.split("\n");
  const bindsItself = (name) =>
    mod.consts.has(name) ||
    mod.imports.has(name) ||
    mod.bound.has(name) ||
    t.some((tk, k) => tk.type === "ident" && tk.value === name && t[k - 1]?.type === "ident" && ["class", "function"].includes(t[k - 1].value));
  for (let k = 0; k < t.length; k++) {
    if (t[k].type !== "ident" || t[k].value !== "instanceof" || punctAt(t, k - 1, ".")) continue;
    instanceofTests++;
    const qualified = t[k + 1]?.type === "ident" && WINDOW_GLOBALS.has(t[k + 1].value) && punctAt(t, k + 2, ".");
    const at = qualified ? k + 3 : k + 1;
    const name = t[at];
    if (name?.type !== "ident" || !DOM_NODE_INTERFACE.test(name.value) || punctAt(t, at + 1, ".")) continue;
    if (!qualified && bindsItself(name.value)) continue;
    const lineNo = mod.src.slice(0, t[k].start).split("\n").length;
    // The line above excuses the test only as a comment of its own: a comment
    // trailing the code there is about that line.
    const above = lines[lineNo - 2] ?? "";
    if (lines[lineNo - 1].includes("realm-ok:") || (/^\s*(?:\/\/|\/\*|\*)/.test(above) && above.includes("realm-ok:"))) {
      realmExcused++;
      continue;
    }
    fail(
      rel(full),
      `line ${lineNo}: instanceof ${name.value} — false for a node another browser window's document built, which is every node of a window first rendered inside a detached one, so the test passes that window by with nothing to say so. Tell an element by nodeType === 1 and a control by matches(), or state why not with "// realm-ok: <reason>" on or just above the test`,
    );
  }
});
console.log(
  `validate: node tests checked ${instanceofTests} instanceof test${instanceofTests === 1 ? "" : "s"} in scripts/ against the DOM node interfaces` +
    (realmExcused ? `; ${realmExcused} passed on realm-ok` : ""),
);

/* 9. Legacy update keys. Foundry 14 retires two spellings of an update key:
 *    `{"-=key": null}`, a forced deletion, and `{"==key": value}`, a forced
 *    replacement. Core tells one by its first two characters
 *    (foundry.utils.isDeletionKey), migrates it wherever it merges, diffs or
 *    cleans data, and logs a compatibility warning for every such key of every
 *    write. Each is a value now, under the bare key:
 *    `new foundry.data.operators.ForcedDeletion()` and
 *    `foundry.data.operators.ForcedReplacement.create(value)`.
 *
 *    A SOURCE-TEXT match on 2b's tokens, so a key in a comment is not one. It
 *    reads scripts/ (.mjs and .js) and the `command` of every script macro
 *    under packs/_source: the text that ships, whichever way
 *    tools/pack-data.mjs builds it, and so only what build:packs last wrote.
 *
 *    A legacy key is spelled where a string or template literal holds `-=` or
 *    `==` after a dot, or at its own start with no `+` joining it to what came
 *    before, followed by a name, or by a `${}` hole or a `+` that supplies
 *    one. Where the literal stands says what is done with the key, when it
 *    says anything:
 *
 *      written — a property name of an object literal, quoted or computed; the
 *                key of a member assignment; the key of a `[key, null]` entry;
 *                the path handed to setProperty.
 *      read    — the left operand of `in`; an operand of `===`, `!==`, `==`
 *                or `!=`; a `case` label; the key of a member that is looked
 *                up and not assigned; a property that a `{ … } = source`
 *                destructuring pattern takes; an argument of hasProperty,
 *                getProperty, hasOwn, hasOwnProperty, has, includes,
 *                startsWith or endsWith. A hook reads the key for as long as
 *                another package may still send it.
 *      neither — bound to a name, returned, an array element, an argument of
 *                any other call. What becomes of it is settled somewhere this
 *                does not follow.
 *
 *    A read passes. Written and neither both FAIL, and either may state why
 *    with `// legacy-key-ok: <reason>` on the line, or in a comment of its own
 *    on the line above; in a macro that is a line of its command. A literal
 *    that continues a `+` chain is read by what follows the chain and what
 *    encloses it, never by what stands before the chain.
 *
 *    Not seen: an operator that follows a hole or a `+` with no dot written
 *    before it in the same literal (`${path}-=${key}`), a key put together any
 *    other way (a prefix held in a name, `["-=", key].join("")`), and source
 *    outside scripts/ that is no macro command. */
const LEGACY_KEYS = {
  "-=": { name: "forced-deletion", value: "new foundry.data.operators.ForcedDeletion()" },
  "==": { name: "forced-replacement", value: "foundry.data.operators.ForcedReplacement.create(value)" },
};
const LEGACY_KEY_NAME = /^[\p{L}\p{N}_$]/u;
const LEGACY_KEY_READERS = new Set(["hasProperty", "getProperty", "hasOwn", "hasOwnProperty", "has", "includes", "startsWith", "endsWith"]);
const LEGACY_KEY_WRITERS = new Set(["setProperty"]);
// Words an expression follows, so a bracket after one opens a value of its own
// and neither indexes nor calls the word.
const EXPRESSION_AHEAD = new Set([...REGEX_AFTER_WORD, ...HEAD_WORDS, "switch", "catch"]);

// The first and last token of the literal tokens[k] is part of: a string is
// its own, and a template runs from its `template` token to its `templateTail`,
// past any template nested in one of its holes.
function literalSpan(tokens, k) {
  let first = k;
  let last = k;
  if (tokens[k].type === "string") return [first, last];
  for (let nested = 0; tokens[k].type !== "template" && first > 0; ) {
    const type = tokens[--first].type;
    if (type === "templateTail") nested++;
    else if (type === "template" && nested-- === 0) break;
  }
  for (let nested = 0; tokens[k].type !== "templateTail" && last < tokens.length - 1; ) {
    const type = tokens[++last].type;
    if (type === "template") nested++;
    else if (type === "templateTail" && nested-- === 0) break;
  }
  return [first, last];
}

// Whether tokens[k] ends an operand, so that a `[` or `(` straight after it
// indexes or calls it.
function endsOperandAt(tokens, k) {
  const tk = tokens[k];
  if (!tk) return false;
  if (tk.type === "ident") return !EXPRESSION_AHEAD.has(tk.value) || punctAt(tokens, k - 1, ".");
  if (tk.type !== "punct") return tk.type !== "template" && tk.type !== "templateMiddle";
  if (tk.value === "]" || (tk.value === "." && punctAt(tokens, k - 1, "?"))) return true;
  if (tk.value !== ")") return false;
  // The `)` closing an if, while, for or with head ends no operand: the
  // statement the head governs opens after it.
  const open = enclosingAt(tokens, k);
  return !(tokens[open - 1]?.type === "ident" && HEAD_WORDS.has(tokens[open - 1].value) && !punctAt(tokens, open - 2, "."));
}

/* The index just past the `+` concatenation that continues at tokens[k], where
 * k follows an operand: that operand's member accesses and calls, then for
 * each `+` one more operand — a literal, a name or a bracketed group — with
 * its own. Two operands with nothing between them end it, as a statement's
 * end does. */
function concatenationEnd(tokens, k) {
  const memberEnd = () => {
    let j = k;
    if (punctAt(tokens, j, "?") && punctAt(tokens, j + 1, ".")) j += punctAt(tokens, j + 2, "(") || punctAt(tokens, j + 2, "[") ? 2 : 1;
    if (punctAt(tokens, j, ".") && tokens[j + 1]?.type === "ident") return j + 2;
    return punctAt(tokens, j, "(") || punctAt(tokens, j, "[") ? closerOf(tokens, j) + 1 : -1;
  };
  for (;;) {
    for (let next; (next = memberEnd()) >= 0; ) k = next;
    if (!punctAt(tokens, k, "+")) return k;
    const operand = tokens[k + 1];
    if (operand?.type === "template") k = literalSpan(tokens, k + 1)[1] + 1;
    else if (operand?.type === "string" || operand?.type === "number" || (operand?.type === "ident" && !EXPRESSION_AHEAD.has(operand.value))) k += 2;
    else if (punctAt(tokens, k + 1, "(") || punctAt(tokens, k + 1, "[")) k = closerOf(tokens, k + 1) + 1;
    else return k;
  }
}

// The index of what directly encloses tokens[at]: the unclosed bracket before
// it, or the template text opening the ${} hole it stands in; -1 for neither.
function enclosingAt(tokens, at) {
  for (let depth = 0, k = at - 1; k >= 0; k--) {
    const tk = tokens[k];
    if (tk.type === "templateTail") k = literalSpan(tokens, k)[0];
    else if (tk.type === "template" || tk.type === "templateMiddle") return k;
    else if (tk.type !== "punct") continue;
    else if (")]}".includes(tk.value)) depth++;
    else if ("([{".includes(tk.value) && depth-- === 0) return k;
  }
  return -1;
}

/**
 * What the source does with the legacy key that the literal
 * tokens[first..last] spells, read from where the literal stands.
 * @returns {{ verdict: "written" | "read" | "neither", how: string }}
 */
function legacyKeyUse(tokens, first, last, operator) {
  const verdict = (verdict, how) => ({ verdict, how });
  const after = concatenationEnd(tokens, last + 1);
  const adjacent = (k) => tokens[k + 1]?.start === tokens[k].start + 1;
  // The right operand of a `+` says nothing by what precedes it: that is the
  // left operand's neighbour.
  const joined = punctAt(tokens, first - 1, "+");
  // Braces that are assigned from, `{ … } = source`, are a destructuring
  // pattern: a property named in one is taken, and nothing is written.
  const pattern = (brace) => punctAt(tokens, brace, "{") && assignmentAt(tokens, closerOf(tokens, brace) + 1);
  const taken = verdict("read", "a property a destructuring pattern takes");

  if (tokens[after]?.type === "ident" && tokens[after].value === "in") return verdict("read", "the left operand of `in`");
  if ((punctAt(tokens, after, "=") || punctAt(tokens, after, "!")) && punctAt(tokens, after + 1, "=") && adjacent(after)) return verdict("read", "an operand of a comparison");
  if (!joined && punctAt(tokens, first - 1, "=") && (punctAt(tokens, first - 2, "=") || punctAt(tokens, first - 2, "!")) && adjacent(first - 2)) {
    return verdict("read", "an operand of a comparison");
  }
  if (!joined && tokens[first - 1]?.type === "ident" && tokens[first - 1].value === "case" && !punctAt(tokens, first - 2, ".")) return verdict("read", "a `case` label");
  if (!joined && after === last + 1 && (punctAt(tokens, first - 1, "{") || punctAt(tokens, first - 1, ",")) && punctAt(tokens, after, ":")) {
    return pattern(enclosingAt(tokens, first)) ? taken : verdict("written", "a property name of an object literal");
  }

  const open = enclosingAt(tokens, first);
  if (open < 0) return verdict("neither", "a value bound, returned or passed on");
  if (tokens[open].type !== "punct") return verdict("neither", "a part of another template");
  const close = closerOf(tokens, open);
  if (tokens[open].value === "[") {
    if (endsOperandAt(tokens, open - 1)) {
      return assignmentAt(tokens, close + 1) ? verdict("written", "the key of a member assignment") : verdict("read", "the key of a member looked up");
    }
    if ((punctAt(tokens, open - 1, "{") || punctAt(tokens, open - 1, ",")) && punctAt(tokens, close + 1, ":")) {
      return pattern(enclosingAt(tokens, open)) ? taken : verdict("written", "a computed property name");
    }
    const entry = argumentsOf(tokens, open);
    const nullValue = entry.length === 2 && entry[1][1] - entry[1][0] === 1 && tokens[entry[1][0]].type === "ident" && tokens[entry[1][0]].value === "null";
    if (operator === "-=" && nullValue && last < entry[0][1]) return verdict("written", "the key of a [key, null] entry");
    return verdict("neither", "an array element");
  }
  if (tokens[open].value === "(") {
    // A group nothing calls is transparent: `("-=" + key) in changes`.
    if (!endsOperandAt(tokens, open - 1)) return legacyKeyUse(tokens, open, close, operator);
    const callee = tokens[punctAt(tokens, open - 1, ".") ? open - 3 : open - 1];
    const name = callee?.type === "ident" ? callee.value : null;
    if (LEGACY_KEY_READERS.has(name)) return verdict("read", `an argument of ${name}()`);
    if (LEGACY_KEY_WRITERS.has(name)) return verdict("written", `the path handed to ${name}()`);
    return verdict("neither", name ? `an argument of ${name}()` : "an argument of a call");
  }
  return verdict("neither", "a value bound, returned or passed on");
}

/**
 * Every legacy key the literals of `tokens` spell, with what the source does
 * with each.
 * @returns {{ at: number, key: string, operator: string, verdict: string, how: string }[]}
 *   `at` — the offset of the spelling in the source the tokens were read from
 */
function legacyKeyUses(tokens) {
  const uses = [];
  tokens.forEach((tk, k) => {
    if (!["string", "template", "templateMiddle", "templateTail"].includes(tk.type)) return;
    const text = tk.value;
    // The literal's own start opens a key unless a `+` joins it to what came
    // before; the text after a hole never does. Either may end in anything.
    const opensKey = (tk.type === "string" || tk.type === "template") && !punctAt(tokens, k - 1, "+");
    const continues = tk.type === "template" || tk.type === "templateMiddle" || punctAt(tokens, k + 1, "+");
    for (let p = 0; p + 1 < text.length; p++) {
      const operator = text.slice(p, p + 2);
      if (!Object.hasOwn(LEGACY_KEYS, operator) || (p ? text[p - 1] !== "." : !opensKey)) continue;
      const name = /^[^.]*/.exec(text.slice(p + 2))[0];
      if (name ? !LEGACY_KEY_NAME.test(name) : p + 2 < text.length || !continues) continue;
      const [first, last] = literalSpan(tokens, k);
      uses.push({ at: tk.start + 1 + p, key: `${operator}${name || "…"}`, operator, ...legacyKeyUse(tokens, first, last, operator) });
    }
  });
  return uses;
}

{
  const tally = { written: 0, neither: 0, read: 0, excused: 0 };
  // `where` names a macro's command, for a line counted inside one.
  const check = (file, where, src, tokens) => {
    const lines = src.split("\n");
    for (const use of legacyKeyUses(tokens)) {
      if (use.verdict === "read") {
        tally.read++;
        continue;
      }
      const lineNo = src.slice(0, use.at).split("\n").length;
      const above = lines[lineNo - 2] ?? "";
      if (lines[lineNo - 1].includes("legacy-key-ok:") || (/^\s*(?:\/\/|\/\*|\*)/.test(above) && above.includes("legacy-key-ok:"))) {
        tally.excused++;
        continue;
      }
      tally[use.verdict]++;
      const { name, value } = LEGACY_KEYS[use.operator];
      const found =
        use.verdict === "written"
          ? `written as ${use.how}`
          : `spelled as ${use.how}, where nothing written says whether it is written or only read`;
      fail(
        file,
        `${where}line ${lineNo}: legacy ${name} key "${use.key}" ${found} — Foundry 14 migrates the spelling wherever it merges or diffs data and logs a compatibility warning for every such key of every write. Write the bare key with the operator as its value: {key: ${value}}` +
          (use.verdict === "written" ? "" : "; spell a key that is only tested where the test is, as `key in changes` or hasProperty(changes, key)") +
          `; or state why not with "// legacy-key-ok: <reason>" on or just above the line` +
          (where ? " of the command. packs/_source is what build:packs writes: change the command where tools/pack-data.mjs builds it, then rebuild" : ""),
      );
    }
  };

  let scripts = 0;
  walk(path.join(ROOT, "scripts"), (full) => {
    if (!/\.m?js$/.test(full)) return;
    const mod = jsModule(full);
    if (!mod) return;
    scripts++;
    check(rel(full), "", mod.src, mod.tokens);
  });

  // A script macro wherever a pack source holds one: a Macro document, or one
  // embedded in another document.
  let commands = 0;
  walk(sourceRoot, (full) => {
    if (!full.endsWith(".json")) return;
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(full, "utf8"));
    } catch {
      return; // section 4 has already failed this file
    }
    const visit = (node) => {
      if (!node || typeof node !== "object") return;
      if (node.type === "script" && typeof node.command === "string") {
        commands++;
        check(rel(full), `macro "${node.name}" command `, node.command, tokenizeJs(node.command));
      }
      Object.values(node).forEach(visit);
    };
    visit(doc);
  });
  // A Macro pack with no source here ships commands this read none of.
  for (const pack of module_?.packs ?? []) {
    if (pack.type !== "Macro" || existsExact(`packs/_source/${pack.name}`)) continue;
    fail(
      "module.json",
      `declared Macro pack "${pack.name}" has no packs/_source/${pack.name}, so the commands it ships were not read for legacy update keys — run npm run build:packs, which writes packs/_source from tools/pack-data.mjs`,
    );
  }

  const spellings = tally.written + tally.neither + tally.read + tally.excused;
  console.log(
    `validate: legacy update keys checked ${spellings} "-=" or "==" key spelling${spellings === 1 ? "" : "s"} in ${scripts} script${scripts === 1 ? "" : "s"} under scripts/ ` +
      `and ${commands} macro command${commands === 1 ? "" : "s"} in packs/_source: ${tally.written} written, ${tally.neither} neither written nor read where spelled, ${tally.read} read` +
      (tally.excused ? `; ${tally.excused} passed on legacy-key-ok` : ""),
  );
}

/* 9b. The retired `{ value, max }` item quantity. A Physical Item keeps its
 *    count as a plain whole number at `system.quantity`, and the module reads
 *    a count only through `quantityOf` (scripts/lib/storage-logic.mjs), the one
 *    place that still answers the object shape an item copy saved in a flag
 *    before the field was flattened carries. Source that writes the object,
 *    reads a member off it or names its path past that seam breaks on a live
 *    item without any offline suite noticing.
 *
 *    A SOURCE-TEXT match on 2b's tokens over scripts/ and tools/ (.mjs and .js,
 *    the unit suites and tools/e2e included), so a comment or a string that
 *    only describes the shape is not one. Three forms fail:
 *
 *      object  — a `quantity` property whose value holds an object literal
 *                that opens with `value` or `max`, in either arm of a
 *                conditional or inside a call's arguments;
 *      member  — `quantity` followed by `.` or `?.` and then `value` or `max`;
 *      path    — a string or the last text of a template that ends in
 *                `quantity.value` or `quantity.max`, an update or index path.
 *
 *    Each may state why with `// quantity-shape-ok: <reason>` on the line, or
 *    in a comment of its own on the line above; an escape with no reason does
 *    not count. A numeric `quantity` of another domain (a roster count) has
 *    neither a `.value` after it nor an object for a value, and passes.
 *
 *    Not seen: the shape reached through a name that does not spell the word
 *    (`const q = item.system.quantity; q.value`), a key or member put together
 *    at run time, a computed `["quantity"]` key, and a path held in pieces. */
const QUANTITY_SHAPE_KEYS = new Set(["value", "max"]);
const QUANTITY_PATH_END = /quantity\.(?:value|max)$/;

/**
 * Every spelling of the retired item quantity object in `tokens`.
 * @returns {{ at: number, form: "object" | "member" | "path" }[]}
 *   `at` — the offset of the spelling in the source the tokens were read from
 */
function quantityShapeUses(tokens) {
  const uses = [];
  const shapeKeyAt = (k) => ["ident", "string"].includes(tokens[k]?.type) && QUANTITY_SHAPE_KEYS.has(tokens[k].value);
  const opensWithShapeKey = (open) => shapeKeyAt(open + 1) && [":", ",", "}"].includes(tokens[open + 2]?.value);
  // An object literal reached from the value at tokens[from, to) through a
  // conditional, a group or a call; one that does not open with the shape is
  // another record, and nothing inside it is read.
  const retiredObjectIn = (from, to) => {
    for (let j = from; j < to; j++) {
      if (!punctAt(tokens, j, "{")) continue;
      if (opensWithShapeKey(j)) return true;
      j = closerOf(tokens, j);
    }
    return false;
  };
  tokens.forEach((tk, k) => {
    if ((tk.type === "string" || tk.type === "templateTail") && QUANTITY_PATH_END.test(tk.value)) uses.push({ at: tk.start, form: "path" });
    if ((tk.type !== "ident" && tk.type !== "string") || tk.value !== "quantity") return;
    // A property name: after `{` or `,` and before `:`, which a conditional's
    // arm (after `?` or `:`) never is.
    if ((punctAt(tokens, k - 1, "{") || punctAt(tokens, k - 1, ",")) && punctAt(tokens, k + 1, ":")) {
      if (retiredObjectIn(k + 2, expressionEnd(tokens, k + 2))) uses.push({ at: tk.start, form: "object" });
      return;
    }
    const member = k + (punctAt(tokens, k + 1, "?") && punctAt(tokens, k + 2, ".") ? 3 : punctAt(tokens, k + 1, ".") ? 2 : 0);
    if (tk.type === "ident" && member > k && tokens[member]?.type === "ident" && QUANTITY_SHAPE_KEYS.has(tokens[member].value)) {
      uses.push({ at: tk.start, form: "member" });
    }
  });
  return uses;
}

{
  const FORMS = {
    object: "an object literal with the retired {value, max} shape as the value of a quantity property",
    member: "a .value or .max read off a quantity",
    path: "an update or index path into the value or max of a quantity",
  };
  let files = 0;
  let spellings = 0;
  let excused = 0;
  const check = (full) => {
    if (!/\.m?js$/.test(full) || full.split(path.sep).includes("node_modules")) return;
    const mod = jsModule(full);
    if (!mod) return;
    files++;
    const lines = mod.src.split("\n");
    const excuses = (line) => /(?:\/\/|\/\*)[^\n]*quantity-shape-ok:\s*(?!\*\/)\S/.test(line);
    for (const use of quantityShapeUses(mod.tokens)) {
      spellings++;
      const lineNo = mod.src.slice(0, use.at).split("\n").length;
      // The line above excuses the spelling only as a comment of its own: a
      // comment trailing code there is about that line.
      const above = lines[lineNo - 2] ?? "";
      if (excuses(lines[lineNo - 1]) || (/^\s*(?:\/\/|\/\*|\*)/.test(above) && excuses(above))) {
        excused++;
        continue;
      }
      fail(
        rel(full),
        `line ${lineNo}: ${FORMS[use.form]} — core keeps a Physical Item's count as a plain whole number at system.quantity, and quantityOf (scripts/lib/storage-logic.mjs) is the one reader of the retired object. Read and write the integer, or state why not with "// quantity-shape-ok: <reason>" on or just above the line`,
      );
    }
  };
  walk(path.join(ROOT, "scripts"), check);
  walk(path.join(ROOT, "tools"), check);
  console.log(
    `validate: quantity shape checked ${spellings} retired {value, max} spelling${spellings === 1 ? "" : "s"} in ${files} file${files === 1 ? "" : "s"} under scripts/ and tools/` +
      (excused ? `; ${excused} passed on quantity-shape-ok` : ""),
  );
}

/* 9c. No call of the library's whole-shelf readers in scripts/ outside the
 *    library itself and the importer: `libraryItems`, `libraryActors`,
 *    `libraryDocs` and `whenReady` answer what a shelf holds (or, for
 *    `whenReady`, load every shelf), and nothing loads a shelf on a read, so a
 *    feature reads the index (`libraryRows`, `libraryHeld`) or awaits
 *    `libraryDocsWhere`. The template packages stand beside the importer: their
 *    actions await `loadLibrary` first, as does `resolveBaseDoc`. Read from 2b's
 *    tokens, so a call in a comment or a string is not one. */
const WHOLE_SHELF_READERS = new Set(["libraryItems", "libraryActors", "libraryDocs", "whenReady"]);
const WHOLE_SHELF_OWNERS = /^scripts\/(?:lib\/library\.mjs|importer\/|classes\/template-packages\.mjs$)/;
let wholeShelfCalls = 0;
walk(path.join(ROOT, "scripts"), (full) => {
  if (!/\.m?js$/.test(full) || WHOLE_SHELF_OWNERS.test(rel(full))) return;
  const mod = jsModule(full);
  if (!mod) return;
  const t = mod.tokens;
  for (let k = 0; k < t.length; k++) {
    if (t[k].type !== "ident" || !WHOLE_SHELF_READERS.has(t[k].value) || !punctAt(t, k + 1, "(")) continue;
    wholeShelfCalls++;
    const lineNo = mod.src.slice(0, t[k].start).split("\n").length;
    fail(
      rel(full),
      `line ${lineNo}: ${t[k].value}() is a whole-shelf reader, and nothing loads a shelf on a read. Read the index (libraryRows, libraryHeld) or await libraryDocsWhere; a file whose actions await loadLibrary before each read joins WHOLE_SHELF_OWNERS`,
    );
  }
});
console.log(`validate: whole-shelf library readers called ${wholeShelfCalls} time${wholeShelfCalls === 1 ? "" : "s"} outside the library and the importer`);

/* 10. IP leak scan — licensed book material must never reach a public repo or a
 *    release artifact. The release workflow scans the tree as a step of its own
 *    and passes that verdict in as ACKS_IP_SCAN_VERDICT, so the same scan is
 *    not repeated here when it is `clean`; it then scans the built zip after.
 *    Run by hand, the scan runs here and you find out before the push. */
if (scanning) {
  const scan = await scanning;
  process.stdout.write(scan.output);
  if (scan.status !== 0) failed = true; // its own output already names the offending paths
} else if (scanStandsDown && fs.existsSync(ipScan)) {
  console.log("validate: IP leak scan not run here: ACKS_IP_SCAN_VERDICT=clean, the workflow's tree scan already returned clean");
}

/* 11. Optional module-owned extra validation. A repo drops tools/validate-extra.mjs
 *    for checks specific to it (e.g. an IP-safety lint); the canonical validator
 *    runs it here so `npm run validate` stays the single entry point. It should
 *    exit non-zero on failure. Modules without the file skip this cleanly. */
if (validatingExtra) {
  const extra = await validatingExtra;
  process.stdout.write(extra.output);
  if (extra.status !== 0) failed = true; // its own output already explains the failure
}

if (failed) process.exit(1);
console.log("validate: scripts, templates, JSON, packs, module.json, i18n, and namespacing OK");
