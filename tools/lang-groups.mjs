/**
 * Holds `lang/en.json` to one block per key root (`ACKS-LIB.…`, `ACKS-MAGIC.…`):
 * every top-level key of a root sits with the others of that root.
 *
 * Sessions working on two features at once each add keys under their own root.
 * While each root is one block, those edits land in different parts of the
 * file and merge cleanly; once a root's keys are scattered through another's,
 * two features' keys share a hunk and every rebase of one session over the
 * other conflicts.
 *
 *   node tools/lang-groups.mjs          fail when a root is split
 *   node tools/lang-groups.mjs --fix    regroup in place
 *
 * `--fix` moves whole entries, never rewrites one: roots keep the order they
 * first appear in, keys keep their order within a root, and the result is
 * refused unless it parses to the same keys and values. After a rebase that
 * conflicts in the file, take `main`'s side, re-add this change's keys, and
 * run `--fix`. `tools/validate-extra.mjs` runs the check.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lang", "en.json");
const text = fs.readFileSync(FILE, "utf8");
const lines = text.split("\n");

/** Each top-level entry as its lines: one line, or a nested object's whole block. */
const entries = [];
let i = 1;
while (i < lines.length && lines[i] !== "}") {
  const line = lines[i];
  if (/^ {2}"[^"]+":\s*\{$/.test(line)) {
    let j = i;
    while (lines[j] !== "  }" && lines[j] !== "  },") j++;
    entries.push(lines.slice(i, j + 1));
    i = j + 1;
  } else if (/^ {2}"[^"]+":/.test(line)) {
    entries.push([line]);
    i++;
  } else {
    console.error(`lang-groups: lang/en.json line ${i + 1} is not a top-level entry this check can read`);
    process.exit(1);
  }
}
const root = (entry) => /^ {2}"([^"]+)"/.exec(entry[0])[1].split(".", 1)[0];

const order = [];
const byRoot = new Map();
const split = [];
let prev = null;
for (const entry of entries) {
  const r = root(entry);
  if (r !== prev && byRoot.has(r)) split.push(`${/^ {2}"([^"]+)"/.exec(entry[0])[1]} (line ${lines.indexOf(entry[0]) + 1})`);
  if (!byRoot.has(r)) byRoot.set(r, []) && order.push(r);
  byRoot.get(r).push(entry);
  prev = r;
}

if (!split.length) {
  console.log(`lang-groups: ${order.length} root(s), each one block`);
  process.exit(0);
}

if (!process.argv.includes("--fix")) {
  console.error(`FAIL lang-groups: ${split.length} key(s) sit apart from the rest of their root, first ${split.slice(0, 5).join(", ")}`);
  console.error("lang-groups: run `node tools/lang-groups.mjs --fix` to regroup lang/en.json");
  process.exit(1);
}

const out = order.flatMap((r) => byRoot.get(r)).map((entry) => {
  const copy = [...entry];
  copy[copy.length - 1] = copy.at(-1).replace(/,$/, "");
  return copy;
});
for (let k = 0; k < out.length - 1; k++) out[k][out[k].length - 1] += ",";
const fixed = [lines[0], ...out.flat(), ...lines.slice(i)].join("\n");

const before = JSON.parse(text);
const after = JSON.parse(fixed);
const same = Object.keys(before).length === Object.keys(after).length
  && Object.keys(before).every((k) => JSON.stringify(before[k]) === JSON.stringify(after[k]));
if (!same) {
  console.error("lang-groups: the regrouped file does not hold the same keys and values; nothing written");
  process.exit(1);
}
fs.writeFileSync(FILE, fixed);
console.log(`lang-groups: regrouped ${split.length} key(s) into ${order.length} root block(s)`);
