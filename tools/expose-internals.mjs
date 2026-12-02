/**
 * Import for its effect, first in a gate that reads Node's bundled acorn: when
 * that copy is unreachable because node lacks `--expose-internals`, this runs
 * the same script again with the flag and exits with its status.
 *
 * Node refuses the flag inside `NODE_OPTIONS`, so a script cannot ask for it
 * any other way than a second process. An import runs before the importing
 * module's own imports that follow it, so this one goes ahead of every other
 * import that reads acorn. When the flag was already given and acorn is still
 * unreachable, nothing happens here and the gate reports its own failure.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const ACORN = "internal/deps/acorn/acorn/dist/acorn";

/** Whether Node's bundled acorn can be required from this process. */
function reachable() {
  try {
    createRequire(import.meta.url)(ACORN);
    return true;
  } catch {
    return false;
  }
}

const flagged = process.execArgv.some((a) => a === "--expose-internals" || a === "--expose_internals");
if (!flagged && !reachable()) {
  const again = spawnSync(process.execPath, ["--expose-internals", ...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit" });
  if (again.error) console.error(`expose-internals: cannot start node again — ${again.error.message}`);
  process.exit(again.status ?? 1);
}
