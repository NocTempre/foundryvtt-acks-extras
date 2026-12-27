// @ts-check
/**
 * A faction with everything an adventure's import fills is built from its sheet
 * alone, equals the one it was read from, and says what building it took.
 */
// owner-asked: "Also write the 'by hand' tests as a usability metric"
import * as fixtures from "../fixtures.mjs";

/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: import("@playwright/test").Page, player: import("@playwright/test").Page, ledger: Ledger }} Seats */

const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, openSheet, tab, shut, shelfOf, dropShelf, onlyListed, importEntry, buildByHand, countEffort, effortOf, systemOf, label, opens, stored, pickFrom } = /** @type {{ live: (url: string) => void } & typeof import("../by-hand.mjs") & typeof import("../helpers.mjs") & typeof import("../places.mjs") & typeof import("../clients.mjs")} */ (/** @type {unknown} */ (fixtures));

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

test("a faction brought in from a compendium opens while its seat still lies there", { annotation: { type: "replaces", description: "opening a faction whose seat is in a compendium" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [hall, guild] = [`Shelf hall ${tag}`, `Shelf guild ${tag}`];
  const { pack, uuids: [seat = ""] } = await shelfOf(judge, `Test shelf ${tag}`, [
    () => ({ name: hall, type: "acks-extras.location" }),
    ([seatUuid]) => ({ name: guild, type: "acks-extras.faction", system: { kind: "syndicate", seatUuid } }),
  ]);
  try {
    const uuid = await importEntry(judge, pack, guild);
    ledger.track(uuid, "Actor");
    expect(await onlyListed(judge, seat), "the seat was not loaded with it").toBe(true);
    const sheet = await openSheet(judge, uuid);
    await expect(sheet).toContainText(guild);
    await tab(sheet, "ground");
    await expect(sheet.locator('[data-drop-zone="seat"]')).toContainText(hall);
    // Each page is drawn anew as it is turned to.
    for (const page of ["members", "relations", "overview"]) await tab(sheet, page);
    await shut(sheet);
  } finally {
    await dropShelf(judge, pack);
  }
});

test("a faction whose staff draws no wage keeps its wage button, grey, and a Judge's right click still pays", { annotation: { type: "replaces", description: "paying a faction with no wage on any post" } }, async ({ judge, player, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: `Test lamps ${tagOf()}`, type: "acks-extras.faction", ownership: { default: 3 }, system: { kind: "syndicate", syndicate: { treasuryGp: 100 }, posts: [{ id: "testpost00000001", name: "Watch", need: 2, wage: null }] } });
  const [win, theirs] = await Promise.all([judge, player].map((page) => openSheet(page, uuid)));
  if (!win || !theirs) throw new Error("no sheet opened");
  await Promise.all([win, theirs].map((sheet) => tab(sheet, "money")));
  const pay = win.locator('[data-action="payWages"]');
  const held = theirs.locator('[data-action="payWages"]');
  await expect(held).toBeDisabled();
  await expect(held).toHaveAttribute("data-tooltip-text", label("ACKS-FACTIONS.money.noCost"));
  await expect(pay).toHaveClass(/is-locked/u);
  await expect(pay).toHaveAttribute("data-tooltip-text", label("ACKS-FACTIONS.money.noCostJudge"));
  // A plain press does nothing: the ledger holds the right click's row alone.
  await pay.click();
  const bill = await opens(pay, "right");
  await expect(bill.locator('[name="months"]')).toHaveValue("0");
  await bill.locator('[name="gp"]').fill("30");
  await bill.locator('button[data-action="once"]').click();
  await stored(judge, uuid, "system.syndicate.treasuryGp").toBe(70);
  await expect(win.locator("[data-money]")).toHaveCount(1);
  await expect(pay).toHaveClass(/is-locked/u);
});

test("what a faction is given from a list is chosen first: the list opens empty, and Add waits for it", { annotation: { type: "replaces", description: "adding from a list that opened on its first entry" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [, second] = [await ledger.create("Actor", { name: `Test first ${tag}`, type: "acks-extras.faction" }), await ledger.create("Actor", { name: `Test second ${tag}`, type: "acks-extras.faction" })];
  const { uuid } = await ledger.create("Actor", { name: `Test lamps ${tag}`, type: "acks-extras.faction", system: { kind: "syndicate" } });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "relations");
  const add = sheet.locator('[data-action="addRelation"]');
  const list = sheet.locator('[data-pick="relationPick"]');
  await expect(list).toHaveValue("");
  await expect(add).toBeDisabled();
  await expect(add).toHaveAttribute("data-tooltip-text", label("ACKS-LIB.bucket.pickFirst"));
  await pickFrom(list, second.uuid);
  await expect(add).toBeEnabled();
  await add.click();
  await stored(judge, uuid, "system.relations").toHaveLength(1);
  await stored(judge, uuid, "system.relations.0.uuid").toBe(second.uuid);
  // Added, it is empty again.
  await expect(list).toHaveValue("");
  await expect(add).toBeDisabled();
});
