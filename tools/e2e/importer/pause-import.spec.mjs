// @ts-check
/**
 * Import everything, paused, reloaded, resumed and stopped from the Manage imports window, in a world whose books are
 * imported already: every step then passes over what it finds, so the run is short and leaves the library as it was.
 */
// owner-asked: "Plus a pause/resume button."
import { test, expect, label, live, openBooks, shelfBooks, offServer, backOnServer, walkGuide } from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */

live(import.meta.url);

const act = (/** @type {Page} */ page, /** @type {string} */ name) => page.locator(`[data-run] [data-action="${name}"]`);
const start = (/** @type {Page} */ page) => page.locator('[data-action="importAll"]');
const tab = (/** @type {Page} */ page, /** @type {string} */ name) => page.locator(`[data-action="tab"][data-tab="${name}"]`).first();

/** An import a failed test left waiting holds up every other import and rebuild of the world. */
test.afterEach(async ({ judge }) => {
  test.setTimeout(test.info().timeout + 480_000);
  const run = judge.locator("[data-run]");
  try {
    // A test that failed on a reload leaves the window still coming up.
    if (test.info().status !== "passed") await run.waitFor({ timeout: 60_000 }).catch(() => null);
    if (await act(judge, "pauseRun").isVisible()) await act(judge, "pauseRun").click();
    if (await run.isVisible()) {
      await act(judge, "stopRun").click({ timeout: 120_000 });
      await expect(run).toBeHidden({ timeout: 120_000 });
    }
  } finally {
    await backOnServer(judge);
  }
});

test("an import is paused, waits through a reload, goes on and is stopped @world-wide @corpus", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge }) => {
  test.setTimeout(1_200_000);
  await walkGuide(judge, "importer", "managing-imports");
  await tab(judge, "import").click();
  await start(judge).click();
  await act(judge, "pauseRun").click({ timeout: 120_000 });
  await expect(act(judge, "resumeRun")).toBeVisible({ timeout: 120_000 });
  await judge.reload();
  // The Judge whose import waits is met by the window, on whatever tab they open.
  await expect(act(judge, "resumeRun")).toBeVisible({ timeout: 180_000 });
  await tab(judge, "tools").click();
  await expect(judge.locator("[data-run-line]")).toContainText(label("ACKS-IMPORTER.run.canPlay"));
  await tab(judge, "import").click();
  await expect(start(judge)).toBeDisabled();
  await act(judge, "resumeRun").click();
  await act(judge, "pauseRun").click({ timeout: 120_000 });
  await act(judge, "stopRun").click({ timeout: 120_000 });
  await expect(judge.locator("[data-run]")).toBeHidden({ timeout: 120_000 });
  await expect(start(judge)).toBeEnabled();
});

test("a paused import waits for a book taken off the server, and goes on once it is connected @world-wide @corpus", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge }) => {
  test.setTimeout(1_200_000);
  const { own } = await shelfBooks(judge);
  await walkGuide(judge, "importer", "managing-imports");
  await tab(judge, "import").click();
  await start(judge).click();
  await act(judge, "pauseRun").click({ timeout: 120_000 });
  await expect(act(judge, "resumeRun")).toBeVisible({ timeout: 120_000 });
  await offServer(judge, own.id);
  await judge.reload();
  await expect(act(judge, "resumeRun")).toHaveAttribute("aria-disabled", "true", { timeout: 180_000 });
  await openBooks(judge);
  await judge.locator(`[data-books-panel] input[type="file"][data-book="${own.id}"]`).setInputFiles(own.file);
  await expect(act(judge, "resumeRun")).not.toHaveAttribute("aria-disabled", { timeout: 120_000 });
  await act(judge, "resumeRun").click();
  await act(judge, "pauseRun").click({ timeout: 120_000 });
  await act(judge, "stopRun").click({ timeout: 120_000 });
  await expect(judge.locator("[data-run]")).toBeHidden({ timeout: 120_000 });
});
