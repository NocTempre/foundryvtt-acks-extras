/**
 * The mechanical half of the Playwright spec writing rule, read by
 * `validate-extra.mjs`. It reads a file's code with its comments cut, and
 * refuses a spec that:
 *
 *   - imports anything but `fixtures.mjs`, or holds a call no spec makes;
 *   - calls `live(import.meta.url)` other than once;
 *   - has a `test(` with no `replaces` annotation, or one that asserts
 *     nothing, through its own body or the file's functions it calls;
 *   - names a `label("KEY")` that `lang/en.json` lacks;
 *   - selects by a class, or by position with `.nth(` or an `:nth-*`,
 *     `:first-child`-style pseudo-class (`.first()` and `.last()` pick among
 *     alike matches and stay);
 *   - types a wording as the text it selects by, in `getByText`,
 *     `getByLabel`, `getByTitle`, `getByPlaceholder`, `getByAltText`, a
 *     `getByRole` name or a `hasText`: the module's own words come through
 *     `label(key)`, core's through `coreLabel(page, key)`, and a figure or an
 *     invented name may be typed;
 *   - writes a module flag in setup data, since state held in a flag is made
 *     by its own dialog;
 *   - blocks a test on a missing import with no ` @corpus` at its title's end;
 *   - attaches to the report, since a trace holds page text.
 *
 * The harness's own files are held to the wording rule alone
 * (`wordingProblems`): core's window chrome has no hook but its classes.
 *
 * What no check here decides, and a spec still keeps:
 *
 *   - it opens a surface from Foundry's own where it has one: a directory, a
 *     sheet's tab, a scene control, a context menu;
 *   - it asserts a visible result, and the stored document where the surface
 *     writes, on the seat that should see it and, where ownership matters, on
 *     the seat that should not;
 *   - a figure is read from the world and compared with what the surface
 *     shows, never seeded;
 *   - a fault common to several specs is the harness's, counted once there.
 */
import path from "node:path";

