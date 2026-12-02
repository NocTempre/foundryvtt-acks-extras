/**
 * The mechanical half of the Playwright spec writing rule, read by
 * `validate-extra.mjs`: what a spec file must not import or call, that every
 * `test(` is annotated `replaces`, and that every `label("KEY")` names a key
 * `lang/en.json` holds. It reads the file's code with its comments cut.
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
];
const REPLACES = /type:\s*["']replaces["']\s*,\s*description:\s*["'][^"']+["']/u;

/** Whether `key` is a string in a lang file, whether flat or nested. */
const hasKey = (lang, key) => typeof (lang[key] ?? key.split(".").reduce((at, part) => at?.[part], lang)) === "string";

/**
 * What is wrong with one spec: an array of sentences, empty when it is sound.
 * `file` is its absolute path, `e2e` the harness directory, `lang` the parsed
 * `lang/en.json`.
 */
export function specProblems(file, text, e2e, lang) {
  const code = text.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/(^|\s)\/\/.*$/gmu, "$1");
  const problems = [];
  for (const [, from] of [...code.matchAll(/\bfrom\s*["']([^"']+)["']/gu), ...code.matchAll(/^\s*import\s*["']([^"']+)["']/gmu)]) {
    if (path.resolve(path.dirname(file), from) !== path.join(e2e, "fixtures.mjs")) problems.push(`imports ${from}; a spec imports fixtures.mjs alone`);
  }
  for (const [re, name] of BANNED) if (re.test(code)) problems.push(`holds ${name}, which a spec never does`);
  const marked = [...code.matchAll(/\b(\w+)\s*=\s*\{\s*annotation:\s*\{\s*(type:\s*["']replaces["'][^}]*)\}/gu)].filter((m) => REPLACES.test(m[2])).map((m) => m[1]);
  for (const m of code.matchAll(/\btest\(/gu)) {
    const head = code.slice(m.index, code.indexOf("=>", m.index));
    if (!REPLACES.test(head) && !marked.some((name) => new RegExp(`,\\s*${name}\\s*,`, "u").test(head))) problems.push(`a test( at offset ${m.index} has no replaces annotation naming a row or a walk`);
  }
  for (const [, key] of code.matchAll(/\blabel\(\s*["'`]([^"'`$]+)["'`]/gu)) if (!hasKey(lang, key)) problems.push(`label("${key}") is not a key of lang/en.json`);
  return problems;
}
