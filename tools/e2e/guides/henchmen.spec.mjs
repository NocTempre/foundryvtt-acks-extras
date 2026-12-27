// @ts-check
/** The henchmen guide walked as written: searches posted at a place with a market, then a retinue, its card, its wages and a hired unit's coin. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, actorRows, live, advanceMonths, coin, label, openSheet, shut, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */

/** @type {(ledger: Seats["ledger"]) => Promise<{ marcus: string, town: string }>} Marcus with coin, and a place that has no market yet. */
async function searcher(ledger) {
  const { uuid: marcus } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 100, coppervalue: 100 } }, { parent: marcus });
  const { uuid: town } = await ledger.create("Actor", { name: "Riverside", type: "acks-extras.location" });
  return { marcus, town };
}

/** @typedef {{ uuid: string, pack: string | null }} Row */

/** Two dozen pikes for hire, as a search for mercenaries leaves them in a market. The troop and its wage are made up. */
const PIKES = {
  id: "reedPikes", segment: "", privateToUuid: "", name: "Reed pikes", gender: "", culture: "", age: null, occupation: "", appearance: "", hitDice: "", profCount: null,
  lastResolutionId: "", highlightFor: "", monthLong: true, networkFor: "", kind: "mercenary", quantity: 24, level: 0, classKey: "", classRarity: "", template: "",
  attributes: { str: null, int: null, wil: null, dex: null, con: null, cha: null }, hpRoll: null, doubleD100: [], wageGp: 5, wageUnit: "month", troopType: "", specialistType: "",
  availableFromTime: 0, status: "available", refusals: [], notes: "",
};

/** @type {(ledger: Seats["ledger"]) => Promise<string>} A town whose market has the pikes, and two characters to choose the hiring one from, Marcus one who can train troops. */
async function musterTown(ledger) {
  const { uuid: marcus } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  // One rank trains nobody by the book, so he has taken it more than once.
  for (let rank = 0; rank < 3; rank += 1) await ledger.create("Item", { name: "Manual of Arms", type: "ability" }, { parent: marcus });
  await ledger.create("Actor", { name: "Elena", type: "character" });
  const { uuid } = await ledger.create("Actor", { name: "Riverside", type: "acks-extras.location", system: { market: { marketClassOverride: 4, candidates: [PIKES] } } });
  return uuid;
}

/** @type {(ledger: Seats["ledger"], employer: string) => Promise<void>} A power of the employer's own that adds one to their hirelings' morale. */
async function sternVoice(ledger, employer) {
  const { uuid } = await ledger.create("Item", { name: "Stern voice", type: "ability" }, { parent: employer });
  await ledger.create("ActiveEffect", { name: "Stern voice", changes: [{ key: "flags.acks-extras.moraleBase", type: "add", value: "1" }] }, { parent: uuid });
}

/** @type {(ledger: Seats["ledger"]) => Promise<{ marcus: string, hedda: string }>} An employer with coin, and a character with a wage of her own who is not yet in service. */
async function retinue(ledger) {
  const { marcus } = await searcher(ledger);
  const { uuid: hedda } = await ledger.create("Actor", { name: "Hedda Crane", type: "character", system: { retainer: { wage: "15" } } });
  return { marcus, hedda };
}

test("Look for hirelings, let time pass", { annotation: { type: "replaces", description: "guide:henchmen#look-for-hirelings, #let-time-pass" } }, async ({ judge, ledger }) => {
  const { marcus, town } = await searcher(ledger);
  await openSheet(judge, town);
  await walkGuide(judge, "location", "add-a-market");
  await walkGuide(judge, "henchmen", "look-for-hirelings");
  await stored(judge, town, "system.market.boards.0.name").toBe("Harbor watch");
  await stored(judge, town, "system.market.postings.0.employerUuid").toBe(marcus);
  // Pressed again, the lit button stops the search when its paid week ends.
  const any = judge.getByRole("button", { name: `${label("ACKS-HENCHMEN.board.everyKind")}: ${label("ACKS-HENCHMEN.board.any")}`, exact: true });
  await judge.locator('[id^="acks-extras-board-"]').getByRole("button", { name: label("ACKS-HENCHMEN.board.tab.henchmen"), exact: true }).click();
  await any.click();
  await stored(judge, town, "system.market.postings.0.ending").toBe(true);
  await any.click();
  await stored(judge, town, "system.market.postings.0.ending").toBe(false);
  await openSheet(judge, town);
  await walkGuide(judge, "henchmen", "let-time-pass");
  await stored(judge, town, "system.market.postings.length").toBe(1);
});

test("Place an NPC yourself", { annotation: { type: "replaces", description: "guide:henchmen#place-an-npc-yourself" } }, async ({ judge, ledger }) => {
  const { town } = await searcher(ledger);
  await ledger.create("Actor", { name: "Old Bet", type: "character" });
  await openSheet(judge, town);
  await walkGuide(judge, "location", "add-a-market");
  await walkGuide(judge, "henchmen", "place-an-npc-yourself");
  await stored(judge, town, "system.market.specialHires.length").toBe(1);
});

test("Make someone an offer", { annotation: { type: "replaces", description: "guide:henchmen#make-someone-an-offer" } }, async ({ judge, ledger }) => {
  const { town } = await searcher(ledger);
  await ledger.create("Actor", { name: "Old Bet", type: "character", system: { retainer: { category: "specialist" } } });
  await openSheet(judge, town);
  await walkGuide(judge, "location", "add-a-market");
  await walkGuide(judge, "henchmen", "place-an-npc-yourself");
  await walkGuide(judge, "henchmen", "make-someone-an-offer");
  await stored(judge, town, "system.market.specialHires.0.status").toBe("available");
});

