// @ts-check
/** The site's start pages walked as written: Getting started, which is the README's section, and the repair tool the bug page sends a Judge to. Install happens on Foundry's setup screen, outside any world. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, label, live, opensReportPage, putSetting, storedSetting, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Get started", { annotation: { type: "replaces", description: "README#getting-started" } }, async ({ judge }) => {
  await walkGuide(judge, "../../README", "getting-started");
  await expect(judge.locator(`[data-action="importAll"]`)).toBeVisible();
});

test("Turn an automation off", { annotation: { type: "replaces", description: "README#turn-an-automation-off" } }, async ({ judge }) => {
  /** @type {unknown} */
  const was = await putSetting(judge, "acks-extras", "automateCleaves", true);
  try {
    await walkGuide(judge, "../../README", "turn-an-automation-off");
    await storedSetting(judge, "acks-extras", "automateCleaves").toBe(false);
    await expect(judge.getByLabel(label("ACKS-LIB.automation.automateCharges.name"), { exact: true })).toBeHidden();
  } finally {
    await putSetting(judge, "acks-extras", "automateCleaves", was);
  }
});

test("Report from inside Foundry", { annotation: { type: "replaces", description: "site:start/report-a-bug#from-inside-foundry" } }, async ({ judge }) => {
  await opensReportPage(judge, () => walkGuide(judge, "../site/src/content/docs/start/report-a-bug", "from-inside-foundry"));
  await expect(judge.locator("#notifications")).toContainText(label("ACKS-LIB.report.copied"));
});

test("Open the repair tool", { annotation: { type: "replaces", description: "site:start/report-a-bug" } }, async ({ judge }) => {
  await walkGuide(judge, "../site/src/content/docs/start/report-a-bug", "what-makes-a-report-actionable");
  await expect(judge.locator(`[data-action="scanAll"]`)).toBeVisible();
});
