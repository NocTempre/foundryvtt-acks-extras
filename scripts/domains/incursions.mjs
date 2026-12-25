// @ts-check
/* global game, ChatMessage, Roll, foundry */
/**
 * The monsters that enter a live domain (JJ 101-105): how likely they are today,
 * the throws that bring them, how they take the domain, what each side learns of
 * the other (RR 453) and what pillaging takes (RR 458-459). Every figure thrown
 * or read lands in a field of the domain's Encounters tab. The arithmetic is
 * `incursion-logic.mjs` and `recon-logic.mjs`.
 */
import { LANG_PREFIX } from "./constants.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { hexCountOf, strongholdValueOf } from "./domain-logic.mjs";
import { territoryOf } from "./domain-map.mjs";
import { attitudeOf, followsFrom, openHexes, openTerritory, ratingOf, reactionParts, reducedBy, rowAt, spoilsOf, troopsOf } from "./incursion-logic.mjs";
import { classOf, domainMonth, familiesAfter, familiesSecured, isSecured, workedLedger } from "./month.mjs";
import { moraleAfter } from "./month-logic.mjs";
import { MODIFIER_IDS, appliedModifiers, outcomeOf } from "./recon-logic.mjs";
import { creatureNamed, creatureOf } from "../formation/creature-member.mjs";
import { ENCOUNTER_TERRAINS, monsterDraw, rarityThrow } from "../formation/encounters.mjs";
import { actorAlignment, sizeKeyOf } from "../lib/actor-read.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { lairChanceOf, lineReading } from "../lib/group-encounter-logic.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import { optTable } from "../lib/tables.mjs";
import { editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { rollThrow } from "../lib/throws.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { alignmentKey, foldCreatureNames, nameKeys, qualifierKeys } from "../lib/vocab.mjs";
import { dateLabel, secondsPerDay } from "../lib/world-time.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./incursion-logic.mjs").Rating} Rating */
/** @typedef {import("./incursion-logic.mjs").Figures} Figures */
/** @typedef {import("./incursion-logic.mjs").Part} Part */
/** @typedef {import("./recon-logic.mjs").Modifier} Modifier */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{method: string, borders: string, classification: string, hexes: number | null, terrain: string, dungeon: boolean, dungeonXp: number | null, garrisonTroops: number | null, garrisonBr: number | null, chance: number | null, every: string, since: number | null, nextAt: number | null}} Incursions */
/** @typedef {{id: string, at: number | null, name: string, uuid: string, count: number | null, size: string, br: number | null, stay: string, alignment: string, instinct: boolean, flies: boolean, attitude: string, deployed: boolean, uneasy: boolean, rulerSaw: string, monstersSaw: string, note: string, edits: Record<string, number>}} Encounter */
/** @typedef {{days?: number | null, chance?: number | null, every?: string, come?: number | null, rarity?: string, creature?: string, count?: number | null}} Said  What a hand said of one throw for encounters; the rest is thrown. */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>[]} Dice */
/** @typedef {Record<string, number>} Side  What each reconnaissance modifier is worth to one side. */
/** @typedef {{ruler: Side, monsters: Side}} Sides */

const INCURSION_PREFIX = `${LANG_PREFIX}.incursion`;
const loc = makeLoc(INCURSION_PREFIX);

/** The tables a throw reads, loaded as a press begins. */
export const incursionSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["incursions"]);

/** The die a creature's rarity is thrown on. */
const D20 = 20;
/** A chance is thrown to a tenth of a percent, as fine as the page prints one. */
const TENTHS = 10;
/** The most days one press throws for, and the most encounters it brings: a clock moved by a year asks for no more. */
const MOST_DAYS = 366;
const MOST_ARRIVALS = 24;

/**
 * @param {string} doc
 * @param {string} id
 * @returns {unknown[]}
 */
const rows = (doc, id) => /** @type {{rows?: unknown[]} | null} */ (optTable(doc, id))?.rows ?? [];

