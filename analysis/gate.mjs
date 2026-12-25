// @ts-check
/**
 * The static-analysis stage of the commit gate, run from the repository root
 * (`npm run analyze`). It runs the tools as they come and judges nothing itself:
 *
 * - ESLint over the `.mjs` files the change writes, and those whose record it
 *   changes, where a finding the bulk suppressions file records for that file
 *   and rule passes and a new one fails.
 * - ESLint's whole-tree rules (`eslint.tree.config.mjs`) over every file, with no
 *   comment that waives a finding and a record that fails until it is pruned.
 * - ESLint's rule for a recorded throw the change touches (`eslint.touched.config.mjs`).
 * - stylelint over every stylesheet, held to its own bulk suppressions file.
 * - Color.js over the style control board, for the contrast floor (`contrast.mjs`).
 * - Culori and Color.js over the same board, for the distance between two meanings (`distance.mjs`).
 * - html-validate and Biome over every template (`templates.mjs`).
 * - markdownlint over every document, with no record: none of its findings stand.
 * - secretlint over every file, for what only this machine should know (`local-details.mjs`).
 * - knip over every file, held to the count of unused exports it found (`UNUSED`).
 * - The TypeScript type check over the whole program, which reports every file
 *   that opens with `// @ts-check`.
 * - A file the change adds opens with `// @ts-check`, so it is checked from
 *   its first commit.
 *
 *   node analysis/gate.mjs [<path> ...]   the paths named, or else what the change writes
 *   node analysis/gate.mjs --fix [...]    the same, with ESLint, stylelint and markdownlint applying their own fixes first
 *   node analysis/gate.mjs --tally        findings left, by subsystem
 *   node analysis/gate.mjs --prune [...]  ESLint alone over the paths named, or every tracked file, lowering the
 *                                         record to what it finds; fails where a file holds more than its record
 *
 * A prune reads the types of every file a linted one imports, so it runs on a
 * tree that holds no uncommitted change.
 *
 * What the change writes is the index against `ACKS_GATE_BASE` (the commit
 * tool sets it to the base it gates on), or against HEAD.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { contrast } from "./contrast.mjs";
import { distance } from "./distance.mjs";
import { localDetails } from "./local-details.mjs";
import { templates } from "./templates.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const HERE = path.relative(ROOT, import.meta.dirname).replaceAll("\\", "/");
const ESLINT = path.join(import.meta.dirname, "node_modules/eslint/bin/eslint.js");
const STYLELINT = path.join(import.meta.dirname, "node_modules/stylelint/bin/stylelint.mjs");
const TSC = path.join(import.meta.dirname, "node_modules/typescript-native/bin/tsc");
const MARKDOWNLINT = path.join(import.meta.dirname, "node_modules/markdownlint-cli2/markdownlint-cli2-bin.mjs");
const BIOME = path.join(import.meta.dirname, "node_modules/@biomejs/biome/bin/biome");
const KNIP = path.join(import.meta.dirname, "node_modules/knip/bin/knip.js");
/** What knip reports today. It only goes down: a change that clears some lowers it. */
const UNUSED = "1467";
const SUPPRESSIONS = `${HERE}/eslint-suppressions.json`;
/** The trees ESLint and the type check read; `vendor/` is code the module ships and did not write. */
const SOURCE = /^(?:(?:scripts|tools|\.claude)\/(?!.*\/vendor\/).*|analysis\/[^/]+)\.mjs$/u;
/** A file's opening line, after a shebang where one stands first. */
const CHECKED = /^(?:#![^\n]*\n)?\/\/ @ts-check\r?\n/u;
/** Characters of paths one command takes: Windows refuses a line past 32,767, and the type rules hold more memory with each file. */
const LINE = 12_000;
/** The typed rules need more than Node's own 4 GiB over a few dozen test files. */
const HEAP = "--max-old-space-size=8192";
/** 256 MiB of a child's output. */
const BUFFER = 268_435_456;

/**
 * Run a command from the root, its output passed through.
 *
 * @param {string[]} args
 * @returns {number} its exit status, 1 where it was killed.
 */
function run(args) {
  const { error, status } = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
  if (error) console.error(`analyze: ${args.find((arg) => !arg.startsWith("-"))} did not run: ${error.message}`);
  return status ?? 1;
}

/**
 * Split paths into lists that each fit on a command line.
 *
 * @param {string[]} files
 * @returns {string[][]}
 */
function batches(files) {
  /** @type {string[][]} */
  const out = [];
  let room = 0;
  for (const file of files) {
    room -= file.length + 1;
    if (room < 0) {
      out.push([]);
      room = LINE - file.length;
    }
    out.at(-1)?.push(file);
  }
  return out;
}

/**
 * Run git from the root.
 *
 * @param {string[]} args
 */
function git(args) {
  return spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: BUFFER }).stdout.split("\n").filter(Boolean);
}

