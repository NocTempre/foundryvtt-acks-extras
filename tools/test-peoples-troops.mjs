// @ts-check
/**
 * Troops of every people, hired at a market and raised by a domain by one rule
 * (`scripts/lib/peoples.mjs`, RR 427-433, 439). Every figure is INVENTED; the
 * real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { Blank, echoWords, flatDice, partyFoundry, stage } from "./foundry-mock.mjs";
import { passed, test as t, testAsync } from "./suite.mjs";

stage({ foundry: partyFoundry(), Hooks: { on: () => 0, once: () => 0, callAll: () => true }, game: { user: { id: "gm", isGM: true, can: () => true }, i18n: echoWords, actors: [], time: { worldTime: 0 }, settings: { get: () => null }, users: { get: () => null, filter: () => [] } } });
flatDice();
Object.assign(globalThis, { Actor: Blank });

const tables = await import("../scripts/lib/tables.mjs");
Object.assign(globalThis, { acksExtras: { lib: { tables } } });
const { PEOPLES, peopleOfLand, peopleOfMarket } = await import("../scripts/lib/peoples.mjs");
const services = await import("../scripts/lib/services.mjs");
const { kindOptions, qualityOf, serviceFigures, troopRow, troopTypes } = await import("../scripts/henchmen/rules/troops.mjs");
const { refusalOf } = await import("../scripts/henchmen/rules/board-reach.mjs");
await import("../scripts/henchmen/engine/army.mjs");
const { searchKey } = await import("../scripts/henchmen/rules/searches.mjs");
const { poolsOf } = await import("../scripts/domains/levy-troops.mjs");
const { rollMonth } = await import("../scripts/henchmen/engine/recruitment.mjs");
const { callUp, comesAs, cropOf } = await import("../scripts/domains/levies.mjs");

/** @type {(cells: Record<string, number | null>) => Record<string, number | null>} A row of the armies' tables: a dash for each people not given. */
const row = (cells) => ({ ...Object.fromEntries(PEOPLES.map((people) => [people, null])), ...cells });
const wages = {
  mercenaryWages: { rows: [{ type: "lightInfantry", wages: { man: 7 }, morale: 0 }, { type: "heavyInfantry", wages: { man: 13 }, morale: 1 }, { type: "camelLancer", wages: { man: 50 }, morale: 1 }] },
  humanTroops: { rows: [{ key: "c", type: "conscript", wage: 2, morale: -3 }] },
  humanTroopsVeteran: { rows: [{ key: "v", type: "lightInfantry", wage: 17, morale: 1 }] },
  demiHumanTroops: { rows: [{ key: "em", people: "elf", type: "militia", wage: 9, morale: 0 }, { key: "el", people: "elf", type: "lightInfantry", wage: 23, morale: 2, saveClass: "E" }] },
  veteranShare: { share: 40 },
};
const armies = {
  mercenaryWages: { row1: row({ human: 7, elf: 23, orc: 4 }), row2: row({ human: 13, dwarf: 31, elf: 37 }), row14: row({ human: 50 }) },
  mercenaryMorale: { row1: row({ human: 0, elf: 2, orc: -1 }), row2: row({ human: 1, dwarf: 3, elf: 2 }) },
  realmMercenaries: { row1: { barony: "100 families" }, row2: { barony: "Week" }, row3: { barony: "40" }, row4: { barony: "20" }, row15: { barony: "10" } },
};
const load = () => {
  tables.resetTables();
  tables.registerTable({ id: "wages", tables: wages }, { priority: tables.PRIORITY.WORLD });
  tables.registerTable({ id: "armyTables", tables: armies }, { priority: tables.PRIORITY.WORLD });
};

t("a place takes its own people first, then its domain's, and a stronghold has one of its own", () => {
  const domains = { at: () => ({ people: "elf" }) };
  assert.deepEqual([peopleOfMarket({ people: "orc", place: {} }, domains), peopleOfMarket({ place: {} }, domains), peopleOfMarket({ place: {} }, null), peopleOfMarket({}, domains)], ["orc", "elf", "human", "human"]);
  assert.deepEqual([peopleOfLand({ people: "", kind: "vault" }), peopleOfLand({ people: "human", kind: "fastness" }), peopleOfLand({ people: "", kind: "clanhold" })], ["dwarf", "human", "human"]);
});

t("nothing imported holds no troop off and names no figure", () => {
  tables.resetTables();
  assert.deepEqual([troopTypes("elf"), serviceFigures({ type: "lightInfantry", people: "elf" })?.each], [[], null]);
  assert.equal(refusalOf({ kind: "mercenary", troopType: "lightInfantry" }, { market: { people: "dwarf" }, marketClass: 1, cap: null })?.why === "people", false);
});