/** The imported tables as the tab reads them. */
export const tablesNow = () => ({
  daily: /** @type {import("./incursion-logic.mjs").SizeRow[]} */ (rows("incursions", "daily")),
  periods: /** @type {import("./incursion-logic.mjs").SizeRow[]} */ (rows("incursions", "periods")),
  borders: /** @type {import("./incursion-logic.mjs").SizeRow[]} */ (rows("incursions", "borders")),
  reaction: /** @type {import("./incursion-logic.mjs").Band[]} */ (rows("incursions", "reaction")),
  adjustments: /** @type {import("./incursion-logic.mjs").Adjustment[]} */ (rows("incursions", "adjustments")),
  ratings: /** @type {Rating[]} */ (rows("incursions", "ratings")),
  figures: /** @type {Figures} */ (optTable("incursions", "figures") ?? {}),
  modifiers: /** @type {Modifier[]} */ (rows("campaigns", "reconModifiers")),
  outcomes: /** @type {import("./recon-logic.mjs").Band[]} */ (rows("campaigns", "reconRoll")),
  pillage: /** @type {import("./incursion-logic.mjs").PillageRow[]} */ (rows("campaigns", "pillage")),
  plunder: /** @type {import("./incursion-logic.mjs").Plunder} */ (optTable("campaigns", "plunder") ?? {}),
});

/** @param {number} n */
const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
/** @param {Part[]} parts */
const totalOf = (parts) => parts.reduce((n, part) => n + part.value, 0);
/** @param {Part[]} parts */
export const partsText = (parts) => parts.map(({ key, value, name }) => `${name === "" ? loc(`part.${key}`) : name ?? loc(`part.${key}`)} ${signed(value)}`).join(", ");

/** A die to show, or a dash where the page was not read. */
export const shown = (/** @type {string | undefined} */ formula) => (formula === undefined || formula === "" ? "—" : formula);

/** The terrain's own words, "" for none picked. */
const terrainLabel = (/** @type {string} */ terrain) => {
  const { label } = /** @type {Record<string, {label: string}>} */ (ENCOUNTER_TERRAINS)[terrain] ?? {};
  return label ? game.i18n.localize(label) : "";
};

/* ------------------------- how likely ------------------------- */

/**
 * What the domain counts as for encounters and how likely one is: the record's own words over the worked-out ones.
 * @param {DomainActor} domain
 */
export function oddsOf(domain) {
  const { daily, periods, borders, figures } = tablesNow();
  const { incursions: said } = domain.system;
  const secured = isSecured(domain);
  const workedHexes = openHexes(borders, hexCountOf(territoryOf(domain)).total, said.borders);
  const workedTerritory = openTerritory(classOf(domain), secured, figures);
  const hexes = said.hexes ?? workedHexes;
  const territory = said.classification || workedTerritory;
  const chance = rowAt(daily, hexes)?.[territory] ?? null;
  const every = rowAt(periods, hexes)?.[territory] ?? "";
  return {
    secured, workedHexes, workedTerritory, hexes, territory,
    workedChance: typeof chance === "number" ? chance : null,
    workedEvery: String(every),
    chance: said.chance ?? (typeof chance === "number" ? chance : null),
    every: said.every || String(every),
  };
}

/**
 * How many days stand between the last throw and now, one where none was made.
 * @param {DomainActor} domain
 */
export function daysOwed({ system: { incursions } }) {
  if (incursions.since === null) return 1;
  return Math.min(MOST_DAYS, Math.max(1, Math.floor((game.time.worldTime - incursions.since) / secondsPerDay())));
}

/**
 * The encounters that come by the days: a throw for each since the last.
 * @param {number} days
 * @param {number} chance
 * @param {Dice} dice
 * @returns {Promise<{count: number, how: string}>}
 */
