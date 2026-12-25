// @ts-check
/* global ChatMessage, Roll, foundry */
/**
 * A settlement's buildings, met one at a time (JJ 223-232) and kept on the place:
 * what each is, who is in it, how it is made and what it holds. Every result
 * lands in a field of the place's Buildings tab. The order the page's throws
 * come in is `building-logic.mjs`.
 */
import { gpText } from "../lib/figure-text.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { bandDie, bracketRow, optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { CHANCE_PATH, KEEPER_PATH, LIST_OF, PATH_OF, VETERANS, dwellingColumn, madeBonus, madeOf, occupantLine, sizeBands, splitOf, trades } from "./building-logic.mjs";
import { formationSets } from "./rules.mjs";

/** @typedef {import("./building-logic.mjs").Building} Building */
/** @typedef {import("./building-logic.mjs").BuildingTables} BuildingTables */
/** @typedef {import("./building-logic.mjs").Size} Size */
/** @typedef {import("./building-logic.mjs").Type} Type */
/** @typedef {import("./building-logic.mjs").District} District */
/** @typedef {import("./building-logic.mjs").Use} Use */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */
/** @typedef {{size: Size | "", type: Type | "", district: District}} Quarter What the next building is, blank where the dice say. */
/** @typedef {Actor.Stored & {system: {buildings: Building[], quarter: Quarter}}} Place */

export const BUILDING_PREFIX = "ACKS-FORMATION.building";
const loc = makeLoc(BUILDING_PREFIX);

/** The tables a settlement's buildings are thrown on, loaded as a press begins. */
export const buildingSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["buildings"]);

const PERCENT = "1d100";
/** The run of occupants a dwelling's line names first, who own or rent it. */
const FIRST_RUN = /#(?<from>\d+)\s*-\s*#(?<to>\d+)/u;

/**
 * The imported tables, empty where none are read.
 * @returns {BuildingTables}
 */
export function buildingTables() {
  const rows = (/** @type {string} */ id) => /** @type {{rows?: unknown[]} | null} */ (optTable("buildings", id))?.rows ?? [];
  const ids = ["types", "occupants", "people", "callings", "npcClasses", "levels", "depots", "shows", "pens", "walls", "roofs"];
  return /** @type {BuildingTables} */ (/** @type {unknown} */ ({ ...Object.fromEntries(ids.map((id) => [id, rows(id)])), figures: optTable("buildings", "figures") ?? {} }));
}

/** Whether the pages a building is thrown on are read. */
export const canMeet = (tables = buildingTables()) => tables.types.length > 0 && sizeBands(tables.figures).length > 0;

/* ------------------------- the record ------------------------- */

/** @param {Place} place */
const plainBuildings = (place) => /** @type {{buildings: Building[]}} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (place.system)).toObject())).buildings;

/**
 * Write the place's buildings, each write in its turn, so it changes what the one before it left.
 * @param {Place} place
 * @param {(buildings: Building[]) => Building[]} change
 */
export const writeBuildings = (place, change) => inTurn(place, async () => {
  await place.update(/** @type {never} */ ({ "system.buildings": change(plainBuildings(place)) }));
});

/**
 * Write fields of one building; one no longer listed writes nothing.
 * @param {Place} place
 * @param {string} id
 * @param {Partial<Building> | ((building: Building) => Partial<Building>)} change
 */
export const writeBuilding = (place, id, change) => writeBuildings(place, (all) => all.map((one) => (one.id === id ? { ...one, ...(typeof change === "function" ? change(one) : change) } : one)));

/**
 * A building nobody has thrown for.
 * @param {District} district
 * @returns {Building}
 */
export const freshBuilding = (district) => ({ id: foundry.utils.randomID(), name: "", size: "small", type: "cot", district, use: "", units: null, people: "", trade: "", goods: "", walls: "", roof: "", wages: null, coin: null, worth: null, times: null });

/** A building's kind and size in words. */
export const kindText = (/** @type {Building} */ { type, size, use, units }) => [
  loc(`type.${type}`), loc(`size.${size}`), use ? loc(`use.${use}`) : "", units === null ? "" : `× ${units}`,
].filter(Boolean).join(", ");

/* ------------------------- the throws ------------------------- */

/**
 * The dice of one press, as they fall.
 * @param {Rolled[]} dice
 */
function thrower(dice) {
  const total = async (/** @type {string} */ formula) => {
    const roll = await new Roll(formula).evaluate();
    dice.push(roll);
    return roll.total;
  };
  return {
    total,
    /**
     * The row a die falls on, thrown on as many faces as the rows reach.
     * @template {{min: number, max: number}} T
     * @param {T[]} rows
     * @param {string} [die]
     * @returns {Promise<{row: T | null, face: number | null}>}
     */
    async row(rows, die = bandDie(rows) ?? "") {
      if (rows.length === 0 || !die) return { row: null, face: null };
      const face = await total(die);
      return { row: /** @type {T | null} */ (bracketRow(rows, face)), face };
    },
  };
}
/** @typedef {ReturnType<typeof thrower>} Thrower */