/** Spellings a spec never holds, each with what to say of it. */
const BANNED = [
  [/\bevaluate(?:All|Handle)?\b/u, "evaluate"],
  [/\b(?:import|require)\s*\(/u, "a dynamic import"],
  [/\/scripts\//u, "/scripts/"],
  [/acksExtras/u, "acksExtras"],
  [/waitForTimeout/u, "waitForTimeout"],
  [/\.only\b/u, ".only"],
  [/\.skip\b/u, ".skip"],
  [/\.attach\(/u, "an attachment (a trace holds page text)"],
];
const REPLACES = /type:\s*["']replaces["']\s*,\s*description:\s*["'][^"']+["']/u;
/** A call that asserts: Playwright's own, or a harness helper that expects. */
const ASSERTS = /\bexpect\b|\b(?:stored|storedSetting|heldVariations|allWent|opens|shut|resizes|openSheet|viewScene)\(/u;
/** A pick by position, in a selector. */
const NTH = /:nth-|:(?:first|last|only)-(?:child|of-type)\b|>>\s*nth=/u;
/** Where a spec gives the text it selects by. */
const TEXT_ARG = /\b(getByText|getByLabel|getByTitle|getByPlaceholder|getByAltText)\(\s*/gu;
const ROLE = /\bgetByRole\(\s*(["'])\w+\1\s*,\s*\{/gu;
const HAS_TEXT = /\bhas(?:Not)?Text:\s*/gu;
/** An object key naming the module's flag scope: `"acks-extras": …` or `"flags.acks-extras…": …`. */
const FLAG_KEY = /(["'])(?:flags\.)?acks-extras(?:\.[^"']*)?\1\s*:/u;

/** Whether `key` is a string in a lang file, whether flat or nested. */
const hasKey = (lang, key) => typeof (lang[key] ?? key.split(".").reduce((at, part) => at?.[part], lang)) === "string";

/** A file's code with its comments cut. */
const codeOf = (text) => text.replaceAll(/\/\*[\s\S]*?\*\//gu, "").replaceAll(/(^|\s)\/\/.*$/gmu, "$1");

/** A literal's text with each `${…}` part, braces inside it included, read as `stand`. */
function interpolated(text, stand) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "$" || text[i + 1] !== "{") { out += text[i]; continue; }
    let depth = 0;
    for (i += 1; i < text.length; i++) if ((depth += { "{": 1, "}": -1 }[text[i]] ?? 0) === 0) break;
    out += stand;
  }
  return out;
}

/** Every string and template literal of `code`, its `${…}` parts each read as `X`. */
const literals = (code) => [...code.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/gu)].map((m) => interpolated(m[2], "X"));

/**
 * The literal or regular expression starting at `at`, past any white space, as
 * the text it stands for, its escapes and `${…}` parts cut; null where none
 * starts there.
 */
function tokenAt(code, at) {
  const m = /^\s*(?:(["'`])((?:\\.|(?!\1)[^\\])*)\1|\/((?:\\.|[^\\/\n])+)\/)/u.exec(code.slice(at));
  if (!m) return null;
  return interpolated(m[2] ?? m[3], "").replaceAll(/\\./gu, "");
}

/** Whether a text a spec selects by is a wording: two letters running. */
const isWording = (text) => text !== null && /\p{L}{2}/u.test(text);

/** The class a selector-like literal names, or null: `.name` outside an attribute or a quoted value. */
function classIn(literal) {
  if (!/^(?:\.[A-Za-z_-]|[#*])|[[\]>:]/u.test(literal)) return null;
  const bare = literal.replaceAll(/\[[^\]]*\]/gu, "").replaceAll(/(["'])(?:(?!\1).)*\1/gu, "");
  return bare.match(/\.[A-Za-z_-][\w-]*/u)?.[0] ?? null;
}

/**
 * The wordings a file types as the text it selects by, as sentences.
 * `code` has its comments cut.
 */
export function wordingProblems(code) {
  const problems = [];
  const say = (where, text) => problems.push(`types the wording "${text}" in ${where}; select by label(key), or coreLabel(page, key) for core's words`);
  for (const m of code.matchAll(TEXT_ARG)) {
    const text = tokenAt(code, m.index + m[0].length);
    if (isWording(text)) say(m[1], text);
  }
  for (const m of code.matchAll(ROLE)) {
    const open = m.index + m[0].length;
    const close = code.indexOf("}", open);
    const name = /\bname:\s*/u.exec(code.slice(open, close));
    if (name) {
      const text = tokenAt(code, open + name.index + name[0].length);
      if (isWording(text)) say("a getByRole name", text);
    }
  }
  for (const m of code.matchAll(HAS_TEXT)) {
    const text = tokenAt(code, m.index + m[0].length);
    if (isWording(text)) say("a hasText", text);
  }
  return problems;
}

/**
 * Each `test(` of `code` with its title and its text: its own, then that of
 * every function of the file it calls, followed through.
 */
function testsOf(code) {
  const defs = [...code.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\s+(\w+)|const\s+(\w+)\s*=)/gmu)].map((m) => ({ at: m.index, name: m[1] ?? m[2] }));
  const heads = [...code.matchAll(/(?<![\w$.])test\(/gu)].map((m) => m.index);
  const ends = [...defs.map((d) => d.at), ...heads, code.length].sort((a, b) => a - b);
  const span = (at) => code.slice(at, ends.find((e) => e > at));
  const bodies = defs.map((d) => ({ ...d, text: span(d.at) }));
  return heads.map((at) => {
    let text = span(at);
    const seen = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const d of bodies) {
        if (seen.has(d.name) || !new RegExp(`\\b${d.name}\\b`, "u").test(text)) continue;
        seen.add(d.name);
        text += d.text;
        grew = true;
      }
    }
    return { at, title: tokenAt(code, at + "test(".length) ?? "", text };
  });
}

/**
 * What is wrong with one spec: an array of sentences, empty when it is sound.
 * `file` is its absolute path, `e2e` the harness directory, `lang` the parsed
 * `lang/en.json`.
 */
export function specProblems(file, text, e2e, lang) {
  const code = codeOf(text);
  const problems = [];
  for (const [, from] of [...code.matchAll(/\bfrom\s*["']([^"']+)["']/gu), ...code.matchAll(/^\s*import\s*["']([^"']+)["']/gmu)]) {
    if (path.resolve(path.dirname(file), from) !== path.join(e2e, "fixtures.mjs")) problems.push(`imports ${from}; a spec imports fixtures.mjs alone`);
  }
  for (const [re, name] of BANNED) if (re.test(code)) problems.push(`holds ${name}, which a spec never does`);
  const lives = code.match(/\blive\(\s*import\.meta\.url\s*\)/gu)?.length ?? 0;
  if (lives !== 1) problems.push(`calls live(import.meta.url) ${lives} time(s); a spec calls it once, at the top`);
  const marked = [...code.matchAll(/\b(\w+)\s*=\s*\{\s*annotation:\s*\{\s*(type:\s*["']replaces["'][^}]*)\}/gu)].filter((m) => REPLACES.test(m[2])).map((m) => m[1]);
  for (const t of testsOf(code)) {
    const head = code.slice(t.at, code.indexOf("=>", t.at));
    if (!REPLACES.test(head) && marked.every((name) => !new RegExp(`,\\s*${name}\\s*,`, "u").test(head))) problems.push(`a test( at offset ${t.at} has no replaces annotation naming a row or a walk`);
    if (!ASSERTS.test(t.text.slice(head.length))) problems.push(`the test "${t.title}" asserts nothing`);
    if (/\bblocked\(\s*["'`]needs import/u.test(t.text) && !t.title.endsWith(" @corpus")) problems.push(`the test "${t.title}" blocks on a missing import and its title does not end with " @corpus"`);
  }
  for (const [, key] of code.matchAll(/\blabel\(\s*["'`]([^"'`$]+)["'`]/gu)) if (!hasKey(lang, key)) problems.push(`label("${key}") is not a key of lang/en.json`);
  for (const literal of literals(code)) {
    const name = classIn(literal);
    if (name) problems.push(`selects by the class ${name} in "${literal}"; a spec selects by data-action, a field's name, or a role named with label(key)`);
    if (NTH.test(literal)) problems.push(`picks by position in "${literal}"; a spec selects by what an element is`);
  }
  if (/\.nth\(/u.test(code)) problems.push("picks by position with .nth(; a spec selects by what an element is");
  problems.push(...wordingProblems(code));
  if (FLAG_KEY.test(code)) problems.push("writes a module flag in its setup; state held in a flag is made by its own dialog");
  return problems;
}

/** What is wrong with one of the harness's own files: its typed wordings, as `wordingProblems` gives them. */
export function harnessProblems(text) {
  return wordingProblems(codeOf(text));
}
