// @ts-check
/**
 * The domains guide walked as written: a domain made, then each tab's numbered
 * steps done on one domain, and the figures they type read back.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, blocked, openSheet, tab, stored, actorRows, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, name: string, pack: string | null, at: Record<string, unknown> }} Row */

/** @type {(page: import("@playwright/test").Page, ledger: { track: (uuid: string, kind: string) => unknown }, type: string, name: string) => Promise<void>} Have the ledger clear away what a walk made in the Create Actor window. */
async function trackMade(page, ledger, type, name) {
  /** @type {unknown} */
  const rows = await actorRows(page, type);
  for (const row of /** @type {Row[]} */ (rows)) if (row.pack === null && row.name === name) await ledger.track(row.uuid, "Actor");
}

test("Make a domain", { annotation: { type: "replaces", description: "guide:domains#make-a-domain" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The domains in the Actors directory. */
  const domains = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.domain", ["system.title", "system.morale.base", "system.rulerUuid", "system.parentUuid"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const dale = await ledger.create("Actor", { name: "Barony of Dale", type: "acks-extras.domain" });
  const before = new Set((await domains()).map((r) => r.uuid));
  const made = async () => (await domains()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "domains", "make-a-domain");
    await expect.poll(async () => (await made()).map((r) => [r.at["system.title"], r.at["system.morale.base"], r.at["system.rulerUuid"], r.at["system.parentUuid"]])).toEqual([["Baron", 1, marcus.uuid, dale.uuid]]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Rule one hex @corpus", { annotation: { type: "replaces", description: "guide:domains#rule-one-hex" } }, async ({ judge, ledger }) => {
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain", system: { rulerUuid: marcus.uuid } });
  /** @returns {Promise<string[]>} The place made for the stronghold. */
  const places = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.location");
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null && r.name.startsWith("Barony of Reed")).map((r) => r.uuid);
  };
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "morale");
  if ((await sheet.locator('[data-tab="morale"] table').count()) === 0) blocked("needs import: the domain rules");
  try {
    await walkGuide(judge, "domains", "rule-one-hex");
    await stored(judge, uuid, "system.territory.length").toBe(1);
    await stored(judge, uuid, "system.territory.0.families").toBeGreaterThan(0);
    await stored(judge, uuid, "system.months.length").toBe(1);
    await expect.poll(async () => (await places()).length).toBe(1);
  } finally {
    for (const made of await places()) await ledger.track(made, "Actor");
  }
});

test("Territory", { annotation: { type: "replaces", description: "guide:domains#territory" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "territory");
  await stored(judge, uuid, "system.territory.0.families").toBe(120);
});

test("Holdings", { annotation: { type: "replaces", description: "guide:domains#holdings" } }, async ({ judge, ledger }) => {
  await ledger.create("Actor", { name: "Dockside", type: "acks-extras.location" });
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "holdings");
  await trackMade(judge, ledger, "acks-extras.location", "Reedham");
  await stored(judge, uuid, "items.0.system.costGp").toBe(1000);
  await stored(judge, uuid, "system.holdings.length").toBe(2);
  await stored(judge, uuid, "system.holdings.0.uuid").not.toBe("");
});

test("Ledger", { annotation: { type: "replaces", description: "guide:domains#ledger" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "ledger");
  await stored(judge, uuid, "system.revenue.land.peasantPer").toBe(3);
});

test("Run a month", { annotation: { type: "replaces", description: "guide:domains#run-a-month" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "run-a-month");
  await stored(judge, uuid, "system.months.length").toBe(1);
  await stored(judge, uuid, "system.treasuryGp").toBe(500);
});

test("Run the realm's month", { annotation: { type: "replaces", description: "guide:domains#run-the-realms-month" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "run-the-realms-month");
  await stored(judge, uuid, "system.months.length").toBe(1);
  await stored(judge, uuid, "system.month.recruiting").toBe(false);
});

test("Roll a vagary of peace", { annotation: { type: "replaces", description: "guide:domains#roll-a-vagary-of-peace" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "roll-a-vagary-of-peace");
});

