// @ts-check
/**
 * The factions guide walked as written: a faction made and filled, its chart
 * drawn, a group joined, a relation set and a row of standing recorded, each
 * read back.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, openSheet, stored, storedSetting, putSetting, actorRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Make a faction", { annotation: { type: "replaces", description: "guide:factions#make-a-faction" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The factions in the Actors directory. */
  const factions = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.faction", ["system.kind"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await factions()).map((r) => r.uuid));
  const made = async () => (await factions()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "factions", "make-a-faction");
    await expect.poll(async () => (await made()).map((r) => r.at["system.kind"])).toEqual(["guild"]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Write down what it wants", { annotation: { type: "replaces", description: "guide:factions#write-down-what-it-wants" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "write-down-what-it-wants");
  await stored(judge, uuid, "system.aims.0").toEqual({ text: "A lamp on every corner", when: "When the council meets", page: "", hidden: true });
});

test("Seat a faction and enrol its people", { annotation: { type: "replaces", description: "guide:factions#seat-a-faction-and-enrol-its-people" } }, async ({ judge, ledger }) => {
  const place = await ledger.create("Actor", { name: "Dockside", type: "acks-extras.location" });
  const person = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "seat-a-faction-and-enrol-its-people");
  await stored(judge, uuid, "system.seatUuid").toBe(place.uuid);
  await stored(judge, uuid, "system.members.0.uuid").toBe(person.uuid);
  await stored(judge, uuid, "system.members.0.title").toBe("Keeper of the lamps");
  await stored(judge, uuid, "system.members.0.hidden").toBe(true);
});

test("Keep its record, its staff and its money", { annotation: { type: "replaces", description: "guide:factions#keep-its-record, #give-it-a-staff, #pay-it" } }, async ({ judge, ledger }) => {
  const person = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction", system: { members: [{ uuid: person.uuid, name: "Marcus", kind: "actor", quantity: 1 }] } });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "keep-its-record");
  await stored(judge, uuid, "system.record.0.uuid").toBe(person.uuid);
  await walkGuide(judge, "factions", "give-it-a-staff");
  await stored(judge, uuid, "system.members.length").toBe(1);
  await stored(judge, uuid, "system.members.0.post").not.toBe("");
  await walkGuide(judge, "factions", "pay-it");
  await stored(judge, uuid, "system.syndicate.treasuryGp").toBe(490);
  await stored(judge, uuid, "system.log.0.gp").toBe(-10);
});

test("Count the people and draw the chart", { annotation: { type: "replaces", description: "guide:factions#count-the-people-nobody-names, #draw-its-chart, #take-a-row-off-the-chart" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "count-the-people-nobody-names");
  await stored(judge, uuid, "system.strength.columns.0.label").toBe("Lamp crews");
  await walkGuide(judge, "factions", "draw-its-chart");
  await stored(judge, uuid, "system.units.0.label").toBe("Night watch");
  await walkGuide(judge, "factions", "take-a-row-off-the-chart");
  await stored(judge, uuid, "system.units.length").toBe(0);
});

test("Join a group to a faction", { annotation: { type: "replaces", description: "guide:factions#join-a-group-to-a-faction" } }, async ({ judge, ledger }) => {
  const faction = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  const group = await ledger.create("Actor", { name: "Lamp crew", type: "acks-extras.group" });
  await openSheet(judge, group.uuid);
  await walkGuide(judge, "factions", "join-a-group-to-a-faction");
  await stored(judge, faction.uuid, "system.units.length").toBe(1);
});

test("Who deals with whom", { annotation: { type: "replaces", description: "guide:factions#who-deals-with-whom" } }, async ({ judge, ledger }) => {
  await ledger.create("Actor", { name: "Night Market", type: "acks-extras.faction" });
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "who-deals-with-whom");
  await stored(judge, uuid, "system.relations.0.note").toBe("The harbour trade");
});

test("Write down its services", { annotation: { type: "replaces", description: "guide:factions#write-down-its-services" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "write-down-its-services");
  await stored(judge, uuid, "system.services.0.percent").toBe(60);
});

test("Let someone join", { annotation: { type: "replaces", description: "guide:factions#let-someone-join" } }, async ({ judge, ledger }) => {
  const person = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction", system: { joining: { parts: [{ kind: "always", label: "A sure thing", value: 20 }], title: "Lamp boy" } } });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "let-someone-join");
  await stored(judge, uuid, "system.members.0.uuid").toBe(person.uuid);
  await stored(judge, uuid, "system.members.0.title").toBe("Lamp boy");
  await stored(judge, uuid, "system.applicants.length").toBe(0);
});

test("Keep the ledger", { annotation: { type: "replaces", description: "guide:factions#keep-the-ledger" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "keep-the-ledger");
  await stored(judge, uuid, "system.standing.0.reason").toBe("Lit the docks");
});

test("Work a hijink", { annotation: { type: "replaces", description: "guide:factions#work-a-hijink" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction", system: { kind: "guild" } });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "work-a-hijink");
  await stored(judge, uuid, "system.hijinks.0.kind").toBe("spying");
  await stored(judge, uuid, "system.hijinks.0.crew.0.target").toBe(11);
});

test("Let standing move a market", { annotation: { type: "replaces", description: "guide:factions#let-standing-move-a-market" } }, async ({ judge }) => {
  /** @type {unknown} */
  const was = await putSetting(judge, "acks-extras", "standingPerClassStep", 0);
  try {
    await walkGuide(judge, "factions", "let-standing-move-a-market");
    await storedSetting(judge, "acks-extras", "standingPerClassStep").toBe(1);
  } finally {
    await putSetting(judge, "acks-extras", "standingPerClassStep", was);
  }
});