async function throwDaily(days, chance, dice) {
  const roll = await new Roll(`${Math.max(1, days)}d${100 * TENTHS}`).evaluate();
  dice.push(roll);
  const met = (roll.dice[0]?.results ?? []).filter(({ result }) => result <= chance * TENTHS);
  const lowest = Math.min(...(roll.dice[0]?.results ?? []).map(({ result }) => result));
  return { count: Math.min(met.length, MOST_ARRIVALS), how: loc("card.daily", { days: String(days), chance: String(chance), lowest: String(lowest / TENTHS) }) };
}

/**
 * The encounters that have come by the period, and when the next will.
 * @param {number | null} due
 * @param {string} formula
 * @param {Dice} dice
 * @returns {Promise<{count: number, how: string, nextAt: number}>}
 */
async function throwPeriodic(due, formula, dice) {
  const now = game.time.worldTime;
  const after = async (/** @type {number} */ from) => {
    const roll = await new Roll(formula).evaluate();
    dice.push(roll);
    return from + Math.max(1, roll.total) * secondsPerDay();
  };
  let nextAt = due ?? (await after(now));
  let count = 0;
  while (nextAt <= now && count < MOST_ARRIVALS) {
    count += 1;
    nextAt = await after(nextAt);
  }
  return { count, nextAt, how: loc("card.periodic", { every: formula, next: dateLabel(nextAt) }) };
}

/* ------------------------- who comes ------------------------- */

/**
 * The rating printed for a creature: by its whole name, else by the one row
 * whose name after the comma it is, since the page sorts some kinds by family.
 * @param {string} name
 * @returns {Rating | null}
 */
function ratingFor(name) {
  if (!name) return null;
  const { ratings } = tablesNow();
  const wanted = nameKeys(name);
  const { list, keys } = foldCreatureNames(ratings.map((row) => row.name));
  const at = list.findIndex((_, i) => [...keys(i)].some((key) => wanted.has(key)));
  if (at !== -1) return ratings[at] ?? null;
  const members = ratings.filter((row) => row.name.includes(",") && [...qualifierKeys(row.name)].some((key) => wanted.has(key)));
  return members.length === 1 ? members[0] ?? null : null;
}

/** The degrees of mind that act on instinct (JJ 104), as a stat block names them. */
const INSTINCT = new Set(["mindless", "bestial"]);

/**
 * What a creature's own sheet and its rating say of a group of it.
 * @param {string} name
 * @param {Actor.Stored | null} actor
 * @returns {{name: string, uuid: string, size: string, alignment: string, instinct: boolean, flies: boolean, rating: Rating | null}}
 */
function readCreature(name, actor) {
  const rating = ratingFor(actor?.name ?? name) ?? ratingFor(name);
  const extras = /** @type {{secondary?: {intelligence?: string}} | undefined} */ (/** @type {{getFlag: (scope: string, key: string) => unknown} | null} */ (/** @type {unknown} */ (actor))?.getFlag("acks-extras", "extras"));
  return {
    name: actor?.name ?? name,
    uuid: actor?.uuid ?? "",
    size: /** @type {string | null} */ (sizeKeyOf(actor)) ?? "",
    alignment: alignmentKey(actorAlignment(actor)) ?? "",
    instinct: INSTINCT.has((extras?.secondary?.intelligence ?? "").toLowerCase()),
    flies: /\baerial\b/iu.test(rating?.notes ?? ""),
    rating,
  };
}

/**
 * How many come, by the creature's own wilderness line, else as the page organises it.
 * @param {Actor.Stored | null} actor
 * @param {Rating | null} rating
 * @param {boolean} lair
 * @param {Dice} dice
 * @returns {Promise<number | null>}
 */
async function throwCount(actor, rating, lair, dice) {
  const formula = actor ? lineReading(actor, "wilderness", lair ? "lair" : "wandering").formula || lineReading(actor, "wilderness", "wandering").formula : "";
  if (formula && Roll.validate(formula)) {
    const roll = await new Roll(formula).evaluate();
    dice.push(roll);
    return roll.total;
  }
  const groups = lair ? rating?.lairGroups : rating?.groups;
  const size = lair ? rating?.lairSize : rating?.size;
  return groups && size ? groups * size : null;
}