/**
 * The type check's findings, by the path it names.
 *
 * @param {string} config
 * @returns {Map<string, number>}
 */
function typeFindings(config) {
  const out = spawnSync(process.execPath, [TSC, "-p", config, "--pretty", "false"], { cwd: ROOT, encoding: "utf8", maxBuffer: BUFFER }).stdout;
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const match of out.matchAll(/^(?<file>[^(\n]+)\(\d+,\d+\): error TS/gmu)) {
    const file = path.relative(ROOT, path.resolve(ROOT, match.groups?.["file"] ?? "")).replaceAll("\\", "/");
    counts.set(file, (counts.get(file) ?? 0) + 1);
  }
  return counts;
}

/**
 * Add a count to its subsystem's total: `scripts/<feature>`, else the top folder.
 *
 * @param {Map<string, number>} totals
 * @param {string} file
 * @param {number} count
 */
function addTo(totals, file, count) {
  const parts = file.split("/");
  const key = parts[0] === "scripts" && parts.length > 2 ? `${parts[0]}/${parts[1]}` : (parts[0] ?? file);
  totals.set(key, (totals.get(key) ?? 0) + count);
}

/** Print the findings left: the lint findings recorded, and every type finding the strict whole-program check reports. */
function tally() {
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(path.join(ROOT, SUPPRESSIONS), "utf8"));
  const recorded = /** @type {Record<string, Record<string, { count: number }>>} */ (parsed);
  /** @type {Map<string, number>} */
  const lint = new Map();
  for (const [file, rules] of Object.entries(recorded)) {
    addTo(lint, file, Object.values(rules).reduce((sum, rule) => sum + rule.count, 0));
  }
  const tracked = new Set(git(["ls-files", "--", "scripts", "tools", ".claude", HERE]));
  /** @type {Map<string, number>} */
  const types = new Map();
  for (const [file, count] of typeFindings(`${HERE}/tsconfig.full.json`)) {
    if (SOURCE.test(file) && tracked.has(file)) addTo(types, file, count);
  }
  const keys = [...new Set([...lint.keys(), ...types.keys()])].sort();
  for (const key of keys) console.log(`${key}\tlint ${lint.get(key) ?? 0}\ttypes ${types.get(key) ?? 0}`);
  const sum = (/** @type {Map<string, number>} */ map) => [...map.values()].reduce((a, b) => a + b, 0);
  console.log(`total\tlint ${sum(lint)}\ttypes ${sum(types)}`);
}

/**
 * The files whose entry in the lint record differs from `base`'s. A record taken
 * on another tree can lower a count that a commit since raised, so each is linted.
 *
 * @param {string} base
 * @returns {string[]}
 */
function recordChanged(base) {
  const read = (/** @type {string} */ text) => {
    /** @type {unknown} */
    const parsed = JSON.parse(text || "{}");
    return /** @type {Record<string, unknown>} */ (parsed);
  };
  const before = read(git(["show", `${base}:${SUPPRESSIONS}`]).join("\n"));
  const after = read(fs.readFileSync(path.join(ROOT, SUPPRESSIONS), "utf8"));
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((file) => JSON.stringify(before[file]) !== JSON.stringify(after[file]));
}

