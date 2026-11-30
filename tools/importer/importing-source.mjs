/**
 * The import code's source text as one string: the facade and every file under
 * `scripts/importer/importing/`, for the suites that pin what the source says
 * rather than what it loads.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "importer");

/** Returns the facade's text followed by each cookbook file's, in file-name order. */
export const importingSource = () => [
  path.join(dir, "importing.mjs"),
  ...fs.readdirSync(path.join(dir, "importing")).sort().map((f) => path.join(dir, "importing", f)),
].map((f) => fs.readFileSync(f, "utf8")).join("\n");
