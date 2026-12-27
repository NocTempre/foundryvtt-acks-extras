// @ts-check
/** The scene search guide walked as written: a place searched by its room, things keyed at a place, set up, taken off, and one made by hand. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, indexRows, live, openSheet, rig, sidebarTab, stored, tab, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */

const THINGS = "flags.acks-extras.things";

test("Search a place", { annotation: { type: "replaces", description: "guide:scene-search#search-a-place" } }, async ({ judge, ledger }) => {
  const scene = await ledger.create("Scene", { name: "Gatehouse map", width: 2000, height: 2000 });
  const mara = /** @type {{ id: string, name: string }} */ (/** @type {unknown} */ (await ledger.create("Actor", { name: "Mara", type: "character", system: { adventuring: { searching: 18 } } })));
  const party = await ledger.create("Actor", { name: "Gatehouse company", type: "acks-extras.party" });
  const place = await ledger.create("Actor", { name: "Old gatehouse", type: "acks-extras.location" });
  await ledger.create("Token", { name: "Gatehouse company", actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });
  await ledger.create("Token", { name: "Old gatehouse", actorId: place.id, x: 600, y: 600 }, { parent: scene.uuid });
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  await sidebarTab(judge, "actors");
  await judge.locator(`#sidebar [data-entry-id="${mara.id}"]`).dragTo(sheet);
  await expect(sheet.getByText(mara.name).filter({ visible: true }).first()).toBeVisible();
  await rig(judge, 0);
  await walkGuide(judge, "scene-search", "search-a-place");
  await stored(judge, party.uuid, "flags.acks-extras.sceneSearch").toBeNull();
  await stored(judge, place.uuid, THINGS).toEqual([expect.objectContaining({ kind: "floor", state: expect.objectContaining({ layers: expect.objectContaining({ methodical: expect.objectContaining({ done: true, by: [mara.id] }) }) }) })]);
});

test("Key a place", { annotation: { type: "replaces", description: "guide:scene-search#key-a-place, #set-how-a-thing-is-found, #ask-for-a-proficiency, #take-a-thing-off" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Loose flagstone", type: "acks-extras.trap" });
  const { uuid } = await ledger.create("Actor", { name: "Old cellar", type: "acks-extras.location" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "scene-search", "key-a-place");
  await stored(judge, uuid, THINGS).toEqual([expect.objectContaining({ layers: expect.objectContaining({ hasty: expect.objectContaining({ yields: expect.objectContaining({ clue: "The mortar is fresh" }) }) }) })]);
  await walkGuide(judge, "scene-search", "set-how-a-thing-is-found");
  await stored(judge, uuid, `${THINGS}.0.hidden`).toBe(true);
  await stored(judge, uuid, `${THINGS}.0.layers.hasty.anyone`).toBe(true);
  await walkGuide(judge, "scene-search", "ask-for-a-proficiency");
  await stored(judge, uuid, `${THINGS}.0.layers.hasty.check`).toBe("skill");
  await walkGuide(judge, "scene-search", "take-a-thing-off");
  await stored(judge, uuid, `${THINGS}.length`).toBeFalsy();
});

test("Set an obstacle's crossing", { annotation: { type: "replaces", description: "guide:scene-search#set-an-obstacles-crossing" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Broken span", type: "acks-extras.hazard", system: { key: "jump" } });
  const { uuid } = await ledger.create("Actor", { name: "Dry well", type: "acks-extras.location" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "scene-search", "set-an-obstacles-crossing");
  await expect(judge.locator('[data-key-field="gap"]')).toHaveValue("15");
});

test("Make a thing of your own", { annotation: { type: "replaces", description: "guide:scene-search#make-a-thing-of-your-own" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The grates in the Items directory. */
  const traps = async () => {
    /** @type {unknown} */
    const rows = await indexRows(judge, "acks-extras.trap");
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null && r.name === "Rusted grate");
  };
  const before = new Set((await traps()).map((r) => r.uuid));
  const made = async () => (await traps()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "scene-search", "make-a-thing-of-your-own");
    await expect.poll(async () => (await made()).length).toBe(1);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});