/** Run the stage; answer its exit status. */
function gate() {
  if (!fs.existsSync(ESLINT) || !fs.existsSync(TSC)) {
    console.error(`analyze: ${HERE}/node_modules is not installed; run \`npm ci\` in ${HERE}/ (Node 24 or later)`);
    return 1;
  }
  const fix = process.argv.includes("--fix") ? ["--fix"] : [];
  const named = process.argv.slice(2).filter((arg) => arg !== "--fix");
  const base = process.env["ACKS_GATE_BASE"] ?? "HEAD";
  const written = named.length ? named : git(["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=AM", base]);
  const added = named.length ? [] : git(["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=A", base]);
  const recorded = !named.length && written.includes(SUPPRESSIONS) ? recordChanged(base) : [];
  const files = [...new Set([...written, ...recorded])].filter((file) => SOURCE.test(file) && fs.existsSync(path.join(ROOT, file)));
  const unchecked = added.filter((file) => SOURCE.test(file) && !CHECKED.test(fs.readFileSync(path.join(ROOT, file), "utf8")));
  for (const file of unchecked) console.error(`${file}: a new file opens with \`// @ts-check\``);
  console.log(`lint: ${files.length} file(s) the change writes or whose record it changes`);
  const lint = batches(files).map((some) => run([HEAP, ESLINT, "--config", `${HERE}/eslint.config.mjs`, "--suppressions-location", SUPPRESSIONS, "--pass-on-unpruned-suppressions", "--max-warnings", "0", ...fix, ...some])).some(Boolean);
  console.log("tree rules: every file");
  const tree = run([ESLINT, "--config", `${HERE}/eslint.tree.config.mjs`, "--no-inline-config", "--suppressions-location", `${HERE}/eslint-tree-suppressions.json`, "--max-warnings", "0", "scripts", "tools", ".claude", HERE]);
  const scripts = written.filter((file) => file.startsWith("scripts/") && SOURCE.test(file) && fs.existsSync(path.join(ROOT, file)));
  console.log(`recorded throws: ${scripts.length} script(s) the change writes`);
  const touched = batches(scripts).map((some) => run([ESLINT, "--config", `${HERE}/eslint.touched.config.mjs`, "--no-inline-config", ...some])).some(Boolean);
  console.log("styles: every sheet");
  const styles = run([STYLELINT, "--config", `${HERE}/stylelint.config.mjs`, "--suppress-location", `${HERE}/stylelint-suppressions.json`, "--max-warnings", "0", ...fix, "styles/**/*.css", "vendor/acks-design/*.css"]);
  console.log("contrast: every colour of the control board on its grounds");
  const faint = contrast();
  console.log("colour distance: every two meanings of the control board");
  const close = distance();
  console.log("templates: every template");
  const markup = templates();
  console.log("documents: every one");
  const documents = run([MARKDOWNLINT, "--config", `${HERE}/.markdownlint-cli2.jsonc`, ...fix, "**/*.md"]);
  console.log("local details: every file");
  const local = localDetails();
  console.log("lang keys: each one once");
  const repeated = run([BIOME, "lint", "--only=suspicious/noDuplicateObjectKeys", "--files-max-size=5000000", "--max-diagnostics=5", "lang/en.json"]);
  console.log("unused code: every file");
  const unused = run([KNIP, "--config", `${HERE}/knip.json`, "--no-progress", "--reporter", "compact", "--max-issues", UNUSED]);
  const checked = git(["ls-files", "--", "scripts", "tools", ".claude", HERE]).filter((file) => SOURCE.test(file) && fs.existsSync(path.join(ROOT, file)) && CHECKED.test(fs.readFileSync(path.join(ROOT, file), "utf8")));
  console.log(`types: ${checked.length} file(s) open with // @ts-check`);
  const types = run([TSC, "-p", `${HERE}/tsconfig.json`, "--pretty", "false"]);
  return [unchecked.length, lint, tree, touched, styles, faint, close, markup, documents, local, repeated, unused, types].some(Boolean) ? 1 : 0;
}

/**
 * Lower the lint record to what ESLint finds over the paths named, or every tracked source file.
 *
 * @returns {number} 1 where a file holds a finding its record does not.
 */
function prune() {
  const named = process.argv.slice(2).filter((arg) => arg !== "--prune");
  const files = named.length ? named : git(["ls-files", "--", "scripts", "tools", ".claude", HERE]).filter((file) => SOURCE.test(file));
  console.log(`prune: ${files.length} file(s)`);
  return batches(files).map((some) => run([HEAP, ESLINT, "--config", `${HERE}/eslint.config.mjs`, "--suppressions-location", SUPPRESSIONS, "--prune-suppressions", "--max-warnings", "0", ...some])).some(Boolean) ? 1 : 0;
}

if (process.argv[2] === "--tally") tally();
else if (process.argv[2] === "--prune") process.exitCode = prune();
else process.exitCode = gate();