/**
 * Whether the group passes through, means to settle, or came as a whole lair (JJ 103).
 * @param {number | null} chance the creature's lair chance
 * @param {boolean} dungeon
 * @param {Figures} figures
 * @param {Dice} dice
 * @returns {Promise<{stay: string, how: string}>}
 */
async function throwStay(chance, dungeon, { lingerTimes }, dice) {
  if (chance === null) return { stay: "migrating", how: loc("card.noLair") };
  const throwOne = async () => {
    const roll = await new Roll("1d100").evaluate();
    dice.push(roll);
    return roll.total;
  };
  const lingers = chance * (dungeon ? lingerTimes ?? 1 : 1);
  const first = await throwOne();
  if (first > lingers) return { stay: "migrating", how: loc("card.stay", { roll: String(first), chance: String(lingers) }) };
  const second = await throwOne();
  return { stay: second <= chance ? "lair" : "lingering", how: loc("card.stayTwice", { roll: String(first), chance: String(lingers), second: String(second), lair: String(chance) }) };
}

/**
 * One group of monsters: the rarity and the creature thrown for, or as the hand said, then how it comes.
 * @param {DomainActor} domain
 * @param {Said} said
 * @param {Dice} dice
 * @returns {Promise<{row: Encounter, how: string[]}>}
 */
async function throwGroup(domain, said, dice) {
  const { terrain, dungeon } = domain.system.incursions;
  const { territory } = oddsOf(domain);
  const how = [];
  let name = said.creature ?? "";
  let table = null;
  if (!name && terrain) {
    const drawn = await drawCreature(territory, terrain, said.rarity ?? "", dice);
    ({ name, table } = drawn);
    how.push(drawn.how);
  }
  const actor = name ? await creatureNamed(name, table) : null;
  const { rating, ...read } = readCreature(name, actor);
  const { stay, how: stays } = await throwStay((actor ? lairChanceOf(actor) : null) ?? rating?.lair ?? null, dungeon, tablesNow().figures, dice);
  const count = said.count ?? (await throwCount(actor, rating, stay === "lair", dice));
  if (name) how.push(stays);
  else how.push(loc(terrain ? "card.noCreature" : "card.noTerrain"));
  return {
    how,
    row: { ...read, id: foundry.utils.randomID(), at: game.time.worldTime, count, br: ratingOf(rating, count, stay === "lair"), stay, attitude: "", deployed: false, uneasy: false, rulerSaw: "", monstersSaw: "", note: "", edits: {} },
  };
}

/**
 * The page's own two throws for a creature: its rarity by territory, then the terrain's list.
 * @param {string} territory
 * @param {string} terrain
 * @param {string} rarity a hand's, "" to throw for it
 * @param {Dice} dice
 * @returns {Promise<{name: string, table: string | null, how: string}>}
 */
async function drawCreature(territory, terrain, rarity, dice) {
  const die = async (/** @type {number} */ sides) => {
    const roll = await new Roll(`1d${sides}`).evaluate();
    dice.push(roll);
    // The draws take a number from 0 to 1; the middle of the face's own share reads as that face.
    return () => (roll.total * 2 - 1) / (sides * 2);
  };
  const kept = rarity ? { rarity, roll: null } : /** @type {{rarity?: string, roll?: number}} */ (rarityThrow({ territory, rng: await die(D20) }));
  const drawn = /** @type {{name?: string, table?: string, roll?: number}} */ (monsterDraw(/** @type {never} */ ({ terrain, rarity: kept.rarity ?? "", rng: await die(100) })));
  const how = kept.rarity ? loc("card.drawn", { rarity: loc(`rarity.${kept.rarity}`), first: String(kept.roll ?? "—"), terrain: terrainLabel(terrain), second: String(drawn.roll ?? "—") }) : "";
  return { name: drawn.name ?? "", table: drawn.table ?? null, how };
}

/**
 * Rows as plain objects, for a write that replaces the list.
 * @param {DomainActor} domain
 * @returns {Encounter[]}
 */
