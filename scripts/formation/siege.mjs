// @ts-check
/* global ChatMessage, Roll, foundry */
/**
 * A siege kept at a place (RR 473-485): what closes it off, each day of engines,
 * mines, repairs and hunger, the blows of spells and beasts, what agents try
 * inside, how long it takes by the table, and the assault it ends in, which is a
 * battle of the Battles tab. Each press writes the siege and posts what it stood
 * on. The reckoning is `siege-logic.mjs`.
 */
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { pieceUnits, writeBattles } from "./battle.mjs";
import { formationSets } from "./rules.mjs";
import { battered, blockadeNeeds, breachesOf, dayOf, endsWeek, estimate, hijinkParts, isDug, lengthOf, shelling, standing, storesAtStart, weeklyCost, woundOf } from "./siege-logic.mjs";

/** @typedef {import("./siege-logic.mjs").Siege} Siege */
/** @typedef {import("./siege-logic.mjs").SiegeFigures} SiegeFigures */
/** @typedef {import("./siege-logic.mjs").Mine} Mine */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {import("./battle.mjs").Rolled} Rolled */
/** @typedef {Actor.Stored & {system: {sieges: Siege[], battles: import("./battle-logic.mjs").Battle[]}}} Place */
/** @typedef {{figures: SiegeFigures, dice: {mine?: string, arson?: string}, bombard: import("./siege-logic.mjs").Bombard[], spells: import("./siege-logic.mjs").SpellRow[], engines: import("./siege-logic.mjs").EngineWorth[], bonus: import("./siege-logic.mjs").Bonus[], advantages: {id: string, from: number}[], duration: import("./siege-logic.mjs").DurationRow[], sites: import("./siege-logic.mjs").SiteRow[]}} SiegeTables */

export const SIEGE_PREFIX = "ACKS-FORMATION.siege";
const loc = makeLoc(SIEGE_PREFIX);

/** The tables a siege is run by, loaded as a press begins. */
export const siegeSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["sieges"]);

const D20 = 20;

const rowsAt = (/** @type {string} */ id) => /** @type {{rows?: Record<string, unknown>[]} | null} */ (optTable("sieges", id))?.rows ?? [];

/** @returns {SiegeTables} */
export function siegeTables() {
  const rows = Object.fromEntries(["bombard", "spells", "engines", "bonus", "advantages", "sites"].map((id) => [id, rowsAt(id)]));
  const duration = rowsAt("duration").map((row) => ({ id: row["id"], max: row["max"] ?? null, days: rowsAt("advantages").map(({ id }) => row[String(id)] ?? null) }));
  return /** @type {SiegeTables} */ (/** @type {unknown} */ ({ ...rows, duration, dice: optTable("sieges", "dice") ?? {}, figures: optTable("sieges", "figures") ?? {} }));
}

/** Whether the pages a siege is run by are read. */
export const canBesiege = () => siegeTables().figures.breach !== undefined;

/* ------------------------- the record ------------------------- */

const plainSieges = (/** @type {Place} */ place) => /** @type {{sieges: Siege[]}} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (place.system)).toObject())).sieges;

/**
 * Write the place's sieges, each write in its turn, so it changes what the one before it left.
 * @param {Place} place
 * @param {(sieges: Siege[]) => Partial<Siege>[]} change
 */
export const writeSieges = (place, change) => inTurn(place, async () => {
  await place.update(/** @type {never} */ ({ "system.sieges": change(plainSieges(place)) }));
});

/**
 * Write one siege as a function of what it holds.
 * @param {Place} place
 * @param {string} id
 * @param {(siege: Siege) => Partial<Siege>} change
 */
export const writeSiege = (place, id, change) => writeSieges(place, (all) => all.map((siege) => (siege.id === id ? { ...siege, ...change(siege) } : siege)));

/* ------------------------- cards ------------------------- */

export const siegeTitle = (/** @type {Siege} */ siege) => siege.name || loc("one");
const mineTitle = (/** @type {Mine} */ mine) => mine.name || loc("mine");
const points = (/** @type {number} */ n) => loc("card.shp", { n: String(Math.round(n)) });

