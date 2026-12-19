// @ts-check
/** The classes guide walked as written: a class made and its build values typed in advanced mode. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, indexRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Build a class", { annotation: { type: "replaces", description: "guide:classes#advanced-mode--the-class-builder" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} What the sidebar's directory holds of this type. */
  const held = async () => {
    /** @type {unknown} */
    const rows = await indexRows(judge, "acks-extras.class", ["system.builder.enabled", "system.builder.fighting.value"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "classes", "advanced-mode--the-class-builder");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.builder.enabled": true, "system.builder.fighting.value": 2 }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});
