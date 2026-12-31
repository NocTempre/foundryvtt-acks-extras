/**
 * The Playwright run: one worker, no retry, the machine's own Edge or the browser `CAPTURE_BROWSER` names. A test
 * tagged `@world-wide` reaches documents it did not make, so its project is
 * there only where the command line names it (`--project world-wide`); a worker
 * loads this file with a command line of its own and keeps both. The project
 * `push` is there the same way: the files GitHub runs on a push.
 */
import path from "node:path";
import { defineConfig } from "@playwright/test";
import { E2E, hostDir, keepReporter, ROOT } from "./env.mjs";

const named = (/** @type {RegExp} */ project) => process.env["TEST_WORKER_INDEX"] !== undefined || process.argv.some((arg) => project.test(arg));
const worldWide = named(/world-wide/u);

/** A file or more for each feature that has one which needs no book in the world, about a quarter of an hour together. The rest run on the test servers, by what a change reaches. */
const PUSH = [
  "classes/legacy", "equipment/craft-examine", "equipment/item-sheet", "factions/by-hand", "formation/encounter-table", "formation/hidden-place", "formation/party-membership",
  "guides/appearance", "guides/start-pages", "guides/vehicles", "henchmen/owner-controls", "henchmen/payday", "lib/combat-round", "lib/encounter-group", "lib/press-focus", "lib/second-judge", "lib/secrets",
  "location/games", "location/spoil", "magic/cast-card", "markets/ledger-labels", "monsters/recipe-editor", "treasure/pot",
];

keepReporter();
// The workers, which read this file too, write their steps into the one folder of the run.
process.env["E2E_RUN"] ??= new Date().toISOString().replaceAll(/[^\dT]/gu, "").slice(0, 15);

export default defineConfig({
  testDir: E2E,
  testMatch: "**/*.spec.mjs",
  // One directory for each server, since a run clears its own. Ignored by git and outside the runtime tree id. A trace holds page text: LOCAL-ONLY, never quoted.
  outputDir: path.join(ROOT, "aia-tmp", "e2e", hostDir()),
  globalSetup: path.join(E2E, "global-setup.mjs"),
  workers: 1,
  forbidOnly: true,
  reporter: [[path.join(E2E, "reporter.mjs")]],
  timeout: 300_000,
  expect: { timeout: 15_000 },
  // No DOM snapshots: they carry the whole module's files into every trace.
  use: { ...(process.env.CAPTURE_BROWSER ? { launchOptions: { executablePath: process.env.CAPTURE_BROWSER } } : { channel: "msedge" }), actionTimeout: 15_000, trace: { mode: "retain-on-failure", snapshots: false }, screenshot: "only-on-failure" },
  projects: [
    { name: "smoke", testMatch: "smoke.spec.mjs" },
    { name: "specs", testIgnore: "smoke.spec.mjs", grepInvert: /@world-wide/ },
    ...(named(/^(?:--project=)?push$/u) ? [{ name: "push", testMatch: PUSH.map((file) => `${file}.spec.mjs`), grepInvert: /@world-wide/u }] : []),
    ...(worldWide ? [{ name: "world-wide", grep: /@world-wide/ }] : []),
  ],
});