const plainRows = (domain) => /** @type {{encounters: Encounter[]}} */ (/** @type {unknown} */ (domain.system.toObject())).encounters;

/**
 * Write fields of one group; a group no longer listed writes nothing.
 * @param {DomainActor} domain
 * @param {string} id
 * @param {Partial<Encounter> | ((row: Encounter) => Partial<Encounter>)} change what is worked out of the row itself is a function of it
 * @param {object} [also] the domain's own fields to write with it
 */
export async function writeEncounter(domain, id, change, also = {}) {
  await inTurn(domain, async () => {
    const encounters = plainRows(domain).map((held) => (held.id === id ? { ...held, ...(typeof change === "function" ? change(held) : change) } : held));
    await domain.update(/** @type {never} */ ({ ...also, "system.encounters": encounters }));
  });
}

/**
 * A card only the Judges read, spoken by the domain.
 * @param {DomainActor} domain
 * @param {{title: string, note?: string, rows: RollCardRow[], lines?: string[]}} card
 * @param {Dice} dice
 */
async function postCard(domain, { title, note = "", rows: cardRows, lines = [] }, dice) {
  const content = renderRollCard({ title, subtitle: domain.name, note, sections: [{ rows: cardRows }], lines: lines.filter(Boolean) });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: domain }), rolls: dice }));
}

/**
 * Throw for encounters since the last throw, and for each group that comes.
 * @param {DomainActor} domain
 * @param {Said} [said]
 */
export async function throwIncursions(domain, said = {}) {
  const { method, nextAt: due } = domain.system.incursions;
  const odds = oddsOf(domain);
  const { hexes, territory } = odds;
  const chance = said.chance ?? odds.chance;
  const every = said.every ?? odds.every;
  /** @type {Dice} */
  const dice = [];
  const days = said.days ?? daysOwed(domain);
  /** @type {{count: number, how: string, nextAt?: number} | null} */
  let thrown = null;
  if (typeof said.come === "number") thrown = { count: Math.min(said.come, MOST_ARRIVALS), how: loc("card.byHand") };
  else if (method === "periodic") thrown = every && Roll.validate(every) ? await throwPeriodic(due, every, dice) : null;
  else if (chance !== null) thrown = await throwDaily(days, chance, dice);
  if (thrown === null) return postCard(domain, { title: loc("card.throwTitle"), rows: [], lines: [loc("card.noOdds")] }, []);
  /** @type {Awaited<ReturnType<typeof throwGroup>>[]} */
  const groups = [];
  for (let i = 0; i < thrown.count; i++) groups.push(await throwGroup(domain, said, dice));
  const { nextAt } = thrown;
  await inTurn(domain, async () => {
    await domain.update(/** @type {never} */ ({
      "system.incursions.since": game.time.worldTime,
      ...(nextAt === undefined ? {} : { "system.incursions.nextAt": nextAt }),
      "system.encounters": [...plainRows(domain), ...groups.map(({ row }) => row)],
    }));
  });
  return postCard(domain, {
    title: loc("card.throwTitle"),
    note: loc("card.counted", { hexes: String(hexes), territory: territory ? loc(`territory.${territory}`) : "—" }),
    rows: groups.map(({ row, how }) => ({ name: row.name || loc("unnamed"), detail: how.join(" "), total: row.count ?? "—", outcome: loc(`stay.${row.stay}`), emphasis: "neutral" })),
    lines: [thrown.how, groups.length === 0 ? loc("card.none") : "", loc("card.throwCite")],
  }, dice);
}

/**
 * Read a creature into a group a hand named: its size, alignment and worth, and how many where none is set.
 * @param {DomainActor} domain
 * @param {Encounter} row
 */