/**
 * A printed line with its dice thrown and each chance in it settled.
 * @param {Thrower} thrown
 * @param {string} line
 * @returns {Promise<{text: string, totals: number[], hits: boolean[]}>}
 */
async function settleLine(thrown, line) {
  const totals = [];
  const hits = [];
  let text = "";
  for (const part of line.split(/(?<figure>\d+d\d+(?:[+\u{2212}-]\d+)?|\d+%)/u)) {
    if (part.endsWith("%") && /^\d/u.test(part)) {
      const hit = (await thrown.total(PERCENT)) <= Number.parseInt(part, 10);
      hits.push(hit);
      text += `${part} (${loc(hit ? "yes" : "no")})`;
    } else if (/^\d+d\d/u.test(part)) {
      const total = await thrown.total(part.replace("\u{2212}", "-"));
      totals.push(total);
      text += String(total);
    } else text += part;
  }
  return { text: text.replaceAll(" ,", ",").trim(), totals, hits };
}

/**
 * A class of a kind and the level its holder has reached.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {string} path
 */
async function classed(thrown, { npcClasses, levels }, path) {
  const { row } = await thrown.row(npcClasses.filter((one) => one.path === path));
  const { row: reached } = await thrown.row(levels);
  return row && reached ? loc("classed", { name: row.name, level: String(reached.level) }) : "";
}

/**
 * A note's chance, thrown, none for a note that states no chance; and the level of one it makes a classed character.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {string | undefined} note
 * @param {boolean} [levels]
 */
async function noted(thrown, tables, note, levels = true) {
  if (!note?.includes("%")) return "";
  const { text, hits } = await settleLine(thrown, note);
  if (!levels || !hits.includes(true)) return text;
  const { row } = await thrown.row(tables.levels);
  return row ? `${text}, ${loc("level", { level: String(row.level) })}` : text;
}

/**
 * Whoever the page's random occupants give for a column: their living, their trade, and any class.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {string} where
 * @param {string} [said] their living, where a hand picked it
 * @returns {Promise<string>}
 */
async function anyone(thrown, tables, where, said = "") {
  const here = tables.people.filter((one) => one.where === where);
  const row = said ? here.find(({ name }) => name === said) : (await thrown.row(here)).row;
  if (!row) return "";
  const path = PATH_OF[row.calling];
  if (path) return `${row.name}: ${await classed(thrown, tables, path)}`;
  const list = LIST_OF[row.calling];
  const { row: trade } = list ? await thrown.row(tables.callings.filter((one) => one.list === list)) : { row: null };
  const wares = list === "merchant" || list === "artisan";
  const notes = [await noted(thrown, tables, row.note, !VETERANS.has(row.calling)), wares ? "" : await noted(thrown, tables, trade?.note)];
  return [trade ? `${row.name}: ${trade.name}` : row.name, ...notes].filter(Boolean).join("; ");
}

/**
 * What a hand left to the dice of a building's kind: its size, whether it is several smaller ones, and its type.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {Quarter} said
 * @param {string[]} how
 * @returns {Promise<{size: Size, type: Type, units: number | null}>}
 */
async function throwKind(thrown, { types, figures }, said, how) {
  let size = /** @type {Size} */ (said.size || "small");
  if (!said.size) {
    const { row, face } = await thrown.row(sizeBands(figures));
    size = row?.size ?? size;
    how.push(loc("card.size", { roll: String(face), size: loc(`size.${size}`) }));
  }
  if (said.type) return { size, type: said.type, units: null };
  const split = splitOf(figures, size);
  let units = null;
  if (split) {
    const face = await thrown.total(PERCENT);
    how.push(loc("card.split", { roll: String(face), chance: String(split.chance) }));
    if (face <= split.chance) {
      units = await thrown.total(split.dice);
      ({ size } = split);
    }
  }
  const { row, face } = await thrown.row(types.filter((one) => one.size === size));
  if (face !== null) how.push(loc("card.type", { roll: String(face) }));
  return { size, type: row?.type ?? "cot", units };
}

/**
 * What a depot holds and who is at work there.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {Size} size
 */
async function stores(thrown, { depots }, size) {
  const depot = depots.find((one) => one.id === size);
  if (!depot) return { goods: "", people: "" };
  const kinds = (await settleLine(thrown, depot.kinds)).text;
  const worth = depot.dice ? (await thrown.total(depot.dice.replace("!", "x"))) * (depot.gp ?? 0) : 0;
  const here = depot.chance ? (await thrown.total(PERCENT)) <= depot.chance : false;
  return { goods: loc("stored", { kinds, gp: gpText(worth) }), people: here ? loc("atWork", { count: (await settleLine(thrown, depot.workers)).text }) : loc("nobody") };
}

