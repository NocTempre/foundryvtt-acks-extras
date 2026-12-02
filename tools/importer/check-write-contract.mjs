/**
 * The importer's write contract: for each module sub-type the importer
 * creates, every top-level field of the type's data model is either written by
 * one of the importer's writers or named in `write-contract.json` as set some
 * other way.
 *
 * A field nothing writes and nothing accounts for is a surface a Judge's import
 * can never fill: the sheet shows it empty for every imported document and no
 * other check notices, because the code runs and the tests build their own
 * fixtures. The table is the contract a session changing either side reads,
 * and this check fails the moment the two sides disagree.
 *
 * Per type, `write-contract.json` gives:
 *   schema   the file whose exported data model declares the type's fields
 *   writers  the files that build the type's `system` data on import
 *   hand     field → why the importer does not write it (set by the Judge, by
 *            the data model, or derived by the feature). `shared.hand` applies
 *            to every type.
 *   unfed    fields the importer should write and does not yet. A ratchet: a
 *            field is never added to it to turn this check green, and a field
 *            a writer starts writing is removed from it.
 *
 * A field counts as written when a writer names it as an object property, as
 * `<x>.system.<field>`, or in a `"system.<field>"` string. That is a name
 * match within the listed writers, not a trace of the data flow, so a field
 * whose name a writer uses for something else reads as written; the writers
 * list is kept to the files that build the type to hold that down. It does not
 * check the other direction (a writer setting a key the model drops).
 *
 * The data model is loaded under a recording stand-in for `foundry.data.fields`,
 * so `defineSchema()` runs as the module defines it, with no Foundry.
 *
 *   node --expose-internals tools/importer/check-write-contract.mjs
 *
 * Exit 1 on any disagreement. `tools/validate-extra.mjs` runs it.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const TABLE = path.join(ROOT, "tools", "importer", "write-contract.json");

let acorn;
let walk;
try {
  const require_ = createRequire(import.meta.url);
  acorn = require_("internal/deps/acorn/acorn/dist/acorn");
  walk = require_("internal/deps/acorn/acorn-walk/dist/walk");
} catch (err) {
  console.error(`check-write-contract: cannot reach Node's bundled acorn — ${err?.message ?? err}`);
  console.error("check-write-contract: run with --expose-internals; this gate does not skip.");
  process.exit(1);
}

/** A value any property read, call or construction of returns. */
const anything = () =>
  new Proxy(function () {}, {
    get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : anything()),
    apply: () => anything(),
    construct: () => anything(),
  });

class DataField {
  constructor(...args) {
    this.args = args;
  }
}
class SchemaField extends DataField {}
const fields = new Proxy({ DataField, SchemaField }, { get: (t, k) => (t[k] ??= class extends DataField {}) });
globalThis.foundry = new Proxy(
  { data: { fields }, abstract: { TypeDataModel: class {}, DataModel: class {} } },
  { get: (t, k) => (k in t ? t[k] : anything()) },
);
for (const name of ["CONFIG", "game", "Hooks", "ui", "canvas", "CONST", "Actor", "Item"]) globalThis[name] ??= anything();

/** The top-level field names of the data model `file` exports. */
async function schemaFields(file) {
  const mod = await import(pathToFileURL(path.join(ROOT, file)).href);
  const model = Object.values(mod).find((v) => typeof v === "function" && typeof v.defineSchema === "function");
  if (!model) throw new Error("exports no data model");
  return Object.keys(model.defineSchema());
}

/** Every name `file` writes as a property, a `.system.` member or a `"system.` path. */
function writtenNames(file) {
  const names = new Set();
  const ast = acorn.parse(fs.readFileSync(path.join(ROOT, file), "utf8"), { ecmaVersion: "latest", sourceType: "module" });
  walk.full(ast, (node) => {
    if (node.type === "Property" && !node.computed) names.add(node.key.name ?? String(node.key.value));
    else if (
      node.type === "MemberExpression" && !node.computed &&
      node.object.type === "MemberExpression" && !node.object.computed && node.object.property.name === "system"
    ) names.add(node.property.name);
    else if (node.type === "Literal" && typeof node.value === "string") {
      const m = /^system\.(\w+)/.exec(node.value);
      if (m) names.add(m[1]);
    }
  });
  return names;
}

const table = JSON.parse(fs.readFileSync(TABLE, "utf8"));
const sharedHand = table.shared?.hand ?? {};
const errors = [];
const counts = { types: 0, written: 0, hand: 0, unfed: 0 };

for (const [type, row] of Object.entries(table.types ?? {})) {
  counts.types++;
  let declared;
  try {
    declared = await schemaFields(row.schema);
  } catch (err) {
    errors.push(`${type}: ${row.schema} — ${err.message}`);
    continue;
  }
  const written = new Set();
  for (const file of row.writers ?? []) {
    if (!fs.existsSync(path.join(ROOT, file))) errors.push(`${type}: writer ${file} does not exist`);
    else for (const name of writtenNames(file)) written.add(name);
  }
  const hand = { ...sharedHand, ...(row.hand ?? {}) };
  const unfed = new Set(row.unfed ?? []);
  const fieldSet = new Set(declared);

  for (const field of declared) {
    const isWritten = written.has(field);
    if (unfed.has(field)) {
      if (isWritten) errors.push(`${type}.${field}: a writer now writes it — remove it from "unfed"`);
      else counts.unfed++;
    } else if (field in hand) {
      if (isWritten && !(field in sharedHand)) errors.push(`${type}.${field}: listed under "hand" but a writer writes it — remove it from "hand"`);
      else counts.hand++;
    } else if (isWritten) counts.written++;
    else errors.push(`${type}.${field}: no writer writes it and the table does not say why — import it, or list it under "hand" with the reason`);
  }
  for (const field of [...unfed, ...Object.keys(row.hand ?? {})]) {
    if (!fieldSet.has(field)) errors.push(`${type}.${field}: in the table but not in ${row.schema}`);
  }
}

for (const e of errors) console.error(`FAIL write-contract: ${e}`);
console.log(
  `write-contract: ${counts.types} type(s) — ${counts.written} field(s) written, ${counts.hand} set by hand, ${counts.unfed} unfed (open)` +
    (errors.length ? `, ${errors.length} problem(s)` : ""),
);
process.exit(errors.length ? 1 : 0);
