/**
 * The Playwright run: one worker, no retry, the machine's own Edge. A test
 * tagged `@world-wide` reaches documents it did not make, so its project is
 * there only where the command line names it (`--project world-wide`); a worker
 * loads this file with a command line of its own and keeps both.
 */
import path from "node:path";
import { defineConfig } from "@playwright/test";
import { E2E, ROOT } from "./env.mjs";

const worldWide = process.env.TEST_WORKER_INDEX !== undefined || process.argv.some((arg) => arg.includes("world-wide"));

export default defineConfig({
  testDir: E2E,
  testMatch: "**/*.spec.mjs",
  // Ignored by git and outside the runtime tree id. A trace holds page text: LOCAL-ONLY, never quoted.
  outputDir: path.join(ROOT, "aia-tmp", "e2e"),
  globalSetup: path.join(E2E, "global-setup.mjs"),
  workers: 1,
  forbidOnly: true,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  // No DOM snapshots: they carry the whole module's files into every trace.
  use: { channel: "msedge", actionTimeout: 15_000, trace: { mode: "retain-on-failure", snapshots: false }, screenshot: "only-on-failure" },
  projects: [
    { name: "specs", grepInvert: /@world-wide/ },
    ...(worldWide ? [{ name: "world-wide", grep: /@world-wide/ }] : []),
  ],
});