/**
 * Tonight's entertainment and whom it draws, or the one a hand picked.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {string} [said] its name
 */
async function show(thrown, { shows }, said = "") {
  const row = said ? shows.find(({ name }) => name === said) : (await thrown.row(shows)).row;
  if (!row) return "";
  const { text } = await settleLine(thrown, row.name);
  const { totals } = await settleLine(thrown, row.patrons ?? "");
  return [loc("tonight", { show: text }), totals.length > 0 ? loc("drawn", { count: String(totals[0]) }) : ""].filter(Boolean).join(" ");
}

/**
 * Those of a building beyond its printed line: owners, a caretaker, one of a class, an entertainer.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {Pick<Building, "type" | "size" | "use">} building
 * @param {{text: string, totals: number[], hits: boolean[]}} line
 * @returns {Promise<string[]>}
 */
async function others(thrown, tables, { type, size, use }, { text, totals, hits }) {
  const kind = type === "townhouse" && size === "huge" ? "villa.huge" : `${type}.${size}`;
  const found = [];
  const column = dwellingColumn(type, size);
  const run = FIRST_RUN.exec(text)?.groups;
  const owners = column && run ? Math.min(Number(run["to"]) - Number(run["from"]) + 1, totals[0] ?? 0) : 0;
  for (let i = 1; i <= owners; i += 1) found.push(loc("owner", { n: String(i), who: await anyone(thrown, tables, column) }));
  const chance = use === "workshop" ? undefined : CHANCE_PATH[kind];
  if (chance && hits[0]) found.push(loc("ofClass", { who: await classed(thrown, tables, chance) }));
  const keeper = KEEPER_PATH[kind];
  if (keeper) found.push(loc("keeper", { who: await classed(thrown, tables, keeper) }));
  if (type === "shrine") {
    const servants = size === "huge" ? (totals[0] ?? 0) : 1;
    for (let i = 1; i <= servants; i += 1) {
      const { row } = await thrown.row(tables.callings.filter((one) => one.list === "ecclesiastic"));
      if (row) found.push(row.name);
    }
  }
  if (type === "tavern") found.push(await show(thrown, tables));
  return found.filter(Boolean);
}

/**
 * Who is in a building, what it trades in and what it stores.
 * @param {Thrower} thrown
 * @param {BuildingTables} tables
 * @param {Pick<Building, "type" | "size" | "use">} building
 * @returns {Promise<{people: string, trade: string, goods: string}>}
 */
async function inhabit(thrown, tables, building) {
  const { type, size, use } = building;
  if (type === "depot") return { trade: "", ...await stores(thrown, tables, size) };
  if (type === "pen" && (size === "small" || size === "medium")) {
    const { row } = await thrown.row(tables.pens, tables.figures.penDie);
    return { trade: "", goods: "", people: row ? (await settleLine(thrown, row.holds)).text : "" };
  }
  // A shophouse is a shop and, after its line's first plus, those who live there.
  const above = type === "shophouse";
  const shop = above ? await settleLine(thrown, occupantLine(tables.occupants, "shop", size, use)) : { text: "", hits: [] };
  const printed = occupantLine(tables.occupants, type, size, use);
  const line = await settleLine(thrown, above ? printed.slice(printed.indexOf("+") + 1) : printed);
  const { row } = trades(type) ? await thrown.row(tables.callings.filter((one) => one.list === (use === "store" ? "merchant" : "artisan"))) : { row: null };
  const more = await others(thrown, tables, building, { text: line.text, totals: line.totals, hits: [...shop.hits, ...line.hits] });
  return { people: [shop.text, line.text, ...more].filter(Boolean).join("\n"), trade: row?.name ?? "", goods: row?.note ?? "" };
}

/**
 * Throw for a building, or take what a hand said of it.
 * @param {Building} blank
 * @param {Quarter} said
 * @param {Rolled[]} dice
 * @returns {Promise<{building: Building, how: string[]}>}
 */
