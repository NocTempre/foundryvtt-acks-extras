// @ts-check
/**
 * Where the folders this repo does not hold live on this machine.
 *
 * A machine names them in `~/.acks-extras/paths.json`, one absolute folder a
 * name, and an environment variable overrides one for a run:
 *
 *   reference  ACKS_REFERENCE  the book PDFs the importer tools read
 *   rules      ACKS_RULES      the local-only shelf: rules extracts, the test
 *                              environment, the intake ledger, the audit
 *   core       CORE_REPO       a checkout of the `acks` system, read only
 *
 * The file sits in the home folder so that a worktree and the commit tool's
 * scratch clone read the same one. A folder it does not name resolves to a
 * path that does not exist, so a tool that skips without its folder still
 * skips, and one that needs it fails naming the folder.
 *
 * Usage: node tools/local-paths.mjs    print each folder and whether it is there
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The folders a machine can name, and the variable that overrides each. */
const NAMES = { reference: "ACKS_REFERENCE", rules: "ACKS_RULES", core: "CORE_REPO" };

/** The machine's own list. */
const configFile = () => path.join(os.homedir(), ".acks-extras", "paths.json");

/**
 * The list's entries; none where the file is absent.
 *
 * @returns {Partial<Record<keyof typeof NAMES, string>>}
 */
function configured() {
  const file = configFile();
  if (!fs.existsSync(file)) return {};
  try {
    /** @type {unknown} */
    const named = JSON.parse(fs.readFileSync(file, "utf8"));
    return /** @type {Partial<Record<keyof typeof NAMES, string>>} */ (named);
  } catch (error) {
    console.error(`${file} does not read as JSON, so no local folder is known: ${String(error)}`);
    return {};
  }
}

/**
 * A path inside one of the machine's folders.
 *
 * @param {keyof typeof NAMES} name
 * @param {...string} parts  Path segments under it.
 * @returns {string}
 */
export function localPath(name, ...parts) {
  const root = process.env[NAMES[name]] ?? configured()[name] ?? path.join(path.dirname(configFile()), `${name}-is-not-set`);
  return path.join(root, ...parts);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const name of /** @type {(keyof typeof NAMES)[]} */ (Object.keys(NAMES))) {
    const folder = localPath(name);
    console.log(`${name.padEnd(10)} ${fs.existsSync(folder) ? "found  " : "MISSING"} ${folder}`);
  }
}