test("Follow an army's vagaries", { annotation: { type: "replaces", description: "guide:domains#follow-an-armys-vagaries" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Reed host", type: "acks-extras.group" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "follow-an-armys-vagaries");
  await stored(judge, uuid, "flags.acks-extras.vagaries.where").toBe("besieging");
  await stored(judge, uuid, "flags.acks-extras.vagaries.rows.length").not.toBe(0);
});

test("Roll a favor or duty", { annotation: { type: "replaces", description: "guide:domains#roll-a-favor-or-duty" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "roll-a-favor-or-duty");
});

test("Grant and revoke a charter of monopoly", { annotation: { type: "replaces", description: "guide:domains#grant-and-revoke-a-charter-of-monopoly" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "grant-and-revoke-a-charter-of-monopoly");
  await stored(judge, uuid, "system.favors.length").toBe(1);
});

test("Throw for encounters", { annotation: { type: "replaces", description: "guide:domains#throw-for-encounters" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "throw-for-encounters");
  await trackMade(judge, ledger, "monster", "Wolves");
  await stored(judge, uuid, "system.encounters.length").toBe(1);
  await stored(judge, uuid, "system.encounters.0.count").toBe(20);
  await stored(judge, uuid, "system.encounters.0.name").toBe("Wolves");
});

test("Realm", { annotation: { type: "replaces", description: "guide:domains#realm" } }, async ({ judge, ledger }) => {
  const marsh = await ledger.create("Actor", { name: "Marsh Hold", type: "acks-extras.domain" });
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain", system: { vassalRows: [{ id: "eelfen0000000000", name: "Eel fen", tributeGp: 50 }] } });
  /** @returns {Promise<string[]>} The uuids of the domains named March of Sedge or Eel fen. */
  const sedge = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.domain");
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null && ["March of Sedge", "Eel fen"].includes(r.name)).map((r) => r.uuid);
  };
  const sheet = await openSheet(judge, uuid);
  try {
    await walkGuide(judge, "domains", "realm");
    await tab(sheet, "others");
    await sheet.locator('[data-tab="others"] details[data-row-id] summary').click();
    await sheet.locator('[data-action="promoteVassal"]').click();
    await judge.locator('dialog[open] [data-action="yes"]').click();
    await stored(judge, marsh.uuid, "system.parentUuid").toBe(uuid);
    await stored(judge, uuid, "system.vassalRows.length").toBe(0);
    await expect.poll(async () => (await sedge()).length).toBe(2);
  } finally {
    for (const made of await sedge()) await ledger.track(made, "Actor");
  }
});

test("The Domains map mode", { annotation: { type: "replaces", description: "guide:domains#on-the-map" } }, async ({ judge, ledger }) => {
  const reed = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await ledger.create("Actor", { name: "March of Eels", type: "acks-extras.domain", system: { parentUuid: reed.uuid } });
  await ledger.create("Actor", { name: "Barony of Dale", type: "acks-extras.domain" });
  const scene = await ledger.create("Scene", { name: "Reed marshes", width: 1400, height: 1000, padding: 0, grid: { type: 2, size: 100 } });
  await viewScene(judge, scene.id);
  await judge.locator('button[data-action="control"][data-control="acksBattlemap"]').click();
  await judge.locator('button[data-tool="terrain"]').click();
  const palette = judge.locator('[id="acks-extras-terrain-palette"]');
  await palette.locator('[data-action="pickLayer"][data-layer="domain"]').click();
  await palette.locator('[data-action="pickSize"][data-radius="1"]').click();
  const board = /** @type {{ x: number, y: number, width: number, height: number }} */ (await judge.locator("#board").boundingBox());
  const [x, y] = [board.x + board.width / 2, board.y + board.height / 2];
  // Each domain is painted by a press on the map, side by side and clear of the windows.
  for (const [name, at] of /** @type {[string, number][]} */ ([["Barony of Reed", 220], ["March of Eels", 320], ["Barony of Dale", 420]])) {
    await palette.getByRole("button", { name, exact: true }).click();
    await judge.mouse.move(x + at, y);
    await judge.mouse.down();
    await judge.mouse.up();
  }
  await judge.locator('button[data-tool="mapModes"]').click();
  await walkGuide(judge, "domains", "on-the-map");
  await expect(judge.locator('[data-action="pickMode"][data-mode="domain"]')).toHaveAttribute("aria-pressed", "true");
});