async function makeBuilding(blank, said, dice) {
  const tables = buildingTables();
  const { figures } = tables;
  const thrown = thrower(dice);
  /** @type {string[]} */
  const how = [];
  const kind = await throwKind(thrown, tables, said, how);
  const { type, size } = kind;
  /** @type {Use | ""} */
  let use = type === "manufactory" ? "workshop" : "";
  if ((type === "shop" || type === "shophouse") && figures.shopDie) {
    const face = await thrown.total(figures.shopDie);
    use = face <= (figures.storeTo ?? 0) ? "store" : "workshop";
    how.push(loc("card.use", { roll: String(face), use: loc(`use.${use}`) }));
  }
  const inside = await inhabit(thrown, tables, { type, size, use });
  const bonus = madeBonus(figures, type, size);
  const walls = tables.walls.length > 0 ? (await thrown.total(PERCENT)) + bonus : null;
  const roof = tables.roofs.length > 0 ? (await thrown.total(PERCENT)) + bonus : null;
  if (walls !== null && roof !== null) how.push(loc(bonus === 0 ? "card.made" : "card.madeBonus", { walls: String(walls), roof: String(roof), bonus: String(bonus) }));
  const times = trades(type) && figures.goodsDie ? await thrown.total(figures.goodsDie) : null;
  return {
    how,
    building: {
      ...blank, ...kind, ...inside, use, times, district: said.district, coin: null, worth: null,
      walls: walls === null ? "" : madeOf(tables.walls, said.district, walls, type === "bathhouse"),
      roof: roof === null ? "" : madeOf(tables.roofs, said.district, roof),
    },
  };
}

/* ------------------------- the presses ------------------------- */

/**
 * Tell the Judges what was met.
 * @param {Place} place
 * @param {Building} building
 * @param {string[]} how
 * @param {Rolled[]} rolls
 */
async function postBuilding(place, building, how, rolls) {
  const parts = /** @type {const} */ (["people", "trade", "goods", "walls", "roof"]).filter((key) => building[key] !== "");
  const plain = { total: "", emphasis: /** @type {const} */ ("neutral") };
  const content = renderRollCard({
    title: loc("card.title"),
    subtitle: place.name,
    sections: [{ rows: [
      { ...plain, name: building.name || loc("field.type"), detail: how.join(" "), outcome: `${kindText(building)}, ${loc(`district.${building.district}`)}` },
      ...parts.map((key) => ({ ...plain, name: loc(`field.${key}`), outcome: building[key].replaceAll("\n", "; ") })),
    ] }],
    lines: [loc("card.cite")],
  });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

/**
 * Meet a building nobody has listed.
 * @param {Place} place
 * @param {Quarter} [said] what a hand set over the place's own
 * @returns {Promise<boolean>} false where the page it is thrown on is not read
 */
export async function meetBuilding(place, said = place.system.quarter) {
  if (!canMeet()) return false;
  /** @type {Rolled[]} */
  const dice = [];
  const { building, how } = await makeBuilding(freshBuilding(said.district), said, dice);
  await writeBuildings(place, (all) => [building, ...all]);
  await postBuilding(place, building, how, dice);
  return true;
}

/**
 * Throw one building anew, its name and its wages kept.
 * @param {Place} place
 * @param {Building} held
 * @param {Quarter} [said]
 * @returns {Promise<boolean>} false where the page is not read
 */
export async function remakeBuilding(place, held, said = { size: "", type: "", district: held.district }) {
  if (!canMeet()) return false;
  /** @type {Rolled[]} */
  const dice = [];
  const { building, how } = await makeBuilding(held, said, dice);
  await writeBuilding(place, held.id, building);
  await postBuilding(place, building, how, dice);
  return true;
}

/**
 * Add a line to who is in a building, and tell the Judges.
 * @param {Place} place
 * @param {Building} held
 * @param {string} line
 * @param {Rolled[]} rolls
 * @returns {Promise<boolean>} false for no line
 */
async function addLine(place, held, line, rolls) {
  if (!line) return false;
  await writeBuilding(place, held.id, ({ people }) => ({ people: [people, line].filter(Boolean).join("\n") }));
  const content = renderRollCard({ title: loc("card.title"), subtitle: place.name, sections: [], lines: [`${held.name || kindText(held)}: ${line}`, loc("card.cite")] });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
  return true;
}

/** The column whoever is met in a public place is thrown on. */
const STREET = "street";

/** Who may be met anywhere, and what a tavern may offer, by name. */
export const offers = () => {
  const { people, shows } = buildingTables();
  return { person: people.filter(({ where }) => where === STREET).map(({ name }) => name), show: shows.map(({ name }) => name) };
};

/**
 * One more person met in a building.
 * @param {Place} place
 * @param {Building} held
 * @param {string} said who, blank for the dice
 */
export async function meetPerson(place, held, said) {
  /** @type {Rolled[]} */
  const dice = [];
  return addLine(place, held, await anyone(thrower(dice), buildingTables(), STREET, said), dice);
}

/**
 * What a tavern offers this evening.
 * @param {Place} place
 * @param {Building} held
 * @param {string} said the show, blank for the dice
 */
export async function meetShow(place, held, said) {
  /** @type {Rolled[]} */
  const dice = [];
  return addLine(place, held, await show(thrower(dice), buildingTables(), said), dice);
}
