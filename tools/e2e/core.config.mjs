/**
 * The Playwright run of core's e2e specs (`core-run.mjs` drives it): core's
 * `e2e/tests` exported at `CORE_E2E_SHA`, one worker, the node `CAPTURE_ORIGIN`
 * names. Core's own config needs a local Foundry install and is not imported.
 * The storage state reaches core's `browser.newContext` pages through `use` and
 * dismisses the Import Manager's first-run window (the key `seat.mjs` sets).
 */
import path from "node:path";
import { defineConfig } from "@playwright/test";
import { CORE_REF, extractCore, resolveRef, skippedSpecs } from "./core-run.mjs";
import { E2E, hostDir, keepReporter, ROOT } from "./env.mjs";

keepReporter();

const origin = process.env.CAPTURE_ORIGIN ? new URL(process.env.CAPTURE_ORIGIN).origin : undefined;
const sha = resolveRef(process.env.CORE_E2E_SHA || CORE_REF);
const dir = extractCore(sha);
const skipped = await skippedSpecs(dir, origin);

export default defineConfig({
  testDir: path.join(dir, "e2e", "tests"),
  testMatch: "**/*.spec.mjs",
  testIgnore: skipped,
  outputDir: path.join(ROOT, "aia-tmp", "core-e2e-out", hostDir()),
  globalSetup: path.join(E2E, "core-global-setup.mjs"),
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [[path.join(E2E, "reporter.mjs")], ...(process.env.CORE_E2E_JSON ? [["json", { outputFile: process.env.CORE_E2E_JSON }]] : [])],
  use: {
    baseURL: origin,
    channel: "msedge",
    // Foundry refuses to run below 1024x768.
    viewport: { width: 1440, height: 900 },
    storageState: origin ? { cookies: [], origins: [{ origin, localStorage: [{ name: "acks-extras.gettingStartedDismissed", value: "true" }] }] } : undefined,
  },
  projects: [{ name: "core" }],
});