export async function readGroup(domain, row) {
  const actor = (await creatureOf(row.name, row.uuid)) ?? (await creatureNamed(row.name));
  const { rating, ...read } = readCreature(row.name, actor);
  /** @type {Dice} */
  const dice = [];
  const count = row.count ?? (await throwCount(actor, rating, row.stay === "lair", dice));
  await writeEncounter(domain, row.id, { ...read, count, br: ratingOf(rating, count, row.stay === "lair") });
}

/* ------------------------- how they take the domain ------------------------- */

/**
 * The parts of a group's reaction roll.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @returns {Part[]}
 */
export function reactionOf(domain, row) {
  const { system } = domain;
  const { adjustments, figures } = tablesNow();
  const ruler = /** @type {Actor.Stored | null} */ (docOf(system.rulerUuid));
  const { garrisonBr } = system.incursions;
  return reactionParts({
    morale: domainMonth(domain).before,
    alignment: system.alignment || (actorAlignment(ruler) ?? ""),
    theirs: row.alignment,
    outmatched: row.br !== null && garrisonBr !== null && row.br > garrisonBr,
    adjustments,
    figures,
  });
}

/**
 * What a group does now, in words, "" with no attitude.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @returns {string}
 */
export function followsText({ system: { incursions } }, row) {
  const { figures } = tablesNow();
  const { act, then } = followsFrom({ ...row, garrisonBr: incursions.garrisonBr, dungeon: incursions.dungeon }, figures);
  return [act && loc(`act.${act}`), then && loc(`then.${then}`, { weeks: shown(figures.leaveWeeks) })].filter(Boolean).join(" ");
}

/**
 * Roll a group's reaction to the domain.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit | null} [edit]
 */
export async function rollReaction(domain, row, edit = null) {
  const parts = reactionOf(domain, row);
  const { asked, changed } = editedThrow({ modifier: totalOf(parts), target: null }, edit, savedChange(domain, "incursion-reaction"));
  const { roll, total } = await rollThrow({ formula: "2d6", parts: parts.map(({ key, value }) => ({ value, label: loc(`part.${key}`) })), asked });
  const { band, held } = attitudeOf(tablesNow().reaction, total, row.instinct);
  const after = { ...row, attitude: band?.id ?? "" };
  if (band) await writeEncounter(domain, row.id, { attitude: band.id });
  await postCard(domain, {
    title: loc("card.reactionTitle"),
    rows: [{ name: row.name || loc("unnamed"), detail: partsText(parts), total, tooltipText: `2d6 ${roll.dice[0]?.total ?? ""}`, outcome: band?.name ?? loc("card.noTable"), emphasis: "neutral", changed }],
    lines: [held ? loc("card.held") : "", band ? followsText(domain, after) : "", loc("card.reactionCite")],
  }, [roll]);
}

/* ------------------------- what each side learns ------------------------- */

/**
 * What each modifier is worth to the ruler and to the monsters, as the record says it applies.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @returns {Sides}
 */
export function workedRecon({ system: { incursions } }, row) {
  const { modifiers } = tablesNow();
  const terrain = terrainLabel(incursions.terrain);
  return {
    ruler: appliedModifiers(modifiers, { opposing: row.count, holds: ["sameRegion", "knowsGround"], terrain }),
    monsters: appliedModifiers(modifiers, { opposing: incursions.garrisonTroops, holds: ["sameRegion", "knownGround", ...(row.flies ? ["air"] : [])], terrain }),
  };
}

/**
 * The same with each figure a hand saved in its place.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @returns {Sides}
 */
export function reconOf(domain, row) {
  const worked = workedRecon(domain, row);
  const kept = (/** @type {keyof Sides} */ side) => Object.fromEntries([...MODIFIER_IDS, "other"].flatMap((id) => {
    const value = row.edits[`${side}-${id}`] ?? worked[side][id];
    return value === undefined ? [] : [[id, value]];
  }));
  return { ruler: kept("ruler"), monsters: kept("monsters") };
}

/**
 * Roll what the ruler learns of the group, and the group of the garrison.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {Sides} sides
 */
