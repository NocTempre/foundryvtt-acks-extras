/**
 * The Playwright run: one worker, no retry, the machine's own Edge or the browser `CAPTURE_BROWSER` names. A test
 * tagged `@world-wide` reaches documents it did not make, so its project is
 * there only where the command line names it (`--project world-wide`); a worker
 * loads this file with a command line of its own and keeps both.
 */
import path from "node:path";
import { defineConfig } from "@playwright/test";
import { E2E, hostDir, keepReporter, ROOT } from "./env.mjs";

const worldWide = process.env.TEST_WORKER_INDEX !== undefined || process.argv.some((arg) => arg.includes("world-wide"));

keepReporter();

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
    ...(worldWide ? [{ name: "world-wide", grep: /@world-wide/ }] : []),
  ],
});
