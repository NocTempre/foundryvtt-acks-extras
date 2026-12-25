// @ts-check
/**
 * A faction with everything an adventure's import fills is built from its sheet
 * alone, equals the one it was read from, and says what building it took.
 */
// owner-asked: "Also write the 'by hand' tests as a usability metric"
import * as fixtures from "../fixtures.mjs";

/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: import("@playwright/test").Page, ledger: Ledger }} Seats */

const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, buildByHand, countEffort, effortOf, systemOf } = /** @type {{ live: (url: string) => void } & typeof import("../by-hand.mjs")} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

test("a faction built by hand equals a filled one, and its effort is counted", { annotation: { type: "replaces", description: "hand-built against imported, factions" } }, async ({ judge, ledger }, testInfo) => {
  test.setTimeout(300_000);
  const place = (/** @type {string} */ name) => ledger.create("Actor", { name, type: "acks-extras.location" });
  const person = (/** @type {string} */ name) => ledger.create("Actor", { name, type: "character", system: { details: { level: 4 } } });
  const [hall, loft] = [await place("Lamp hall"), await place("Oil loft")];
  const [head, clerk, crew] = [await person("Osk the lamplighter"), await person("Wenna the clerk"), await person("Night crew")];
  const rivals = await ledger.create("Actor", { name: "Candlemakers", type: "acks-extras.faction" });
  const table = await ledger.create("RollTable", { name: "What the lamplighters say", formula: "2d6", results: [{ type: "text", description: "Out", range: [2, 6] }, { type: "text", description: "Soon", range: [7, 8] }, { type: "text", description: "In", range: [9, 12] }] });
  const member = { img: "icons/svg/mystery-man.svg", kind: "actor", hidden: false, quantity: 1 };
  const filled = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction", system: {
    kind: "senate", seatUuid: hall.uuid, leaderUuid: head.uuid, color: "#003f40", banner: "icons/svg/fire.svg",
    aims: [{ text: "A lamp on every corner", when: "", page: "p. 3", hidden: false }, { text: "The council in the dark", when: "When the oil runs out", page: "", hidden: true }],
    holdings: [{ uuid: loft.uuid, name: loft.name, note: "Where the oil is kept", hidden: true }],
    members: [
      { ...member, uuid: head.uuid, name: head.name, title: "First lamp" },
      { ...member, uuid: clerk.uuid, name: clerk.name, title: "Clerk", hidden: true },
      { ...member, uuid: crew.uuid, name: crew.name, title: "", quantity: 6 },
    ],
    relations: [{ uuid: rivals.uuid, name: rivals.name, stance: "rival", note: "They sell to the same streets.", hidden: false }],
    gmNotes: "<p>They light the lower town.</p><p>They know who walks it.</p>",
    services: [{ does: "buy", text: "Buys lamp oil", note: "No questions", page: "p. 4", percent: 60, friendPercent: 80 }, { does: "refuse", text: "Turns away paladins", alignment: "lawful", classes: "Paladin", hidden: true }],
    duties: [{ text: "Dues", figure: "2 gp a month", page: "p. 5" }],
    joining: {
      who: "Anyone who owns a ladder", fee: 5, wait: "1d4", waitUnit: "week", dice: "2d6", target: 9, title: "Apprentice", page: "p. 5", tableUuid: table.uuid,
      parts: [{ kind: "ability", label: "Quick hands", key: "dex", value: null }, { kind: "asked", label: "Well spoken of", value: 2 }],
      outcomes: [{ at: 1, does: "refuse" }, { at: 2, does: "wait", wait: "1d3", waitUnit: "week" }, { at: 3, does: "admit" }],
    },
    senate: { seats: 2 },
    senators: [{ id: "a", uuid: head.uuid, name: head.name, level: 4, party: "Oil" }, { id: "b", uuid: clerk.uuid, name: clerk.name, level: 3, party: "Wax" }],
  } });
  const want = await systemOf(judge, filled.uuid);
  await countEffort(judge);
  const uuid = await buildByHand(judge, "Lamplighters by hand", /** @type {import("../by-hand.mjs").Wanted} */ (/** @type {unknown} */ (want)));
  ledger.track(uuid, "Actor");
  const effort = await effortOf(judge);
  testInfo.annotations.push({ type: "effort", description: Object.entries(effort).map(([what, n]) => `${what} ${n}`).join(", ") });
  expect(await systemOf(judge, uuid)).toEqual(want);
});
