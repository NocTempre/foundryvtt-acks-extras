// @ts-check
/**
 * The places guide walked as written: each section's numbered steps done on the
 * Judge's seat, and what they leave in the world read back.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, label, live, openSheet, stored, storedSetting, putSetting, shut, tab, actorRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

/** @type {(judge: Seats["judge"]) => Promise<Row[]>} The places in the Actors directory. */
async function places(judge) {
  /** @type {unknown} */
  const rows = await actorRows(judge, "acks-extras.location", ["system.parentUuid", "system.stack.count"]);
  return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
}

/** @type {(ledger: Seats["ledger"], name: string) => Promise<{ uuid: string }>} A character carrying a purse. */
async function carrier(ledger, name) {
  const who = await ledger.create("Actor", { name, type: "character" });
  await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 100, coppervalue: 100 } }, { parent: who.uuid });
  return who;
}

test("Make a place", { annotation: { type: "replaces", description: "guide:location#make-a-place" } }, async ({ judge, ledger }) => {
  const before = new Set((await places(judge)).map((r) => r.uuid));
  const made = async () => (await places(judge)).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "location", "make-a-place");
    await expect.poll(async () => (await made()).some((r) => r.at["system.stack.count"] === 8)).toBe(true);
    const rows = await made();
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => rows.some((p) => p.uuid === r.at["system.parentUuid"]))).toHaveLength(1);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Say who is here", { annotation: { type: "replaces", description: "guide:location#say-who-is-here" } }, async ({ judge, ledger }) => {
  const place = await ledger.create("Actor", { name: "Riverside Inn", type: "acks-extras.location" });
  await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, place.uuid);
  await walkGuide(judge, "location", "say-who-is-here");
  await stored(judge, place.uuid, "system.roster.length").toBe(0);
});

/** @type {(ledger: Seats["ledger"], ...names: string[]) => Promise<void>} Characters of these names: a market's **Acting as** and a window's **From** offer the ones there are. */
async function people(ledger, ...names) {
  for (const name of names) await ledger.create("Actor", { name, type: "character" });
}

test("Mark a gate", { annotation: { type: "replaces", description: "guide:location#mark-a-places-role" } }, async ({ judge, ledger }) => {
  const town = await ledger.create("Actor", { name: "Riverside", type: "acks-extras.location" });
  const gate = await ledger.create("Actor", { name: "East Gate", type: "acks-extras.location", system: { parentUuid: town.uuid } });
  await people(ledger, "Marcus");
  await openSheet(judge, town.uuid);
  await walkGuide(judge, "location", "add-a-market");
  await openSheet(judge, gate.uuid);
  await walkGuide(judge, "location", "mark-a-places-role");
  await stored(judge, gate.uuid, "system.role").toBe("gate");
});

test("Store goods there", { annotation: { type: "replaces", description: "guide:location#store-goods-there" } }, async ({ judge, ledger }) => {
  const place = await ledger.create("Actor", { name: "Riverside Inn", type: "acks-extras.location" });
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const rope = await ledger.create("Item", { name: "Rope", type: "item" }, { parent: marcus.uuid });
  await people(ledger, "Elena");
  await openSheet(judge, place.uuid);
  await walkGuide(judge, "location", "store-goods-there");
  await stored(judge, rope.uuid, "name").toBe(null);
});

test("Pay the house", { annotation: { type: "replaces", description: "guide:location#pay-the-house" } }, async ({ judge, ledger }) => {
  const place = await ledger.create("Actor", { name: "Riverside Inn", type: "acks-extras.location" });
  await carrier(ledger, "Marcus");
  await carrier(ledger, "Elena");
  await openSheet(judge, place.uuid);
  await walkGuide(judge, "location", "pay-the-house");
  await stored(judge, place.uuid, "items.length").toBeGreaterThan(0);
});

test("Change the two world settings", { annotation: { type: "replaces", description: "guide:location#when-a-place-is-deleted, #paying-with-coin-kept-elsewhere" } }, async ({ judge }) => {
  await putSetting(judge, "acks-extras", "storageDeletePolicy", "return");
  await putSetting(judge, "acks-extras", "coinScope", "all");
  try {
    await walkGuide(judge, "location", "when-a-place-is-deleted");
    await storedSetting(judge, "acks-extras", "storageDeletePolicy").toBe("lose");
    await walkGuide(judge, "location", "paying-with-coin-kept-elsewhere");
    await storedSetting(judge, "acks-extras", "coinScope").toBe("hand");
  } finally {
    await putSetting(judge, "acks-extras", "storageDeletePolicy", "return");
    await putSetting(judge, "acks-extras", "coinScope", "all");
  }
});