export async function rollRecon(domain, row, sides) {
  const { modifiers, outcomes } = tablesNow();
  const name = (/** @type {string} */ id) => modifiers.find((modifier) => modifier.id === id)?.name ?? loc("part.other");
  /** @type {Dice} */
  const dice = [];
  const throwSide = async (/** @type {Side} */ side, /** @type {string} */ who) => {
    const parts = Object.entries(side).filter(([, value]) => value !== 0).map(([id, value]) => ({ key: id, value, name: name(id) }));
    const { roll, total } = await rollThrow({ formula: "2d6", parts: [totalOf(parts)], asked: null });
    dice.push(roll);
    const outcome = outcomeOf(outcomes, total);
    return { id: outcome?.id ?? "", card: { name: who, detail: partsText(parts), total, tooltipText: `2d6 ${roll.dice[0]?.total ?? ""}`, outcome: outcome?.name ?? loc("card.noTable"), emphasis: /** @type {const} */ ("neutral") } };
  };
  const ruler = await throwSide(sides.ruler, loc("recon.ruler"));
  const monsters = await throwSide(sides.monsters, row.name || loc("unnamed"));
  await writeEncounter(domain, row.id, { rulerSaw: ruler.id, monstersSaw: monsters.id });
  await postCard(domain, { title: loc("card.reconTitle"), rows: [ruler.card, monsters.card], lines: [loc("card.reconCite")] }, dice);
}

/**
 * Lay the unease of monsters left alone on the month's morale roll (JJ 104).
 * @param {DomainActor} domain
 * @param {Encounter} row
 */
export async function layUnease(domain, row) {
  const { unmetPenalty } = tablesNow().figures;
  await writeEncounter(domain, row.id, { uneasy: true }, { "system.month.calamity": (domain.system.month.calamity ?? 0) - (unmetPenalty ?? 0) });
}

/* ------------------------- pillaging ------------------------- */

/** The dice of a raid, each by the figure it gives. */
export const RAID_DICE = Object.freeze(/** @type {const} */ ([["gold", "goldDice"], ["goldUrban", "goldUrbanDice"], ["supplies", "suppliesDice"], ["prisoners", "prisonerDice"], ["lost", "lostDice"]]));

/** @typedef {{troops?: number | null, share?: number | null, morale?: number | null} & Record<string, number | null | undefined>} RaidSaid  A raid's figures as a hand set them; the rest is thrown or worked out. */

/**
 * What a raid by this group asks and has: the families, the troops needed, and the share it can carry off.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {number | null} [counted] troops a hand set
 */
export function raidOf(domain, row, counted = null) {
  const { pillage: needs, figures, plunder } = tablesNow();
  const { families: both } = workedLedger(domain);
  const families = both.peasant ?? 0;
  const urban = both.urban ?? 0;
  const need = rowAt(needs, families + urban, "families");
  const troops = counted ?? troopsOf(row.count ?? 0, row.size, figures);
  const share = need?.troops ? Math.min(1, troops / need.troops) : 1;
  return { families, urban, troops, needed: need?.troops ?? null, days: need?.days ?? "", share, plunder };
}

/**
 * The families that leave once the stronghold no longer secures them (RR 459), and where the figure came from.
 * @param {DomainActor} domain
 * @param {number} families Those still there.
 * @param {number} strongholdGp
 * @param {number | null} [typed]
 * @returns {{fled: number, how: string}}
 */
function flightOf(domain, families, strongholdGp, typed) {
  if (typeof typed === "number") return { fled: Math.min(families, typed), how: loc("card.byHand") };
  const held = familiesSecured(domain, strongholdGp);
  return { fled: held === null ? 0 : Math.max(0, families - held), how: loc("card.fled", { held: gpText(held) }) };
}

/**
 * Pillage the domain (RR 458-459): the spoils, the families and stronghold lost, and the morale roll it calls for at once.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {RaidSaid} [said]
 */
