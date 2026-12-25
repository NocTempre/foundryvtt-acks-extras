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
    senate: { seats: 2 },
    senators: [{ id: "a", uuid: head.uuid, name: head.name, level: 4, party: "Oil" }, { id: "b", name: "Mother Tallow", level: 3, party: "Wax" }],
  } });
  const want = await systemOf(judge, filled.uuid);
  await countEffort(judge);
  const uuid = await buildByHand(judge, "Lamplighters by hand", /** @type {import("../by-hand.mjs").Wanted} */ (/** @type {unknown} */ (want)));
  ledger.track(uuid, "Actor");
  const effort = await effortOf(judge);
  testInfo.annotations.push({ type: "effort", description: Object.entries(effort).map(([what, n]) => `${what} ${n}`).join(", ") });
  expect(await systemOf(judge, uuid)).toEqual(want);
});