t("each people is offered the troops it fights as, at its own wage and quality", () => {
  load();
  assert.deepEqual(["elf", "dwarf", "orc"].map((people) => troopTypes(people).toSorted((a, b) => a.localeCompare(b))), [["conscript", "heavyInfantry", "lightInfantry", "militia"], ["conscript", "heavyInfantry"], ["conscript", "lightInfantry"]]);
  assert.deepEqual(["human", "elf", "orc"].map((people) => serviceFigures({ type: "lightInfantry", people })?.each), [7, 23, 4]);
  assert.equal(troopRow({ type: "lightInfantry", people: "elf" })?.key, "el");
  assert.deepEqual([{ type: "lightInfantry" }, { type: "lightInfantry", veteran: true }, { type: "lightInfantry", people: "elf" }, { type: "militia", people: "elf" }, { type: "conscript", people: "elf" }, { type: "lightInfantry", people: "orc" }, {}].map((service) => qualityOf(service)), ["regular", "veteran", "veteran", "regular", "untrained", "regular", ""]);
  assert.deepEqual([kindOptions("lightInfantry", { judge: false }).length, kindOptions("lightInfantry", { judge: false, people: "elf" }).length], [2, 1]);
});

t("a market refuses the troops its people does not have, and follows the domain it lies in", () => {
  let people = "dwarf";
  services.register("domain-people", { at: () => ({ people, alignment: "" }) });
  const why = () => refusalOf({ kind: "mercenary", troopType: "lightInfantry" }, { market: { place: {} }, marketClass: 1, cap: null })?.why;
  assert.equal(why(), "people");
  // A number set by hand offers them anyway.
  const typed = { place: {}, offers: [{ id: "a", key: "mercenary:lightInfantry", kind: "", uuid: "", name: "", off: false, number: "3", wage: null, hidden: false }] };
  assert.equal(searchKey({ kind: "mercenary", troopType: "lightInfantry" }), typed.offers[0]?.key);
  assert.equal(refusalOf({ kind: "mercenary", troopType: "lightInfantry" }, { market: typed, marketClass: 1, cap: null }), null);
  people = "elf";
  assert.notEqual(why(), "people");
});

/** @param {{people?: string, kind?: string}} land */
const domain = (land) => {
  /** @type {Record<string, unknown>[]} */
  const writes = [];
  const system = { land: { people: "", kind: "", ...land }, vassalRows: [], levies: [], levyDead: { conscript: 0, militia: 0, clanhold: 0 }, territory: [{ families: 100 }], month: {}, morale: { current: 0 }, rulerUuid: "", alignment: "", holdings: [], treasuryGp: 0 };
  return { writes, uuid: "Actor.d", name: "D", ownership: {}, system: { ...system, toObject: () => structuredClone(system) }, update: (/** @type {Record<string, unknown>} */ data) => Promise.resolve(writes.push(data)) };
};

t("a realm's search counts only the troops of the people picked", () => {
  const crops = ["human", "elf", "orc"].map((people) => ["lightInfantry", "heavyInfantry", "camelLancer"].map((type) => cropOf(/** @type {never} */ (domain({ people })), type)?.troops));
  assert.deepEqual(crops, [[40, 20, 10], [40, 20, 0], [40, 0, 0]]);
});

t("a fastness calls trained militia, an elven barony conscripts, and a dwarven clanhold what dwarves fight as", () => {
  const as = (/** @type {{people?: string, kind?: string}} */ land, /** @type {"militia" | "clanhold"} */ kind) => comesAs(/** @type {never} */ (domain(land)), kind);
  assert.deepEqual([as({ kind: "fastness" }, "militia"), as({ people: "elf" }, "militia"), as({ people: "dwarf", kind: "clanhold" }, "clanhold"), as({ kind: "clanhold" }, "clanhold")], ["militia", "conscript", "heavyInfantry", "lightInfantry"]);
});

t("a fastness's militia is counted by what the ordinary garrison pays for, a barony's by its families", () => {
  tables.registerTable({ id: "domain", tables: { expenses: { garrison: { min: 4 } }, levies: { militia: { count: 3, families: 10 } } } }, { priority: tables.PRIORITY.WORLD });
  assert.deepEqual([{ kind: "fastness" }, { people: "elf" }].map((land) => poolsOf(/** @type {never} */ (domain(land))).militia.most), [44, 30]);
});

await testAsync("an elven domain's call is a call of elves", async () => {
  const elven = domain({ people: "elf" });
  await callUp(/** @type {never} */ (elven), { kind: "militia", troops: 5 }).catch(() => undefined);
  const [first] = /** @type {{people: string, type: string}[]} */ (elven.writes[0]?.["system.levies"] ?? []);
  assert.deepEqual([first?.people, first?.type], ["elf", "conscript"]);
});

await testAsync("the month's troops on an elven market are elves at an elf's wage", async () => {
  tables.registerTable({ id: "availability", tables: { arrivalProse: { firstShare: 0.5, secondShare: 0.5, secondMin: 1 }, searchFees: { byMarketClass: { 4: "7" } }, mercenaryAvailability: { rows: [{ type: "lightInfantry", byMarketClass: ["", "", "", "10"] }] } } }, { priority: tables.PRIORITY.WORLD });
  const place = { name: "Town", uuid: "Actor.t", system: { hasMarket: true, marketClass: 4, market: { people: "elf" } } };
  const made = /** @type {{candidates?: {people: string, wageGp: number}[]}} */ (await rollMonth(/** @type {never} */ (place), 0));
  const found = made.candidates ?? [];
  assert.ok(found.length > 0, JSON.stringify(made));
  assert.deepEqual([found[0]?.people, found[0]?.wageGp], ["elf", 23]);
});

console.log(`peoples' troops: ${passed} assertions passed`);