export async function pillage(domain, row, said = {}) {
  const raid = raidOf(domain, row, said.troops ?? null);
  const { plunder, families, urban } = raid;
  const share = typeof said.share === "number" ? said.share / 100 : raid.share;
  /** @type {Dice} */
  const dice = [];
  const throwOne = async (/** @type {string} */ formula) => {
    const roll = await new Roll(formula).evaluate();
    dice.push(roll);
    return roll.total;
  };
  /** @type {Record<string, number>} */
  const faces = {};
  for (const [key, from] of RAID_DICE) {
    const formula = key === "goldUrban" && urban === 0 ? "" : plunder[from];
    faces[key] = said[key] ?? (formula ? await throwOne(formula) : 0);
  }
  const days = raid.days ? await throwOne(raid.days) : null;
  const spoils = spoilsOf({ families, urban, share, dice: faces, plunder });
  const { structures } = /** @type {{structures: {costGp: number | null}[]}} */ (/** @type {unknown} */ (domain.system.toObject()));
  const left = reducedBy(structures, spoils.stronghold);
  const flight = flightOf(domain, families - spoils.lost, strongholdValueOf(left).total, said["fled"]);
  const { update, places } = familiesAfter(domain, { peasants: spoils.lost + flight.fled, urban: spoils.lostUrban });
  const morale = await shakenMorale(domain, said.morale ?? 0 - (plunder.moralePenalty ?? 0), throwOne);
  await domain.update(/** @type {never} */ ({ ...update, "system.structures": left, ...(morale.after === null ? {} : { "system.morale.current": morale.after - morale.drift }) }));
  for (const { place, families: stay } of places) await place.update(/** @type {never} */ ({ "system.market.urbanFamilies": stay }));
  const line = (/** @type {string} */ key, /** @type {number} */ value, /** @type {string} */ how = "") => ({ name: loc(`spoils.${key}`), detail: how, total: gpText(value) });
  const thrown = (/** @type {string} */ key, /** @type {string | undefined} */ formula) => loc("card.face", { formula: shown(formula), face: String(faces[key] ?? 0) });
  await postCard(domain, {
    title: loc("card.pillageTitle"),
    note: loc("card.raid", { who: row.name || loc("unnamed"), troops: gpText(raid.troops), needed: raid.needed === null ? "—" : gpText(raid.needed), share: String(Math.round(share * 100)) }),
    rows: [
      line("gold", spoils.gold, thrown("gold", plunder.goldDice)),
      line("supplies", spoils.supplies, thrown("supplies", plunder.suppliesDice)),
      line("prisoners", spoils.prisoners, [thrown("prisoners", plunder.prisonerDice), loc("card.ransom", { gp: gpText(spoils.ransom) })].join(" ")),
      line("lost", spoils.lost + spoils.lostUrban, thrown("lost", plunder.lostDice)),
      line("stronghold", spoils.stronghold),
      ...(flight.fled > 0 ? [line("fled", flight.fled, flight.how)] : []),
    ],
    lines: [days === null ? "" : loc("card.days", { days: String(days) }), morale.line, loc("card.pillageCite")],
  }, dice);
}

/**
 * The morale roll a raid calls for at once: the month's modifiers and the raid's own.
 * @param {DomainActor} domain
 * @param {number} penalty
 * @param {(formula: string) => Promise<number>} throwOne
 * @returns {Promise<{after: number | null, drift: number, line: string}>}
 */
async function shakenMorale(domain, penalty, throwOne) {
  const { modifiers, before, drift, base, repressed, tables } = domainMonth(domain);
  const natural = tables["moraleRoll"] ? await throwOne("2d6") : null;
  if (natural === null) return { after: null, drift, line: loc("card.noMorale") };
  // The raid's own penalty stands in for the month's mark that it was pillaged.
  const modifier = penalty + modifiers.filter((part) => part.key !== "pillaged").reduce((n, part) => n + part.value, 0);
  const after = moraleAfter({ natural, modifier, current: before, base, repressed, tables });
  return { after, drift, line: loc("card.morale", { natural: String(natural), modifier: signed(modifier), before: signed(before), after: signed(after ?? before) }) };
}
