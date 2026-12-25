// @ts-check
/**
 * Where the integration tests find what they run on, neither of which is in this repository:
 *
 *   FOUNDRY_APP  the Foundry install's app folder, the one holding `common/`; else the Windows installer's
 *   ACKS_SYSTEM  the acks system's source folder, the one holding `acks.mjs`; else the `core` folder `tools/local-paths.mjs` reads
 */
import fs from "node:fs";
import path from "node:path";
import { localPath } from "../local-paths.mjs";

const { env } = process;
/** @type {(dir: string, holds: string) => string | null} */
const holding = (dir, holds) => (fs.existsSync(path.join(dir, holds)) ? dir : null);

/** Foundry's app folder, null where there is none. */
export const APP = holding(env["FOUNDRY_APP"] ?? path.join(env["ProgramFiles"] ?? "", "Foundry Virtual Tabletop/resources/app"), "common/server.mjs");
/** The system's source folder, null where there is none. */
export const SYSTEM = holding(env["ACKS_SYSTEM"] ?? localPath("core", "src"), "acks.mjs");
