/**
 * Which importer-ratchet row, if any, holds the symbol a source offset is in.
 *
 *   node tools/importer/ratchet-held.mjs <path> <offset>...
 *
 * `<path>` is a repository-relative file; each offset is a character index
 * into it. One line per offset follows on stdout: the id of the row in
 * `ratchet.jsonl` whose (path, symbol) is the innermost listed symbol covering
 * that offset, or `-` when none does. `validate` asks it where a raw
 * `ui.notifications` call stands, since a call inside a listed symbol converts
 * with that row's migration and not before (`check-ratchet.mjs` refuses any
 * other change to the symbol).
 */
import "../expose-internals.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseModule, symbolsOf, symbolAt } from "./ratchet-symbols.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const [file, ...offsets] = process.argv.slice(2);
const rows = fs
  .readFileSync(path.join(ROOT, "tools", "importer", "ratchet.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .filter((row) => row.path === file);
const symbols = rows.length ? symbolsOf(parseModule(fs.readFileSync(path.join(ROOT, file), "utf8"))) : [];
const listed = new Set(rows.map((row) => row.symbol));
for (const offset of offsets) {
  const symbol = rows.length ? symbolAt(symbols, Number(offset), listed) : null;
  console.log(rows.find((row) => row.symbol === symbol?.name)?.id ?? "-");
}