test("Make an offer to part of a row", { annotation: { type: "replaces", description: "guide:henchmen#make-an-offer-to-part-of-a-row" } }, async ({ judge, ledger }) => {
  const town = await musterTown(ledger);
  await openSheet(judge, town);
  await walkGuide(judge, "henchmen", "make-an-offer-to-part-of-a-row");
  await stored(judge, town, "system.market.candidates.0.quantity").toBe(24);
  // The offer is left unmade.
  await shut(judge.locator("dialog[open]"));
});

/** @type {(seats: { judge: Seats["judge"], ledger: Seats["ledger"] }, then: (company: string) => Promise<void>) => Promise<void>} Hire the pikes as the guide says, go on with the company's sheet open, and leave nothing the hire made. */
async function hiredCompany({ judge, ledger }, then) {
  const town = await musterTown(ledger);
  /** @returns {Promise<Row[]>} The world's groups and characters: a hire makes the company, and may make the body its rows stand for. */
  const held = async () => {
    /** @type {unknown} */
    const rows = [...await actorRows(judge, "acks-extras.group"), ...await actorRows(judge, "character")];
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await openSheet(judge, town);
    await walkGuide(judge, "henchmen", "hire-a-unit-as-a-group");
    await expect.poll(async () => (await made()).length).toBeGreaterThan(0);
    const company = (await made())[0]?.uuid ?? "";
    await stored(judge, company, "system.stacks.0.size.current").toBe(24);
    await openSheet(judge, company);
    await then(company);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
}

test("Hire a unit as a group", { annotation: { type: "replaces", description: "guide:henchmen#hire-a-unit-as-a-group, #look-the-company-over" } }, async ({ judge, ledger }) => {
  await hiredCompany({ judge, ledger }, async (company) => {
    await walkGuide(judge, "henchmen", "look-the-company-over");
    await stored(judge, company, "system.stacks.length").toBe(1);
  });
});

test("Inspect a company @corpus", { annotation: { type: "replaces", description: "guide:henchmen#inspect-a-company" } }, async ({ judge, ledger }) => {
  await hiredCompany({ judge, ledger }, async (company) => {
    await walkGuide(judge, "henchmen", "inspect-a-company");
    await stored(judge, company, "system.stacks.0.inspected.until").not.toBeNull();
  });
});

test("Keep a retinue, record a calamity, dismiss", { annotation: { type: "replaces", description: "guide:henchmen#keep-a-retinue, #record-a-calamity-and-dismiss" } }, async ({ judge, ledger }) => {
  const { marcus, hedda } = await retinue(ledger);
  await openSheet(judge, marcus);
  await walkGuide(judge, "henchmen", "keep-a-retinue");
  await stored(judge, marcus, "system.henchmenList.length").toBe(1);
  await walkGuide(judge, "henchmen", "record-a-calamity-and-dismiss");
  await stored(judge, marcus, "system.henchmenList").toEqual([]);
  await stored(judge, hedda, "system.retainer.managerid").toBe("");
});

test("The Followers views and the Service tab", { annotation: { type: "replaces", description: "guide:henchmen#switch-the-followers-views, #read-a-hirelings-service-tab" } }, async ({ judge, ledger }) => {
  const { marcus, hedda } = await retinue(ledger);
  await sternVoice(ledger, marcus);
  await openSheet(judge, marcus);
  await walkGuide(judge, "henchmen", "keep-a-retinue");
  await openSheet(judge, marcus);
  await walkGuide(judge, "henchmen", "switch-the-followers-views");
  await openSheet(judge, hedda);
  await walkGuide(judge, "henchmen", "read-a-hirelings-service-tab");
  await stored(judge, hedda, "system.retainer.managerid").toBe(marcus.split(".").at(-1));
});

test("Give a hireling the card and use it", { annotation: { type: "replaces", description: "guide:henchmen#give-hirelings-the-follower-card, #use-the-card" } }, async ({ judge, ledger }) => {
  const { marcus, hedda } = await retinue(ledger);
  await openSheet(judge, marcus);
  await walkGuide(judge, "henchmen", "keep-a-retinue");
  await walkGuide(judge, "henchmen", "give-hirelings-the-follower-card");
  await stored(judge, hedda, "flags.core.sheetClass").toBeTruthy();
  await openSheet(judge, hedda);
  await walkGuide(judge, "henchmen", "use-the-card");
  await stored(judge, hedda, "items.length").toBe(1);
});

test("Pay wages", { annotation: { type: "replaces", description: "guide:henchmen#pay-wages" } }, async ({ judge, ledger }) => {
  // Wages fall due for each calendar month gone by, so the clock is put on a month's first second before the hireling is enrolled.
  await advanceMonths(judge, 1);
  const { marcus, hedda } = await retinue(ledger);
  await openSheet(judge, marcus);
  await walkGuide(judge, "henchmen", "keep-a-retinue");
  await advanceMonths(judge, 1);
  await openSheet(judge, marcus);
  await walkGuide(judge, "henchmen", "pay-wages");
  await expect.poll(() => coin(judge, hedda)).toBeGreaterThan(0);
});

test("Give a hired unit coin", { annotation: { type: "replaces", description: "guide:henchmen#give-a-hired-unit-coin" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Tarn silver", type: "money", system: { quantity: 20, coppervalue: 10 } });
  const { uuid } = await ledger.create("Actor", { name: "Tarn company", type: "acks-extras.group" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "henchmen", "give-a-hired-unit-coin");
  await stored(judge, uuid, "items.length").toBe(1);
});