test("Open the storage manager", { annotation: { type: "replaces", description: "guide:location#give-a-character-a-vault" } }, async ({ judge, ledger }) => {
  const inn = await ledger.create("Actor", { name: "Riverside Inn", type: "acks-extras.location" });
  const sheet = await openSheet(judge, inn.uuid);
  await tab(sheet, "storage");
  await sheet.getByRole("button", { name: label("ACKS-LOCATION.storage.holdGoods"), exact: true }).click();
  await stored(judge, inn.uuid, "flags.acks-extras.storage.provider").toBe(true);
  await shut(sheet);
  await walkGuide(judge, "location", "give-a-character-a-vault");
  await expect(judge.getByRole("button", { name: label("ACKS-LOCATION.manager.createVault"), exact: true })).toBeVisible();
});

test("Add a market, say what it offers, remove it", { annotation: { type: "replaces", description: "guide:location#add-a-market, #say-what-a-market-offers, #remove-a-market" } }, async ({ judge, ledger }) => {
  const town = await ledger.create("Actor", { name: "Riverside", type: "acks-extras.location" });
  await people(ledger, "Marcus");
  await openSheet(judge, town.uuid);
  await walkGuide(judge, "location", "add-a-market");
  await stored(judge, town.uuid, "system.market.marketClassOverride").toBe(4);
  await walkGuide(judge, "location", "say-what-a-market-offers");
  await stored(judge, town.uuid, "system.market.offers.length").toBe(0);
  await walkGuide(judge, "location", "remove-a-market");
  await stored(judge, town.uuid, "system.market").toBe(null);
});

test("See which domain holds a place", { annotation: { type: "replaces", description: "guide:location#see-which-domain-holds-a-place" } }, async ({ judge, ledger }) => {
  const town = await ledger.create("Actor", { name: "Riverside", type: "acks-extras.location" });
  await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain", system: { holdings: [{ id: "reedHolding", uuid: town.uuid, name: "Riverside", role: "other", families: null, marketClass: null, investmentGp: 0, note: "", hidden: false }] } });
  await openSheet(judge, town.uuid);
  await walkGuide(judge, "location", "see-which-domain-holds-a-place");
  await stored(judge, town.uuid, "name").toBe("Riverside");
});

test("Keep a gladiator school", { annotation: { type: "replaces", description: "guide:location#keep-a-gladiator-school" } }, async ({ judge, ledger }) => {
  const made = async () => [...await actorRows(judge, "character"), ...await actorRows(judge, "acks-extras.faction")].filter((row) => row.pack === null).map(({ uuid }) => uuid);
  const before = new Set(await made());
  const yard = await ledger.create("Actor", { name: "The Yard", type: "acks-extras.location" });
  await openSheet(judge, yard.uuid);
  try {
    await walkGuide(judge, "location", "keep-a-gladiator-school");
    const house = (await actorRows(judge, "acks-extras.faction")).find(({ uuid }) => !before.has(uuid))?.uuid ?? "";
    await stored(judge, house, "system.seatUuid").toBe(yard.uuid);
    await stored(judge, house, "system.school.fighters.0.state").toBe("ready");
    await stored(judge, house, "system.school.staff.0.wage").toBe(50);
  } finally {
    for (const uuid of await made()) if (!before.has(uuid)) await ledger.track(uuid, "Actor");
  }
});

test("Ask the crowd and sponsor games", { annotation: { type: "replaces", description: "guide:location#ask-the-crowd-and-sponsor-games" } }, async ({ judge, ledger }) => {
  const patron = await ledger.create("Actor", { name: "The Patron", type: "character" });
  await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 500 } }, { parent: patron.uuid });
  const first = { id: "reedbout00000001", a: { name: "Reed" }, b: { name: "Sedge" }, ends: "crowd" };
  const town = await ledger.create("Actor", { name: "The Ring", type: "acks-extras.location", system: { games: { heading: "The Ring", card: [first], sponsoring: { plan: { who: patron.uuid } } } } });
  const fighters = [];
  for (const name of ["Flint", "Bramble"]) {
    const { uuid } = await ledger.create("Actor", { name, type: "character", system: { details: { level: 0 } } });
    fighters.push({ id: `reed${name.toLowerCase()}`.padEnd(16, "0"), uuid });
  }
  const yard = await ledger.create("Actor", { name: "The Yard", type: "acks-extras.location", system: { parentUuid: town.uuid } });
  await ledger.create("Actor", { name: "Yard School", type: "acks-extras.faction", system: { kind: "school", seatUuid: yard.uuid, school: { fighters, terms: { worth: 100, rent: 50 } } } });
  await openSheet(judge, town.uuid);
  await walkGuide(judge, "location", "ask-the-crowd-and-sponsor-games");
  await stored(judge, town.uuid, "system.games.card.0.losers.0.verdict").toBe("spared");
  await stored(judge, town.uuid, "system.games.card.1.sponsor").toBe(patron.uuid);
});
