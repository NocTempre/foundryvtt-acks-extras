// @ts-check
/** The monsters guide walked as written: a monster's sheets, then a group of it, each section on what the ones before it left. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, actorRows, card, expect, label, live, openSheet, shut, stored, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */
/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

/** @type {(judge: Seats["judge"]) => Promise<Row[]>} The groups in the Actors directory. */
async function groups(judge) {
  /** @type {unknown} */
  const rows = await actorRows(judge, "acks-extras.group", ["system.stacks"]);
  return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
}

/** @type {(ledger: Seats["ledger"]) => Promise<{ uuid: string }>} A monster with a number appearing of its own. */
const runner = (ledger) => ledger.create("Actor", { name: "Bog runner", type: "monster", system: { details: { appearing: { w: "2d4" } } } });

test("A monster's sheets and recipe", { annotation: { type: "replaces", description: "guide:monsters#what-opens-first, #editing-a-recipe" } }, async ({ judge, ledger }) => {
  const { uuid } = await runner(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "monsters", "what-opens-first");
  await walkGuide(judge, "monsters", "editing-a-recipe");
  await stored(judge, uuid, "flags.acks-extras.extras.encounter.recipe").toBeTruthy();
});

test("A monster's description", { annotation: { type: "replaces", description: "guide:monsters#the-sheet" } }, async ({ judge, ledger }) => {
  const { uuid } = await runner(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "monsters", "what-opens-first");
  await walkGuide(judge, "monsters", "the-sheet");
  await stored(judge, uuid, "name").toBe("Bog runner");
});

/** @type {(key: string, name: string, hd: string) => object} One option of a family's axis, as its editor makes it, with the Hit Dice it gives. */
const option = (key, name, hd) => ({ key, label: name, nameLabel: null, rollMin: null, rollMax: null, menuBudget: null, art: "", tint: "", merge: { hp: { hd } }, items: [], html: "", flags: {}, token: {}, gives: [], innate: [] });

/** @type {(key: string, name: string, first: string, options: object[]) => object} One axis of a family, which takes `first` when it is left alone. */
const axis = (key, name, first, options) => ({ key, label: name, roll: "", multi: false, derive: { from: "", max: null }, default: first, bandsFrom: { doc: "", table: "", by: "" }, options });

/** @type {(ledger: Seats["ledger"]) => Promise<{ uuid: string }>} A family of two kinds and three roles. */
const family = (ledger) => ledger.create("Actor", {
  name: "Reed folk", type: "acks-extras.template",
  system: {
    output: { actorType: "monster", nameFormat: "{kind} {role}" },
    axes: [
      axis("kind", "Kind", "", [option("fen", "Fen folk", "1d8"), option("bank", "Bank folk", "1d8")]),
      axis("role", "Role", "standard", [option("standard", "Standard", "1d8"), option("chief", "Chief", "2d8"), option("caller", "Reed caller", "1d8")]),
    ],
  },
});

test("Read a power aloud", { annotation: { type: "replaces", description: "guide:monsters#read-a-power-aloud" } }, async ({ judge, ledger }) => {
  const { uuid } = await runner(ledger);
  await ledger.create("Item", { name: "Reed walk", type: "ability", system: { description: "<p>Crosses standing reeds without bending one.</p>" } }, { parent: uuid });
  await openSheet(judge, uuid);
  await walkGuide(judge, "monsters", "read-a-power-aloud");
  expect(await card(judge, "Crosses standing reeds")).toBeTruthy();
});

test("A monster that casts", { annotation: { type: "replaces", description: "guide:monsters#a-monster-that-casts" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Bog runner", type: "monster", system: { details: { appearing: { w: "2d4" } }, spells: { enabled: true, 1: { max: 2 }, 2: { max: 1 } } } });
  for (const [name, lvl] of /** @type {const} */ ([["Reed lantern", 1], ["Still water", 1], ["Call the fog", 2]])) await ledger.create("Item", { name, type: "spell", system: { lvl } }, { parent: uuid });
  await openSheet(judge, uuid);
  await walkGuide(judge, "monsters", "what-opens-first");
  await walkGuide(judge, "monsters", "a-monster-that-casts");
  await stored(judge, uuid, "items.length").toBe(3);
});

test("Pick a family's member, then add the family to a group", { annotation: { type: "replaces", description: "guide:monsters#pick-a-familys-member, #add-a-family-to-the-group" } }, async ({ judge, ledger }) => {
  const { uuid } = await family(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "monsters", "pick-a-familys-member");
  const group = await ledger.create("Actor", { name: "Marsh band", type: "acks-extras.group" });
  await openSheet(judge, group.uuid);
  await walkGuide(judge, "monsters", "add-a-family-to-the-group");
  await stored(judge, group.uuid, "system.stacks").toEqual([]);
  // The variant is left unpicked.
  await shut(judge.locator("dialog[open]"));
});

test("Make a group from a monster", { annotation: { type: "replaces", description: "guide:monsters#make-a-group-from-a-monster, #set-what-players-see" } }, async ({ judge, ledger }) => {
  const { uuid } = await runner(ledger);
  const before = new Set((await groups(judge)).map((r) => r.uuid));
  const made = async () => (await groups(judge)).filter((r) => !before.has(r.uuid));
  try {
    await openSheet(judge, uuid);
    await walkGuide(judge, "monsters", "what-opens-first");
    await walkGuide(judge, "monsters", "make-a-group-from-a-monster");
    await expect.poll(async () => (await made())[0]?.at["system.stacks"]).toHaveLength(1);
    await walkGuide(judge, "monsters", "set-what-players-see");
    await stored(judge, (await made())[0]?.uuid ?? "", "system.reveal").toBe("full");
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("A group of monsters", { annotation: { type: "replaces", description: "guide:monsters#groups-of-monsters, #put-the-group-on-the-map, #name-an-employer, #start-a-chart" } }, async ({ judge, ledger }) => {
  await runner(ledger);
  const employer = await ledger.create("Actor", { name: "Oswin", type: "character" });
  const scene = await ledger.create("Scene", { name: "Reed fields", width: 1000, height: 1000 });
  await viewScene(judge, scene.id);
  const before = new Set((await groups(judge)).map((r) => r.uuid));
  const made = async () => (await groups(judge)).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "monsters", "groups-of-monsters");
    await expect.poll(async () => (await made())[0]?.at["system.stacks"]).toHaveLength(1);
    const [group] = await made();
    const uuid = group?.uuid ?? "";
    await openSheet(judge, uuid);
    await walkGuide(judge, "monsters", "name-an-employer");
    await stored(judge, uuid, "system.unit.employerUuid").toBe(employer.uuid);
    await walkGuide(judge, "monsters", "start-a-chart");
    await expect(judge.getByRole("button", { name: label("ACKS-LIB.org.start.label") })).toHaveCount(0);
    await openSheet(judge, uuid);
    await walkGuide(judge, "monsters", "put-the-group-on-the-map");
    await stored(judge, scene.uuid, "tokens.length").toBeGreaterThan(0);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});
