// @ts-check
/**
 * The template half of the analysis stage. Two published linters judge every
 * template, and this hands them the files and presents what they find:
 *
 * - html-validate (`html-validate.config.mjs`): markup, accessibility, what
 *   stands inside a `<summary>`, and a literal id.
 * - Biome's `noUndeclaredClasses`: a class no stylesheet of the module
 *   declares. Only `acks-` classes are kept, since Foundry's own sheets are not here.
 *
 * Neither keeps a record of accepted findings, so `template-suppressions.json`
 * holds a count for each file and rule, in the shape ESLint writes. A count
 * above it fails, and so does one below it until the record is written again:
 *
 *   node analysis/templates.mjs [--record]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BLANK, toHtml } from "./handlebars-html.mjs";

/** @typedef {{ file: string, line: number, rule: string, message: string }} Finding */
/** @typedef {Record<string, Record<string, { count: number }>>} Counts */

const ROOT = path.resolve(import.meta.dirname, "..");
const MODULES = path.join(import.meta.dirname, "node_modules");
const RECORD = path.join(import.meta.dirname, "template-suppressions.json");
const TEMPLATES = "templates";
const SHEETS = ["styles", "vendor/acks-design"];
/** 256 MiB of a child's output. */
const BUFFER = 268_435_456;
/** What a computed character is to Biome: a digit stands in a class name and in a `style` value alike. */
const DIGIT = "0";
/** A class of the module's own, whole: a run of digits as long as the shortest tag is a part the template computes. */
const OWN_CLASS = /^The CSS class (?<name>acks-(?!\S*0{5})\S+) is not defined/u;

/**
 * Run a linter and read the report it prints as JSON, or writes to `file`. It throws where there is none.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {string} [file]
 * @returns {unknown}
 */
function report(cwd, args, file) {
  const { stdout, stderr } = spawnSync(process.execPath, args, { cwd, encoding: "utf8", maxBuffer: BUFFER });
  let text = stdout;
  if (file !== undefined) text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  if (!text.trim()) throw new Error(`${path.basename(args[0] ?? "")} printed no report: ${stderr}`);
  return JSON.parse(text);
}

/**
 * html-validate exits as soon as it has printed, which cuts a piped report at
 * the pipe's 64 KiB on Linux, so it writes its report to a file.
 *
 * @returns {Finding[]}
 */
function markup() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "acks-markup-"));
  const file = path.join(scratch, "report.json");
  const args = [path.join(MODULES, "html-validate/bin/html-validate.mjs"), "--config", path.join(import.meta.dirname, "html-validate.config.mjs"), "--ext", "hbs", "--formatter", `json=${file}`, TEMPLATES];
  /** @type {{ filePath: string, messages: { ruleId: string, line: number, message: string }[] }[]} */
  let results;
  try {
    results = /** @type {typeof results} */ (report(ROOT, args, file));
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return results.flatMap(({ filePath, messages }) => messages.map(({ ruleId, line, message }) => ({ file: path.relative(ROOT, path.resolve(ROOT, filePath)).replaceAll("\\", "/"), line, rule: ruleId, message })));
}

/**
 * Biome reads a stylesheet only where the page links it, so each template is
 * written to a scratch folder as a page that links every sheet on its first line.
 *
 * @returns {Finding[]}
 */
function classes() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "acks-templates-"));
  try {
    for (const dir of SHEETS) fs.cpSync(path.join(ROOT, dir), path.join(scratch, dir), { recursive: true });
    const sheets = SHEETS.flatMap((dir) => fs.readdirSync(path.join(ROOT, dir)).filter((name) => name.endsWith(".css")).map((name) => `${dir}/${name}`));
    const files = fs.readdirSync(path.join(ROOT, TEMPLATES), { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".hbs"));
    for (const file of files) {
      const page = path.join(scratch, TEMPLATES, `${file}.html`);
      const up = path.relative(path.dirname(page), scratch).replaceAll("\\", "/");
      fs.mkdirSync(path.dirname(page), { recursive: true });
      const links = sheets.map((sheet) => `<link rel="stylesheet" href="${up}/${sheet}">`).join("");
      fs.writeFileSync(page, links + toHtml(fs.readFileSync(path.join(ROOT, TEMPLATES, file), "utf8")).replaceAll(BLANK, DIGIT));
    }
    fs.writeFileSync(path.join(scratch, "biome.json"), JSON.stringify({ root: true, html: { experimentalFullSupportEnabled: true, linter: { enabled: true } }, linter: { rules: { preset: "none", nursery: { noUndeclaredClasses: "error" } } } }));
    const { summary, diagnostics } = /** @type {{ summary: { unchanged: number }, diagnostics: { category: string, message: string, location: { path: string, start: { line: number } } }[] }} */ (report(scratch, [path.join(MODULES, "@biomejs/biome/bin/biome"), "lint", "--reporter=json", "--max-diagnostics=none", TEMPLATES]));
    if (summary.unchanged !== files.length) throw new Error(`Biome read ${summary.unchanged} of ${files.length} templates`);
    return diagnostics
      .filter(({ category, message }) => !category.endsWith("/noUndeclaredClasses") || OWN_CLASS.test(message))
      .map(({ category, message, location }) => ({ file: location.path.replaceAll("\\", "/").replace(/\.html$/u, ""), line: location.start.line, rule: `biome/${path.posix.basename(category)}`, message }));
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Count the findings by file and rule, each in order of its name.
 *
 * @param {Finding[]} findings
 * @returns {Counts}
 */
function count(findings) {
  /** @type {Counts} */
  const counts = {};
  for (const { file, rule } of findings.toSorted((a, b) => (`${a.file} ${a.rule}` < `${b.file} ${b.rule}` ? -1 : 1))) {
    counts[file] ??= {};
    counts[file][rule] ??= { count: 0 };
    counts[file][rule].count++;
  }
  return counts;
}

/**
 * Lint every template and print what the record does not hold.
 *
 * @param {boolean} [record] write the record from what is found instead
 * @returns {number} an exit status
 */
export function templates(record = false) {
  const findings = [...markup(), ...classes()];
  const found = count(findings);
  if (record) {
    fs.writeFileSync(RECORD, `${JSON.stringify(found, undefined, 2)}\n`);
    console.log(`${findings.length} finding(s) recorded`);
    return 0;
  }
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(RECORD, "utf8"));
  const held = /** @type {Counts} */ (parsed);
  const over = findings.filter(({ file, rule }) => (found[file]?.[rule]?.count ?? 0) > (held[file]?.[rule]?.count ?? 0));
  for (const { file, line, rule, message } of over) console.error(`${file}:${line}  ${message}  ${rule}`);
  const under = Object.entries(held).flatMap(([file, rules]) => Object.entries(rules).filter(([rule, entry]) => (found[file]?.[rule]?.count ?? 0) < entry.count).map(([rule]) => `${file}  ${rule}`));
  for (const entry of under) console.error(`${entry}: fewer findings than the record holds; run \`node analysis/templates.mjs --record\``);
  return over.length || under.length ? 1 : 0;
}

if (process.argv[1] === import.meta.filename) process.exitCode = templates(process.argv.includes("--record"));