/** Where the walls and the stores stand, at the foot of a card. */
export const stateLine = (/** @type {Siege} */ siege) => loc("card.state", { left: String(standing(siege)), of: String(siege.shp ?? 0), breaches: String(breachesOf(siege, siegeTables().figures)) });

/**
 * @param {Place} place
 * @param {Siege} siege
 * @param {{title: string, note?: string, sections: {title?: string, rows: RollCardRow[]}[], lines?: string[]}} card
 * @param {Rolled[]} [rolls]
 */
async function postCard(place, siege, { title, note = "", sections, lines = [] }, rolls = []) {
  const filled = sections.filter(({ rows }) => rows.length > 0);
  const content = renderRollCard({ title, subtitle: siegeTitle(siege), note, sections: filled, lines: lines.filter(Boolean), ...(filled.length > 0 ? {} : { empty: loc("card.quiet") }) });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

/**
 * @param {string} formula
 * @param {Rolled[]} rolls
 */
async function throwDice(formula, rolls) {
  const roll = await new Roll(formula).evaluate();
  rolls.push(roll);
  return { total: roll.total, trace: roll.dice.flatMap((die) => die.results.map(({ result }) => result)).join(" + ") };
}

/* ------------------------- before it begins ------------------------- */

/**
 * Fill the points and the capacity of a stronghold nobody mapped from its price.
 * @param {Place} place
 * @param {Siege} siege
 */
export async function sizeUp(place, siege) {
  const sized = estimate(siege.value ?? 0, siege.material, siegeTables().figures);
  if (!sized || !siege.value) return false;
  await writeSiege(place, siege.id, () => sized);
  await postCard(place, siege, {
    title: loc("sizeUp"),
    sections: [{ rows: [{ name: loc("field.shp"), detail: `${loc("field.value")} ${gpText(siege.value)}`, total: sized.shp }, { name: loc("field.capacity"), total: sized.capacity }] }],
    lines: [loc("card.citeSize")],
  });
  return true;
}

/**
 * Close the stronghold off: what that takes, and the stores it holds as the ring shuts.
 * @param {Place} place
 * @param {Siege} siege
 */
export async function closeOff(place, siege) {
  const { figures } = siegeTables();
  const needs = blockadeNeeds(siege, figures);
  const stores = storesAtStart(siege, figures);
  const eats = weeklyCost(siege, figures);
  const enough = siege.besiegers >= needs.units && siege.ships >= needs.ships;
  await writeSiege(place, siege.id, () => ({ blockaded: enough, stores }));
  const held = (/** @type {number} */ has, /** @type {number} */ needed) => ({ total: has, target: needed, outcome: loc(has >= needed ? "card.enough" : "card.short"), emphasis: /** @type {"success" | "failure"} */ (has >= needed ? "success" : "failure") });
  await postCard(place, siege, {
    title: loc("closeOff"),
    sections: [
      { title: loc("card.needs"), rows: [{ name: loc("card.units"), ...held(siege.besiegers, needs.units) }, ...(needs.ships > 0 ? [{ name: loc("card.ships"), ...held(siege.ships, needs.ships) }] : []), { name: loc("card.works"), detail: loc("card.worksCost", { gp: gpText(needs.cost) }), total: loc("card.feet", { n: String(siege.feet) }), targetText: loc("card.feet", { n: String(needs.round) }) }] },
      { title: loc("card.larder"), rows: [{ name: loc("field.stores"), detail: loc("card.eats", { gp: gpText(eats) }), total: gpText(stores), ...(eats > 0 ? { outcome: loc("card.weeks", { n: String(Math.floor(stores / eats)) }) } : {}) }] },
    ],
    lines: [loc(enough ? "card.closed" : "card.open"), loc("card.citeClose")],
  });
}

/* ------------------------- the days ------------------------- */

/**
 * What the week's end does to those who dig: a mine or a countermine can fall in.
 * @param {Siege} siege
 * @param {Rolled[]} rolls
 */
async function weekOfDigging(siege, rolls) {
  const { accident } = siegeTables().figures;
  /** @type {RollCardRow[]} */
  const rows = [];
  const mines = [];
  for (const mine of siege.mines) {
    let held = /** @type {Mine | null} */ (mine);
    for (const side of /** @type {const} */ (["rate", "counter"])) {
      if (!held || mine[side] <= 0 || accident === undefined || (side === "rate" && isDug(mine, siegeTables().figures))) continue;
      const { total, trace } = await throwDice("2d6", rolls);
      const falls = total === accident;
      if (falls) held = side === "rate" ? null : { ...held, counter: 0 };
      rows.push({ name: mineTitle(mine), detail: loc(`card.${side}`), trace, total, outcome: loc(falls ? "card.fallsIn" : "card.safe"), emphasis: falls ? "failure" : "muted" });
    }
    if (held) mines.push(held);
  }
  return { siege: { ...siege, mines }, rows };
}

/**
 * Let days of the siege pass.
 * @param {Place} place
 * @param {Siege} siege
 * @param {{days?: number, ammunition?: number | null}} [said]
 */
export async function passDays(place, siege, { days = 1, ammunition = null } = {}) {
  const tables = siegeTables();
  /** @type {Rolled[]} */
  const rolls = [];
  /** @type {RollCardRow[]} */
  const digging = [];
  const begun = { ...siege, ammunition: ammunition ?? siege.ammunition };
  const shells = begun.brief && begun.length ? [] : shelling(begun, tables.bombard);
  const sum = { shp: 0, gp: 0, mended: 0 };
  const states = [begun];
  const latest = () => states.at(-1) ?? begun;
  for (let i = 0; i < days && standing(latest()) > 0; i += 1) {
    const day = dayOf(latest(), tables);
    sum.shp += day.shp;
    sum.gp += day.gp;
    sum.mended += day.mended;
    const week = endsWeek(day.siege) ? await weekOfDigging(day.siege, rolls) : { siege: day.siege, rows: [] };
    states.push(week.siege);
    digging.push(...week.rows);
  }
  const now = latest();
  const starved = now.blockaded && now.stores === 0 && weeklyCost(now, tables.figures) > 0;
  await writeSiege(place, siege.id, () => ({ days: now.days, dealt: now.dealt, mended: now.mended, spent: now.spent, stores: now.stores, mines: now.mines }));
  await postCard(place, siege, {
    title: loc("card.day", { n: String(now.days) }),
    note: now.days - siege.days > 1 ? loc("card.passed", { n: String(now.days - siege.days) }) : "",
    sections: [
      { title: loc("card.eachDay"), rows: shells.map(({ row, name, shp, gp }) => ({ name, detail: loc("card.pieces", { n: String(row.count), gp: gpText(gp) }), total: points(shp) })) },
      { title: loc("card.walls"), rows: [{ name: loc("card.dealt"), total: points(sum.shp) }, ...(sum.mended > 0 ? [{ name: loc("card.mended"), total: points(sum.mended) }] : []), ...(sum.gp > 0 ? [{ name: loc("card.ammo"), total: gpText(sum.gp) }] : [])] },
      { title: loc("card.mines"), rows: [...now.mines.filter((mine) => isDug(mine, tables.figures)).map((mine) => ({ name: mineTitle(mine), total: gpText(mine.done), outcome: loc("card.dug") })), ...digging] },
      { title: loc("card.larder"), rows: now.blockaded ? [{ name: loc("field.stores"), total: gpText(Math.round(now.stores)) }] : [] },
    ],
    lines: [stateLine(now), starved ? loc("card.starved") : "", standing(now) === 0 && (now.shp ?? 0) > 0 ? loc("card.rubble") : "", loc("card.citeDay")],
  }, rolls);
}

/**
 * Set a mine alight under the walls.
 * @param {Place} place
 * @param {Siege} siege
 * @param {{mine: Mine, dice?: string | null, petard?: string | null, more?: number}} said
 */
export async function fireMine(place, siege, { mine, dice = null, petard = null, more = 0 }) {
  const { figures, dice: printed } = siegeTables();
  const own = dice ?? printed.mine ?? "";
  const charge = petard ?? mine.petard;
  if (!throwsAsDamage(own)) return false;
  /** @type {Rolled[]} */
  const rolls = [];
  const fall = await throwDice(own, rolls);
  const blast = charge && throwsAsDamage(charge) ? await throwDice(charge, rolls) : null;
  const shp = Math.max(0, fall.total * (figures.mineTimes ?? 0) + (blast ? blast.total * (figures.petardTimes ?? 0) : 0) + more);
  const after = { ...battered(siege, shp), mines: siege.mines.filter(({ id }) => id !== mine.id) };
  await writeSiege(place, siege.id, (held) => ({ dealt: battered(held, shp).dealt, mines: held.mines.filter(({ id }) => id !== mine.id) }));
  await postCard(place, siege, {
    title: loc("card.fired", { name: mineTitle(mine) }),
    sections: [{ rows: [
      { name: loc("card.collapse"), detail: `${own} × ${figures.mineTimes ?? 0}`, trace: fall.trace, total: points(fall.total * (figures.mineTimes ?? 0)) },
      ...(blast ? [{ name: loc("field.petard"), detail: `${charge} × ${figures.petardTimes ?? 0}`, trace: blast.trace, total: points(blast.total * (figures.petardTimes ?? 0)) }] : []),
      ...(more === 0 ? [] : [{ name: loc("card.byHand"), total: signed(more) }]),
    ] }],
    lines: [stateLine(after), loc("card.citeMine")],
  }, rolls);
  return true;
}

/**
 * A spell's or a great beast's blow on the walls (RR 476-477).
 * @param {Place} place
 * @param {Siege} siege
 * @param {{source: string, dealt: number, feet: number | null, shp: number | null}} said `shp` is what a hand says it comes to
 */
export async function strikeWalls(place, siege, { source, dealt, feet, shp }) {
  const { spells, figures } = siegeTables();
  /** @type {Rolled[]} */
  const rolls = [];
  const spell = spells.find(({ id }) => id === source);
  const [base, times] = siege.material === "wood" ? [spell?.woodBase, spell?.woodTimes] : [spell?.stoneBase, spell?.stoneTimes];
  const own = base ? await throwDice(base, rolls) : null;
  const from = own?.total ?? dealt;
  const comes = spell ? Math.floor(from * (times ?? 1)) : woundOf(source, { material: siege.material, dealt, feet, figures });
  const total = shp ?? comes;
  const after = battered(siege, total);
  await writeSiege(place, siege.id, (held) => ({ dealt: battered(held, total).dealt }));
  await postCard(place, siege, {
    title: loc("strike"),
    sections: [{ rows: [{ name: spell?.name ?? loc(`source.${source}`), detail: shp === null ? loc("card.from", { n: String(from), material: loc(`material.${siege.material}`) }) : loc("card.byHand"), ...(own?.trace ? { trace: own.trace } : {}), total: points(total) }] }],
    lines: [stateLine(after), loc("card.citeStrike")],
  }, rolls);
}

/* ------------------------- agents ------------------------- */

/** @typedef {{kind: string, target: number, level: number, extra: number, modifier: number}} Attempt `extra` is how many more lots than their level's are tried for. */

/**
 * What a hijink that worked does to the siege, and how the card tells it.
 * @param {Siege} siege
 * @param {Attempt} attempt
 * @param {Rolled[]} rolls
 * @returns {Promise<{change: (held: Siege) => Partial<Siege>, row: RollCardRow}>}
 */
async function hijinkDone(siege, { kind, level, extra }, rolls) {
  const { figures, dice } = siegeTables();
  const lots = level + extra;
  if (kind === "smuggling" || kind === "sabotage") {
    const gp = lots * ((kind === "smuggling" ? figures.smuggled : figures.sabotaged) ?? 0);
    const by = kind === "smuggling" ? gp : 0 - gp;
    return { change: (held) => ({ stores: Math.max(0, held.stores + by) }), row: { name: loc("field.stores"), total: signed(by) } };
  }
  if (kind === "subversion") return { change: (held) => ({ opened: held.opened + 1 + extra }), row: { name: loc("field.opened"), total: signed(1 + extra), detail: loc("card.atOnce") } };
  /** @type {{total: number, traces: string[]}} */
  const fire = { total: 0, traces: [] };
  for (let i = 0; i < lots && dice.arson; i += 1) {
    const { total, trace } = await throwDice(dice.arson, rolls);
    fire.total += total;
    fire.traces.push(trace);
  }
  const shp = Math.floor((fire.total * (figures.arsonTimes ?? 0)) / (siege.material === "stone" ? figures.arsonStone ?? 1 : 1));
  return { change: (held) => ({ dealt: battered(held, shp).dealt }), row: { name: loc("card.dealt"), trace: fire.traces.join(" + "), total: points(shp) } };
}

/**
 * An agent's attempt inside the walls (RR 475, 477-478).
 * @param {Place} place
 * @param {Siege} siege
 * @param {Attempt} attempt
 */
export async function attemptHijink(place, siege, attempt) {
  /** @type {Rolled[]} */
  const rolls = [];
  const parts = [...hijinkParts(attempt.kind, { siege, extra: attempt.extra, figures: siegeTables().figures }), { id: "typed", value: attempt.modifier }].filter(({ value }) => value !== 0);
  const modifier = parts.reduce((sum, { value }) => sum + value, 0);
  const { total } = await throwDice(`1d${D20}`, rolls);
  const works = total !== 1 && (total === D20 || total + modifier >= attempt.target);
  /** @type {RollCardRow[]} */
  const rows = [{ name: loc(`hijink.${attempt.kind}`), detail: parts.map(({ id, value }) => `${loc(`part.${id}`)} ${signed(value)}`).join(", "), trace: String(total), total: total + modifier, target: attempt.target, outcome: loc(works ? "card.succeeds" : "card.fails"), emphasis: works ? "success" : "failure" }];
  if (works) {
    const { change, row } = await hijinkDone(siege, attempt, rolls);
    rows.push(row);
    await writeSiege(place, siege.id, change);
  }
  await postCard(place, siege, { title: loc("hijink.title"), sections: [{ rows }], lines: [loc("card.citeHijink")] }, rolls);
}

/* ------------------------- how it ends ------------------------- */

/**
 * Say how many days the siege takes by the table, and keep them.
 * @param {Place} place
 * @param {Siege} siege
 */
export async function reckonLength(place, siege) {
  const { a, b, advantage, times, days } = lengthOf(siege, siegeTables());
  await writeSiege(place, siege.id, () => ({ length: days }));
  await postCard(place, siege, {
    title: loc("howLong"),
    sections: [{ rows: [
      { name: loc("side.a"), detail: loc("card.withEngines", { units: String(siege.besiegers), bonus: String(a - siege.besiegers) }), total: a },
      { name: loc("side.b"), detail: loc("card.withEngines", { units: String(siege.defenders), bonus: String(b - siege.defenders) }), total: b },
      { name: loc("card.advantage"), detail: `${loc("field.shp")} ${siege.shp ?? 0}`, total: advantage },
      ...(times === 1 ? [] : [{ name: loc("field.site"), detail: loc(`site.${siege.site}`), total: `× ${times}` }]),
      { name: loc("field.length"), total: days ?? "—" },
    ] }],
    lines: [days === null ? loc("card.tooWeak") : loc("card.thenBattle"), loc("card.citeLong")],
  });
}

/**
 * Begin the assault: a battle at the walls, the engines of both armies already standing there.
 * @param {Place} place
 * @param {Siege} siege
 */
export async function beginAssault(place, siege) {
  const battle = {
    id: foundry.utils.randomID(), name: loc("assaultOf", { name: siegeTitle(siege) }), assault: true, capacity: siege.capacity, breaches: breachesOf(siege, siegeTables().figures),
    a: { name: loc("side.a"), strategic: siege.attacker }, b: { name: loc("side.b"), strategic: siege.defender }, units: pieceUnits(siege.engines),
  };
  await writeBattles(place, (all) => [/** @type {never} */ (battle), ...all]);
}
